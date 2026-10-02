import { supabaseService } from '@/lib/supabase/service';
import { chamarProduto } from '@/lib/connector/client';
import { invalidarProdutos } from '@/lib/ingest/rotear-evento';

/**
 * Handshake: o produto DECLARA o que sabe fazer, e o Cuscuz guarda.
 *
 * É o que torna plugar um SaaS novo um INSERT em vez de um deploy. Em vez de
 * o painel conter `if (produto === 'gleads')`, ele pergunta e obedece à
 * resposta — e nunca chama uma rota que o produto não anunciou.
 *
 * Também é a resposta ao fato de nenhum produto ter registro de migrations:
 * em vez de presumir o que existe do outro lado, pergunta-se a cada hora. Se
 * a resposta mudar (uma capacidade sumiu porque alguém reverteu um deploy),
 * isso aparece como divergência em vez de virar erro 500 no meio de uma ação.
 */

export const CAMINHO_HEALTH = '/api/internal/cuscuz/v1/health';

/** Um plano como o PRODUTO o descreve. Os nomes variam; a leitura é tolerante. */
export interface PlanoDeclarado {
  id?: string;
  code?: string;
  label?: string;
  name?: string;
  preco_centavos?: number;
  price_cents?: number;
  instancias_extras?: number;
  checkout_url?: string;
  interval?: string;
}

export interface RespostaHealth {
  product_slug?: string;
  contract_versions?: number[];
  capabilities?: string[];
  plans?: PlanoDeclarado[];
  expiry_semantics?: 'materialized' | 'computed';
  period_rule?: Record<string, unknown>;
  counts?: Record<string, number | null>;
  database_ok?: boolean;
  database_error?: string | null;
  server_time?: string;
}

export interface ResultadoHandshake {
  ok: boolean;
  status: number;
  latencia_ms: number;
  contract_version: number;
  capabilities: string[];
  database_ok: boolean | null;
  planos?: number;
  erro?: string;
  mudou?: string[];
}

export async function executarHandshake(params: {
  productId: string;
  productSlug: string;
  baseUrl: string;
  capabilitiesAtuais?: string[];
}): Promise<ResultadoHandshake> {
  const inicio = Date.now();

  const resposta = await chamarProduto<RespostaHealth>({
    productId: params.productId,
    baseUrl: params.baseUrl,
    caminho: CAMINHO_HEALTH,
    timeoutMs: 10_000,
  });

  const latencia = Date.now() - inicio;

  const registrar = async (ok: boolean, erro: string | null, reportado: unknown) => {
    await supabaseService.from('product_health_checks').insert({
      product_id: params.productId,
      ok,
      latency_ms: latencia,
      http_status: resposta.status || null,
      contract_version: ok ? 1 : null,
      reported: reportado ?? null,
      error: erro,
    });
  };

  if (!resposta.ok || !resposta.data) {
    const erro = resposta.error ?? `HTTP ${resposta.status}`;
    await registrar(false, erro, null);
    return {
      ok: false,
      status: resposta.status,
      latencia_ms: latencia,
      contract_version: 0,
      capabilities: [],
      database_ok: null,
      erro,
    };
  }

  const h = resposta.data;
  const capabilities = Array.isArray(h.capabilities) ? h.capabilities : [];
  // Maior versão que ambos os lados entendem. Hoje o Cuscuz fala só a 1.
  const versao = Math.max(0, ...(h.contract_versions ?? []).filter((v) => v === 1));

  const antes = new Set(params.capabilitiesAtuais ?? []);
  const depois = new Set(capabilities);
  const mudou = [
    ...[...depois].filter((c) => !antes.has(c)).map((c) => `+${c}`),
    ...[...antes].filter((c) => !depois.has(c)).map((c) => `-${c}`),
  ];

  await supabaseService
    .from('products')
    .update({
      contract_version: versao,
      capabilities_json: capabilities,
      ...(h.expiry_semantics ? { expiry_semantics: h.expiry_semantics } : {}),
      ...(h.period_rule ? { period_rule_json: h.period_rule } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.productId);

  // O produto é quem sabe quais planos ele vende. Guardar aqui é o que permite
  // a oferta apontar para um `plan_code` que existe de verdade do outro lado.
  const planos = await guardarPlanos(params.productId, h.plans);

  // O handshake reescreve capabilities e contract_version: o cache de
  // produtos tem que cair junto, senão o roteamento e a sincronização
  // seguiriam decidindo pelo retrato anterior.
  invalidarProdutos();

  await registrar(true, null, h as unknown as Record<string, unknown>);

  return {
    ok: true,
    status: resposta.status,
    latencia_ms: latencia,
    contract_version: versao,
    capabilities,
    database_ok: h.database_ok ?? null,
    planos,
    ...(mudou.length > 0 ? { mudou } : {}),
  };
}

/**
 * Espelha o catálogo de planos do produto em `plans` e `plan_prices`.
 *
 * Antes disso o Cuscuz descartava o campo `plans` do /health, e `plans` ficava
 * vazia. A consequência aparecia tarde: `payments.plan_code` nascia nulo, a
 * oferta não tinha a que plano apontar, e não havia como dizer ao produto QUAL
 * plano liberar numa compra.
 *
 * O preço vai para `plan_prices` com vigência, e não para uma coluna em
 * `plans`: trocar o preço não pode reescrever o faturamento do trimestre
 * passado. Linha nova só entra quando o valor realmente mudou.
 */
async function guardarPlanos(
  productId: string,
  declarados: PlanoDeclarado[] | undefined,
): Promise<number> {
  if (!Array.isArray(declarados) || declarados.length === 0) return 0;

  let gravados = 0;

  for (const plano of declarados) {
    const code = (plano.code ?? plano.id ?? '').trim();
    if (!code) continue;

    const nome = plano.name ?? plano.label ?? code;
    const limites: Record<string, unknown> = {};
    if (plano.instancias_extras != null) limites.instancias_extras = plano.instancias_extras;
    if (plano.checkout_url) limites.checkout_url = plano.checkout_url;

    const { error } = await supabaseService.from('plans').upsert(
      {
        product_id: productId,
        code,
        name: nome,
        limits_json: limites,
        active: true,
      },
      { onConflict: 'product_id,code' },
    );
    if (error) {
      console.error(`[handshake] plano ${code}: ${error.message}`);
      continue;
    }
    gravados++;

    const centavos = plano.preco_centavos ?? plano.price_cents;
    if (centavos == null) continue;

    const intervalo = plano.interval === 'year' || plano.interval === 'one_time' ? plano.interval : 'month';

    const { data: vigente } = await supabaseService
      .from('plan_prices')
      .select('id, price_cents')
      .eq('product_id', productId)
      .eq('plan_code', code)
      .eq('interval', intervalo)
      .is('effective_to', null)
      .maybeSingle();

    const atual = vigente as { id: string; price_cents: number } | null;
    if (atual?.price_cents === centavos) continue;

    const hoje = new Date().toISOString().slice(0, 10);

    // Fecha a vigência anterior antes de abrir a nova: duas linhas abertas para
    // o mesmo plano fariam o MRR contar o preço duas vezes.
    if (atual) {
      await supabaseService.from('plan_prices').update({ effective_to: hoje }).eq('id', atual.id);
    }

    await supabaseService.from('plan_prices').upsert(
      {
        product_id: productId,
        plan_code: code,
        interval: intervalo,
        price_cents: centavos,
        effective_from: hoje,
      },
      { onConflict: 'product_id,plan_code,interval,effective_from' },
    );
  }

  return gravados;
}
