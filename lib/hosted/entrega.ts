import { supabaseService } from '@/lib/supabase/service';
import { generatePassword, hashPassword } from '@/lib/auth/password';
import { normalizarEmail } from '@/lib/identity/normalize';
import { revokeAllHostedSessions } from '@/lib/hosted/accounts';
import type { ResultadoEntrega } from '@/lib/ingest/entregar-ao-produto';

/**
 * Entrega para produto HOSPEDADO (products.hosted, delivery_mode = 'hosted').
 *
 * É o mesmo papel que o `/v1/billing/apply` cumpre num produto com backend —
 * só que a escrita é aqui, nas tabelas hosted_*, sem HTTP:
 *
 *   compra/renovação  cria a conta (senha nova, vai no e-mail) e soma os dias
 *   reembolso/estorno desativa a conta e derruba as sessões do app
 *   cancelamento      nada: cancelar é não renovar, o período pago vale
 *
 * A idempotência é do banco (`hosted_access_grants.billing_event_id UNIQUE`),
 * não desta função: o cron reprocessa evento, e reprocessar não soma dias.
 */

const LIBERACAO = new Set(['purchase_approved', 'subscription_created', 'subscription_renewed']);
const REVOGACAO = new Set(['refund_requested', 'refund', 'chargeback']);

export interface ProdutoHospedado {
  id: string;
  slug: string;
  period_rule_json: { default_days?: number; by_interval?: Record<string, number> } | null;
}

export async function entregarHospedado(params: {
  produto: ProdutoHospedado;
  eventoId: string;
  eventType: string;
  dados: Record<string, unknown>;
}): Promise<ResultadoEntrega> {
  const { produto, eventoId, eventType, dados } = params;

  const { data: ev } = await supabaseService
    .from('billing_events')
    .select('customer_id, customer_email, customer_name, gateway_id, external_offer_id, external_order_id')
    .eq('id', eventoId)
    .maybeSingle();
  const info = ev as {
    customer_id: string | null;
    customer_email: string | null;
    customer_name: string | null;
    gateway_id: string;
    external_offer_id: string | null;
    external_order_id: string | null;
  } | null;

  if (!info?.customer_email) return { entregue: false, motivo: 'evento sem e-mail de cliente' };
  const email = normalizarEmail(info.customer_email);

  if (REVOGACAO.has(eventType)) return revogar(produto, eventoId, eventType, email, info.external_order_id);
  if (!LIBERACAO.has(eventType)) return { entregue: false, motivo: `${eventType} não muda o acesso` };

  // ── conta ────────────────────────────────────────────────────────────────
  const { data: existente } = await supabaseService
    .from('hosted_accounts')
    .select('id')
    .eq('product_id', produto.id)
    .eq('email_normalized', email)
    .maybeSingle();

  let accountId = (existente as { id: string } | null)?.id ?? null;
  let senhaInicial: string | null = null;

  if (!accountId) {
    senhaInicial = generatePassword(10);
    const { data: criada, error } = await supabaseService
      .from('hosted_accounts')
      .insert({
        product_id: produto.id,
        customer_id: await clienteDoEvento(info.customer_id, email),
        email_normalized: email,
        full_name: info.customer_name,
        password_hash: await hashPassword(senhaInicial),
        must_change_password: true,
        created_via: 'purchase',
      })
      .select('id')
      .single();

    if (error) {
      // Corrida com outra entrega do mesmo cliente: a outra criou primeiro.
      if (error.code !== '23505') throw new Error(`falha ao criar conta hospedada: ${error.message}`);
      const { data: outra } = await supabaseService
        .from('hosted_accounts')
        .select('id')
        .eq('product_id', produto.id)
        .eq('email_normalized', email)
        .single();
      accountId = (outra as { id: string }).id;
      senhaInicial = null;
    } else {
      accountId = (criada as { id: string }).id;
    }
  }

  // ── dias ─────────────────────────────────────────────────────────────────
  const planCode = await planoDaOferta(info.gateway_id, info.external_offer_id);
  const dias = diasDoPeriodo(produto.period_rule_json, intervaloDaOferta(dados));

  const { data: novoFim, error: errGrant } = await supabaseService.rpc('hosted_conceder_acesso', {
    p_account_id: accountId,
    p_billing_event_id: eventoId,
    p_kind: eventType === 'subscription_renewed' ? 'renewal' : 'purchase',
    p_days: dias,
    p_plan_code: planCode,
    p_note: info.external_order_id ? `pedido ${info.external_order_id}` : null,
  });
  if (errGrant) throw new Error(`falha ao conceder acesso: ${errGrant.message}`);

  await espelharConta(produto.id, accountId!, email, info.customer_name);
  await marcarEntregue(eventoId, produto.id);

  const partes = [senhaInicial ? 'conta criada' : 'conta já existia'];
  partes.push(novoFim ? `+${dias} dias, até ${String(novoFim).slice(0, 10)}` : 'período já aplicado por este evento');
  if (planCode) partes.push(`plano ${planCode}`);

  return {
    entregue: true,
    via: 'conta',
    externalUserId: accountId,
    senhaInicial,
    detalhe: partes.join('; '),
  };
}

async function revogar(
  produto: ProdutoHospedado,
  eventoId: string,
  eventType: string,
  email: string,
  orderId: string | null,
): Promise<ResultadoEntrega> {
  const { data } = await supabaseService
    .from('hosted_accounts')
    .select('id, is_active')
    .eq('product_id', produto.id)
    .eq('email_normalized', email)
    .maybeSingle();
  const conta = data as { id: string; is_active: boolean } | null;

  // Reembolso de quem nunca teve conta (entrega ligada depois) é estado correto.
  if (!conta) return { entregue: false, motivo: `cliente não tem conta em ${produto.slug}` };

  const motivo = `${eventType}${orderId ? ` · pedido ${orderId}` : ''}`;
  await supabaseService
    .from('hosted_accounts')
    .update({ is_active: false, deactivated_reason: motivo, updated_at: new Date().toISOString() })
    .eq('id', conta.id);

  await supabaseService
    .from('hosted_access_grants')
    .upsert(
      { account_id: conta.id, billing_event_id: eventoId, kind: 'revoke', days: 0, note: motivo },
      { onConflict: 'billing_event_id', ignoreDuplicates: true },
    );

  await revokeAllHostedSessions(conta.id, `acesso revogado: ${eventType}`);
  await supabaseService
    .from('product_accounts')
    .update({ is_active: false, last_synced_at: new Date().toISOString() })
    .eq('product_id', produto.id)
    .eq('email_normalized', email);
  await marcarEntregue(eventoId, produto.id);

  return {
    entregue: true,
    via: 'revogacao',
    externalUserId: conta.id,
    detalhe: conta.is_active ? 'acesso revogado' : 'conta já estava desativada',
  };
}

/** `month`/`year` a partir do corpo normalizado (Kiwify põe em offer.interval; Cakto varia). */
function intervaloDaOferta(dados: Record<string, unknown>): string | null {
  const pegar = (o: unknown, ...ks: string[]) => {
    if (!o || typeof o !== 'object') return null;
    for (const k of ks) {
      const v = (o as Record<string, unknown>)[k];
      if (v != null && String(v).trim()) return String(v).toLowerCase();
    }
    return null;
  };
  // `intervalType` antes de `interval`: a Cakto manda interval = 1 (a
  // quantidade) junto com intervalType = 'year' (a unidade).
  const chaves = ['intervalType', 'interval_type', 'periodicity', 'frequency', 'interval'];
  const bruto =
    pegar(dados.offer, ...chaves) ?? pegar(dados.subscription, ...chaves) ?? pegar(dados.product, ...chaves);
  if (!bruto) return null;
  // Âncoras de propósito: "plano mensal" contém "ano".
  if (/year|annual|anual|^anos?$|^365$/.test(bruto)) return 'year';
  if (/month|mensal|^m[eê]s$|^30$/.test(bruto)) return 'month';
  return null; // "1", "2"… sem unidade: cai no default_days
}

export function diasDoPeriodo(
  regra: { default_days?: number; by_interval?: Record<string, number> } | null,
  intervalo: string | null,
): number {
  const porIntervalo = intervalo ? regra?.by_interval?.[intervalo] : undefined;
  const dias = Number(porIntervalo ?? regra?.default_days ?? 30);
  return Number.isFinite(dias) && dias > 0 ? Math.round(dias) : 30;
}

async function planoDaOferta(gatewayId: string, externalOfferId: string | null): Promise<string | null> {
  if (!externalOfferId) return null;
  const { data } = await supabaseService
    .from('offers')
    .select('plan_code')
    .eq('gateway_id', gatewayId)
    .eq('external_offer_id', externalOfferId)
    .maybeSingle();
  return (data as { plan_code: string | null } | null)?.plan_code ?? null;
}

/** customer_id do evento, ou o do armazém pelo e-mail (processarEvento resolve antes). */
async function clienteDoEvento(doEvento: string | null, email: string): Promise<string | null> {
  if (doEvento) return doEvento;
  const { data } = await supabaseService
    .from('customers')
    .select('id')
    .eq('email_normalized', email)
    .is('merged_into', null)
    .maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

/**
 * Espelha a conta em product_accounts, como a sincronização faz com os
 * produtos que têm backend — é dali que Clientes, Matriz e e-mail leem.
 */
async function espelharConta(productId: string, accountId: string, email: string, nome: string | null) {
  const { data } = await supabaseService
    .from('hosted_accounts')
    .select('customer_id, is_active, access_until, plan_code, created_at')
    .eq('id', accountId)
    .single();
  const a = data as {
    customer_id: string | null;
    is_active: boolean;
    access_until: string | null;
    plan_code: string | null;
    created_at: string;
  };
  const ativa = a.is_active && !!a.access_until && new Date(a.access_until).getTime() > Date.now();

  await supabaseService.from('product_accounts').upsert(
    {
      product_id: productId,
      customer_id: a.customer_id,
      external_user_id: accountId,
      email_raw: email,
      email_normalized: email,
      full_name: nome,
      is_active: a.is_active,
      plan_slug: a.plan_code,
      period_end: a.access_until,
      subscription_status: ativa ? 'active' : 'expired',
      created_at_remote: a.created_at,
      last_synced_at: new Date().toISOString(),
    },
    { onConflict: 'product_id,email_normalized' },
  );
}

async function marcarEntregue(eventoId: string, productId: string): Promise<void> {
  await supabaseService
    .from('billing_events')
    .update({ delivered_at: new Date().toISOString(), delivered_product_id: productId })
    .eq('id', eventoId);
}
