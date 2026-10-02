import { supabaseService } from '@/lib/supabase/service';
import { chamarProduto } from '@/lib/connector/client';
import { emailValido, normalizarEmail } from '@/lib/identity/normalize';

/**
 * Espelha usuários, pagamentos e assinaturas dos produtos.
 *
 * Dirigido por CAPACIDADE: cada recurso só é buscado se o produto declarou que
 * o exporta. Nenhum lugar aqui pergunta qual produto é — o ZapFlows não tem
 * faturamento e simplesmente não declara `export_payments`, então as rotas de
 * pagamento nunca são chamadas nele.
 *
 * Cada rodada começa SEM cursor e pagina até o fim. Isso não é desperdício: é
 * o que captura linha antiga que foi ALTERADA. No ZapTurboMax `updated_at` é
 * anulável, então não dá para ordenar por última alteração sem perder linha; o
 * produto filtra por created_at OU updated_at e ordena por created_at, e
 * recomeçar do zero a cada rodada é o que faz a linha alterada reaparecer.
 */

export interface ResultadoRecurso {
  recurso: string;
  vistos: number;
  gravados: number;
  erros: number;
  paginas: number;
  detalhe?: string;
}

interface Produto {
  id: string;
  slug: string;
  baseUrl: string;
  capabilities: string[];
}

const LIMITE_PAGINAS = 50; // teto de segurança contra cursor que não avança

async function paginarProduto<T>(
  produto: Produto,
  caminho: string,
  since: string | null,
  aoReceber: (itens: T[]) => Promise<{ gravados: number; erros: number }>,
): Promise<ResultadoRecurso> {
  const r: ResultadoRecurso = { recurso: caminho, vistos: 0, gravados: 0, erros: 0, paginas: 0 };
  let cursor: string | null = null;

  for (let i = 0; i < LIMITE_PAGINAS; i++) {
    const qs = new URLSearchParams({ limit: '200' });
    if (since) qs.set('since', since);
    if (cursor) qs.set('cursor', cursor);

    const resposta = await chamarProduto<{
      items?: T[];
      next_cursor?: string | null;
      has_more?: boolean;
    }>({ productId: produto.id, baseUrl: produto.baseUrl, caminho: `${caminho}?${qs}` });

    if (!resposta.ok) {
      r.erros += 1;
      r.detalhe = resposta.error ?? `HTTP ${resposta.status}`;
      return r;
    }

    const itens = resposta.data?.items ?? [];
    r.paginas += 1;
    r.vistos += itens.length;

    if (itens.length > 0) {
      const { gravados, erros } = await aoReceber(itens);
      r.gravados += gravados;
      r.erros += erros;
    }

    const proximo = resposta.data?.next_cursor ?? null;
    if (!resposta.data?.has_more || !proximo || proximo === cursor) break;
    cursor = proximo;
  }

  return r;
}

/** Acha ou cria o cliente pelo e-mail normalizado. */
async function resolverCliente(
  email: string,
  nome: string | null,
  telefone: string | null,
): Promise<string | null> {
  if (!emailValido(email)) return null;
  const normalizado = normalizarEmail(email);

  const { data } = await supabaseService
    .from('customers')
    .select('id')
    .eq('email_normalized', normalizado)
    .is('merged_into', null)
    .maybeSingle();

  const existente = (data as { id: string } | null)?.id;
  if (existente) return existente;

  const { data: criado, error } = await supabaseService
    .from('customers')
    .insert({ email_normalized: normalizado, display_name: nome, phone: telefone })
    .select('id')
    .single();

  // Corrida entre duas sincronizações: o índice único resolve, basta reler.
  if (error?.code === '23505') {
    const { data: relido } = await supabaseService
      .from('customers')
      .select('id')
      .eq('email_normalized', normalizado)
      .is('merged_into', null)
      .maybeSingle();
    return (relido as { id: string } | null)?.id ?? null;
  }
  if (error || !criado) return null;
  return (criado as { id: string }).id;
}

interface UsuarioRemoto {
  external_user_id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  role: string | null;
  is_active: boolean;
  quota: Record<string, unknown>;
  created_at: string;
  updated_at: string | null;
}

export async function sincronizarUsuarios(produto: Produto, since: string | null) {
  return paginarProduto<UsuarioRemoto>(produto, '/api/internal/cuscuz/v1/users', since, async (itens) => {
    let gravados = 0;
    let erros = 0;

    for (const u of itens) {
      if (!emailValido(u.email)) {
        erros += 1;
        continue;
      }
      const customerId = await resolverCliente(u.email, u.full_name, u.phone);

      const { error } = await supabaseService.from('product_accounts').upsert(
        {
          product_id: produto.id,
          customer_id: customerId,
          external_user_id: u.external_user_id,
          email_raw: u.email,
          email_normalized: normalizarEmail(u.email),
          full_name: u.full_name,
          phone: u.phone,
          status_remote: u.role,
          is_active: u.is_active,
          quotas_json: u.quota ?? {},
          created_at_remote: u.created_at,
          last_synced_at: new Date().toISOString(),
        },
        { onConflict: 'product_id,email_normalized' },
      );

      if (error) erros += 1;
      else gravados += 1;
    }
    return { gravados, erros };
  });
}

interface PagamentoRemoto {
  external_order_id: string;
  external_user_id: string | null;
  gateway: string;
  status: string;
  amount_cents: number | null;
  currency: string;
  payment_method: string | null;
  offer_name: string | null;
  ref_id: string | null;
  paid_at: string | null;
  refunded_at: string | null;
  chargedback_at: string | null;
  created_at: string;
}

export async function sincronizarPagamentos(
  produto: Produto,
  since: string | null,
  gatewaysPorSlug: Map<string, string>,
) {
  return paginarProduto<PagamentoRemoto>(
    produto,
    '/api/internal/cuscuz/v1/payments',
    since,
    async (itens) => {
      let gravados = 0;
      let erros = 0;

      for (const p of itens) {
        const gatewayId = gatewaysPorSlug.get(p.gateway) ?? gatewaysPorSlug.get('cakto') ?? null;

        // Liga ao cliente pela conta já espelhada, que é a única ponte
        // confiável: `external_user_id` só tem significado dentro do produto.
        let customerId: string | null = null;
        if (p.external_user_id) {
          const { data } = await supabaseService
            .from('product_accounts')
            .select('customer_id')
            .eq('product_id', produto.id)
            .eq('external_user_id', p.external_user_id)
            .maybeSingle();
          customerId = (data as { customer_id: string | null } | null)?.customer_id ?? null;
        }

        const { error } = await supabaseService.from('payments').upsert(
          {
            product_id: produto.id,
            gateway_id: gatewayId,
            customer_id: customerId,
            external_order_id: p.external_order_id,
            env: 'prod',
            status: p.status,
            amount_cents: p.amount_cents,
            currency: p.currency || 'BRL',
            payment_method: p.payment_method,
            offer_name: p.offer_name,
            ref_id: p.ref_id,
            paid_at: p.paid_at,
            refunded_at: p.refunded_at,
            chargedback_at: p.chargedback_at,
            // Marca a origem: linha vinda da varredura não tem o corpo
            // assinado do gateway, então em conflito ela PERDE para a que veio
            // pelo webhook.
            source: 'product_sync',
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'gateway_id,product_id,env,external_order_id' },
        );

        if (error) erros += 1;
        else gravados += 1;
      }
      return { gravados, erros };
    },
  );
}

interface AssinaturaRemota {
  external_subscription_id: string;
  external_user_id: string;
  status: string;
  current_period_start: string | null;
  current_period_end: string | null;
  next_payment_date: string | null;
  last_order_id: string | null;
  canceled_at: string | null;
  effective_active: boolean;
  created_at: string;
}

const STATUS_VALIDOS = new Set([
  'trialing',
  'active',
  'past_due',
  'canceled',
  'expired',
  'refunded',
  'chargedback',
]);

export async function sincronizarAssinaturas(produto: Produto, since: string | null) {
  return paginarProduto<AssinaturaRemota>(
    produto,
    '/api/internal/cuscuz/v1/subscriptions',
    since,
    async (itens) => {
      let gravados = 0;
      let erros = 0;

      for (const s of itens) {
        const { data } = await supabaseService
          .from('product_accounts')
          .select('customer_id')
          .eq('product_id', produto.id)
          .eq('external_user_id', s.external_user_id)
          .maybeSingle();
        const customerId = (data as { customer_id: string | null } | null)?.customer_id;
        if (!customerId) {
          // Sem conta espelhada ainda: a próxima rodada pega, depois que
          // usuários for sincronizado. Não é erro.
          continue;
        }

        /*
         * `effective_active` manda, não `status`.
         *
         * No GLeads a expiração não é materializada: `status` continua
         * 'active' em conta vencida. Gravar o status cru faria o painel
         * contar como ativa uma assinatura que o próprio produto já não honra.
         */
        const statusFinal = s.effective_active
          ? 'active'
          : STATUS_VALIDOS.has(s.status) && s.status !== 'active'
            ? s.status
            : 'expired';

        /*
         * Encerra outra assinatura viva do mesmo cliente neste produto.
         *
         * `uq_subscriptions_viva` admite só uma viva por (produto, cliente).
         * Quando o produto troca a assinatura de um cliente — upgrade, nova
         * compra depois de cancelar — chega um `external_sub_id` novo, e sem
         * fechar a anterior o upsert bateria no índice parcial e a linha nova
         * nunca entraria. Fechar é o certo também no mérito: o produto está
         * dizendo qual é a assinatura corrente.
         */
        if (statusFinal === 'active' || statusFinal === 'past_due' || statusFinal === 'trialing') {
          await supabaseService
            .from('subscriptions')
            .update({ status: 'expired', ended_at: new Date().toISOString() })
            .eq('product_id', produto.id)
            .eq('customer_id', customerId)
            .neq('external_sub_id', s.external_subscription_id)
            .in('status', ['active', 'past_due', 'trialing']);
        }

        const { error } = await supabaseService.from('subscriptions').upsert(
          {
            product_id: produto.id,
            customer_id: customerId,
            external_sub_id: s.external_subscription_id,
            status: statusFinal,
            started_at: s.current_period_start ?? s.created_at,
            current_period_start: s.current_period_start,
            current_period_end: s.current_period_end,
            next_payment_date: s.next_payment_date,
            last_order_id: s.last_order_id,
            ended_at: s.canceled_at,
            source: 'gateway',
            confidence: 'exact',
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'product_id,external_sub_id' },
        );

        if (error) erros += 1;
        else gravados += 1;
      }
      return { gravados, erros };
    },
  );
}
