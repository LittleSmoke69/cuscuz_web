import { supabaseService } from '@/lib/supabase/service';
import { sha256Hex } from '@/lib/webhooks/verify';
import { normalizeKiwifyEvent } from '@/lib/gateways/kiwify/normalize';
import {
  extractAmountCents,
  extractCustomer,
  extractOfferId,
  extractOfferName,
  extractOrderId,
  extractPaidAt,
  extractPaymentMethod,
  extractRefId,
} from '@/lib/gateways/cakto/extract';

/**
 * Grava o evento bruto. SÍNCRONO, antes do 200.
 *
 * É a diferença que mais importa em relação aos produtos: ZapTurboMax e GLeads
 * inserem a linha de auditoria DENTRO do `after()`, ou seja, depois de já
 * terem respondido 200. Se o container reiniciar entre a resposta e a
 * execução, o evento desaparece sem rastro — e o gateway, que viu 200, nunca
 * reenvia. O que fica no `after()` aqui é só o processamento, que é
 * recuperável a partir da linha já gravada.
 */

export type ResultadoIngestao =
  | { status: 'novo'; id: string }
  | { status: 'duplicado' }
  | { status: 'erro'; detalhe: string };

export interface EntradaBruta {
  gatewayId: string;
  gatewaySlug: string;
  /** NULL quando o roteamento não identificou o dono — o evento é gravado assim mesmo. */
  productId: string | null;
  routingStatus?: 'routed' | 'unrouted' | 'ambiguous';
  routingReason?: string;
  /** Qual regra decidiu o dono. Sem isto, a correção por oferta não sabe o que pode sobrescrever. */
  routingRule?: string | null;
  env: 'prod' | 'test';
  rawBody: string;
  headers: Record<string, string>;
  query: Record<string, string>;
  ingestSource?: 'direct' | 'shadow' | 'pull' | 'manual';
  externalEventId?: string | null;
  receivedAt?: string;
}

/** Campos canônicos extraídos do corpo, na forma Cakto. */
export function normalizarCorpo(gatewaySlug: string, rawBody: string) {
  let bruto: unknown;
  try {
    bruto = JSON.parse(rawBody);
  } catch {
    // Payload que não é JSON ainda vira linha: rota autenticada que recebeu
    // algo estranho é informação, não lixo. Some sem isso e o diagnóstico vira
    // adivinhação.
    return { eventType: `${gatewaySlug}_invalido`, data: {} as Record<string, unknown> };
  }

  if (gatewaySlug === 'kiwify') {
    const normalizado = normalizeKiwifyEvent(bruto);
    if (normalizado) return { eventType: normalizado.event, data: normalizado.data };
    return { eventType: 'kiwify_desconhecido', data: (bruto ?? {}) as Record<string, unknown> };
  }

  const obj = (bruto ?? {}) as Record<string, unknown>;
  const evento = typeof obj.event === 'string' ? obj.event : `${gatewaySlug}_desconhecido`;
  const data =
    obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
      ? (obj.data as Record<string, unknown>)
      : {};
  return { eventType: evento, data };
}

export async function gravarEventoBruto(entrada: EntradaBruta): Promise<ResultadoIngestao> {
  const { eventType, data } = normalizarCorpo(entrada.gatewaySlug, entrada.rawBody);
  const cliente = extractCustomer(data);

  const linha = {
    gateway_id: entrada.gatewayId,
    product_id: entrada.productId,
    routing_status: entrada.routingStatus ?? 'routed',
    routing_reason: entrada.routingReason ?? null,
    routing_rule: entrada.routingRule ?? null,
    env: entrada.env,
    raw_body: entrada.rawBody,
    raw_body_sha256: sha256Hex(entrada.rawBody),
    raw_headers: entrada.headers,
    raw_query: entrada.query,
    ingest_source: entrada.ingestSource ?? 'direct',
    external_event_id: entrada.externalEventId ?? null,
    received_at: entrada.receivedAt ?? new Date().toISOString(),
    event_type: eventType,
    external_order_id: extractOrderId(data),
    external_offer_id: extractOfferId(data),
    ref_id: extractRefId(data),
    customer_email: cliente.email,
    customer_name: cliente.name,
    customer_phone: cliente.phone,
    amount_cents: extractAmountCents(data),
    payment_method: extractPaymentMethod(data),
    paid_at: extractPaidAt(data),
    normalized_json: { event: eventType, data, offer_name: extractOfferName(data) },
  };

  const { data: inserido, error } = await supabaseService
    .from('billing_events')
    .insert(linha)
    .select('id')
    .single();

  if (error) {
    // 23505 = violação de índice único. É o caminho ESPERADO quando o gateway
    // reenvia o mesmo evento (o que ele faz sempre que não vê 200 a tempo).
    if (error.code === '23505') return { status: 'duplicado' };
    console.error('[ingest] falha ao gravar evento:', error.message);
    return { status: 'erro', detalhe: error.message };
  }

  return { status: 'novo', id: (inserido as { id: string }).id };
}

/** Cabeçalhos úteis para diagnóstico, sem nada que autentique. */
export function headersParaAuditoria(h: Headers): Record<string, string> {
  const permitidos = ['content-type', 'user-agent', 'x-forwarded-for', 'x-real-ip'];
  const out: Record<string, string> = {};
  for (const nome of permitidos) {
    const v = h.get(nome);
    if (v) out[nome] = v.slice(0, 300);
  }
  return out;
}

/** Querystring sem o token — ele não pode ficar gravado em texto no banco. */
export function queryParaAuditoria(sp: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  sp.forEach((valor, chave) => {
    const k = chave.toLowerCase();
    if (k === 'token' || k === 'signature') {
      out[chave] = '[redigido]';
      return;
    }
    out[chave] = valor.slice(0, 200);
  });
  return out;
}
