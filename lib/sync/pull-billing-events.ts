import { supabaseService } from '@/lib/supabase/service';
import { chamarProduto } from '@/lib/connector/client';
import { gravarEventoBruto } from '@/lib/ingest/store-raw-event';
import { processarEvento } from '@/lib/ingest/process-event';

/**
 * Puxa os eventos de pagamento da API interna do produto.
 *
 * Hoje só o GLeads serve isso, em `GET /api/internal/webhook-events` — a rota
 * que o ZapTurboMax já consome. Duas limitações dela que valem registrar,
 * porque moldam o que este sincronizador consegue entregar:
 *
 *   1. Teto de 100 por chamada e SEM `since`/cursor. Dá para acompanhar o
 *      fluxo recente; não dá para varrer o histórico. Backfill completo exige
 *      uma rota nova no GLeads (ou leitura direta do banco dele).
 *   2. Ordena por `created_at DESC`. Então uma rodada traz os mais novos, e
 *      eventos antigos que nunca foram vistos ficam para trás para sempre
 *      assim que o volume passar de 100 entre duas execuções.
 *
 * A idempotência fica por conta do índice único em
 * `(product_id, external_event_id)`: puxar a mesma página dez vezes grava uma
 * vez só.
 *
 * O ZapTurboMax NÃO tem rota equivalente — a integração dele é a oposta (ele
 * expõe `dispatch/*` e consome o GLeads). Para ele, isto só funciona depois de
 * um PR criando o endpoint de exportação.
 */

export interface EventoRemoto {
  /** `id` na rota legada, `external_event_id` no contrato v1. */
  id?: string;
  external_event_id?: string;
  event: string;
  env: 'prod' | 'test';
  order_id: string | null;
  created_at: string;
  payload: { event: string; data: unknown };
}

export interface ResultadoSync {
  produto: string;
  vistos: number;
  gravados: number;
  duplicados: number;
  erros: number;
  detalhe?: string;
}

/**
 * Escolhe a rota de exportação conforme o que o produto DECLAROU no handshake.
 *
 * `contract_version >= 1` → a rota padronizada do contrato.
 * Caso contrário → a rota legada do GLeads, que existe desde antes do Cuscuz e
 * continua servindo enquanto o produto não implementa o contrato.
 *
 * Isto é o que mantém "plugar um SaaS novo" como um INSERT: nenhum lugar do
 * código pergunta QUAL produto é, só o que ele sabe fazer.
 */
export function escolherCaminho(contractVersion: number, capabilities: string[]): string | null {
  if (contractVersion >= 1) {
    return capabilities.includes('export_events')
      ? '/api/internal/cuscuz/v1/billing-events'
      : null;
  }
  return '/api/internal/webhook-events';
}

export async function puxarEventosDoProduto(params: {
  productId: string;
  productSlug: string;
  baseUrl: string;
  contractVersion?: number;
  capabilities?: string[];
  caminho?: string;
  limite?: number;
}): Promise<ResultadoSync> {
  const base: ResultadoSync = {
    produto: params.productSlug,
    vistos: 0,
    gravados: 0,
    duplicados: 0,
    erros: 0,
  };

  const { data: corrida } = await supabaseService
    .from('sync_runs')
    .insert({ product_id: params.productId, resource: 'billing_events' })
    .select('id')
    .single();
  const corridaId = (corrida as { id: string } | null)?.id ?? null;

  const finalizar = async (r: ResultadoSync) => {
    if (corridaId) {
      await supabaseService
        .from('sync_runs')
        .update({
          finished_at: new Date().toISOString(),
          pages: 1,
          rows_seen: r.vistos,
          rows_written: r.gravados,
          error: r.detalhe ?? null,
        })
        .eq('id', corridaId);
    }
    return r;
  };

  // O gateway é a Cakto em todos os produtos que servem esta rota hoje.
  const { data: gw } = await supabaseService
    .from('gateways')
    .select('id')
    .eq('slug', 'cakto')
    .maybeSingle();
  const gatewayId = (gw as { id: string } | null)?.id;
  if (!gatewayId) return finalizar({ ...base, detalhe: 'gateway cakto não cadastrado' });

  const limite = Math.min(params.limite ?? 100, 100);
  const rota =
    params.caminho ??
    escolherCaminho(params.contractVersion ?? 0, params.capabilities ?? []);

  // Produto que não declarou exportação de eventos é PULADO, não é erro: o
  // ZapFlows, por exemplo, não tem faturamento nenhum.
  if (!rota) {
    return finalizar({ ...base, detalhe: 'produto não exporta eventos de faturamento' });
  }

  const caminho = `${rota}?limit=${limite}&env=all`;

  const resposta = await chamarProduto<{ events?: EventoRemoto[]; items?: EventoRemoto[] }>({
    productId: params.productId,
    baseUrl: params.baseUrl,
    caminho,
  });

  if (!resposta.ok) {
    return finalizar({ ...base, erros: 1, detalhe: resposta.error ?? `HTTP ${resposta.status}` });
  }

  // O contrato v1 devolve `items`; a rota legada do GLeads devolve `events`.
  // Normaliza aqui para o resto não precisar saber de qual veio.
  const eventos = resposta.data?.items ?? resposta.data?.events ?? [];
  base.vistos = eventos.length;

  for (const ev of eventos) {
    try {
      // Reserializa o payload: é o corpo canônico `{event, data}`, a mesma
      // forma que chega pelo webhook. Assim um evento puxado e um recebido
      // direto passam exatamente pelo mesmo caminho de normalização.
      const rawBody = JSON.stringify(ev.payload ?? { event: ev.event, data: {} });

      const resultado = await gravarEventoBruto({
        gatewayId,
        gatewaySlug: 'cakto',
        productId: params.productId,
        // Vindo da API do próprio produto, o dono é conhecido por construção.
        routingStatus: 'routed',
        routingReason: 'puxado da API do produto',
        routingRule: 'produto',
        env: ev.env === 'test' ? 'test' : 'prod',
        rawBody,
        headers: {},
        query: {},
        ingestSource: 'pull',
        externalEventId: ev.external_event_id ?? ev.id ?? null,
        receivedAt: ev.created_at,
      });

      if (resultado.status === 'duplicado') {
        base.duplicados += 1;
      } else if (resultado.status === 'novo') {
        base.gravados += 1;
        await processarEvento(resultado.id).catch((e) => {
          console.error(`[sync] processar ${resultado.id}:`, e);
          base.erros += 1;
        });
      } else {
        base.erros += 1;
      }
    } catch (e) {
      base.erros += 1;
      console.error('[sync] evento:', e);
    }
  }

  await supabaseService.from('sync_cursors').upsert(
    {
      product_id: params.productId,
      resource: 'billing_events',
      watermark_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'product_id,resource' },
  );

  return finalizar(base);
}
