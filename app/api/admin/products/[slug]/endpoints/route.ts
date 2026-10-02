import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { criarOuRotacionarEndpoint } from '@/lib/gateways/registry';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Body = z.object({ gateway: z.string().min(1) });

/**
 * POST /api/admin/products/:slug/endpoints
 *
 * Cria ou rotaciona o endpoint de webhook de (gateway, produto) e devolve a
 * URL completa — a de produção e a de teste — UMA ÚNICA VEZ.
 *
 * Não existe GET que recupere essas URLs. Quem perder, rotaciona: trocar a URL
 * no painel do gateway leva segundos, e isso é muito mais barato que manter
 * uma rota capaz de entregar o token com que se forja uma compra aprovada.
 *
 * Exige `credential.write` (só `owner`) e, por isso, também passa pela
 * allowlist de IP — ver lib/auth/capabilities.ts.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const ctx = await requireCapability(req, 'credential.write');
    const { slug } = await params;

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch {
      return fail(400, 'Informe o gateway');
    }

    const { data: produto } = await supabaseService
      .from('products')
      .select('id, slug, name')
      .eq('slug', slug)
      .maybeSingle();
    if (!produto) return fail(404, 'Produto não encontrado');

    const { data: gateway } = await supabaseService
      .from('gateways')
      .select('id, slug, name')
      .eq('slug', body.gateway)
      .maybeSingle();
    if (!gateway) return fail(404, 'Gateway não encontrado');

    const p = produto as { id: string; slug: string; name: string };
    const g = gateway as { id: string; slug: string; name: string };

    const resultado = await withAudit(
      ctx,
      {
        action: 'webhook_endpoint.rotate',
        productSlug: p.slug,
        targetKind: 'gateway_endpoint',
        targetId: `${g.slug}:${p.slug}`,
      },
      async () =>
        criarOuRotacionarEndpoint({
          gatewayId: g.id,
          gatewaySlug: g.slug,
          productId: p.id,
          productSlug: p.slug,
          atorId: ctx.userId,
        }),
    );

    return ok({
      endpoint_id: resultado.endpointId,
      gateway: g.slug,
      produto: p.slug,
      url_prod: resultado.urlProd,
      url_teste: resultado.urlTeste,
      token_hint: resultado.tokenHint,
      aviso:
        'Copie agora: estas URLs contêm o token e não serão exibidas de novo. Para obter outras, rotacione.',
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
