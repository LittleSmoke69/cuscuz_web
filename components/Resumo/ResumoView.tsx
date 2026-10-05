'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { shellPanel } from '@/lib/shellStyles';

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

interface Resumo {
  dias: number;
  consolidado: {
    recebido_cents: number;
    reembolsado_cents: number;
    assinantes: number;
    pagamentos: number;
    recusados: number;
  };
  por_produto: PorProduto[];
  serie: { dia: string; recebido_cents: number; pagamentos: number }[];
  eventos: { total: number; sem_dono: number; com_erro: number };
  integracoes: Integracao[];
  historico_desde: string | null;
}

const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (n: number) => n.toLocaleString('pt-BR');

/**
 * Gráfico em barras, SVG puro.
 *
 * Sem biblioteca: são 30 retângulos e um eixo. Trazer uma dependência de
 * gráficos para isto custaria mais no bundle do que o recurso vale.
 */
function Barras({ serie }: { serie: Resumo['serie'] }) {
  const max = Math.max(...serie.map((d) => d.recebido_cents), 1);
  const temDado = serie.some((d) => d.recebido_cents > 0);

  if (!temDado) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        Nenhum pagamento espelhado no período.
      </p>
    );
  }

  return (
    <div className="flex h-32 items-end gap-[2px]" role="img" aria-label="Recebido por dia">
      {serie.map((d) => {
        const altura = Math.max(2, Math.round((d.recebido_cents / max) * 100));
        return (
          <div
            key={d.dia}
            title={`${new Date(`${d.dia}T12:00:00`).toLocaleDateString('pt-BR')} · ${brl(d.recebido_cents)} · ${d.pagamentos} pagamento(s)`}
            style={{ height: `${altura}%` }}
            className="min-w-[3px] flex-1 rounded-t bg-[image:var(--cz-gradient)] transition hover:opacity-80"
          />
        );
      })}
    </div>
  );
}

export default function ResumoView() {
  const [r, setR] = useState<Resumo | null>(null);
  const [dias, setDias] = useState(30);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async (d: number) => {
    const res = await fetch(`/api/admin/resumo?dias=${d}`);
    const json = (await res.json()) as { ok: boolean; data?: Resumo; error?: string };
    if (!json.ok || !json.data) { setErro(json.error || 'Falha ao carregar'); return; }
    setR(json.data);
    setErro(null);
  }, []);

  useEffect(() => { void carregar(dias); }, [carregar, dias]);

  if (erro) return <p className="text-sm text-cz-danger">{erro}</p>;
  if (!r) return <p className="text-sm text-muted-foreground">Carregando…</p>;

  const semDados = r.consolidado.pagamentos === 0 && r.eventos.total === 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg border border-[var(--card-border)] p-1">
          {[7, 30, 90].map((d) => (
            <button key={d} type="button" onClick={() => setDias(d)}
              className={`rounded px-3 py-1.5 text-sm transition ${
                dias === d
                  ? 'bg-[var(--cz-accent-bg)] font-medium text-cz-accent-text dark:text-cz-accent'
                  : 'text-muted hover:text-foreground'
              }`}>
              {d} dias
            </button>
          ))}
        </div>
        <Link href="/painel/faturamento" className="text-sm font-medium underline">
          Ver pagamentos
        </Link>
      </div>

      {semDados && (
        <div className={`${shellPanel} border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)]`}>
          <h2 className="text-sm font-semibold">Ainda não há dados espelhados</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Os números entram pela sincronização e pelos webhooks. Enquanto nada chegou, a tela
            mostra zero de verdade — não uma estimativa.
          </p>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Para encher: aplicar as migrations, cadastrar a chave de cada produto em{' '}
            <Link href="/painel/produtos" className="underline">Produtos</Link>, rodar o handshake e
            a sincronização.
          </p>
        </div>
      )}

      {/* ─── Consolidado ─── */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { r: `Recebido (${r.dias}d)`, v: brl(r.consolidado.recebido_cents), sub: `${num(r.consolidado.pagamentos)} pagamento(s)` },
          { r: 'Assinantes ativos', v: num(r.consolidado.assinantes), sub: 'assinatura viva' },
          { r: `Reembolsos (${r.dias}d)`, v: brl(r.consolidado.reembolsado_cents), sub: `${num(r.consolidado.recusados)} recusa(s)` },
          { r: 'Eventos recebidos', v: num(r.eventos.total), sub: r.eventos.sem_dono > 0 ? `${r.eventos.sem_dono} sem dono` : 'todos atribuídos' },
        ].map((c) => (
          <div key={c.r} className="rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] p-4 shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{c.r}</p>
            <p className="mt-1 text-2xl font-bold">{c.v}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{c.sub}</p>
          </div>
        ))}
      </div>

      {(r.eventos.sem_dono > 0 || r.eventos.com_erro > 0) && (
        <div className="flex items-start gap-3 rounded-lg border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] p-4">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-cz-warn" aria-hidden />
          <p className="text-sm leading-relaxed">
            {r.eventos.sem_dono > 0 && `${r.eventos.sem_dono} evento(s) sem produto identificado. `}
            {r.eventos.com_erro > 0 && `${r.eventos.com_erro} com erro de processamento. `}
            <Link href="/painel/integracao" className="font-medium underline">Resolver em Integração</Link>
          </p>
        </div>
      )}

      {/* ─── Série ─── */}
      <section className={shellPanel}>
        <h2 className="text-sm font-semibold">Recebido por dia</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Dia fechado em America/Sao_Paulo. Dias sem venda aparecem vazios, não são pulados.
        </p>
        <div className="mt-4"><Barras serie={r.serie} /></div>
      </section>

      {/* ─── Por produto ─── */}
      <section className={shellPanel}>
        <h2 className="text-sm font-semibold">Por produto</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-[var(--card-border)] text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Produto</th>
                <th className="px-3 py-2">Clientes</th>
                <th className="px-3 py-2">Assinantes</th>
                <th className="px-3 py-2">Recebido</th>
                <th className="px-3 py-2">Integração</th>
              </tr>
            </thead>
            <tbody>
              {r.por_produto.map((p) => {
                const i = r.integracoes.find((x) => x.slug === p.slug);
                const ativa = i?.saude_ok === true && (i?.contrato ?? 0) >= 1;
                return (
                  <tr key={p.slug} className="border-t border-[var(--card-border)]">
                    <td className="px-3 py-3 font-medium">{p.nome}</td>
                    <td className="px-3 py-3">{num(p.clientes)}</td>
                    <td className="px-3 py-3">{num(p.assinantes)}</td>
                    <td className="px-3 py-3">
                      {brl(p.recebido_cents)}
                      {p.reembolsado_cents > 0 && (
                        <span className="block text-xs text-cz-warn">−{brl(p.reembolsado_cents)}</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <span className="flex items-center gap-1.5 text-xs">
                        {ativa ? (
                          <CheckCircle2 size={14} className="text-cz-ok" aria-hidden />
                        ) : (
                          <XCircle size={14} className="text-muted-foreground" aria-hidden />
                        )}
                        {ativa ? 'ativa' : 'pendente'}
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

      <p className="text-xs leading-relaxed text-muted-foreground">
        Estes números são o que o Cuscuz <strong>espelhou</strong>, não o faturamento total de cada
        produto. Enquanto a sincronização não varrer o histórico, eles são parciais.
        {r.historico_desde
          ? ` Histórico diário desde ${new Date(`${r.historico_desde}T12:00:00`).toLocaleDateString('pt-BR')}.`
          : ' O histórico diário começa no primeiro dia em que o snapshot rodar — antes disso não há número correto a recuperar, porque os produtos sobrescrevem a assinatura a cada mudança de plano.'}
      </p>
    </div>
  );
}
