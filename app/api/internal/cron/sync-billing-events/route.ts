import type { NextRequest } from 'next/server';
import { autenticarCron } from '@/lib/auth/cron';
import { supabaseService } from '@/lib/supabase/service';
import { puxarEventosDoProduto, type ResultadoSync } from '@/lib/sync/pull-billing-events';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 120;

/**
 * GET|POST /api/internal/cron/sync-billing-events
 *
 * Puxa os eventos de pagamento de cada produto ativo que exponha a rota de
 * exportação. Hoje isso é só o GLeads; o ZapTurboMax precisa de um endpoint
 * novo e o ZapFlows nem tem autenticação S2S.
 *
 * Produto sem chave no cofre é PULADO, não é erro: ainda não foi ligado.
 */
async function executar(req: NextRequest) {
  const auth = autenticarCron(req);
  if (!auth.ok) return fail(auth.status, auth.erro);

  const { data, error } = await supabaseService
    .from('products')
    .select('id, slug, name, base_url, is_active, contract_version, capabilities_json')
    .eq('is_active', true)
    .order('sort_order');

  if (error) return fail(500, `Falha ao listar produtos: ${error.message}`);

  const produtos = (data ?? []) as {
    id: string;
    slug: string;
    base_url: string;
    contract_version: number;
    capabilities_json: string[] | null;
  }[];
  const resultados: ResultadoSync[] = [];

  for (const p of produtos) {
    // Um produto fora do ar não pode derrubar a sincronização dos outros.
    try {
      resultados.push(
        await puxarEventosDoProduto({
          productId: p.id,
          productSlug: p.slug,
          baseUrl: p.base_url,
          contractVersion: p.contract_version ?? 0,
          capabilities: Array.isArray(p.capabilities_json) ? p.capabilities_json : [],
        }),
      );
    } catch (e) {
      resultados.push({
        produto: p.slug,
        vistos: 0,
        gravados: 0,
        duplicados: 0,
        erros: 1,
        detalhe: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return ok({ resultados });
}

export async function GET(req: NextRequest) {
  return executar(req);
}

export async function POST(req: NextRequest) {
  return executar(req);
}
