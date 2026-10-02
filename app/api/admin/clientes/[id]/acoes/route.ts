import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { chamarProduto } from '@/lib/connector/client';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/admin/clientes/:id/acoes
 *
 * Três ações, todas executadas PELO PRODUTO:
 *   senha  — troca a senha e devolve a nova uma vez
 *   plano  — troca o plano e estende a assinatura
 *   criar  — cria a conta num SaaS onde o cliente ainda não tem
 *
 * O Cuscuz manda a intenção; quem aplica é o produto, com o código que ele já
 * usa no pagamento. Reimplementar aqui criaria duas respostas para "o que o
 * plano Pro libera", e elas divergiriam na primeira mudança.
 *
 * Toda ação exige `customer.write`, que por sua vez passa pela allowlist de IP
 * (ver lib/auth/capabilities.ts), e fica registrada na auditoria — inclusive
 * quando falha.
 */

const Body = z.object({
  acao: z.enum(['senha', 'plano', 'criar']),
  produto: z.string().min(1),
  senha: z.string().min(8).optional(),
  plan_slug: z.string().optional(),
  period_end: z.string().nullable().optional(),
});

interface RespostaProduto {
  external_user_id?: string;
  senha?: string | null;
  criado?: boolean;
  plan_slug?: string | null;
  period_end?: string | null;
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireCapability(req, 'customer.write');
    const { id } = await params;

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch (e) {
      const msg = e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos';
      return fail(400, msg);
    }

    const { data: c } = await supabaseService
      .from('customers')
      .select('id, email_normalized, display_name, phone')
      .eq('id', id)
      .is('merged_into', null)
      .maybeSingle();
    if (!c) return fail(404, 'Cliente não encontrado');
    const cliente = c as { id: string; email_normalized: string; display_name: string | null; phone: string | null };

    const { data: p } = await supabaseService
      .from('products')
      .select('id, slug, name, base_url, capabilities_json')
      .eq('slug', body.produto)
      .maybeSingle();
    if (!p) return fail(404, 'Produto não encontrado');
    const produto = p as {
      id: string;
      slug: string;
      name: string;
      base_url: string;
      capabilities_json: string[] | null;
    };

    const capacidades = Array.isArray(produto.capabilities_json) ? produto.capabilities_json : [];

    /*
     * Dois contratos de plano, e o produto escolhe pelo que declara.
     *
     * `account.change_plan` TROCA o plano e estende a assinatura — é o de quem
     * tem faturamento. `account.activate_plan` SOMA o que foi comprado à cota
     * atual: é o do ZapFlows, que não tem assinatura e vende instância extra.
     *
     * Exigir só `change_plan` era o que escondia o botão Plano do ZapFlows e,
     * se ele aparecesse, mandaria `plan_slug` para uma rota que pede `plan_id`.
     */
    const trocaPlano = capacidades.includes('account.change_plan');
    const ativaPlano = capacidades.includes('account.activate_plan');

    const exigida =
      body.acao === 'senha' ? 'account.reset_password'
      : body.acao === 'plano' ? (trocaPlano ? 'account.change_plan' : 'account.activate_plan')
      : 'account.create';

    /*
     * Recusa 409 quando o produto não declarou a capacidade. Não é burocracia:
     * tentar mesmo assim daria um erro confuso vindo do outro lado.
     */
    if (!capacidades.includes(exigida)) {
      return fail(409, `${produto.name} não oferece esta ação (${exigida})`);
    }

    // A conta do cliente NAQUELE produto. Para "criar", ela não existe ainda.
    const { data: conta } = await supabaseService
      .from('product_accounts')
      .select('id, external_user_id')
      .eq('product_id', produto.id)
      .eq('email_normalized', cliente.email_normalized)
      .maybeSingle();
    const externalUserId = (conta as { external_user_id: string | null } | null)?.external_user_id ?? null;

    if (body.acao !== 'criar' && !externalUserId) {
      return fail(409, `Este cliente ainda não tem conta em ${produto.name}`);
    }
    if (body.acao === 'plano' && !body.plan_slug) {
      return fail(400, 'Informe o plano');
    }
    if (body.acao === 'criar' && body.plan_slug && !trocaPlano && !ativaPlano) {
      return fail(409, `${produto.name} não sabe liberar plano — crie a conta sem plano`);
    }

    /*
     * A senha gerada fica FORA do bloco auditado.
     *
     * Ela precisa chegar ao operador — é o único momento em que existe em
     * claro — mas não pode virar linha permanente de log. A auditoria registra
     * que a senha foi trocada, por quem e quando; o valor sai só na resposta
     * HTTP, uma vez.
     *
     * (O `POST /api/admin/users` do GLeads faz o contrário: devolve a senha e
     * ela acaba em log de servidor e histórico de navegador.)
     */
    let senhaGerada: string | null = null;

    const resultado = await withAudit(
      ctx,
      {
        action: `cliente.${body.acao}`,
        productSlug: produto.slug,
        targetKind: 'customer',
        targetId: cliente.id,
        before: { email: cliente.email_normalized, external_user_id: externalUserId },
      },
      async () => {
        /*
         * O corpo do plano depende do contrato que o produto declarou.
         * `change_plan` fala em plano e validade; `activate_plan` fala em
         * pacote comprado, e quem decide a cota resultante é o produto.
         */
        const corpoDoPlano = () =>
          trocaPlano
            ? { plan_slug: body.plan_slug, period_end: body.period_end ?? null }
            : { plan_id: body.plan_slug };

        const chamada =
          body.acao === 'senha'
            ? { caminho: `/api/internal/cuscuz/v1/users/${externalUserId}/password`, corpo: { senha: body.senha ?? null } }
            : body.acao === 'plano'
              ? { caminho: `/api/internal/cuscuz/v1/users/${externalUserId}/plan`, corpo: corpoDoPlano() }
              : {
                  caminho: '/api/internal/cuscuz/v1/users',
                  corpo: {
                    email: cliente.email_normalized,
                    nome: cliente.display_name,
                    telefone: cliente.phone,
                    plan_slug: body.plan_slug ?? null,
                    period_end: body.period_end ?? null,
                  },
                };

        const r = await chamarProduto<RespostaProduto>({
          productId: produto.id,
          baseUrl: produto.base_url,
          caminho: chamada.caminho,
          metodo: 'POST',
          corpo: chamada.corpo,
          timeoutMs: 45_000,
        });

        if (!r.ok) throw new Error(r.error ?? `${produto.name} respondeu ${r.status}`);

        senhaGerada = r.data?.senha ?? null;

        /*
         * Criar com plano são DUAS chamadas, não um campo a mais na primeira.
         *
         * O `plan_slug` ia no corpo da criação e nenhum produto o lia — a conta
         * nascia sempre na cota base, e a tela dizia que tinha dado certo.
         * Quem aplica plano é a rota de plano; aqui ela é chamada logo depois,
         * com o id que a criação acabou de devolver.
         *
         * Falha na liberação NÃO desfaz a conta: o acesso é o que o cliente
         * precisa agora, e o plano se reaplica pelo botão Plano. Desfazer
         * deixaria quem pagou sem nada.
         */
        let planoAplicado: string | null = null;
        let erroPlano: string | null = null;

        if (body.acao === 'criar' && body.plan_slug && r.data?.external_user_id) {
          const ativacao = await chamarProduto<Record<string, unknown>>({
            productId: produto.id,
            baseUrl: produto.base_url,
            caminho: `/api/internal/cuscuz/v1/users/${encodeURIComponent(r.data.external_user_id)}/plan`,
            metodo: 'POST',
            corpo: corpoDoPlano(),
            timeoutMs: 45_000,
          });

          if (ativacao.ok) planoAplicado = body.plan_slug;
          else erroPlano = ativacao.error ?? `HTTP ${ativacao.status}`;
        }

        // Espelha o que mudou, para a lista não ficar mentindo até a próxima
        // sincronização.
        if (body.acao === 'criar' && r.data?.external_user_id) {
          await supabaseService.from('product_accounts').upsert(
            {
              product_id: produto.id,
              customer_id: cliente.id,
              external_user_id: r.data.external_user_id,
              email_raw: cliente.email_normalized,
              email_normalized: cliente.email_normalized,
              full_name: cliente.display_name,
              phone: cliente.phone,
              is_active: true,
              plan_slug: r.data.plan_slug ?? planoAplicado,
              period_end: r.data.period_end ?? null,
              last_synced_at: new Date().toISOString(),
            },
            { onConflict: 'product_id,email_normalized' },
          );
        }

        if (body.acao === 'plano' && conta) {
          await supabaseService
            .from('product_accounts')
            .update({
              plan_slug: r.data?.plan_slug ?? body.plan_slug,
              period_end: r.data?.period_end ?? body.period_end ?? null,
              is_active: true,
              last_synced_at: new Date().toISOString(),
            })
            .eq('id', (conta as { id: string }).id);
        }

        // A senha em claro NÃO entra no retorno auditado: ela vai para o
        // operador na resposta HTTP, mas a auditoria guarda só o que mudou.
        return {
          external_user_id: r.data?.external_user_id ?? externalUserId,
          criado: r.data?.criado ?? null,
          plan_slug: r.data?.plan_slug ?? planoAplicado ?? (body.acao === 'plano' ? body.plan_slug ?? null : null),
          period_end: r.data?.period_end ?? null,
          ...(erroPlano ? { aviso: `conta criada, mas o plano falhou: ${erroPlano}` } : {}),
        };
      },
    );

    return ok({ ...resultado, senha: senhaGerada });
  } catch (err) {
    return handleAuthError(err);
  }
}
