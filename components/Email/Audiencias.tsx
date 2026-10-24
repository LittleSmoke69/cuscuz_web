'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, Megaphone, RefreshCw, Send, Trash2, Upload } from 'lucide-react';
import {
  shellInput,
  shellLabel,
  shellPanel,
  shellPrimaryButton,
  shellSecondaryButton,
} from '@/lib/shellStyles';
import { EVENTOS } from '@/lib/email/eventos';
import {
  csvParaObjetos,
  ehExportacaoKiwify,
  filtrarVendas,
  unicosPorEmail,
  vendasDaKiwify,
  type VendaKiwify,
} from '@/lib/email/csv';

/**
 * Audiências e disparo em massa.
 *
 * Três passos, e cada um é um objeto salvo, não um assistente que se perde ao
 * fechar a aba:
 *
 *   1. AUDIÊNCIA — a lista. Vem de eventos que o Cuscuz já recebeu, das contas
 *      de um produto, de um CSV da Kiwify ou de e-mails colados.
 *   2. DISPARO — qual texto e qual marca vão para essa lista. Nasce como
 *      rascunho; testar é grátis e não toca ninguém da lista.
 *   3. FILA — só quando alguém aperta "Enfileirar". O cron esvazia a fila
 *      respeitando a cota diária da caixa.
 */

type Origem = 'eventos' | 'contas' | 'kiwify_csv' | 'manual';

interface Produto { slug: string; name: string }

interface Audiencia {
  id: string;
  name: string;
  source: string;
  created_at: string;
  membros: number;
  products: Produto | null;
}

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

interface Previa {
  total: number;
  suprimidos: number;
  amostra: { email: string; nome: string | null; tags: string[] }[];
  invalidos?: string[];
  totalInvalidos?: number;
}

interface TemplateOpcao { key: string; name: string; subject: string }

const ORIGENS: { id: Origem; rotulo: string; ajuda: string }[] = [
  { id: 'eventos', rotulo: 'Eventos do sistema', ajuda: 'Quem gerou compra, Pix, recusa, reembolso… num produto, num período.' },
  { id: 'contas', rotulo: 'Contas do produto', ajuda: 'As contas que o Cuscuz já espelhou de um produto.' },
  { id: 'kiwify_csv', rotulo: 'Importar da Kiwify', ajuda: 'A exportação de vendas (CSV) da Kiwify, com filtro de status, produto e período.' },
  { id: 'manual', rotulo: 'Colar e-mails', ajuda: 'Uma lista solta, separada por linha, vírgula ou espaço.' },
];

const STATUS_DISPARO = {
  draft: { rotulo: 'rascunho', classe: 'bg-slate-500/15 text-slate-600 dark:text-slate-400' },
  queued: { rotulo: 'na fila', classe: 'bg-cz-warn/15 text-cz-warn' },
  cancelled: { rotulo: 'cancelado', classe: 'bg-slate-500/15 text-slate-600 dark:text-slate-400' },
} as const;

const ROTULO_STATUS_KIWIFY: Record<string, string> = {
  paid: 'Pago',
  refused: 'Recusado',
  waiting_payment: 'Aguardando pagamento',
  refunded: 'Reembolsado',
  chargedback: 'Chargeback',
};

const TAMANHO_BLOCO = 500;

function dataCurta(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = (await res.json()) as { ok: boolean; data?: T; error?: string };
  if (!json.ok || json.data === undefined) throw new Error(json.error || 'Falha na requisição');
  return json.data;
}

const post = (url: string, corpo: unknown) =>
  api<Record<string, unknown>>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });

export default function Audiencias() {
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [audiencias, setAudiencias] = useState<Audiencia[] | null>(null);
  const [disparos, setDisparos] = useState<Disparo[] | null>(null);
  const [cotaHoje, setCotaHoje] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // ── nova audiência ──
  const [origem, setOrigem] = useState<Origem>('eventos');
  const [nome, setNome] = useState('');
  const [produto, setProduto] = useState('');
  const [tipos, setTipos] = useState<string[]>([]);
  const [desde, setDesde] = useState('');
  const [ate, setAte] = useState('');
  const [situacao, setSituacao] = useState<'todas' | 'ativas' | 'inativas'>('ativas');
  const [texto, setTexto] = useState('');
  const [previa, setPrevia] = useState<Previa | null>(null);

  // ── CSV da Kiwify, lido no navegador ──
  const [vendas, setVendas] = useState<VendaKiwify[] | null>(null);
  const [arquivo, setArquivo] = useState<{ nome: string; linhas: number; descartadas: number } | null>(null);
  const [statusSel, setStatusSel] = useState<string[]>(['paid']);
  const [produtosSel, setProdutosSel] = useState<string[]>([]);
  const [csvDesde, setCsvDesde] = useState('');
  const [csvAte, setCsvAte] = useState('');

  // ── novo disparo ──
  const [aoDisparar, setAoDisparar] = useState<Audiencia | null>(null);
  const [dProduto, setDProduto] = useState('');
  const [dNome, setDNome] = useState('');
  const [dModo, setDModo] = useState<'template' | 'texto'>('template');
  const [dTemplates, setDTemplates] = useState<TemplateOpcao[]>([]);
  const [dTemplate, setDTemplate] = useState('');
  const [dAssunto, setDAssunto] = useState('');
  const [dCorpo, setDCorpo] = useState('<p>Olá, {{PrimeiroNome}}!</p>\n<p></p>');
  const [dFinalidade, setDFinalidade] = useState<'marketing' | 'transactional'>('marketing');
  const [dTags, setDTags] = useState<string[]>([]);
  const [tagsDaLista, setTagsDaLista] = useState<{ tag: string; total: number }[]>([]);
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

  useEffect(() => {
    if (!produto && produtos.length > 0) setProduto(produtos[0]!.slug);
  }, [produto, produtos]);

  // Templates do produto escolhido para o disparo.
  useEffect(() => {
    if (!aoDisparar || !dProduto) return;
    let vivo = true;
    api<{ templates: TemplateOpcao[] }>(`/api/admin/email/templates?produto=${dProduto}`)
      .then((d) => { if (vivo) setDTemplates(d.templates); })
      .catch(() => { if (vivo) setDTemplates([]); });
    return () => { vivo = false; };
  }, [aoDisparar, dProduto]);

  function limparPrevia() { setPrevia(null); }

  // ── CSV ──────────────────────────────────────────────────────────────
  async function lerArquivo(f: File | undefined) {
    setErro(null); setPrevia(null); setVendas(null); setArquivo(null);
    if (!f) return;
    try {
      const linhas = csvParaObjetos(await f.text());
      if (!ehExportacaoKiwify(linhas)) {
        throw new Error('Este arquivo não parece a exportação de vendas da Kiwify (faltam as colunas "ID da venda", "Email" e "Data de Criação").');
      }
      const r = vendasDaKiwify(linhas);
      setVendas(r.vendas);
      setArquivo({ nome: f.name, linhas: linhas.length, descartadas: r.descartadas });
      setStatusSel(r.vendas.some((v) => v.status === 'paid') ? ['paid'] : []);
      setProdutosSel([]);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao ler o arquivo');
    }
  }

  const statusDoArquivo = useMemo(() => [...new Set((vendas ?? []).map((v) => v.status))].sort(), [vendas]);
  const produtosDoArquivo = useMemo(() => [...new Set((vendas ?? []).map((v) => v.produto))].sort(), [vendas]);

  const selecionadasCsv = useMemo(() => {
    if (!vendas) return [];
    return unicosPorEmail(
      filtrarVendas(vendas, {
        status: statusSel,
        produtos: produtosSel,
        desde: csvDesde || undefined,
        ate: csvAte || undefined,
      }),
    );
  }, [vendas, statusSel, produtosSel, csvDesde, csvAte]);

  const alternar = (lista: string[], v: string, set: (x: string[]) => void) => {
    set(lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);
    limparPrevia();
  };

  // ── prévia / salvar ──────────────────────────────────────────────────
  function corpoDaOrigem(): Record<string, unknown> | null {
    if (origem === 'eventos') return { origem, produto, tipos, desde: desde || undefined, ate: ate || undefined };
    if (origem === 'contas') return { origem, produto, situacao };
    if (origem === 'manual') return { origem, texto, produto: produto || undefined };
    return null;
  }

  async function verPrevia() {
    const corpo = corpoDaOrigem();
    if (!corpo) return;
    setErro(null); setAviso(null); setOcupado(true);
    try {
      setPrevia((await post('/api/admin/email/audiencias', { ...corpo, nome: nome || 'prévia', previa: true })) as unknown as Previa);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha na prévia');
    } finally {
      setOcupado(false);
    }
  }

  async function salvar() {
    setErro(null); setAviso(null); setOcupado(true);
    try {
      if (origem === 'kiwify_csv') {
        const membros = selecionadasCsv.map((v) => ({
          email: v.email, nome: v.nome, telefone: v.telefone, documento: v.documento,
          ref: `kiwify:${v.idVenda}`, tags: ['kiwify', `status:${v.status}`],
        }));
        if (membros.length === 0) throw new Error('Nenhum e-mail na seleção');
        const filtros = { arquivo: arquivo?.nome, status: statusSel, produtos: produtosSel, desde: csvDesde || null, ate: csvAte || null };

        let id: string | undefined;
        for (let i = 0; i < membros.length; i += TAMANHO_BLOCO) {
          const r = await post('/api/admin/email/audiencias', {
            origem, nome, produto: produto || undefined, filtros, audience_id: id,
            membros: membros.slice(i, i + TAMANHO_BLOCO),
          });
          id = (r.id as string) ?? id;
        }
        setAviso(`Audiência "${nome}" criada com ${membros.length} e-mail(s).`);
      } else {
        const corpo = corpoDaOrigem()!;
        const r = await post('/api/admin/email/audiencias', { ...corpo, nome });
        setAviso(`Audiência "${nome}" criada com ${r.membros as number} e-mail(s).`);
      }
      setNome(''); setPrevia(null); setTexto('');
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar');
    } finally {
      setOcupado(false);
    }
  }

  async function excluir(a: Audiencia) {
    if (!window.confirm(`Excluir a audiência "${a.name}" e seus ${a.membros} e-mails?`)) return;
    setErro(null); setAviso(null);
    try {
      await api(`/api/admin/email/audiencias/${a.id}`, { method: 'DELETE' });
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao excluir');
    }
  }

  // ── disparo ──────────────────────────────────────────────────────────
  async function abrirDisparo(a: Audiencia) {
    setAoDisparar(a);
    setDProduto(a.products?.slug ?? produtos[0]?.slug ?? '');
    setDNome(`${a.name} — disparo`);
    setDTags([]);
    setTagsDaLista([]);
    setErro(null); setAviso(null);
    try {
      const d = await api<{ tags: { tag: string; total: number }[] }>(`/api/admin/email/audiencias/${a.id}`);
      setTagsDaLista(d.tags);
    } catch { /* o recorte por tag é opcional */ }
  }

  async function criarDisparo(e: React.FormEvent) {
    e.preventDefault();
    if (!aoDisparar) return;
    setErro(null); setAviso(null); setOcupado(true);
    try {
      await post('/api/admin/email/broadcasts', {
        audience_id: aoDisparar.id,
        produto: dProduto,
        name: dNome,
        ...(dModo === 'template' ? { template_key: dTemplate } : { subject: dAssunto, body_html: dCorpo }),
        purpose: dFinalidade,
        tags_filter: dTags,
      });
      setAoDisparar(null);
      setAviso('Disparo criado como RASCUNHO. Envie um teste e depois enfileire.');
      await carregar();
    } catch (e2) {
      setErro(e2 instanceof Error ? e2.message : 'Falha ao criar o disparo');
    } finally {
      setOcupado(false);
    }
  }

  async function acao(d: Disparo, qual: 'teste' | 'enfileirar' | 'cancelar') {
    setErro(null); setAviso(null);
    if (qual === 'teste') {
      if (!testeEmail.includes('@')) { setErro('Informe, acima da lista, o e-mail que receberá o teste.'); return; }
    }
    if (qual === 'enfileirar') {
      const alvo = d.email_audiences?.name ?? 'a audiência';
      const msg = `Enfileirar "${d.name}" para ${alvo}?\n\nOs e-mails passam a sair no ritmo da cota diária da caixa. Cancelar depois tira da fila só o que ainda não saiu.`;
      if (!window.confirm(msg)) return;
    }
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

  const podeSalvarOutras = previa !== null && previa.total > 0 && nome.trim().length > 0;
  const podeSalvarCsv = selecionadasCsv.length > 0 && nome.trim().length > 0;

  return (
    <div className="space-y-5">
      {erro && <p className="text-sm text-cz-danger">{erro}</p>}
      {aviso && (
        <p className="rounded-lg border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] px-4 py-3 text-sm leading-relaxed">
          {aviso}
        </p>
      )}

      {/* ─── 1. Nova audiência ─── */}
      <section className={`${shellPanel} space-y-4`}>
        <div>
          <h2 className="text-sm font-semibold">1 · Montar a lista</h2>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted">
            A lista é uma foto do momento: depois de salva ela não muda sozinha. Para uma base nova, crie outra audiência.
          </p>
        </div>

        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Origem da lista">
          {ORIGENS.map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={origem === o.id}
              onClick={() => { setOrigem(o.id); setPrevia(null); setErro(null); }}
              className={`rounded-lg border px-3 py-2 text-left text-sm transition ${
                origem === o.id
                  ? 'border-cz-accent bg-[var(--cz-accent-bg)]'
                  : 'border-[var(--card-border)] hover:bg-surface-hover'
              }`}
            >
              <span className="font-medium">{o.rotulo}</span>
              <span className="block max-w-[230px] text-xs text-muted-foreground">{o.ajuda}</span>
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {origem !== 'manual' && origem !== 'kiwify_csv' && (
            <div>
              <label htmlFor="a-produto" className={shellLabel}>Produto</label>
              <select id="a-produto" value={produto} onChange={(e) => { setProduto(e.target.value); limparPrevia(); }} className={shellInput}>
                {produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
              </select>
            </div>
          )}

          {origem === 'contas' && (
            <div>
              <label htmlFor="a-sit" className={shellLabel}>Situação da conta</label>
              <select id="a-sit" value={situacao} onChange={(e) => { setSituacao(e.target.value as typeof situacao); limparPrevia(); }} className={shellInput}>
                <option value="ativas">Só contas ativas</option>
                <option value="inativas">Só contas inativas</option>
                <option value="todas">Todas</option>
              </select>
            </div>
          )}

          {origem === 'eventos' && (
            <>
              <div>
                <label htmlFor="a-desde" className={shellLabel}>Recebidos desde</label>
                <input id="a-desde" type="date" value={desde} onChange={(e) => { setDesde(e.target.value); limparPrevia(); }} className={shellInput} />
              </div>
              <div>
                <label htmlFor="a-ate" className={shellLabel}>Até</label>
                <input id="a-ate" type="date" value={ate} onChange={(e) => { setAte(e.target.value); limparPrevia(); }} className={shellInput} />
              </div>
            </>
          )}
        </div>

        {origem === 'eventos' && (
          <fieldset>
            <legend className={shellLabel}>Quem teve estes eventos</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {EVENTOS.map((e) => (
                <label key={e.valor} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={tipos.includes(e.valor)} onChange={() => alternar(tipos, e.valor, setTipos)} className="mt-1" />
                  <span>
                    {e.rotulo}
                    <span className="block text-xs text-muted-foreground">{e.explicacao}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {origem === 'manual' && (
          <div>
            <label htmlFor="a-texto" className={shellLabel}>E-mails</label>
            <textarea id="a-texto" rows={6} value={texto} onChange={(e) => { setTexto(e.target.value); limparPrevia(); }}
              placeholder="ana@exemplo.com, bruno@exemplo.com" className={`${shellInput} font-mono text-xs`} />
          </div>
        )}

        {origem === 'kiwify_csv' && (
          <div className="space-y-4">
            <div>
              <label htmlFor="a-csv" className={shellLabel}>Exportação de vendas (.csv)</label>
              <label
                htmlFor="a-csv"
                className="mt-1 flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-[var(--card-border)] px-4 py-3 text-sm hover:bg-surface-hover"
              >
                <Upload size={15} aria-hidden />
                {arquivo ? `${arquivo.nome} — ${arquivo.linhas} linhas` : 'Escolher arquivo'}
              </label>
              <input id="a-csv" type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void lerArquivo(e.target.files?.[0])} />
              <p className="mt-1 text-xs text-muted-foreground">
                O arquivo é lido no seu navegador; só os e-mails que passarem nos filtros vão para o servidor.
              </p>
            </div>

            {vendas && (
              <div className="grid gap-4 sm:grid-cols-2">
                <fieldset>
                  <legend className={shellLabel}>Status da venda</legend>
                  <div className="mt-2 space-y-1.5">
                    {statusDoArquivo.map((s) => (
                      <label key={s} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={statusSel.includes(s)} onChange={() => alternar(statusSel, s, setStatusSel)} />
                        {ROTULO_STATUS_KIWIFY[s] ?? s}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset>
                  <legend className={shellLabel}>Produto (vazio = todos)</legend>
                  <div className="mt-2 space-y-1.5">
                    {produtosDoArquivo.map((p) => (
                      <label key={p} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={produtosSel.includes(p)} onChange={() => alternar(produtosSel, p, setProdutosSel)} />
                        {p}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div>
                  <label htmlFor="c-desde" className={shellLabel}>Vendas desde</label>
                  <input id="c-desde" type="date" value={csvDesde} onChange={(e) => setCsvDesde(e.target.value)} className={shellInput} />
                </div>
                <div>
                  <label htmlFor="c-ate" className={shellLabel}>Até</label>
                  <input id="c-ate" type="date" value={csvAte} onChange={(e) => setCsvAte(e.target.value)} className={shellInput} />
                </div>
                <div>
                  <label htmlFor="c-prod" className={shellLabel}>Produto dono da lista (marca do disparo)</label>
                  <select id="c-prod" value={produto} onChange={(e) => setProduto(e.target.value)} className={shellInput}>
                    <option value="">Nenhum — escolho na hora</option>
                    {produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
                  </select>
                </div>
                <p className="self-end text-sm">
                  <strong className="tabular-nums">{selecionadasCsv.length}</strong> e-mail(s) distintos na seleção
                  {arquivo && arquivo.descartadas > 0 && (
                    <span className="block text-xs text-muted-foreground">{arquivo.descartadas} linha(s) do arquivo sem e-mail ou data válidos foram ignoradas.</span>
                  )}
                </p>
              </div>
            )}
          </div>
        )}

        {previa && (
          <div className="rounded-lg border border-[var(--card-border)] p-4 text-sm">
            <p>
              <strong className="tabular-nums">{previa.total}</strong> e-mail(s) distintos
              {previa.suprimidos > 0 && <> · <strong className="tabular-nums">{previa.suprimidos}</strong> estão na lista de supressão e não receberão</>}
              {!!previa.totalInvalidos && <> · {previa.totalInvalidos} inválido(s) ignorado(s)</>}
            </p>
            {previa.amostra.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                {previa.amostra.map((m) => (
                  <li key={m.email}>{m.email}{m.nome ? ` — ${m.nome}` : ''}</li>
                ))}
                {previa.total > previa.amostra.length && <li>…</li>}
              </ul>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1">
            <label htmlFor="a-nome" className={shellLabel}>Nome da audiência</label>
            <input id="a-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Pix gerado em outubro" className={shellInput} />
          </div>
          {origem !== 'kiwify_csv' && (
            <button type="button" onClick={() => void verPrevia()} disabled={ocupado || (origem === 'eventos' && tipos.length === 0)} className={shellSecondaryButton}>
              <Eye size={14} aria-hidden /> Pré-visualizar
            </button>
          )}
          <button
            type="button"
            onClick={() => void salvar()}
            disabled={ocupado || (origem === 'kiwify_csv' ? !podeSalvarCsv : !podeSalvarOutras)}
            className={shellPrimaryButton}
          >
            {ocupado ? 'Salvando…' : 'Salvar audiência'}
          </button>
        </div>
        {origem !== 'kiwify_csv' && !previa && (
          <p className="text-xs text-muted-foreground">Pré-visualize antes de salvar: é ali que você vê quantos e-mails a seleção alcança.</p>
        )}
      </section>

      {/* ─── Audiências salvas ─── */}
      <section className={shellPanel}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">Audiências</h2>
          <button type="button" onClick={() => void carregar()} className={shellSecondaryButton}>
            <RefreshCw size={14} aria-hidden /> Atualizar
          </button>
        </div>
        {!audiencias ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : audiencias.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma audiência ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-[var(--card-border)] text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Audiência</th>
                  <th className="px-3 py-2">Origem</th>
                  <th className="px-3 py-2 text-right">E-mails</th>
                  <th className="px-3 py-2">Criada</th>
                  <th className="px-3 py-2"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {audiencias.map((a) => (
                  <tr key={a.id} className="border-t border-[var(--card-border)]">
                    <td className="px-3 py-2.5">
                      <span className="font-medium">{a.name}</span>
                      {a.products && <span className="block text-xs text-muted-foreground">{a.products.name}</span>}
                    </td>
                    <td className="px-3 py-2.5 text-xs">{ORIGENS.find((o) => o.id === a.source)?.rotulo ?? a.source}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{a.membros}</td>
                    <td className="px-3 py-2.5 text-xs text-muted">{dataCurta(a.created_at)}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => void abrirDisparo(a)} className={shellSecondaryButton}>
                          <Megaphone size={14} aria-hidden /> Disparar
                        </button>
                        <button type="button" onClick={() => void excluir(a)} aria-label={`Excluir ${a.name}`} className={shellSecondaryButton}>
                          <Trash2 size={14} aria-hidden />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ─── 2. Novo disparo ─── */}
      {aoDisparar && (
        <form onSubmit={criarDisparo} className={`${shellPanel} space-y-4`}>
          <div>
            <h2 className="text-sm font-semibold">2 · Disparo para “{aoDisparar.name}”</h2>
            <p className="mt-1 text-sm text-muted">{aoDisparar.membros} e-mail(s) na lista. Isto só cria um rascunho — nada sai agora.</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="d-nome" className={shellLabel}>Nome interno</label>
              <input id="d-nome" required value={dNome} onChange={(e) => setDNome(e.target.value)} className={shellInput} />
            </div>
            <div>
              <label htmlFor="d-prod" className={shellLabel}>Enviar como (marca e remetente)</label>
              <select id="d-prod" required value={dProduto} onChange={(e) => setDProduto(e.target.value)} className={shellInput}>
                {produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="d-fin" className={shellLabel}>Tipo de mensagem</label>
              <select id="d-fin" value={dFinalidade} onChange={(e) => setDFinalidade(e.target.value as typeof dFinalidade)} className={shellInput}>
                <option value="marketing">Promocional — respeita a cota diária, inclui link de descadastro</option>
                <option value="transactional">Aviso de conta/acesso — sem descadastro, ignora a cota</option>
              </select>
            </div>
            {tagsDaLista.length > 1 && (
              <fieldset>
                <legend className={shellLabel}>Só quem tem a etiqueta (vazio = todos)</legend>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
                  {tagsDaLista.map((t) => (
                    <label key={t.tag} className="flex items-center gap-1.5 text-sm">
                      <input type="checkbox" checked={dTags.includes(t.tag)} onChange={() => setDTags(dTags.includes(t.tag) ? dTags.filter((x) => x !== t.tag) : [...dTags, t.tag])} />
                      {t.tag} <span className="text-xs text-muted-foreground tabular-nums">({t.total})</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </div>

          <div className="flex gap-2">
            {(['template', 'texto'] as const).map((m) => (
              <button key={m} type="button" onClick={() => setDModo(m)}
                className={`rounded-lg border px-3 py-1.5 text-sm ${dModo === m ? 'border-cz-accent bg-[var(--cz-accent-bg)]' : 'border-[var(--card-border)]'}`}>
                {m === 'template' ? 'Usar um template do produto' : 'Escrever o texto'}
              </button>
            ))}
          </div>

          {dModo === 'template' ? (
            <div>
              <label htmlFor="d-tpl" className={shellLabel}>Template</label>
              <select id="d-tpl" required value={dTemplate} onChange={(e) => setDTemplate(e.target.value)} className={shellInput}>
                <option value="">Escolha…</option>
                {dTemplates.map((t) => <option key={t.key} value={t.key}>{t.name} — {t.subject}</option>)}
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                Templates que dependem de {'{{Senha}}'} ou {'{{Código}}'} são pulados no envio: um disparo em massa não tem esse valor.
              </p>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="d-ass" className={shellLabel}>Assunto</label>
                <input id="d-ass" required value={dAssunto} onChange={(e) => setDAssunto(e.target.value)}
                  placeholder="{{PrimeiroNome}}, uma novidade no {{Marca}}" className={shellInput} />
              </div>
              <div>
                <label htmlFor="d-corpo" className={shellLabel}>Corpo (HTML)</label>
                <textarea id="d-corpo" required rows={9} value={dCorpo} onChange={(e) => setDCorpo(e.target.value)} className={`${shellInput} font-mono text-xs`} />
                <p className="mt-1 text-xs text-muted-foreground">
                  Variáveis: {'{{Nome}} {{PrimeiroNome}} {{Email}} {{Marca}} {{Url}}'} e as da lista (ex.: {'{{Plano}} {{Validade}}'}).
                </p>
              </div>
            </>
          )}

          <div className="flex gap-2">
            <button type="submit" disabled={ocupado || (dModo === 'template' && !dTemplate)} className={shellPrimaryButton}>
              {ocupado ? 'Criando…' : 'Criar rascunho'}
            </button>
            <button type="button" onClick={() => setAoDisparar(null)} className={shellSecondaryButton}>Cancelar</button>
          </div>
        </form>
      )}

      {/* ─── 3. Disparos ─── */}
      <section className={shellPanel}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">3 · Disparos</h2>
          <div className="flex flex-wrap items-center gap-3">
            {cotaHoje !== null && (
              <span className="text-xs text-muted-foreground" title="Soma do que as caixas ativas ainda podem enviar hoje, antes do teto diário">
                Cota promocional restante hoje: <strong className="tabular-nums">{cotaHoje}</strong>
              </span>
            )}
            <input
              type="email"
              value={testeEmail}
              onChange={(e) => setTesteEmail(e.target.value)}
              placeholder="e-mail para testes"
              aria-label="E-mail que receberá os testes"
              className="rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        {!disparos ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : disparos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum disparo ainda. Escolha “Disparar” numa audiência.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-[var(--card-border)] text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Disparo</th>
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
                      <span className="block max-w-[320px] truncate text-xs text-muted-foreground">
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
                          <button type="button" onClick={() => void acao(d, 'teste')} disabled={ocupado} className={shellSecondaryButton}>
                            Testar
                          </button>
                        )}
                        {d.status === 'draft' && (
                          <button type="button" onClick={() => void acao(d, 'enfileirar')} disabled={ocupado} className={shellPrimaryButton}>
                            <Send size={14} aria-hidden /> Enfileirar
                          </button>
                        )}
                        {d.status !== 'cancelled' && (
                          <button type="button" onClick={() => void acao(d, 'cancelar')} disabled={ocupado} className={shellSecondaryButton}>
                            Cancelar
                          </button>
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
