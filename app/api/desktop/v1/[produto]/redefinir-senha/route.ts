import type { NextRequest } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { supabaseService } from '@/lib/supabase/service';
import { hashPassword, MIN_PASSWORD_LENGTH } from '@/lib/auth/password';
import { normalizarEmail } from '@/lib/identity/normalize';
import { fail, ok } from '@/lib/http';
import { revokeAllHostedSessions } from '@/lib/hosted/accounts';
import { openHostedProduct } from '@/lib/hosted/route-helpers';

export const runtime = 'nodejs';

const Body = z.object({
  email: z.string().trim().email(),
  code: z.string().trim().regex(/^\d{6}$/),
  new_password: z.string().min(MIN_PASSWORD_LENGTH).max(200),
});

/** Tentativas por código. 6 dígitos com 5 chances = 1 em 200 mil. */
const MAX_ATTEMPTS = 5;

/**
 * POST /api/desktop/v1/[produto]/redefinir-senha
 *
 * Troca a senha com o código do e-mail. Derruba todas as sessões da conta —
 * quem pediu o código pode estar justamente tirando alguém de dentro.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ produto: string }> }) {
  const { produto } = await params;
  const aberto = await openHostedProduct(produto);
  if (!aberto.ok) return aberto.res;
  const product = aberto.product;

  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch {
    return fail(400, `Informe o código de 6 dígitos e uma senha com pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  }

  const invalido = () => fail(400, 'Código inválido ou vencido. Peça um novo.');

  const { data } = await supabaseService
    .from('hosted_accounts')
    .select('id, is_active, reset_code_hash, reset_code_expires_at, reset_attempts')
    .eq('product_id', product.id)
    .eq('email_normalized', normalizarEmail(body.email))
    .maybeSingle();
  const acc = data as {
    id: string;
    is_active: boolean;
    reset_code_hash: string | null;
    reset_code_expires_at: string | null;
    reset_attempts: number;
  } | null;

  if (!acc?.is_active || !acc.reset_code_hash || !acc.reset_code_expires_at) return invalido();
  if (new Date(acc.reset_code_expires_at).getTime() <= Date.now() || acc.reset_attempts >= MAX_ATTEMPTS) {
    return invalido();
  }

  const esperado = Buffer.from(acc.reset_code_hash, 'hex');
  const recebido = createHash('sha256').update(`${acc.id}:${body.code}`).digest();
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) {
    await supabaseService
      .from('hosted_accounts')
      .update({ reset_attempts: acc.reset_attempts + 1 })
      .eq('id', acc.id);
    return invalido();
  }

  const agora = new Date().toISOString();
  await supabaseService
    .from('hosted_accounts')
    .update({
      password_hash: await hashPassword(body.new_password),
      must_change_password: false,
      password_changed_at: agora,
      reset_code_hash: null,
      reset_code_expires_at: null,
      reset_attempts: 0,
      updated_at: agora,
    })
    .eq('id', acc.id);

  await revokeAllHostedSessions(acc.id, 'senha redefinida');
  return ok({ reset: true });
}
