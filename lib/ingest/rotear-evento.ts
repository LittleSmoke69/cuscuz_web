import { supabaseService } from '@/lib/supabase/service';
import { emailValido, normalizarEmail } from '@/lib/identity/normalize';
import { comCache, invalidar, TTL } from '@/lib/cache/memoria';

/**
 * Descobre a qual produto um evento pertence.
 *
 * Com um endereço de webhook por gateway, o produto não vem mais do caminho da
 * URL — ele é deduzido do conteúdo. A ordem abaixo vai do sinal mais forte ao
 * mais fraco, e PARA no primeiro que resolve:
 *
 *   1. oferta mapeada        — explícito, é o caminho normal
 *   2. e-mail já conhecido   — o cliente já tem conta em exatamente um produto
 *   3. produto único         — só um produto usa este gateway
 *
 * Nada de "chuta o mais provável". Se dois produtos poderiam ser, o evento
 * fica como `ambiguous`; se nenhum casa, `unrouted`. Nos dois casos ele é
 * GRAVADO e aparece na tela de integração para atribuição manual — e a
 * atribuição grava a oferta, de modo que o mesmo evento nunca volte a ficar
 * sem dono.
 *
 * Isso importa porque o caso comum de "sem dono" é inocente: alguém criou uma
 * oferta nova no painel do gateway e ninguém avisou o Cuscuz.
 */

export type StatusRoteamento = 'routed' | 'unrouted' | 'ambiguous';

/**
 * Regras de atribuição, da mais forte para a mais fraca.
 *
 * A ordem é o que torna a correção possível: aprender uma oferta PODE
 * sobrescrever o que `email` ou `gateway_unico` decidiram, porque a oferta é um
 * sinal mais forte — e NÃO pode sobrescrever `manual`, porque ali alguém olhou
 * e decidiu. Sem registrar qual regra decidiu, a única alternativa seria ou não
 * corrigir nada (foi o que aconteceu) ou corrigir tudo, inclusive o que uma
 * pessoa havia atribuído à mão.
 */
export const FORCA_DA_REGRA = {
  manual: 100,
  /*
   * Evento puxado da API do PRÓPRIO produto: o dono não é deduzido, é de onde
   * o dado veio. Mais forte que a oferta de propósito — se o ZapTurboMax
   * devolve um evento na API dele, ele é do ZapTurboMax, por mais que a tabela
   * de ofertas diga outra coisa; nesse caso quem está errada é a tabela.
   */
  produto: 90,
  oferta: 80,
  ref: 60,
  email: 40,
  gateway_unico: 20,
} as const;

export type RegraRoteamento = keyof typeof FORCA_DA_REGRA;

export interface Roteamento {
  productId: string | null;
  status: StatusRoteamento;
  motivo: string;
  regra?: RegraRoteamento | null;
  offerId?: string | null;
}

export async function rotearEvento(params: {
  gatewayId: string;
  externalOfferId: string | null;
  customerEmail: string | null;
  refId: string | null;
}): Promise<Roteamento> {
  // ── 1. Oferta mapeada ────────────────────────────────────────────────────
  if (params.externalOfferId) {
    const { data } = await supabaseService
      .from('offers')
      .select('id, product_id')
      .eq('gateway_id', params.gatewayId)
      .eq('external_offer_id', params.externalOfferId)
      .maybeSingle();

    const oferta = data as { id: string; product_id: string | null } | null;
    if (oferta?.product_id) {
      await supabaseService.rpc('bump_offer', { p_id: oferta.id }).then(
        () => {},
        () => {}, // contador é informativo; falhar aqui não pode travar o evento
      );
      return {
        productId: oferta.product_id,
        status: 'routed',
        motivo: `oferta ${params.externalOfferId} mapeada`,
        regra: 'oferta',
        offerId: oferta.id,
      };
    }
  }

  // ── 2. refId já conhecido ────────────────────────────────────────────────
  // `refId` é o profiles.id DENTRO de um produto. Se ele casa com uma conta
  // espelhada, o produto está dito sem ambiguidade.
  if (params.refId) {
    const { data } = await supabaseService
      .from('product_accounts')
      .select('product_id')
      .eq('external_user_id', params.refId)
      .limit(2);

    const contas = (data ?? []) as { product_id: string }[];
    const distintos = [...new Set(contas.map((c) => c.product_id))];
    if (distintos.length === 1) {
      return {
        productId: distintos[0]!,
        status: 'routed',
        motivo: 'refId de conta conhecida',
        regra: 'ref',
      };
    }
  }

  // ── 3. E-mail já conhecido ───────────────────────────────────────────────
  if (emailValido(params.customerEmail)) {
    const { data } = await supabaseService
      .from('product_accounts')
      .select('product_id')
      .eq('email_normalized', normalizarEmail(params.customerEmail))
      .limit(5);

    const distintos = [...new Set(((data ?? []) as { product_id: string }[]).map((c) => c.product_id))];
    if (distintos.length === 1) {
      return {
        productId: distintos[0]!,
        status: 'routed',
        motivo: 'e-mail de cliente conhecido',
        regra: 'email',
      };
    }
    if (distintos.length > 1) {
      // O mesmo e-mail em dois produtos é comum (é a base da identidade
      // cross-produto). Aqui ele não ajuda a decidir, e inventar seria pior.
      return {
        productId: null,
        status: 'ambiguous',
        motivo: `e-mail existe em ${distintos.length} produtos; oferta não mapeada`,
      };
    }
  }

  // ── 4. Produto único neste gateway ───────────────────────────────────────
  //
  // Produtos e gateways são dado de referência: poucas linhas, lidas em TODO
  // evento que chega sem oferta mapeada. Um minuto de cache elimina essa
  // releitura; cadastrar produto no painel invalida na hora.
  const produtos = await comCache('produtos:ativos', TTL.referencia, async () => {
    const { data } = await supabaseService
      .from('products')
      .select('id, slug, architecture_json')
      .eq('is_active', true);
    return (data ?? []) as { id: string; slug: string; architecture_json: { gateways?: string[] } }[];
  });

  const gatewaySlug = await comCache(`gateway:slug:${params.gatewayId}`, TTL.referencia, async () => {
    const { data } = await supabaseService
      .from('gateways')
      .select('slug')
      .eq('id', params.gatewayId)
      .maybeSingle();
    return (data as { slug: string } | null)?.slug ?? null;
  });

  const candidatos = produtos.filter(
    (p) =>
      gatewaySlug &&
      Array.isArray(p.architecture_json?.gateways) &&
      p.architecture_json.gateways.includes(gatewaySlug),
  );

  if (candidatos.length === 1) {
    return {
      productId: candidatos[0]!.id,
      status: 'routed',
      motivo: `único produto que usa ${gatewaySlug}`,
      regra: 'gateway_unico',
    };
  }

  return {
    productId: null,
    status: candidatos.length > 1 ? 'ambiguous' : 'unrouted',
    motivo:
      candidatos.length > 1
        ? `${candidatos.length} produtos usam ${gatewaySlug} e a oferta ${params.externalOfferId ?? '(ausente)'} não está mapeada`
        : `oferta ${params.externalOfferId ?? '(ausente)'} não mapeada e cliente desconhecido`,
  };
}

/**
 * Atribui um evento a um produto e APRENDE a oferta.
 *
 * O "aprender" é o ponto: sem isso, cada evento da mesma oferta nova exigiria
 * uma atribuição manual. Com isso, atribuir uma vez resolve a oferta para
 * sempre — e os eventos dela são reclassificados junto.
 *
 * A versão anterior só reclassificava eventos que ainda estavam SEM dono
 * (`.neq('routing_status','routed')`), e foi exatamente isso que deixou um
 * evento da oferta `zwomhe2` (ZapFlows) preso no ZapTurboMax: ele chegou antes
 * de a oferta existir, foi roteado pela regra fraca "e-mail de cliente
 * conhecido" — o cliente tinha conta no ZTM — e, quando a oferta foi aprendida,
 * ficou de fora da correção por já estar `routed`.
 *
 * Agora a decisão é por FORÇA da regra, não por status:
 *
 *   - regra mais fraca que `oferta` (email, ref, gateway_unico, ou desconhecida
 *     em evento anterior a 0015) → corrige;
 *   - `manual` → nunca mexe, alguém olhou e decidiu;
 *   - já ENTREGUE a outro produto → não reescreve; abre divergência, porque o
 *     banco não pode afirmar um dono que contradiz o que já foi escrito lá fora.
 */
export async function atribuirEvento(params: {
  eventoId: string;
  productId: string;
  aprenderOferta: boolean;
  planCode?: string | null;
}): Promise<{
  atribuidos: number;
  ofertaAprendida: string | null;
  corrigidos: { id: string; de: string | null; regra: string | null }[];
  conflitos: { id: string; entregueA: string }[];
}> {
  const { data } = await supabaseService
    .from('billing_events')
    .select('id, gateway_id, external_offer_id')
    .eq('id', params.eventoId)
    .maybeSingle();

  const ev = data as { id: string; gateway_id: string; external_offer_id: string | null } | null;
  if (!ev) throw new Error('Evento não encontrado');

  let ofertaAprendida: string | null = null;

  if (params.aprenderOferta && ev.external_offer_id) {
    await supabaseService.from('offers').upsert(
      {
        product_id: params.productId,
        gateway_id: ev.gateway_id,
        external_offer_id: ev.external_offer_id,
        origem: 'aprendida',
        ...(params.planCode ? { plan_code: params.planCode } : {}),
      },
      { onConflict: 'gateway_id,external_offer_id' },
    );
    ofertaAprendida = ev.external_offer_id;
  }

  // ── Sem oferta aprendida: só este evento, e ele passa a ser `manual` ──────
  if (!ofertaAprendida) {
    const { error } = await supabaseService
      .from('billing_events')
      .update({
        product_id: params.productId,
        routing_status: 'routed',
        routing_rule: 'manual',
        routing_reason: 'atribuído manualmente',
        processed_at: null,
      })
      .eq('id', ev.id);
    if (error) throw new Error(error.message);
    return { atribuidos: 1, ofertaAprendida: null, corrigidos: [], conflitos: [] };
  }

  // ── Com oferta aprendida: todos os eventos dela entram na revisão ─────────
  const { data: irmaos, error: erroLeitura } = await supabaseService
    .from('billing_events')
    .select('id, product_id, routing_rule, routing_status, delivered_at, delivered_product_id')
    .eq('gateway_id', ev.gateway_id)
    .eq('external_offer_id', ofertaAprendida);

  if (erroLeitura) throw new Error(erroLeitura.message);

  type Irmao = {
    id: string;
    product_id: string | null;
    routing_rule: RegraRoteamento | null;
    routing_status: StatusRoteamento;
    delivered_at: string | null;
    delivered_product_id: string | null;
  };

  const aAtribuir: string[] = [];
  const corrigidos: { id: string; de: string | null; regra: string | null }[] = [];
  const conflitos: { id: string; entregueA: string }[] = [];

  for (const linha of (irmaos ?? []) as Irmao[]) {
    if (linha.product_id === params.productId) continue; // já certo

    // Atribuição humana vence a aprendizagem automática, sempre. Se a pessoa
    // atribuiu a outro produto, é ela que sabe — e sobrescrever faria o painel
    // desfazer em silêncio uma decisão tomada na tela.
    if (linha.routing_rule === 'manual' && linha.id !== ev.id) continue;

    // Entrega já feita a outro produto: o mundo lá fora não volta atrás.
    if (linha.delivered_at && linha.delivered_product_id && linha.delivered_product_id !== params.productId) {
      conflitos.push({ id: linha.id, entregueA: linha.delivered_product_id });
      continue;
    }

    const forcaAtual = linha.routing_rule ? FORCA_DA_REGRA[linha.routing_rule] : 0;
    if (linha.id !== ev.id && forcaAtual > FORCA_DA_REGRA.oferta) continue;

    aAtribuir.push(linha.id);
    if (linha.product_id) corrigidos.push({ id: linha.id, de: linha.product_id, regra: linha.routing_rule });
  }

  if (aAtribuir.length === 0) {
    return { atribuidos: 0, ofertaAprendida, corrigidos: [], conflitos };
  }

  const { data: afetados, error } = await supabaseService
    .from('billing_events')
    .update({
      product_id: params.productId,
      routing_status: 'routed',
      routing_rule: 'oferta',
      routing_reason: `oferta ${ofertaAprendida} atribuída manualmente`,
      processed_at: null, // volta para a fila: o dono mudou, o processamento também
    })
    .in('id', aAtribuir)
    .select('id');

  if (error) throw new Error(error.message);

  // Reatribuição que tira receita de um produto e dá a outro não pode passar
  // despercebida: o pagamento já gravado continua apontando para o dono antigo
  // até o reprocessamento rodar, e alguém precisa poder conferir.
  if (corrigidos.length > 0) {
    await supabaseService
      .from('drift_findings')
      .upsert(
        corrigidos.map((c) => ({
          product_id: params.productId,
          kind: 'offer_product_mismatch',
          severity: 'warn',
          // `fingerprint` é UNIQUE por produto: reatribuir a mesma oferta de
          // novo atualiza a mesma linha em vez de encher a tela de repetições.
          fingerprint: `offer_product_mismatch:${c.id}`,
          cuscuz_json: {
            evento: c.id,
            oferta: ofertaAprendida,
            produto_novo: params.productId,
            explicacao:
              'Evento roteado por regra mais fraca e corrigido quando a oferta foi mapeada. Confira o pagamento associado, que ainda aponta para o dono anterior até o reprocessamento.',
          },
          product_json: { produto_anterior: c.de, regra_anterior: c.regra },
        })),
        { onConflict: 'product_id,fingerprint' },
      )
      .then(
        () => {},
        () => {}, // registrar divergência não pode travar a correção em si
      );
  }

  return {
    atribuidos: (afetados ?? []).length,
    ofertaAprendida,
    corrigidos,
    conflitos,
  };
}

/**
 * Derruba o cache de produtos. Chamar ao criar, editar ou desativar produto.
 *
 * Sem isto, um produto recém-cadastrado levaria até um minuto para entrar no
 * roteamento — e, pior, um produto desativado continuaria recebendo evento
 * nesse intervalo.
 */
export function invalidarProdutos(): void {
  invalidar('produtos:');
}
