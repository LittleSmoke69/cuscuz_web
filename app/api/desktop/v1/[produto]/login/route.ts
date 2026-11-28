import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { supabaseService } from '@/lib/supabase/service';
import { burnPasswordTime, verifyPassword } from '@/lib/auth/password';
import { checkRateLimit } from '@/lib/middleware/rate-limit';
import { normalizarEmail } from '@/lib/identity/normalize';
import { clientIp, fail, ok } from '@/lib/http';
import { createHostedSession, loadAccountByEmail, sessionResponse } from '@/lib/hosted/accounts';
import { openHostedProduct } from '@/lib/hosted/route-helpers';

export const runtime = 'nodejs';

const Body = z.object({
  email: z.string().trim().email('E-mail inválido'),
  password: z.string().min(1, 'Senha obrigatória').max(200),
  // Identificador estável do PC, gerado pelo app (hash de hardware + sal).
  device_id: z.string().trim().min(8).max(128),
  device_name: z.string().trim().max(120).optional(),
  app_version: z.string().trim().max(40).optional(),
});

/**
 * POST /api/desktop/v1/[produto]/login
 *
 * Login do app desktop de um produto hospedado. Devolve:
 *   token         sessão opaca (Bearer nas próximas chamadas)
 *   license       licença Ed25519 que o app confere offline
 *   subscription  situação do acesso (has_paid_subscription, access_until…)
 *
 * Senha certa com acesso vencido AINDA loga: o app precisa da sessão para
 * mostrar "seu acesso venceu em X, renove aqui" em vez de um "senha errada"
 * que manda o cliente para o suporte.
 *
 * Limites com chaves próprias (`desktop:`), separados do login do painel: um
 * cliente errando a senha no app não pode trancar o IP do escritório.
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
    return fail(400, 'Informe e-mail e senha.');
  }

  const ip = clientIp(req);
  const email = normalizarEmail(body.email);

  const porIp = await checkRateLimit({
    key: `desktop:${product.slug}:ip:${ip ?? 'desconhecido'}`,
    limit: 20,
    windowSeconds: 900,
    failClosed: true,
  });
  if (!porIp.allowed) return fail(429, 'Muitas tentativas. Tente de novo em alguns minutos.');

  const chaveConta = `desktop:${product.slug}:conta:${email}`;
  const porConta = await checkRateLimit({ key: chaveConta, limit: 6, windowSeconds: 900, increment: false, failClosed: true });
  if (!porConta.allowed) return fail(429, 'Muitas tentativas nesta conta. Tente de novo em 15 minutos.');

  const account = await loadAccountByEmail(product.id, email);
  const falhou = async () => {
    await checkRateLimit({ key: chaveConta, limit: 6, windowSeconds: 900 });
    return fail(401, 'E-mail ou senha incorretos');
  };

  if (!account) {
    await burnPasswordTime(); // mesmo tempo de um bcrypt real: sem oráculo de e-mail
    return falhou();
  }
  if (!(await verifyPassword(body.password, account.password_hash))) return falhou();

  if (!account.is_active) {
    return fail(403, 'Conta desativada. Fale com o suporte.', { code: 'disabled' });
  }

  const { token, session } = await createHostedSession({
    account,
    product,
    deviceId: body.device_id,
    deviceName: body.device_name ?? null,
    appVersion: body.app_version ?? null,
    ip,
  });

  await supabaseService
    .from('hosted_accounts')
    .update({ last_login_at: new Date().toISOString() })
    .eq('id', account.id);

  return ok({ token, ...sessionResponse({ product, account, session }) });
}
