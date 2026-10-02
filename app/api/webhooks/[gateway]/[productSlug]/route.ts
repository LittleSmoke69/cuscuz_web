import { after, type NextRequest } from 'next/server';
import { supabaseService } from '@/lib/supabase/service';
import {
  lerTokenDoEndpoint,
  resolverEndpoint,
  type EndpointResolvido,
} from '@/lib/gateways/registry';
import { constantTimeEqual, verifyKiwifySignature } from '@/lib/webhooks/verify';
import {
  gravarEventoBruto,
  headersParaAuditoria,
  queryParaAuditoria,
} from '@/lib/ingest/store-raw-event';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/webhooks/:gateway/:produto?token=…[&mode=test]
 *
 * Endereço único da Cakto e da Kiwify. O PRODUTO vem do caminho, nunca do
 * payload — ver a justificativa em lib/gateways/registry.ts.
 *
 * Ordem das operações, e cada passo tem um porquê:
 *
 *   1. req.text() PRIMEIRO. A Kiwify assina o corpo cru; `req.json()` destrói
 *      a string original e a assinatura nunca mais bate.
 *   2. Resolve o endpoint pelo caminho. 404 genérico quando não existe, sem
 *      distinguir gateway de produto — senão vira um enumerador.
 *   3. Lê o token do cofre. Ausente = 503, não 401: é configuração faltando,
 *      não credencial errada, e a diferença importa para o alerta.
 *   4. Verifica. Token compartilhado (Cakto) ou HMAC-SHA1 do corpo (Kiwify).
 *   5. Grava o bruto SÍNCRONO, antes de responder.
 *   6. Responde 200.
 *   7. after(): processa. Falhar aqui não perde o evento — ele já está no banco.
 */

type Params = { params: Promise<{ gateway: string; productSlug: string }> };

function json(status: number, corpo: unknown) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Mesma resposta para gateway inexistente e produto inexistente. */
const NAO_ENCONTRADO = () => json(404, { ok: false, error: 'Not found' });

/*
 * Os dois segmentos vêm da URL e viram valor de filtro na consulta. Slug é um
 * identificador curto e previsível, então vale exigir o formato antes de
 * chegar ao banco: barra o que é obviamente forjado e evita depender de o
 * cliente do Postgres escapar tudo corretamente para sempre.
 */
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

function slugsValidos(gateway: string, produto: string): boolean {
  return SLUG_RE.test(gateway) && SLUG_RE.test(produto);
}

async function autenticar(
  endpoint: EndpointResolvido,
  rawBody: string,
  sp: URLSearchParams,
  headers: Headers,
): Promise<{ ok: true } | { ok: false; status: number; erro: string }> {
  const segredo = await lerTokenDoEndpoint(endpoint.productId);
  if (!segredo) {
    return {
      ok: false,
      status: 503,
      erro: 'Endpoint sem token configurado',
    };
  }
  const token = segredo.reveal();

  if (endpoint.authScheme === 'hmac_sha1_query') {
    const assinatura = sp.get('signature') || '';
    if (assinatura && verifyKiwifySignature(rawBody, assinatura, token)) return { ok: true };
    // A Kiwify permite cadastrar a URL sem assinatura em alguns fluxos, e o
    // ZapTurboMax já aceita o token como alternativa. Mantido por paridade.
    const porToken = sp.get('token') || headers.get('x-webhook-token') || '';
    if (porToken && constantTimeEqual(porToken.trim(), token)) return { ok: true };
    return { ok: false, status: 401, erro: 'Unauthorized' };
  }

  const fornecido =
    sp.get('token') || headers.get('x-webhook-token') || headers.get('X-Webhook-Token') || '';
  if (fornecido && constantTimeEqual(fornecido.trim(), token)) return { ok: true };
  return { ok: false, status: 401, erro: 'Unauthorized' };
}

export async function POST(req: NextRequest, { params }: Params) {
  const { gateway, productSlug } = await params;

  // 1. corpo cru, antes de qualquer parse
  const rawBody = await req.text();
  const sp = req.nextUrl.searchParams;

  // 2. endpoint pelo caminho
  if (!slugsValidos(gateway, productSlug)) return NAO_ENCONTRADO();
  const endpoint = await resolverEndpoint(gateway, productSlug);
  if (!endpoint) return NAO_ENCONTRADO();

  // 3 + 4. autenticação
  const auth = await autenticar(endpoint, rawBody, sp, req.headers);
  if (!auth.ok) return json(auth.status, { ok: false, error: auth.erro });

  const env = sp.get('mode') === 'test' || sp.get('test') === '1' ? 'test' : 'prod';

  // 5. grava antes de responder
  const resultado = await gravarEventoBruto({
    gatewayId: endpoint.gatewayId,
    gatewaySlug: endpoint.gatewaySlug,
    productId: endpoint.productId,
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

  after(async () => {
    try {
      await supabaseService.rpc('bump_gateway_endpoint', { p_id: endpoint.endpointId });

      const { processarEvento } = await import('@/lib/ingest/process-event');
      await processarEvento(eventoId);
    } catch (e) {
      console.error('[webhooks] processamento falhou:', e);
      // O evento continua no banco com processed_at NULL; o cron reprocessa.
    }
  });

  // 6. 200 imediato
  return json(200, { ok: true, event_id: eventoId, mode: env });
}

/**
 * GET — sonda. A Cakto e a Kiwify batem na URL para validar o cadastro.
 *
 * AUTENTICADA, ao contrário da sonda equivalente do GLeads. Sem token, a
 * resposta 200-ou-404 contava a quem perguntasse QUAIS pares (gateway,
 * produto) existem — um enumerador gratuito de quais SaaS a agência opera e
 * por onde cada um cobra. Como o gateway valida a URL que ele mesmo tem
 * cadastrada, e essa URL já contém o token, exigir autenticação aqui não
 * custa nada a ele.
 */
export async function GET(req: NextRequest, { params }: Params) {
  const { gateway, productSlug } = await params;
  if (!slugsValidos(gateway, productSlug)) return NAO_ENCONTRADO();

  const endpoint = await resolverEndpoint(gateway, productSlug);
  if (!endpoint) return NAO_ENCONTRADO();

  const auth = await autenticar(endpoint, '', req.nextUrl.searchParams, req.headers);
  // 404, não 401: sem token, nem a existência do endereço é confirmada.
  if (!auth.ok) return NAO_ENCONTRADO();

  return json(200, { ok: true, status: 'pronto' });
}
