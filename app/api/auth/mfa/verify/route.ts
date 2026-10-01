import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { supabaseService } from '@/lib/supabase/service';
import { handleAuthError, resolveAccess } from '@/lib/middleware/auth';
import { consumeRecoveryCode, generateRecoveryCodes, verifyCode } from '@/lib/auth/totp';
import { markMfaSatisfied } from '@/lib/auth/sessions';
import { signSession } from '@/lib/auth/jwt';
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from '@/lib/auth/session-cookie';
import { checkMfaLimit } from '@/lib/middleware/rate-limit';
import { byteaToBuffer } from '@/lib/vault/bytea';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Body = z
  .object({
    code: z.string().optional(),
    recovery_code: z.string().optional(),
  })
  .refine((b) => Boolean(b.code || b.recovery_code), {
    message: 'Informe o código do aplicativo ou um código de recuperação',
  });

interface SecretRow {
  totp_secret_enc: string | null;
  totp_enabled_at: string | null;
  totp_last_counter: number | null;
  recovery_code_hashes: string[] | null;
}

/**
 * POST /api/auth/mfa/verify
 *
 * Única rota que a pré-sessão autoriza. Atende dois momentos:
 *
 *   1. CONFIRMAÇÃO da matrícula — há segredo gravado mas `totp_enabled_at` é
 *      NULL. Acertar o código ativa a segunda etapa e devolve os dez códigos
 *      de recuperação, uma única vez.
 *   2. SEGUNDA ETAPA do login — já está tudo ativo; acertar o código (ou gastar
 *      um código de recuperação) promove a pré-sessão a sessão plena.
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveAccess(req, { allowPreSession: true });

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch {
      return fail(400, 'Informe o código do aplicativo ou um código de recuperação');
    }

    // Seis dígitos são um milhão de combinações: sem limite, força bruta
    // resolve isso em minutos.
    const limit = await checkMfaLimit(ctx.userId);
    if (!limit.allowed) {
      return fail(429, 'Muitas tentativas. Aguarde alguns minutos.', { reset_at: limit.resetAt });
    }

    const { data, error } = await supabaseService
      .from('cuscuz_users')
      .select('totp_secret_enc, totp_enabled_at, totp_last_counter, recovery_code_hashes')
      .eq('id', ctx.userId)
      .maybeSingle();

    if (error || !data) return fail(500, 'Não foi possível verificar o código');

    const row = data as SecretRow;
    const secret = byteaToBuffer(row.totp_secret_enc);
    if (!secret) return fail(409, 'Verificação em duas etapas não cadastrada');

    const isConfirmation = !row.totp_enabled_at;

    // ── Código de recuperação ────────────────────────────────────────────
    if (body.recovery_code) {
      if (isConfirmation) {
        return fail(409, 'Confirme com um código do aplicativo antes de usar os de recuperação');
      }

      const { accepted, remaining } = await consumeRecoveryCode(
        body.recovery_code,
        row.recovery_code_hashes ?? [],
      );
      if (!accepted) return fail(401, 'Código de recuperação inválido');

      await supabaseService
        .from('cuscuz_users')
        .update({ recovery_code_hashes: remaining, updated_at: new Date().toISOString() })
        .eq('id', ctx.userId);

      const response = await promote(ctx.sessionId, ctx.userId, ctx.role, {
        recovery_codes_remaining: remaining.length,
      });
      return response;
    }

    // ── Código do aplicativo ─────────────────────────────────────────────
    const verdict = verifyCode({
      userId: ctx.userId,
      email: ctx.user.email,
      secretEncrypted: secret,
      code: body.code ?? '',
      lastCounter: row.totp_last_counter,
    });

    if (!verdict.valid) {
      return fail(
        401,
        verdict.reason === 'replayed'
          ? 'Esse código já foi usado. Espere o próximo aparecer no aplicativo.'
          : 'Código inválido',
      );
    }

    if (isConfirmation) {
      const { codes, hashes } = generateRecoveryCodes();

      const { error: updateError } = await supabaseService
        .from('cuscuz_users')
        .update({
          totp_enabled_at: new Date().toISOString(),
          totp_last_counter: verdict.counter,
          recovery_code_hashes: hashes,
          updated_at: new Date().toISOString(),
        })
        .eq('id', ctx.userId);

      if (updateError) return fail(500, 'Não foi possível ativar a verificação em duas etapas');

      // Única vez que estes códigos existem em claro. Guardar fora do
      // computador faz parte da instalação: o dono é hoje o único `owner`, e
      // perder o celular sem eles significa entrar no banco por SSH.
      return promote(ctx.sessionId, ctx.userId, ctx.role, { recovery_codes: codes });
    }

    await supabaseService
      .from('cuscuz_users')
      .update({ totp_last_counter: verdict.counter, updated_at: new Date().toISOString() })
      .eq('id', ctx.userId);

    return promote(ctx.sessionId, ctx.userId, ctx.role, {});
  } catch (err) {
    return handleAuthError(err);
  }
}

/** Promove a pré-sessão e reemite o cookie com `mfa: true`. */
async function promote(
  sessionId: string,
  userId: string,
  role: string,
  extra: Record<string, unknown>,
) {
  await markMfaSatisfied(sessionId);

  await supabaseService
    .from('cuscuz_users')
    .update({ last_login_at: new Date().toISOString() })
    .eq('id', userId);

  const token = await signSession({ userId, sessionId, role, mfaSatisfied: true });

  const response = ok({ verified: true, ...extra });
  response.cookies.set(SESSION_COOKIE, token, SESSION_COOKIE_OPTIONS);
  return response;
}
