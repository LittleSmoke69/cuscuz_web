import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { supabaseService } from '@/lib/supabase/service';
import { handleAuthError, resolveAccess } from '@/lib/middleware/auth';
import { verifyPassword } from '@/lib/auth/password';
import { requiresMfa } from '@/lib/auth/capabilities';
import { checkMfaLimit } from '@/lib/middleware/rate-limit';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Body = z.object({ password: z.string().min(1, 'Senha obrigatória') });

/**
 * POST /api/auth/mfa/disable
 *
 * Desliga a verificação em duas etapas da própria conta.
 *
 * Exige a senha de novo, e não só a sessão aberta: sem isso, quem encontrasse
 * um notebook destravado removeria o segundo fator em dois cliques — e aí ele
 * nunca foi um segundo fator de verdade.
 *
 * Fica registrado na auditoria. Ligar e desligar 2FA é o tipo de evento que só
 * interessa depois de um incidente, quando a pergunta é "desde quando esta
 * conta estava com um fator só".
 */
export async function POST(req: NextRequest) {
  try {
    // Sessão plena: uma pré-sessão (senha ok, TOTP pendente) não serve aqui,
    // senão desligar o 2FA seria o caminho para pular o próprio desafio.
    const ctx = await resolveAccess(req);

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch {
      return fail(400, 'Confirme sua senha para desativar');
    }

    if (requiresMfa(ctx.role)) {
      return fail(403, 'Seu perfil exige verificação em duas etapas. Não é possível desativar.');
    }

    const limit = await checkMfaLimit(ctx.userId);
    if (!limit.allowed) {
      return fail(429, 'Muitas tentativas. Aguarde alguns minutos.', { reset_at: limit.resetAt });
    }

    const { data, error } = await supabaseService
      .from('cuscuz_users')
      .select('password_hash, totp_enabled_at')
      .eq('id', ctx.userId)
      .maybeSingle();

    if (error || !data) return fail(500, 'Não foi possível desativar');

    const row = data as { password_hash: string; totp_enabled_at: string | null };
    if (!row.totp_enabled_at) return fail(409, 'A verificação em duas etapas já está desativada');

    if (!(await verifyPassword(body.password, row.password_hash))) {
      return fail(401, 'Senha incorreta');
    }

    await withAudit(
      ctx,
      {
        action: 'mfa.disable',
        targetKind: 'cuscuz_user',
        targetId: ctx.userId,
        before: { id: ctx.userId, email: ctx.user.email },
      },
      async () => {
        const { error: updateError } = await supabaseService
          .from('cuscuz_users')
          .update({
            totp_secret_enc: null,
            totp_enabled_at: null,
            totp_last_counter: null,
            // Os códigos de recuperação morrem junto: eles abrem a porta do
            // 2FA, então sobreviver a ele seria deixar uma chave de uma
            // fechadura que não existe mais.
            recovery_code_hashes: [],
            updated_at: new Date().toISOString(),
          })
          .eq('id', ctx.userId);

        if (updateError) throw new Error(updateError.message);
        return { id: ctx.userId, email: ctx.user.email };
      },
    );

    return ok({ totp_enabled: false });
  } catch (err) {
    return handleAuthError(err);
  }
}
