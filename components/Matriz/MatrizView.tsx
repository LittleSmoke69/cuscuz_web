'use client';

import { Fragment, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { shellPanel, shellSecondaryButton } from '@/lib/shellStyles';
import type { Celula, Dimensao, Estado, MatrizSaas, Origem } from '@/lib/matriz/montar';

const ESTADO: Record<Estado, string> = {
  ok: 'text-cz-ok',
  parcial: 'text-cz-warn',
  ausente: 'text-muted-foreground',
  alerta: 'text-cz-danger',
  neutro: 'text-foreground',
};

const MARCA: Record<Estado, string> = {
  ok: '●',
  parcial: '◐',
  ausente: '○',
  alerta: '▲',
  neutro: '·',
};

const ORIGEM: Record<Origem, { rotulo: string; titulo: string }> = {
  descoberto: {
    rotulo: 'D',
    titulo: 'Descoberto: veio do /health do produto na última sondagem',
  },
  declarado: {
    rotulo: 'M',
    titulo: 'Declarado: fato de operação mantido à mão, que nenhuma API revela',
  },
  medido: { rotulo: 'C', titulo: 'Contado: medido no armazém do próprio Cuscuz' },
};

function Celula({ c }: { c: Celula }) {
  return (
    <td className="border-l border-[var(--card-border)] px-4 py-2.5 align-top">
      <div className="flex items-start gap-1.5">
        <span className={`${ESTADO[c.estado]} shrink-0 leading-5`} aria-hidden>
          {MARCA[c.estado]}
        </span>
        <div className="min-w-0">
          <span className={`text-sm ${ESTADO[c.estado]}`}>{c.valor}</span>
          {c.detalhe && (
            <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{c.detalhe}</p>
          )}
        </div>
      </div>
    </td>
  );
}

export default function MatrizView() {
  const [matriz, setMatriz] = useState<MatrizSaas | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [recarregando, setRecarregando] = useState(false);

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

  if (erro) return <p className="text-sm text-cz-danger">{erro}</p>;
  if (!matriz) return <p className="text-sm text-muted-foreground">Carregando…</p>;

  const grupos = [...new Set(matriz.dimensoes.map((d) => d.grupo))];

  return (
    <div className="space-y-5">
      <div className={`${shellPanel} flex flex-wrap items-center justify-between gap-3`}>
        <p className="text-sm leading-relaxed text-muted">
          Cada linha é uma dimensão do sistema; cada coluna, um produto. A letra ao lado do grupo
          diz <strong>de onde o dado veio</strong> — descoberto no handshake, declarado à mão, ou
          contado aqui.
        </p>
        <button type="button" onClick={carregar} disabled={recarregando} className={shellSecondaryButton}>
          <RefreshCw size={14} aria-hidden /> {recarregando ? 'Atualizando…' : 'Atualizar'}
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)]">
        <table className="w-full min-w-[720px] border-collapse text-left">
          <thead>
            <tr className="border-b border-[var(--card-border)]">
              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Dimensão
              </th>
              {matriz.produtos.map((p) => (
                <th
                  key={p.slug}
                  className="border-l border-[var(--card-border)] px-4 py-3 text-sm font-semibold"
                >
                  {p.nome}
                  <span className="block text-xs font-normal text-muted-foreground">{p.slug}</span>
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {grupos.map((grupo) => (
              // A chave vai no Fragment, não no <tr> interno: é o elemento
              // mais externo devolvido pelo map, e é por ele que o React
              // reconcilia a lista.
              <Fragment key={grupo}>
                <tr className="bg-surface-hover">
                  <th
                    colSpan={matriz.produtos.length + 1}
                    className="px-4 py-2 text-left text-xs font-semibold uppercase tracking-wider text-cz-accent-text dark:text-cz-accent"
                  >
                    {grupo}
                  </th>
                </tr>
                {matriz.dimensoes
                  .filter((d: Dimensao) => d.grupo === grupo)
                  .map((d) => (
                    <tr key={d.chave} className="border-t border-[var(--card-border)]">
                      <th className="px-4 py-2.5 align-top text-left">
                        <span className="text-sm font-medium">{d.rotulo}</span>
                        {d.explicacao && (
                          <p className="mt-0.5 max-w-[220px] text-xs leading-snug text-muted-foreground">
                            {d.explicacao}
                          </p>
                        )}
                      </th>
                      {matriz.produtos.map((p) => {
                        const c = d.celulas[p.slug];
                        return c ? (
                          <Celula key={p.slug} c={c} />
                        ) : (
                          <td
                            key={p.slug}
                            className="border-l border-[var(--card-border)] px-4 py-2.5 text-sm text-muted-foreground"
                          >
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

      <div className={shellPanel}>
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Legenda
        </p>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <span><span className="text-cz-ok">●</span> pronto</span>
          <span><span className="text-cz-warn">◐</span> parcial</span>
          <span><span className="text-muted-foreground">○</span> ausente</span>
          <span><span className="text-cz-danger">▲</span> atenção</span>
        </div>
        <div className="mt-3 space-y-1 text-xs text-muted-foreground">
          {(Object.keys(ORIGEM) as Origem[]).map((o) => (
            <p key={o}>
              <strong>{ORIGEM[o].rotulo}</strong> — {ORIGEM[o].titulo}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
