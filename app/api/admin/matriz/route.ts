import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { montarMatriz } from '@/lib/matriz/montar';
import { ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * GET /api/admin/matriz
 *
 * A matriz de arquitetura dos SaaS: uma linha por dimensão, uma coluna por
 * produto. Lê a view v_matriz_saas, que já junta o declarado, o descoberto e
 * os volumes espelhados.
 */
export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'product.read');

    const { data, error } = await supabaseService
      .from('v_matriz_saas')
      .select('*')
      .order('sort_order');

    if (error) throw new Error(error.message);
    return ok(montarMatriz((data ?? []) as Record<string, unknown>[]));
  } catch (err) {
    return handleAuthError(err);
  }
}
