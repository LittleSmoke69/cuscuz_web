import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { hasCapability } from '@/lib/auth/capabilities';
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

interface Janela {
  recebido_cents: number;
  reembolsado_cents: number;
  pagamentos: number;
  recusados: number;
}

function somar(rows: ResumoRow[]): Janela {
  return {
    recebido_cents: rows.reduce((a, r) => a + Number(r.recebido_cents), 0),
    reembolsado_cents: rows.reduce((a, r) => a + Number(r.reembolsado_cents), 0),
    pagamentos: rows.reduce((a, r) => a + Number(r.pagamentos), 0),
    recusados: rows.reduce((a, r) => a + Number(r.recusados), 0),
  };
}

function mascarar(email: string): string {
  const [u, d] = email.split('@');
  if (!u || !d) return '•••';
  return `${u.slice(0, 2)}${'•'.repeat(Math.max(3, u.length - 2))}@${d}`;
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'dashboard.read');

    const diasBruto = parseInt(req.nextUrl.searchParams.get('dias') || '30', 10);
    const dias = [7, 30, 90].includes(diasBruto) ? diasBruto : 30;

    const dados = await comCache(`resumo:v2:${dias}`, TTL.contadores, async () => {
      /*
       * O período anterior sai por subtração: a janela dupla (2×dias) menos a
       * atual. Os RPCs só sabem contar "dos últimos N dias até agora", e uma
       * função nova só para isso seria mais uma migration a manter em sincronia
       * com a 0014 — a conta dá o mesmo número.
       */
      const [resumo, resumoDuplo, serieDupla, totais] = await Promise.all([
        supabaseService.rpc('resumo_faturamento', { p_dias: dias }),
        supabaseService.rpc('resumo_faturamento', { p_dias: dias * 2 }),
        supabaseService.rpc('recebido_por_dia', { p_dias: dias * 2, p_product_id: null }),
        supabaseService.rpc('contar_eventos_billing', { p_product_id: null }),
      ]);

      if (resumo.error) throw new Error(resumo.error.message);

      const linhas = (resumo.data ?? []) as ResumoRow[];
      const porProduto = linhas.map((r) => ({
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

      const atual = somar(linhas);
      // Se a janela dupla falhar, não existe comparação — e "sem comparação" é
      // null, não zero: zero viraria um "+∞%" na tela.
      let anterior: Janela | null = null;
      if (!resumoDuplo.error) {
        const duplo = somar((resumoDuplo.data ?? []) as ResumoRow[]);
        anterior = {
          recebido_cents: Math.max(0, duplo.recebido_cents - atual.recebido_cents),
          reembolsado_cents: Math.max(0, duplo.reembolsado_cents - atual.reembolsado_cents),
          pagamentos: Math.max(0, duplo.pagamentos - atual.pagamentos),
          recusados: Math.max(0, duplo.recusados - atual.recusados),
        };
      }

      const dupla = ((serieDupla.data ?? []) as { dia: string; recebido_cents: number; pagamentos: number }[]).map(
        (d) => ({ dia: d.dia, recebido_cents: Number(d.recebido_cents), pagamentos: Number(d.pagamentos) }),
      );

      const ev = (Array.isArray(totais.data) ? totais.data[0] : totais.data) as
        | { total: number; sem_dono: number; com_erro: number; ultimo_em: string | null }
        | undefined;

      return {
        dias,
        consolidado: {
          ...atual,
          assinantes: porProduto.reduce((a, p) => a + p.assinantes, 0),
        },
        anterior,
        por_produto: porProduto,
        // A série dupla tem uma linha por dia (generate_series), então o corte
        // ao meio é exato: a primeira metade é o período anterior.
        serie: dupla.slice(-dias),
        serie_anterior: dupla.length >= dias * 2 ? dupla.slice(0, dias) : [],
        eventos: {
          total: Number(ev?.total ?? 0),
          sem_dono: Number(ev?.sem_dono ?? 0),
          com_erro: Number(ev?.com_erro ?? 0),
          ultimo_em: ev?.ultimo_em ?? null,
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

    /*
     * Últimos pagamentos e atividade: linha a linha, com nome de cliente.
     *
     * A visão geral pede só `dashboard.read`, que o perfil somente-leitura tem;
     * as linhas individuais são dado de faturamento e seguem a mesma regra da
     * tela de Faturamento (`billing.read`, e-mail mascarado sem `customer.pii`).
     * Fora do cache porque dependem do perfil de quem pede.
     */
    const veFaturamento = hasCapability(ctx.role, 'billing.read');
    const vePii = hasCapability(ctx.role, 'customer.pii');

    let ultimosPagamentos: unknown[] | null = null;
    let atividade: unknown[] | null = null;

    if (veFaturamento) {
      const [pg, evs] = await Promise.all([
        supabaseService
          .from('payments')
          .select('id, external_order_id, status, amount_cents, paid_at, created_at, products ( name ), customers ( email_normalized, display_name )')
          .eq('env', 'prod')
          .order('created_at', { ascending: false })
          .limit(6),
        supabaseService
          .from('billing_events')
          .select('id, event_type, customer_name, amount_cents, received_at, routing_status, process_error, products ( name )')
          .eq('env', 'prod')
          .order('received_at', { ascending: false })
          .limit(6),
      ]);

      ultimosPagamentos = ((pg.data ?? []) as unknown as {
        id: string;
        external_order_id: string;
        status: string;
        amount_cents: number | null;
        paid_at: string | null;
        created_at: string;
        products: { name: string } | null;
        customers: { email_normalized: string; display_name: string | null } | null;
      }[]).map((p) => ({
        id: p.id,
        pedido: p.external_order_id,
        status: p.status,
        valor_cents: p.amount_cents,
        em: p.paid_at ?? p.created_at,
        produto: p.products?.name ?? null,
        cliente: p.customers
          ? p.customers.display_name ||
            (vePii ? p.customers.email_normalized : mascarar(p.customers.email_normalized))
          : null,
      }));

      atividade = ((evs.data ?? []) as unknown as {
        id: string;
        event_type: string | null;
        customer_name: string | null;
        amount_cents: number | null;
        received_at: string;
        routing_status: string | null;
        process_error: string | null;
        products: { name: string } | null;
      }[]).map((e) => ({
        id: e.id,
        tipo: e.event_type,
        cliente: e.customer_name,
        valor_cents: e.amount_cents,
        em: e.received_at,
        produto: e.products?.name ?? null,
        problema: e.process_error ? 'erro' : e.routing_status && e.routing_status !== 'routed' ? 'sem_dono' : null,
      }));
    }

    return ok({
      ...dados,
      integracoes,
      historico_desde: (primeiro as { snapshot_date: string } | null)?.snapshot_date ?? null,
      ultimos_pagamentos: ultimosPagamentos,
      atividade,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
