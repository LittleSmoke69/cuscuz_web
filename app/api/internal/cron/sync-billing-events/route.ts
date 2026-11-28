import type { NextRequest } from 'next/server';
import { autenticarCron } from '@/lib/auth/cron';
import { supabaseService } from '@/lib/supabase/service';
import { puxarEventosDoProduto, type ResultadoSync } from '@/lib/sync/pull-billing-events';
import { fail, ok } from '@/lib/http';
import { idsHospedados } from '@/lib/hosted/produtos';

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
 *
 * Backfill manual (mesma autenticação do cron):
 *   ?produto=gleads          só esse produto
 *   ?since=2026-09-01T00:00Z começa a janela aqui (não mexe na marca d'água)
 *   ?dry=1                   só lê e resume o que entraria, sem gravar
 *   ?efeitos=0               grava e registra pagamento, sem entregar nem enviar e-mail
 *   ?rota=legada             usa a API interna antiga (/api/internal/webhook-events,
 *                            os 100 eventos mais NOVOS) em vez da v1 do contrato
 */
async function executar(req: NextRequest) {
  const auth = autenticarCron(req);
  if (!auth.ok) return fail(auth.status, auth.erro);

  const q = req.nextUrl.searchParams;
  const soProduto = q.get('produto');
  const since = q.get('since');
  if (since && Number.isNaN(Date.parse(since))) return fail(400, 'since inválido');
  const dry = q.get('dry') === '1';
  const efeitos = q.get('efeitos') !== '0';
  const caminho = q.get('rota') === 'legada' ? '/api/internal/webhook-events' : undefined;

  let consulta = supabaseService
    .from('products')
    .select('id, slug, name, base_url, is_active, contract_version, capabilities_json, architecture_json')
    .eq('is_active', true)
    .order('sort_order');
  if (soProduto) consulta = consulta.eq('slug', soProduto);
  const { data, error } = await consulta;

  if (error) return fail(500, `Falha ao listar produtos: ${error.message}`);

  // Hospedado não tem conector: puxar eventos do base_url dele só geraria falha.
  const hospedados = await idsHospedados();
  const produtos = ((data ?? []) as { id: string }[]).filter((p) => !hospedados.has(p.id)) as {
    id: string;
    slug: string;
    base_url: string;
    contract_version: number;
    capabilities_json: string[] | null;
    architecture_json: { billing_events_route?: string } | null;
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
          rotaConfigurada: p.architecture_json?.billing_events_route ?? null,
          since: since ?? undefined,
          caminho,
          dry,
          efeitos,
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
