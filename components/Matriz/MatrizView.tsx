'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { Circle, CircleAlert, CircleCheck, CircleDashed, CircleDot, RefreshCw } from 'lucide-react';
import { shellSecondaryButton } from '@/lib/shellStyles';
import type { Celula, Dimensao, Estado, MatrizSaas, Origem } from '@/lib/matriz/montar';
import { Aviso, Esqueleto, Interruptor, PageHeader, haQuanto } from '@/components/ui/painel';

/**
 * Raio-x dos produtos, lado a lado.
 *
 * A tela é uma tabela de referência — e era só isso: sem dizer o que é, sem
 * resumo e com uma legenda que prometia "a letra ao lado do dado" que nunca
 * era desenhada. Agora cada célula mostra de onde veio o dado, o cabeçalho de
 * cada produto resume quantos itens estão prontos, e um filtro esconde o que
 * já está ok para sobrar só o que pede atenção.
 */

const ESTADO: Record<Estado, { cor: string; icone: typeof Circle; rotulo: string }> = {
  ok: { cor: 'text-cz-ok', icone: CircleCheck, rotulo: 'pronto' },
  parcial: { cor: 'text-cz-warn', icone: CircleDot, rotulo: 'parcial' },
  ausente: { cor: 'text-muted-foreground', icone: CircleDashed, rotulo: 'ausente' },
  alerta: { cor: 'text-cz-danger', icone: CircleAlert, rotulo: 'atenção' },
  neutro: { cor: 'text-foreground', icone: Circle, rotulo: 'informativo' },
};

const ORIGEM: Record<Origem, { letra: string; rotulo: string; titulo: string }> = {
  descoberto: {
    letra: 'D',
    rotulo: 'Descoberto',
    titulo: 'Veio do próprio produto, na última verificação',
  },
  declarado: {
    letra: 'M',
    rotulo: 'Mantido à mão',
    titulo: 'Fato de operação cadastrado no Cuscuz, que nenhuma API revela',
  },
  medido: { letra: 'C', rotulo: 'Contado', titulo: 'Medido nos dados que o próprio Cuscuz guarda' },
};

function CelulaTd({ c }: { c: Celula }) {
  const e = ESTADO[c.estado];
  const Icone = e.icone;
  const o = ORIGEM[c.origem];
  return (
    <td className="border-l border-[var(--card-border)] px-4 py-2.5 align-top">
      <div className="flex items-start gap-2">
        <Icone size={15} aria-hidden className={`mt-0.5 shrink-0 ${e.cor}`} />
        <div className="min-w-0 flex-1">
          <span className={`text-[13px] ${c.estado === 'ausente' ? 'text-muted-foreground' : ''}`}>
            <span className="sr-only">{e.rotulo}: </span>
            {c.valor}
          </span>
          {c.detalhe && <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{c.detalhe}</p>}
        </div>
        <span
          title={`${o.rotulo}: ${o.titulo}`}
          className="mt-0.5 shrink-0 rounded border border-[var(--card-border)] px-1 font-mono text-[10px] leading-4 text-muted-foreground"
        >
          {o.letra}
        </span>
      </div>
    </td>
  );
}

export default function MatrizView() {
  const [matriz, setMatriz] = useState<MatrizSaas | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [recarregando, setRecarregando] = useState(false);
  const [soAtencao, setSoAtencao] = useState(false);

  async function carregar() {
    setRecarregando(true);
    try {
      const res = await fetch('/api/admin/matriz');
      const json = (await res.json()) as { ok: boolean; data?: MatrizSaas; error?: string };
      if (!json.ok || !json.data) throw new Error(json.error || 'Falha ao carregar');
      setMatriz(json.data);
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar');
    } finally {
      setRecarregando(false);
    }
  }

  useEffect(() => {
    void carregar();
  }, []);

  /** Por produto: quantas dimensões estão prontas, parciais e em alerta. */
  const placar = useMemo(() => {
    if (!matriz) return {};
    const out: Record<string, { ok: number; parcial: number; alerta: number; total: number }> = {};
    for (const p of matriz.produtos) {
      const conta = { ok: 0, parcial: 0, alerta: 0, total: 0 };
      for (const d of matriz.dimensoes) {
        const c = d.celulas[p.slug];
        if (!c || c.estado === 'neutro') continue;
        conta.total++;
        if (c.estado === 'ok') conta.ok++;
        else if (c.estado === 'parcial') conta.parcial++;
        else if (c.estado === 'alerta') conta.alerta++;
      }
      out[p.slug] = conta;
    }
    return out;
  }, [matriz]);

  const cabecalho = (
    <PageHeader
      titulo="Matriz de SaaS"
      descricao="O raio-x técnico de todos os produtos lado a lado: o que cada um suporta, como está ligado ao Cuscuz e quanto movimenta. Serve para comparar e achar o que falta."
      acoes={
        <button type="button" onClick={() => void carregar()} disabled={recarregando} className={shellSecondaryButton}>
          <RefreshCw size={14} aria-hidden className={recarregando ? 'animate-spin' : ''} /> {recarregando ? 'Atualizando…' : 'Atualizar'}
        </button>
      }
      ajuda={{
        id: 'matriz',
        passos: [
          { titulo: 'Linhas são características', texto: 'Integração, faturamento, o que o produto sabe fazer e o volume de dados — agrupados por tema.' },
          { titulo: 'Colunas são produtos', texto: 'O topo de cada coluna resume quantos itens estão prontos naquele produto.' },
          {
            titulo: 'O ícone é o estado',
            texto: (
              <>
                <span className="text-cz-ok">pronto</span>, <span className="text-cz-warn">parcial</span>, ausente ou{' '}
                <span className="text-cz-danger">atenção</span>. Ligue “Só o que precisa de atenção” para esconder o resto.
              </>
            ),
          },
          {
            titulo: 'A letra é a origem',
            texto: (
              <>
                <b>D</b> veio do produto, <b>M</b> foi mantido à mão, <b>C</b> foi contado pelo Cuscuz. Só D e C se
                atualizam sozinhos.
              </>
            ),
          },
        ],
      }}
    />
  );

  if (!matriz) {
    return (
      <>
        {cabecalho}
        {erro ? <Aviso tom="danger" titulo="Não foi possível montar a matriz">{erro}</Aviso> : <Esqueleto linhas={6} />}
      </>
    );
  }

  const pedeAtencao = (d: Dimensao) =>
    matriz.produtos.some((p) => {
      const e = d.celulas[p.slug]?.estado;
      return e === 'alerta' || e === 'parcial' || e === 'ausente';
    });
  const dimensoes = soAtencao ? matriz.dimensoes.filter(pedeAtencao) : matriz.dimensoes;
  const grupos = [...new Set(dimensoes.map((d) => d.grupo))];

  return (
    <>
      {cabecalho}

      <div className="space-y-4">
        {erro && <Aviso tom="danger" onFechar={() => setErro(null)}>{erro}</Aviso>}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2.5 text-[13px]">
            <Interruptor ligado={soAtencao} onChange={setSoAtencao} rotulo="Só o que precisa de atenção" />
            Só o que precisa de atenção
            {soAtencao && (
              <span className="text-muted-foreground">
                · {dimensoes.length} de {matriz.dimensoes.length} linhas
              </span>
            )}
          </label>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
            {(['ok', 'parcial', 'ausente', 'alerta'] as Estado[]).map((k) => {
              const E = ESTADO[k];
              const Icone = E.icone;
              return (
                <span key={k} className="flex items-center gap-1">
                  <Icone size={13} aria-hidden className={E.cor} /> {E.rotulo}
                </span>
              );
            })}
            <span className="text-muted-foreground">· gerada {haQuanto(matriz.gerada_em)}</span>
          </div>
        </div>

        <div className="max-h-[calc(100dvh-14rem)] overflow-auto rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none">
          <table className="w-full min-w-[760px] border-separate border-spacing-0 text-left">
            <thead className="sticky top-0 z-20">
              <tr>
                <th className="sticky left-0 z-30 min-w-[230px] border-b border-[var(--card-border)] bg-[var(--card-bg)] px-4 py-3 text-[12.5px] font-medium text-muted">
                  Característica
                </th>
                {matriz.produtos.map((p) => {
                  const pl = placar[p.slug] ?? { ok: 0, parcial: 0, alerta: 0, total: 0 };
                  const pct = pl.total > 0 ? (pl.ok / pl.total) * 100 : 0;
                  return (
                    <th
                      key={p.slug}
                      className="min-w-[200px] border-b border-l border-[var(--card-border)] bg-[var(--card-bg)] px-4 py-3 align-top"
                    >
                      <span className={`block text-[14px] font-medium ${p.ativo ? '' : 'text-muted-foreground'}`}>
                        {p.nome}
                        {!p.ativo && <span className="ml-1.5 text-xs font-normal">(inativo)</span>}
                      </span>
                      <span className="mt-1 block text-xs font-normal text-muted-foreground">
                        {pl.ok} de {pl.total} prontos
                        {pl.alerta > 0 && <span className="text-cz-danger"> · {pl.alerta} atenção</span>}
                      </span>
                      <span aria-hidden className="mt-1.5 block h-1 overflow-hidden rounded-full bg-foreground/[0.07]">
                        <span className="block h-full rounded-full bg-cz-ok" style={{ width: `${pct}%` }} />
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody>
              {grupos.length === 0 && (
                <tr>
                  <td colSpan={matriz.produtos.length + 1} className="px-4 py-12 text-center text-sm text-muted">
                    Nada precisa de atenção. Todos os produtos estão completos.
                  </td>
                </tr>
              )}
              {grupos.map((grupo) => (
                // A chave vai no Fragment, não no <tr> interno: é o elemento
                // mais externo devolvido pelo map, e é por ele que o React
                // reconcilia a lista.
                <Fragment key={grupo}>
                  <tr>
                    <th
                      colSpan={matriz.produtos.length + 1}
                      className="border-b border-t border-[var(--card-border)] bg-[var(--shell-main)] px-4 py-2 text-left text-[11.5px] font-medium uppercase tracking-[0.12em] text-cz-accent-text dark:text-cz-accent"
                    >
                      {grupo}
                    </th>
                  </tr>
                  {dimensoes
                    .filter((d) => d.grupo === grupo)
                    .map((d) => (
                      <tr key={d.chave} className="transition hover:bg-surface-hover/50 [&>td]:border-b [&>td]:border-[var(--card-border)] [&>th]:border-b [&>th]:border-[var(--card-border)]">
                        <th className="sticky left-0 z-10 bg-[var(--card-bg)] px-4 py-2.5 text-left align-top font-normal">
                          <span className="text-[13.5px] font-medium">{d.rotulo}</span>
                          {d.explicacao && (
                            <p className="mt-0.5 max-w-[240px] text-xs leading-snug text-muted-foreground">{d.explicacao}</p>
                          )}
                        </th>
                        {matriz.produtos.map((p) => {
                          const c = d.celulas[p.slug];
                          return c ? (
                            <CelulaTd key={p.slug} c={c} />
                          ) : (
                            <td key={p.slug} className="border-l border-[var(--card-border)] px-4 py-2.5 text-sm text-muted-foreground">
                              —
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
