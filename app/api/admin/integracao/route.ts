import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { hasCapability } from '@/lib/auth/capabilities';
import { supabaseService } from '@/lib/supabase/service';
import { listarGateways, montarUrlsDoGateway } from '@/lib/gateways/registry';
import { comCache, TTL } from '@/lib/cache/memoria';
import { ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * GET /api/admin/integracao
 *
 * Tudo de uma tela: endereços de webhook, contadores e os últimos eventos.
 *
 * As URLs já EXISTEM — o token vem da configuração, não é gerado aqui, e é UM
 * para todos os gateways. O painel só as exibe para copiar.
 *
 * O token em claro só sai para quem tem `credential.write` (hoje, `owner`).
 * Os demais recebem a URL mascarada, que basta para conferir o endereço e
 * acompanhar os eventos. É a diferença para o GET /api/admin/webhook do
 * GLeads, que entrega o CAKTO_WEBHOOK_TOKEN a qualquer papel admin — inclusive
 * `dono_banca`, que é revendedor, e com esse token se forja uma compra
 * aprovada.
 */
export async function GET(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'billing.read');
    const podeRevelar = hasCapability(ctx.role, 'credential.write');

    // Lista do BANCO, não uma lista fixa: gateway novo é um INSERT e tem que
    // aparecer aqui sem deploy.
    const lista = await listarGateways();

    /*
     * Último evento POR gateway. O cartão de cada webhook mostrava o último
     * evento de todos — com a Kiwify parada há uma semana, o cartão dela
     * continuava verde porque a Cakto tinha recebido algo agora há pouco.
     */
    const ultimos = await Promise.all(
      lista.map(async (g) => {
        const { data } = await supabaseService
          .from('billing_events')
          .select('received_at')
          .eq('gateway_id', g.id)
          .order('received_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        return [g.slug, (data as { received_at: string } | null)?.received_at ?? null] as const;
      }),
    );
    const ultimoPorGateway = new Map(ultimos);
    const gateways = lista.map((g) => ({
      ...montarUrlsDoGateway(g, podeRevelar),
      ultimo_evento_em: ultimoPorGateway.get(g.slug) ?? null,
    }));

    const sp = req.nextUrl.searchParams;
    const limite = Math.min(Math.max(parseInt(sp.get('limit') || '50', 10) || 50, 1), 200);
    const filtroProduto = sp.get('produto');
    const filtroStatus = sp.get('status'); // routed | unrouted | ambiguous | erro

    let q = supabaseService
      .from('billing_events')
      .select(
        `id, event_type, external_order_id, external_offer_id, env, routing_status, routing_reason,
         customer_email, customer_name, amount_cents, payment_method, received_at, processed_at,
         process_error, normalized_json,
         products!billing_events_product_id_fkey ( slug, name ), gateways ( slug, name )`,
      )
      .order('received_at', { ascending: false })
      .limit(limite);

    // "erro" não é um routing_status: é o evento que foi atribuído e quebrou
    // ao processar — o que mais precisa de atenção e não tinha filtro.
    if (filtroStatus === 'erro') q = q.not('process_error', 'is', null);
    else if (filtroStatus) q = q.eq('routing_status', filtroStatus);
    /*
     * Filtro por id, não por `products.slug` embutido: sobre junção embutida
     * o `.eq` filtra a JUNÇÃO, não a linha — as linhas de outros produtos
     * continuariam vindo, com `products` nulo (ver envios/route.ts).
     */
    if (filtroProduto) {
      const { data: alvo } = await supabaseService.from('products').select('id').eq('slug', filtroProduto).maybeSingle();
      q = q.eq('product_id', (alvo as { id: string } | null)?.id ?? '00000000-0000-0000-0000-000000000000');
    }

    const { data: eventos, error } = await q;
    if (error) throw new Error(error.message);

    /*
     * Os quatro contadores numa ida só, pela função agregadora (0013), e em
     * cache por meio minuto.
     *
     * Antes eram quatro varreduras completas de billing_events a cada
     * carregamento da tela — custo que cresceria a cada compra.
     *
     * A LISTA de eventos abaixo NÃO é cacheada, de propósito: meio minuto de
     * atraso num número agregado é aceitável; esconder um evento que acabou de
     * chegar não é.
     */
    const contadores = await comCache('integracao:contadores', TTL.contadores, async () => {
      const { data, error } = await supabaseService.rpc('contar_eventos_billing', {
        p_product_id: null,
      });
      if (error) throw new Error(error.message);
      const linha = (Array.isArray(data) ? data[0] : data) as {
        total: number;
        processados: number;
        com_erro: number;
        sem_dono: number;
        ultimo_em: string | null;
      } | undefined;
      return {
        total: Number(linha?.total ?? 0),
        processados: Number(linha?.processados ?? 0),
        comErro: Number(linha?.com_erro ?? 0),
        semDono: Number(linha?.sem_dono ?? 0),
        ultimoEm: linha?.ultimo_em ?? null,
      };
    });

    const { data: produtos } = await supabaseService
      .from('products')
      .select('slug, name')
      .eq('is_active', true)
      .order('sort_order');

    return ok({
      pode_revelar_token: podeRevelar,
      gateways,
      produtos: produtos ?? [],
      stats: {
        total: contadores.total,
        processados: contadores.processados,
        erros: contadores.comErro,
        sem_dono: contadores.semDono,
        ultimo_em: contadores.ultimoEm,
      },
      eventos: eventos ?? [],
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
