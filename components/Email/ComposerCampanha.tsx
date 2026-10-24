'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Save, Send } from 'lucide-react';
import { shellInput, shellLabel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';
import { EVENTOS } from '@/lib/email/eventos';
import PreviaEmail from '@/components/Email/PreviaEmail';
import ImportarKiwify, { type SelecaoKiwify } from '@/components/Email/ImportarKiwify';
import { api, diasAtras, post, ROTULO_ORIGEM, type Audiencia, type Produto } from '@/components/Email/audiencias-comum';

/**
 * Nova campanha em UMA tela: público, mensagem e prévia lado a lado.
 *
 * Antes eram três passos em abas e painéis empilhados (montar a lista, achar a
 * lista na tabela, "Disparar", criar rascunho, testar, enfileirar). Aqui o
 * mesmo resultado sai de um só lugar, e os objetos continuam sendo os mesmos
 * — audiência e disparo salvos no banco —, então nada do envio muda:
 *
 *   • "Salvar rascunho" cria a audiência (ou usa uma salva) e o disparo; NADA sai.
 *   • "Enfileirar" faz o mesmo e, depois da confirmação, põe na fila do cron,
 *     que respeita a cota diária da caixa.
 *   • "Enviar teste" manda UM e-mail do texto da tela, sem criar rascunho.
 */

type Origem = 'produto' | 'kiwify_csv' | 'manual' | 'salva';
type Contas = 'ativas' | 'todas' | 'inativas' | 'nenhuma';

interface Resumo {
  contas: { todas: number; ativas: number; inativas: number };
  eventos: { valor: string; total: number }[];
}

const PERIODOS = [
  { id: 'tudo', rotulo: 'Qualquer data', dias: null },
  { id: '7', rotulo: '7 dias', dias: 7 },
  { id: '30', rotulo: '30 dias', dias: 30 },
  { id: '90', rotulo: '90 dias', dias: 90 },
] as const;

const chip = (ativo: boolean) =>
  `rounded-full border px-2.5 py-1 text-xs transition ${ativo ? 'border-cz-accent bg-[var(--cz-accent-bg)] font-medium' : 'border-[var(--card-border)] hover:bg-surface-hover'}`;

interface Disparo {
  id: string;
  name: string;
  status: 'draft' | 'queued' | 'cancelled';
  purpose: 'marketing' | 'transactional';
  template_key: string | null;
  subject: string | null;
  total_queued: number;
  created_at: string;
  email_audiences: { id: string; name: string } | null;
  products: Produto | null;
  fila: Record<string, number>;
}

interface PreviaPublico {
  total: number;
  suprimidos: number;
  amostra: { email: string; nome: string | null; tags: string[] }[];
  totalInvalidos?: number;
}

interface TemplateOpcao { key: string; name: string; subject: string; variables: string[]; enabled: boolean }

const ORIGENS: { id: Origem; rotulo: string; ajuda: string }[] = [
  { id: 'produto', rotulo: 'Clientes do produto', ajuda: 'Eventos e/ou contas, com período.' },
  { id: 'salva', rotulo: 'Lista salva', ajuda: 'Reaproveitar uma lista que já existe.' },
  { id: 'kiwify_csv', rotulo: 'CSV da Kiwify', ajuda: 'Exportação de vendas, com filtros.' },
  { id: 'manual', rotulo: 'Colar e-mails', ajuda: 'Uma lista solta.' },
];

const STATUS_DISPARO = {
  draft: { rotulo: 'rascunho', classe: 'bg-slate-500/15 text-slate-600 dark:text-slate-400' },
  queued: { rotulo: 'na fila', classe: 'bg-cz-warn/15 text-cz-warn' },
  cancelled: { rotulo: 'cancelado', classe: 'bg-slate-500/15 text-slate-600 dark:text-slate-400' },
} as const;

const TAMANHO_BLOCO = 500;
const CORPO_INICIAL = '<p>Olá, {{PrimeiroNome}}!</p>\n<p></p>';
const PRECISAM_DE_VALOR_PROPRIO = /senha|c[óo]digo/i;

const coluna = 'flex min-h-0 flex-col rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)]';
const colunaTitulo = 'flex items-center gap-2 border-b border-[var(--card-border)] px-4 py-3 text-sm font-semibold';
const colunaCorpo = 'min-h-0 flex-1 space-y-4 overflow-y-auto p-4';

export default function ComposerCampanha({ produto }: { produto: string }) {
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [audiencias, setAudiencias] = useState<Audiencia[] | null>(null);
  const [disparos, setDisparos] = useState<Disparo[] | null>(null);
  const [cotaHoje, setCotaHoje] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // ── 1 · público ──
  const [origem, setOrigem] = useState<Origem>('produto');
  const [tipos, setTipos] = useState<string[]>([]);
  const [contas, setContas] = useState<Contas>('ativas');
  const [desde, setDesde] = useState('');
  const [ate, setAte] = useState('');
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [verZerados, setVerZerados] = useState(false);
  const [texto, setTexto] = useState('');
  const [audienciaId, setAudienciaId] = useState('');
  const [tagsDaLista, setTagsDaLista] = useState<{ tag: string; total: number }[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [previaPublico, setPreviaPublico] = useState<PreviaPublico | null>(null);
  const [contando, setContando] = useState(false);

  // CSV da Kiwify: lido e filtrado no navegador, pelo mesmo componente da tela de listas.
  const [kiwify, setKiwify] = useState<SelecaoKiwify | null>(null);

  // ── 2 · mensagem ──
  const [modo, setModo] = useState<'template' | 'texto'>('template');
  const [templates, setTemplates] = useState<TemplateOpcao[]>([]);
  const [template, setTemplate] = useState('');
  const [assunto, setAssunto] = useState('');
  const [corpo, setCorpo] = useState(CORPO_INICIAL);
  const [finalidade, setFinalidade] = useState<'marketing' | 'transactional'>('marketing');

  // ── envio ──
  const [nome, setNome] = useState('');
  const [testeEmail, setTesteEmail] = useState('');

  const carregar = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([
        api<{ audiencias: Audiencia[]; produtos: Produto[] }>('/api/admin/email/audiencias'),
        api<{ disparos: Disparo[]; cotaHoje: number }>('/api/admin/email/broadcasts'),
      ]);
      setAudiencias(a.audiencias);
      setProdutos(a.produtos);
      setDisparos(b.disparos);
      setCotaHoje(b.cotaHoje);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar');
    }
  }, []);

  useEffect(() => { void carregar(); }, [carregar]);

  // Templates do produto escolhido.
  useEffect(() => {
    if (!produto) return;
    let vivo = true;
    api<{ templates: TemplateOpcao[] }>(`/api/admin/email/templates?produto=${produto}`)
      .then((d) => { if (vivo) { setTemplates(d.templates); setTemplate(''); } })
      .catch(() => { if (vivo) setTemplates([]); });
    return () => { vivo = false; };
  }, [produto]);

  // Etiquetas da lista salva, para recortar o público.
  useEffect(() => {
    setTags([]);
    setTagsDaLista([]);
    if (origem !== 'salva' || !audienciaId) return;
    let vivo = true;
    api<{ tags: { tag: string; total: number }[] }>(`/api/admin/email/audiencias/${audienciaId}`)
      .then((d) => { if (vivo) setTagsDaLista(d.tags); })
      .catch(() => { /* o recorte por etiqueta é opcional */ });
    return () => { vivo = false; };
  }, [origem, audienciaId]);

  const alternar = (lista: string[], v: string, set: (x: string[]) => void) =>
    set(lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);

  function periodo(dias: number | null) {
    setDesde(dias === null ? '' : diasAtras(dias));
    setAte('');
  }
  const periodoAtivo = PERIODOS.find((p) => (p.dias === null ? !desde && !ate : !ate && desde === diasAtras(p.dias)))?.id;

  // Quanto cada opção alcança, para o produto e o período escolhidos: é o que
  // impede a lista de parecer vazia quando a base está em contas, não em eventos.
  useEffect(() => {
    if (origem !== 'produto' || !produto) return;
    let vivo = true;
    const q = new URLSearchParams({ produto, ...(desde ? { desde } : {}), ...(ate ? { ate } : {}) });
    api<Resumo>(`/api/admin/email/audiencias/resumo?${q}`)
      .then((r) => { if (vivo) setResumo(r); })
      .catch(() => { if (vivo) setResumo(null); });
    return () => { vivo = false; };
  }, [origem, produto, desde, ate]);

  const eventosOrdenados = useMemo(() => {
    const total = new Map((resumo?.eventos ?? []).map((e) => [e.valor, e.total]));
    const lista = EVENTOS.map((e) => ({ ...e, total: total.get(e.valor) ?? 0 }));
    return { com: lista.filter((e) => e.total > 0), sem: lista.filter((e) => e.total === 0) };
  }, [resumo]);

  // ── contagem do público ──────────────────────────────────────────────
  function corpoDaOrigem(): Record<string, unknown> | null {
    if (origem === 'produto') {
      if (!produto || (tipos.length === 0 && contas === 'nenhuma')) return null;
      return { origem, produto, tipos, contas, desde: desde || undefined, ate: ate || undefined };
    }
    if (origem === 'manual') return texto.trim().length >= 3 ? { origem, texto, produto: produto || undefined } : null;
    return null;
  }

  // A contagem acompanha o que se escolhe; é o que diz quantos e-mails a
  // seleção alcança antes de qualquer coisa ser salva.
  useEffect(() => {
    setPreviaPublico(null);
    const c = corpoDaOrigem();
    if (!c) return;
    let vivo = true;
    setContando(true);
    const t = setTimeout(async () => {
      try {
        const r = (await post('/api/admin/email/audiencias', { ...c, nome: 'prévia', previa: true })) as unknown as PreviaPublico;
        if (vivo) setPreviaPublico(r);
      } catch (e) {
        if (vivo) setErro(e instanceof Error ? e.message : 'Falha ao contar o público');
      } finally {
        if (vivo) setContando(false);
      }
    }, 600);
    return () => { vivo = false; clearTimeout(t); };
  }, [origem, produto, tipos, contas, desde, ate, texto]);

  const audienciaSalva = audiencias?.find((a) => a.id === audienciaId) ?? null;

  const totalPublico: number | null =
    origem === 'kiwify_csv' ? (kiwify ? kiwify.membros.length : null)
    : origem === 'salva' ? (audienciaSalva?.membros ?? null)
    : (previaPublico?.total ?? null);

  const templateEscolhido = templates.find((t) => t.key === template) ?? null;
  const templateComValorProprio = templateEscolhido?.variables.some((v) => PRECISAM_DE_VALOR_PROPRIO.test(v)) ?? false;

  const mensagemPronta = modo === 'template' ? !!template : assunto.trim().length > 0 && corpo.trim().length > 0;
  const pronto = nome.trim().length > 0 && (totalPublico ?? 0) > 0 && mensagemPronta;

  const dicaDoQueFalta =
    (totalPublico ?? 0) === 0 ? 'Escolha o público (1)'
    : !mensagemPronta ? 'Escolha ou escreva a mensagem (2)'
    : !nome.trim() ? 'Dê um nome à campanha'
    : null;

  // ── ações ────────────────────────────────────────────────────────────
  /** Garante a audiência (cria, se for nova) e devolve o id. */
  async function garantirAudiencia(): Promise<string> {
    if (origem === 'salva') return audienciaId;

    if (origem === 'kiwify_csv') {
      if (!kiwify?.membros.length) throw new Error('Nenhum e-mail na seleção');
      let id: string | undefined;
      for (let i = 0; i < kiwify.membros.length; i += TAMANHO_BLOCO) {
        const r = await post('/api/admin/email/audiencias', {
          origem, nome, produto: produto || undefined, filtros: kiwify.filtros, audience_id: id,
          membros: kiwify.membros.slice(i, i + TAMANHO_BLOCO),
        });
        id = (r.id as string) ?? id;
      }
      if (!id) throw new Error('Nenhum e-mail na seleção');
      return id;
    }

    const c = corpoDaOrigem();
    if (!c) throw new Error('Complete a seleção do público');
    const r = await post('/api/admin/email/audiencias', { ...c, nome });
    return r.id as string;
  }

  async function criarRascunho(): Promise<{ id: string; novaAudiencia: boolean }> {
    const novaAudiencia = origem !== 'salva';
    const audience_id = await garantirAudiencia();
    const r = await post('/api/admin/email/broadcasts', {
      audience_id,
      produto,
      name: nome,
      ...(modo === 'template' ? { template_key: template } : { subject: assunto, body_html: corpo }),
      purpose: finalidade,
      tags_filter: origem === 'salva' ? tags : [],
    });
    return { id: r.id as string, novaAudiencia };
  }

  function limparFormulario() {
    setNome(''); setTexto(''); setTipos([]); setPreviaPublico(null); setKiwify(null);
    setTemplate(''); setAssunto(''); setCorpo(CORPO_INICIAL);
  }

  async function salvarRascunho() {
    setErro(null); setAviso(null); setOcupado(true);
    try {
      await criarRascunho();
      setAviso(`Campanha "${nome}" salva como RASCUNHO. Nada foi enviado — ela aparece em "Campanhas recentes", onde dá para enfileirar.`);
      limparFormulario();
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar');
    } finally {
      setOcupado(false);
    }
  }

  async function enfileirar() {
    const msg = `Enfileirar "${nome}" para ${totalPublico} e-mail(s)?\n\nOs e-mails passam a sair no ritmo da cota diária da caixa. Cancelar depois tira da fila só o que ainda não saiu.`;
    if (!window.confirm(msg)) return;
    setErro(null); setAviso(null); setOcupado(true);
    let rascunho: string | null = null;
    try {
      rascunho = (await criarRascunho()).id;
      const r = await post(`/api/admin/email/broadcasts/${rascunho}`, { acao: 'enfileirar' });
      setAviso(`${r.enfileirados as number} e-mail(s) na fila; ${r.suprimidos as number} descartado(s) por supressão/descadastro.`);
      limparFormulario();
      await carregar();
    } catch (e) {
      const base = e instanceof Error ? e.message : 'Falha ao enfileirar';
      setErro(rascunho ? `${base} — o rascunho foi salvo, mas nada saiu. Tente de novo em "Campanhas recentes".` : base);
      if (rascunho) await carregar();
    } finally {
      setOcupado(false);
    }
  }

  async function enviarTeste() {
    if (!testeEmail.includes('@')) { setErro('Informe o e-mail que receberá o teste.'); return; }
    setErro(null); setAviso(null); setOcupado(true);
    try {
      await post('/api/admin/email/teste', {
        para: testeEmail,
        produto,
        purpose: finalidade,
        ...(modo === 'template' ? { template_key: template } : { subject: assunto, body_html: corpo }),
      });
      setAviso(`Teste enviado para ${testeEmail}. Ele usa valores de exemplo (Maria Souza…); a lista recebe os dados reais.`);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao enviar o teste');
    } finally {
      setOcupado(false);
    }
  }

  async function acaoNoDisparo(d: Disparo, qual: 'teste' | 'enfileirar' | 'cancelar') {
    setErro(null); setAviso(null);
    if (qual === 'teste' && !testeEmail.includes('@')) { setErro('Informe o e-mail de teste na barra abaixo da tela.'); return; }
    if (qual === 'enfileirar' && !window.confirm(`Enfileirar "${d.name}" para ${d.email_audiences?.name ?? 'a audiência'}?\n\nOs e-mails passam a sair no ritmo da cota diária da caixa.`)) return;
    if (qual === 'cancelar' && !window.confirm(`Cancelar "${d.name}"? O que ainda está na fila não sai.`)) return;

    setOcupado(true);
    try {
      const r = await post(`/api/admin/email/broadcasts/${d.id}`, {
        acao: qual,
        ...(qual === 'teste' ? { para: testeEmail } : {}),
      });
      if (qual === 'teste') setAviso(`Teste enviado para ${testeEmail}.`);
      if (qual === 'enfileirar') setAviso(`${r.enfileirados as number} e-mail(s) na fila; ${r.suprimidos as number} descartado(s) por supressão/descadastro.`);
      if (qual === 'cancelar') setAviso(`Cancelado. ${r.removidos_da_fila as number} item(ns) tirado(s) da fila.`);
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha na ação');
    } finally {
      setOcupado(false);
    }
  }

  async function excluirAudiencia(a: Audiencia) {
    if (!window.confirm(`Excluir a lista "${a.name}" e seus ${a.membros} e-mails?`)) return;
    try {
      await api(`/api/admin/email/audiencias/${a.id}`, { method: 'DELETE' });
      if (audienciaId === a.id) setAudienciaId('');
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao excluir');
    }
  }

  return (
    <div className="space-y-4">
      {erro && <p className="rounded-lg border border-cz-danger/40 px-4 py-2.5 text-sm text-cz-danger">{erro}</p>}
      {aviso && (
        <p className="rounded-lg border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] px-4 py-2.5 text-sm leading-relaxed">
          {aviso}
        </p>
      )}

      {/* ─── As três colunas ─── */}
      <div className="grid gap-4 lg:h-[calc(100dvh-17rem)] lg:min-h-[560px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1.1fr)]">
        {/* 1 · Público */}
        <section className={coluna}>
          <h2 className={colunaTitulo}>
            <span className="grid h-5 w-5 place-items-center rounded-full bg-[var(--cz-accent-bg)] text-[11px]">1</span>
            Público
          </h2>
          <div className={colunaCorpo}>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Origem do público">
              {ORIGENS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={origem === o.id}
                  onClick={() => { setOrigem(o.id); setErro(null); }}
                  className={`rounded-lg border px-2.5 py-2 text-left text-sm transition ${
                    origem === o.id ? 'border-cz-accent bg-[var(--cz-accent-bg)]' : 'border-[var(--card-border)] hover:bg-surface-hover'
                  }`}
                >
                  <span className="font-medium">{o.rotulo}</span>
                  <span className="block text-[11px] leading-snug text-muted-foreground">{o.ajuda}</span>
                </button>
              ))}
            </div>

            {origem === 'salva' && (
              <div className="space-y-3">
                <div>
                  <label htmlFor="p-salva" className={shellLabel}>Lista</label>
                  <div className="flex gap-2">
                    <select id="p-salva" value={audienciaId} onChange={(e) => setAudienciaId(e.target.value)} className={shellInput}>
                      <option value="">Escolha…</option>
                      {(audiencias ?? []).map((a) => (
                        <option key={a.id} value={a.id}>{a.name} — {a.membros} e-mails</option>
                      ))}
                    </select>
                    {audienciaSalva && (
                      <button type="button" onClick={() => void excluirAudiencia(audienciaSalva)} className={shellSecondaryButton}>
                        Excluir
                      </button>
                    )}
                  </div>
                  {audiencias && audiencias.length === 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">Nenhuma lista salva ainda. Monte uma pelas outras origens.</p>
                  )}
                  {audienciaSalva && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {ROTULO_ORIGEM[audienciaSalva.source] ?? audienciaSalva.source}
                      {audienciaSalva.products ? ` · ${audienciaSalva.products.name}` : ''}
                    </p>
                  )}
                </div>
                {tagsDaLista.length > 1 && (
                  <fieldset>
                    <legend className={shellLabel}>Só quem tem a etiqueta (vazio = todos)</legend>
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                      {tagsDaLista.map((t) => (
                        <label key={t.tag} className="flex items-center gap-1.5 text-sm">
                          <input type="checkbox" checked={tags.includes(t.tag)} onChange={() => alternar(tags, t.tag, setTags)} />
                          {t.tag} <span className="text-xs tabular-nums text-muted-foreground">({t.total})</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}
              </div>
            )}

            {origem === 'produto' && (
              <>
                <fieldset>
                  <legend className={shellLabel}>Quem teve estes eventos</legend>
                  <div className="mt-1 space-y-1.5">
                    {[...eventosOrdenados.com, ...(verZerados ? eventosOrdenados.sem : [])].map((e) => (
                      <label key={e.valor} className={`flex items-start gap-2 text-sm ${e.total === 0 ? 'opacity-60' : ''}`} title={e.explicacao}>
                        <input type="checkbox" checked={tipos.includes(e.valor)} onChange={() => alternar(tipos, e.valor, setTipos)} className="mt-1" />
                        <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                          <span>{e.rotulo}</span>
                          <span className="rounded bg-surface-hover px-1.5 text-xs tabular-nums">{e.total}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {eventosOrdenados.sem.length > 0 && (
                    <button type="button" onClick={() => setVerZerados((v) => !v)} className="mt-2 text-xs text-muted-foreground underline">
                      {verZerados ? 'Esconder' : 'Mostrar'} eventos sem registro neste período ({eventosOrdenados.sem.length})
                    </button>
                  )}
                </fieldset>

                <fieldset>
                  <legend className={shellLabel}>E/ou quem tem conta no produto</legend>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {(['ativas', 'todas', 'inativas', 'nenhuma'] as const).map((c) => (
                      <button key={c} type="button" onClick={() => setContas(c)} className={chip(contas === c)}>
                        {c === 'nenhuma' ? 'Não incluir contas' : `Contas ${c}`}
                        {c !== 'nenhuma' && resumo && <span className="ml-1.5 tabular-nums text-muted-foreground">{resumo.contas[c]}</span>}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset>
                  <legend className={shellLabel}>Período <span className="font-normal normal-case text-muted-foreground">(opcional)</span></legend>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {PERIODOS.map((p) => (
                      <button key={p.id} type="button" onClick={() => periodo(p.dias)} className={chip(periodoAtivo === p.id)}>{p.rotulo}</button>
                    ))}
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-3">
                    <input type="date" aria-label="Desde" value={desde} onChange={(e) => setDesde(e.target.value)} className={shellInput} />
                    <input type="date" aria-label="Até" value={ate} onChange={(e) => setAte(e.target.value)} className={shellInput} />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">Eventos: data em que chegaram. Contas: data em que foram criadas no produto.</p>
                </fieldset>
              </>
            )}

            {origem === 'manual' && (
              <div>
                <label htmlFor="p-texto" className={shellLabel}>E-mails</label>
                <textarea id="p-texto" rows={7} value={texto} onChange={(e) => setTexto(e.target.value)}
                  placeholder="ana@exemplo.com, bruno@exemplo.com" className={`${shellInput} font-mono text-xs`} />
                <p className="mt-1 text-xs text-muted-foreground">Separe por linha, vírgula ou espaço.</p>
              </div>
            )}

            {origem === 'kiwify_csv' && <ImportarKiwify onSelecao={setKiwify} onErro={setErro} />}

            <div className="rounded-lg border border-[var(--card-border)] p-3 text-sm" aria-live="polite">
              {totalPublico === null ? (
                <p className="text-muted-foreground">{contando ? 'Contando…' : 'Complete a seleção para ver quantos e-mails ela alcança.'}</p>
              ) : (
                <>
                  <p>
                    <strong className="text-lg tabular-nums">{totalPublico}</strong> e-mail(s) distintos
                    {origem !== 'kiwify_csv' && origem !== 'salva' && previaPublico && previaPublico.suprimidos > 0 && (
                      <span className="text-xs text-muted-foreground"> · {previaPublico.suprimidos} na supressão não receberão</span>
                    )}
                    {!!previaPublico?.totalInvalidos && origem !== 'salva' && (
                      <span className="text-xs text-muted-foreground"> · {previaPublico.totalInvalidos} inválido(s) ignorado(s)</span>
                    )}
                  </p>
                  {origem !== 'kiwify_csv' && origem !== 'salva' && previaPublico && previaPublico.amostra.length > 0 && (
                    <ul className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
                      {previaPublico.amostra.slice(0, 5).map((m) => (
                        <li key={m.email} className="truncate">{m.email}{m.nome ? ` — ${m.nome}` : ''}</li>
                      ))}
                      {previaPublico.total > 5 && <li>…</li>}
                    </ul>
                  )}
                </>
              )}
            </div>
          </div>
        </section>

        {/* 2 · Mensagem */}
        <section className={coluna}>
          <h2 className={colunaTitulo}>
            <span className="grid h-5 w-5 place-items-center rounded-full bg-[var(--cz-accent-bg)] text-[11px]">2</span>
            Mensagem
          </h2>
          <div className={colunaCorpo}>
            <div className="flex gap-2">
              {(['template', 'texto'] as const).map((m) => (
                <button key={m} type="button" onClick={() => setModo(m)}
                  className={`flex-1 rounded-lg border px-3 py-1.5 text-sm ${modo === m ? 'border-cz-accent bg-[var(--cz-accent-bg)]' : 'border-[var(--card-border)] hover:bg-surface-hover'}`}>
                  {m === 'template' ? 'Template do produto' : 'Escrever o texto'}
                </button>
              ))}
            </div>

            {modo === 'template' ? (
              <div>
                <label htmlFor="m-tpl" className={shellLabel}>Template</label>
                <select id="m-tpl" value={template} onChange={(e) => setTemplate(e.target.value)} className={shellInput}>
                  <option value="">Escolha…</option>
                  {templates.map((t) => (
                    <option key={t.key} value={t.key}>{t.name}{t.enabled ? '' : ' (desligado)'}</option>
                  ))}
                </select>
                {templateEscolhido && (
                  <p className="mt-1.5 text-xs text-muted-foreground">Assunto: {templateEscolhido.subject}</p>
                )}
                {templateComValorProprio && (
                  <p className="mt-1.5 text-xs text-cz-warn">
                    Este template depende de {'{{Senha}}'} ou {'{{Código}}'}, que um disparo em massa não tem — ele seria pulado no envio.
                  </p>
                )}
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Para mudar o texto de um template, use a aba Templates.
                </p>
              </div>
            ) : (
              <>
                <div>
                  <label htmlFor="m-ass" className={shellLabel}>Assunto</label>
                  <input id="m-ass" value={assunto} onChange={(e) => setAssunto(e.target.value)}
                    placeholder="{{PrimeiroNome}}, uma novidade no {{Marca}}" className={shellInput} />
                </div>
                <div className="flex min-h-[260px] flex-col">
                  <label htmlFor="m-corpo" className={shellLabel}>Corpo (HTML)</label>
                  <textarea id="m-corpo" value={corpo} onChange={(e) => setCorpo(e.target.value)}
                    className={`${shellInput} min-h-[240px] flex-1 resize-none font-mono text-xs`} />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Variáveis: {'{{Nome}} {{PrimeiroNome}} {{Email}} {{Marca}} {{Url}}'} e as da lista (ex.: {'{{Plano}}'}).
                  </p>
                </div>
              </>
            )}

            <div>
              <label htmlFor="m-fin" className={shellLabel}>Tipo de mensagem</label>
              <select id="m-fin" value={finalidade} onChange={(e) => setFinalidade(e.target.value as typeof finalidade)} className={shellInput}>
                <option value="marketing">Promocional — respeita a cota diária e inclui descadastro</option>
                <option value="transactional">Aviso de conta/acesso — sem descadastro, ignora a cota</option>
              </select>
            </div>

            <p className="text-xs text-muted-foreground">
              Sai como <strong>{produtos.find((p) => p.slug === produto)?.name ?? produto}</strong> (marca e remetente do produto escolhido no topo).
            </p>
          </div>
        </section>

        {/* 3 · Prévia */}
        <section className={coluna}>
          <h2 className={colunaTitulo}>
            <span className="grid h-5 w-5 place-items-center rounded-full bg-[var(--cz-accent-bg)] text-[11px]">3</span>
            Prévia
          </h2>
          <div className="flex min-h-0 flex-1 flex-col p-4">
            <PreviaEmail
              produto={produto}
              templateKey={modo === 'template' ? template || undefined : undefined}
              subject={modo === 'texto' ? assunto : undefined}
              bodyHtml={modo === 'texto' ? corpo : undefined}
              purpose={finalidade}
              className="flex-1"
            />
          </div>
        </section>
      </div>

      {/* ─── Barra de ações ─── */}
      <div className="flex flex-wrap items-end gap-3 rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] p-4 lg:sticky lg:bottom-0 lg:z-10">
        <div className="min-w-[220px] flex-1">
          <label htmlFor="a-nome" className={shellLabel}>Nome da campanha</label>
          <input id="a-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Pix gerado em outubro — 1º aviso" className={shellInput} />
        </div>
        <div className="min-w-[220px]">
          <label htmlFor="a-teste" className={shellLabel}>Enviar teste para</label>
          <div className="flex gap-2">
            <input id="a-teste" type="email" value={testeEmail} onChange={(e) => setTesteEmail(e.target.value)} placeholder="voce@exemplo.com" className={shellInput} />
            <button type="button" onClick={() => void enviarTeste()} disabled={ocupado || !mensagemPronta} className={shellSecondaryButton}>
              Testar
            </button>
          </div>
        </div>
        <button type="button" onClick={() => void salvarRascunho()} disabled={ocupado || !pronto} className={shellSecondaryButton}>
          <Save size={14} aria-hidden /> Salvar rascunho
        </button>
        <button type="button" onClick={() => void enfileirar()} disabled={ocupado || !pronto} className={shellPrimaryButton}>
          <Send size={14} aria-hidden /> {ocupado ? 'Processando…' : 'Enfileirar envio'}
        </button>
        {dicaDoQueFalta && <p className="w-full text-xs text-muted-foreground">{dicaDoQueFalta} para liberar o envio.</p>}
      </div>

      {/* ─── Campanhas recentes ─── */}
      <section className="rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">Campanhas recentes</h2>
          <div className="flex flex-wrap items-center gap-3">
            {cotaHoje !== null && (
              <span className="text-xs text-muted-foreground" title="Soma do que as caixas ativas ainda podem enviar hoje, antes do teto diário">
                Cota promocional restante hoje: <strong className="tabular-nums">{cotaHoje}</strong>
              </span>
            )}
            <button type="button" onClick={() => void carregar()} className={shellSecondaryButton}>
              <RefreshCw size={14} aria-hidden /> Atualizar
            </button>
          </div>
        </div>

        {!disparos ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : disparos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma campanha ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-[var(--card-border)] text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Campanha</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Andamento</th>
                  <th className="px-3 py-2"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {disparos.map((d) => (
                  <tr key={d.id} className="border-t border-[var(--card-border)] align-top">
                    <td className="px-3 py-2.5">
                      <span className="font-medium">{d.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {d.products?.name} · {d.email_audiences?.name} · {d.purpose === 'marketing' ? 'promocional' : 'aviso de conta'}
                      </span>
                      <span className="block max-w-[420px] truncate text-xs text-muted-foreground">
                        {d.template_key ? `template ${d.template_key}` : d.subject}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`rounded px-1.5 py-0.5 text-xs ${STATUS_DISPARO[d.status].classe}`}>{STATUS_DISPARO[d.status].rotulo}</span>
                    </td>
                    <td className="px-3 py-2.5 text-xs tabular-nums text-muted">
                      {d.status === 'draft' ? '—' : (
                        <>
                          <span className="text-cz-ok">{d.fila.sent ?? 0} enviados</span> · {(d.fila.pending ?? 0) + (d.fila.processing ?? 0)} na fila
                          {(d.fila.skipped ?? 0) > 0 && <> · {d.fila.skipped} pulados</>}
                          {(d.fila.failed ?? 0) > 0 && <span className="text-cz-danger"> · {d.fila.failed} falhas</span>}
                          <span className="block">de {d.total_queued}</span>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap justify-end gap-2">
                        {d.status !== 'cancelled' && (
                          <button type="button" onClick={() => void acaoNoDisparo(d, 'teste')} disabled={ocupado} className={shellSecondaryButton}>Testar</button>
                        )}
                        {d.status === 'draft' && (
                          <button type="button" onClick={() => void acaoNoDisparo(d, 'enfileirar')} disabled={ocupado} className={shellPrimaryButton}>
                            <Send size={14} aria-hidden /> Enfileirar
                          </button>
                        )}
                        {d.status !== 'cancelled' && (
                          <button type="button" onClick={() => void acaoNoDisparo(d, 'cancelar')} disabled={ocupado} className={shellSecondaryButton}>Cancelar</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
