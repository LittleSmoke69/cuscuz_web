import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { supabaseService } from '@/lib/supabase/service';
import { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH } from '@/lib/auth/password';
import { checkRateLimit } from '@/lib/middleware/rate-limit';
import { fail, ok } from '@/lib/http';
import { loadAccountById, revokeAllHostedSessions, sessionResponse } from '@/lib/hosted/accounts';
import { requireHostedSession } from '@/lib/hosted/route-helpers';

export const runtime = 'nodejs';

const Body = z.object({
  current_password: z.string().min(1).max(200),
  new_password: z.string().min(MIN_PASSWORD_LENGTH).max(200),
});

/**
 * POST /api/desktop/v1/[produto]/senha
 *
 * Troca a senha (obrigatória no primeiro acesso, quando a conta nasceu com a
 * senha do e-mail de boas-vindas). Pede a senha atual mesmo com sessão: uma
 * sessão esquecida aberta num PC não pode virar troca de senha.
 *
 * Derruba as OUTRAS sessões da conta e mantém esta.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ produto: string }> }) {
  const { produto } = await params;
  const r = await requireHostedSession(req, produto);
  if (!r.ok) return r.res;
  const { account, session } = r.auth;

  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch {
    return fail(400, `A nova senha precisa de pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  }

  const limite = await checkRateLimit({
    key: `desktop:${r.product.slug}:senha:${account.id}`,
    limit: 8,
    windowSeconds: 900,
    failClosed: true,
  });
  if (!limite.allowed) return fail(429, 'Muitas tentativas. Tente de novo em alguns minutos.');

  if (!(await verifyPassword(body.current_password, account.password_hash))) {
    return fail(401, 'Senha atual incorreta');
  }
  if (body.current_password === body.new_password) {
    return fail(400, 'A nova senha precisa ser diferente da atual.');
  }

  const hash = await hashPassword(body.new_password);
  const agora = new Date().toISOString();
  const { error } = await supabaseService
    .from('hosted_accounts')
    .update({ password_hash: hash, must_change_password: false, password_changed_at: agora, updated_at: agora })
    .eq('id', account.id);
  if (error) return fail(500, 'Não foi possível trocar a senha agora.');

  await revokeAllHostedSessions(account.id, 'senha trocada', session.id);

  const atualizada = (await loadAccountById(account.id)) ?? account;
  return ok(sessionResponse({ product: r.product, account: atualizada, session }));
}
