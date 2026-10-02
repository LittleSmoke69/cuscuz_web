import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { comCache, TTL } from '@/lib/cache/memoria';
import { ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * GET /api/admin/resumo?dias=30
 *
 * Números consolidados e por produto, mais o estado de cada integração.
 *
 * Tudo aqui é o que o Cuscuz ESPELHOU, não o faturamento real do produto — e a
 * tela diz isso. A diferença importa enquanto a sincronização não tiver
 * varrido o histórico: um número parcial apresentado como total é pior que
 * nenhum número.
 */

interface ResumoRow {
  product_id: string;
  product_slug: string;
  product_name: string;
  clientes: number;
  assinantes_ativos: number;
  recebido_cents: number;
  reembolsado_cents: number;
  pagamentos: number;
  recusados: number;
  ultimo_pagamento_em: string | null;
}

export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'dashboard.read');

    const diasBruto = parseInt(req.nextUrl.searchParams.get('dias') || '30', 10);
    const dias = [7, 30, 90].includes(diasBruto) ? diasBruto : 30;

    const dados = await comCache(`resumo:${dias}`, TTL.contadores, async () => {
      const [resumo, serie, totais] = await Promise.all([
        supabaseService.rpc('resumo_faturamento', { p_dias: dias }),
        supabaseService.rpc('recebido_por_dia', { p_dias: dias, p_product_id: null }),
        supabaseService.rpc('contar_eventos_billing', { p_product_id: null }),
      ]);

      if (resumo.error) throw new Error(resumo.error.message);

      const porProduto = ((resumo.data ?? []) as ResumoRow[]).map((r) => ({
        slug: r.product_slug,
        nome: r.product_name,
        clientes: Number(r.clientes),
        assinantes: Number(r.assinantes_ativos),
        recebido_cents: Number(r.recebido_cents),
        reembolsado_cents: Number(r.reembolsado_cents),
        pagamentos: Number(r.pagamentos),
        recusados: Number(r.recusados),
        ultimo_pagamento_em: r.ultimo_pagamento_em,
      }));

      const ev = (Array.isArray(totais.data) ? totais.data[0] : totais.data) as
        | { total: number; sem_dono: number; com_erro: number }
        | undefined;

      return {
        dias,
        consolidado: {
          recebido_cents: porProduto.reduce((a, p) => a + p.recebido_cents, 0),
          reembolsado_cents: porProduto.reduce((a, p) => a + p.reembolsado_cents, 0),
          assinantes: porProduto.reduce((a, p) => a + p.assinantes, 0),
          pagamentos: porProduto.reduce((a, p) => a + p.pagamentos, 0),
          recusados: porProduto.reduce((a, p) => a + p.recusados, 0),
        },
        por_produto: porProduto,
        serie: ((serie.data ?? []) as { dia: string; recebido_cents: number; pagamentos: number }[]).map(
          (d) => ({ dia: d.dia, recebido_cents: Number(d.recebido_cents), pagamentos: Number(d.pagamentos) }),
        ),
        eventos: {
          total: Number(ev?.total ?? 0),
          sem_dono: Number(ev?.sem_dono ?? 0),
          com_erro: Number(ev?.com_erro ?? 0),
        },
      };
    });

    // Estado das integrações: fora do cache, porque é o que o operador olha
    // quando desconfia que algo parou.
    const { data: produtos } = await supabaseService
      .from('products')
      .select('slug, name, contract_version, delivery_mode, product_health_checks(ok, checked_at)')
      .eq('is_active', true)
      .order('sort_order');

    const integracoes = ((produtos ?? []) as unknown as {
      slug: string;
      name: string;
      contract_version: number;
      delivery_mode: string;
      product_health_checks: { ok: boolean; checked_at: string }[] | null;
    }[]).map((p) => {
      const ultima = (p.product_health_checks ?? [])
        .slice()
        .sort((a, b) => (a.checked_at < b.checked_at ? 1 : -1))[0] ?? null;
      return {
        slug: p.slug,
        nome: p.name,
        contrato: p.contract_version,
        entrega: p.delivery_mode,
        saude_ok: ultima?.ok ?? null,
        verificada_em: ultima?.checked_at ?? null,
      };
    });

    // Desde quando existe histórico. Antes do primeiro snapshot não há número
    // correto a mostrar — os produtos sobrescrevem a assinatura a cada mudança
    // de plano, então o passado não é recuperável.
    const { data: primeiro } = await supabaseService
      .from('metric_snapshots')
      .select('snapshot_date')
      .order('snapshot_date')
      .limit(1)
      .maybeSingle();

    return ok({
      ...dados,
      integracoes,
      historico_desde: (primeiro as { snapshot_date: string } | null)?.snapshot_date ?? null,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
