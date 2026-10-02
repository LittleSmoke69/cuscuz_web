import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { hasCapability } from '@/lib/auth/capabilities';
import { supabaseService } from '@/lib/supabase/service';
import { ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * GET /api/admin/clientes
 *
 * Um cliente é uma PESSOA, não uma conta: a mesma pessoa pode ter conta nos
 * três SaaS, e as "tags" são justamente em quais produtos ela existe e com que
 * situação.
 *
 * Filtros: ?q= (nome/e-mail), ?produto= (tem conta nele), ?sem= (NÃO tem conta
 * nele), ?situacao=ativo|inativo|sem_assinatura.
 *
 * `?sem=` é o filtro que sustenta a venda cruzada: "quem é cliente ativo do
 * ZapTurboMax e ainda não tem GLeads".
 */

interface ContaRow {
  product_id: string;
  external_user_id: string | null;
  email_normalized: string;
  is_active: boolean | null;
  plan_slug: string | null;
  period_end: string | null;
  subscription_status: string | null;
  last_synced_at: string;
  products: { slug: string; name: string } | null;
}

interface ClienteRow {
  id: string;
  email_normalized: string;
  display_name: string | null;
  phone: string | null;
  created_at: string;
  product_accounts: ContaRow[] | null;
}

/** Mascara o e-mail para quem não tem permissão de ver PII. */
function mascarar(email: string): string {
  const [u, d] = email.split('@');
  if (!u || !d) return '•••';
  return `${u.slice(0, 2)}${'•'.repeat(Math.max(3, u.length - 2))}@${d}`;
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'customer.read');
    const vePii = hasCapability(ctx.role, 'customer.pii');

    const sp = req.nextUrl.searchParams;
    const q = (sp.get('q') ?? '').trim().toLowerCase();
    const comProduto = sp.get('produto');
    const semProduto = sp.get('sem');
    const situacao = sp.get('situacao');
    const limite = Math.min(Math.max(parseInt(sp.get('limit') || '100', 10) || 100, 1), 300);

    let query = supabaseService
      .from('customers')
      .select(
        `id, email_normalized, display_name, phone, created_at,
         product_accounts ( product_id, external_user_id, email_normalized, is_active,
                            plan_slug, period_end, subscription_status, last_synced_at,
                            products ( slug, name ) )`,
      )
      .is('merged_into', null)
      .order('created_at', { ascending: false })
      .limit(limite);

    if (q) {
      // `or` no PostgREST: vírgula separa condições, então o termo é limpo
      // antes de entrar — vírgula ou parêntese do usuário viraria sintaxe.
      const termo = q.replace(/[,()*]/g, '');
      if (termo) query = query.or(`email_normalized.ilike.%${termo}%,display_name.ilike.%${termo}%`);
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    const agora = Date.now();

    const clientes = ((data ?? []) as unknown as ClienteRow[])
      .map((c) => {
        const contas = (c.product_accounts ?? []).filter((a) => a.products);

        const tags = contas.map((a) => {
          const vencida =
            a.period_end != null && new Date(a.period_end).getTime() < agora;
          const ativo = a.is_active !== false && !vencida && Boolean(a.plan_slug);
          return {
            produto: a.products!.slug,
            nome: a.products!.name,
            plano: a.plan_slug,
            ativo,
            vencida,
            period_end: a.period_end,
            external_user_id: a.external_user_id,
            /*
             * Ter a linha não é ter a conta. A compra cria o vínculo com o
             * produto antes de existir usuário do outro lado; só o id do
             * produto confirma que a conta foi criada lá.
             */
            tem_conta: Boolean(a.external_user_id),
          };
        });

        return {
          id: c.id,
          email: vePii ? c.email_normalized : mascarar(c.email_normalized),
          nome: c.display_name,
          telefone: vePii ? c.phone : null,
          criado_em: c.created_at,
          tags,
          tem_assinatura_ativa: tags.some((t) => t.ativo),
        };
      })
      .filter((c) => {
        if (comProduto && !c.tags.some((t) => t.produto === comProduto && t.tem_conta)) return false;
        // Para "quem ainda NÃO tem", o cliente precisa ter alguma outra conta —
        // senão a lista traria gente que não é cliente de nada.
        if (semProduto && (c.tags.length === 0 || c.tags.some((t) => t.produto === semProduto && t.tem_conta))) return false;
        if (situacao === 'ativo' && !c.tem_assinatura_ativa) return false;
        if (situacao === 'inativo' && c.tem_assinatura_ativa) return false;
        if (situacao === 'sem_assinatura' && c.tags.some((t) => t.plano)) return false;
        return true;
      });

    const { data: produtos } = await supabaseService
      .from('products')
      .select('id, slug, name, capabilities_json')
      .eq('is_active', true)
      .order('sort_order');

    /*
     * Os planos de cada produto vão junto.
     *
     * A tela pedia o plano num campo de texto ("pro, beta, free…") e mandava o
     * que fosse digitado. Como o código tem que existir DENTRO do produto, o
     * campo livre só errava: `extra2` onde o ZapFlows chama `extra-2` falha na
     * hora da liberação, com o cliente já criado.
     *
     * A fonte é o espelho que o handshake preenche com o que o produto
     * declara — não uma lista escrita aqui, que envelheceria na primeira
     * oferta nova.
     */
    const { data: planos } = await supabaseService
      .from('plans')
      .select('product_id, code, name, limits_json')
      .eq('active', true)
      .order('code');

    const planosPorProduto = new Map<string, { code: string; name: string; extras: number | null }[]>();
    for (const pl of (planos ?? []) as {
      product_id: string;
      code: string;
      name: string;
      limits_json: Record<string, unknown> | null;
    }[]) {
      const lista = planosPorProduto.get(pl.product_id) ?? [];
      const extras = pl.limits_json?.instancias_extras;
      lista.push({ code: pl.code, name: pl.name, extras: typeof extras === 'number' ? extras : null });
      planosPorProduto.set(pl.product_id, lista);
    }

    return ok({
      clientes,
      total: clientes.length,
      ve_pii: vePii,
      produtos: ((produtos ?? []) as {
        id: string;
        slug: string;
        name: string;
        capabilities_json: string[] | null;
      }[]).map((p) => ({
        slug: p.slug,
        name: p.name,
        capabilities_json: p.capabilities_json,
        planos: planosPorProduto.get(p.id) ?? [],
      })),
      filtros: { q, produto: comProduto, sem: semProduto, situacao },
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
