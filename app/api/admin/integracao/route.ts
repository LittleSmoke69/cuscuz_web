import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { hasCapability } from '@/lib/auth/capabilities';
import { supabaseService } from '@/lib/supabase/service';
import { montarUrlsDoGateway, resolverGateway } from '@/lib/gateways/registry';
import { ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * GET /api/admin/integracao
 *
 * Tudo de uma tela: endereços de webhook, contadores e os últimos eventos.
 *
 * As URLs já EXISTEM — o token vem da configuração, não é gerado aqui. O
 * painel só as exibe para copiar.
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

    const gateways = await Promise.all(
      ['cakto', 'kiwify'].map(async (slug) => {
        const g = await resolverGateway(slug);
        return g ? montarUrlsDoGateway(g, podeRevelar) : null;
      }),
    );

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
         products ( slug, name ), gateways ( slug, name )`,
      )
      .order('received_at', { ascending: false })
      .limit(limite);

    if (filtroStatus) q = q.eq('routing_status', filtroStatus);
    if (filtroProduto) q = q.eq('products.slug', filtroProduto);

    const { data: eventos, error } = await q;
    if (error) throw new Error(error.message);

    // Quatro contagens explícitas. Tentei uma função genérica e ela ficou
    // ilegível por causa dos tipos encadeados do PostgREST — quatro linhas
    // claras valem mais que uma abstração que ninguém consegue revisar.
    const eventosDe = () =>
      supabaseService.from('billing_events').select('id', { count: 'exact', head: true });

    const [rTotal, rProcessados, rErros, rSemDono] = await Promise.all([
      eventosDe(),
      eventosDe().not('processed_at', 'is', null),
      eventosDe().not('process_error', 'is', null),
      eventosDe().neq('routing_status', 'routed'),
    ]);

    const total = rTotal.count ?? 0;
    const processados = rProcessados.count ?? 0;
    const comErro = rErros.count ?? 0;
    const semDono = rSemDono.count ?? 0;

    const { data: produtos } = await supabaseService
      .from('products')
      .select('slug, name')
      .eq('is_active', true)
      .order('sort_order');

    return ok({
      pode_revelar_token: podeRevelar,
      gateways: gateways.filter(Boolean),
      produtos: produtos ?? [],
      stats: {
        total,
        processados,
        erros: comErro,
        sem_dono: semDono,
        ultimo_em: (eventos ?? [])[0]?.received_at ?? null,
      },
      eventos: eventos ?? [],
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
