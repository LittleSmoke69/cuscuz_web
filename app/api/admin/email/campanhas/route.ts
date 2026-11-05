import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { EVENTOS } from '@/lib/email/eventos';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Criar = z.object({
  produto: z.string().min(1),
  name: z.string().min(1, 'Dê um nome à campanha'),
  event_type: z.string().min(1),
  delay_minutes: z.number().int().min(0).max(43200).default(0),
  subject: z.string().min(1, 'Assunto obrigatório'),
  body_html: z.string().min(1, 'Corpo obrigatório'),
  use_brand_layout: z.boolean().default(true),
  stop_if_converted: z.boolean().default(true),
  active: z.boolean().default(false),
});

/** GET — campanhas cadastradas, mais o catálogo para montar novas. */
export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'email.read');

    const slug = req.nextUrl.searchParams.get('produto');
    let q = supabaseService
      .from('email_event_campaigns')
      .select('id, name, event_type, delay_minutes, subject, active, stop_if_converted, created_at, products(slug, name)')
      .order('event_type')
      .order('delay_minutes');

    /*
     * Filtro por id, não por `products.slug` embutido: sobre junção embutida
     * o `.eq` filtra a JUNÇÃO, não a linha — as linhas de outros produtos
     * continuariam vindo, com `products` nulo (ver envios/route.ts).
     */
    if (slug) {
      const { data: alvo } = await supabaseService.from('products').select('id').eq('slug', slug).maybeSingle();
      if (!alvo) return fail(404, `Produto "${slug}" não existe.`);
      q = q.eq('product_id', (alvo as { id: string }).id);
    }

    const { data, error } = await q;
    if (error) throw new Error(error.message);

    const { data: produtos } = await supabaseService
      .from('products')
      .select('slug, name')
      .eq('is_active', true)
      .order('sort_order');

    return ok({ campanhas: data ?? [], produtos: produtos ?? [], eventos: EVENTOS });
  } catch (err) {
    return handleAuthError(err);
  }
}

/**
 * POST — cria uma campanha.
 *
 * Nasce DESATIVADA por padrão. Campanha de e-mail ligada por engano no momento
 * da criação alcança a base inteira antes de alguém reler o texto.
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'email.write');

    let body: z.infer<typeof Criar>;
    try {
      body = Criar.parse(await req.json());
    } catch (e) {
      const msg = e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos';
      return fail(400, msg);
    }

    if (!EVENTOS.some((e) => e.valor === body.event_type)) {
      return fail(400, 'Evento desconhecido');
    }

    const { data } = await supabaseService
      .from('products')
      .select('id, slug')
      .eq('slug', body.produto)
      .maybeSingle();
    if (!data) return fail(404, 'Produto não encontrado');
    const p = data as { id: string; slug: string };

    const criada = await withAudit(
      ctx,
      {
        action: 'email_campaign.create',
        productSlug: p.slug,
        targetKind: 'email_event_campaign',
        targetId: body.name,
      },
      async () => {
        const { data: linha, error } = await supabaseService
          .from('email_event_campaigns')
          .insert({
            product_id: p.id,
            name: body.name,
            event_type: body.event_type,
            delay_minutes: body.delay_minutes,
            subject: body.subject,
            body_html: body.body_html,
            use_brand_layout: body.use_brand_layout,
            stop_if_converted: body.stop_if_converted,
            active: body.active,
            created_by: ctx.userId,
          })
          .select('id, name, event_type, delay_minutes, active')
          .single();

        if (error || !linha) throw new Error(error?.message ?? 'sem retorno');
        return linha;
      },
    );

    return ok(criada);
  } catch (err) {
    return handleAuthError(err);
  }
}
