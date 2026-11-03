import { supabaseService } from '@/lib/supabase/service';
import { renderizarTemplate } from '@/lib/email/templates';
import { enviar } from '@/lib/email/smtp';
import { aplicarVariaveis, htmlParaTexto, montarLayout, type Marca } from '@/lib/email/layout';
import { motivoDeSupressao } from '@/lib/email/supressao';
import { linkDeDescadastro } from '@/lib/email/descadastro';

/**
 * A ligação que faltava: evento de faturamento → e-mail.
 *
 * O motor de e-mail estava inteiro (contas, marcas, templates por produto,
 * catálogo de eventos, tela de campanhas) e mesmo assim `email_logs` tinha zero
 * linha — porque ninguém chamava. `processarEvento` registrava cliente e
 * pagamento e parava ali. Uma compra do ZapFlows entrou, virou pagamento, e o
 * cliente não recebeu nada.
 *
 * O caminho é em DUAS etapas, e não envio direto dentro do webhook:
 *
 *   1. ENFILEIRA em `email_event_schedule`, de forma síncrona e deduplicada.
 *   2. Um cron DRENA e envia.
 *
 * Enviar dentro do processamento do webhook amarraria o 200 para o gateway ao
 * tempo de resposta do SMTP da Hostinger — e um timeout lá faria o gateway
 * reenviar o evento inteiro. Com a fila, a mensagem sobrevive a reinício de
 * container e a retentativa não duplica, porque o dedup está em índice único.
 */

/** Quais eventos nunca geram e-mail, por mais que um template os declare. */
const SEM_EMAIL = new Set(['checkout_abandonment_sem_email']);

interface EventoParaEmail {
  id: string;
  product_id: string | null;
  event_type: string | null;
  customer_email: string | null;
  customer_name: string | null;
  customer_id: string | null;
  external_order_id: string | null;
  amount_cents: number | null;
  normalized_json: { data?: Record<string, unknown> } | null;
}

/**
 * Enfileira os e-mails que este evento dispara. Idempotente.
 *
 * Dois caminhos, nesta ordem:
 *   - TEMPLATES cujo `events` contém o tipo do evento (o transacional);
 *   - CAMPANHAS ativas para o mesmo tipo (texto próprio e atraso).
 */
export async function enfileirarEmailsDoEvento(
  eventoId: string,
  extras?: { senhaInicial?: string | null },
): Promise<{ enfileirados: number; motivos: string[] }> {
  const motivos: string[] = [];

  const { data } = await supabaseService
    .from('billing_events')
    .select(
      'id, product_id, event_type, customer_email, customer_name, customer_id, external_order_id, amount_cents, normalized_json',
    )
    .eq('id', eventoId)
    .maybeSingle();

  const ev = data as EventoParaEmail | null;
  if (!ev?.product_id) return { enfileirados: 0, motivos: ['evento sem produto'] };

  /*
   * Quem envia é decisão do produto, e ela vem antes de qualquer outra coisa.
   *
   * O ZapTurboMax tem motor próprio e já avisa o cliente na mesma compra.
   * Enfileirar aqui mandaria uma SEGUNDA cópia de cada aviso — e nem o dedup
   * pegaria, porque os dois dedups vivem em bancos diferentes, cada um cego
   * para o outro. É a mesma armadilha que existe hoje entre o
   * `enqueueRecentGleadsBillingEvents()` do ZTM e o pull do Cuscuz.
   *
   * O evento continua gravado e aparece na tela de disparos marcado como
   * "o próprio produto": acompanhar não é enviar.
   */
  const { data: prod } = await supabaseService
    .from('products')
    .select('email_mode, architecture_json')
    .eq('id', ev.product_id)
    .maybeSingle();

  const produto = prod as {
    email_mode: string;
    architecture_json: { senha_inicial_padrao?: string } | null;
  } | null;
  const modo = produto?.email_mode ?? 'off';

  /*
   * Produto que cria a conta sozinho com senha fixa (o GLeads, na compra pela
   * Cakto) não devolve senha nenhuma ao Cuscuz — e o `welcome` exige
   * `{{Senha}}`. A senha fixa vem da configuração do produto, nunca do código.
   * A senha devolvida por uma entrega, quando existe, tem precedência.
   */
  const senhaPadrao = produto?.architecture_json?.senha_inicial_padrao?.trim() || null;
  extras = { ...extras, senhaInicial: extras?.senhaInicial ?? senhaPadrao };
  if (modo === 'produto') {
    return { enfileirados: 0, motivos: ['o próprio produto envia este e-mail'] };
  }
  if (modo === 'off') {
    return { enfileirados: 0, motivos: ['envio de e-mail desligado para este produto'] };
  }
  if (!ev.event_type || SEM_EMAIL.has(ev.event_type)) {
    return { enfileirados: 0, motivos: ['evento não dispara e-mail'] };
  }
  if (!ev.customer_email) return { enfileirados: 0, motivos: ['evento sem e-mail de cliente'] };

  const email = ev.customer_email.trim().toLowerCase();

  // Supressão vale antes de enfileirar: não adianta agendar para quem pediu
  // para sair ou para um endereço que já voltou como inexistente.
  const motivoSupressao = await motivoDeSupressao(email, ev.product_id);
  if (motivoSupressao) {
    return { enfileirados: 0, motivos: [`endereço suprimido: ${motivoSupressao}`] };
  }

  const linhas: Record<string, unknown>[] = [];

  /*
   * A chave de dedup usa o PEDIDO, não o id do evento.
   *
   * Uma única compra da Cakto chega como `purchase_approved` E
   * `subscription_created` — foi o que aconteceu na compra do ZapFlows. Com o
   * id do evento na chave, o cliente receberia duas boas-vindas da mesma
   * compra. Com o pedido, recebe uma. Renovação tem outro pedido e manda outra,
   * que é o comportamento certo.
   *
   * Sem pedido (carrinho abandonado), o escopo é tipo + pessoa + dia. O mesmo
   * abandono do B2B chega duas vezes — pelo webhook e pela sincronização — e,
   * com o id do evento na chave, o cliente recebia os dois e-mails.
   */
  const dia = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const escopo = ev.external_order_id || `${ev.event_type}:${email}:${dia}`;

  // ── 1. Templates que declaram este evento ────────────────────────────────
  const { data: templates } = await supabaseService
    .from('email_templates')
    .select('key, events, enabled, toggleable')
    .eq('product_id', ev.product_id)
    .contains('events', [ev.event_type]);

  for (const t of (templates ?? []) as {
    key: string;
    enabled: boolean;
    toggleable: boolean;
  }[]) {
    if (t.toggleable && !t.enabled) {
      motivos.push(`template ${t.key} desligado`);
      continue;
    }
    linhas.push({
      campaign_id: null,
      template_key: t.key,
      product_id: ev.product_id,
      event_type: ev.event_type,
      dedup_key: `tpl:${t.key}:${ev.product_id}:${escopo}`,
      source_event_id: ev.id,
      customer_email: email,
      payload_json: variaveisDoEvento(ev, extras),
      due_at: new Date().toISOString(),
    });
  }

  // ── 2. Campanhas ativas para este evento ─────────────────────────────────
  const { data: campanhas } = await supabaseService
    .from('email_event_campaigns')
    .select('id, delay_minutes, template_key')
    .eq('product_id', ev.product_id)
    .eq('event_type', ev.event_type)
    .eq('active', true);

  for (const c of (campanhas ?? []) as {
    id: string;
    delay_minutes: number;
    template_key: string | null;
  }[]) {
    linhas.push({
      campaign_id: c.id,
      template_key: c.template_key,
      product_id: ev.product_id,
      event_type: ev.event_type,
      dedup_key: `camp:${c.id}:${escopo}`,
      source_event_id: ev.id,
      customer_email: email,
      payload_json: variaveisDoEvento(ev, extras),
      due_at: new Date(Date.now() + (c.delay_minutes ?? 0) * 60_000).toISOString(),
    });
  }

  if (linhas.length === 0) {
    motivos.push(`nenhum template nem campanha para ${ev.event_type}`);
    return { enfileirados: 0, motivos };
  }

  /*
   * `ignoreDuplicates` em vez de atualizar: reprocessar um evento não pode
   * reabrir um envio já marcado como `sent`. A chave única é o que torna
   * "no máximo uma vez" uma garantia do banco, e não da ordem das chamadas.
   */
  const { data: inseridos, error } = await supabaseService
    .from('email_event_schedule')
    .upsert(linhas, { onConflict: 'dedup_key', ignoreDuplicates: true })
    .select('id');

  if (error) throw new Error(`Falha ao enfileirar e-mail: ${error.message}`);

  return { enfileirados: (inseridos ?? []).length, motivos };
}

/**
 * Variáveis que todo template de faturamento pode usar.
 *
 * `Senha` só aparece quando a conta foi criada AGORA, pela entrega. É o único
 * momento em que ela existe em claro — o produto guarda só o hash — e por isso
 * ela precisa viajar até o e-mail. `limparSegredos` a apaga da fila logo depois
 * do envio: uma senha em claro parada no banco é uma dívida que só cresce.
 */
function variaveisDoEvento(
  ev: EventoParaEmail,
  extras?: { senhaInicial?: string | null },
): Record<string, string> {
  const nome = (ev.customer_name ?? '').trim();
  return {
    Nome: nome || ev.customer_email || '',
    PrimeiroNome: nome ? nome.split(/\s+/)[0]! : '',
    Email: ev.customer_email ?? '',
    Pedido: ev.external_order_id ?? '',
    Valor:
      ev.amount_cents != null
        ? `R$ ${(ev.amount_cents / 100).toFixed(2).replace('.', ',')}`
        : '',
    Motivo: motivoDoReembolso(ev),
    ...dadosDoCheckout(ev),
    ...(extras?.senhaInicial ? { Senha: extras.senhaInicial } : {}),
  };
}

/**
 * Link para voltar ao pagamento, nome da oferta e valor quando o evento não
 * traz `amount_cents` — o caso do carrinho abandonado da Cakto, que só manda
 * `offer.price`. `{{LinkCheckout}}` estava no catálogo de variáveis e nunca
 * era preenchida: o botão do e-mail de abandono sairia apontando para nada.
 */
function dadosDoCheckout(ev: EventoParaEmail): Record<string, string> {
  const d = ev.normalized_json?.data ?? {};
  const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const oferta = (d.offer ?? null) as { name?: unknown; price?: unknown } | null;
  const produto = (d.product ?? null) as { name?: unknown } | null;

  const link = texto(d.recoveryLink) ?? texto(d.checkoutUrl) ?? texto(d.checkout_url);
  const nome = texto(oferta?.name) ?? texto(produto?.name);
  const preco = typeof oferta?.price === 'number' ? oferta.price : null;

  return {
    ...(link && /^https:\/\//.test(link) ? { LinkCheckout: link } : {}),
    ...(nome ? { Produto: nome } : {}),
    ...(ev.amount_cents == null && preco != null ? { Valor: `R$ ${preco.toFixed(2).replace('.', ',')}` } : {}),
  };
}

/**
 * O que o cliente escreveu ao pedir reembolso.
 *
 * Texto livre, digitado por ele. Vai para o template já escapado por
 * `aplicarVariaveis`, e é truncado aqui: um campo sem limite do outro lado não
 * pode virar um e-mail de dez páginas.
 */
function motivoDoReembolso(ev: EventoParaEmail): string {
  const bruto = ev.normalized_json?.data?.refund_reason;
  if (typeof bruto !== 'string') return '';
  const limpo = bruto.trim();
  return limpo.length > 500 ? `${limpo.slice(0, 500)}…` : limpo;
}

/** Chaves que não podem continuar no banco depois que a mensagem saiu. */
const SEGREDOS = ['Senha'];

function limparSegredos(payload: Record<string, string>): Record<string, string> {
  const limpo = { ...payload };
  for (const chave of SEGREDOS) delete limpo[chave];
  return limpo;
}

// ─────────────────────────────────────────────────────────────────────────────

export interface ResultadoDrenagem {
  processados: number;
  enviados: number;
  falhas: number;
  pulados: number;
  detalhes: { id: string; destino: string; estado: string; motivo?: string }[];
}

const MAX_TENTATIVAS = 5;

/**
 * Drena a fila: pega o que venceu, renderiza e envia.
 *
 * Marca `processing` antes de enviar para que duas execuções simultâneas do
 * cron não mandem a mesma mensagem duas vezes. A marcação é condicionada ao
 * status ainda ser `pending` — quem perder a corrida simplesmente não afeta
 * nenhuma linha e segue adiante.
 */
export async function drenarFilaDeEmail(limite = 50): Promise<ResultadoDrenagem> {
  const res: ResultadoDrenagem = { processados: 0, enviados: 0, falhas: 0, pulados: 0, detalhes: [] };

  const { data } = await supabaseService
    .from('email_event_schedule')
    .select(
      'id, campaign_id, broadcast_id, template_key, product_id, event_type, customer_email, payload_json, attempts, source_event_id',
    )
    .eq('status', 'pending')
    .lte('due_at', new Date().toISOString())
    .order('due_at', { ascending: true })
    .limit(limite);

  const pendentes = (data ?? []) as {
    id: string;
    campaign_id: string | null;
    broadcast_id: string | null;
    template_key: string | null;
    product_id: string;
    event_type: string;
    customer_email: string;
    payload_json: Record<string, string>;
    attempts: number;
    source_event_id: string | null;
  }[];

  /*
   * Cota de marketing esgotada: o resto dos disparos desta rodada nem tenta.
   * Cada tentativa custaria uma reserva e uma devolução no banco para ouvir a
   * mesma resposta, e sem adiar o `due_at` os mesmos itens voltariam a ocupar o
   * começo da fila a cada minuto, empurrando o transacional para fora do lote.
   */
  let semCotaDeMarketing = false;
  const adiar = async (id: string) => {
    await supabaseService
      .from('email_event_schedule')
      .update({ due_at: new Date(Date.now() + 30 * 60_000).toISOString() })
      .eq('id', id);
  };

  for (const item of pendentes) {
    if (item.broadcast_id && semCotaDeMarketing) {
      await adiar(item.id);
      continue;
    }

    const { data: reservado } = await supabaseService
      .from('email_event_schedule')
      .update({ status: 'processing', attempts: item.attempts + 1 })
      .eq('id', item.id)
      .eq('status', 'pending')
      .select('id');

    if (!reservado || reservado.length === 0) continue; // outro processo pegou
    res.processados++;

    try {
      const saida = await enviarItem(item);

      if (saida.estado === 'adiado') {
        // Devolve a tentativa que acabou de ser reservada: esperar a cota não é falha.
        semCotaDeMarketing = true;
        await supabaseService
          .from('email_event_schedule')
          .update({
            status: 'pending',
            attempts: item.attempts,
            last_error: saida.motivo ?? null,
            due_at: new Date(Date.now() + 30 * 60_000).toISOString(),
          })
          .eq('id', item.id);
        res.detalhes.push({ id: item.id, destino: item.customer_email, estado: 'adiado', ...(saida.motivo ? { motivo: saida.motivo } : {}) });
        continue;
      }

      if (saida.estado === 'sent') {
        res.enviados++;
      } else {
        res.pulados++;
      }
      await supabaseService
        .from('email_event_schedule')
        .update({
          status: saida.estado === 'sent' ? 'sent' : 'skipped',
          sent_at: saida.estado === 'sent' ? new Date().toISOString() : null,
          last_error: saida.motivo ?? null,
          payload_json: limparSegredos(item.payload_json ?? {}),
        })
        .eq('id', item.id);

      res.detalhes.push({ id: item.id, destino: item.customer_email, estado: saida.estado, ...(saida.motivo ? { motivo: saida.motivo } : {}) });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      res.falhas++;
      /*
       * Volta para `pending` enquanto houver tentativa, em vez de morrer na
       * primeira falha: SMTP cai, e um e-mail de boas-vindas perdido por uma
       * oscilação de rede é um cliente que pagou e não recebeu o acesso.
       */
      const esgotou = item.attempts + 1 >= MAX_TENTATIVAS;
      await supabaseService
        .from('email_event_schedule')
        .update({ status: esgotou ? 'failed' : 'pending', last_error: msg })
        .eq('id', item.id);

      res.detalhes.push({ id: item.id, destino: item.customer_email, estado: esgotou ? 'failed' : 'retry', motivo: msg });
    }
  }

  return res;
}

async function enviarItem(item: {
  id: string;
  campaign_id: string | null;
  broadcast_id: string | null;
  template_key: string | null;
  product_id: string;
  customer_email: string;
  payload_json: Record<string, string>;
  source_event_id: string | null;
}): Promise<{ estado: 'sent' | 'skipped' | 'adiado'; motivo?: string }> {
  const marca = await lerMarca(item.product_id);
  if (!marca) return { estado: 'skipped', motivo: 'produto sem marca de e-mail cadastrada' };

  if (item.broadcast_id) return enviarDeDisparo({ ...item, broadcast_id: item.broadcast_id }, marca);

  let assunto: string;
  let html: string;
  let texto: string;

  if (item.template_key) {
    /*
     * Template que promete credencial não sai sem a credencial.
     *
     * `welcome` imprime "Login: {{Email}} / Senha: {{Senha}}" literalmente. Com
     * a entrega desligada, nenhuma conta é criada, `Senha` chega vazia e o
     * cliente recebe um e-mail dizendo que o acesso está pronto, com o campo da
     * senha em branco, para uma conta que não existe. Isso é pior que não
     * mandar nada: queima o primeiro contato e gera suporte.
     *
     * Fica como `skipped` com o motivo visível, e não como falha: não há o que
     * retentar enquanto a entrega estiver desligada.
     */
    const faltando = await variaveisObrigatoriasFaltando(
      item.template_key,
      item.product_id,
      item.payload_json ?? {},
    );
    if (faltando.length > 0) {
      return {
        estado: 'skipped',
        motivo: faltando.includes('LinkCheckout')
          ? `template ${item.template_key} leva o cliente de volta ao pagamento e o evento não trouxe o link do checkout`
          : `template ${item.template_key} promete ${faltando.join(', ')} e o valor não veio — a conta provavelmente não foi criada (entrega desligada?)`,
      };
    }

    const r = await renderizarTemplate({
      key: item.template_key,
      productId: item.product_id,
      marca: marca.marca,
      vars: item.payload_json ?? {},
    });
    if (!r) return { estado: 'skipped', motivo: `template ${item.template_key} não existe` };
    if (!r.enabled) return { estado: 'skipped', motivo: `template ${item.template_key} desligado` };
    assunto = r.subject;
    html = r.html;
    texto = r.text;
  } else if (item.campaign_id) {
    const { data } = await supabaseService
      .from('email_event_campaigns')
      .select('subject, body_html, use_brand_layout, active')
      .eq('id', item.campaign_id)
      .maybeSingle();
    const c = data as {
      subject: string;
      body_html: string;
      use_brand_layout: boolean;
      active: boolean;
    } | null;
    if (!c) return { estado: 'skipped', motivo: 'campanha removida' };
    if (!c.active) return { estado: 'skipped', motivo: 'campanha desativada depois do agendamento' };

    const { aplicarVariaveis, montarLayout, htmlParaTexto } = await import('@/lib/email/layout');
    const vars = { Marca: marca.marca.name, Url: marca.marca.site_url ?? '', ...item.payload_json };
    const corpo = aplicarVariaveis(c.body_html, vars);
    assunto = aplicarVariaveis(c.subject, vars);
    html = c.use_brand_layout ? montarLayout(marca.marca, corpo) : corpo;
    texto = htmlParaTexto(corpo);
  } else {
    return { estado: 'skipped', motivo: 'item sem template nem campanha' };
  }

  const dedup = `sched:${item.id}`;

  const envio = await enviar({
    productId: item.product_id,
    envio: {
      para: item.customer_email,
      assunto,
      html,
      texto,
      fromName: marca.marca.from_name,
      fromEmail: marca.marca.from_email,
    },
    // Transacional: uma boas-vindas de quem acabou de pagar não pode ser
    // engolida pelo teto diário de marketing.
    estrito: false,
    purpose: 'transactional',
  });

  /*
   * `email_logs` tem índice de dedup por EXPRESSÃO (COALESCE do product_id),
   * herdado de 0009 e usado por outros chamadores. PostgREST não infere isso
   * num ON CONFLICT, então aqui é insert com a violação tratada como caminho
   * normal — é o que acontece quando o cron retenta um item já registrado.
   */
  const { error: erroLog } = await supabaseService.from('email_logs').insert(
    {
      product_id: item.product_id,
      brand_id: marca.id,
      recipient: item.customer_email,
      subject: assunto,
      template_key: item.template_key,
      category: 'transactional',
      status: envio.enviado ? 'sent' : 'failed',
      error: envio.enviado ? null : (envio.motivo ?? null),
      smtp_account_id: envio.contaId ?? null,
      campaign_id: item.campaign_id,
      dedup_key: dedup,
      sent_at: envio.enviado ? new Date().toISOString() : null,
    },
  );
  if (erroLog && erroLog.code !== '23505') {
    console.error('[email] falha ao registrar envio:', erroLog.message);
  }

  if (!envio.enviado) throw new Error(envio.motivo ?? 'envio falhou sem motivo');
  return { estado: 'sent' };
}

/**
 * Variáveis sem as quais a mensagem mente para o cliente.
 *
 * Só as que carregam credencial entram. Um `{{Nome}}` vazio deixa o texto
 * esquisito; um `{{Senha}}` vazio entrega instruções de acesso que não
 * funcionam. A lista é curta de propósito — bloquear por qualquer variável
 * vazia transformaria um detalhe cosmético em e-mail não enviado.
 */
const VARIAVEIS_CRITICAS = new Set(['Senha', 'Código', 'LinkCheckout']);

export async function variaveisObrigatoriasFaltando(
  key: string,
  productId: string,
  vars: Record<string, string>,
): Promise<string[]> {
  const { data } = await supabaseService
    .from('email_templates')
    .select('variables')
    .eq('key', key)
    .eq('product_id', productId)
    .maybeSingle();

  const declaradas = (data as { variables: string[] | null } | null)?.variables ?? [];

  return declaradas
    .map((v) => v.replace(/[{}]/g, '').trim())
    .filter((nome) => VARIAVEIS_CRITICAS.has(nome) && !vars[nome]);
}

export async function lerMarca(productId: string): Promise<{ id: string; marca: Marca } | null> {
  const { data } = await supabaseService
    .from('email_brands')
    .select(
      'id, name, logo_url, logo_width, logo_height, site_url, tokens, from_name, from_email, footer_html, support_email',
    )
    .eq('product_id', productId)
    .limit(1)
    .maybeSingle();

  if (!data) return null;
  const b = data as { id: string } & Marca;
  return { id: b.id, marca: b };
}


// ─────────────────────────────────────────────────────────────────────────────
// Disparo em massa (email_broadcasts)
// ─────────────────────────────────────────────────────────────────────────────

export interface Disparo {
  id: string;
  product_id: string;
  template_key: string | null;
  subject: string | null;
  body_html: string | null;
  use_brand_layout: boolean;
  purpose: 'marketing' | 'transactional';
  status: string;
}

export async function lerDisparo(id: string): Promise<Disparo | null> {
  const { data } = await supabaseService
    .from('email_broadcasts')
    .select('id, product_id, template_key, subject, body_html, use_brand_layout, purpose, status')
    .eq('id', id)
    .maybeSingle();
  return (data as Disparo | null) ?? null;
}

/** Variáveis de um destinatário de lista: o que o template pode usar. */
export function variaveisDoMembro(m: {
  email: string;
  name: string | null;
  phone: string | null;
  vars_json: Record<string, string> | null;
}): Record<string, string> {
  const nome = (m.name ?? '').trim();
  return {
    Nome: nome || 'cliente',
    PrimeiroNome: nome ? nome.split(/\s+/)[0]! : '',
    Email: m.email,
    Telefone: m.phone ?? '',
    ...(m.vars_json ?? {}),
  };
}

/**
 * Monta assunto, HTML e texto de um disparo para UM destinatário.
 *
 * O descadastro entra só no marketing: aviso transacional ("seu acesso está
 * pronto") não tem o que cancelar, e um link de sair num e-mail de acesso
 * convida a clicar por engano.
 */
export async function renderizarDisparo(
  d: Disparo,
  marca: { id: string; marca: Marca },
  email: string,
  vars: Record<string, string>,
): Promise<{ assunto: string; html: string; texto: string; cabecalhos: Record<string, string> } | { pular: string }> {
  const descadastro = d.purpose === 'marketing' ? linkDeDescadastro(email, d.product_id) : null;
  const cabecalhos: Record<string, string> = descadastro
    ? { 'List-Unsubscribe': `<${descadastro}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
    : {};

  if (d.template_key) {
    const faltando = await variaveisObrigatoriasFaltando(d.template_key, d.product_id, vars);
    if (faltando.length > 0) {
      return { pular: `template ${d.template_key} promete ${faltando.join(', ')} e disparo em massa não tem esse valor` };
    }
    const r = await renderizarTemplate({
      key: d.template_key,
      productId: d.product_id,
      marca: marca.marca,
      vars,
      unsubscribeUrl: descadastro,
    });
    if (!r) return { pular: `template ${d.template_key} não existe` };
    if (!r.enabled) return { pular: `template ${d.template_key} desligado` };
    return { assunto: r.subject, html: r.html, texto: r.text, cabecalhos };
  }

  const todas = { Marca: marca.marca.name, Url: marca.marca.site_url ?? '', ...vars };
  const corpo = aplicarVariaveis(d.body_html ?? '', todas);
  return {
    assunto: aplicarVariaveis(d.subject ?? '', todas),
    html: d.use_brand_layout ? montarLayout(marca.marca, corpo, { unsubscribeUrl: descadastro }) : corpo,
    texto: htmlParaTexto(corpo),
    cabecalhos,
  };
}

async function enviarDeDisparo(
  item: {
    id: string;
    broadcast_id: string;
    product_id: string;
    customer_email: string;
    payload_json: Record<string, string>;
  },
  marca: { id: string; marca: Marca },
): Promise<{ estado: 'sent' | 'skipped' | 'adiado'; motivo?: string }> {
  const d = await lerDisparo(item.broadcast_id);
  if (!d) return { estado: 'skipped', motivo: 'disparo removido' };
  if (d.status !== 'queued') return { estado: 'skipped', motivo: `disparo ${d.status}` };

  // Reconsulta a supressão no envio: quem se descadastrou entre o agendamento e
  // a saída não pode receber.
  const suprimido = await motivoDeSupressao(item.customer_email, item.product_id);
  if (suprimido) return { estado: 'skipped', motivo: `endereço suprimido: ${suprimido}` };

  const r = await renderizarDisparo(d, marca, item.customer_email, item.payload_json ?? {});
  if ('pular' in r) return { estado: 'skipped', motivo: r.pular };

  const marketing = d.purpose === 'marketing';
  const envio = await enviar({
    productId: item.product_id,
    envio: {
      para: item.customer_email,
      assunto: r.assunto,
      html: r.html,
      texto: r.texto,
      fromName: marca.marca.from_name,
      fromEmail: marca.marca.from_email,
      headers: r.cabecalhos,
    },
    estrito: marketing,
    purpose: d.purpose,
  });

  if (!envio.enviado && envio.semConta && marketing) {
    return { estado: 'adiado', motivo: envio.motivo };
  }

  const { error: erroLog } = await supabaseService.from('email_logs').insert({
    product_id: item.product_id,
    brand_id: marca.id,
    recipient: item.customer_email,
    subject: r.assunto,
    template_key: d.template_key,
    category: marketing ? 'marketing' : 'transactional',
    status: envio.enviado ? 'sent' : 'failed',
    error: envio.enviado ? null : (envio.motivo ?? null),
    smtp_account_id: envio.contaId ?? null,
    dedup_key: `sched:${item.id}`,
    sent_at: envio.enviado ? new Date().toISOString() : null,
  });
  if (erroLog && erroLog.code !== '23505') {
    console.error('[email] falha ao registrar envio do disparo:', erroLog.message);
  }

  if (!envio.enviado) throw new Error(envio.motivo ?? 'envio falhou sem motivo');
  return { estado: 'sent' };
}
