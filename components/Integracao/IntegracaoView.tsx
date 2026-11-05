'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Copy, Eye, EyeOff, Inbox, ListTree, RefreshCw, Tags, Webhook } from 'lucide-react';
import Ofertas from '@/components/Integracao/Ofertas';
import { rotuloDoEvento } from '@/lib/email/eventos';
import { shellInput, shellSecondaryButton } from '@/lib/shellStyles';
import {
  Abas,
  Aviso,
  Esqueleto,
  GradeNumeros,
  Modal,
  PageHeader,
  Pill,
  Ponto,
  Secao,
  Segmentado,
  Vazio,
  brl,
  dataHora,
  haQuanto,
  tabela,
  type Tom,
} from '@/components/ui/painel';

/**
 * Por onde as vendas entram: webhook → evento → produto.
 *
 * Era uma rolagem única com webhooks, contadores, ofertas e eventos
 * empilhados, e quem abria a tela para resolver UM evento sem dono passava por
 * quatro cartões de URL antes de achar a tabela. Agora são três abas, na ordem
 * do uso: Eventos é o dia a dia, Ofertas é o mapeamento, Webhooks é a
 * configuração feita uma vez.
 *
 * O token só é revelado a quem administra credenciais. A URL precisa contê-lo
 * para ser colada no painel do gateway, mas quem só acompanha eventos não
 * precisa do valor.
 */

interface GatewayUrls {
  slug: string;
  nome: string;
  configurado: boolean;
  base_url: string;
  url_prod: string | null;
  url_teste: string | null;
  url_mascarada: string;
  token_hint: string | null;
  como_autentica: string;
  header_alternativo: string | null;
  ultimo_evento_em?: string | null;
}

interface Evento {
  id: string;
  event_type: string | null;
  external_order_id: string | null;
  external_offer_id: string | null;
  env: string;
  routing_status: string;
  routing_reason: string | null;
  customer_email: string | null;
  customer_name: string | null;
  amount_cents: number | null;
  payment_method: string | null;
  received_at: string;
  processed_at: string | null;
  process_error: string | null;
  normalized_json: unknown;
  products: { slug: string; name: string } | null;
  gateways: { slug: string; name: string } | null;
}

interface Dados {
  pode_revelar_token: boolean;
  gateways: GatewayUrls[];
  produtos: { slug: string; name: string }[];
  stats: { total: number; processados: number; erros: number; sem_dono: number; ultimo_em: string | null };
  eventos: Evento[];
}

type Aba = 'eventos' | 'ofertas' | 'webhooks';
type Filtro = '' | 'unrouted' | 'erro' | 'ambiguous' | 'routed';

/** Verde até 1 h, laranja até 24 h, vermelho além — e cinza se nunca chegou nada. */
function frescor(iso: string | null | undefined): { tom: Tom; texto: string } {
  if (!iso) return { tom: 'neutro', texto: 'Nenhum evento recebido ainda' };
  const h = (Date.now() - new Date(iso).getTime()) / 3600000;
  const texto = `Último evento ${haQuanto(iso)}`;
  if (h < 1) return { tom: 'ok', texto };
  if (h < 24) return { tom: 'warn', texto };
  return { tom: 'danger', texto };
}

/** A situação de um evento, numa palavra e numa cor. */
function situacao(e: Evento): { tom: Tom; rotulo: string; explicacao: string } {
  if (e.process_error) return { tom: 'danger', rotulo: 'Erro', explicacao: e.process_error };
  if (e.routing_status === 'ambiguous')
    return { tom: 'warn', rotulo: 'Ambíguo', explicacao: e.routing_reason ?? 'Mais de um produto pode ser o dono.' };
  if (e.routing_status !== 'routed')
    return { tom: 'warn', rotulo: 'Sem dono', explicacao: e.routing_reason ?? 'Nenhum produto reconhece esta oferta.' };
  if (e.processed_at) return { tom: 'ok', rotulo: 'Processado', explicacao: 'Atribuído ao produto e aplicado.' };
  return { tom: 'neutro', rotulo: 'Na fila', explicacao: 'Atribuído; aguardando processamento.' };
}

export default function IntegracaoView() {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revelados, setRevelados] = useState<Record<string, boolean>>({});
  const [selecionado, setSelecionado] = useState<Evento | null>(null);
  const [verJson, setVerJson] = useState(false);
  const [carregando, setCarregando] = useState(false);

  const carregar = useCallback(async (status: Filtro) => {
    setCarregando(true);
    try {
      const res = await fetch(`/api/admin/integracao${status ? `?status=${status}` : ''}`);
      const json = (await res.json()) as { ok: boolean; data?: Dados; error?: string };
      if (!json.ok || !json.data) {
        setErro(json.error || 'Falha ao carregar');
        return;
      }
      setD(json.data);
      setErro(null);
      // Primeira visita sem nenhum evento: o que falta é configurar o webhook,
      // então a tela abre lá em vez de numa tabela vazia.
      setAba((a) => a ?? (json.data!.stats.total === 0 ? 'webhooks' : 'eventos'));
    } catch {
      setErro('Não foi possível falar com o servidor.');
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar(filtro);
  }, [carregar, filtro]);

  async function copiar(texto: string, id: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      /* clipboard bloqueado: o campo continua selecionável */
    }
  }

  async function atribuir(e: Evento, produtoSlug: string) {
    try {
      const res = await fetch(`/api/admin/integracao/eventos/${e.id}/atribuir`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ produto: produtoSlug, aprender_oferta: true }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Falha ao atribuir');
      const nome = d?.produtos.find((p) => p.slug === produtoSlug)?.name ?? produtoSlug;
      setAviso(
        e.external_offer_id
          ? `Evento atribuído a ${nome}. A oferta ${e.external_offer_id} ficou mapeada — as próximas vendas dela já chegam com dono.`
          : `Evento atribuído a ${nome}.`,
      );
      setSelecionado(null);
      await carregar(filtro);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao atribuir');
    }
  }

  const cabecalho = (
    <PageHeader
      titulo="Integração"
      descricao="Por onde as vendas entram. O gateway avisa o Cuscuz de cada venda, o Cuscuz descobre de qual produto ela é e entrega a compra no SaaS."
      ajuda={{
        id: 'integracao',
        passos: [
          {
            titulo: 'Configure o webhook',
            texto: 'Cole o endereço da aba Webhooks no painel do gateway (Cakto, Kiwify). É um endereço só para todos os produtos.',
          },
          {
            titulo: 'Cada venda vira um evento',
            texto: 'Compra aprovada, reembolso, Pix gerado… Tudo chega aqui, mesmo o que ainda não tem destino.',
          },
          {
            titulo: 'A oferta diz o produto',
            texto: 'O Cuscuz reconhece o produto pelo código da oferta. Oferta nova aparece como “sem dono” até alguém dizer de quem ela é.',
          },
          {
            titulo: 'Resolva o que travou',
            texto: 'Atribua os eventos sem dono e abra os com erro para ver o que o gateway mandou. Nada se perde enquanto isso.',
          },
        ],
      }}
    />
  );

  if (!d) {
    return (
      <>
        {cabecalho}
        {erro ? <Aviso tom="danger" titulo="Não foi possível carregar a integração">{erro}</Aviso> : <Esqueleto linhas={5} />}
      </>
    );
  }

  const s = d.stats;
  const abaAtual: Aba = aba ?? 'eventos';
  const filtrar = (f: Filtro) => {
    setAba('eventos');
    setFiltro(f);
  };

  return (
    <>
      {cabecalho}

      <div className="space-y-5">
        {erro && <Aviso tom="danger" onFechar={() => setErro(null)}>{erro}</Aviso>}
        {aviso && <Aviso tom="ok" onFechar={() => setAviso(null)}>{aviso}</Aviso>}

        <GradeNumeros
          itens={[
            { rotulo: 'Eventos recebidos', valor: s.total.toLocaleString('pt-BR'), detalhe: frescor(s.ultimo_em).texto, onClick: () => filtrar(''), ativo: abaAtual === 'eventos' && filtro === '' },
            { rotulo: 'Processados', valor: s.processados.toLocaleString('pt-BR'), tom: 'ok', detalhe: 'entregues ao produto', onClick: () => filtrar('routed'), ativo: abaAtual === 'eventos' && filtro === 'routed' },
            {
              rotulo: 'Sem dono',
              valor: s.sem_dono.toLocaleString('pt-BR'),
              tom: s.sem_dono > 0 ? 'warn' : 'neutro',
              detalhe: s.sem_dono > 0 ? 'clique para atribuir' : 'nenhum pendente',
              onClick: () => filtrar('unrouted'),
              ativo: abaAtual === 'eventos' && filtro === 'unrouted',
            },
            {
              rotulo: 'Com erro',
              valor: s.erros.toLocaleString('pt-BR'),
              tom: s.erros > 0 ? 'danger' : 'neutro',
              detalhe: s.erros > 0 ? 'clique para ver' : 'nenhum',
              onClick: () => filtrar('erro'),
              ativo: abaAtual === 'eventos' && filtro === 'erro',
            },
          ]}
        />

        {s.sem_dono > 0 && filtro !== 'unrouted' && (
          <Aviso
            tom="warn"
            titulo={`${s.sem_dono} venda(s) chegaram sem produto identificado`}
            acao={
              <button type="button" onClick={() => filtrar('unrouted')} className="text-[13px] font-medium underline underline-offset-2">
                Atribuir agora
              </button>
            }
          >
            Quase sempre é uma oferta nova criada no painel do gateway. Nada foi perdido: diga de qual produto
            ela é e as próximas vendas dessa oferta já chegam com dono.
          </Aviso>
        )}

        <Abas
          valor={abaAtual}
          onChange={setAba}
          abas={[
            { valor: 'eventos', rotulo: 'Eventos', icone: Inbox, contagem: s.sem_dono + s.erros || undefined, alerta: s.sem_dono + s.erros > 0 },
            { valor: 'ofertas', rotulo: 'Ofertas', icone: Tags },
            { valor: 'webhooks', rotulo: 'Webhooks', icone: Webhook },
          ]}
        />

        {/* ─── Eventos ─── */}
        {abaAtual === 'eventos' && (
          <Secao
            titulo="Eventos recebidos"
            descricao="As últimas notificações dos gateways, da mais recente para a mais antiga. Clique numa linha para ver os detalhes."
            corpo=""
            acoes={
              <>
                <Segmentado
                  rotulo="Filtrar eventos"
                  tamanho="sm"
                  valor={filtro}
                  onChange={setFiltro}
                  opcoes={[
                    { valor: '', rotulo: 'Todos' },
                    { valor: 'unrouted', rotulo: 'Sem dono', contagem: s.sem_dono },
                    { valor: 'erro', rotulo: 'Com erro', contagem: s.erros },
                    { valor: 'ambiguous', rotulo: 'Ambíguos' },
                    { valor: 'routed', rotulo: 'Atribuídos' },
                  ]}
                />
                <button
                  type="button"
                  onClick={() => void carregar(filtro)}
                  aria-label="Atualizar eventos"
                  title="Atualizar"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--card-border)] text-muted transition hover:bg-surface-hover hover:text-foreground"
                >
                  <RefreshCw size={15} className={carregando ? 'animate-spin' : ''} />
                </button>
              </>
            }
          >
            {d.eventos.length === 0 ? (
              <Vazio
                icone={Inbox}
                titulo={filtro ? 'Nenhum evento com esse filtro' : 'Nenhum evento recebido ainda'}
                acao={
                  !filtro && (
                    <button type="button" onClick={() => setAba('webhooks')} className={shellSecondaryButton}>
                      <Webhook size={14} aria-hidden /> Configurar webhook
                    </button>
                  )
                }
              >
                {filtro
                  ? 'Tudo certo por aqui.'
                  : 'Os eventos aparecem assim que o gateway mandar a primeira notificação para o endereço do webhook.'}
              </Vazio>
            ) : (
              <div className={`${tabela.wrap} ${carregando ? 'opacity-60' : ''}`}>
                <table className={`${tabela.table} min-w-[880px]`}>
                  <thead className={tabela.thead}>
                    <tr>
                      <th className={tabela.th}>Quando</th>
                      <th className={tabela.th}>Evento</th>
                      <th className={tabela.th}>Produto</th>
                      <th className={tabela.th}>Cliente</th>
                      <th className={`${tabela.th} text-right`}>Valor</th>
                      <th className={tabela.th}>Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.eventos.map((e) => {
                      const st = situacao(e);
                      return (
                        <tr
                          key={e.id}
                          onClick={() => {
                            setSelecionado(e);
                            setVerJson(false);
                          }}
                          className={`${tabela.tr} cursor-pointer`}
                        >
                          <td className={`${tabela.td} whitespace-nowrap`} title={dataHora(e.received_at)}>
                            <span className="text-[13px]">{haQuanto(e.received_at)}</span>
                            <span className="block text-xs text-muted-foreground">{dataHora(e.received_at)}</span>
                          </td>
                          <td className={tabela.td}>
                            <span className="font-medium">{e.event_type ? rotuloDoEvento(e.event_type) : 'Sem tipo'}</span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                              {e.gateways?.name ?? '—'}
                              {e.env === 'test' && <Pill tom="accent">teste</Pill>}
                            </span>
                          </td>
                          <td className={tabela.td} onClick={(ev) => !e.products && ev.stopPropagation()}>
                            {e.products ? (
                              <span>{e.products.name}</span>
                            ) : (
                              <div className="min-w-[160px]">
                                <select
                                  defaultValue=""
                                  aria-label="Atribuir a um produto"
                                  onChange={(ev) => ev.target.value && void atribuir(e, ev.target.value)}
                                  className={`${shellInput} border-[var(--cz-accent-border)] py-1.5 text-xs`}
                                >
                                  <option value="">Atribuir a…</option>
                                  {d.produtos.map((p) => (
                                    <option key={p.slug} value={p.slug}>
                                      {p.name}
                                    </option>
                                  ))}
                                </select>
                                {e.external_offer_id && (
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    oferta <code>{e.external_offer_id}</code>
                                  </p>
                                )}
                              </div>
                            )}
                          </td>
                          <td className={tabela.td}>
                            <span className="block max-w-[200px] truncate text-[13px]">{e.customer_name ?? e.customer_email ?? '—'}</span>
                            {e.customer_name && e.customer_email && (
                              <span className="block max-w-[200px] truncate text-xs text-muted-foreground">{e.customer_email}</span>
                            )}
                          </td>
                          <td className={`${tabela.td} whitespace-nowrap text-right tabular-nums`}>
                            {brl(e.amount_cents)}
                            {e.payment_method && <span className="block text-xs text-muted-foreground">{e.payment_method}</span>}
                          </td>
                          <td className={tabela.td}>
                            <Pill tom={st.tom} ponto title={st.explicacao}>
                              {st.rotulo}
                            </Pill>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Secao>
        )}

        {/* ─── Ofertas ─── */}
        {abaAtual === 'ofertas' && <Ofertas />}

        {/* ─── Webhooks ─── */}
        {abaAtual === 'webhooks' && (
          <div className="space-y-5">
            <Aviso tom="info" titulo="Um endereço por gateway, para todos os produtos">
              Copie o endereço de produção e cole na configuração de webhook (ou postback) do painel do gateway. O de
              teste grava e normaliza igual, mas nunca altera plano de ninguém — use para conferir antes de ligar.
              {!d.pode_revelar_token && ' No seu perfil o token aparece mascarado: só quem administra credenciais vê e copia o valor real.'}
            </Aviso>

            {d.gateways.map((g) => {
              const f = frescor(g.ultimo_evento_em ?? null);
              return (
                <Secao
                  key={g.slug}
                  titulo={
                    <span className="flex flex-wrap items-center gap-2">
                      {g.nome}
                      {g.configurado ? (
                        <Pill tom="neutro" title="Final do token compartilhado">
                          token {g.token_hint}
                        </Pill>
                      ) : (
                        <Pill tom="danger">sem token</Pill>
                      )}
                    </span>
                  }
                  descricao={g.como_autentica}
                  acoes={
                    <span className="flex items-center gap-2 text-[13px] text-muted">
                      <Ponto tom={f.tom} /> {f.texto}
                    </span>
                  }
                >
                  {!g.configurado && (
                    <Aviso tom="danger" className="mb-4">
                      O servidor está sem <code>WEBHOOK_TOKEN</code>. Sem ele, o gateway não tem como provar que é ele — defina a variável e reinicie.
                    </Aviso>
                  )}
                  <div className="space-y-4">
                    {(['prod', 'teste'] as const).map((tipo) => {
                      const id = `${g.slug}-${tipo}`;
                      const real = tipo === 'prod' ? g.url_prod : g.url_teste;
                      const mascarada = tipo === 'prod' ? g.url_mascarada : `${g.url_mascarada}&mode=test`;
                      const visivel = revelados[id] ?? false;
                      const url = real && visivel ? real : mascarada;
                      return (
                        <div key={id}>
                          <label htmlFor={id} className="mb-1.5 flex items-center gap-2 text-[13px] font-medium">
                            {tipo === 'prod' ? 'Produção' : 'Teste'}
                            {tipo === 'prod' ? <Pill tom="ok">use este no gateway</Pill> : <Pill tom="accent">não altera planos</Pill>}
                          </label>
                          <div className="flex gap-2">
                            <input
                              id={id}
                              type="text"
                              value={url}
                              readOnly
                              onFocus={(e) => e.currentTarget.select()}
                              className={`${shellInput} min-w-0 flex-1 bg-surface-hover font-mono text-[12.5px]`}
                            />
                            {real && (
                              <button
                                type="button"
                                aria-label={visivel ? 'Ocultar token' : 'Revelar token'}
                                title={visivel ? 'Ocultar token' : 'Revelar token'}
                                onClick={() => setRevelados((r) => ({ ...r, [id]: !r[id] }))}
                                className="inline-flex w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--card-border)] text-muted transition hover:bg-surface-hover hover:text-foreground"
                              >
                                {visivel ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void copiar(real ?? url, id)}
                              className={`${shellSecondaryButton} shrink-0 px-3.5`}
                            >
                              {copiedId === id ? <CheckCircle2 size={15} className="text-cz-ok" /> : <Copy size={15} />}
                              {copiedId === id ? 'Copiado' : 'Copiar'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {g.header_alternativo && (
                      <p className="text-xs text-muted-foreground">
                        Se o gateway não aceitar token na URL, mande o token no header <code>{g.header_alternativo}</code>.
                      </p>
                    )}
                  </div>
                </Secao>
              );
            })}
          </div>
        )}
      </div>

      {/* ─── Detalhe do evento ─── */}
      <Modal
        aberto={selecionado != null}
        onFechar={() => setSelecionado(null)}
        largura="max-w-2xl"
        titulo={selecionado?.event_type ? rotuloDoEvento(selecionado.event_type) : 'Evento'}
        descricao={selecionado ? `${selecionado.gateways?.name ?? 'Gateway'} · recebido ${dataHora(selecionado.received_at)}` : undefined}
        rodape={
          selecionado && (
            <>
              <button type="button" onClick={() => setVerJson((v) => !v)} className={shellSecondaryButton}>
                <ListTree size={14} aria-hidden /> {verJson ? 'Ocultar conteúdo bruto' : 'Ver conteúdo bruto'}
              </button>
              <button
                type="button"
                onClick={() => void copiar(JSON.stringify(selecionado.normalized_json, null, 2), 'modal-payload')}
                className={shellSecondaryButton}
              >
                {copiedId === 'modal-payload' ? <CheckCircle2 size={14} className="text-cz-ok" /> : <Copy size={14} />}
                Copiar JSON
              </button>
            </>
          )
        }
      >
        {selecionado &&
          (() => {
            const st = situacao(selecionado);
            const campos: [string, React.ReactNode][] = [
              ['Situação', <Pill key="s" tom={st.tom} ponto>{st.rotulo}</Pill>],
              ['Produto', selecionado.products?.name ?? '—'],
              ['Cliente', [selecionado.customer_name, selecionado.customer_email].filter(Boolean).join(' · ') || '—'],
              ['Valor', `${brl(selecionado.amount_cents)}${selecionado.payment_method ? ` · ${selecionado.payment_method}` : ''}`],
              ['Pedido', selecionado.external_order_id ? <code key="p">{selecionado.external_order_id}</code> : '—'],
              ['Oferta', selecionado.external_offer_id ? <code key="o">{selecionado.external_offer_id}</code> : '—'],
              ['Ambiente', selecionado.env === 'test' ? 'Teste' : 'Produção'],
              ['Processado', selecionado.processed_at ? dataHora(selecionado.processed_at) : 'ainda não'],
            ];
            return (
              <div className="space-y-4">
                {st.tom !== 'ok' && (
                  <Aviso tom={st.tom === 'danger' ? 'danger' : st.tom === 'warn' ? 'warn' : 'info'} titulo={st.rotulo}>
                    {st.explicacao}
                  </Aviso>
                )}
                {!selecionado.products && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] px-4 py-3">
                    <span className="text-[13px]">Este evento é de qual produto?</span>
                    <select
                      defaultValue=""
                      aria-label="Atribuir a um produto"
                      onChange={(ev) => ev.target.value && void atribuir(selecionado, ev.target.value)}
                      className={`${shellInput} w-auto py-1.5 text-[13px]`}
                    >
                      <option value="">Escolha…</option>
                      {d.produtos.map((p) => (
                        <option key={p.slug} value={p.slug}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <dl className="grid gap-px overflow-hidden rounded-xl border border-[var(--card-border)] bg-[var(--card-border)] sm:grid-cols-2">
                  {campos.map(([k, v]) => (
                    <div key={k} className="bg-[var(--card-bg)] px-4 py-2.5">
                      <dt className="text-xs text-muted-foreground">{k}</dt>
                      <dd className="mt-0.5 break-all text-[13.5px]">{v}</dd>
                    </div>
                  ))}
                </dl>
                {verJson && (
                  <pre className="max-h-[40vh] overflow-auto whitespace-pre-wrap break-all rounded-xl bg-surface-hover p-4 font-mono text-xs">
                    {JSON.stringify(selecionado.normalized_json, null, 2)}
                  </pre>
                )}
              </div>
            );
          })()}
      </Modal>
    </>
  );
}
