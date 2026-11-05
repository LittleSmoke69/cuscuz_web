import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { hasCapability } from '@/lib/auth/capabilities';
import { supabaseService } from '@/lib/supabase/service';
import { ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * GET /api/admin/faturamento
 *
 * Pagamentos de todos os SaaS numa lista só.
 *
 * Filtros: ?produto= ?status= ?metodo= ?env= ?q= (pedido ou e-mail) ?dias=
 *
 * NÃO é cacheado: a lista de dinheiro que entrou precisa refletir o que
 * acabou de entrar. Os agregados da visão geral podem atrasar meio minuto;
 * esta não.
 */

interface PagamentoRow {
  id: string;
  external_order_id: string;
  status: string;
  amount_cents: number | null;
  currency: string;
  payment_method: string | null;
  offer_name: string | null;
  plan_code: string | null;
  env: string;
  source: string;
  paid_at: string | null;
  refunded_at: string | null;
  chargedback_at: string | null;
  created_at: string;
  products: { slug: string; name: string } | null;
  gateways: { slug: string; name: string } | null;
  customers: { id: string; email_normalized: string; display_name: string | null } | null;
}

function mascarar(email: string): string {
  const [u, d] = email.split('@');
  if (!u || !d) return '•••';
  return `${u.slice(0, 2)}${'•'.repeat(Math.max(3, u.length - 2))}@${d}`;
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'billing.read');
    const vePii = hasCapability(ctx.role, 'customer.pii');

    const sp = req.nextUrl.searchParams;
    const limite = Math.min(Math.max(parseInt(sp.get('limit') || '100', 10) || 100, 1), 300);
    const dias = parseInt(sp.get('dias') || '90', 10);

    let query = supabaseService
      .from('payments')
      .select(
        `id, external_order_id, status, amount_cents, currency, payment_method, offer_name,
         plan_code, env, source, paid_at, refunded_at, chargedback_at, created_at,
         products ( slug, name ), gateways ( slug, name ),
         customers ( id, email_normalized, display_name )`,
      )
      .order('created_at', { ascending: false })
      .limit(limite);

    const produto = sp.get('produto');
    const status = sp.get('status');
    const metodo = sp.get('metodo');
    const env = sp.get('env');
    const q = (sp.get('q') ?? '').trim();

    /*
     * Filtro por id, não por `products.slug` embutido: sobre junção embutida
     * o `.eq` filtra a JUNÇÃO, não a linha — as linhas de outros produtos
     * continuariam vindo, com `products` nulo (ver envios/route.ts).
     */
    if (produto) {
      const { data: alvo } = await supabaseService.from('products').select('id').eq('slug', produto).maybeSingle();
      // Slug inexistente: id nulo devolve lista vazia sem esvaziar o seletor.
      query = query.eq('product_id', (alvo as { id: string } | null)?.id ?? '00000000-0000-0000-0000-000000000000');
    }
    if (status) query = query.eq('status', status);
    if (metodo) query = query.eq('payment_method', metodo);
    // Por padrão só produção: misturar teste com real no mesmo total é como se
    // relata faturamento errado sem perceber.
    query = query.eq('env', env === 'test' ? 'test' : env === 'all' ? 'prod' : 'prod');

    if (Number.isFinite(dias) && dias > 0 && dias <= 365) {
      query = query.gte('created_at', new Date(Date.now() - dias * 86400000).toISOString());
    }
    if (q) {
      const termo = q.replace(/[,()*]/g, '');
      if (termo) query = query.ilike('external_order_id', `%${termo}%`);
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    const pagamentos = ((data ?? []) as unknown as PagamentoRow[]).map((p) => ({
      id: p.id,
      pedido: p.external_order_id,
      status: p.status,
      valor_cents: p.amount_cents,
      moeda: p.currency,
      metodo: p.payment_method,
      oferta: p.offer_name,
      plano: p.plan_code,
      env: p.env,
      // 'gateway' = veio do webhook, com corpo assinado.
      // 'product_sync' = veio da varredura, sem assinatura — em conflito, perde.
      origem: p.source,
      pago_em: p.paid_at,
      reembolsado_em: p.refunded_at,
      chargeback_em: p.chargedback_at,
      criado_em: p.created_at,
      produto: p.products?.name ?? null,
      produto_slug: p.products?.slug ?? null,
      gateway: p.gateways?.name ?? null,
      cliente_id: p.customers?.id ?? null,
      cliente: p.customers
        ? {
            nome: p.customers.display_name,
            email: vePii ? p.customers.email_normalized : mascarar(p.customers.email_normalized),
          }
        : null,
    }));

    const { data: produtos } = await supabaseService
      .from('products')
      .select('slug, name')
      .eq('is_active', true)
      .order('sort_order');

    return ok({
      pagamentos,
      total: pagamentos.length,
      ve_pii: vePii,
      produtos: produtos ?? [],
      // Somas da PÁGINA, e a tela diz isso. Chamar de "total" um número que
      // reflete 100 linhas seria enganoso.
      somas_da_pagina: {
        recebido_cents: pagamentos.filter((p) => p.status === 'paid').reduce((a, p) => a + (p.valor_cents ?? 0), 0),
        reembolsado_cents: pagamentos
          .filter((p) => p.status === 'refunded' || p.status === 'chargedback')
          .reduce((a, p) => a + (p.valor_cents ?? 0), 0),
      },
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
