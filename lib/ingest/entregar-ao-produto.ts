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
  | { entregue: true; via: 'apply' | 'replay_raw'; externalUserId: string | null; detalhe?: string }
  | { entregue: false; motivo: string };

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
    if (!capacidades.includes('billing_apply')) {
      return { entregue: false, motivo: 'produto não declara billing_apply' };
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

/** Grava o id que o produto devolveu na conta espelhada deste cliente. */
async function amarrarConta(productId: string, eventoId: string, externalUserId: string) {
  const { data } = await supabaseService
    .from('billing_events')
    .select('customer_email')
    .eq('id', eventoId)
    .maybeSingle();

  const email = (data as { customer_email: string | null } | null)?.customer_email;
  if (!email) return;

  await supabaseService
    .from('product_accounts')
    .update({ external_user_id: externalUserId, last_synced_at: new Date().toISOString() })
    .eq('product_id', productId)
    .eq('email_normalized', email.trim().toLowerCase())
    .is('external_user_id', null);
}
