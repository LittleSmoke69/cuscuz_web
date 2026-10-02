import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { chamarProduto } from '@/lib/connector/client';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 120;

const Body = z.object({ produto: z.string().min(1) });

interface ConfigRemota {
  templates_personalizados: { key: string; subject: string | null; body: string | null; enabled: string | null }[];
  contas_smtp: {
    name: string;
    host: string;
    port: number;
    username: string;
    from_name: string | null;
    from_email: string;
    daily_limit: number;
    is_active: boolean;
    product: string | null;
  }[];
  campanhas: {
    name: string;
    event_type: string;
    delay_minutes: number;
    subject: string;
    body: string;
    use_brand_layout: boolean;
    stop_if_converted: boolean;
    active: boolean;
  }[];
}

/**
 * POST /api/admin/email/importar  { produto }
 *
 * Traz para o Cuscuz o que o produto já tem de e-mail: os textos que foram
 * personalizados lá, os metadados das contas SMTP e as campanhas por evento.
 *
 * Três decisões que valem explicar:
 *
 *  1. Só vêm os templates PERSONALIZADOS. Os demais o Cuscuz já tem idênticos,
 *     porque a semente dele foi extraída do mesmo arquivo do produto.
 *  2. Contas SMTP entram SEM SENHA e DESATIVADAS. Não é limitação do
 *     transporte: enquanto os dois sistemas enviarem, dois contadores contra o
 *     mesmo teto diário da Hostinger estouram o limite e a caixa é bloqueada —
 *     o que derrubaria a recuperação de senha de todos os produtos de uma vez.
 *     Entram como rascunho para o operador decidir.
 *  3. Campanhas entram DESATIVADAS, pelo mesmo motivo: se as duas pontas
 *     dispararem, o cliente recebe cada e-mail duas vezes. O dedup é por
 *     banco, e são dois bancos.
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'email.write');

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch {
      return fail(400, 'Informe o produto');
    }

    const { data } = await supabaseService
      .from('products')
      .select('id, slug, name, base_url, capabilities_json')
      .eq('slug', body.produto)
      .maybeSingle();
    if (!data) return fail(404, 'Produto não encontrado');
    const p = data as {
      id: string;
      slug: string;
      base_url: string;
      capabilities_json: string[] | null;
    };

    if (!Array.isArray(p.capabilities_json) || !p.capabilities_json.includes('export_email_config')) {
      return fail(
        409,
        'Este produto não declara export_email_config. Rode o handshake; se continuar, o conector dele ainda não expõe a rota.',
      );
    }

    const resposta = await chamarProduto<ConfigRemota>({
      productId: p.id,
      baseUrl: p.base_url,
      caminho: '/api/internal/cuscuz/v1/email-config',
      timeoutMs: 30_000,
    });

    if (!resposta.ok || !resposta.data) {
      return fail(502, resposta.error ?? `O produto respondeu ${resposta.status}`);
    }

    const cfg = resposta.data;

    const resumo = await withAudit(
      ctx,
      { action: 'email.importar', productSlug: p.slug, targetKind: 'product', targetId: p.slug },
      async () => {
        let templates = 0;
        let contas = 0;
        let campanhas = 0;

        for (const t of cfg.templates_personalizados ?? []) {
          if (!t.subject && !t.body) continue;

          const { data: existente } = await supabaseService
            .from('email_templates')
            .select('id, subject, body_html')
            .eq('key', t.key)
            .eq('product_id', p.id)
            .maybeSingle();

          const atual = existente as { id: string; subject: string; body_html: string } | null;

          // Guarda a versão anterior antes de sobrescrever: importar é uma
          // mudança de texto como outra qualquer.
          if (atual) {
            await supabaseService.from('email_template_revisions').insert({
              template_id: atual.id,
              subject: atual.subject,
              body_html: atual.body_html,
              changed_by: ctx.userId,
            });
          }

          const linha = {
            product_id: p.id,
            key: t.key,
            name: t.key,
            subject: t.subject ?? atual?.subject ?? '',
            body_html: t.body ?? atual?.body_html ?? '',
            enabled: t.enabled === null ? true : t.enabled !== 'false',
            origem: 'importado',
            updated_by: ctx.userId,
            updated_at: new Date().toISOString(),
          };
          if (!linha.subject.trim() || !linha.body_html.trim()) continue;

          if (atual) {
            await supabaseService.from('email_templates').update(linha).eq('id', atual.id);
          } else {
            await supabaseService.from('email_templates').insert(linha);
          }
          templates += 1;
        }

        for (const c of cfg.contas_smtp ?? []) {
          const { data: ja } = await supabaseService
            .from('smtp_accounts')
            .select('id')
            .eq('auth_username', c.username)
            .maybeSingle();
          if (ja) continue;

          await supabaseService.from('smtp_accounts').insert({
            product_id: p.id,
            name: `${c.name} (importada de ${p.slug})`,
            host: c.host,
            port: c.port,
            auth_username: c.username,
            password_enc: null, // redigitada no painel, de propósito
            from_name: c.from_name,
            from_email: c.from_email,
            daily_limit: c.daily_limit,
            // Desativada até alguém pôr a senha e decidir sobre a cota
            // compartilhada com o produto.
            is_active: false,
          });
          contas += 1;
        }

        for (const k of cfg.campanhas ?? []) {
          const { data: ja } = await supabaseService
            .from('email_event_campaigns')
            .select('id')
            .eq('product_id', p.id)
            .eq('name', k.name)
            .eq('event_type', k.event_type)
            .maybeSingle();
          if (ja) continue;

          await supabaseService.from('email_event_campaigns').insert({
            product_id: p.id,
            name: k.name,
            event_type: k.event_type,
            delay_minutes: k.delay_minutes,
            subject: k.subject,
            body_html: k.body,
            use_brand_layout: k.use_brand_layout,
            stop_if_converted: k.stop_if_converted,
            // Sempre desativada: ligar as duas pontas faz o cliente receber
            // cada e-mail duas vezes, e o dedup é por banco.
            active: false,
            created_by: ctx.userId,
          });
          campanhas += 1;
        }

        return { templates, contas_smtp: contas, campanhas };
      },
    );

    return ok({
      produto: p.slug,
      ...resumo,
      avisos: [
        'Contas SMTP entraram SEM SENHA e desativadas. Cadastre a senha e prefira caixas próprias: enquanto os dois sistemas enviarem, dois contadores contra o mesmo teto da Hostinger estouram o limite.',
        'Campanhas entraram desativadas. Ligue só depois de desligar a ponta equivalente no produto, senão o cliente recebe cada e-mail duas vezes.',
      ],
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
