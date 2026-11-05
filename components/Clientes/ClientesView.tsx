'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, KeyRound, Plus, Search, ShieldCheck, UserCog, Users, X } from 'lucide-react';
import { shellInput, shellLabel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';
import { Aviso, Esqueleto, Modal, PageHeader, Pill, Ponto, Vazio, botaoLinha, tabela, type Tom } from '@/components/ui/painel';

interface Tag {
  produto: string;
  nome: string;
  plano: string | null;
  ativo: boolean;
  vencida: boolean;
  period_end: string | null;
  external_user_id: string | null;
  /** Só o id do produto confirma a conta; a compra cria o vínculo antes dela. */
  tem_conta: boolean;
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

type Acao = 'senha' | 'plano' | 'criar' | 'verificar';

interface Verificacao {
  produto: string;
  nome: string;
  situacao: 'confirmada' | 'sem_conta' | 'nao_verificavel' | 'erro';
  detalhe: string;
}

const SITUACAO: Record<Verificacao['situacao'], { rotulo: string; tom: Tom }> = {
  confirmada: { rotulo: 'Tem conta', tom: 'ok' },
  sem_conta: { rotulo: 'Sem conta', tom: 'warn' },
  nao_verificavel: { rotulo: 'Não verificável', tom: 'neutro' },
  erro: { rotulo: 'Falha ao consultar', tom: 'danger' },
};

const TITULO_ACAO: Record<Acao, { titulo: string; descricao: string }> = {
  senha: { titulo: 'Trocar senha', descricao: 'Gera uma senha nova no produto escolhido. Ela aparece uma única vez.' },
  plano: { titulo: 'Trocar plano', descricao: 'Muda o plano da conta direto no produto.' },
  criar: { titulo: 'Dar acesso', descricao: 'Cria a conta no produto para quem ainda não tem — o caso típico de quem comprou e ficou sem acesso.' },
  verificar: { titulo: 'Contas nos SaaS', descricao: 'O Cuscuz pergunta a cada produto se este e-mail tem conta lá.' },
};

const data = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';

/** Uma etiqueta = um produto. A cor responde "esta pessoa consegue entrar?". */
function estadoDaTag(t: Tag): { tom: Tom; sufixo: string; titulo: string } {
  if (!t.tem_conta)
    return {
      tom: 'warn',
      sufixo: 'sem conta',
      titulo: 'Comprou ou foi vinculado, mas o produto não tem conta com este e-mail. Use “Dar acesso”.',
    };
  if (t.ativo)
    return {
      tom: 'ok',
      sufixo: t.plano ?? '',
      titulo: `Assinatura ativa${t.plano ? ` · ${t.plano}` : ''}${t.period_end ? ` · até ${data(t.period_end)}` : ''}`,
    };
  if (t.vencida)
    return { tom: 'danger', sufixo: 'vencido', titulo: `Venceu${t.period_end ? ` em ${data(t.period_end)}` : ''}` };
  return { tom: 'neutro', sufixo: t.plano ?? 'sem plano', titulo: 'Tem conta, sem assinatura ativa' };
}

function iniciais(c: Cliente): string {
  const base = (c.nome || c.email).replace(/@.*/, '');
  const partes = base.split(/[\s._-]+/).filter(Boolean);
  return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase() || '?';
}

export default function ClientesView() {
  const [clientes, setClientes] = useState<Cliente[] | null>(null);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [vePii, setVePii] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  const [q, setQ] = useState('');
  const [produto, setProduto] = useState('');
  const [sem, setSem] = useState('');
  const [situacao, setSituacao] = useState('');
  const [pronto, setPronto] = useState(false);

  const [aberto, setAberto] = useState<Cliente | null>(null);
  const [acao, setAcao] = useState<Acao>('senha');
  const [alvo, setAlvo] = useState('');
  const [plano, setPlano] = useState('');
  const [validade, setValidade] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [senhaGerada, setSenhaGerada] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [verificacao, setVerificacao] = useState<Verificacao[] | null>(null);
  const busca = useRef<HTMLInputElement>(null);

  /*
   * A busca pode chegar pela URL: o Faturamento linka para cá com `?q=email`.
   * O campo começava sempre vazio e o link abria a lista inteira — parecia
   * que o clique não tinha feito nada.
   */
  useEffect(() => {
    const inicial = new URLSearchParams(window.location.search).get('q');
    if (inicial) setQ(inicial);
    setPronto(true);
  }, []);

  const carregar = useCallback(async (): Promise<Cliente[] | null> => {
    const p = new URLSearchParams();
    if (q.trim()) p.set('q', q.trim());
    if (produto) p.set('produto', produto);
    if (sem) p.set('sem', sem);
    if (situacao) p.set('situacao', situacao);

    setCarregando(true);
    try {
      const res = await fetch(`/api/admin/clientes?${p}`);
      const json = (await res.json()) as {
        ok: boolean;
        data?: { clientes: Cliente[]; produtos: Produto[]; ve_pii: boolean };
        error?: string;
      };
      if (!json.ok || !json.data) {
        setErro(json.error || 'Falha ao carregar');
        return null;
      }
      setClientes(json.data.clientes);
      setProdutos(json.data.produtos);
      setVePii(json.data.ve_pii);
      setErro(null);
      return json.data.clientes;
    } catch {
      setErro('Não foi possível falar com o servidor.');
      return null;
    } finally {
      setCarregando(false);
    }
  }, [q, produto, sem, situacao]);

  useEffect(() => {
    if (!pronto) return;
    const t = setTimeout(() => void carregar(), 300); // espera parar de digitar
    return () => clearTimeout(t);
  }, [carregar, pronto]);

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

  /*
   * Conta é o que o produto confirmou, não o vínculo. Quem comprou e ficou sem
   * acesso tem o vínculo (a compra o cria) sem a conta — e é exatamente esse
   * cliente que precisa do "Dar acesso".
   */
  const temConta = (c: Cliente, slug: string) => c.tags.some((t) => t.produto === slug && t.tem_conta);
  const comConta = (c: Cliente) => produtos.filter((p) => temConta(c, p.slug));
  const semConta = (c: Cliente) => produtos.filter((p) => !temConta(c, p.slug));
  const comprouSemConta = (c: Cliente) => c.tags.some((t) => !t.tem_conta);

  function limparModal() {
    setSenhaGerada(null);
    setAviso(null);
    setErroAcao(null);
    setCopiado(false);
  }

  async function verificar(c: Cliente) {
    setAberto(c);
    setAcao('verificar');
    setVerificacao(null);
    limparModal();
    setOcupado(true);
    try {
      const res = await fetch(`/api/admin/clientes/${c.id}/verificar`, { method: 'POST' });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { produtos: Verificacao[] };
        error?: string;
      };
      if (!json.ok || !json.data) throw new Error(json.error || 'Falha ao verificar');
      setVerificacao(json.data.produtos);
      // A verificação atualiza o espelho; a lista — e o cliente aberto, de onde
      // sai o "Dar acesso" — têm que refletir o que ela achou.
      const lista = await carregar();
      const atualizado = lista?.find((x) => x.id === c.id);
      if (atualizado) setAberto(atualizado);
    } catch (e) {
      setErroAcao(e instanceof Error ? e.message : 'Falha ao verificar');
    } finally {
      setOcupado(false);
    }
  }

  function abrir(c: Cliente, a: Acao) {
    setAberto(c);
    setAcao(a);
    limparModal();
    setPlano('');
    setValidade('');
    // No "Dar acesso", começa pelo produto que a pessoa comprou e não tem conta.
    const preferido = a === 'criar' ? c.tags.find((t) => !t.tem_conta)?.produto : undefined;
    setAlvo(preferido ?? (a === 'criar' ? semConta(c) : comConta(c))[0]?.slug ?? '');
  }

  async function executar(e: React.FormEvent) {
    e.preventDefault();
    if (!aberto || !alvo) return;
    setOcupado(true);
    setErroAcao(null);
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

      const nomeProduto = produtos.find((p) => p.slug === alvo)?.name ?? alvo;
      if (json.data?.senha) setSenhaGerada(json.data.senha);
      else if (!json.data?.aviso) {
        setAberto(null);
        setSucesso(
          `${TITULO_ACAO[acao].titulo} em ${nomeProduto} para ${aberto.nome || aberto.email}: feito.`,
        );
      }
      await carregar();
    } catch (e2) {
      setErroAcao(e2 instanceof Error ? e2.message : 'Falha na ação');
    } finally {
      setOcupado(false);
    }
  }

  async function copiarSenha() {
    if (!senhaGerada) return;
    try {
      await navigator.clipboard.writeText(senhaGerada);
      setCopiado(true);
    } catch {
      /* clipboard bloqueado: a senha continua visível para copiar à mão */
    }
  }

  const filtrando = Boolean(q.trim() || produto || sem || situacao);

  const cabecalho = (
    <PageHeader
      titulo="Clientes"
      descricao="Todas as pessoas que existem em algum SaaS, reunidas por e-mail. Daqui se troca senha e plano e se libera acesso sem precisar entrar em cada produto."
      ajuda={{
        id: 'clientes',
        passos: [
          { titulo: 'Busque a pessoa', texto: 'Por nome ou e-mail. Uma mesma pessoa aparece uma vez só, com todos os produtos dela.' },
          {
            titulo: 'Leia as etiquetas',
            texto: (
              <>
                Cada etiqueta é um produto. <span className="text-cz-ok">Verde</span> está ativo,{' '}
                <span className="text-cz-danger">vermelho</span> venceu e <span className="text-cz-warn">laranja</span> comprou mas
                ficou sem conta.
              </>
            ),
          },
          {
            titulo: 'Resolva por aqui',
            texto: '“Dar acesso” cria a conta de quem ficou sem; “Senha” e “Plano” mexem direto no produto. Tudo fica registrado.',
          },
          {
            titulo: 'Ache oportunidades',
            texto: 'O filtro “Ainda não tem” lista quem é cliente de um produto e não de outro — a lista de venda cruzada.',
          },
        ],
      }}
    />
  );

  const selectFiltro = `${shellInput} py-2 text-[13px]`;

  return (
    <>
      {cabecalho}

      <div className="space-y-4">
        {/* ─── Filtros ─── */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[240px] flex-[2]">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              ref={busca}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar por nome ou e-mail"
              aria-label="Buscar cliente"
              className={`${shellInput} py-2 pl-9 text-[13px]`}
            />
          </div>
          <select value={produto} onChange={(e) => setProduto(e.target.value)} aria-label="Tem conta em" className={`${selectFiltro} min-w-[160px] flex-1`}>
            <option value="">Tem conta em: qualquer</option>
            {produtos.map((p) => (
              <option key={p.slug} value={p.slug}>Tem conta em {p.name}</option>
            ))}
          </select>
          <select value={sem} onChange={(e) => setSem(e.target.value)} aria-label="Ainda não tem" className={`${selectFiltro} min-w-[160px] flex-1`}>
            <option value="">Ainda não tem: —</option>
            {produtos.map((p) => (
              <option key={p.slug} value={p.slug}>Ainda não tem {p.name}</option>
            ))}
          </select>
          <select value={situacao} onChange={(e) => setSituacao(e.target.value)} aria-label="Situação" className={`${selectFiltro} min-w-[160px] flex-1`}>
            <option value="">Qualquer situação</option>
            <option value="ativo">Com assinatura ativa</option>
            <option value="inativo">Sem assinatura ativa</option>
            <option value="sem_assinatura">Nunca assinou</option>
          </select>
          {filtrando && (
            <button
              type="button"
              onClick={() => {
                setQ('');
                setProduto('');
                setSem('');
                setSituacao('');
                busca.current?.focus();
              }}
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-[13px] text-muted transition hover:bg-surface-hover hover:text-foreground"
            >
              <X size={14} aria-hidden /> Limpar
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
          <p>
            {clientes ? (
              <>
                <span className="font-medium text-foreground">{clientes.length.toLocaleString('pt-BR')}</span> cliente(s)
                {sem && ` que ainda não têm ${produtos.find((p) => p.slug === sem)?.name ?? sem} — lista de venda cruzada`}
                {carregando && ' · atualizando…'}
              </>
            ) : (
              'Carregando…'
            )}
            {!vePii && ' · e-mails mascarados no seu perfil'}
          </p>
          <p className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5"><Ponto tom="ok" /> ativo</span>
            <span className="flex items-center gap-1.5"><Ponto tom="danger" /> vencido</span>
            <span className="flex items-center gap-1.5"><Ponto tom="neutro" /> sem assinatura</span>
            <span className="flex items-center gap-1.5"><Ponto tom="warn" /> comprou, sem conta</span>
          </p>
        </div>

        {erro && <Aviso tom="danger" onFechar={() => setErro(null)}>{erro}</Aviso>}
        {sucesso && <Aviso tom="ok" onFechar={() => setSucesso(null)}>{sucesso}</Aviso>}

        {/* ─── Lista ─── */}
        {!clientes ? (
          <Esqueleto linhas={6} />
        ) : clientes.length === 0 ? (
          <div className="rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)]">
            <Vazio icone={Users} titulo={filtrando ? 'Ninguém com esses filtros' : 'Nenhum cliente ainda'}>
              {filtrando
                ? 'Tente outro termo ou limpe os filtros.'
                : 'Os clientes entram pela sincronização com os produtos e pelas vendas dos gateways.'}
            </Vazio>
          </div>
        ) : (
          <div
            className={`overflow-hidden rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none ${
              carregando ? 'opacity-70' : ''
            }`}
          >
            <div className={tabela.wrap}>
              <table className={`${tabela.table} min-w-[820px]`}>
                <thead className={tabela.thead}>
                  <tr>
                    <th className={tabela.th}>Cliente</th>
                    <th className={tabela.th}>Produtos</th>
                    <th className={`${tabela.th} text-right`}>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {clientes.map((c) => {
                    const pendente = comprouSemConta(c);
                    return (
                      <tr key={c.id} className={tabela.tr}>
                        <td className={tabela.td}>
                          <div className="flex items-center gap-3">
                            <span
                              aria-hidden
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${
                                c.tem_assinatura_ativa
                                  ? 'bg-[var(--cz-accent-bg)] text-cz-accent-text dark:text-cz-accent'
                                  : 'bg-foreground/[0.06] text-muted'
                              }`}
                            >
                              {iniciais(c)}
                            </span>
                            <div className="min-w-0">
                              <p className="max-w-[260px] truncate font-medium">{c.nome || '—'}</p>
                              <p className="max-w-[260px] truncate text-xs text-muted-foreground">
                                {c.email}
                                {c.telefone && ` · ${c.telefone}`}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className={tabela.td}>
                          <div className="flex flex-wrap gap-1.5">
                            {c.tags.length === 0 && <span className="text-xs text-muted-foreground">nenhum</span>}
                            {c.tags.map((t) => {
                              const e = estadoDaTag(t);
                              return (
                                <Pill key={t.produto} tom={e.tom} ponto title={e.titulo}>
                                  {t.nome}
                                  {e.sufixo && <span className="font-normal opacity-80">· {e.sufixo}</span>}
                                </Pill>
                              );
                            })}
                          </div>
                        </td>
                        <td className={tabela.td}>
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {semConta(c).length > 0 && (
                              <button
                                type="button"
                                onClick={() => abrir(c, 'criar')}
                                className={
                                  pendente
                                    ? 'inline-flex items-center gap-1.5 rounded-lg bg-[image:var(--cz-gradient)] px-2.5 py-1.5 text-[12.5px] font-semibold text-cz-on-accent'
                                    : botaoLinha
                                }
                                title={pendente ? 'Comprou e ficou sem conta — libere o acesso' : 'Criar conta em outro produto'}
                              >
                                <Plus size={13} aria-hidden /> Dar acesso
                              </button>
                            )}
                            {comConta(c).length > 0 && (
                              <button type="button" onClick={() => abrir(c, 'senha')} className={botaoLinha}>
                                <KeyRound size={13} aria-hidden /> Senha
                              </button>
                            )}
                            {c.tags.some((t) => t.tem_conta && mexeNoPlano(t.produto)) && (
                              <button type="button" onClick={() => abrir(c, 'plano')} className={botaoLinha}>
                                <UserCog size={13} aria-hidden /> Plano
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void verificar(c)}
                              title="Pergunta a cada SaaS se este e-mail tem conta lá"
                              className={botaoLinha}
                            >
                              <ShieldCheck size={13} aria-hidden /> Verificar
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* ─── Ação ─── */}
      <Modal
        aberto={aberto != null}
        onFechar={() => setAberto(null)}
        travado={ocupado || senhaGerada != null}
        titulo={TITULO_ACAO[acao].titulo}
        descricao={
          aberto && (
            <>
              <span className="font-medium text-foreground">{aberto.nome || aberto.email}</span>
              {aberto.nome && ` · ${aberto.email}`}
              <span className="mt-1 block">{TITULO_ACAO[acao].descricao}</span>
            </>
          )
        }
      >
        {aberto &&
          (acao === 'verificar' ? (
            <div className="space-y-4">
              {ocupado && !verificacao && <Esqueleto linhas={Math.max(2, produtos.length)} />}
              {erroAcao && <Aviso tom="danger">{erroAcao}</Aviso>}
              {verificacao && (
                <ul className="overflow-hidden rounded-xl border border-[var(--card-border)]">
                  {verificacao.map((v) => (
                    <li key={v.produto} className="flex items-start justify-between gap-3 border-b border-[var(--card-border)] px-4 py-3 last:border-b-0">
                      <div>
                        <span className="text-sm font-medium">{v.nome}</span>
                        <span className="block text-xs text-muted-foreground">{v.detalhe}</span>
                      </div>
                      <Pill tom={SITUACAO[v.situacao].tom} ponto>
                        {SITUACAO[v.situacao].rotulo}
                      </Pill>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" disabled={ocupado} onClick={() => setAberto(null)} className={shellSecondaryButton}>
                  Fechar
                </button>
                {verificacao?.some((v) => v.situacao === 'sem_conta') && semConta(aberto).length > 0 && (
                  <button type="button" disabled={ocupado} onClick={() => abrir(aberto, 'criar')} className={shellPrimaryButton}>
                    <Plus size={14} aria-hidden /> Dar acesso
                  </button>
                )}
              </div>
            </div>
          ) : senhaGerada ? (
            <div className="space-y-4">
              {aviso && <Aviso tom="warn">{aviso}</Aviso>}
              <Aviso tom="warn" titulo="Copie agora">
                A senha aparece <strong>uma única vez</strong> e não fica guardada em lugar nenhum.
              </Aviso>
              <div className="flex gap-2">
                <code className="block flex-1 select-all rounded-xl bg-surface-hover px-3 py-3 text-center font-mono text-lg tracking-wide">
                  {senhaGerada}
                </code>
                <button type="button" onClick={() => void copiarSenha()} className={shellSecondaryButton}>
                  {copiado ? <Check size={15} className="text-cz-ok" /> : <Copy size={15} />}
                  {copiado ? 'Copiada' : 'Copiar'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSenhaGerada(null);
                  setAberto(null);
                }}
                className={`${shellPrimaryButton} w-full`}
              >
                Já copiei, fechar
              </button>
            </div>
          ) : (
            <form onSubmit={executar} className="space-y-4">
              <div>
                <label htmlFor="alvo" className={shellLabel}>Produto</label>
                <select id="alvo" value={alvo} onChange={(e) => setAlvo(e.target.value)} required className={shellInput}>
                  <option value="">Escolha…</option>
                  {(acao === 'criar' ? semConta(aberto) : comConta(aberto)).map((p) => (
                    <option key={p.slug} value={p.slug}>
                      {p.name}
                      {acao === 'criar' && aberto.tags.some((t) => t.produto === p.slug && !t.tem_conta) ? ' — comprou, sem conta' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {acao !== 'senha' && alvo && mexeNoPlano(alvo) && (
                <>
                  <div>
                    <label htmlFor="plano" className={shellLabel}>
                      Plano {acao === 'criar' && <span className="normal-case tracking-normal">(opcional)</span>}
                    </label>
                    {planosDe(alvo).length > 0 ? (
                      <select id="plano" value={plano} onChange={(e) => setPlano(e.target.value)} className={shellInput}>
                        <option value="">{acao === 'criar' ? 'sem plano' : 'escolha…'}</option>
                        {planosDe(alvo).map((pl) => (
                          <option key={pl.code} value={pl.code}>
                            {pl.name}
                            {pl.extras != null ? ` (+${pl.extras} instância${pl.extras === 1 ? '' : 's'})` : ''}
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
                        ? 'Substitui o plano atual pelo escolhido.'
                        : 'Soma as instâncias do pacote à cota atual — é assim que o produto vende extra.'}
                    </p>
                  </div>
                  {trocaPlano(alvo) && (
                    <div>
                      <label htmlFor="validade" className={shellLabel}>Válido até (opcional)</label>
                      <input id="validade" type="date" value={validade}
                        onChange={(e) => setValidade(e.target.value)} className={shellInput} />
                      <p className="mt-1 text-xs text-muted-foreground">Em branco, o produto usa o período padrão dele.</p>
                    </div>
                  )}
                </>
              )}

              {acao === 'criar' && alvo && !mexeNoPlano(alvo) && (
                <Aviso tom="info">Este produto não libera plano pelo painel — a conta é criada sem plano.</Aviso>
              )}

              {aviso && <Aviso tom="warn">{aviso}</Aviso>}
              {erroAcao && <Aviso tom="danger">{erroAcao}</Aviso>}

              <div className="flex justify-end gap-2 border-t border-[var(--card-border)] pt-4">
                <button type="button" onClick={() => setAberto(null)} className={shellSecondaryButton}>
                  Cancelar
                </button>
                <button type="submit" disabled={ocupado || !alvo} className={shellPrimaryButton}>
                  {ocupado ? 'Executando…' : TITULO_ACAO[acao].titulo}
                </button>
              </div>
            </form>
          ))}
      </Modal>
    </>
  );
}
