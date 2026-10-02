import { supabaseService } from '@/lib/supabase/service';
import { chamarProduto } from '@/lib/connector/client';

/**
 * Entrega o evento ao produto para ele criar a conta e liberar o plano.
 *
 * O Cuscuz NÃO cria conta nem decide plano. Ele entrega o evento normalizado e
 * o produto aplica com o código que já tem — a inferência de instâncias por
 * valor pago do ZapTurboMax, a senha inicial do GLeads, os efeitos colaterais
 * de boas-vindas. Reimplementar isso aqui criaria duas fontes de verdade para
 * "o que este cliente comprou", e elas divergiriam na primeira oferta nova.
 *
 * `delivery_mode` manda:
 *   off        — não entrega (o produto ainda recebe direto do gateway)
 *   shadow     — calcula tudo e NÃO entrega: é o período de conferência
 *   replay_raw — reenvia o corpo bruto à rota de webhook que o produto já tem
 *   apply      — chama /v1/billing/apply com o evento normalizado
 */

export type ResultadoEntrega =
  | {
      entregue: true;
      via: 'apply' | 'conta' | 'replay_raw';
      externalUserId: string | null;
      /** Senha inicial, quando a conta foi criada agora. Só trafega até o e-mail. */
      senhaInicial?: string | null;
      detalhe?: string;
    }
  | { entregue: false; motivo: string };

/** Eventos que liberam acesso. Reembolso e chargeback não criam conta. */
const EVENTOS_DE_LIBERACAO = new Set([
  'purchase_approved',
  'subscription_created',
  'subscription_renewed',
]);

interface ProdutoEntrega {
  id: string;
  slug: string;
  base_url: string;
  delivery_mode: string;
  capabilities_json: string[] | null;
}

export async function entregarEvento(eventoId: string): Promise<ResultadoEntrega> {
  const { data: ev } = await supabaseService
    .from('billing_events')
    .select('id, product_id, env, event_type, normalized_json, gateways(slug)')
    .eq('id', eventoId)
    .maybeSingle();

  const evento = ev as unknown as {
    id: string;
    product_id: string | null;
    env: string;
    event_type: string | null;
    normalized_json: { event?: string; data?: Record<string, unknown> } | null;
    gateways: { slug: string } | null;
  } | null;

  if (!evento?.product_id) return { entregue: false, motivo: 'evento sem produto' };
  if (!evento.event_type || !evento.normalized_json?.data) {
    return { entregue: false, motivo: 'evento sem corpo normalizado' };
  }

  const { data: p } = await supabaseService
    .from('products')
    .select('id, slug, base_url, delivery_mode, capabilities_json')
    .eq('id', evento.product_id)
    .maybeSingle();

  const produto = p as ProdutoEntrega | null;
  if (!produto) return { entregue: false, motivo: 'produto não encontrado' };

  if (produto.delivery_mode === 'off') {
    return { entregue: false, motivo: 'entrega desligada para este produto' };
  }
  if (produto.delivery_mode === 'shadow') {
    // Período de sombra: tudo foi calculado, nada sai. É o que permite
    // comparar o que o Cuscuz FARIA com o que o produto fez de fato, antes de
    // confiar a ele o caminho do dinheiro.
    return { entregue: false, motivo: 'modo sombra: calculado, não entregue' };
  }

  if (produto.delivery_mode === 'apply') {
    const capacidades = Array.isArray(produto.capabilities_json) ? produto.capabilities_json : [];

    /*
     * Dois contratos de escrita, e o produto escolhe pelo que declara.
     *
     * `billing_apply` é o contrato gordo: o Cuscuz manda o evento inteiro e o
     * produto aplica com a lógica que já tem (tiers por valor pago, cota,
     * boas-vindas). ZapTurboMax e GLeads têm isso porque já tinham faturamento.
     *
     * O ZapFlows não tem — nunca teve billing. Ele declara as peças soltas:
     * `account.create` e `account.activate_plan`. Antes desta ramificação, a
     * entrega para ele parava em "produto não declara billing_apply" mesmo com
     * o modo em `apply`: um beco sem saída, porque nenhuma configuração do
     * painel resolveria. Compor as peças é o que torna o conjunto declarado
     * suficiente.
     */
    if (!capacidades.includes('billing_apply')) {
      if (capacidades.includes('account.create')) {
        return entregarPorConta({
          produto,
          capacidades,
          eventoId,
          eventType: evento.event_type,
          dados: evento.normalized_json.data,
        });
      }
      return {
        entregue: false,
        motivo: 'produto não declara billing_apply nem account.create',
      };
    }

    const r = await chamarProduto<{
      applied: boolean;
      reason?: string;
      external_user_id?: string | null;
    }>({
      productId: produto.id,
      baseUrl: produto.base_url,
      caminho: '/api/internal/cuscuz/v1/billing/apply',
      metodo: 'POST',
      corpo: {
        event: evento.event_type,
        data: evento.normalized_json.data,
        gateway: evento.gateways?.slug ?? 'cakto',
        env: evento.env,
      },
      timeoutMs: 45_000,
    });

    if (!r.ok) throw new Error(r.error ?? `o produto respondeu ${r.status}`);

    const externalUserId = r.data?.external_user_id ?? null;

    // Amarra a conta espelhada ao id local do produto. Sem isso ela fica sem
    // `external_user_id` até a próxima sincronização, e pagamentos seguintes
    // não acham o dono.
    if (externalUserId) await amarrarConta(produto.id, eventoId, externalUserId);

    return {
      entregue: true,
      via: 'apply',
      externalUserId,
      ...(r.data?.applied === false ? { detalhe: r.data.reason ?? 'não aplicado' } : {}),
    };
  }

  if (produto.delivery_mode === 'replay_raw') {
    return { entregue: false, motivo: 'replay_raw ainda não implementado nesta rota' };
  }

  return { entregue: false, motivo: `modo desconhecido: ${produto.delivery_mode}` };
}

/**
 * Entrega compondo as capacidades de conta, para quem não tem `billing_apply`.
 *
 * Ordem: cria a conta (idempotente do lado do produto — e-mail que já existe
 * volta com `criado: false`), depois libera o plano que a OFERTA diz ter sido
 * vendido. O plano vem da oferta e não do valor pago de propósito: inferir
 * plano por preço é o que faz um cliente que pagou com desconto receber menos
 * do que comprou.
 */
async function entregarPorConta(params: {
  produto: ProdutoEntrega;
  capacidades: string[];
  eventoId: string;
  eventType: string;
  dados: Record<string, unknown>;
}): Promise<ResultadoEntrega> {
  if (!EVENTOS_DE_LIBERACAO.has(params.eventType)) {
    return { entregue: false, motivo: `${params.eventType} não libera acesso` };
  }

  const { data: ev } = await supabaseService
    .from('billing_events')
    .select('customer_email, customer_name, gateway_id, external_offer_id')
    .eq('id', params.eventoId)
    .maybeSingle();

  const info = ev as {
    customer_email: string | null;
    customer_name: string | null;
    gateway_id: string;
    external_offer_id: string | null;
  } | null;

  if (!info?.customer_email) return { entregue: false, motivo: 'evento sem e-mail de cliente' };

  // ── 1. conta ────────────────────────────────────────────────────────────
  const criacao = await chamarProduto<{
    external_user_id: string;
    criado: boolean;
    senha: string | null;
  }>({
    productId: params.produto.id,
    baseUrl: params.produto.base_url,
    caminho: '/api/internal/cuscuz/v1/users',
    metodo: 'POST',
    corpo: { email: info.customer_email, nome: info.customer_name },
    timeoutMs: 30_000,
  });

  if (!criacao.ok || !criacao.data?.external_user_id) {
    throw new Error(criacao.error ?? `o produto respondeu ${criacao.status} ao criar a conta`);
  }

  const externalUserId = criacao.data.external_user_id;
  await amarrarConta(params.produto.id, params.eventoId, externalUserId);

  const partes = [criacao.data.criado ? 'conta criada' : 'conta já existia'];

  // ── 2. plano ────────────────────────────────────────────────────────────
  const planCode = await planoDaOferta(info.gateway_id, info.external_offer_id);

  if (!planCode) {
    partes.push('sem plano: a oferta não aponta para nenhum');
  } else if (!params.capacidades.includes('account.activate_plan')) {
    partes.push(`plano ${planCode} não aplicado: produto não declara account.activate_plan`);
  } else {
    const ativacao = await chamarProduto<Record<string, unknown>>({
      productId: params.produto.id,
      baseUrl: params.produto.base_url,
      caminho: `/api/internal/cuscuz/v1/users/${encodeURIComponent(externalUserId)}/plan`,
      metodo: 'POST',
      corpo: { plan_id: planCode },
      timeoutMs: 30_000,
    });

    /*
     * Falha na ativação NÃO desfaz a conta criada.
     *
     * A conta é o acesso; o plano é o tamanho dele. Perder o plano deixa o
     * cliente com o mínimo e um alerta no painel — recuperável. Desfazer a
     * conta deixaria quem pagou sem nada, e a retentativa do cron recriaria
     * tudo de qualquer forma.
     */
    if (!ativacao.ok) {
      partes.push(`plano ${planCode} FALHOU: ${ativacao.error ?? `HTTP ${ativacao.status}`}`);
    } else {
      partes.push(`plano ${planCode} liberado`);
      await supabaseService
        .from('product_accounts')
        .update({ plan_slug: planCode, is_active: true, last_synced_at: new Date().toISOString() })
        .eq('product_id', params.produto.id)
        .eq('external_user_id', externalUserId);
    }
  }

  return {
    entregue: true,
    via: 'conta',
    externalUserId,
    senhaInicial: criacao.data.criado ? criacao.data.senha : null,
    detalhe: partes.join('; '),
  };
}

/** Qual plano do produto esta oferta vende. NULL = oferta ainda não mapeada. */
async function planoDaOferta(gatewayId: string, externalOfferId: string | null): Promise<string | null> {
  if (!externalOfferId) return null;
  const { data } = await supabaseService
    .from('offers')
    .select('plan_code')
    .eq('gateway_id', gatewayId)
    .eq('external_offer_id', externalOfferId)
    .maybeSingle();
  return (data as { plan_code: string | null } | null)?.plan_code ?? null;
}

/** Grava o id que o produto devolveu na conta espelhada deste cliente. */
async function amarrarConta(productId: string, eventoId: string, externalUserId: string) {
  const { data } = await supabaseService
    .from('billing_events')
    .select('customer_email')
    .eq('id', eventoId)
    .maybeSingle();

  const email = (data as { customer_email: string | null } | null)?.customer_email;
  if (!email) return;

  /*
   * Sem `.is('external_user_id', null)`: o id que o PRODUTO acabou de devolver é
   * a verdade, e a condição antiga impedia justamente consertar as contas que
   * receberam o `?ref=` do gateway por engano — elas não estavam nulas, estavam
   * erradas, e ficariam erradas para sempre.
   */
  await supabaseService
    .from('product_accounts')
    .update({ external_user_id: externalUserId, last_synced_at: new Date().toISOString() })
    .eq('product_id', productId)
    .eq('email_normalized', email.trim().toLowerCase());
}
