import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { rotuloDoEvento } from '@/lib/email/eventos';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * GET /api/admin/email/envios — o que cada evento disparou, e por qual caixa.
 *
 * Junta DUAS tabelas porque elas respondem a perguntas diferentes, e só as
 * duas juntas respondem "o cliente recebeu?":
 *
 *   email_event_schedule — o que o evento MANDOU enviar. Inclui o que ainda
 *     não saiu, o que foi pulado e por quê. É aqui que aparece "a conta não
 *     foi criada, então a boas-vindas não saiu" — um silêncio que, olhando só
 *     o registro de envios, seria indistinguível de "nunca houve evento".
 *
 *   email_logs — o que de fato SAIU, por qual conta SMTP e com qual erro.
 *
 * Sem a primeira, um e-mail que nunca foi tentado não existe em lugar nenhum —
 * foi exatamente o que aconteceu antes de a fila ser ligada: zero linha em
 * email_logs, e nada dizendo que havia compras esperando.
 */

interface LinhaFila {
  id: string;
  product_id: string;
  campaign_id: string | null;
  template_key: string | null;
  event_type: string;
  customer_email: string;
  status: string;
  attempts: number;
  last_error: string | null;
  due_at: string;
  sent_at: string | null;
  created_at: string;
  source_event_id: string | null;
}

interface LinhaLog {
  id: string;
  product_id: string | null;
  recipient: string;
  subject: string | null;
  template_key: string | null;
  status: string;
  error: string | null;
  smtp_account_id: string | null;
  campaign_id: string | null;
  sent_at: string | null;
  created_at: string;
}

/** Tipos de evento que algum template declara — é o que define "deveria". */
async function tiposComTemplate(): Promise<Set<string>> {
  const { data } = await supabaseService.from('email_templates').select('events');
  const tipos = new Set<string>();
  for (const t of (data ?? []) as { events: string[] | null }[]) {
    for (const e of t.events ?? []) tipos.add(e);
  }
  return tipos;
}

/**
 * Eventos sem e-mail, separando os dois casos que parecem iguais na tabela e
 * pedem ações opostas.
 *
 * O ZapTurboMax tem motor de e-mail próprio: numa compra dele, QUEM avisa o
 * cliente é ele, e o Cuscuz não ter mandado nada é o comportamento correto.
 * O GLeads e o ZapFlows não têm motor nenhum — ali o cliente pagou e não
 * recebeu, de verdade.
 *
 * Misturar os dois produziria "146 eventos sem e-mail" e um impulso de
 * reprocessar tudo — que mandaria uma segunda cópia de cada aviso para 50
 * clientes do ZapTurboMax que já receberam o deles.
 */
async function eventosSemEmail(
  produtoId: string | null,
  porId: Map<string, { id: string; slug: string; name: string; architecture_json: { email?: string } | null }>,
) {
  const tipos = [...(await tiposComTemplate())];
  if (tipos.length === 0) return [];

  let q = supabaseService
    .from('billing_events')
    .select('id, product_id, event_type, customer_email, received_at, routing_reason')
    .in('event_type', tipos)
    .not('product_id', 'is', null)
    .not('customer_email', 'is', null)
    .order('received_at', { ascending: false })
    .limit(200);
  if (produtoId) q = q.eq('product_id', produtoId);

  const { data: eventos, error } = await q;
  if (error) throw new Error(error.message);

  const linhas = (eventos ?? []) as {
    id: string;
    product_id: string;
    event_type: string;
    customer_email: string;
    received_at: string;
    routing_reason: string | null;
  }[];
  if (linhas.length === 0) return [];

  /*
   * Em lotes, e não com os 200 ids de uma vez.
   *
   * PostgREST recebe o `in` na QUERYSTRING: 200 UUIDs são ~7 KB de URL, e o
   * nginx corta a requisição antes de ela chegar. O erro que volta não diz
   * "URL grande demais" — some como resposta vazia, e a tela conclui que
   * nenhum evento tem e-mail, exatamente ao contrário da verdade. É o mesmo
   * acidente que já apagou as estatísticas do painel de admin do ZapTurboMax.
   */
  const LOTE = 50;
  const comEmail = new Set<string | null>();
  for (let i = 0; i < linhas.length; i += LOTE) {
    const ids = linhas.slice(i, i + LOTE).map((l) => l.id);
    const { data: agendados, error: erroLote } = await supabaseService
      .from('email_event_schedule')
      .select('source_event_id')
      .in('source_event_id', ids);

    // Falhar alto: um lote engolido faria a tela afirmar que compras ficaram
    // sem e-mail quando o que faltou foi a consulta.
    if (erroLote) throw new Error(`Falha ao conferir a fila: ${erroLote.message}`);
    for (const a of (agendados ?? []) as { source_event_id: string | null }[]) {
      comEmail.add(a.source_event_id);
    }
  }

  return linhas
    .filter((l) => !comEmail.has(l.id))
    .slice(0, 50)
    .map((l) => {
      const p = porId.get(l.product_id);
      const motorProprio = p?.architecture_json?.email === 'proprio';
      return {
        id: l.id,
        produto: p ? { slug: p.slug, name: p.name } : null,
        evento: l.event_type,
        evento_rotulo: rotuloDoEvento(l.event_type),
        destinatario: l.customer_email,
        recebido_em: l.received_at,
        situacao: l.routing_reason,
        // true = o produto avisou o cliente por conta própria; o silêncio do
        // Cuscuz aqui é o esperado, não uma falha.
        cobertoPeloProduto: motorProprio,
      };
    });
}

export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'email.read');

    const sp = req.nextUrl.searchParams;
    const slug = sp.get('produto');
    const limiteBruto = Number(sp.get('limite') ?? '100');
    const limite = Number.isFinite(limiteBruto) ? Math.min(500, Math.max(10, limiteBruto)) : 100;

    const { data: produtosData } = await supabaseService
      .from('products')
      .select('id, slug, name, architecture_json')
      .order('sort_order');

    const produtos = (produtosData ?? []) as {
      id: string;
      slug: string;
      name: string;
      architecture_json: { email?: string } | null;
    }[];
    const porId = new Map(produtos.map((p) => [p.id, p]));

    /*
     * O filtro é por id, e não por `products.slug` embutido.
     * Um `.eq('products.slug', …)` sobre junção embutida filtra a JUNÇÃO, não a
     * linha: as linhas de outros produtos continuariam vindo, só que com
     * `products` nulo. O resultado seria uma tela que parece filtrada e não está.
     */
    const produtoId = slug ? (produtos.find((p) => p.slug === slug)?.id ?? null) : null;
    if (slug && !produtoId) return fail(404, `Produto "${slug}" não existe.`);

    let qFila = supabaseService
      .from('email_event_schedule')
      .select(
        'id, product_id, campaign_id, template_key, event_type, customer_email, status, attempts, last_error, due_at, sent_at, created_at, source_event_id',
      )
      .order('created_at', { ascending: false })
      .limit(limite);
    if (produtoId) qFila = qFila.eq('product_id', produtoId);

    let qLogs = supabaseService
      .from('email_logs')
      .select(
        'id, product_id, recipient, subject, template_key, status, error, smtp_account_id, campaign_id, sent_at, created_at',
      )
      .order('created_at', { ascending: false })
      .limit(limite);
    if (produtoId) qLogs = qLogs.eq('product_id', produtoId);

    const [fila, logs, contas] = await Promise.all([
      qFila,
      qLogs,
      supabaseService.from('smtp_accounts').select('id, auth_username, from_email, from_name'),
    ]);

    if (fila.error) throw new Error(fila.error.message);
    if (logs.error) throw new Error(logs.error.message);

    const caixas = new Map(
      ((contas.data ?? []) as { id: string; auth_username: string; from_email: string; from_name: string | null }[]).map(
        (c) => [c.id, c],
      ),
    );

    /*
     * Casa o registro de envio com o item da fila por (destinatário, template).
     * É aproximado de propósito: a alternativa seria uma coluna nova ligando as
     * duas tabelas, e ela não ajudaria o caso que importa — o item que NUNCA
     * virou envio, que é justamente o que não tem log para casar.
     */
    const logPorChave = new Map<string, LinhaLog>();
    for (const l of (logs.data ?? []) as LinhaLog[]) {
      const chave = `${l.product_id}|${l.recipient.toLowerCase()}|${l.template_key ?? ''}`;
      if (!logPorChave.has(chave)) logPorChave.set(chave, l);
    }

    const linhas = ((fila.data ?? []) as LinhaFila[]).map((f) => {
      const produto = porId.get(f.product_id);
      const log = logPorChave.get(`${f.product_id}|${f.customer_email.toLowerCase()}|${f.template_key ?? ''}`);
      const caixa = log?.smtp_account_id ? caixas.get(log.smtp_account_id) : null;

      return {
        id: f.id,
        produto: produto ? { slug: produto.slug, name: produto.name } : null,
        evento: f.event_type,
        evento_rotulo: rotuloDoEvento(f.event_type),
        origem: f.template_key ? 'template' : 'campanha',
        template: f.template_key,
        destinatario: f.customer_email,
        assunto: log?.subject ?? null,
        status: f.status,
        motivo: f.last_error,
        tentativas: f.attempts,
        agendado_para: f.due_at,
        enviado_em: f.sent_at ?? log?.sent_at ?? null,
        criado_em: f.created_at,
        evento_id: f.source_event_id,
        // Por qual caixa saiu — o remetente que o cliente viu, e a conta que
        // de fato autenticou, que raramente são a mesma coisa.
        caixa: caixa
          ? { remetente: caixa.from_email, autentica: caixa.auth_username, nome: caixa.from_name }
          : null,
      };
    });

    /*
     * Envios sem item de fila: o teste de conta SMTP e qualquer envio futuro
     * que não nasça de um evento. Sem isto, mandar um teste pelo painel não
     * apareceria em lugar nenhum.
     */
    const naFila = new Set(
      linhas.map((l) => `${l.produto?.slug ?? ''}|${l.destinatario.toLowerCase()}|${l.template ?? ''}`),
    );
    const avulsos = ((logs.data ?? []) as LinhaLog[])
      .filter((l) => {
        const p = l.product_id ? porId.get(l.product_id) : null;
        return !naFila.has(`${p?.slug ?? ''}|${l.recipient.toLowerCase()}|${l.template_key ?? ''}`);
      })
      .map((l) => {
        const produto = l.product_id ? porId.get(l.product_id) : null;
        const caixa = l.smtp_account_id ? caixas.get(l.smtp_account_id) : null;
        return {
          id: l.id,
          produto: produto ? { slug: produto.slug, name: produto.name } : null,
          evento: null,
          evento_rotulo: 'fora de evento',
          origem: 'avulso' as const,
          template: l.template_key,
          destinatario: l.recipient,
          assunto: l.subject,
          status: l.status,
          motivo: l.error,
          tentativas: 0,
          agendado_para: l.created_at,
          enviado_em: l.sent_at,
          criado_em: l.created_at,
          evento_id: null,
          caixa: caixa
            ? { remetente: caixa.from_email, autentica: caixa.auth_username, nome: caixa.from_name }
            : null,
        };
      });

    const todos = [...linhas, ...avulsos].sort((a, b) => b.criado_em.localeCompare(a.criado_em));

    const resumo = {
      total: todos.length,
      enviados: todos.filter((l) => l.status === 'sent').length,
      pendentes: todos.filter((l) => l.status === 'pending' || l.status === 'processing').length,
      pulados: todos.filter((l) => l.status === 'skipped' || l.status === 'suppressed').length,
      falhas: todos.filter((l) => l.status === 'failed').length,
    };

    /*
     * Por produto, para a pergunta "qual e-mail saiu de qual SaaS" ser
     * respondida por um número e não por quem conta as linhas da tabela.
     */
    const porProduto = produtos.map((p) => {
      const dele = todos.filter((l) => l.produto?.slug === p.slug);
      return {
        slug: p.slug,
        name: p.name,
        total: dele.length,
        enviados: dele.filter((l) => l.status === 'sent').length,
        pendentes: dele.filter((l) => l.status === 'pending' || l.status === 'processing').length,
        pulados: dele.filter((l) => l.status === 'skipped' || l.status === 'suppressed').length,
        falhas: dele.filter((l) => l.status === 'failed').length,
        ultimo_envio:
          dele.filter((l) => l.enviado_em).sort((a, b) => (b.enviado_em ?? '').localeCompare(a.enviado_em ?? ''))[0]
            ?.enviado_em ?? null,
      };
    });

    /*
     * Eventos que DEVERIAM ter gerado e-mail e não geraram.
     *
     * Sem esta lista a tela mente por omissão: ela mostraria uma fila vazia
     * tanto quando nada foi vendido quanto quando houve compra e o e-mail não
     * saiu — que são situações opostas. O caso real que a motivou: eventos
     * processados antes de a ligação evento→e-mail existir ficaram sem nenhum
     * registro, e a única forma de notar seria contar compras à mão.
     */
    const semEmail = await eventosSemEmail(produtoId, porId);

    return ok({
      produtos: produtos.map((p) => ({ slug: p.slug, name: p.name })),
      resumo,
      porProduto,
      linhas: todos,
      semEmail,
    });
  } catch (e) {
    const r = handleAuthError(e);
    if (r) return r;
    return fail(500, e instanceof Error ? e.message : 'Falha ao ler os envios');
  }
}
