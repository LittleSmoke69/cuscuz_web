import { supabaseService } from '@/lib/supabase/service';
import { emailValido, normalizarEmail } from '@/lib/identity/normalize';
import { suprimidos } from '@/lib/email/supressao';

/**
 * Audiências: de onde vem a lista e como ela vira fila de envio.
 *
 * Quatro fontes, e as duas primeiras leem o que o Cuscuz JÁ tem:
 *
 *   eventos    — quem gerou evento de faturamento (compra, recusa, reembolso…)
 *                de um produto, num período. É a base para régua de
 *                recuperação: "quem teve o Pix gerado e não pagou".
 *   contas     — as contas espelhadas de um produto, filtradas por situação.
 *   kiwify_csv — exportação de vendas de fora (a tela lê o arquivo e manda as
 *                linhas já filtradas; ver lib/email/csv.ts).
 *   manual     — e-mails colados.
 *
 * A lista é uma FOTO. Recalcular a cada disparo faria o público mudar entre a
 * revisão e o envio; quem quer a base atualizada cria outra audiência.
 */

export interface Candidato {
  email: string;
  nome: string | null;
  telefone: string | null;
  documento?: string | null;
  tags: string[];
  vars?: Record<string, string>;
  ref: string | null;
}

export interface FiltroEventos {
  produto: string;
  tipos: string[];
  desde?: string;
  ate?: string;
}

export interface FiltroContas {
  produto: string;
  situacao: 'todas' | 'ativas' | 'inativas';
  /** Conta criada no produto neste intervalo. Opcional. */
  desde?: string;
  ate?: string;
}

/**
 * "Clientes do produto": quem teve estes eventos E/OU quem tem conta nesta
 * situação. É a seleção padrão da tela — sem ela, escolher o B2B mostrava só
 * os 12 eventos e escondia as 606 contas importadas.
 */
export interface FiltroProduto {
  produto: string;
  tipos: string[];
  contas: 'nenhuma' | 'todas' | 'ativas' | 'inativas';
  desde?: string;
  ate?: string;
}

const PAGINA = 1000;

/** Intervalo AAAA-MM-DD → instantes ISO no fuso de Brasília. */
function janela(desde?: string, ate?: string) {
  return {
    ini: desde ? new Date(`${desde}T00:00:00-03:00`).toISOString() : null,
    fim: ate ? new Date(`${ate}T23:59:59.999-03:00`).toISOString() : null,
  };
}

async function produtoPorSlug(slug: string): Promise<{ id: string; slug: string; name: string }> {
  const { data } = await supabaseService.from('products').select('id, slug, name').eq('slug', slug).maybeSingle();
  if (!data) throw new Error('Produto não encontrado');
  return data as { id: string; slug: string; name: string };
}

function primeiroNome(n: string | null): string {
  return (n ?? '').trim().split(/\s+/)[0] ?? '';
}

/** Junta candidatos do mesmo e-mail: tags somadas, dados do primeiro que os tiver. */
function unir(lista: Candidato[]): Candidato[] {
  const por = new Map<string, Candidato>();
  for (const c of lista) {
    const atual = por.get(c.email);
    if (!atual) { por.set(c.email, { ...c, tags: [...new Set(c.tags)] }); continue; }
    atual.tags = [...new Set([...atual.tags, ...c.tags])];
    atual.nome ??= c.nome;
    atual.telefone ??= c.telefone;
    atual.documento ??= c.documento ?? null;
  }
  return [...por.values()];
}

export async function candidatosDeEventos(f: FiltroEventos): Promise<{ produto: { id: string; slug: string; name: string }; lista: Candidato[] }> {
  const produto = await produtoPorSlug(f.produto);
  if (f.tipos.length === 0) throw new Error('Escolha ao menos um tipo de evento');
  const { ini, fim } = janela(f.desde, f.ate);

  const bruto: Candidato[] = [];
  for (let de = 0; ; de += PAGINA) {
    let q = supabaseService
      .from('billing_events')
      .select('id, event_type, customer_email, customer_name, customer_phone')
      .eq('product_id', produto.id)
      .eq('env', 'prod')
      .in('event_type', f.tipos)
      .not('customer_email', 'is', null)
      .order('received_at', { ascending: false })
      .range(de, de + PAGINA - 1);
    if (ini) q = q.gte('received_at', ini);
    if (fim) q = q.lte('received_at', fim);

    const { data, error } = await q;
    if (error) throw new Error(`Falha ao ler eventos: ${error.message}`);
    const linhas = (data ?? []) as { id: string; event_type: string; customer_email: string; customer_name: string | null; customer_phone: string | null }[];

    for (const l of linhas) {
      if (!emailValido(l.customer_email)) continue;
      bruto.push({
        email: normalizarEmail(l.customer_email),
        nome: l.customer_name,
        telefone: l.customer_phone?.replace(/\D/g, '') || null,
        tags: [`evento:${l.event_type}`],
        ref: `evento:${l.id}`,
      });
    }
    if (linhas.length < PAGINA) break;
  }
  return { produto, lista: unir(bruto) };
}

export async function candidatosDeContas(f: FiltroContas): Promise<{ produto: { id: string; slug: string; name: string }; lista: Candidato[] }> {
  const produto = await produtoPorSlug(f.produto);
  const { ini, fim } = janela(f.desde, f.ate);

  const bruto: Candidato[] = [];
  for (let de = 0; ; de += PAGINA) {
    let q = supabaseService
      .from('product_accounts')
      .select('id, email_normalized, full_name, phone, is_active, plan_slug, period_end')
      .eq('product_id', produto.id)
      .order('created_at', { ascending: true })
      .range(de, de + PAGINA - 1);
    if (f.situacao === 'ativas') q = q.eq('is_active', true);
    if (f.situacao === 'inativas') q = q.eq('is_active', false);
    if (ini) q = q.gte('created_at_remote', ini);
    if (fim) q = q.lte('created_at_remote', fim);

    const { data, error } = await q;
    if (error) throw new Error(`Falha ao ler contas: ${error.message}`);
    const linhas = (data ?? []) as { id: string; email_normalized: string; full_name: string | null; phone: string | null; is_active: boolean | null; plan_slug: string | null; period_end: string | null }[];

    for (const l of linhas) {
      if (!emailValido(l.email_normalized)) continue;
      bruto.push({
        email: l.email_normalized,
        nome: l.full_name,
        telefone: l.phone?.replace(/\D/g, '') || null,
        tags: [l.is_active ? 'conta-ativa' : 'conta-inativa', ...(l.plan_slug ? [`plano:${l.plan_slug}`] : [])],
        vars: {
          ...(l.plan_slug ? { Plano: l.plan_slug } : {}),
          ...(l.period_end ? { Validade: new Date(l.period_end).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) } : {}),
        },
        ref: `conta:${l.id}`,
      });
    }
    if (linhas.length < PAGINA) break;
  }
  return { produto, lista: unir(bruto) };
}

export async function candidatosDoProduto(f: FiltroProduto): Promise<{ produto: { id: string; slug: string; name: string }; lista: Candidato[] }> {
  if (f.tipos.length === 0 && f.contas === 'nenhuma') {
    throw new Error('Escolha ao menos um evento ou uma situação de conta');
  }
  const [ev, ct] = await Promise.all([
    f.tipos.length > 0 ? candidatosDeEventos({ produto: f.produto, tipos: f.tipos, desde: f.desde, ate: f.ate }) : null,
    f.contas !== 'nenhuma' ? candidatosDeContas({ produto: f.produto, situacao: f.contas, desde: f.desde, ate: f.ate }) : null,
  ]);
  const produto = (ev ?? ct)!.produto;
  return { produto, lista: unir([...(ev?.lista ?? []), ...(ct?.lista ?? [])]) };
}

export interface ResumoDoProduto {
  contas: { todas: number; ativas: number; inativas: number };
  /** Catálogo inteiro, na ordem de prioridade dele, com quantos eventos cada tipo tem. */
  eventos: { valor: string; total: number }[];
}

/**
 * Quanto cada opção da tela alcança, antes de a pessoa escolher. É o que faz a
 * lista parar de parecer vazia: o B2B mostra "606 contas" logo ao ser escolhido.
 */
export async function resumoDoProduto(slug: string, tipos: string[], desde?: string, ate?: string): Promise<ResumoDoProduto> {
  const produto = await produtoPorSlug(slug);
  const { ini, fim } = janela(desde, ate);

  const contar = async (situacao: 'todas' | 'ativas' | 'inativas') => {
    let q = supabaseService.from('product_accounts').select('id', { count: 'exact', head: true }).eq('product_id', produto.id);
    if (situacao === 'ativas') q = q.eq('is_active', true);
    if (situacao === 'inativas') q = q.eq('is_active', false);
    if (ini) q = q.gte('created_at_remote', ini);
    if (fim) q = q.lte('created_at_remote', fim);
    const { count } = await q;
    return count ?? 0;
  };

  const [todas, ativas, inativas, eventos] = await Promise.all([
    contar('todas'),
    contar('ativas'),
    contar('inativas'),
    Promise.all(
      tipos.map(async (valor) => {
        let q = supabaseService
          .from('billing_events')
          .select('id', { count: 'exact', head: true })
          .eq('product_id', produto.id)
          .eq('env', 'prod')
          .eq('event_type', valor)
          .not('customer_email', 'is', null);
        if (ini) q = q.gte('received_at', ini);
        if (fim) q = q.lte('received_at', fim);
        const { count } = await q;
        return { valor, total: count ?? 0 };
      }),
    ),
  ]);

  return { contas: { todas, ativas, inativas }, eventos };
}

/** Texto colado → candidatos. Aceita vírgula, ponto e vírgula, espaço e quebra de linha. */
export function candidatosDeTexto(texto: string): { lista: Candidato[]; invalidos: string[] } {
  const invalidos: string[] = [];
  const lista: Candidato[] = [];
  for (const parte of texto.split(/[\s,;]+/)) {
    const bruto = parte.trim();
    if (!bruto) continue;
    if (!emailValido(bruto)) { invalidos.push(bruto); continue; }
    lista.push({ email: normalizarEmail(bruto), nome: null, telefone: null, tags: ['manual'], ref: null });
  }
  return { lista: unir(lista), invalidos };
}

export interface Previa {
  total: number;
  suprimidos: number;
  amostra: { email: string; nome: string | null; tags: string[] }[];
}

/** O que a lista teria, sem gravar. Conta quantos o disparo descartaria por supressão. */
export async function previaDe(lista: Candidato[], productId: string | null): Promise<Previa> {
  const sup = await suprimidos(lista.map((c) => c.email), productId);
  return {
    total: lista.length,
    suprimidos: sup.size,
    amostra: lista.slice(0, 8).map((c) => ({ email: c.email, nome: c.nome, tags: c.tags })),
  };
}

export async function adicionarMembros(audienciaId: string, lista: Candidato[]): Promise<number> {
  let gravados = 0;
  for (let i = 0; i < lista.length; i += 200) {
    const lote = lista.slice(i, i + 200).map((c) => ({
      audience_id: audienciaId,
      email_normalized: c.email,
      email_raw: c.email,
      name: c.nome,
      phone: c.telefone,
      doc_number: c.documento ?? null,
      tags: c.tags,
      vars_json: c.vars ?? {},
      source_ref: c.ref,
    }));
    const { data, error } = await supabaseService
      .from('email_audience_members')
      .upsert(lote, { onConflict: 'audience_id,email_normalized', ignoreDuplicates: true })
      .select('id');
    if (error) throw new Error(`Falha ao gravar membros: ${error.message}`);
    gravados += (data ?? []).length;
  }
  return gravados;
}


/**
 * Transforma um disparo em itens da fila. Idempotente por e-mail
 * (dedup_key = bc:<disparo>:<e-mail>) e protegido contra clique duplo: a
 * transição draft → queued é uma única UPDATE condicional, e quem perde a
 * corrida recebe `null` sem ter enfileirado nada.
 */
export async function enfileirarDisparo(broadcastId: string): Promise<{ enfileirados: number; suprimidos: number } | null> {
  const { data: reservado, error: e1 } = await supabaseService
    .from('email_broadcasts')
    .update({ status: 'queued', queued_at: new Date().toISOString() })
    .eq('id', broadcastId)
    .eq('status', 'draft')
    .select('id, audience_id, product_id, tags_filter, scheduled_for')
    .maybeSingle();
  if (e1) throw new Error(e1.message);
  if (!reservado) return null;

  const d = reservado as { id: string; audience_id: string; product_id: string; tags_filter: string[]; scheduled_for: string | null };

  try {
    const membros: { email_normalized: string; name: string | null; phone: string | null; vars_json: Record<string, string> | null }[] = [];
    for (let de = 0; ; de += PAGINA) {
      let q = supabaseService
        .from('email_audience_members')
        .select('email_normalized, name, phone, vars_json')
        .eq('audience_id', d.audience_id)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(de, de + PAGINA - 1);
      if (d.tags_filter?.length) q = q.overlaps('tags', d.tags_filter);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      const l = (data ?? []) as typeof membros;
      membros.push(...l);
      if (l.length < PAGINA) break;
    }

    const sup = await suprimidos(membros.map((m) => m.email_normalized), d.product_id);
    const vivos = membros.filter((m) => !sup.has(m.email_normalized));
    const due = d.scheduled_for ?? new Date().toISOString();

    let enfileirados = 0;
    for (let i = 0; i < vivos.length; i += 200) {
      const lote = vivos.slice(i, i + 200).map((m) => {
        const nome = (m.name ?? '').trim();
        return {
          broadcast_id: d.id,
          campaign_id: null,
          template_key: null,
          product_id: d.product_id,
          event_type: 'broadcast',
          dedup_key: `bc:${d.id}:${m.email_normalized}`,
          customer_email: m.email_normalized,
          payload_json: {
            Nome: nome || 'cliente',
            PrimeiroNome: primeiroNome(nome),
            Email: m.email_normalized,
            Telefone: m.phone ?? '',
            ...(m.vars_json ?? {}),
          },
          due_at: due,
        };
      });
      const { data, error } = await supabaseService
        .from('email_event_schedule')
        .upsert(lote, { onConflict: 'dedup_key', ignoreDuplicates: true })
        .select('id');
      if (error) throw new Error(`Falha ao enfileirar: ${error.message}`);
      enfileirados += (data ?? []).length;
    }

    await supabaseService.from('email_broadcasts').update({ total_queued: enfileirados }).eq('id', d.id);
    return { enfileirados, suprimidos: sup.size };
  } catch (e) {
    // Volta a rascunho: a reserva foi feita, mas nada (ou só parte) entrou na
    // fila, e o dedup deixa a pessoa tentar de novo sem duplicar o que entrou.
    await supabaseService.from('email_broadcasts').update({ status: 'draft', queued_at: null }).eq('id', d.id);
    throw e;
  }
}
