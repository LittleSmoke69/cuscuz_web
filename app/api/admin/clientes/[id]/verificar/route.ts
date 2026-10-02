import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { sincronizarUsuarios } from '@/lib/sync/pull-resources';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/admin/clientes/:id/verificar
 *
 * Confirma, produto a produto, se o cliente tem conta DE VERDADE no SaaS.
 *
 * A linha em `product_accounts` não basta: a compra cria o vínculo com o
 * produto antes de existir usuário do outro lado, e a tela tratava esse
 * vínculo como conta — o "Dar acesso" sumia justamente para quem pagou e
 * ficou sem acesso.
 *
 * Nenhum produto expõe busca por e-mail; o contrato é a exportação paginada.
 * Então a verificação é a mesma sincronização do cron, só que agora e a partir
 * da marca d'água: o que foi criado ou alterado desde a última rodada entra no
 * espelho, e o que veio antes já estava nele. Depois disso, `external_user_id`
 * preenchido é a confirmação de que a conta existe lá.
 */

const FOLGA_SEGUNDOS = 60;

interface ProdutoRow {
  id: string;
  slug: string;
  name: string;
  base_url: string;
  capabilities_json: string[] | null;
}

type Situacao = 'confirmada' | 'sem_conta' | 'nao_verificavel' | 'erro';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireCapability(req, 'customer.read');
    const { id } = await params;

    const { data: c } = await supabaseService
      .from('customers')
      .select('id, email_normalized')
      .eq('id', id)
      .is('merged_into', null)
      .maybeSingle();
    if (!c) return fail(404, 'Cliente não encontrado');
    const email = (c as { email_normalized: string }).email_normalized;

    const { data: ps } = await supabaseService
      .from('products')
      .select('id, slug, name, base_url, capabilities_json')
      .eq('is_active', true)
      .order('sort_order');

    // Os produtos em paralelo: um SaaS lento não segura a resposta dos outros.
    const produtos = await Promise.all(
      ((ps ?? []) as ProdutoRow[]).map(async (p) => {
        const capacidades = Array.isArray(p.capabilities_json) ? p.capabilities_json : [];
        const base = { produto: p.slug, nome: p.name };

        if (!capacidades.includes('export_users')) {
          return {
            ...base,
            situacao: 'nao_verificavel' as Situacao,
            detalhe: `${p.name} não exporta usuários`,
          };
        }

        const { data: cur } = await supabaseService
          .from('sync_cursors')
          .select('watermark_at')
          .eq('product_id', p.id)
          .eq('resource', 'users')
          .maybeSingle();
        const w = (cur as { watermark_at: string | null } | null)?.watermark_at;
        const since = w ? new Date(new Date(w).getTime() - FOLGA_SEGUNDOS * 1000).toISOString() : null;

        const sync = await sincronizarUsuarios(
          { id: p.id, slug: p.slug, baseUrl: p.base_url, capabilities: capacidades },
          since,
        );

        // Falha na sincronização NÃO vira "sem conta": seria afirmar uma
        // ausência que ninguém conferiu, e o operador criaria uma duplicata.
        if (sync.erros > 0 && sync.vistos === 0) {
          return {
            ...base,
            situacao: 'erro' as Situacao,
            detalhe: sync.detalhe ?? `não foi possível consultar ${p.name}`,
          };
        }

        // A marca só anda quando a rodada foi limpa, como no cron.
        if (sync.erros === 0) {
          await supabaseService.from('sync_cursors').upsert(
            {
              product_id: p.id,
              resource: 'users',
              watermark_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'product_id,resource' },
          );
        }

        const { data: conta } = await supabaseService
          .from('product_accounts')
          .select('external_user_id, is_active')
          .eq('product_id', p.id)
          .eq('email_normalized', email)
          .maybeSingle();
        const contaRow = conta as { external_user_id: string | null; is_active: boolean | null } | null;

        return contaRow?.external_user_id
          ? {
              ...base,
              situacao: 'confirmada' as Situacao,
              detalhe: contaRow.is_active === false ? 'conta existe, mas está desativada' : 'conta existe',
            }
          : { ...base, situacao: 'sem_conta' as Situacao, detalhe: 'nenhuma conta com este e-mail' };
      }),
    );

    return ok({ verificado_em: new Date().toISOString(), produtos });
  } catch (err) {
    return handleAuthError(err);
  }
}
