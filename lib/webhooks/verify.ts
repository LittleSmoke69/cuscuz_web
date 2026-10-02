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
 * Configuração de autenticação de um gateway — vinda do BANCO, não do código.
 *
 * É isso que torna "entrar com mais um gateway" um INSERT: a Hotmart põe o
 * token num header próprio, a Kiwify assina o corpo com SHA-1, outro usará
 * SHA-256. Todos cabem aqui sem deploy.
 */
export interface ConfigGateway {
  slug: string;
  authScheme: 'shared_token' | 'hmac_sha1' | 'hmac_sha256' | 'hmac_sha1_query';
  tokenParam: string | null;
  tokenHeader: string | null;
  signatureParam: string | null;
  signatureHeader: string | null;
}

export type Veredicto =
  | { ok: true; via: 'assinatura' | 'token' }
  | { ok: false; motivo: string };

function algoritmo(scheme: ConfigGateway['authScheme']): 'sha1' | 'sha256' | null {
  if (scheme === 'hmac_sha1' || scheme === 'hmac_sha1_query') return 'sha1';
  if (scheme === 'hmac_sha256') return 'sha256';
  return null;
}

/**
 * Verifica a chamada de um webhook.
 *
 * A ASSINATURA é conferida primeiro, e só depois o token. A ordem importa:
 * a assinatura amarra o CORPO, então ela prova que aquele conteúdo específico
 * veio de quem tem o segredo. O token prova apenas que quem chamou conhece o
 * segredo — um corpo trocado continuaria passando.
 *
 * Com um token único entre gateways, essa diferença é o que de fato protege.
 *
 * O corpo tem que ser a string EXATA que chegou. Reserializar o objeto muda
 * espaço em branco e ordem de chaves, e a assinatura nunca mais bate — por
 * isso o handler faz `req.text()` antes de qualquer `JSON.parse`.
 */
export function verificarWebhook(params: {
  gateway: ConfigGateway;
  token: string;
  rawBody: string;
  query: URLSearchParams;
  headers: Headers;
}): Veredicto {
  const { gateway, token, rawBody, query, headers } = params;

  const alg = algoritmo(gateway.authScheme);
  if (alg) {
    const assinatura =
      (gateway.signatureParam ? query.get(gateway.signatureParam) : null) ||
      (gateway.signatureHeader ? headers.get(gateway.signatureHeader) : null) ||
      '';

    if (assinatura) {
      const esperado = createHmac(alg, token).update(rawBody, 'utf8').digest('hex');
      if (constantTimeEqual(esperado, assinatura.trim().toLowerCase())) {
        return { ok: true, via: 'assinatura' };
      }
      // Assinatura presente e ERRADA é rejeição, não convite a tentar o token:
      // aceitar o token aqui tornaria a assinatura ignorável por quem a
      // omitisse de propósito.
      return { ok: false, motivo: 'assinatura inválida' };
    }
  }

  const fornecido =
    (gateway.tokenParam ? query.get(gateway.tokenParam) : null) ||
    (gateway.tokenHeader ? headers.get(gateway.tokenHeader) : null) ||
    '';

  if (fornecido && constantTimeEqual(fornecido.trim(), token)) {
    return { ok: true, via: 'token' };
  }

  return { ok: false, motivo: 'token ausente ou inválido' };
}

/** Mantido para o teste offline dos adaptadores. */
export function verifyKiwifySignature(rawBody: string, signature: string, token: string): boolean {
  if (!signature) return false;
  const esperado = createHmac('sha1', token).update(rawBody, 'utf8').digest('hex');
  return constantTimeEqual(esperado, signature.trim().toLowerCase());
}
