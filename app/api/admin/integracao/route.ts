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
    const gateways = (await listarGateways()).map((g) => montarUrlsDoGateway(g, podeRevelar));

    const sp = req.nextUrl.searchParams;
    const limite = Math.min(Math.max(parseInt(sp.get('limit') || '50', 10) || 50, 1), 200);
    const filtroProduto = sp.get('produto');
    const filtroStatus = sp.get('status'); // routed | unrouted | ambiguous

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

    if (filtroStatus) q = q.eq('routing_status', filtroStatus);
    if (filtroProduto) q = q.eq('products.slug', filtroProduto);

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
