import type { NextRequest } from 'next/server';
import { createHash, randomInt } from 'node:crypto';
import { z } from 'zod';
import { supabaseService } from '@/lib/supabase/service';
import { checkRateLimit } from '@/lib/middleware/rate-limit';
import { normalizarEmail } from '@/lib/identity/normalize';
import { clientIp, fail, ok } from '@/lib/http';
import { marcaDoProduto } from '@/lib/email/marca';
import { renderizarTemplate } from '@/lib/email/templates';
import { enviar } from '@/lib/email/smtp';
import { loadAccountByEmail } from '@/lib/hosted/accounts';
import { openHostedProduct } from '@/lib/hosted/route-helpers';

export const runtime = 'nodejs';

const Body = z.object({ email: z.string().trim().email() });

/** Validade do código. Igual ao texto do template `password_reset`. */
const CODE_TTL_MIN = 15;

/**
 * POST /api/desktop/v1/[produto]/esqueci-senha
 *
 * Manda um código de 6 dígitos para o e-mail da conta. A resposta é SEMPRE a
 * mesma, exista a conta ou não — senão a rota diria quem é cliente.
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
    return fail(400, 'E-mail inválido');
  }
  const email = normalizarEmail(body.email);
  const resposta = ok({ sent: true, expires_in_minutes: CODE_TTL_MIN });

  const ip = clientIp(req);
  const porIp = await checkRateLimit({ key: `desktop:${product.slug}:reset-ip:${ip ?? '?'}`, limit: 10, windowSeconds: 3600 });
  const porConta = await checkRateLimit({ key: `desktop:${product.slug}:reset:${email}`, limit: 3, windowSeconds: 3600 });
  if (!porIp.allowed || !porConta.allowed) return fail(429, 'Muitos pedidos. Tente de novo mais tarde.');

  const account = await loadAccountByEmail(product.id, email);
  if (!account || !account.is_active) return resposta;

  const codigo = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await supabaseService
    .from('hosted_accounts')
    .update({
      reset_code_hash: createHash('sha256').update(`${account.id}:${codigo}`).digest('hex'),
      reset_code_expires_at: new Date(Date.now() + CODE_TTL_MIN * 60_000).toISOString(),
      reset_attempts: 0,
    })
    .eq('id', account.id);

  try {
    const marca = await marcaDoProduto(product.id);
    const email_ = await renderizarTemplate({
      key: 'password_reset',
      productId: product.id,
      marca,
      vars: { Código: codigo, Nome: account.full_name ?? '' },
    });
    if (!email_) throw new Error('template password_reset não encontrado');
    const r = await enviar({
      productId: product.id,
      envio: { para: account.email_normalized, assunto: email_.subject, html: email_.html, texto: email_.text },
      estrito: false,
      purpose: 'transactional',
    });
    if (!r.enviado) console.error(`[desktop:${product.slug}] código de senha não saiu: ${r.motivo}`);
  } catch (e) {
    console.error(`[desktop:${product.slug}] falha ao enviar código de senha:`, e instanceof Error ? e.message : e);
  }

  return resposta;
}
