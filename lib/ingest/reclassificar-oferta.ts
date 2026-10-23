import { supabaseService } from '@/lib/supabase/service';
import { atribuirEvento } from '@/lib/ingest/rotear-evento';
import { processarEvento } from '@/lib/ingest/process-event';

/**
 * Mapear uma oferta na tela de Ofertas vale também para o que JÁ chegou.
 *
 * Sem isto, quem mapeava a oferta depois da primeira venda via os eventos
 * continuarem "sem dono" na Integração: o mapa só era consultado por eventos
 * novos. Aqui a oferta recém-mapeada passa pela mesma revisão da atribuição
 * manual (`atribuirEvento`), que respeita a hierarquia das regras — não
 * sobrescreve atribuição `manual` nem evento já entregue a outro produto.
 *
 * Devolve quantos eventos mudaram de dono. Nunca lança: o mapa da oferta já
 * foi gravado, e a revisão pode ser refeita pelo cron ou pela tela.
 */
export async function reclassificarEventosDaOferta(params: {
  gatewayId: string;
  externalOfferId: string | null;
  productId: string;
}): Promise<{ atribuidos: number; processados: number }> {
  if (!params.externalOfferId) return { atribuidos: 0, processados: 0 };

  try {
    const { data: evento } = await supabaseService
      .from('billing_events')
      .select('id')
      .eq('gateway_id', params.gatewayId)
      .eq('external_offer_id', params.externalOfferId)
      .limit(1)
      .maybeSingle();

    if (!evento) return { atribuidos: 0, processados: 0 };

    // `atribuirEvento` faz upsert da oferta como 'aprendida'; a origem que a
    // pessoa tinha (manual) é devolvida depois.
    const { data: antes } = await supabaseService
      .from('offers')
      .select('origem')
      .eq('gateway_id', params.gatewayId)
      .eq('external_offer_id', params.externalOfferId)
      .maybeSingle();

    const r = await atribuirEvento({
      eventoId: (evento as { id: string }).id,
      productId: params.productId,
      aprenderOferta: true,
    });

    const origem = (antes as { origem: string } | null)?.origem;
    if (origem) {
      await supabaseService
        .from('offers')
        .update({ origem })
        .eq('gateway_id', params.gatewayId)
        .eq('external_offer_id', params.externalOfferId);
    }

    let processados = 0;
    if (r.atribuidos > 0) {
      const { data: pendentes } = await supabaseService
        .from('billing_events')
        .select('id')
        .eq('product_id', params.productId)
        .eq('gateway_id', params.gatewayId)
        .eq('external_offer_id', params.externalOfferId)
        .is('processed_at', null)
        .limit(200);

      for (const e of (pendentes ?? []) as { id: string }[]) {
        try {
          await processarEvento(e.id);
          processados += 1;
        } catch (err) {
          // Fica com processed_at nulo e o cron de reprocessamento pega.
          console.error('[ofertas] processar após mapear:', err);
        }
      }
    }

    return { atribuidos: r.atribuidos, processados };
  } catch (err) {
    console.error('[ofertas] reclassificar eventos da oferta:', err);
    return { atribuidos: 0, processados: 0 };
  }
}
