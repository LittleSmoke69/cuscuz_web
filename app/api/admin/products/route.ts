import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { ok } from '@/lib/http';

export const runtime = 'nodejs';

interface EndpointRow {
  id: string;
  token_hint: string;
  is_active: boolean;
  last_event_at: string | null;
  total_events: number;
  rotated_at: string | null;
  gateways: { slug: string; name: string } | null;
}

interface ProdutoRow {
  id: string;
  slug: string;
  name: string;
  base_url: string;
  delivery_mode: string;
  contract_version: number;
  is_active: boolean;
  sort_order: number;
  gateway_endpoints: EndpointRow[] | null;
}

/**
 * GET /api/admin/products
 *
 * Produtos com seus endpoints de webhook. Devolve `token_hint` ('…a3f1'),
 * NUNCA a URL completa: o token em claro aparece uma vez só, na resposta da
 * criação ou da rotação. É o oposto do GET /api/admin/webhook do GLeads, que
 * entrega o CAKTO_WEBHOOK_TOKEN no corpo para qualquer papel admin.
 */
export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'product.read');

    const { data, error } = await supabaseService
      .from('products')
      .select(
        `id, slug, name, base_url, delivery_mode, contract_version, is_active, sort_order,
         gateway_endpoints ( id, token_hint, is_active, last_event_at, total_events, rotated_at,
                             gateways ( slug, name ) )`,
      )
      .order('sort_order');

    if (error) throw new Error(error.message);

    const produtos = ((data ?? []) as unknown as ProdutoRow[]).map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      base_url: p.base_url,
      delivery_mode: p.delivery_mode,
      contract_version: p.contract_version,
      is_active: p.is_active,
      endpoints: (p.gateway_endpoints ?? [])
        .filter((e) => e.gateways)
        .map((e) => ({
          id: e.id,
          gateway_slug: e.gateways!.slug,
          gateway_name: e.gateways!.name,
          token_hint: e.token_hint,
          is_active: e.is_active,
          last_event_at: e.last_event_at,
          total_events: e.total_events,
          rotated_at: e.rotated_at,
        })),
    }));

    return ok({ produtos });
  } catch (err) {
    return handleAuthError(err);
  }
}
