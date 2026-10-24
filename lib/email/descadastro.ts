import { createHmac, timingSafeEqual } from 'node:crypto';
import { getOptionalSecret, getSecret } from '@/lib/config/secrets';

/**
 * Link de descadastro assinado.
 *
 * O destinatário não tem sessão, então o link precisa provar sozinho que foi o
 * Cuscuz quem o emitiu para AQUELE e-mail e AQUELE produto. Sem a assinatura,
 * qualquer um descadastraria qualquer endereço trocando a querystring.
 *
 * A assinatura é HMAC-SHA256 sobre `unsub|produto|email`, com o mesmo segredo
 * que assina as sessões do painel — o prefixo `unsub|` impede que um token de
 * outro uso sirva aqui. Não expira: quem guardou o e-mail por um ano ainda tem
 * direito de sair.
 */

function assinar(email: string, productId: string): string {
  return createHmac('sha256', getSecret('JWT_SECRET'))
    .update(`unsub|${productId}|${email.trim().toLowerCase()}`)
    .digest('base64url');
}

export function validarDescadastro(email: string, productId: string, token: string): boolean {
  if (!email || !productId || !token) return false;
  const esperado = Buffer.from(assinar(email, productId));
  const recebido = Buffer.from(token);
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido);
}

export function linkDeDescadastro(email: string, productId: string): string {
  const base = (getOptionalSecret('APP_URL') ?? '').replace(/\/+$/, '');
  const q = new URLSearchParams({ e: email.trim().toLowerCase(), p: productId, t: assinar(email, productId) });
  return `${base}/api/public/email/descadastrar?${q.toString()}`;
}
