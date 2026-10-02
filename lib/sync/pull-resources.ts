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

/**
 * Carrega de uma vez as contas espelhadas de uma página inteira.
 *
 * Substitui a consulta por linha que havia aqui: numa página de 200
 * pagamentos eram 200 idas ao banco só para descobrir o dono de cada um.
 * Agora é UMA, e o laço lê de um Map.
 *
 * Não é cache — é a consulta certa. Cache teria o problema de dado velho; isto
 * não tem, porque o lote é lido no momento em que a página chega.
 *
 * O `.in()` é fatiado em blocos de 200: uma lista grande demais estoura o
 * tamanho da URL do PostgREST, e o erro que volta é genérico e difícil de
 * diagnosticar — foi exatamente assim que o painel de usuários do ZapTurboMax
 * passou a mostrar estatística zerada para todo mundo.
 */
async function carregarContasPorExternalId(
  productId: string,
  ids: (string | null)[],
): Promise<Map<string, string | null>> {
  const unicos = [...new Set(ids.filter((i): i is string => Boolean(i)))];
  const mapa = new Map<string, string | null>();
  if (unicos.length === 0) return mapa;

  for (let i = 0; i < unicos.length; i += 200) {
    const bloco = unicos.slice(i, i + 200);
    const { data, error } = await supabaseService
      .from('product_accounts')
      .select('external_user_id, customer_id')
      .eq('product_id', productId)
      .in('external_user_id', bloco);

    if (error) throw new Error(`Falha ao carregar contas: ${error.message}`);
    for (const linha of (data ?? []) as { external_user_id: string; customer_id: string | null }[]) {
      mapa.set(linha.external_user_id, linha.customer_id);
    }
  }
  return mapa;
}

/**
 * Grava uma página inteira numa chamada, com volta para linha a linha.
 *
 * O upsert em lote troca 200 idas ao banco por uma. O risco é conhecido: uma
 * linha ruim derruba o lote inteiro e some com a contagem de erros. Daí o
 * fallback — se o lote falha, refaz linha a linha, o que isola a linha
 * problemática e preserva o número de gravados e de erros.
 *
 * Na prática o caminho lento quase nunca roda; quando roda, é exatamente
 * quando se precisa saber QUAL linha está errada.
 */
async function gravarEmLote(
  tabela: string,
  linhas: Record<string, unknown>[],
  onConflict: string,
): Promise<{ gravados: number; erros: number; detalhe?: string }> {
  if (linhas.length === 0) return { gravados: 0, erros: 0 };

  const { error } = await supabaseService.from(tabela).upsert(linhas, { onConflict });
  if (!error) return { gravados: linhas.length, erros: 0 };

  console.warn(`[sync] lote em ${tabela} falhou (${error.message}); refazendo linha a linha`);

  let gravados = 0;
  let erros = 0;
  let primeiroErro: string | undefined;

  for (const linha of linhas) {
    const { error: e } = await supabaseService.from(tabela).upsert(linha, { onConflict });
    if (e) {
      erros += 1;
      primeiroErro ??= e.message;
    } else {
      gravados += 1;
    }
  }
  return { gravados, erros, detalhe: primeiroErro };
}

/** Mesma ideia para clientes por e-mail, usada na sincronização de usuários. */
async function carregarClientesPorEmail(emails: string[]): Promise<Map<string, string>> {
  const unicos = [...new Set(emails.filter(Boolean))];
  const mapa = new Map<string, string>();
  if (unicos.length === 0) return mapa;

  for (let i = 0; i < unicos.length; i += 200) {
    const bloco = unicos.slice(i, i + 200);
    const { data, error } = await supabaseService
      .from('customers')
      .select('id, email_normalized')
      .is('merged_into', null)
      .in('email_normalized', bloco);

    if (error) throw new Error(`Falha ao carregar clientes: ${error.message}`);
    for (const c of (data ?? []) as { id: string; email_normalized: string }[]) {
      mapa.set(c.email_normalized, c.id);
    }
  }
  return mapa;
}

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

    // Uma consulta para a página inteira. Quem já existe sai daqui; só quem
    // falta passa pelo INSERT individual mais abaixo.
    const jaConhecidos = await carregarClientesPorEmail(
      itens.filter((u) => emailValido(u.email)).map((u) => normalizarEmail(u.email)),
    );
    const paraGravar: Record<string, unknown>[] = [];

    for (const u of itens) {
      if (!emailValido(u.email)) {
        erros += 1;
        continue;
      }
      const normalizado = normalizarEmail(u.email);
      const customerId =
        jaConhecidos.get(normalizado) ??
        (await resolverCliente(u.email, u.full_name, u.phone));

      paraGravar.push({
        product_id: produto.id,
        customer_id: customerId,
        external_user_id: u.external_user_id,
        email_raw: u.email,
        email_normalized: normalizado,
        full_name: u.full_name,
        phone: u.phone,
        status_remote: u.role,
        is_active: u.is_active,
        quotas_json: u.quota ?? {},
        created_at_remote: u.created_at,
        last_synced_at: new Date().toISOString(),
      });
    }

    const r = await gravarEmLote('product_accounts', paraGravar, 'product_id,email_normalized');
    return { gravados: gravados + r.gravados, erros: erros + r.erros };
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

      // Uma consulta para a página inteira, em vez de uma por pagamento.
      // `external_user_id` só tem significado dentro do produto, então a conta
      // espelhada continua sendo a única ponte confiável até o cliente.
      const contas = await carregarContasPorExternalId(
        produto.id,
        itens.map((p) => p.external_user_id),
      );
      const paraGravar: Record<string, unknown>[] = [];

      for (const p of itens) {
        const gatewayId = gatewaysPorSlug.get(p.gateway) ?? gatewaysPorSlug.get('cakto') ?? null;
        const customerId = p.external_user_id ? (contas.get(p.external_user_id) ?? null) : null;

        paraGravar.push(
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
        );
      }

      const r = await gravarEmLote(
        'payments',
        paraGravar,
        'gateway_id,product_id,env,external_order_id',
      );
      return { gravados: gravados + r.gravados, erros: erros + r.erros };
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

      const contas = await carregarContasPorExternalId(
        produto.id,
        itens.map((s) => s.external_user_id),
      );

      for (const s of itens) {
        const customerId = contas.get(s.external_user_id) ?? null;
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
