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

export interface Roteamento {
  productId: string | null;
  status: StatusRoteamento;
  motivo: string;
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
      return { productId: distintos[0]!, status: 'routed', motivo: 'refId de conta conhecida' };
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
      return { productId: distintos[0]!, status: 'routed', motivo: 'e-mail de cliente conhecido' };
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
 * Atribui um evento sem dono a um produto e APRENDE a oferta.
 *
 * O "aprender" é o ponto: sem isso, cada evento da mesma oferta nova exigiria
 * uma atribuição manual. Com isso, atribuir uma vez resolve a oferta para
 * sempre — e os eventos pendentes dela são reprocessados junto.
 */
export async function atribuirEvento(params: {
  eventoId: string;
  productId: string;
  aprenderOferta: boolean;
}): Promise<{ atribuidos: number; ofertaAprendida: string | null }> {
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
      },
      { onConflict: 'gateway_id,external_offer_id' },
    );
    ofertaAprendida = ev.external_offer_id;
  }

  // Atribui este evento e, se a oferta foi aprendida, todos os outros dela que
  // estavam na mesma situação.
  const alvo = supabaseService
    .from('billing_events')
    .update({
      product_id: params.productId,
      routing_status: 'routed',
      routing_reason: ofertaAprendida ? 'oferta atribuída manualmente' : 'atribuído manualmente',
      processed_at: null, // volta para a fila: agora tem a quem pertencer
    })
    .neq('routing_status', 'routed');

  const { data: afetados, error } = ofertaAprendida
    ? await alvo.eq('gateway_id', ev.gateway_id).eq('external_offer_id', ofertaAprendida).select('id')
    : await alvo.eq('id', ev.id).select('id');

  if (error) throw new Error(error.message);

  return { atribuidos: (afetados ?? []).length, ofertaAprendida };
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
