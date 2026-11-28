import type { NextRequest } from 'next/server';
import { autenticarCron } from '@/lib/auth/cron';
import { supabaseService } from '@/lib/supabase/service';
import { executarHandshake } from '@/lib/connector/handshake';
import {
  sincronizarAssinaturas,
  sincronizarPagamentos,
  sincronizarUsuarios,
  type ResultadoRecurso,
} from '@/lib/sync/pull-resources';
import { puxarEventosDoProduto } from '@/lib/sync/pull-billing-events';
import { fail, ok } from '@/lib/http';
import { idsHospedados } from '@/lib/hosted/produtos';

export const runtime = 'nodejs';
export const maxDuration = 300;

/**
 * GET|POST /api/internal/cron/sync-produtos
 *
 * Varredura completa: handshake, depois cada recurso que o produto DECLAROU
 * que exporta.
 *
 * A ordem importa. Usuários vêm primeiro porque pagamentos e assinaturas se
 * ligam ao cliente através da conta espelhada — sem ela, a linha não tem a
 * quem pertencer e é adiada para a rodada seguinte.
 *
 * Um produto fora do ar não pode derrubar os outros: cada um roda dentro do
 * seu try/catch e o resultado vira uma linha do relatório, não uma exceção.
 */

/**
 * Folga contra relógio dessincronizado.
 *
 * `updated_at` nos produtos é escrito pela APLICAÇÃO (`new Date()`), não pelo
 * Postgres, e nenhuma das VPS tem relógio garantido. Sem a folga, uma linha
 * gravada com carimbo alguns segundos atrás da marca d'água some para sempre.
 */
const FOLGA_SEGUNDOS = 60;

interface ProdutoRow {
  id: string;
  slug: string;
  base_url: string;
  contract_version: number;
  capabilities_json: string[] | null;
}

async function executar(req: NextRequest) {
  const auth = autenticarCron(req);
  if (!auth.ok) return fail(auth.status, auth.erro);

  const completo = req.nextUrl.searchParams.get('completo') === '1';

  const { data, error } = await supabaseService
    .from('products')
    .select('id, slug, base_url, contract_version, capabilities_json, is_active')
    .eq('is_active', true)
    .order('sort_order');

  if (error) return fail(500, `Falha ao listar produtos: ${error.message}`);
  // Hospedado não tem conector: sondar o base_url dele só geraria falha.
  const hospedados = await idsHospedados();

  const relatorio: Record<string, unknown>[] = [];
  const { data: gws } = await supabaseService.from('gateways').select('id, slug');
  const gatewaysPorSlug = new Map(
    ((gws ?? []) as { id: string; slug: string }[]).map((g) => [g.slug, g.id]),
  );

  for (const bruto of ((data ?? []) as ProdutoRow[]).filter((p) => !hospedados.has(p.id))) {
    const linha: Record<string, unknown> = { produto: bruto.slug };

    try {
      const hs = await executarHandshake({
        productId: bruto.id,
        productSlug: bruto.slug,
        baseUrl: bruto.base_url,
        capabilitiesAtuais: Array.isArray(bruto.capabilities_json) ? bruto.capabilities_json : [],
      });
      linha.handshake = { ok: hs.ok, contrato: hs.contract_version, mudou: hs.mudou ?? null };

      if (!hs.ok) {
        linha.erro = hs.erro;
        relatorio.push(linha);
        continue;
      }

      const produto = {
        id: bruto.id,
        slug: bruto.slug,
        baseUrl: bruto.base_url,
        capabilities: hs.capabilities,
      };
      const pode = (c: string) => hs.capabilities.includes(c);
      const recursos: ResultadoRecurso[] = [];

      // `completo=1` ignora a marca d'água e varre tudo — é o que reconcilia
      // o que ficou para trás. Roda uma vez por dia, não a cada minuto.
      const marca = async (recurso: string): Promise<string | null> => {
        if (completo) return null;
        const { data: c } = await supabaseService
          .from('sync_cursors')
          .select('watermark_at')
          .eq('product_id', bruto.id)
          .eq('resource', recurso)
          .maybeSingle();
        const w = (c as { watermark_at: string | null } | null)?.watermark_at;
        return w ? new Date(new Date(w).getTime() - FOLGA_SEGUNDOS * 1000).toISOString() : null;
      };

      const gravarMarca = async (recurso: string) => {
        await supabaseService.from('sync_cursors').upsert(
          {
            product_id: bruto.id,
            resource: recurso,
            watermark_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'product_id,resource' },
        );
      };

      if (pode('export_users')) {
        recursos.push(await sincronizarUsuarios(produto, await marca('users')));
        await gravarMarca('users');
      }
      if (pode('export_payments')) {
        recursos.push(
          await sincronizarPagamentos(produto, await marca('payments'), gatewaysPorSlug),
        );
        await gravarMarca('payments');
      }
      if (pode('export_subscriptions')) {
        recursos.push(await sincronizarAssinaturas(produto, await marca('subscriptions')));
        await gravarMarca('subscriptions');
      }
      if (pode('export_events')) {
        const ev = await puxarEventosDoProduto({
          productId: bruto.id,
          productSlug: bruto.slug,
          baseUrl: bruto.base_url,
          contractVersion: hs.contract_version,
          capabilities: hs.capabilities,
        });
        recursos.push({
          recurso: 'billing-events',
          vistos: ev.vistos,
          gravados: ev.gravados,
          erros: ev.erros,
          paginas: 1,
          ...(ev.detalhe ? { detalhe: ev.detalhe } : {}),
        });
      }

      linha.recursos = recursos;
    } catch (e) {
      linha.erro = e instanceof Error ? e.message : String(e);
    }

    relatorio.push(linha);
  }

  return ok({ completo, produtos: relatorio });
}

export async function GET(req: NextRequest) {
  return executar(req);
}
export async function POST(req: NextRequest) {
  return executar(req);
}
