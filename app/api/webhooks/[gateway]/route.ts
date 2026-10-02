import { after, type NextRequest } from 'next/server';
import { lerTokenDoGateway, resolverGateway, type Gateway } from '@/lib/gateways/registry';
import { constantTimeEqual, verifyKiwifySignature } from '@/lib/webhooks/verify';
import {
  gravarEventoBruto,
  headersParaAuditoria,
  normalizarCorpo,
  queryParaAuditoria,
} from '@/lib/ingest/store-raw-event';
import { rotearEvento } from '@/lib/ingest/rotear-evento';
import { extractCustomer, extractOfferId, extractRefId } from '@/lib/gateways/cakto/extract';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/webhooks/:gateway?token=…[&mode=test]
 *
 * Endereço ÚNICO da Cakto e da Kiwify, para todos os SaaS. Um só a cadastrar
 * no painel do gateway.
 *
 * Ordem das operações, e cada passo tem um porquê:
 *
 *   1. req.text() PRIMEIRO. A Kiwify assina o corpo cru; `req.json()` destrói
 *      a string original e a assinatura nunca mais bate.
 *   2. Autentica com o token DO GATEWAY — sem precisar saber o produto, que é
 *      o que mantém correta a ordem "autentica antes de interpretar".
 *   3. Só então descobre o produto, pelo payload.
 *   4. Grava o bruto SÍNCRONO, antes de responder. Produto desconhecido NÃO
 *      impede a gravação: o evento fica pendente de atribuição.
 *   5. Responde 200.
 *   6. after(): processa, se houver dono.
 */

type Params = { params: Promise<{ gateway: string }> };

function json(status: number, corpo: unknown) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

function autenticar(
  gateway: Gateway,
  rawBody: string,
  sp: URLSearchParams,
  headers: Headers,
): { ok: true } | { ok: false; status: number; erro: string } {
  const token = lerTokenDoGateway(gateway.slug);
  if (!token) {
    // 503: configuração faltando, não credencial errada. A distinção importa
    // para o alerta — e fail-closed, como nos três produtos.
    return { ok: false, status: 503, erro: 'Webhook sem token configurado' };
  }

  if (gateway.authScheme === 'hmac_sha1_query') {
    const assinatura = sp.get('signature') || '';
    if (assinatura && verifyKiwifySignature(rawBody, assinatura, token)) return { ok: true };
  }

  const fornecido =
    sp.get('token') || headers.get('x-webhook-token') || headers.get('X-Webhook-Token') || '';
  if (fornecido && constantTimeEqual(fornecido.trim(), token)) return { ok: true };

  return { ok: false, status: 401, erro: 'Unauthorized' };
}

export async function POST(req: NextRequest, { params }: Params) {
  const { gateway: gatewaySlug } = await params;
  if (!SLUG_RE.test(gatewaySlug)) return json(404, { ok: false, error: 'Not found' });

  const rawBody = await req.text();
  const sp = req.nextUrl.searchParams;

  const gateway = await resolverGateway(gatewaySlug);
  if (!gateway) return json(404, { ok: false, error: 'Not found' });

  const auth = autenticar(gateway, rawBody, sp, req.headers);
  if (!auth.ok) return json(auth.status, { ok: false, error: auth.erro });

  const env = sp.get('mode') === 'test' || sp.get('test') === '1' ? 'test' : 'prod';

  // 3. a quem este evento pertence?
  const { data } = normalizarCorpo(gateway.slug, rawBody);
  const cliente = extractCustomer(data);
  const rota = await rotearEvento({
    gatewayId: gateway.id,
    externalOfferId: extractOfferId(data),
    customerEmail: cliente.email,
    refId: extractRefId(data),
  });

  const resultado = await gravarEventoBruto({
    gatewayId: gateway.id,
    gatewaySlug: gateway.slug,
    productId: rota.productId,
    routingStatus: rota.status,
    routingReason: rota.motivo,
    env,
    rawBody,
    headers: headersParaAuditoria(req.headers),
    query: queryParaAuditoria(sp),
    ingestSource: 'direct',
  });

  if (resultado.status === 'erro') {
    // 500 de propósito: o gateway reenvia, e reenviar é melhor que perder.
    return json(500, { ok: false, error: 'Falha ao registrar o evento' });
  }
  if (resultado.status === 'duplicado') {
    return json(200, { ok: true, duplicate: true, mode: env });
  }

  const eventoId = resultado.id;

  if (rota.status === 'routed') {
    after(async () => {
      try {
        const { processarEvento } = await import('@/lib/ingest/process-event');
        await processarEvento(eventoId);
      } catch (e) {
        console.error('[webhooks] processamento falhou:', e);
        // Continua no banco com processed_at NULL; o cron reprocessa.
      }
    });
  }

  // 200 mesmo sem dono: para o gateway o evento FOI recebido, e foi mesmo.
  // Devolver erro faria a Cakto reenviar para sempre um evento que está
  // gravado e só esperando atribuição.
  return json(200, {
    ok: true,
    event_id: eventoId,
    mode: env,
    routing: rota.status,
  });
}

/**
 * GET — sonda, autenticada.
 *
 * Sem token, a resposta não confirma nem que o endereço existe: um 200/404
 * aberto contaria a quem perguntasse quais gateways a agência usa. O gateway
 * valida a URL que ele mesmo tem cadastrada, e ela já contém o token.
 */
export async function GET(req: NextRequest, { params }: Params) {
  const { gateway: gatewaySlug } = await params;
  if (!SLUG_RE.test(gatewaySlug)) return json(404, { ok: false, error: 'Not found' });

  const gateway = await resolverGateway(gatewaySlug);
  if (!gateway) return json(404, { ok: false, error: 'Not found' });

  const auth = autenticar(gateway, '', req.nextUrl.searchParams, req.headers);
  if (!auth.ok) return json(404, { ok: false, error: 'Not found' });

  return json(200, { ok: true, status: 'pronto', gateway: gateway.slug });
}
