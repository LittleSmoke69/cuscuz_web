import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { marcaDoProduto } from '@/lib/email/marca';
import { renderizarPrevia } from '@/lib/email/previa';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Body = z
  .object({
    produto: z.string().nullable().optional(),
    template_key: z.string().min(1).optional(),
    subject: z.string().max(300).optional(),
    body_html: z.string().max(200_000).optional(),
    use_brand_layout: z.boolean().optional(),
    purpose: z.enum(['marketing', 'transactional']).optional(),
  })
  .refine((b) => b.template_key || b.body_html !== undefined, {
    message: 'Informe um template ou o corpo do e-mail',
  });

/**
 * POST — prévia de um texto, salvo ou não.
 *
 * É só leitura (nada é gravado nem enviado), por isso basta `email.read`. Aceita
 * texto avulso para a prévia acompanhar o que se digita, sem exigir salvar antes.
 */
export async function POST(req: NextRequest) {
  try {
    await requireCapability(req, 'email.read');

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch (e) {
      const msg = e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos';
      return fail(400, msg);
    }

    let productId: string | null = null;
    if (body.produto) {
      const { data } = await supabaseService.from('products').select('id').eq('slug', body.produto).maybeSingle();
      productId = (data as { id: string } | null)?.id ?? null;
    }

    const previa = await renderizarPrevia({
      marca: await marcaDoProduto(productId),
      productId,
      templateKey: body.template_key,
      subject: body.subject,
      bodyHtml: body.body_html,
      useBrandLayout: body.use_brand_layout,
      marketing: body.purpose === 'marketing',
    });
    if (!previa) return fail(404, 'Template não encontrado');

    return ok(previa);
  } catch (err) {
    return handleAuthError(err);
  }
}
