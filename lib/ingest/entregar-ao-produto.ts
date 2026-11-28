import { supabaseService } from '@/lib/supabase/service';
import { chamarProduto } from '@/lib/connector/client';
import { entregarHospedado } from '@/lib/hosted/entrega';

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
 *   hosted     — produto sem backend: o Cuscuz cria/estende a conta aqui
 */

export type ResultadoEntrega =
  | {
      entregue: true;
      via: 'apply' | 'conta' | 'revogacao' | 'replay_raw';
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

/**
 * Eventos que TIRAM o acesso.
 *
 * `refund_requested` entra junto com o reembolso consumado de propósito: na
 * Cakto, entre pedir e sair o dinheiro passam dias, e é justamente nesses dias
 * que o acesso continuava valendo. Se o pedido for negado, a reativação é um
 * clique — enquanto o inverso, descobrir semanas depois que alguém usou o
 * produto inteiro de graça, não tem conserto.
 *
 * `subscription_canceled` fica de FORA: cancelar é não renovar, e o período já
 * pago continua valendo. Cortar ali seria tirar o que o cliente comprou e
 * transformar um cancelamento educado em pedido de reembolso.
 */
const EVENTOS_DE_REVOGACAO = new Set([
  'refund_requested',
  'refund',
  'chargeback',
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
    .select('id, product_id, env, event_type, normalized_json, delivered_at, gateways(slug)')
    .eq('id', eventoId)
    .maybeSingle();

  const evento = ev as unknown as {
    id: string;
    product_id: string | null;
    env: string;
    event_type: string | null;
    normalized_json: { event?: string; data?: Record<string, unknown> } | null;
    delivered_at: string | null;
    gateways: { slug: string } | null;
  } | null;

  if (!evento?.product_id) return { entregue: false, motivo: 'evento sem produto' };

  /*
   * Evento já entregue não é entregue de novo.
   *
   * `processarEvento` só marca `processed_at` DEPOIS da entrega e do e-mail.
   * Um reinício de container no meio — ou uma falha no e-mail — deixa o evento
   * com `processed_at` nulo e o cron o reprocessa: sem esta porta, a segunda
   * passada chamaria `/plan` outra vez e a cota do cliente dobraria. O carimbo
   * é escrito aqui, no instante da escrita lá fora, e não no fim da função que
   * chama.
   */
  if (evento.delivered_at) {
    return { entregue: false, motivo: `já entregue em ${evento.delivered_at}` };
  }
  if (!evento.event_type || !evento.normalized_json?.data) {
    return { entregue: false, motivo: 'evento sem corpo normalizado' };
  }

  const { data: p } = await supabaseService
    .from('products')
    .select('id, slug, base_url, delivery_mode, capabilities_json, period_rule_json')
    .eq('id', evento.product_id)
    .maybeSingle();

  const produto = p as (ProdutoEntrega & { period_rule_json: Record<string, unknown> | null }) | null;
  if (!produto) return { entregue: false, motivo: 'produto não encontrado' };

  /*
   * Produto hospedado: o Cuscuz é o backend de contas dele (ver
   * lib/hosted/entrega.ts e a migration 0029). Não há HTTP nem capacidade a
   * conferir — a escrita é nas tabelas hosted_* daqui mesmo.
   */
  if (produto.delivery_mode === 'hosted') {
    return entregarHospedado({
      produto: { id: produto.id, slug: produto.slug, period_rule_json: produto.period_rule_json },
      eventoId,
      eventType: evento.event_type,
      dados: evento.normalized_json.data,
    });
  }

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
      /*
       * Revogação vem antes da liberação porque os dois caminhos olham eventos
       * diferentes, e o de baixo recusaria um reembolso com "não libera
       * acesso" — que era, literalmente, o que acontecia: o reembolso chegava,
       * virava linha no armazém e o acesso seguia de pé até alguém desativar a
       * conta à mão no admin do produto.
       */
      if (EVENTOS_DE_REVOGACAO.has(evento.event_type)) {
        if (!capacidades.includes('account.set_active')) {
          return { entregue: false, motivo: `${evento.event_type}: produto não declara account.set_active` };
        }
        return revogarPorConta({
          produto,
          eventoId,
          eventType: evento.event_type,
        });
      }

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
    await marcarEntregue(eventoId, produto.id);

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
    .select('customer_email, customer_name, gateway_id, external_offer_id, external_order_id')
    .eq('id', params.eventoId)
    .maybeSingle();

  const info = ev as {
    customer_email: string | null;
    customer_name: string | null;
    gateway_id: string;
    external_offer_id: string | null;
    external_order_id: string | null;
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
    const ativacao = await chamarProduto<{ ja_aplicado?: boolean }>({
      productId: params.produto.id,
      baseUrl: params.produto.base_url,
      caminho: `/api/internal/cuscuz/v1/users/${encodeURIComponent(externalUserId)}/plan`,
      metodo: 'POST',
      corpo: {
        plan_id: planCode,
        /*
         * A chave identifica a COMPRA, não a chamada.
         *
         * `sub:` quando há assinatura, porque `subscription_renewed` chega todo
         * mês para a mesma e somar a cada renovação daria +2 instâncias por mês
         * a quem comprou "+2 instâncias", para sempre. Compra avulsa cai no
         * pedido, que é único por compra. O id do evento é o último recurso: ele
         * distingue entregas, não compras.
         */
        idempotency_key: chaveDaCompra(params.dados, info.external_order_id, params.eventoId),
      },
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
    } else if (ativacao.data?.ja_aplicado) {
      partes.push(`plano ${planCode} já estava aplicado nesta compra`);
    } else {
      partes.push(`plano ${planCode} liberado`);
      await supabaseService
        .from('product_accounts')
        .update({ plan_slug: planCode, is_active: true, last_synced_at: new Date().toISOString() })
        .eq('product_id', params.produto.id)
        .eq('external_user_id', externalUserId);
    }
  }

  await marcarEntregue(params.eventoId, params.produto.id);

  return {
    entregue: true,
    via: 'conta',
    externalUserId,
    senhaInicial: criacao.data.criado ? criacao.data.senha : null,
    detalhe: partes.join('; '),
  };
}

/**
 * Chave da compra para o produto deduplicar a liberação.
 *
 * Ordem: assinatura, pedido, evento. A assinatura vem primeiro porque é a
 * única que sobrevive à renovação — é ela que diz "é a mesma compra do mês
 * passado".
 */
function chaveDaCompra(
  dados: Record<string, unknown>,
  orderId: string | null,
  eventoId: string,
): string {
  const sub = dados.subscription;
  if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
    const id = (sub as Record<string, unknown>).id;
    if (id != null && String(id).trim()) return `sub:${String(id).trim()}`;
  }
  if (orderId?.trim()) return `pedido:${orderId.trim()}`;
  return `evt:${eventoId}`;
}

/**
 * Carimba a entrega no instante em que a escrita lá fora aconteceu.
 *
 * `processarEvento` também grava isto no fim, junto com `processed_at`. A
 * diferença é a janela: entre a escrita no produto e aquele update cabem uma
 * cobrança de e-mail e um reinício de container, e é exatamente aí que a
 * entrega era repetida.
 */
async function marcarEntregue(eventoId: string, productId: string): Promise<void> {
  await supabaseService
    .from('billing_events')
    .update({ delivered_at: new Date().toISOString(), delivered_product_id: productId })
    .eq('id', eventoId);
}

/**
 * Tira o acesso de quem pediu o dinheiro de volta.
 *
 * Só o acesso: a cota, as instâncias e os flows ficam como estão. Se o
 * reembolso for negado — ou se o cliente voltar a comprar, o que reativa a
 * conta na liberação — ele encontra tudo onde deixou. Apagar na hora do
 * reembolso tornaria irreversível uma decisão que a Cakto ainda pode reverter.
 */
async function revogarPorConta(params: {
  produto: ProdutoEntrega;
  eventoId: string;
  eventType: string;
}): Promise<ResultadoEntrega> {
  const { data: ev } = await supabaseService
    .from('billing_events')
    .select('customer_email, external_order_id')
    .eq('id', params.eventoId)
    .maybeSingle();

  const info = ev as { customer_email: string | null; external_order_id: string | null } | null;
  if (!info?.customer_email) return { entregue: false, motivo: 'evento sem e-mail de cliente' };

  const { data: c } = await supabaseService
    .from('product_accounts')
    .select('id, external_user_id')
    .eq('product_id', params.produto.id)
    .eq('email_normalized', info.customer_email.trim().toLowerCase())
    .maybeSingle();

  const conta = c as { id: string; external_user_id: string | null } | null;

  /*
   * Sem conta espelhada não há o que revogar, e isso NÃO é erro: acontece com
   * quem pediu reembolso antes de a entrega estar ligada. Tratar como falha
   * encheria a tela de integração de vermelho em cima de um estado correto.
   */
  if (!conta?.external_user_id) {
    return { entregue: false, motivo: `cliente não tem conta em ${params.produto.slug}` };
  }

  const r = await chamarProduto<{ is_active: boolean; mudou: boolean }>({
    productId: params.produto.id,
    baseUrl: params.produto.base_url,
    caminho: `/api/internal/cuscuz/v1/users/${encodeURIComponent(conta.external_user_id)}/active`,
    metodo: 'POST',
    corpo: {
      is_active: false,
      // O motivo viaja junto para o produto poder registrar POR QUE o acesso
      // caiu — "conta desativada" sem causa vira chamado de suporte.
      motivo: `${params.eventType}${info.external_order_id ? ` · pedido ${info.external_order_id}` : ''}`,
    },
    timeoutMs: 30_000,
  });

  if (!r.ok) throw new Error(r.error ?? `o produto respondeu ${r.status} ao revogar o acesso`);

  await supabaseService
    .from('product_accounts')
    .update({ is_active: false, last_synced_at: new Date().toISOString() })
    .eq('id', conta.id);

  await marcarEntregue(params.eventoId, params.produto.id);

  return {
    entregue: true,
    via: 'revogacao',
    externalUserId: conta.external_user_id,
    detalhe: r.data?.mudou === false ? 'conta já estava desativada' : 'acesso revogado',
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
