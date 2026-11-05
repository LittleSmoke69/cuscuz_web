'use client';

/**
 * Peças comuns do painel.
 *
 * Cada tela desenhava o próprio selo, o próprio modal, o próprio aviso e o
 * próprio "nada aqui" — sete jeitos de dizer "deu certo" e nenhum igual ao
 * outro. Quem aprendia a ler uma tela não aproveitava nada na seguinte. Estas
 * peças são a gramática única: o mesmo verde significa a mesma coisa em todo
 * lugar, e todo modal fecha com Esc.
 */

import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleHelp, Info, X, XCircle } from 'lucide-react';

/* ─── Tom ─────────────────────────────────────────────────────────────── */

export type Tom = 'ok' | 'warn' | 'danger' | 'accent' | 'neutro';

const PILL: Record<Tom, string> = {
  ok: 'bg-cz-ok/12 text-cz-ok',
  warn: 'bg-cz-warn/12 text-cz-warn',
  danger: 'bg-cz-danger/12 text-cz-danger',
  accent: 'bg-[var(--cz-accent-bg)] text-cz-accent-text dark:text-cz-accent',
  neutro: 'bg-foreground/[0.06] text-muted',
};

const PONTO: Record<Tom, string> = {
  ok: 'bg-cz-ok',
  warn: 'bg-cz-warn',
  danger: 'bg-cz-danger',
  accent: 'bg-cz-accent',
  neutro: 'bg-foreground/30',
};

/** Selo de estado. Com `ponto`, mostra a bolinha — para listas longas, onde só a cor já basta. */
export function Pill({
  tom = 'neutro',
  ponto = false,
  title,
  children,
  className = '',
}: {
  tom?: Tom;
  ponto?: boolean;
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11.5px] font-medium ${PILL[tom]} ${className}`}
    >
      {ponto && <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${PONTO[tom]}`} />}
      {children}
    </span>
  );
}

export function Ponto({ tom }: { tom: Tom }) {
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${PONTO[tom]}`} />;
}

/* ─── Aviso ───────────────────────────────────────────────────────────── */

const AVISO: Record<'info' | 'ok' | 'warn' | 'danger', { caixa: string; icone: typeof Info; cor: string }> = {
  info: { caixa: 'border-[var(--card-border)] bg-[var(--card-bg)]', icone: Info, cor: 'text-muted' },
  ok: { caixa: 'border-cz-ok/30 bg-cz-ok/[0.06]', icone: CheckCircle2, cor: 'text-cz-ok' },
  warn: { caixa: 'border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)]', icone: AlertTriangle, cor: 'text-cz-warn' },
  danger: { caixa: 'border-cz-danger/30 bg-cz-danger/[0.06]', icone: XCircle, cor: 'text-cz-danger' },
};

/**
 * Faixa de aviso. Erro e sucesso usam a MESMA faixa com tons diferentes —
 * antes o erro era um parágrafo vermelho solto e o sucesso uma caixa amarela,
 * e ninguém sabia se a caixa amarela era um problema.
 */
export function Aviso({
  tom = 'info',
  titulo,
  children,
  acao,
  onFechar,
  className = '',
}: {
  tom?: 'info' | 'ok' | 'warn' | 'danger';
  titulo?: string;
  children?: React.ReactNode;
  acao?: React.ReactNode;
  onFechar?: () => void;
  className?: string;
}) {
  const a = AVISO[tom];
  const Icone = a.icone;
  return (
    <div
      role={tom === 'danger' ? 'alert' : 'status'}
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${a.caixa} ${className}`}
    >
      <Icone size={16} aria-hidden className={`mt-0.5 shrink-0 ${a.cor}`} />
      <div className="min-w-0 flex-1 leading-relaxed">
        {titulo && <p className="font-medium">{titulo}</p>}
        {children && <div className={titulo ? 'mt-0.5 text-muted' : ''}>{children}</div>}
        {acao && <div className="mt-2">{acao}</div>}
      </div>
      {onFechar && (
        <button
          type="button"
          onClick={onFechar}
          aria-label="Dispensar aviso"
          className="-mr-1 shrink-0 rounded-md p-1 text-muted-foreground transition hover:bg-surface-hover hover:text-foreground"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

/* ─── Cabeçalho de página com "Como funciona" ─────────────────────────── */

export interface Passo {
  titulo: string;
  texto: React.ReactNode;
}

function lerAjudaFechada(id: string): boolean {
  try {
    return localStorage.getItem(`cz-ajuda:${id}`) === 'fechada';
  } catch {
    return false;
  }
}

/**
 * Título, uma frase do que a tela É, e o guia de uso.
 *
 * O guia abre na primeira visita e some depois que a pessoa o fecha — quem já
 * entendeu não precisa dele toda vez, e o botão "Como funciona" o traz de
 * volta. Era a peça que faltava: telas como Integração e Matriz não diziam o
 * que eram, e quem chegava nelas sem ter construído o sistema não sabia por
 * onde começar.
 */
export function PageHeader({
  titulo,
  descricao,
  acoes,
  ajuda,
}: {
  titulo: string;
  descricao?: React.ReactNode;
  acoes?: React.ReactNode;
  ajuda?: { id: string; passos: Passo[]; rodape?: React.ReactNode };
}) {
  const [aberta, setAberta] = useState(false);

  useEffect(() => {
    if (ajuda) setAberta(!lerAjudaFechada(ajuda.id));
  }, [ajuda?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function alternar(v: boolean) {
    setAberta(v);
    if (!ajuda) return;
    try {
      localStorage.setItem(`cz-ajuda:${ajuda.id}`, v ? 'aberta' : 'fechada');
    } catch {
      // Sem storage: a preferência vale só nesta visita.
    }
  }

  return (
    <header className="mb-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-3xl">
          <h1 className="text-[26px] font-medium leading-tight tracking-[-0.025em]">{titulo}</h1>
          {descricao && <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{descricao}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ajuda && !aberta && (
            <button
              type="button"
              onClick={() => alternar(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] px-3 py-2 text-[13px] text-muted transition hover:text-foreground"
            >
              <CircleHelp size={14} aria-hidden /> Como funciona
            </button>
          )}
          {acoes}
        </div>
      </div>

      {ajuda && aberta && (
        <section
          aria-label={`Como funciona: ${titulo}`}
          className="relative mt-5 overflow-hidden rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)]"
        >
          <div className="flex items-center justify-between gap-3 border-b border-[var(--card-border)] px-5 py-3">
            <p className="flex items-center gap-2 text-[13px] font-medium">
              <CircleHelp size={15} aria-hidden className="text-cz-accent-text dark:text-cz-accent" />
              Como funciona
            </p>
            <button
              type="button"
              onClick={() => alternar(false)}
              className="rounded-lg px-2 py-1 text-[12px] text-muted-foreground transition hover:bg-surface-hover hover:text-foreground"
            >
              Entendi, esconder
            </button>
          </div>
          <ol
            className={`grid gap-px bg-[var(--card-border)] sm:grid-cols-2 ${
              ajuda.passos.length >= 4 ? 'xl:grid-cols-4' : ajuda.passos.length === 3 ? 'lg:grid-cols-3' : ''
            }`}
          >
            {ajuda.passos.map((p, i) => (
              <li key={p.titulo} className="bg-[var(--card-bg)] px-5 py-4">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--cz-accent-bg)] text-[12px] font-semibold text-cz-accent-text dark:text-cz-accent">
                  {i + 1}
                </span>
                <p className="mt-2.5 text-[13.5px] font-medium">{p.titulo}</p>
                <p className="mt-1 text-[13px] leading-relaxed text-muted">{p.texto}</p>
              </li>
            ))}
          </ol>
          {ajuda.rodape && (
            <div className="border-t border-[var(--card-border)] px-5 py-3 text-[12.5px] leading-relaxed text-muted-foreground">
              {ajuda.rodape}
            </div>
          )}
        </section>
      )}
    </header>
  );
}

/* ─── Seção (cartão com cabeçalho) ────────────────────────────────────── */

export function Secao({
  titulo,
  descricao,
  acoes,
  children,
  corpo = 'p-5',
  className = '',
  id,
}: {
  titulo?: React.ReactNode;
  descricao?: React.ReactNode;
  acoes?: React.ReactNode;
  children: React.ReactNode;
  /** Classe do corpo. `''` para tabelas que vão de borda a borda. */
  corpo?: string;
  className?: string;
  id?: string;
}) {
  return (
    <section
      id={id}
      className={`overflow-hidden rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none ${className}`}
    >
      {(titulo || acoes) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--card-border)] px-5 py-4">
          <div className="min-w-0">
            {titulo && <h2 className="text-[15px] font-medium">{titulo}</h2>}
            {descricao && <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{descricao}</p>}
          </div>
          {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
        </div>
      )}
      <div className={corpo}>{children}</div>
    </section>
  );
}

/* ─── Números em grade (o mesmo desenho da Visão geral) ───────────────── */

export function GradeNumeros({
  itens,
}: {
  itens: { rotulo: string; valor: React.ReactNode; detalhe?: React.ReactNode; tom?: Tom; onClick?: () => void; ativo?: boolean }[];
}) {
  const colunas = itens.length >= 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : itens.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2';
  return (
    <div className="overflow-hidden rounded-[14px] border border-[var(--card-border)] shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none">
      <div className={`grid grid-cols-2 gap-px bg-[var(--card-border)] ${colunas}`}>
        {itens.map((it) => {
          const conteudo = (
            <>
              <p className="flex items-center gap-1.5 text-[13px] text-muted">
                {it.tom && it.tom !== 'neutro' && <Ponto tom={it.tom} />}
                {it.rotulo}
              </p>
              <p className="mt-2 truncate text-[24px] font-semibold leading-none tracking-[-0.02em] tabular-nums">{it.valor}</p>
              {it.detalhe && <p className="mt-2 text-xs text-muted-foreground">{it.detalhe}</p>}
            </>
          );
          const base = 'min-w-0 bg-[var(--card-bg)] px-5 py-4 text-left';
          return it.onClick ? (
            <button
              key={it.rotulo}
              type="button"
              onClick={it.onClick}
              aria-pressed={it.ativo}
              className={`${base} transition hover:bg-surface-hover ${it.ativo ? 'shadow-[inset_0_-2px_0_var(--cz-accent)]' : ''}`}
            >
              {conteudo}
            </button>
          ) : (
            <div key={it.rotulo} className={base}>
              {conteudo}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ─── Vazio ───────────────────────────────────────────────────────────── */

export function Vazio({
  icone: Icone,
  titulo,
  children,
  acao,
  compacto = false,
}: {
  icone?: typeof Info;
  titulo: string;
  children?: React.ReactNode;
  acao?: React.ReactNode;
  compacto?: boolean;
}) {
  return (
    <div className={`flex flex-col items-center justify-center px-6 text-center ${compacto ? 'py-8' : 'py-14'}`}>
      {Icone && (
        <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--card-border)] bg-surface-hover text-muted">
          <Icone size={19} aria-hidden />
        </span>
      )}
      <p className={`text-sm font-medium ${Icone ? 'mt-4' : ''}`}>{titulo}</p>
      {children && <div className="mt-1.5 max-w-md text-[13px] leading-relaxed text-muted">{children}</div>}
      {acao && <div className="mt-5">{acao}</div>}
    </div>
  );
}

/* ─── Carregando ──────────────────────────────────────────────────────── */

export function Esqueleto({ linhas = 4, className = '' }: { linhas?: number; className?: string }) {
  return (
    <div
      aria-busy
      aria-label="Carregando"
      className={`animate-pulse overflow-hidden rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] ${className}`}
    >
      {Array.from({ length: linhas }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-[var(--card-border)] px-5 py-4 last:border-b-0">
          <div className="h-8 w-8 rounded-lg bg-foreground/[0.06]" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-1/3 rounded bg-foreground/[0.07]" />
            <div className="h-2.5 w-1/2 rounded bg-foreground/[0.05]" />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ─── Controle segmentado ─────────────────────────────────────────────── */

export function Segmentado<T extends string>({
  opcoes,
  valor,
  onChange,
  rotulo,
  tamanho = 'md',
}: {
  opcoes: { valor: T; rotulo: React.ReactNode; contagem?: number; title?: string }[];
  valor: T;
  onChange: (v: T) => void;
  rotulo: string;
  tamanho?: 'sm' | 'md';
}) {
  return (
    <div
      role="group"
      aria-label={rotulo}
      className="inline-flex max-w-full flex-wrap gap-0.5 rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] p-1"
    >
      {opcoes.map((o) => {
        const ativo = o.valor === valor;
        return (
          <button
            key={o.valor}
            type="button"
            title={o.title}
            aria-pressed={ativo}
            onClick={() => onChange(o.valor)}
            className={`inline-flex items-center gap-1.5 rounded-lg transition ${tamanho === 'sm' ? 'px-2.5 py-1 text-[12.5px]' : 'px-3 py-1.5 text-[13px]'} ${
              ativo
                ? 'bg-[var(--cz-accent-bg)] font-medium text-cz-accent-text dark:text-cz-accent'
                : 'text-muted hover:text-foreground'
            }`}
          >
            {o.rotulo}
            {o.contagem != null && (
              <span
                className={`rounded px-1 text-[11px] tabular-nums ${ativo ? 'bg-cz-accent/20' : 'bg-foreground/[0.06] text-muted-foreground'}`}
              >
                {o.contagem.toLocaleString('pt-BR')}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ─── Abas ────────────────────────────────────────────────────────────── */

/**
 * Abas com uma linha de explicação embaixo do rótulo. A explicação é o que
 * diferencia esta peça de um menu: "Templates" e "Automações" pareciam a mesma
 * coisa até cada uma dizer o que faz.
 */
export function Abas<T extends string>({
  abas,
  valor,
  onChange,
}: {
  abas: { valor: T; rotulo: string; icone?: typeof Info; contagem?: number; alerta?: boolean }[];
  valor: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-[var(--card-border)]">
      {abas.map((a) => {
        const ativo = a.valor === valor;
        const Icone = a.icone;
        return (
          <button
            key={a.valor}
            type="button"
            role="tab"
            aria-selected={ativo}
            onClick={() => onChange(a.valor)}
            className={`relative -mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-[13.5px] transition ${
              ativo
                ? 'border-cz-accent font-medium text-foreground'
                : 'border-transparent text-muted hover:text-foreground'
            }`}
          >
            {Icone && <Icone size={15} aria-hidden />}
            {a.rotulo}
            {a.contagem != null && (
              <span
                className={`rounded-md px-1.5 text-[11px] tabular-nums ${
                  a.alerta ? 'bg-cz-warn/15 text-cz-warn' : 'bg-foreground/[0.06] text-muted-foreground'
                }`}
              >
                {a.contagem.toLocaleString('pt-BR')}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ─── Interruptor ─────────────────────────────────────────────────────── */

export function Interruptor({
  ligado,
  onChange,
  rotulo,
  disabled = false,
}: {
  ligado: boolean;
  onChange: (v: boolean) => void;
  rotulo: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligado}
      aria-label={rotulo}
      title={rotulo}
      disabled={disabled}
      onClick={() => onChange(!ligado)}
      className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-50 ${
        ligado ? 'border-cz-ok/40 bg-cz-ok' : 'border-[var(--input-border)] bg-foreground/[0.08]'
      }`}
    >
      <span
        aria-hidden
        className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${ligado ? 'translate-x-[18px]' : 'translate-x-[2px]'}`}
      />
    </button>
  );
}

/* ─── Modal ───────────────────────────────────────────────────────────── */

/**
 * Um modal para o painel inteiro: fecha no Esc e no clique fora (menos quando
 * `travado`, durante uma ação em andamento), trava a rolagem do fundo e põe o
 * foco dentro. Os quatro modais antigos faziam cada um uma parte disso.
 */
export function Modal({
  aberto,
  onFechar,
  titulo,
  descricao,
  children,
  rodape,
  largura = 'max-w-lg',
  travado = false,
}: {
  aberto: boolean;
  onFechar: () => void;
  titulo: React.ReactNode;
  descricao?: React.ReactNode;
  children: React.ReactNode;
  rodape?: React.ReactNode;
  largura?: string;
  travado?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const idTitulo = useId();
  // Em ref, e não nas dependências do efeito: quem chama passa `onFechar`
  // inline, e com ele nas dependências o efeito rodaria a cada render —
  // devolvendo o foco ao primeiro campo a cada tecla digitada.
  const fechar = useRef(onFechar);
  const travadoRef = useRef(travado);
  fechar.current = onFechar;
  travadoRef.current = travado;

  useEffect(() => {
    if (!aberto) return;
    const anterior = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Foco no primeiro campo; sem campo, no próprio painel.
    const primeiro = ref.current?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea, [data-autofocus]');
    (primeiro ?? ref.current)?.focus();
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape' && !travadoRef.current) fechar.current();
    }
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('keydown', esc);
      document.body.style.overflow = overflow;
      anterior?.focus?.();
    };
  }, [aberto]);

  if (!aberto) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        aria-hidden
        onClick={() => !travado && onFechar()}
        className="absolute inset-0 bg-[#030d24]/70 backdrop-blur-sm"
      />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        tabIndex={-1}
        className={`relative flex max-h-[92dvh] w-full ${largura} flex-col overflow-hidden rounded-t-[18px] border border-[var(--card-border)] bg-[var(--card-bg)] shadow-[0_24px_60px_-20px_rgba(3,13,36,0.55)] outline-none sm:rounded-[14px]`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--card-border)] px-5 py-4">
          <div className="min-w-0">
            <h2 id={idTitulo} className="text-[16px] font-medium">
              {titulo}
            </h2>
            {descricao && <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{descricao}</p>}
          </div>
          <button
            type="button"
            onClick={onFechar}
            disabled={travado}
            aria-label="Fechar"
            className="-mr-1 rounded-lg p-1.5 text-muted-foreground transition hover:bg-surface-hover hover:text-foreground disabled:opacity-40"
          >
            <X size={17} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {rodape && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--card-border)] bg-[var(--shell-main)]/50 px-5 py-3">
            {rodape}
          </div>
        )}
      </div>
    </div>
  );
}

/* ─── Tempo relativo ──────────────────────────────────────────────────── */

const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });

/** "há 5 minutos", "ontem", "há 3 dias" — e a data cheia depois de um mês. */
export function haQuanto(iso: string | null | undefined): string {
  if (!iso) return 'nunca';
  const seg = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(seg);
  if (abs < 45) return 'agora há pouco';
  if (abs < 3600) return rtf.format(Math.round(seg / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(seg / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(seg / 86400), 'day');
  return new Date(iso).toLocaleDateString('pt-BR');
}

export const dataHora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : '—';

export const brl = (c: number | null | undefined) =>
  c == null ? '—' : (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/* ─── Tabela ──────────────────────────────────────────────────────────── */

/** Classes da tabela padrão: cabeçalho discreto, linhas com divisória e hover. */
export const tabela = {
  wrap: 'overflow-x-auto',
  table: 'w-full text-left text-sm',
  thead: 'border-b border-[var(--card-border)] bg-[var(--shell-main)]/40 text-[12.5px] text-muted',
  th: 'px-4 py-2.5 font-medium first:pl-5 last:pr-5',
  tr: 'border-t border-[var(--card-border)] first:border-t-0 align-top transition hover:bg-surface-hover/60',
  td: 'px-4 py-3 first:pl-5 last:pr-5',
};

/** Botão pequeno de linha de tabela. */
export const botaoLinha =
  'inline-flex items-center gap-1.5 rounded-lg border border-[var(--card-border)] px-2.5 py-1.5 text-[12.5px] text-muted transition hover:border-[var(--input-border)] hover:bg-surface-hover hover:text-foreground disabled:opacity-50';
