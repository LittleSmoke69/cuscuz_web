'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  CircleDollarSign,
  Minus,
  QrCode,
  Receipt,
  RefreshCw,
  ShoppingCart,
  TrendingDown,
  TrendingUp,
  Undo2,
  UserMinus,
  XCircle,
  Zap,
} from 'lucide-react';
import { rotuloDoEvento } from '@/lib/email/eventos';
import { PageHeader, Segmentado } from '@/components/ui/painel';

interface PorProduto {
  slug: string;
  nome: string;
  clientes: number;
  assinantes: number;
  recebido_cents: number;
  reembolsado_cents: number;
  pagamentos: number;
  recusados: number;
  ultimo_pagamento_em: string | null;
}

interface Integracao {
  slug: string;
  nome: string;
  contrato: number;
  entrega: string;
  saude_ok: boolean | null;
  verificada_em: string | null;
}

interface Janela {
  recebido_cents: number;
  reembolsado_cents: number;
  pagamentos: number;
  recusados: number;
}

interface Dia {
  dia: string;
  recebido_cents: number;
  pagamentos: number;
}

interface UltimoPagamento {
  id: string;
  pedido: string;
  status: string;
  valor_cents: number | null;
  em: string;
  produto: string | null;
  cliente: string | null;
}

interface ItemAtividade {
  id: string;
  tipo: string | null;
  cliente: string | null;
  valor_cents: number | null;
  em: string;
  produto: string | null;
  problema: 'erro' | 'sem_dono' | null;
}

interface Resumo {
  dias: number;
  consolidado: Janela & { assinantes: number };
  anterior: Janela | null;
  por_produto: PorProduto[];
  serie: Dia[];
  serie_anterior: Dia[];
  eventos: { total: number; sem_dono: number; com_erro: number; ultimo_em: string | null };
  integracoes: Integracao[];
  historico_desde: string | null;
  ultimos_pagamentos: UltimoPagamento[] | null;
  atividade: ItemAtividade[] | null;
}

const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brlCurto = (c: number) =>
  (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const num = (n: number) => n.toLocaleString('pt-BR');
const dataDia = (d: string) => new Date(`${d}T12:00:00`);

const relativo = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
function haQuanto(iso: string): string {
  const seg = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(seg);
  if (abs < 60) return 'agora há pouco';
  if (abs < 3600) return relativo.format(Math.round(seg / 60), 'minute');
  if (abs < 86400) return relativo.format(Math.round(seg / 3600), 'hour');
  if (abs < 86400 * 30) return relativo.format(Math.round(seg / 86400), 'day');
  return new Date(iso).toLocaleDateString('pt-BR');
}

/**
 * Variação contra o período anterior.
 *
 * Três casos que NÃO são porcentagem: sem dado de comparação (null), anterior
 * zerado com atual positivo (seria +∞%) e os dois zerados. Forçar um número em
 * qualquer um deles mostraria uma variação que não aconteceu.
 */
type Variacao =
  | { tipo: 'pct'; valor: number }
  | { tipo: 'novo' }
  | { tipo: 'parado' }
  | { tipo: 'sem' };

function variacao(atual: number, anterior: number | null | undefined): Variacao {
  if (anterior == null) return { tipo: 'sem' };
  if (anterior === 0) return atual > 0 ? { tipo: 'novo' } : { tipo: 'parado' };
  return { tipo: 'pct', valor: ((atual - anterior) / anterior) * 100 };
}

const pct = (v: number) => `${Math.abs(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

/** Rodapé do KPI: seta, porcentagem e a referência. `inverso` = subir é ruim. */
function Delta({ v, inverso = false, rotulo }: { v: Variacao; inverso?: boolean; rotulo: string }) {
  if (v.tipo === 'sem') return <span className="text-muted-foreground">sem comparação disponível</span>;
  if (v.tipo === 'parado') {
    return (
      <span className="flex items-center gap-1 text-muted-foreground">
        <Minus size={13} aria-hidden /> sem movimento nos dois períodos
      </span>
    );
  }
  if (v.tipo === 'novo') {
    return (
      <span className="flex items-center gap-1">
        <ChevronUp size={14} aria-hidden className={inverso ? 'text-cz-danger' : 'text-cz-ok'} />
        <span className={inverso ? 'text-cz-danger' : 'text-cz-ok'}>novo</span>
        <span className="text-muted-foreground">{rotulo}</span>
      </span>
    );
  }
  const subiu = v.valor >= 0;
  const bom = inverso ? !subiu : subiu;
  const cor = Math.abs(v.valor) < 0.05 ? 'text-muted-foreground' : bom ? 'text-cz-ok' : 'text-cz-danger';
  const Seta = subiu ? ChevronUp : ChevronDown;
  return (
    <span className="flex items-center gap-1">
      <Seta size={14} aria-hidden className={cor} />
      <span className={`tabular-nums ${cor}`}>
        <span className="sr-only">{subiu ? 'alta de ' : 'queda de '}</span>
        {pct(v.valor)}
      </span>
      <span className="text-muted-foreground">{rotulo}</span>
    </span>
  );
}

/** O selo ao lado do título dos gráficos, como na referência. */
function Selo({ v }: { v: Variacao }) {
  if (v.tipo !== 'pct') return null;
  const subiu = v.valor >= 0;
  const Icone = subiu ? TrendingUp : TrendingDown;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium tabular-nums ${
        subiu ? 'bg-cz-ok/12 text-cz-ok' : 'bg-cz-danger/12 text-cz-danger'
      }`}
    >
      <Icone size={12} aria-hidden />
      {subiu ? '+' : '−'}
      {pct(v.valor)}
    </span>
  );
}

/** Quais rótulos aparecem no eixo X. Com 90 dias, rotular todo dia vira borrão. */
function indicesDoEixo(n: number): number[] {
  if (n <= 7) return Array.from({ length: n }, (_, i) => i);
  const passo = n <= 30 ? 5 : 15;
  const out: number[] = [];
  for (let i = n - 1; i >= 0; i -= passo) out.unshift(i);
  return out;
}

function rotuloEixo(dia: string, n: number): string {
  const d = dataDia(dia);
  return n <= 7
    ? d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')
    : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function Eixo({ serie }: { serie: Dia[] }) {
  const n = serie.length;
  return (
    <div aria-hidden className="relative mt-2 h-4 text-[11px] text-muted-foreground">
      {indicesDoEixo(n).map((i) => (
        <span
          key={i}
          className="absolute -translate-x-1/2 whitespace-nowrap tabular-nums"
          style={{ left: `${((i + 0.5) / n) * 100}%` }}
        >
          {serie[i] ? rotuloEixo(serie[i].dia, n) : null}
        </span>
      ))}
    </div>
  );
}

/** Linhas-guia horizontais atrás dos gráficos. */
function Grade() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 flex flex-col justify-between">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="border-t border-dashed border-[var(--card-border)]" />
      ))}
    </div>
  );
}

function Dica({ esquerda, baixo, children }: { esquerda: number; baixo: string; children: React.ReactNode }) {
  // Perto das bordas, a dica ancora para dentro em vez de centralizar e
  // vazar para fora do card.
  const ancora = esquerda < 15 ? 'translate-x-0' : esquerda > 85 ? '-translate-x-full' : '-translate-x-1/2';
  return (
    <div
      role="presentation"
      className={`pointer-events-none absolute z-10 ${ancora} whitespace-nowrap rounded-lg border border-[var(--card-border)] bg-[var(--card-bg)] px-2.5 py-1.5 text-xs shadow-[0_12px_30px_-12px_rgba(3,13,36,0.45)]`}
      style={{ left: `${esquerda}%`, bottom: baixo }}
    >
      {children}
    </div>
  );
}

/**
 * Barras de recebido por dia, em DOM puro.
 *
 * Sem biblioteca: são no máximo 90 retângulos e um eixo. Trazer uma
 * dependência de gráficos para isto custaria mais no bundle do que o recurso
 * vale.
 */
function Barras({ serie }: { serie: Dia[] }) {
  const [foco, setFoco] = useState<number | null>(null);
  const max = Math.max(...serie.map((d) => d.recebido_cents), 1);
  const temDado = serie.some((d) => d.recebido_cents > 0);
  const n = serie.length;
  const vao = n <= 7 ? 'gap-3' : n <= 30 ? 'gap-1' : 'gap-px';

  if (!temDado) {
    return (
      <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-[var(--card-border)] text-sm text-muted-foreground">
        Nenhum pagamento espelhado no período.
      </div>
    );
  }

  const d = foco != null ? serie[foco] : null;
  const alturaFoco = d ? Math.max(2, (d.recebido_cents / max) * 100) : 0;

  return (
    <div>
      <div
        className="relative h-56"
        role="img"
        aria-label={`Recebido por dia nos últimos ${n} dias. Maior dia: ${brl(max)}.`}
        onMouseLeave={() => setFoco(null)}
      >
        <Grade />
        <div className={`relative flex h-full items-end ${vao}`}>
          {serie.map((dia, i) => {
            const altura = dia.recebido_cents > 0 ? Math.max(2, (dia.recebido_cents / max) * 100) : 0;
            const ativo = foco === i;
            return (
              <div
                key={dia.dia}
                onMouseEnter={() => setFoco(i)}
                className="relative flex h-full min-w-0 flex-1 items-end"
              >
                <div
                  style={{ height: `${altura}%` }}
                  className={`w-full rounded-t-[3px] border-t-2 transition-colors ${
                    ativo
                      ? 'border-cz-accent bg-gradient-to-b from-cz-accent to-cz-accent/35'
                      : 'border-cz-accent-dark/70 bg-gradient-to-b from-cz-accent/55 to-cz-accent/[0.04] dark:border-cz-accent/60 dark:from-cz-accent/35'
                  }`}
                />
              </div>
            );
          })}
        </div>
        {d && (
          <Dica esquerda={((foco! + 0.5) / n) * 100} baixo={`calc(${alturaFoco}% + 10px)`}>
            <p className="text-muted-foreground">
              {dataDia(d.dia).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' })}
            </p>
            <p className="mt-0.5 flex items-center gap-2">
              <span aria-hidden className="h-2 w-2 rounded-sm bg-cz-accent" />
              <span className="font-mono font-medium tabular-nums">{brl(d.recebido_cents)}</span>
              <span className="text-muted-foreground">· {num(d.pagamentos)} pag.</span>
            </p>
          </Dica>
        )}
      </div>
      <Eixo serie={serie} />
    </div>
  );
}

/**
 * Pagamentos acumulados: período atual contra o anterior, em degraus.
 *
 * Degrau e não curva suave porque o dado é contagem por dia — interpolar entre
 * dois dias desenharia pagamentos fracionados que não existiram.
 */
function Ritmo({ atual, anterior }: { atual: Dia[]; anterior: Dia[] }) {
  const [foco, setFoco] = useState<number | null>(null);
  const n = atual.length;

  const acum = (s: Dia[]) => {
    let t = 0;
    return s.map((d) => (t += d.pagamentos));
  };
  const a = acum(atual);
  const b = anterior.length === n ? acum(anterior) : null;
  const max = Math.max(a[n - 1] ?? 0, b?.[n - 1] ?? 0, 1);

  if ((a[n - 1] ?? 0) === 0 && (b?.[n - 1] ?? 0) === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-[var(--card-border)] text-sm text-muted-foreground">
        Nenhum pagamento nos dois períodos.
      </div>
    );
  }

  // y em 0–100 com 8% de folga em cima: a linha do topo não encosta na borda.
  const y = (v: number) => 100 - (v / max) * 92;
  const degrau = (s: number[]) =>
    s.map((v, i) => `${i === 0 ? `M0,${y(v)}` : `V${y(v)}`} H${i + 1}`).join(' ');

  return (
    <div>
      <div
        className="relative h-56"
        role="img"
        aria-label={`Pagamentos acumulados: ${num(a[n - 1] ?? 0)} nos últimos ${n} dias${b ? ` contra ${num(b[n - 1] ?? 0)} no período anterior` : ''}.`}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setFoco(Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n))));
        }}
        onMouseLeave={() => setFoco(null)}
      >
        <Grade />
        <svg viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          {b && (
            <path
              d={degrau(b)}
              fill="none"
              vectorEffect="non-scaling-stroke"
              strokeWidth={1.75}
              className="stroke-foreground/30"
            />
          )}
          <path
            d={degrau(a)}
            fill="none"
            vectorEffect="non-scaling-stroke"
            strokeWidth={2.25}
            className="stroke-cz-accent-dark dark:stroke-cz-accent"
            style={{ filter: 'drop-shadow(0 0 6px rgba(253, 217, 44, 0.55))' }}
          />
        </svg>
        {foco != null && (
          <>
            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-0 w-px bg-foreground/20"
              style={{ left: `${((foco + 0.5) / n) * 100}%` }}
            />
            <Dica esquerda={((foco + 0.5) / n) * 100} baixo="calc(100% - 4px)">
              <p className="text-muted-foreground">
                Dia {foco + 1} de {n} · {atual[foco] ? dataDia(atual[foco].dia).toLocaleDateString('pt-BR') : ''}
              </p>
              <p className="mt-0.5 flex items-center gap-2">
                <span aria-hidden className="h-2 w-2 rounded-sm bg-cz-accent" />
                Atual <span className="ml-auto font-mono font-medium tabular-nums">{num(a[foco] ?? 0)}</span>
              </p>
              {b && (
                <p className="flex items-center gap-2">
                  <span aria-hidden className="h-2 w-2 rounded-sm bg-foreground/35" />
                  Anterior <span className="ml-auto pl-3 font-mono font-medium tabular-nums">{num(b[foco] ?? 0)}</span>
                </p>
              )}
            </Dica>
          </>
        )}
      </div>
      <Eixo serie={atual} />
    </div>
  );
}

const STATUS: Record<string, { rotulo: string; cor: string }> = {
  paid: { rotulo: 'Pago', cor: 'bg-cz-ok/12 text-cz-ok' },
  refused: { rotulo: 'Recusado', cor: 'bg-cz-danger/12 text-cz-danger' },
  refunded: { rotulo: 'Reembolsado', cor: 'bg-cz-warn/12 text-cz-warn' },
  chargedback: { rotulo: 'Chargeback', cor: 'bg-cz-danger/12 text-cz-danger' },
  scheduled: { rotulo: 'Agendado', cor: 'bg-foreground/[0.06] text-muted' },
};

function iconeDoEvento(tipo: string | null) {
  switch (tipo) {
    case 'purchase_approved':
      return CircleDollarSign;
    case 'subscription_created':
      return BadgeCheck;
    case 'subscription_renewed':
      return RefreshCw;
    case 'purchase_refused':
    case 'subscription_renewal_refused':
      return XCircle;
    case 'refund':
    case 'refund_requested':
    case 'chargeback':
      return Undo2;
    case 'subscription_canceled':
      return UserMinus;
    case 'pix_gerado':
      return QrCode;
    case 'boleto_gerado':
      return Receipt;
    case 'checkout_abandonment':
      return ShoppingCart;
    default:
      return Zap;
  }
}

/* ─── Blocos da grade ──────────────────────────────────────────────────── */

const celula = 'min-w-0 bg-[var(--card-bg)]';

function Cabecalho({ titulo, sub, selo }: { titulo: string; sub: string; selo?: React.ReactNode }) {
  return (
    <div>
      <h2 className="flex flex-wrap items-center gap-2 text-[15px] font-medium">
        {titulo}
        {selo}
      </h2>
      <p className="mt-1 text-[13px] text-muted">{sub}</p>
    </div>
  );
}

function Kpi({ rotulo, valor, rodape }: { rotulo: string; valor: string; rodape: React.ReactNode }) {
  return (
    <div className={`${celula} flex flex-col`}>
      <div className="px-5 pb-5 pt-4">
        <p className="text-[13px] text-muted">{rotulo}</p>
        <p className="mt-3 truncate text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums">{valor}</p>
      </div>
      <div className="mt-auto border-t border-[var(--card-border)] px-5 py-2.5 text-xs">{rodape}</div>
    </div>
  );
}

function Esqueleto() {
  return (
    <div className="overflow-hidden rounded-[14px] border border-[var(--card-border)]">
      <div className="grid animate-pulse grid-cols-1 gap-px bg-[var(--card-border)] sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`${celula} h-[118px] p-5`}>
            <div className="h-3 w-24 rounded bg-foreground/[0.07]" />
            <div className="mt-4 h-7 w-32 rounded bg-foreground/[0.07]" />
          </div>
        ))}
        {[0, 1].map((i) => (
          <div key={i} className={`${celula} h-[360px] p-5 sm:col-span-2`}>
            <div className="h-4 w-36 rounded bg-foreground/[0.07]" />
            <div className="mt-8 h-56 rounded-xl bg-foreground/[0.04]" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ResumoView() {
  const [r, setR] = useState<Resumo | null>(null);
  const [dias, setDias] = useState(30);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async (d: number) => {
    setCarregando(true);
    try {
      const res = await fetch(`/api/admin/resumo?dias=${d}`);
      const json = (await res.json()) as { ok: boolean; data?: Resumo; error?: string };
      if (!json.ok || !json.data) {
        setErro(json.error || 'Falha ao carregar');
        return;
      }
      setR(json.data);
      setErro(null);
    } catch {
      setErro('Não foi possível falar com o servidor.');
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar(dias);
  }, [carregar, dias]);

  const ticket = useMemo(() => {
    if (!r) return null;
    const atual = r.consolidado.pagamentos > 0 ? r.consolidado.recebido_cents / r.consolidado.pagamentos : 0;
    const ant =
      r.anterior && r.anterior.pagamentos > 0 ? r.anterior.recebido_cents / r.anterior.pagamentos : r.anterior ? 0 : null;
    return { atual, ant };
  }, [r]);

  const cabecalho = (
    <PageHeader
      titulo="Visão geral"
      descricao="Como está o caixa e a operação de todos os produtos, agora. Os números são de produção e se comparam com o período anterior de mesmo tamanho."
      acoes={
        <>
          <Segmentado
            rotulo="Período"
            valor={String(dias)}
            onChange={(v) => setDias(Number(v))}
            opcoes={[7, 30, 90].map((d) => ({ valor: String(d), rotulo: `${d} dias` }))}
          />
          <Link
            href="/painel/faturamento"
            className="hidden items-center gap-1.5 rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] px-3.5 py-2 text-[13px] text-muted transition hover:text-foreground sm:inline-flex"
          >
            Pagamentos <ArrowRight size={14} aria-hidden />
          </Link>
        </>
      }
    />
  );

  if (erro && !r) {
    return (
      <>
        {cabecalho}
        <div className="rounded-[14px] border border-cz-danger/30 bg-cz-danger/5 p-5 text-sm">
          <p className="text-cz-danger">{erro}</p>
          <button type="button" onClick={() => void carregar(dias)} className="mt-3 text-[13px] font-medium underline">
            Tentar de novo
          </button>
        </div>
      </>
    );
  }

  if (!r || !ticket) {
    return (
      <>
        {cabecalho}
        <Esqueleto />
      </>
    );
  }

  const c = r.consolidado;
  const ant = r.anterior;
  const refAnterior = `vs. ${r.dias} dias anteriores`;
  const semDados = c.pagamentos === 0 && r.eventos.total === 0;

  const falhas = r.integracoes.filter((i) => i.saude_ok === false);
  const nuncaVerificadas = r.integracoes.filter((i) => i.saude_ok === null);
  const pendencias = [
    ...(r.eventos.sem_dono > 0
      ? [{ texto: `${num(r.eventos.sem_dono)} evento(s) sem produto identificado`, href: '/painel/integracao' }]
      : []),
    ...(r.eventos.com_erro > 0
      ? [{ texto: `${num(r.eventos.com_erro)} evento(s) com erro de processamento`, href: '/painel/integracao' }]
      : []),
    ...falhas.map((i) => ({ texto: `${i.nome}: última verificação falhou`, href: '/painel/produtos' })),
  ];

  const pagamentos = r.ultimos_pagamentos?.slice(0, 5) ?? null;

  return (
    <>
      {cabecalho}

      {semDados && (
        <div className="mb-4 rounded-[14px] border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] p-5">
          <h2 className="text-sm font-semibold">Ainda não há dados espelhados</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Os números entram pela sincronização e pelos webhooks. Enquanto nada chegou, a tela mostra zero de
            verdade — não uma estimativa. Para encher: aplicar as migrations, cadastrar a chave de cada produto em{' '}
            <Link href="/painel/produtos" className="underline">Produtos</Link>, rodar o handshake e a sincronização.
          </p>
        </div>
      )}

      {/*
        A grade inteira é UM bloco com divisórias de 1px, não cartões soltos: o
        `gap-px` sobre fundo da cor da borda desenha as linhas compartilhadas.
        Toda linha da grade fecha as quatro colunas — se sobrasse um buraco, o
        fundo apareceria como um retângulo cinza.
      */}
      <div
        className={`overflow-hidden rounded-[14px] border border-[var(--card-border)] shadow-[0_1px_2px_rgba(3,13,36,0.06)] transition-opacity dark:shadow-none ${
          carregando ? 'opacity-60' : ''
        }`}
        aria-busy={carregando}
      >
        <div className="grid grid-cols-1 gap-px bg-[var(--card-border)] sm:grid-cols-2 xl:grid-cols-4">
          {/* ─── KPIs ─── */}
          <Kpi
            rotulo={`Recebido · ${r.dias} dias`}
            valor={brl(c.recebido_cents)}
            rodape={<Delta v={variacao(c.recebido_cents, ant?.recebido_cents)} rotulo={refAnterior} />}
          />
          <Kpi
            rotulo="Pagamentos aprovados"
            valor={num(c.pagamentos)}
            rodape={<Delta v={variacao(c.pagamentos, ant?.pagamentos)} rotulo={refAnterior} />}
          />
          <Kpi
            rotulo="Assinantes ativos"
            valor={num(c.assinantes)}
            rodape={
              <span className="text-muted-foreground">
                assinatura viva em {num(r.por_produto.filter((p) => p.assinantes > 0).length)} produto(s)
              </span>
            }
          />
          <Kpi
            rotulo={`Reembolsos · ${r.dias} dias`}
            valor={brl(c.reembolsado_cents)}
            rodape={<Delta v={variacao(c.reembolsado_cents, ant?.reembolsado_cents)} inverso rotulo={refAnterior} />}
          />

          {/* ─── Gráficos ─── */}
          <section className={`${celula} p-5 sm:col-span-2`}>
            <Cabecalho
              titulo="Recebido por dia"
              selo={<Selo v={variacao(c.recebido_cents, ant?.recebido_cents)} />}
              sub={`Ticket médio ${brl(ticket.atual)} · dia fechado em America/Sao_Paulo.`}
            />
            <div className="mt-6">
              <Barras serie={r.serie} />
            </div>
          </section>

          <section className={`${celula} p-5 sm:col-span-2`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <Cabecalho
                titulo="Ritmo de aprovações"
                selo={<Selo v={variacao(c.pagamentos, ant?.pagamentos)} />}
                sub={`Pagamentos acumulados, contra os ${r.dias} dias anteriores.`}
              />
              <div className="flex items-center gap-3 text-[11.5px] text-muted">
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="h-0.5 w-3 rounded bg-cz-accent" /> Atual
                </span>
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="h-0.5 w-3 rounded bg-foreground/35" /> Anterior
                </span>
              </div>
            </div>
            <div className="mt-6">
              <Ritmo atual={r.serie} anterior={r.serie_anterior} />
            </div>
          </section>

          {/* ─── Últimos pagamentos ─── */}
          <section className={`${celula} flex flex-col sm:col-span-2`}>
            <div className="p-5">
              <Cabecalho titulo="Últimos pagamentos" sub="Pedidos mais recentes espelhados, de todos os produtos." />
            </div>
            {pagamentos === null ? (
              <p className="border-t border-[var(--card-border)] px-5 py-10 text-center text-sm text-muted-foreground">
                Seu perfil não vê pagamentos individuais.
              </p>
            ) : pagamentos.length === 0 ? (
              <p className="border-t border-[var(--card-border)] px-5 py-10 text-center text-sm text-muted-foreground">
                Nenhum pagamento espelhado ainda.
              </p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] text-left text-sm">
                    <thead className="border-y border-[var(--card-border)] text-[13px] text-muted">
                      <tr>
                        <th className="px-5 py-2.5 font-medium">Cliente</th>
                        <th className="hidden px-3 py-2.5 font-medium md:table-cell">Pedido</th>
                        <th className="px-3 py-2.5 font-medium">Status</th>
                        <th className="px-5 py-2.5 text-right font-medium">Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagamentos.map((p, i) => {
                        const st = STATUS[p.status] ?? { rotulo: p.status, cor: 'bg-foreground/[0.06] text-muted' };
                        // A última linha esmaece, como na referência: sinaliza que
                        // a lista continua em Faturamento.
                        const ultima = i === pagamentos.length - 1 && pagamentos.length >= 5;
                        return (
                          <tr
                            key={p.id}
                            className={`border-t border-[var(--card-border)] first:border-t-0 ${ultima ? 'opacity-45' : ''}`}
                          >
                            <td className="px-5 py-3">
                              <p className="truncate font-medium">{p.cliente ?? '—'}</p>
                              <p className="truncate text-xs text-muted-foreground">
                                {p.produto ?? 'produto?'} · {haQuanto(p.em)}
                              </p>
                            </td>
                            <td className="hidden px-3 py-3 font-mono text-xs text-muted md:table-cell">
                              #{p.pedido.length > 12 ? `${p.pedido.slice(0, 12)}…` : p.pedido}
                            </td>
                            <td className="px-3 py-3">
                              <span className={`inline-flex rounded-md px-1.5 py-0.5 text-[11.5px] font-medium ${st.cor}`}>
                                {st.rotulo}
                              </span>
                            </td>
                            <td className="px-5 py-3 text-right font-medium tabular-nums">
                              {p.valor_cents != null ? brl(p.valor_cents) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Link
                  href="/painel/faturamento"
                  className="mt-auto flex items-center justify-center gap-1.5 border-t border-[var(--card-border)] py-3 text-[13px] font-medium transition hover:bg-surface-hover"
                >
                  Ver todos <ArrowRight size={14} aria-hidden />
                </Link>
              </>
            )}
          </section>

          {/* ─── Saúde ─── */}
          <section className={`${celula} flex flex-col`}>
            <div className="border-b border-[var(--card-border)] p-5">
              <Cabecalho
                titulo="Saúde da operação"
                sub={
                  pendencias.length > 0
                    ? `${pendencias.length} ponto(s) pedem atenção.`
                    : 'Nada urgente pede sua atenção.'
                }
              />
            </div>
            {pendencias.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center px-5 py-8 text-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--card-border)] bg-cz-ok/10 text-cz-ok">
                  <CircleCheck size={18} aria-hidden />
                </span>
                <p className="mt-4 text-sm font-medium">Tudo em dia.</p>
                <p className="mt-1.5 max-w-[220px] text-[13px] leading-relaxed text-muted">
                  Integrações respondendo e nenhum evento parado na fila.
                </p>
                {r.eventos.ultimo_em && (
                  <p className="mt-3 text-xs text-muted-foreground">Último evento {haQuanto(r.eventos.ultimo_em)}</p>
                )}
                <Link href="/painel/integracao" className="mt-5 inline-flex items-center gap-1.5 text-[13px] font-medium">
                  Ver integrações <ArrowRight size={14} aria-hidden />
                </Link>
              </div>
            ) : (
              <ul className="flex-1">
                {pendencias.map((p) => (
                  <li key={p.texto} className="border-b border-[var(--card-border)] last:border-b-0">
                    <Link href={p.href} className="flex items-start gap-3 px-5 py-3.5 transition hover:bg-surface-hover">
                      <AlertTriangle size={16} aria-hidden className="mt-0.5 shrink-0 text-cz-warn" />
                      <span className="flex-1 text-[13px] leading-snug">{p.texto}</span>
                      <ArrowRight size={14} aria-hidden className="mt-0.5 shrink-0 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {nuncaVerificadas.length > 0 && (
              <p className="border-t border-[var(--card-border)] px-5 py-3 text-xs text-muted-foreground">
                {nuncaVerificadas.length} integração(ões) ainda sem verificação:{' '}
                {nuncaVerificadas.map((i) => i.nome).join(', ')}.
              </p>
            )}
          </section>

          {/* ─── Atividade ─── */}
          <section className={`${celula} flex flex-col`}>
            <div className="border-b border-[var(--card-border)] p-5">
              <Cabecalho titulo="Atividade" sub="Últimos eventos recebidos dos gateways." />
            </div>
            {r.atividade === null ? (
              <p className="px-5 py-10 text-center text-sm text-muted-foreground">Seu perfil não vê eventos de cobrança.</p>
            ) : r.atividade.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-muted-foreground">Nenhum evento recebido ainda.</p>
            ) : (
              <ul>
                {r.atividade.slice(0, 5).map((e) => {
                  const Icone = iconeDoEvento(e.tipo);
                  return (
                    <li key={e.id} className="flex items-start gap-3 border-b border-[var(--card-border)] px-5 py-3 last:border-b-0">
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--card-border)] text-muted">
                        <Icone size={15} aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 truncate text-[13px] font-medium">
                          <span className="truncate">
                            {e.tipo ? rotuloDoEvento(e.tipo) : 'Evento sem tipo'}
                            {e.valor_cents != null && e.valor_cents > 0 && (
                              <span className="font-normal text-muted"> · {brlCurto(e.valor_cents)}</span>
                            )}
                          </span>
                          {e.problema && (
                            <span
                              title={e.problema === 'erro' ? 'Erro de processamento' : 'Sem produto identificado'}
                              className="shrink-0 rounded bg-cz-warn/12 px-1 text-[10.5px] font-medium text-cz-warn"
                            >
                              {e.problema === 'erro' ? 'erro' : 'sem dono'}
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {[e.cliente, e.produto, haQuanto(e.em)].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* ─── Por produto ─── */}
          <section className={`${celula} sm:col-span-2 xl:col-span-4`}>
            <div className="p-5">
              <Cabecalho titulo="Por produto" sub={`Clientes, assinaturas e recebido nos últimos ${r.dias} dias.`} />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-y border-[var(--card-border)] text-[13px] text-muted">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Produto</th>
                    <th className="px-3 py-2.5 text-right font-medium">Clientes</th>
                    <th className="px-3 py-2.5 text-right font-medium">Assinantes</th>
                    <th className="px-3 py-2.5 text-right font-medium">Pagamentos</th>
                    <th className="px-3 py-2.5 text-right font-medium">Recebido</th>
                    <th className="px-5 py-2.5 font-medium">Integração</th>
                  </tr>
                </thead>
                <tbody>
                  {r.por_produto.map((p) => {
                    const i = r.integracoes.find((x) => x.slug === p.slug);
                    const ativa = i?.saude_ok === true && (i?.contrato ?? 0) >= 1;
                    const falhou = i?.saude_ok === false;
                    const parte = c.recebido_cents > 0 ? (p.recebido_cents / c.recebido_cents) * 100 : 0;
                    return (
                      <tr key={p.slug} className="border-t border-[var(--card-border)] first:border-t-0">
                        <td className="px-5 py-3 font-medium">{p.nome}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{num(p.clientes)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{num(p.assinantes)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {num(p.pagamentos)}
                          {p.recusados > 0 && (
                            <span className="block text-xs text-muted-foreground">{num(p.recusados)} recusa(s)</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <span className="font-medium tabular-nums">{brl(p.recebido_cents)}</span>
                          {p.reembolsado_cents > 0 && (
                            <span className="block text-xs text-cz-warn tabular-nums">−{brl(p.reembolsado_cents)}</span>
                          )}
                          {/* Participação no total: uma régua fina basta para
                              ver quem carrega o caixa sem precisar somar. */}
                          <span aria-hidden className="mt-1.5 ml-auto block h-1 w-24 overflow-hidden rounded-full bg-foreground/[0.07]">
                            <span className="block h-full rounded-full bg-cz-accent" style={{ width: `${parte}%` }} />
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <span className="flex items-center gap-2 text-xs">
                            <span
                              aria-hidden
                              className={`h-2 w-2 rounded-full ${ativa ? 'bg-cz-ok' : falhou ? 'bg-cz-danger' : 'bg-foreground/25'}`}
                            />
                            {ativa ? 'ativa' : falhou ? 'falhou' : 'pendente'}
                            <span className="text-muted-foreground">· {i?.entrega ?? '—'}</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>

      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
        Estes números são o que o Cuscuz <strong>espelhou</strong>, não o faturamento total de cada produto. Enquanto a
        sincronização não varrer o histórico, eles são parciais.
        {r.historico_desde
          ? ` Histórico diário desde ${dataDia(r.historico_desde).toLocaleDateString('pt-BR')}.`
          : ' O histórico diário começa no primeiro dia em que o snapshot rodar — antes disso não há número correto a recuperar, porque os produtos sobrescrevem a assinatura a cada mudança de plano.'}
      </p>
    </>
  );
}
