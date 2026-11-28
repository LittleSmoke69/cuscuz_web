'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Boxes, Check, ChevronDown, ExternalLink, KeyRound, Pencil, Plug, Plus, RefreshCw, Stethoscope } from 'lucide-react';
import { shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';
import NovoProduto from '@/components/Produtos/NovoProduto';
import EditarProduto from '@/components/Produtos/EditarProduto';
import { Aviso, Esqueleto, GradeNumeros, Modal, PageHeader, Pill, Segmentado, Vazio, haQuanto } from '@/components/ui/painel';

/**
 * Lista dos produtos geridos, com o ESTADO DA INTEGRAÇÃO.
 *
 * "Ativa" não é uma marcação manual — seria uma declaração que envelhece. É
 * derivada de três fatos verificáveis: credencial no cofre, conector v1
 * publicado e a última sondagem tendo respondido. Se qualquer um cair, a tela
 * diz o que está faltando em vez de continuar dizendo "ativa".
 *
 * Os três fatos aparecem como PASSOS, na ordem em que se resolvem, e cada passo
 * pendente traz o botão que o resolve. Antes a tela dizia "faltando" em três
 * caixas e deixava a pessoa adivinhar o que fazer com isso.
 *
 * Webhook não aparece aqui: o endereço é um só por gateway, para todos os
 * produtos, e vive em /painel/integracao.
 */

interface Integracao {
  ativa: boolean;
  tem_credencial: boolean;
  contrato_ok: boolean;
  saude_ok: boolean;
  faltando: string[];
  latencia_ms: number | null;
  verificada_em: string | null;
  erro: string | null;
}

interface Produto {
  id: string;
  slug: string;
  name: string;
  base_url: string;
  delivery_mode: string;
  /** Produto sem backend: o Cuscuz guarda as contas (migration 0029). */
  hosted: boolean;
  contract_version: number;
  is_active: boolean;
  brand_primary_color: string | null;
  gateways: string[];
  capacidades: string[];
  integracao: Integracao;
}

interface Gateway {
  slug: string;
  name: string;
}

/** O que cada capacidade PERMITE, dito do ponto de vista de quem opera. */
const CAPACIDADE: Record<string, { rotulo: string; grupo: 'leitura' | 'acao' }> = {
  export_users: { rotulo: 'Ler usuários', grupo: 'leitura' },
  export_payments: { rotulo: 'Ler pagamentos', grupo: 'leitura' },
  export_subscriptions: { rotulo: 'Ler assinaturas', grupo: 'leitura' },
  export_events: { rotulo: 'Ler eventos', grupo: 'leitura' },
  export_email_config: { rotulo: 'Ler config. de e-mail', grupo: 'leitura' },
  billing_apply: { rotulo: 'Aplicar cobrança', grupo: 'acao' },
  'account.create': { rotulo: 'Criar conta', grupo: 'acao' },
  'account.reset_password': { rotulo: 'Trocar senha', grupo: 'acao' },
  'account.change_plan': { rotulo: 'Trocar plano', grupo: 'acao' },
  'account.activate_plan': { rotulo: 'Liberar plano comprado', grupo: 'acao' },
  'account.adjust_quota': { rotulo: 'Ajustar cota', grupo: 'acao' },
  'account.set_active': { rotulo: 'Cortar acesso no reembolso', grupo: 'acao' },
};

type Modo = 'off' | 'shadow' | 'apply' | 'hosted';

/*
 * `replay_raw` fica fora do seletor: a rota de entrega ainda não o implementa,
 * e oferecer um modo que responde "ainda não implementado" seria desligar a
 * integração sem dizer. Produto que já está nele continua aparecendo no texto.
 */
const MODOS: { valor: Modo; rotulo: string; explicacao: string }[] = [
  {
    valor: 'off',
    rotulo: 'Desligada',
    explicacao: 'A compra vira pagamento no Cuscuz e para aí. Nada é escrito no produto — quem comprou não ganha acesso automático.',
  },
  {
    valor: 'shadow',
    rotulo: 'Sombra',
    explicacao: 'O Cuscuz calcula o que faria a cada compra e registra, mas não escreve no produto. É o período de conferência antes de ligar.',
  },
  {
    valor: 'apply',
    rotulo: 'Aplicando',
    explicacao: 'Compra aprovada cria a conta e libera o plano no produto; reembolso corta o acesso. É o modo de produção.',
  },
];

/*
 * Produto hospedado (sem backend próprio, ex.: WaDefender): no lugar de
 * "Aplicando no produto" entra "Hospedado", em que o próprio Cuscuz cria a
 * conta e soma os dias. `apply` não faz sentido — não há para onde entregar.
 */
const MODOS_HOSPEDADO: { valor: Modo; rotulo: string; explicacao: string }[] = [
  MODOS[0]!,
  MODOS[1]!,
  {
    valor: 'hosted',
    rotulo: 'Hospedado',
    explicacao:
      'O Cuscuz é o backend deste produto: compra aprovada cria a conta aqui (senha vai no e-mail de boas-vindas) e soma os dias; reembolso desativa e derruba as sessões do app.',
  },
];

function modosDo(p: { hosted: boolean }) {
  return p.hosted ? MODOS_HOSPEDADO : MODOS;
}

function Passo({
  n,
  feito,
  titulo,
  detalhe,
  acao,
}: {
  n: number;
  feito: boolean;
  titulo: string;
  detalhe: React.ReactNode;
  acao?: React.ReactNode;
}) {
  return (
    <li className="flex min-w-0 flex-1 gap-3 bg-[var(--card-bg)] px-4 py-3.5">
      <span
        aria-hidden
        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${
          feito ? 'bg-cz-ok text-white dark:text-[#030d24]' : 'border border-dashed border-[var(--input-border)] text-muted'
        }`}
      >
        {feito ? <Check size={13} strokeWidth={3} /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-medium">
          <span className="sr-only">{feito ? 'Concluído: ' : 'Pendente: '}</span>
          {titulo}
        </p>
        <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{detalhe}</p>
        {acao && <div className="mt-2">{acao}</div>}
      </div>
    </li>
  );
}

const botaoPasso =
  'inline-flex items-center gap-1.5 rounded-lg bg-[var(--cz-accent-bg)] px-2.5 py-1 text-[12.5px] font-medium text-cz-accent-text transition hover:bg-[var(--cz-accent-bg-hover)] disabled:opacity-50 dark:text-cz-accent';

export default function ProdutosView() {
  const [produtos, setProdutos] = useState<Produto[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [verificando, setVerificando] = useState<string | null>(null);
  const [mudandoEntrega, setMudandoEntrega] = useState<string | null>(null);
  const [gateways, setGateways] = useState<Gateway[]>([]);
  const [editando, setEditando] = useState<Produto | null>(null);
  const [criando, setCriando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [capsAbertas, setCapsAbertas] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/products');
      const json = (await res.json()) as {
        ok: boolean;
        data?: { produtos: Produto[]; gateways_disponiveis: Gateway[] };
        error?: string;
      };
      if (!json.ok || !json.data) {
        setErro(json.error || 'Não foi possível carregar');
        return;
      }
      setProdutos(json.data.produtos);
      setGateways(json.data.gateways_disponiveis);
      setErro(null);
    } catch {
      setErro('Não foi possível falar com o servidor.');
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function trocarEntrega(p: Produto, modo: Modo) {
    if (modo === p.delivery_mode) return;
    // Ligar a entrega é o único passo desta tela que escreve em produção, em
    // nome de clientes reais. Merece uma pergunta.
    if (
      (modo === 'apply' || modo === 'hosted') &&
      !window.confirm(
        `Ligar a entrega no ${p.name}?\n\nA partir de agora, cada compra aprovada cria a conta e libera o plano no produto, e cada reembolso corta o acesso.${
          p.integracao.ativa ? '' : '\n\nAtenção: a integração deste produto ainda não está completa.'
        }`,
      )
    )
      return;
    setMudandoEntrega(p.slug);
    setErro(null);
    try {
      const res = await fetch(`/api/admin/products/${p.slug}`, {
        // PATCH: a rota [slug] só exporta PATCH — com PUT o seletor respondia 405.
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delivery_mode: modo }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Falha ao mudar a entrega');
      setAviso(`Entrega do ${p.name}: ${modosDo(p).find((m) => m.valor === modo)?.rotulo.toLowerCase()}.`);
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao mudar a entrega');
    } finally {
      setMudandoEntrega(null);
    }
  }

  async function verificar(p: Produto) {
    setVerificando(p.slug);
    setErro(null);
    try {
      const res = await fetch(`/api/admin/products/${p.slug}/handshake`, { method: 'POST' });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Falha ao verificar');
      setAviso(`${p.name} verificado.`);
      await carregar();
    } catch (e) {
      setErro(`${p.name}: ${e instanceof Error ? e.message : 'falha ao verificar'}`);
      await carregar();
    } finally {
      setVerificando(null);
    }
  }

  const cabecalho = (
    <PageHeader
      titulo="Produtos"
      descricao="Os SaaS que o Cuscuz administra. Aqui se liga cada produto ao Cuscuz e se decide se as compras liberam acesso sozinhas."
      acoes={
        <button type="button" onClick={() => setCriando(true)} className={shellPrimaryButton}>
          <Plus size={15} aria-hidden /> Novo produto
        </button>
      }
      ajuda={{
        id: 'produtos',
        passos: [
          { titulo: 'Cadastre o produto', texto: 'Nome, endereço e os gateways que o vendem. Ele nasce com a entrega desligada.' },
          {
            titulo: 'Cole a chave de API',
            texto: 'É a CUSCUZ_API_KEY configurada no próprio produto. Fica guardada no cofre e nunca é exibida de volta.',
          },
          {
            titulo: 'Verifique a conexão',
            texto: 'O Cuscuz chama o produto e descobre o que ele sabe fazer: criar conta, trocar plano, cortar acesso…',
          },
          {
            titulo: 'Ligue a entrega',
            texto: 'Comece em Sombra para conferir sem risco. Quando os registros baterem, passe para Aplicando.',
          },
        ],
        rodape: (
          <>
            Os endereços de webhook ficam em <Link href="/painel/integracao" className="underline">Integração</Link> —
            é um só por gateway, para todos os produtos.
          </>
        ),
      }}
    />
  );

  const modais = (
    <>
      <Modal
        aberto={criando}
        onFechar={() => setCriando(false)}
        titulo="Novo produto"
        descricao="Entrega e e-mail nascem desligados. Ligar é uma decisão separada, depois de conferir a integração."
        largura="max-w-2xl"
      >
        <NovoProduto
          gateways={gateways}
          onCancelar={() => setCriando(false)}
          onCriado={(m) => {
            setCriando(false);
            setAviso(m);
            void carregar();
          }}
        />
      </Modal>
      <Modal
        aberto={editando != null}
        onFechar={() => setEditando(null)}
        titulo={editando ? `Editar ${editando.name}` : ''}
        largura="max-w-2xl"
      >
        {editando && (
          <EditarProduto
            produto={editando}
            gateways={gateways}
            onFechar={() => setEditando(null)}
            onSalvo={(m) => {
              setAviso(m);
              setEditando(null);
              void carregar();
            }}
          />
        )}
      </Modal>
    </>
  );

  if (!produtos) {
    return (
      <>
        {cabecalho}
        {erro ? <Aviso tom="danger" titulo="Não foi possível carregar os produtos">{erro}</Aviso> : <Esqueleto linhas={3} />}
      </>
    );
  }

  const ativos = produtos.filter((p) => p.integracao.ativa).length;
  const aplicando = produtos.filter((p) => p.delivery_mode === 'apply' || p.delivery_mode === 'hosted').length;

  return (
    <>
      {cabecalho}
      {modais}

      <div className="space-y-5">
        {erro && <Aviso tom="danger" onFechar={() => setErro(null)}>{erro}</Aviso>}
        {aviso && <Aviso tom="ok" onFechar={() => setAviso(null)}>{aviso}</Aviso>}

        {produtos.length === 0 ? (
          <div className="rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)]">
            <Vazio
              icone={Boxes}
              titulo="Nenhum produto cadastrado"
              acao={
                <button type="button" onClick={() => setCriando(true)} className={shellPrimaryButton}>
                  <Plus size={15} aria-hidden /> Cadastrar o primeiro
                </button>
              }
            >
              Cada SaaS vendido pelos gateways precisa existir aqui para que as compras sejam reconhecidas.
            </Vazio>
          </div>
        ) : (
          <>
            <GradeNumeros
              itens={[
                { rotulo: 'Produtos', valor: produtos.length, detalhe: `${produtos.filter((p) => p.is_active).length} ativos` },
                { rotulo: 'Integração completa', valor: ativos, tom: ativos === produtos.length ? 'ok' : 'neutro', detalhe: 'os 3 passos concluídos' },
                {
                  rotulo: 'Pendentes',
                  valor: produtos.length - ativos,
                  tom: produtos.length - ativos > 0 ? 'warn' : 'neutro',
                  detalhe: 'algum passo faltando',
                },
                { rotulo: 'Entregando compras', valor: aplicando, tom: aplicando > 0 ? 'ok' : 'neutro', detalhe: 'Aplicando ou Hospedado' },
              ]}
            />

            {produtos.map((p) => {
              const i = p.integracao;
              const passosFeitos = [i.tem_credencial, i.contrato_ok, i.saude_ok].filter(Boolean).length;
              const modoAtual = modosDo(p).find((m) => m.valor === p.delivery_mode);
              const editavel = modoAtual != null;
              const leitura = p.capacidades.filter((c) => CAPACIDADE[c]?.grupo !== 'acao');
              const acoes = p.capacidades.filter((c) => CAPACIDADE[c]?.grupo === 'acao');
              const cor = p.brand_primary_color && /^#[0-9a-f]{6}$/i.test(p.brand_primary_color) ? p.brand_primary_color : null;

              return (
                <article
                  key={p.id}
                  className={`overflow-hidden rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none ${
                    p.is_active ? '' : 'opacity-75'
                  }`}
                >
                  {/* ─── Cabeçalho ─── */}
                  <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[15px] font-semibold text-white"
                        style={{ background: cor ?? '#0b1c42' }}
                      >
                        {p.name.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <h2 className="flex flex-wrap items-center gap-2 text-[16px] font-medium">
                          {p.name}
                          {!p.is_active ? (
                            <Pill tom="neutro">Inativo</Pill>
                          ) : i.ativa ? (
                            <Pill tom="ok" ponto>Integração completa</Pill>
                          ) : (
                            <Pill tom="warn" ponto>
                              {passosFeitos} de 3 passos
                            </Pill>
                          )}
                        </h2>
                        <a
                          href={p.base_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-0.5 inline-flex max-w-full items-center gap-1 truncate text-xs text-muted-foreground hover:text-foreground hover:underline"
                        >
                          {p.base_url.replace(/^https?:\/\//, '')}
                          <ExternalLink size={11} aria-hidden />
                        </a>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void verificar(p)}
                        disabled={verificando === p.slug}
                        title="Chama o produto agora e atualiza o que ele declara"
                        className={shellSecondaryButton}
                      >
                        <RefreshCw size={14} aria-hidden className={verificando === p.slug ? 'animate-spin' : ''} />
                        {verificando === p.slug ? 'Verificando…' : 'Verificar'}
                      </button>
                      <button type="button" onClick={() => setEditando(p)} className={shellSecondaryButton}>
                        <Pencil size={14} aria-hidden /> Editar
                      </button>
                    </div>
                  </div>

                  {/* ─── Os três passos ─── */}
                  <ol className="flex flex-col gap-px border-y border-[var(--card-border)] bg-[var(--card-border)] md:flex-row">
                    <Passo
                      n={1}
                      feito={i.tem_credencial}
                      titulo="Chave de API"
                      detalhe={i.tem_credencial ? 'Guardada no cofre.' : 'O Cuscuz ainda não tem como falar com o produto.'}
                      acao={
                        !i.tem_credencial && (
                          <button type="button" onClick={() => setEditando(p)} className={botaoPasso}>
                            <KeyRound size={13} aria-hidden /> Cadastrar chave
                          </button>
                        )
                      }
                    />
                    <Passo
                      n={2}
                      feito={i.contrato_ok}
                      titulo="Conector"
                      detalhe={
                        i.contrato_ok
                          ? `Contrato v${p.contract_version} publicado pelo produto.`
                          : 'O produto ainda não publicou o conector v1 — é um ajuste no código dele.'
                      }
                      acao={
                        !i.contrato_ok &&
                        i.tem_credencial && (
                          <button type="button" onClick={() => void verificar(p)} disabled={verificando === p.slug} className={botaoPasso}>
                            <Plug size={13} aria-hidden /> Checar de novo
                          </button>
                        )
                      }
                    />
                    <Passo
                      n={3}
                      feito={i.saude_ok}
                      titulo="Respondendo"
                      detalhe={
                        i.verificada_em ? (
                          <>
                            {i.saude_ok ? 'Respondeu' : 'Falhou'} {haQuanto(i.verificada_em)}
                            {i.latencia_ms != null && ` · ${i.latencia_ms} ms`}
                          </>
                        ) : (
                          'Nunca foi verificado.'
                        )
                      }
                      acao={
                        !i.saude_ok &&
                        i.tem_credencial && (
                          <button type="button" onClick={() => void verificar(p)} disabled={verificando === p.slug} className={botaoPasso}>
                            <Stethoscope size={13} aria-hidden /> Verificar agora
                          </button>
                        )
                      }
                    />
                  </ol>

                  {i.erro && !i.saude_ok && (
                    <div className="border-b border-[var(--card-border)] bg-cz-danger/[0.05] px-5 py-2.5 text-[12.5px] text-cz-danger">
                      <span className="font-medium">Última resposta do produto:</span> <code className="break-all">{i.erro}</code>
                    </div>
                  )}

                  {/* ─── Entrega ─── */}
                  <div className="grid gap-4 px-5 py-4 lg:grid-cols-[auto_1fr] lg:items-center">
                    <div>
                      <p className="mb-1.5 text-[12.5px] font-medium text-muted">Entrega de compras</p>
                      {editavel ? (
                        <Segmentado
                          rotulo={`Entrega de compras do ${p.name}`}
                          tamanho="sm"
                          valor={p.delivery_mode as Modo}
                          onChange={(m) => void trocarEntrega(p, m)}
                          opcoes={modosDo(p).map((m) => ({ valor: m.valor, rotulo: m.rotulo }))}
                        />
                      ) : (
                        <Pill tom="neutro">Reenvio bruto</Pill>
                      )}
                    </div>
                    <p className="text-[13px] leading-relaxed text-muted lg:pt-5">
                      {mudandoEntrega === p.slug
                        ? 'Salvando…'
                        : (modoAtual?.explicacao ?? 'Modo legado: os eventos são reenviados ao produto sem tradução.')}
                    </p>
                  </div>

                  {/* ─── Capacidades ─── */}
                  {p.capacidades.length > 0 && (
                    <div className="border-t border-[var(--card-border)]">
                      <button
                        type="button"
                        onClick={() => setCapsAbertas(capsAbertas === p.slug ? null : p.slug)}
                        aria-expanded={capsAbertas === p.slug}
                        className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left text-[13px] text-muted transition hover:bg-surface-hover/60 hover:text-foreground"
                      >
                        <span>
                          O que o Cuscuz consegue fazer neste produto{' '}
                          <span className="text-muted-foreground">
                            · {acoes.length} ações, {leitura.length} leituras
                          </span>
                        </span>
                        <ChevronDown size={15} aria-hidden className={`transition ${capsAbertas === p.slug ? 'rotate-180' : ''}`} />
                      </button>
                      {capsAbertas === p.slug && (
                        <div className="grid gap-4 px-5 pb-4 sm:grid-cols-2">
                          {[
                            { titulo: 'Ações no produto', lista: acoes },
                            { titulo: 'Dados que o Cuscuz lê', lista: leitura },
                          ].map((g) => (
                            <div key={g.titulo}>
                              <p className="mb-2 text-[12px] font-medium text-muted-foreground">{g.titulo}</p>
                              <div className="flex flex-wrap gap-1.5">
                                {g.lista.length === 0 && <span className="text-xs text-muted-foreground">nenhuma</span>}
                                {g.lista.map((c) => (
                                  <Pill key={c} tom="neutro">
                                    {CAPACIDADE[c]?.rotulo ?? c}
                                  </Pill>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </>
        )}
      </div>
    </>
  );
}
