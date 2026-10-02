import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { resolverTemplate, renderizarTemplate } from '@/lib/email/templates';
import { TEMPLATES_PADRAO } from '@/lib/email/templates-padrao';
import type { Marca } from '@/lib/email/layout';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Body = z.object({
  produto: z.string().nullable().optional(),
  name: z.string().min(1).optional(),
  subject: z.string().min(1, 'Assunto obrigatório'),
  body_html: z.string().min(1, 'Corpo obrigatório'),
  use_brand_layout: z.boolean().default(true),
  enabled: z.boolean().default(true),
  variables: z.array(z.string()).optional(),
});

async function acharProduto(slug: string | null | undefined) {
  if (!slug) return null;
  const { data } = await supabaseService.from('products').select('id, slug').eq('slug', slug).maybeSingle();
  return data as { id: string; slug: string } | null;
}

async function marcaDoProduto(productId: string | null): Promise<Marca> {
  if (productId) {
    const { data } = await supabaseService
      .from('email_brands')
      .select('name, logo_url, logo_width, logo_height, site_url, tokens, from_name, from_email, footer_html, support_email')
      .eq('product_id', productId)
      .eq('slug', 'padrao')
      .maybeSingle();
    if (data) return data as unknown as Marca;
  }
  // Sem marca cadastrada ainda, a prévia usa uma genérica em vez de falhar.
  return {
    name: 'Cuscuz',
    logo_url: null,
    logo_width: 200,
    logo_height: 40,
    site_url: null,
    tokens: {},
    from_name: 'Cuscuz',
    from_email: 'contato@cuscuzcommarketing.com.br',
    footer_html: null,
    support_email: null,
  };
}

/** GET — o template como ele é hoje, mais a prévia renderizada. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  try {
    await requireCapability(req, 'email.read');
    const { key } = await params;

    const produto = await acharProduto(req.nextUrl.searchParams.get('produto'));
    const productId = produto?.id ?? null;

    const t = await resolverTemplate(key, productId);
    if (!t) return fail(404, 'Template não encontrado');

    const marca = await marcaDoProduto(productId);
    const vars = { ...t.sampleVars, ...(TEMPLATES_PADRAO[key]?.sample ?? {}) };
    const previa = await renderizarTemplate({ key, productId, marca, vars });

    return ok({
      template: t,
      marca: { name: marca.name, from_name: marca.from_name, from_email: marca.from_email },
      variaveis_exemplo: vars,
      previa: previa ? { subject: previa.subject, html: previa.html } : null,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}

/**
 * PUT — grava o texto.
 *
 * Com `produto`, cria/atualiza a versão DAQUELE SaaS, sem tocar no padrão dos
 * outros. Sem `produto`, edita o padrão que todos herdam.
 *
 * A versão anterior vai para `email_template_revisions` antes de sobrescrever:
 * editar texto de e-mail é o tipo de mudança que só se percebe errada depois
 * que o cliente recebeu.
 */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  try {
    const ctx = await requireCapability(req, 'email.write');
    const { key } = await params;

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch (e) {
      const msg = e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos';
      return fail(400, msg);
    }

    const produto = await acharProduto(body.produto);
    const productId = produto?.id ?? null;
    const def = TEMPLATES_PADRAO[key];

    const resultado = await withAudit(
      ctx,
      {
        action: 'email_template.update',
        productSlug: produto?.slug ?? null,
        targetKind: 'email_template',
        targetId: key,
      },
      async () => {
        const { data: atual } = await supabaseService
          .from('email_templates')
          .select('id, name, description, subject, body_html, variables, toggleable, trigger_desc, events, sample_vars, origem')
          .eq('key', key)
          .or(productId ? `product_id.eq.${productId}` : 'product_id.is.null')
          .maybeSingle();

        const anterior = atual as {
          id: string;
          name: string;
          description: string | null;
          subject: string;
          body_html: string;
          variables: string[] | null;
          toggleable: boolean;
          trigger_desc: string | null;
          events: string[] | null;
          sample_vars: Record<string, string> | null;
          origem: string;
        } | null;

        if (anterior) {
          await supabaseService.from('email_template_revisions').insert({
            template_id: anterior.id,
            subject: anterior.subject,
            body_html: anterior.body_html,
            changed_by: ctx.userId,
          });
        }

        /*
         * Os metadados vêm da LINHA que já existe, e só depois do código.
         *
         * Antes a ordem era "corpo da requisição → catálogo do código", e o
         * catálogo não conhece template criado por migration — `refund_requested`
         * nasceu assim. Salvar uma edição do assunto reescrevia `events` com o
         * array vazio do `def?.events ?? []`, e o template parava de disparar
         * em silêncio: nada falha, o e-mail só nunca mais sai. A edição do
         * texto não pode mexer no gatilho.
         */
        const linha = {
          product_id: productId,
          key,
          name: body.name ?? anterior?.name ?? def?.name ?? key,
          description: anterior?.description ?? def?.description ?? null,
          variables: body.variables ?? anterior?.variables ?? def?.variables ?? [],
          subject: body.subject,
          body_html: body.body_html,
          use_brand_layout: body.use_brand_layout,
          enabled: body.enabled,
          toggleable: anterior?.toggleable ?? def?.toggleable ?? true,
          trigger_desc: anterior?.trigger_desc ?? def?.trigger ?? null,
          events: anterior?.events ?? def?.events ?? [],
          sample_vars: anterior?.sample_vars ?? def?.sample ?? {},
          // Linha tocada no painel passa a ser do produto; sem linha anterior,
          // o que nasce do catálogo continua marcado como herdado.
          origem: anterior ? 'proprio' : def ? 'padrao' : 'proprio',
          updated_by: ctx.userId,
          updated_at: new Date().toISOString(),
        };

        /*
         * Insert ou update explícito, sem `upsert`.
         *
         * O índice único é sobre COALESCE(product_id, <sentinela>) — ele
         * precisa ser assim porque, em Postgres, NULL nunca é igual a NULL e
         * um UNIQUE(product_id, key) comum deixaria criar vários templates
         * "padrão" com a mesma chave. Mas o `onConflict` do PostgREST só sabe
         * apontar colunas, não expressão, então o upsert não acharia o índice
         * e falharia só em produção.
         */
        if (anterior) {
          const { error } = await supabaseService
            .from('email_templates')
            .update(linha)
            .eq('id', anterior.id);
          if (error) throw new Error(error.message);
        } else {
          const { error } = await supabaseService.from('email_templates').insert(linha);
          if (error) throw new Error(error.message);
        }

        return { key, produto: produto?.slug ?? null, revisao_guardada: Boolean(anterior) };
      },
    );

    return ok(resultado);
  } catch (err) {
    return handleAuthError(err);
  }
}
