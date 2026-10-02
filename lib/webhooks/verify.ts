import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Comparação em tempo constante sobre os DIGESTS, não sobre as strings.
 *
 * Os três SaaS começam com `if (a.length !== b.length) return false`, o que
 * vaza o comprimento do segredo antes de qualquer comparação. Reduzindo os
 * dois lados a um SHA-256 de 32 bytes, o tamanho comparado é sempre o mesmo e
 * `timingSafeEqual` pode fazer o trabalho dele.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a, 'utf8').digest();
  const hb = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(ha, hb);
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Kiwify: HMAC-SHA1 do corpo CRU com o token, comparado com `?signature=`.
 *
 * Tem que ser a string exata que chegou — daí o handler fazer `req.text()`
 * antes de qualquer `JSON.parse`. Reserializar o objeto muda espaços e ordem
 * de chaves e a assinatura nunca mais bate.
 */
export function verifyKiwifySignature(rawBody: string, signature: string, token: string): boolean {
  if (!signature) return false;
  const esperado = createHmac('sha1', token).update(rawBody, 'utf8').digest('hex');
  return constantTimeEqual(esperado, signature.trim().toLowerCase());
}
