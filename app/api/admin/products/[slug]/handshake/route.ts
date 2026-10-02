import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { executarHandshake } from '@/lib/connector/handshake';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * POST /api/admin/products/:slug/handshake
 *
 * Pergunta ao produto o que ele sabe fazer e grava a resposta. É o passo que
 * liga um SaaS recém-cadastrado — e o diagnóstico quando algo para de
 * funcionar.
 *
 * Exige só `sync.trigger`: não escreve no produto e não lê credencial em
 * claro, então não precisa ser `owner`.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    await requireCapability(req, 'sync.trigger');
    const { slug } = await params;

    const { data } = await supabaseService
      .from('products')
      .select('id, slug, base_url, capabilities_json')
      .eq('slug', slug)
      .maybeSingle();

    if (!data) return fail(404, 'Produto não encontrado');
    const p = data as { id: string; slug: string; base_url: string; capabilities_json: string[] };

    const resultado = await executarHandshake({
      productId: p.id,
      productSlug: p.slug,
      baseUrl: p.base_url,
      capabilitiesAtuais: Array.isArray(p.capabilities_json) ? p.capabilities_json : [],
    });

    return ok(resultado);
  } catch (err) {
    return handleAuthError(err);
  }
}
