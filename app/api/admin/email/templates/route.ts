import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { listarTemplates } from '@/lib/email/templates';
import { ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * GET /api/admin/email/templates?produto=<slug>
 *
 * Sem `produto`, lista os templates PADRÃO (os que valem para todos). Com
 * `produto`, mostra o que aquele SaaS enxerga: o que ele personalizou e o que
 * herda do padrão — e a coluna `origem` diz qual é qual.
 */
export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'email.read');

    const slug = req.nextUrl.searchParams.get('produto');
    let productId: string | null = null;

    if (slug) {
      const { data } = await supabaseService
        .from('products')
        .select('id')
        .eq('slug', slug)
        .maybeSingle();
      productId = (data as { id: string } | null)?.id ?? null;
    }

    const { data: produtos } = await supabaseService
      .from('products')
      .select('slug, name')
      .eq('is_active', true)
      .order('sort_order');

    return ok({
      produto: slug,
      produtos: produtos ?? [],
      templates: await listarTemplates(productId),
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
