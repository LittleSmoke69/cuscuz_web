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
 * A rota do contrato v1 é o oposto: ordena por `created_at` ASC com cursor
 * keyset. Chamada sem `since` e sem `cursor`, ela devolve SEMPRE as 100
 * linhas mais antigas — foi o que travou GLeads e ZapTurboMax: o sync "via"
 * 100 eventos a cada rodada, todos duplicados, e nenhuma compra nova entrava.
 * Por isso aqui o v1 é chamado com `since` (marca d'água da rodada anterior
 * menos uma folga) e segue `next_cursor` enquanto houver `has_more`.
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
  /** Preenchido no dry-run: o que a janela trouxe, sem gravar nada. */
  amostra?: {
    desde: string | null;
    paginas: number;
    primeiro: string | null;
    ultimo: string | null;
    porTipo: Record<string, number>;
    novos: { created_at: string; event: string; email: string | null }[];
  };
}

/** Folga sobre a marca d'água: relógios diferentes e eventos gravados com atraso. */
const FOLGA_MS = 2 * 60 * 60_000;
/** Teto de páginas por rodada, para uma rodada não virar backfill sem querer. */
const MAX_PAGINAS = 30;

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
  /**
   * Rota fixada na configuração do produto (`architecture_json.billing_events_route`).
   * O handshake reescreve `contract_version` e capacidades, então a escolha
   * de rota que precisa sobreviver a ele mora aqui.
   */
  rotaConfigurada?: string | null;
  caminho?: string;
  limite?: number;
  /** Força o início da janela (backfill manual). Sem isto, usa a marca d'água. */
  since?: string;
  /**
   * `false` = grava e registra o pagamento, mas NÃO entrega ao produto nem
   * enfileira e-mail. Para backfill: o produto já aplicou esses eventos (foi
   * ele quem os recebeu), e boas-vindas de semanas atrás confundem o cliente.
   */
  efeitos?: boolean;
  /** Só lê e resume; não grava nada, nem a marca d'água. */
  dry?: boolean;
}): Promise<ResultadoSync> {
  const base: ResultadoSync = {
    produto: params.productSlug,
    vistos: 0,
    gravados: 0,
    duplicados: 0,
    erros: 0,
  };

  const { data: corrida } = params.dry
    ? { data: null }
    : await supabaseService
        .from('sync_runs')
        .insert({ product_id: params.productId, resource: 'billing_events' })
        .select('id')
        .single();
  const corridaId = (corrida as { id: string } | null)?.id ?? null;

  let paginas = 0;
  const finalizar = async (r: ResultadoSync) => {
    if (corridaId) {
      await supabaseService
        .from('sync_runs')
        .update({
          finished_at: new Date().toISOString(),
          pages: Math.max(paginas, 1),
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

  // O contrato v1 aceita até 500 por página; a rota legada para em 100.
  const rota =
    params.caminho ??
    params.rotaConfigurada ??
    escolherCaminho(params.contractVersion ?? 0, params.capabilities ?? []);

  // Produto que não declarou exportação de eventos é PULADO, não é erro: o
  // ZapFlows, por exemplo, não tem faturamento nenhum.
  if (!rota) {
    return finalizar({ ...base, detalhe: 'produto não exporta eventos de faturamento' });
  }

  const v1 = rota.startsWith('/api/internal/cuscuz/v1/');
  const limite = Math.min(params.limite ?? (v1 ? 500 : 100), v1 ? 500 : 100);

  // Janela: o que foi pedido, senão a marca d'água anterior menos a folga.
  // Produto sem marca d'água começa de agora menos a folga — sincronizar o
  // histórico inteiro é decisão de backfill, não efeito colateral.
  let desde: string | null = null;
  {
    if (params.since) {
      desde = new Date(params.since).toISOString();
    } else {
      const { data: cur } = await supabaseService
        .from('sync_cursors')
        .select('watermark_at')
        .eq('product_id', params.productId)
        .eq('resource', 'billing_events')
        .maybeSingle();
      const marca = (cur as { watermark_at: string | null } | null)?.watermark_at;
      const baseMs = marca ? new Date(marca).getTime() : Date.now();
      desde = new Date(baseMs - FOLGA_MS).toISOString();
    }
  }

  // A próxima marca d'água é o relógio do PRODUTO no início da leitura (se ele
  // informar), não o fim da rodada: o que for gravado lá durante a paginação
  // fica dentro da folga da próxima.
  let proximaMarca = new Date().toISOString();
  const eventos: EventoRemoto[] = [];
  let cursor: string | null = null;

  do {
    const qs = new URLSearchParams({ limit: String(limite), env: 'all' });
    if (v1 && desde) qs.set('since', desde);
    if (cursor) qs.set('cursor', cursor);

    const resposta = await chamarProduto<{
      events?: EventoRemoto[];
      items?: EventoRemoto[];
      next_cursor?: string | null;
      has_more?: boolean;
      server_time?: string;
    }>({
      productId: params.productId,
      baseUrl: params.baseUrl,
      caminho: `${rota}?${qs.toString()}`,
    });

    if (!resposta.ok) {
      // Falha no meio da paginação: não avança a marca d'água, a próxima
      // rodada repete a janela inteira (a idempotência segura as repetições).
      const r = { ...base, erros: 1, detalhe: resposta.error ?? `HTTP ${resposta.status}` };
      return params.dry ? r : finalizar(r);
    }

    if (paginas === 0 && resposta.data?.server_time) proximaMarca = resposta.data.server_time;
    paginas += 1;

    // O contrato v1 devolve `items`; a rota legada do GLeads devolve `events`.
    eventos.push(...(resposta.data?.items ?? resposta.data?.events ?? []));

    cursor = v1 && resposta.data?.has_more ? (resposta.data?.next_cursor ?? null) : null;
  } while (cursor && paginas < MAX_PAGINAS);

  const truncado = Boolean(cursor);

  /*
   * A rota legada não aceita `since` e devolve os 100 mais NOVOS. O filtro de
   * janela é feito aqui: só entra o que foi criado depois da marca d'água
   * (menos a folga). Evento antigo que nunca foi visto fica de fora de
   * propósito — importá-lo dispararia uma boas-vindas de semanas atrás. Para
   * esses, existe o backfill com `since` explícito.
   */
  if (!v1 && desde) {
    const corte = new Date(desde).getTime();
    const naJanela = eventos.filter((e) => new Date(e.created_at).getTime() >= corte);
    eventos.length = 0;
    eventos.push(...naJanela);
    // A legada vem em DESC; processa na ordem em que aconteceu.
    eventos.sort((a, b) => a.created_at.localeCompare(b.created_at));
  }
  base.vistos = eventos.length;

  if (params.dry) {
    const porTipo: Record<string, number> = {};
    const ids = eventos.map((e) => e.external_event_id ?? e.id).filter(Boolean) as string[];
    const conhecidos = new Set<string>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data: ja } = await supabaseService
        .from('billing_events')
        .select('external_event_id')
        .eq('product_id', params.productId)
        .in('external_event_id', ids.slice(i, i + 200));
      for (const r of (ja ?? []) as { external_event_id: string }[]) conhecidos.add(r.external_event_id);
    }
    const novos = eventos.filter((e) => !conhecidos.has((e.external_event_id ?? e.id) as string));
    for (const e of novos) porTipo[e.event] = (porTipo[e.event] ?? 0) + 1;
    const emailDe = (e: EventoRemoto) => {
      const d = (e.payload?.data ?? {}) as { customer?: { email?: string } };
      return d.customer?.email ?? null;
    };
    return {
      ...base,
      duplicados: eventos.length - novos.length,
      detalhe: truncado ? `parou em ${MAX_PAGINAS} páginas; há mais` : undefined,
      amostra: {
        desde,
        paginas,
        primeiro: eventos[0]?.created_at ?? null,
        ultimo: eventos[eventos.length - 1]?.created_at ?? null,
        porTipo,
        novos: novos.slice(-50).map((e) => ({ created_at: e.created_at, event: e.event, email: emailDe(e) })),
      },
    };
  }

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
        await processarEvento(resultado.id, {
          /*
           * Evento puxado nunca é entregue de volta: veio da API do próprio
           * produto, que só o tem porque já o recebeu e aplicou. Reenviar ao
           * `billing/apply` repetiria a liberação (e, no pior caso, a cota).
           * O e-mail continua, a não ser no backfill com `efeitos=0`.
           */
          semEntrega: true,
          semEmail: params.efeitos === false,
        }).catch((e) => {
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

  // Rodada truncada avança a marca d'água só até o último evento lido (a ordem
  // é ASC), e a próxima continua dali. Backfill manual com `since` não mexe nela.
  if (truncado) proximaMarca = eventos[eventos.length - 1]?.created_at ?? proximaMarca;
  if (!params.since) {
    await supabaseService.from('sync_cursors').upsert(
      {
        product_id: params.productId,
        resource: 'billing_events',
        watermark_at: proximaMarca,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'product_id,resource' },
    );
  }

  if (truncado) base.detalhe = `parou em ${MAX_PAGINAS} páginas; continua na próxima rodada`;
  return finalizar(base);
}
