import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { lerMarca, renderizarDisparo, variaveisDoMembro } from '@/lib/email/disparo';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Corpo = z
  .object({
    produto: z.string().min(1),
    template_key: z.string().min(1).optional(),
    subject: z.string().max(300).optional(),
    body_html: z.string().max(200_000).optional(),
    use_brand_layout: z.boolean().default(true),
    purpose: z.enum(['marketing', 'transactional']).default('marketing'),
    audience_id: z.string().uuid().optional(),
  })
  .refine((b) => b.template_key || b.body_html !== undefined, { message: 'Escolha um template ou escreva o corpo' });

/**
 * POST — como o disparo vai chegar, ANTES de existir.
 *
 * Usa o mesmo `renderizarDisparo` do envio real, com as variáveis do primeiro
 * membro da lista (ou de um exemplo), então o HTML escrito na tela é visto com
 * marca, layout e descadastro exatamente como o destinatário vai ver. Nada é
 * gravado.
 */
export async function POST(req: NextRequest) {
  try {
    await requireCapability(req, 'email.read');

    let body: z.infer<typeof Corpo>;
    try {
      body = Corpo.parse(await req.json());
    } catch (e) {
      const msg = e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos';
      return fail(400, msg);
    }

    const { data: p } = await supabaseService.from('products').select('id').eq('slug', body.produto).maybeSingle();
    if (!p) return fail(404, 'Produto não encontrado');
    const productId = (p as { id: string }).id;

    const marca = await lerMarca(productId);
    if (!marca) return fail(409, 'Este produto não tem marca de e-mail cadastrada.');

    type Membro = { email_normalized: string; name: string | null; phone: string | null; vars_json: Record<string, string> | null };
    let membro: Membro | null = null;
    if (body.audience_id) {
      const { data: m } = await supabaseService
        .from('email_audience_members')
        .select('email_normalized, name, phone, vars_json')
        .eq('audience_id', body.audience_id)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      membro = m as Membro | null;
    }

    const email = membro?.email_normalized ?? 'maria.silva@exemplo.com';
    const vars = variaveisDoMembro({
      email,
      name: membro?.name ?? 'Maria Silva',
      phone: membro?.phone ?? null,
      vars_json: membro?.vars_json ?? null,
    });

    const r = await renderizarDisparo(
      {
        id: 'previa',
        product_id: productId,
        template_key: body.template_key ?? null,
        subject: body.template_key ? null : (body.subject ?? ''),
        body_html: body.template_key ? null : (body.body_html ?? ''),
        use_brand_layout: body.use_brand_layout,
        purpose: body.purpose,
        status: 'draft',
      },
      marca,
      email,
      vars,
    );

    if ('pular' in r) return ok({ pular: r.pular });
    return ok({
      assunto: r.assunto,
      html: r.html,
      para: email,
      remetente: `${marca.marca.from_name} <${marca.marca.from_email}>`,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
