import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * Ofertas do gateway e o plano que cada uma vende.
 *
 * `offers.plan_code` existe desde a 0015 e era SÓ LEITURA: a atribuição
 * aprendia o produto da oferta e deixava o plano nulo, e `planoDaOferta()`
 * respondia null para todas. O efeito aparecia longe daqui — a compra criava a
 * conta no produto e parava antes de liberar a cota, com o detalhe "sem plano:
 * a oferta não aponta para nenhum" guardado no evento. Quem comprou "+2
 * instâncias" ficava com a base.
 *
 * O catálogo de planos vem do espelho em `plans`, preenchido pelo handshake
 * com o que o produto declara. Digitar o código à mão é o que produz
 * `extra2` onde o produto chama `extra-2`.
 */

interface OfertaRow {
  id: string;
  external_offer_id: string | null;
  label: string | null;
  plan_code: string | null;
  origem: string;
  total_eventos: number;
  primeiro_evento_em: string | null;
  ultimo_evento_em: string | null;
  product_id: string | null;
  products: { slug: string; name: string } | null;
  gateways: { slug: string; name: string } | null;
}

export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'ops.read');

    const { data, error } = await supabaseService
      .from('offers')
      .select(
        `id, external_offer_id, label, plan_code, origem, total_eventos,
         primeiro_evento_em, ultimo_evento_em, product_id,
         products ( slug, name ), gateways ( slug, name )`,
      )
      .order('ultimo_evento_em', { ascending: false, nullsFirst: false })
      .limit(200);

    if (error) throw new Error(error.message);

    const ofertas = ((data ?? []) as unknown as OfertaRow[]).map((o) => ({
      id: o.id,
      gateway: o.gateways?.slug ?? '—',
      gateway_nome: o.gateways?.name ?? '—',
      external_offer_id: o.external_offer_id,
      label: o.label,
      produto: o.products?.slug ?? null,
      produto_nome: o.products?.name ?? null,
      plan_code: o.plan_code,
      origem: o.origem,
      total_eventos: o.total_eventos,
      ultimo_evento_em: o.ultimo_evento_em,
    }));

    const { data: produtos } = await supabaseService
      .from('products')
      .select('id, slug, name')
      .eq('is_active', true)
      .order('sort_order');

    const { data: planos } = await supabaseService
      .from('plans')
      .select('product_id, code, name, limits_json')
      .eq('active', true)
      .order('code');

    const porProduto = new Map<string, { code: string; name: string; extras: number | null }[]>();
    for (const p of (planos ?? []) as {
      product_id: string;
      code: string;
      name: string;
      limits_json: Record<string, unknown> | null;
    }[]) {
      const lista = porProduto.get(p.product_id) ?? [];
      const extras = p.limits_json?.instancias_extras;
      lista.push({ code: p.code, name: p.name, extras: typeof extras === 'number' ? extras : null });
      porProduto.set(p.product_id, lista);
    }

    return ok({
      ofertas,
      produtos: ((produtos ?? []) as { id: string; slug: string; name: string }[]).map((p) => ({
        slug: p.slug,
        name: p.name,
        planos: porProduto.get(p.id) ?? [],
      })),
    });
  } catch (err) {
    return handleAuthError(err);
  }
}

const Body = z.object({
  id: z.string().uuid(),
  /** slug do produto, ou null para desatribuir. Ausente = não mexe. */
  produto: z.string().nullable().optional(),
  /** código do plano NAQUELE produto, ou null para "não vende plano". */
  plan_code: z.string().nullable().optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'ops.write');

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch {
      return fail(400, 'Dados inválidos');
    }
    if (body.produto === undefined && body.plan_code === undefined) {
      return fail(400, 'Nada a mudar');
    }

    const { data: o } = await supabaseService
      .from('offers')
      .select('id, external_offer_id, product_id, plan_code')
      .eq('id', body.id)
      .maybeSingle();
    if (!o) return fail(404, 'Oferta não encontrada');
    const oferta = o as { id: string; external_offer_id: string | null; product_id: string | null; plan_code: string | null };

    const mudanca: Record<string, unknown> = {};

    let productId = oferta.product_id;
    if (body.produto !== undefined) {
      if (body.produto === null) {
        productId = null;
      } else {
        const { data: p } = await supabaseService
          .from('products')
          .select('id')
          .eq('slug', body.produto)
          .maybeSingle();
        if (!p) return fail(404, 'Produto não encontrado');
        productId = (p as { id: string }).id;
      }
      mudanca.product_id = productId;
    }

    if (body.plan_code !== undefined) {
      const code = body.plan_code?.trim() || null;

      /*
       * Plano é conferido contra o espelho do produto, não aceito como texto.
       *
       * Um código que não existe do outro lado só falha na hora da compra —
       * tarde, com o cliente pago e esperando. Aqui a recusa é imediata e diz
       * o que fazer.
       */
      if (code) {
        if (!productId) return fail(409, 'Escolha o produto antes do plano');
        const { data: plano } = await supabaseService
          .from('plans')
          .select('code')
          .eq('product_id', productId)
          .eq('code', code)
          .maybeSingle();
        if (!plano) {
          return fail(409, `O produto não declara o plano "${code}". Rode "Verificar" na tela de Produtos.`);
        }
      }
      mudanca.plan_code = code;
    }

    await withAudit(
      ctx,
      {
        action: 'oferta.mapear',
        targetKind: 'offer',
        targetId: oferta.id,
        before: { product_id: oferta.product_id, plan_code: oferta.plan_code },
      },
      async () => {
        const { error } = await supabaseService.from('offers').update(mudanca).eq('id', oferta.id);
        if (error) throw new Error(error.message);
        return mudanca;
      },
    );

    return ok({ id: oferta.id, ...mudanca });
  } catch (err) {
    return handleAuthError(err);
  }
}

/**
 * PUT é o mesmo handler.
 *
 * O proxy na frente dos apps da casa (BunkerWeb) só deixa passar
 * GET|POST|HEAD|QUERY|PUT|DELETE|OPTIONS: PATCH volta 405 do proxy, sem chegar
 * à aplicação, e a tela mostra um erro que não existe no código. A tela chama
 * PUT; PATCH fica para quem chama sem passar pelo proxy.
 */
export const PUT = PATCH;
