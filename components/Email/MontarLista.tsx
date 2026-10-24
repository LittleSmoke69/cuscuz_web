'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Users } from 'lucide-react';
import { shellInput, shellLabel, shellPanel, shellPrimaryButton } from '@/lib/shellStyles';
import { EVENTOS } from '@/lib/email/eventos';
import ImportarKiwify, { type SelecaoKiwify } from '@/components/Email/ImportarKiwify';
import { diasAtras, post, api, type Produto } from '@/components/Email/audiencias-comum';

/**
 * Passo 1: quem vai receber.
 *
 * Abre em "Clientes do produto" e mostra, ao lado de cada opção, quantas
 * pessoas ela alcança. Antes a tela abria em eventos e sem número nenhum — no
 * B2B, que tem 606 contas importadas e 12 eventos, isso parecia uma base vazia.
 *
 * Eventos vêm primeiro (são o recorte mais preciso: "quem comprou", "quem
 * abandonou o carrinho"), contas logo abaixo, e as datas são opcionais: sem
 * elas, vale a base inteira.
 */

type Fonte = 'produto' | 'kiwify_csv' | 'manual';
type Contas = 'ativas' | 'todas' | 'inativas' | 'nenhuma';

interface Resumo {
  contas: { todas: number; ativas: number; inativas: number };
  eventos: { valor: string; total: number }[];
}

interface Previa {
  total: number;
  suprimidos: number;
  amostra: { email: string; nome: string | null; tags: string[] }[];
  totalInvalidos?: number;
}

const FONTES: { id: Fonte; rotulo: string }[] = [
  { id: 'produto', rotulo: 'Clientes do produto' },
  { id: 'kiwify_csv', rotulo: 'Importar CSV da Kiwify' },
  { id: 'manual', rotulo: 'Colar e-mails' },
];

const PERIODOS = [
  { id: 'tudo', rotulo: 'Qualquer data', dias: null },
  { id: '7', rotulo: '7 dias', dias: 7 },
  { id: '30', rotulo: '30 dias', dias: 30 },
  { id: '90', rotulo: '90 dias', dias: 90 },
] as const;

const chip = (ativo: boolean) =>
  `rounded-full border px-3 py-1 text-sm transition ${ativo ? 'border-cz-accent bg-[var(--cz-accent-bg)] font-medium' : 'border-[var(--card-border)] hover:bg-surface-hover'}`;

export default function MontarLista({ produtos, onSalva, onErro }: {
  produtos: Produto[];
  onSalva: (msg: string) => void;
  onErro: (msg: string | null) => void;
}) {
  const [fonte, setFonte] = useState<Fonte>('produto');
  const [produto, setProduto] = useState('');
  const [tipos, setTipos] = useState<string[]>([]);
  const [contas, setContas] = useState<Contas>('ativas');
  const [desde, setDesde] = useState('');
  const [ate, setAte] = useState('');
  const [texto, setTexto] = useState('');
  const [kiwify, setKiwify] = useState<SelecaoKiwify | null>(null);
  const [nome, setNome] = useState('');
  const [nomeEditado, setNomeEditado] = useState(false);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [calculando, setCalculando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [verZerados, setVerZerados] = useState(false);
  const geracao = useRef(0);

  useEffect(() => { if (!produto && produtos.length > 0) setProduto(produtos[0]!.slug); }, [produto, produtos]);

  // Quanto cada opção alcança, para o produto e o período escolhidos.
  useEffect(() => {
    if (fonte !== 'produto' || !produto) return;
    let vivo = true;
    const q = new URLSearchParams({ produto, ...(desde ? { desde } : {}), ...(ate ? { ate } : {}) });
    api<Resumo>(`/api/admin/email/audiencias/resumo?${q}`)
      .then((r) => { if (vivo) setResumo(r); })
      .catch(() => { if (vivo) setResumo(null); });
    return () => { vivo = false; };
  }, [fonte, produto, desde, ate]);

  const corpo = useMemo((): Record<string, unknown> | null => {
    if (fonte === 'produto') {
      if (!produto || (tipos.length === 0 && contas === 'nenhuma')) return null;
      return { origem: 'produto', produto, tipos, contas, desde: desde || undefined, ate: ate || undefined };
    }
    if (fonte === 'manual') return texto.trim().length >= 3 ? { origem: 'manual', texto, produto: produto || undefined } : null;
    return null;
  }, [fonte, produto, tipos, contas, desde, ate, texto]);

  // Prévia automática: a contagem acompanha cada clique, sem botão.
  useEffect(() => {
    setPrevia(null);
    const minha = ++geracao.current;
    if (!corpo) { setCalculando(false); return; }
    setCalculando(true);
    const t = setTimeout(() => {
      post<Previa>('/api/admin/email/audiencias', { ...corpo, nome: 'prévia', previa: true })
        .then((p) => { if (minha === geracao.current) setPrevia(p); })
        .catch((e) => { if (minha === geracao.current) onErro(e instanceof Error ? e.message : 'Falha na prévia'); })
        .finally(() => { if (minha === geracao.current) setCalculando(false); });
    }, 450);
    return () => clearTimeout(t);
  }, [corpo]); // eslint-disable-line react-hooks/exhaustive-deps

  // Nome sugerido a partir da seleção, até a pessoa escrever o dela.
  useEffect(() => {
    if (nomeEditado || fonte !== 'produto') return;
    const p = produtos.find((x) => x.slug === produto)?.name ?? '';
    const partes = [
      ...tipos.map((t) => EVENTOS.find((e) => e.valor === t)?.rotulo.toLowerCase() ?? t),
      ...(contas === 'nenhuma' ? [] : [`contas ${contas}`]),
    ];
    const periodo = desde || ate ? ` · ${desde || '…'} a ${ate || 'hoje'}` : '';
    setNome(partes.length ? `${p} · ${partes.join(' + ')}${periodo}` : '');
  }, [nomeEditado, fonte, produto, produtos, tipos, contas, desde, ate]);

  const eventosOrdenados = useMemo(() => {
    const total = new Map((resumo?.eventos ?? []).map((e) => [e.valor, e.total]));
    const lista = EVENTOS.map((e) => ({ ...e, total: total.get(e.valor) ?? 0 }));
    return { com: lista.filter((e) => e.total > 0), sem: lista.filter((e) => e.total === 0) };
  }, [resumo]);

  function periodo(dias: number | null) {
    setDesde(dias === null ? '' : diasAtras(dias));
    setAte('');
  }
  const periodoAtivo = PERIODOS.find((p) => (p.dias === null ? !desde && !ate : !ate && desde === diasAtras(p.dias)))?.id;

  const alcance = fonte === 'kiwify_csv' ? (kiwify?.membros.length ?? 0) : (previa?.total ?? 0);
  const podeSalvar = nome.trim().length > 0 && alcance > 0 && !salvando && !calculando;

  async function salvar() {
    onErro(null); setSalvando(true);
    try {
      if (fonte === 'kiwify_csv') {
        if (!kiwify?.membros.length) throw new Error('Nenhum e-mail na seleção');
        let id: string | undefined;
        for (let i = 0; i < kiwify.membros.length; i += 500) {
          const r = await post('/api/admin/email/audiencias', {
            origem: 'kiwify_csv', nome, produto: produto || undefined, filtros: kiwify.filtros, audience_id: id,
            membros: kiwify.membros.slice(i, i + 500),
          });
          id = (r.id as string) ?? id;
        }
        onSalva(`Lista "${nome}" salva com ${kiwify.membros.length} e-mail(s). Agora é só disparar.`);
      } else {
        const r = await post('/api/admin/email/audiencias', { ...corpo, nome });
        onSalva(`Lista "${nome}" salva com ${r.membros as number} e-mail(s). Agora é só disparar.`);
      }
      setNome(''); setNomeEditado(false); setTexto(''); setTipos([]);
    } catch (e) {
      onErro(e instanceof Error ? e.message : 'Falha ao salvar');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <section className={`${shellPanel} space-y-5`}>
      <div>
        <h2 className="text-sm font-semibold">1 · Quem vai receber</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted">
          Monte a lista e veja na hora quantas pessoas ela alcança. Depois de salva, ela não muda sozinha.
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="De onde vem a lista">
        {FONTES.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={fonte === f.id}
            onClick={() => { setFonte(f.id); onErro(null); }} className={chip(fonte === f.id)}>
            {f.rotulo}
          </button>
        ))}
      </div>

      {fonte !== 'kiwify_csv' && (
        <div className="max-w-sm">
          <label htmlFor="l-produto" className={shellLabel}>{fonte === 'produto' ? 'Produto' : 'Produto dono da lista (opcional)'}</label>
          <select id="l-produto" value={produto} onChange={(e) => setProduto(e.target.value)} className={shellInput}>
            {fonte === 'manual' && <option value="">Nenhum — escolho no disparo</option>}
            {produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
          </select>
        </div>
      )}

      {fonte === 'produto' && (
        <>
          <fieldset>
            <legend className={shellLabel}>Quem teve estes eventos</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {[...eventosOrdenados.com, ...(verZerados ? eventosOrdenados.sem : [])].map((e) => {
                const marcado = tipos.includes(e.valor);
                return (
                  <label key={e.valor} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm transition ${marcado ? 'border-cz-accent bg-[var(--cz-accent-bg)]' : 'border-[var(--card-border)] hover:bg-surface-hover'} ${e.total === 0 ? 'opacity-60' : ''}`}>
                    <input type="checkbox" checked={marcado} className="mt-0.5"
                      onChange={() => setTipos(marcado ? tipos.filter((x) => x !== e.valor) : [...tipos, e.valor])} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-medium">{e.rotulo}</span>
                        <span className="rounded bg-surface-hover px-1.5 text-xs tabular-nums">{e.total}</span>
                      </span>
                      <span className="block text-xs text-muted-foreground">{e.explicacao}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            {eventosOrdenados.sem.length > 0 && (
              <button type="button" onClick={() => setVerZerados((v) => !v)} className="mt-2 text-xs text-muted-foreground underline">
                {verZerados ? 'Esconder' : 'Mostrar'} eventos sem registro neste período ({eventosOrdenados.sem.length})
              </button>
            )}
          </fieldset>

          <fieldset>
            <legend className={shellLabel}>E/ou quem tem conta no produto</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {(['ativas', 'todas', 'inativas', 'nenhuma'] as const).map((c) => (
                <button key={c} type="button" onClick={() => setContas(c)} className={chip(contas === c)}>
                  {c === 'nenhuma' ? 'Não incluir contas' : `Contas ${c}`}
                  {c !== 'nenhuma' && resumo && <span className="ml-1.5 text-xs tabular-nums text-muted-foreground">{resumo.contas[c]}</span>}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className={shellLabel}>Período <span className="font-normal normal-case text-muted-foreground">(opcional — sem datas vale a base inteira)</span></legend>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {PERIODOS.map((p) => (
                <button key={p.id} type="button" onClick={() => periodo(p.dias)} className={chip(periodoAtivo === p.id)}>{p.rotulo}</button>
              ))}
              <input type="date" aria-label="Desde" value={desde} onChange={(e) => setDesde(e.target.value)} className={`${shellInput} !mt-0 w-auto`} />
              <span className="text-xs text-muted-foreground">até</span>
              <input type="date" aria-label="Até" value={ate} onChange={(e) => setAte(e.target.value)} className={`${shellInput} !mt-0 w-auto`} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Eventos: data em que chegaram. Contas: data em que foram criadas no produto.</p>
          </fieldset>
        </>
      )}

      {fonte === 'manual' && (
        <div>
          <label htmlFor="l-texto" className={shellLabel}>E-mails</label>
          <textarea id="l-texto" rows={6} value={texto} onChange={(e) => setTexto(e.target.value)}
            placeholder="ana@exemplo.com, bruno@exemplo.com" className={`${shellInput} font-mono text-xs`} />
        </div>
      )}

      {fonte === 'kiwify_csv' && (
        <>
          <ImportarKiwify onSelecao={setKiwify} onErro={onErro} />
          <div className="max-w-sm">
            <label htmlFor="l-prod-csv" className={shellLabel}>Produto dono da lista (marca do disparo)</label>
            <select id="l-prod-csv" value={produto} onChange={(e) => setProduto(e.target.value)} className={shellInput}>
              <option value="">Nenhum — escolho no disparo</option>
              {produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
            </select>
          </div>
        </>
      )}

      <div className="rounded-lg border border-[var(--card-border)] bg-surface-hover/40 p-4" aria-live="polite">
        <p className="flex items-center gap-2 text-sm">
          <Users size={15} aria-hidden />
          {fonte === 'produto' && !corpo ? (
            <span className="text-muted-foreground">Marque ao menos um evento ou um tipo de conta.</span>
          ) : calculando ? (
            <span className="text-muted-foreground">Contando…</span>
          ) : (
            <span>
              <strong className="tabular-nums">{alcance}</strong> pessoa(s) distintas
              {previa && previa.suprimidos > 0 && <> · <strong className="tabular-nums">{previa.suprimidos}</strong> descadastradas não receberão</>}
              {!!previa?.totalInvalidos && <> · {previa.totalInvalidos} inválido(s) ignorado(s)</>}
            </span>
          )}
        </p>
        {previa && previa.amostra.length > 0 && !calculando && (
          <ul className="mt-2 grid gap-x-6 gap-y-0.5 text-xs text-muted-foreground sm:grid-cols-2">
            {previa.amostra.map((m) => <li key={m.email} className="truncate">{m.email}{m.nome ? ` — ${m.nome}` : ''}</li>)}
            {previa.total > previa.amostra.length && <li>e mais {previa.total - previa.amostra.length}…</li>}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[260px] flex-1">
          <label htmlFor="l-nome" className={shellLabel}>Nome da lista</label>
          <input id="l-nome" value={nome} onChange={(e) => { setNome(e.target.value); setNomeEditado(true); }}
            placeholder="Compradores do B2B em outubro" className={shellInput} />
        </div>
        <button type="button" onClick={() => void salvar()} disabled={!podeSalvar} className={shellPrimaryButton}>
          {salvando ? 'Salvando…' : `Salvar lista${alcance ? ` (${alcance})` : ''}`}
        </button>
      </div>
    </section>
  );
}
