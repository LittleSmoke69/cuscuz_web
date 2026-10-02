'use client';

import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Plus, Search, UserCog } from 'lucide-react';
import { shellInput, shellLabel, shellPanel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';

interface Tag {
  produto: string;
  nome: string;
  plano: string | null;
  ativo: boolean;
  vencida: boolean;
  period_end: string | null;
  external_user_id: string | null;
}

interface Cliente {
  id: string;
  email: string;
  nome: string | null;
  telefone: string | null;
  criado_em: string;
  tags: Tag[];
  tem_assinatura_ativa: boolean;
}

interface Plano {
  code: string;
  name: string;
  extras: number | null;
}

interface Produto {
  slug: string;
  name: string;
  capabilities_json: string[] | null;
  planos: Plano[];
}

type Acao = 'senha' | 'plano' | 'criar';

const data = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';

export default function ClientesView() {
  const [clientes, setClientes] = useState<Cliente[] | null>(null);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [vePii, setVePii] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const [q, setQ] = useState('');
  const [produto, setProduto] = useState('');
  const [sem, setSem] = useState('');
  const [situacao, setSituacao] = useState('');

  const [aberto, setAberto] = useState<Cliente | null>(null);
  const [acao, setAcao] = useState<Acao>('senha');
  const [alvo, setAlvo] = useState('');
  const [plano, setPlano] = useState('');
  const [validade, setValidade] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [senhaGerada, setSenhaGerada] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const p = new URLSearchParams();
    if (q.trim()) p.set('q', q.trim());
    if (produto) p.set('produto', produto);
    if (sem) p.set('sem', sem);
    if (situacao) p.set('situacao', situacao);

    const res = await fetch(`/api/admin/clientes?${p}`);
    const json = (await res.json()) as {
      ok: boolean;
      data?: { clientes: Cliente[]; produtos: Produto[]; ve_pii: boolean };
      error?: string;
    };
    if (!json.ok || !json.data) { setErro(json.error || 'Falha ao carregar'); return; }
    setClientes(json.data.clientes);
    setProdutos(json.data.produtos);
    setVePii(json.data.ve_pii);
    setErro(null);
  }, [q, produto, sem, situacao]);

  useEffect(() => {
    const t = setTimeout(() => void carregar(), 300); // espera parar de digitar
    return () => clearTimeout(t);
  }, [carregar]);

  function podeNoProduto(slug: string, cap: string): boolean {
    const p = produtos.find((x) => x.slug === slug);
    return Array.isArray(p?.capabilities_json) && p.capabilities_json.includes(cap);
  }

  /*
   * Dois contratos de plano: `change_plan` troca e estende a assinatura,
   * `activate_plan` soma o pacote comprado à cota. O botão olhava só o
   * primeiro, e por isso o ZapFlows — que tem o segundo — nunca o mostrava.
   */
  const trocaPlano = (slug: string) => podeNoProduto(slug, 'account.change_plan');
  const mexeNoPlano = (slug: string) => trocaPlano(slug) || podeNoProduto(slug, 'account.activate_plan');
  const planosDe = (slug: string) => produtos.find((x) => x.slug === slug)?.planos ?? [];

  function abrir(c: Cliente, a: Acao) {
    setAberto(c);
    setAcao(a);
    setSenhaGerada(null);
    setAviso(null);
    setErro(null);
    setPlano('');
    setValidade('');
    setAlvo(a === 'criar' ? (produtos.find((p) => !c.tags.some((t) => t.produto === p.slug))?.slug ?? '') : (c.tags[0]?.produto ?? ''));
  }

  async function executar(e: React.FormEvent) {
    e.preventDefault();
    if (!aberto || !alvo) return;
    setOcupado(true);
    setErro(null);
    try {
      const res = await fetch(`/api/admin/clientes/${aberto.id}/acoes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          acao,
          produto: alvo,
          ...(acao !== 'senha' && plano ? { plan_slug: plano } : {}),
          ...(acao !== 'senha' && validade ? { period_end: new Date(validade).toISOString() } : {}),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { senha: string | null; aviso?: string };
        error?: string;
      };
      if (!json.ok) throw new Error(json.error || 'Falha na ação');

      // O aviso é o caso "conta criada, plano falhou": fechar calado deixaria
      // o operador achando que o cliente saiu liberado.
      setAviso(json.data?.aviso ?? null);

      if (json.data?.senha) setSenhaGerada(json.data.senha);
      else if (!json.data?.aviso) setAberto(null);
      await carregar();
    } catch (e2) {
      setErro(e2 instanceof Error ? e2.message : 'Falha na ação');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* ─── Filtros ─── */}
      <section className={`${shellPanel} grid gap-3 sm:grid-cols-2 lg:grid-cols-4`}>
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome ou e-mail"
            aria-label="Buscar" className={`${shellInput} pl-9`} />
        </div>
        <select value={produto} onChange={(e) => setProduto(e.target.value)} aria-label="Tem conta em" className={shellInput}>
          <option value="">Tem conta em… (qualquer)</option>
          {produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
        </select>
        <select value={sem} onChange={(e) => setSem(e.target.value)} aria-label="Ainda não tem" className={shellInput}>
          <option value="">Ainda NÃO tem… (qualquer)</option>
          {produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
        </select>
        <select value={situacao} onChange={(e) => setSituacao(e.target.value)} aria-label="Situação" className={shellInput}>
          <option value="">Qualquer situação</option>
          <option value="ativo">Com assinatura ativa</option>
          <option value="inativo">Sem assinatura ativa</option>
          <option value="sem_assinatura">Nunca assinou</option>
        </select>
      </section>

      {(produto || sem || situacao) && (
        <p className="text-xs text-muted-foreground">
          {sem && `Mostrando quem é cliente e ainda não tem ${produtos.find((p) => p.slug === sem)?.name ?? sem} — é a lista de venda cruzada. `}
          {clientes && `${clientes.length} cliente(s).`}
        </p>
      )}

      {erro && !aberto && <p className="text-sm text-cz-danger">{erro}</p>}

      {!vePii && (
        <p className="text-xs text-muted-foreground">
          E-mails aparecem mascarados no seu perfil.
        </p>
      )}

      {/* ─── Lista ─── */}
      {!clientes ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : clientes.length === 0 ? (
        <div className={shellPanel}>
          <p className="text-sm text-muted">
            Nenhum cliente com esses filtros. Se a lista está vazia por completo, rode a
            sincronização — os usuários dos SaaS entram por lá.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)]">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-[var(--card-border)] text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Cliente</th>
                <th className="px-4 py-3">Onde tem conta</th>
                <th className="px-4 py-3">Ações</th>
              </tr>
            </thead>
            <tbody>
              {clientes.map((c) => (
                <tr key={c.id} className="border-t border-[var(--card-border)] align-top">
                  <td className="px-4 py-3">
                    <span className="font-medium">{c.nome || '—'}</span>
                    <span className="block text-xs text-muted-foreground">{c.email}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {c.tags.length === 0 && <span className="text-xs text-muted-foreground">nenhuma</span>}
                      {c.tags.map((t) => (
                        <span
                          key={t.produto}
                          title={`${t.plano ?? 'sem plano'}${t.period_end ? ` · até ${data(t.period_end)}` : ''}`}
                          className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ${
                            t.ativo
                              ? 'bg-[var(--cz-accent-bg)] text-cz-accent-text dark:text-cz-accent'
                              : t.vencida
                                ? 'bg-surface-hover text-cz-warn'
                                : 'bg-surface-hover text-muted-foreground'
                          }`}
                        >
                          {t.nome}
                          {t.plano && ` · ${t.plano}`}
                          {t.vencida && ' · vencido'}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {c.tags.length > 0 && (
                        <button type="button" onClick={() => abrir(c, 'senha')}
                          className="rounded-lg border border-[var(--card-border)] px-2.5 py-1.5 text-xs transition hover:bg-surface-hover">
                          <KeyRound size={12} className="mr-1 inline" aria-hidden /> Senha
                        </button>
                      )}
                      {c.tags.some((t) => mexeNoPlano(t.produto)) && (
                        <button type="button" onClick={() => abrir(c, 'plano')}
                          className="rounded-lg border border-[var(--card-border)] px-2.5 py-1.5 text-xs transition hover:bg-surface-hover">
                          <UserCog size={12} className="mr-1 inline" aria-hidden /> Plano
                        </button>
                      )}
                      {produtos.some((p) => !c.tags.some((t) => t.produto === p.slug)) && (
                        <button type="button" onClick={() => abrir(c, 'criar')}
                          className="rounded-lg border border-[var(--card-border)] px-2.5 py-1.5 text-xs transition hover:bg-surface-hover">
                          <Plus size={12} className="mr-1 inline" aria-hidden /> Dar acesso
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

      {/* ─── Ação ─── */}
      {aberto && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          onClick={() => !ocupado && setAberto(null)} role="presentation">
          <div className="w-full max-w-md rounded-lg border border-[var(--card-border)] bg-[var(--card-bg)] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h2 className="text-lg font-semibold">
              {acao === 'senha' ? 'Trocar senha' : acao === 'plano' ? 'Trocar plano' : 'Dar acesso'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{aberto.nome || aberto.email}</p>

            {senhaGerada ? (
              <div className="mt-5 space-y-4">
                {aviso && <p className="text-sm text-cz-warn">{aviso}</p>}
                <p className="text-sm leading-relaxed text-muted">
                  Senha definida. Ela aparece <strong>uma única vez</strong> — não fica guardada em
                  lugar nenhum em texto.
                </p>
                <code className="block rounded-lg bg-surface-hover px-3 py-3 text-center font-mono text-lg">
                  {senhaGerada}
                </code>
                <button type="button" onClick={() => { setSenhaGerada(null); setAberto(null); }}
                  className={`${shellPrimaryButton} w-full`}>
                  Copiei, fechar
                </button>
              </div>
            ) : (
              <form onSubmit={executar} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="alvo" className={shellLabel}>Produto</label>
                  <select id="alvo" value={alvo} onChange={(e) => setAlvo(e.target.value)} required className={shellInput}>
                    <option value="">Escolha…</option>
                    {(acao === 'criar'
                      ? produtos.filter((p) => !aberto.tags.some((t) => t.produto === p.slug))
                      : produtos.filter((p) => aberto.tags.some((t) => t.produto === p.slug))
                    ).map((p) => (
                      <option key={p.slug} value={p.slug}>{p.name}</option>
                    ))}
                  </select>
                </div>

                {acao !== 'senha' && alvo && mexeNoPlano(alvo) && (
                  <>
                    <div>
                      <label htmlFor="plano" className={shellLabel}>
                        Plano {acao === 'criar' && <span className="normal-case">(opcional)</span>}
                      </label>
                      {planosDe(alvo).length > 0 ? (
                        <select id="plano" value={plano} onChange={(e) => setPlano(e.target.value)}
                          className={shellInput}>
                          <option value="">{acao === 'criar' ? 'sem plano' : 'escolha…'}</option>
                          {planosDe(alvo).map((pl) => (
                            <option key={pl.code} value={pl.code}>
                              {pl.name}{pl.extras != null ? ` (+${pl.extras} instância${pl.extras === 1 ? '' : 's'})` : ''}
                            </option>
                          ))}
                        </select>
                      ) : (
                        /* Espelho de planos vazio: o produto ainda não declarou
                           nenhum. O campo livre continua como saída, mas o
                           certo é rodar "Verificar" em Produtos. */
                        <input id="plano" value={plano} onChange={(e) => setPlano(e.target.value)}
                          placeholder="código do plano no produto" className={shellInput} />
                      )}
                      <p className="mt-1 text-xs text-muted-foreground">
                        {trocaPlano(alvo)
                          ? 'O identificador do plano NAQUELE produto. Cada um tem os seus.'
                          : 'Soma as instâncias do pacote à cota atual — é assim que o produto vende extra.'}
                      </p>
                    </div>
                    {trocaPlano(alvo) && (
                      <div>
                        <label htmlFor="validade" className={shellLabel}>Válido até (opcional)</label>
                        <input id="validade" type="date" value={validade}
                          onChange={(e) => setValidade(e.target.value)} className={shellInput} />
                        <p className="mt-1 text-xs text-muted-foreground">
                          Em branco, o produto usa o período padrão dele.
                        </p>
                      </div>
                    )}
                  </>
                )}

                {acao === 'criar' && alvo && !mexeNoPlano(alvo) && (
                  <p className="text-xs text-muted-foreground">
                    Este produto não libera plano pelo painel — a conta é criada sem plano.
                  </p>
                )}

                {aviso && <p className="text-sm text-cz-warn">{aviso}</p>}
                {erro && <p className="text-sm text-cz-danger">{erro}</p>}

                <div className="flex gap-2">
                  <button type="submit" disabled={ocupado || !alvo} className={shellPrimaryButton}>
                    {ocupado ? 'Executando…' : 'Confirmar'}
                  </button>
                  <button type="button" onClick={() => setAberto(null)} className={shellSecondaryButton}>
                    Cancelar
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
