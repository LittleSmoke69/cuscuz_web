'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { shellInput } from '@/lib/shellStyles';
import NovaOferta from '@/components/Integracao/NovaOferta';

/**
 * O que cada oferta do gateway VENDE.
 *
 * Duas colunas e as duas decidem dinheiro: o produto (quem recebe a compra) e
 * o plano (o que o cliente ganha). A atribuição de um evento já aprendia o
 * produto; o plano não tinha onde ser dito, e sem ele a entrega cria a conta e
 * para antes da cota — quem comprou "+2 instâncias" fica com a base.
 *
 * O plano é um select do que o PRODUTO declara, nunca texto livre: `extra2`
 * digitado onde o produto chama `extra-2` só falharia na primeira compra.
 */

interface Oferta {
  id: string;
  gateway: string;
  gateway_nome: string;
  external_offer_id: string | null;
  label: string | null;
  produto: string | null;
  produto_nome: string | null;
  plan_code: string | null;
  origem: string;
  total_eventos: number;
  ultimo_evento_em: string | null;
}

interface Plano {
  code: string;
  name: string;
  extras: number | null;
}

interface Produto {
  slug: string;
  name: string;
  planos: Plano[];
}

const quando = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';

export default function Ofertas() {
  const [ofertas, setOfertas] = useState<Oferta[] | null>(null);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [gateways, setGateways] = useState<{ slug: string; name: string }[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const res = await fetch('/api/admin/integracao/ofertas');
    const json = (await res.json()) as {
      ok: boolean;
      data?: { ofertas: Oferta[]; produtos: Produto[]; gateways: { slug: string; name: string }[] };
      error?: string;
    };
    if (!json.ok || !json.data) {
      setErro(json.error || 'Falha ao carregar as ofertas');
      return;
    }
    setOfertas(json.data.ofertas);
    setProdutos(json.data.produtos);
    setGateways(json.data.gateways);
    setErro(null);
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function salvar(id: string, campo: 'produto' | 'plan_code' | 'label', valor: string) {
    setSalvando(id);
    setErro(null);
    try {
      const res = await fetch('/api/admin/integracao/ofertas', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, [campo]: valor || null }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; data?: { eventos_atribuidos?: number } };
      if (!json.ok) throw new Error(json.error || 'Falha ao salvar');
      if (campo === 'produto' && json.data?.eventos_atribuidos) {
        setAviso(`${json.data.eventos_atribuidos} venda(s) dessa oferta que estavam sem dono foram atribuídas`);
      }
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar');
      await carregar();
    } finally {
      setSalvando(null);
    }
  }

  if (!ofertas) {
    return (
      <section className="rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] p-6 shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none">
        <h2 className="text-xl font-semibold">Ofertas</h2>
        <p className="mt-2 text-sm text-muted-foreground">{erro ?? 'Carregando…'}</p>
      </section>
    );
  }

  const semPlano = ofertas.filter((o) => o.produto && !o.plan_code).length;

  return (
    <section className="rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] p-6 shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Ofertas</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            O que cada oferta vende. Sem plano, a compra cria a conta e não libera a cota.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <NovaOferta
            gateways={gateways}
            produtos={produtos}
            onCriada={(m) => { setAviso(m); void carregar(); }}
          />
          <button
            type="button"
            onClick={() => void carregar()}
            className="flex items-center gap-2 rounded-lg border border-[var(--card-border)] px-3 py-2 text-sm transition hover:bg-surface-hover"
          >
            <RefreshCw className="h-4 w-4" aria-hidden /> Atualizar
          </button>
        </div>
      </div>

      {aviso && <p className="mb-3 rounded-lg border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] p-3 text-sm">{aviso}</p>}
      {erro && <p className="mb-3 text-sm text-cz-danger">{erro}</p>}

      {semPlano > 0 && (
        <p className="mb-3 rounded-lg border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] p-3 text-sm">
          {semPlano} oferta(s) com produto e <strong>sem plano</strong>. A próxima compra vai criar a
          conta e parar antes da cota.
        </p>
      )}

      {ofertas.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhuma oferta ainda. Elas aparecem sozinhas quando o primeiro evento de cada uma chega.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-[var(--card-border)] text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-3 py-3">Oferta</th>
                <th className="px-3 py-3">Gateway</th>
                <th className="px-3 py-3">Produto</th>
                <th className="px-3 py-3">Plano que vende</th>
                <th className="px-3 py-3">Eventos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--card-border)]">
              {ofertas.map((o) => {
                const produto = produtos.find((p) => p.slug === o.produto);
                return (
                  <tr key={o.id} className={salvando === o.id ? 'opacity-60' : undefined}>
                    <td className="px-3 py-3">
                      <code className="text-xs">{o.external_offer_id ?? '—'}</code>
                      <input
                        key={`${o.id}:${o.label ?? ''}`}
                        defaultValue={o.label ?? ''}
                        placeholder="dar um nome"
                        aria-label={`Nome da oferta ${o.external_offer_id ?? o.id}`}
                        onBlur={(e) => {
                          if (e.target.value.trim() !== (o.label ?? '')) void salvar(o.id, 'label', e.target.value.trim());
                        }}
                        className="mt-1 block w-full bg-transparent text-xs text-muted-foreground placeholder:text-muted-foreground/60 focus:outline-none"
                      />
                    </td>
                    <td className="px-3 py-3 text-xs text-muted-foreground">{o.gateway_nome}</td>
                    <td className="px-3 py-3">
                      <select
                        value={o.produto ?? ''}
                        disabled={salvando === o.id}
                        onChange={(e) => void salvar(o.id, 'produto', e.target.value)}
                        aria-label={`Produto da oferta ${o.external_offer_id ?? o.id}`}
                        className={`${shellInput} py-1.5 text-xs`}
                      >
                        <option value="">sem dono</option>
                        {produtos.map((p) => (
                          <option key={p.slug} value={p.slug}>{p.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-3">
                      {!produto ? (
                        <span className="text-xs text-muted-foreground">escolha o produto</span>
                      ) : produto.planos.length === 0 ? (
                        /* O espelho de planos vem do handshake: vazio aqui
                           significa que o produto não declarou nenhum, e não
                           que esta oferta não vende plano. */
                        <span className="text-xs text-muted-foreground">
                          produto sem planos declarados
                        </span>
                      ) : (
                        <select
                          value={o.plan_code ?? ''}
                          disabled={salvando === o.id}
                          onChange={(e) => void salvar(o.id, 'plan_code', e.target.value)}
                          aria-label={`Plano da oferta ${o.external_offer_id ?? o.id}`}
                          className={`${shellInput} py-1.5 text-xs`}
                        >
                          <option value="">nenhum</option>
                          {produto.planos.map((pl) => (
                            <option key={pl.code} value={pl.code}>
                              {pl.name}
                              {pl.extras != null ? ` (+${pl.extras})` : ''}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-muted-foreground">
                      {o.total_eventos}
                      <span className="block">{quando(o.ultimo_evento_em)}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
