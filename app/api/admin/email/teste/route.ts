import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { lerMarca } from '@/lib/email/disparo';
import { renderizarPrevia } from '@/lib/email/previa';
import { enviar } from '@/lib/email/smtp';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 60;

const Body = z
  .object({
    para: z.string().email('E-mail de teste inválido'),
    produto: z.string().min(1, 'Escolha o produto'),
    template_key: z.string().min(1).optional(),
    subject: z.string().max(300).optional(),
    body_html: z.string().max(200_000).optional(),
    use_brand_layout: z.boolean().optional(),
    purpose: z.enum(['marketing', 'transactional']).optional(),
  })
  .refine((b) => b.template_key || (b.subject && b.body_html), {
    message: 'Escolha um template ou escreva assunto e corpo',
  });

/**
 * POST — manda UM e-mail de teste do texto que está na tela.
 *
 * Existe para a pessoa testar antes de salvar qualquer coisa: o teste de um
 * disparo exige o rascunho, e criar rascunho só para testar enche a lista de
 * lixo. Usa os valores de exemplo da prévia e o remetente da marca; não é
 * barrado pela cota de marketing do dia, e nada é gravado além do envio.
 */
export async function POST(req: NextRequest) {
  try {
    await requireCapability(req, 'email.write');

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch (e) {
      const msg = e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos';
      return fail(400, msg);
    }

    const { data: p } = await supabaseService.from('products').select('id').eq('slug', body.produto).maybeSingle();
    if (!p) return fail(404, 'Produto não encontrado');
    const productId = (p as { id: string }).id;

    const marca = await lerMarca(productId);
    if (!marca) return fail(409, 'Este produto não tem marca de e-mail cadastrada — sem ela não há remetente nem layout.');

    const previa = await renderizarPrevia({
      marca: marca.marca,
      productId,
      templateKey: body.template_key,
      subject: body.subject,
      bodyHtml: body.body_html,
      useBrandLayout: body.use_brand_layout,
      marketing: body.purpose === 'marketing',
    });
    if (!previa) return fail(404, 'Template não encontrado');

    const envio = await enviar({
      productId,
      envio: {
        para: body.para,
        assunto: `[TESTE] ${previa.subject}`,
        html: previa.html,
        texto: previa.text,
        fromName: marca.marca.from_name,
        fromEmail: marca.marca.from_email,
      },
      estrito: false,
      purpose: 'any',
    });
    if (!envio.enviado) return fail(502, envio.motivo ?? 'O envio de teste falhou');

    return ok({ enviado_para: body.para });
  } catch (err) {
    return handleAuthError(err);
  }
}
