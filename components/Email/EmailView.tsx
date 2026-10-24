'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Download, Plus, RefreshCw, Settings2 } from 'lucide-react';
import { shellInput, shellLabel, shellPanel, shellPrimaryButton, shellSecondaryButton, shellTabActive, shellTabInactive } from '@/lib/shellStyles';
import { ATRASOS, CORPO_PADRAO, EVENTOS, VARIAVEIS, rotuloDoAtraso, rotuloDoEvento } from '@/lib/email/eventos';
import EditorTemplate from '@/components/Email/EditorTemplate';
import ComposerCampanha from '@/components/Email/ComposerCampanha';
import PreviaEmail from '@/components/Email/PreviaEmail';
import ContasSmtp from '@/components/Email/ContasSmtp';
import Envios from '@/components/Email/Envios';
import EnviosAoVivo from '@/components/Email/EnviosAoVivo';

interface Produto { slug: string; name: string }

interface TemplateLinha {
  key: string;
  name: string;
  subject: string;
  enabled: boolean;
  toggleable: boolean;
  variables: string[];
  trigger: string | null;
  events: string[];
  origem: 'produto' | 'padrao' | 'codigo';
}

interface Campanha {
  id: string;
  name: string;
  event_type: string;
  delay_minutes: number;
  subject: string;
  active: boolean;
  stop_if_converted: boolean;
  products: { slug: string; name: string } | null;
}

const ORIGEM: Record<TemplateLinha['origem'], { rotulo: string; titulo: string }> = {
  produto: { rotulo: 'personalizado', titulo: 'Este produto tem um texto próprio' },
  padrao: { rotulo: 'padrão', titulo: 'Herdado do texto que vale para todos os produtos' },
  codigo: { rotulo: 'do código', titulo: 'Ainda não existe linha no banco; vale a reserva do código' },
};

/**
 * Três telas de trabalho e um menu de configuração.
 *
 * Eram seis abas do mesmo peso, e quem queria só mandar uma campanha passava
 * por Contas, Importar e Disparos sem precisar delas. Agora o dia a dia é
 * Campanha / Templates / Automações; Contas de envio, Acompanhamento e
 * Importação são configuração e ficam atrás de um único botão.
 */
type Aba = 'campanhas' | 'templates' | 'automacoes' | 'contas' | 'envios' | 'importar';

const PRINCIPAIS: { id: Aba; rotulo: string }[] = [
  { id: 'campanhas', rotulo: 'Campanha' },
  { id: 'templates', rotulo: 'Templates' },
  { id: 'automacoes', rotulo: 'Automações por evento' },
];

const CONFIGURACAO: { id: Aba; rotulo: string }[] = [
  { id: 'contas', rotulo: 'Contas de envio' },
  { id: 'envios', rotulo: 'Acompanhar envios' },
  { id: 'importar', rotulo: 'Importar do produto' },
];

const CORPO_NOVA_AUTOMACAO = {
  name: '',
  event_type: EVENTOS[0]!.valor as string,
  delay_minutes: 0,
  subject: '',
  body_html: CORPO_PADRAO,
  stop_if_converted: true,
};

export default function EmailView() {
  const [aba, setAba] = useState<Aba>('campanhas');
  const [menuAberto, setMenuAberto] = useState(false);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [produto, setProduto] = useState<string>('');
  const [templates, setTemplates] = useState<TemplateLinha[] | null>(null);
  const [campanhas, setCampanhas] = useState<Campanha[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [criando, setCriando] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [nova, setNova] = useState(CORPO_NOVA_AUTOMACAO);

  const carregarTemplates = useCallback(async (slug: string) => {
    const res = await fetch(`/api/admin/email/templates${slug ? `?produto=${slug}` : ''}`);
    const json = (await res.json()) as { ok: boolean; data?: { produtos: Produto[]; templates: TemplateLinha[] }; error?: string };
    if (!json.ok || !json.data) { setErro(json.error || 'Falha ao carregar'); return; }
    setProdutos(json.data.produtos);
    setTemplates(json.data.templates);
  }, []);

  const carregarCampanhas = useCallback(async (slug: string) => {
    const res = await fetch(`/api/admin/email/campanhas${slug ? `?produto=${slug}` : ''}`);
    const json = (await res.json()) as { ok: boolean; data?: { campanhas: Campanha[]; produtos: Produto[] }; error?: string };
    if (!json.ok || !json.data) { setErro(json.error || 'Falha ao carregar'); return; }
    setCampanhas(json.data.campanhas);
    if (json.data.produtos.length) setProdutos(json.data.produtos);
  }, []);

  // A lista de produtos vem junto da primeira chamada; sem ela o seletor ficaria vazio.
  useEffect(() => { void carregarTemplates(''); }, [carregarTemplates]);

  useEffect(() => {
    if (!produto) return;
    if (aba === 'templates') void carregarTemplates(produto);
    if (aba === 'automacoes') void carregarCampanhas(produto);
  }, [aba, produto, carregarTemplates, carregarCampanhas]);

  /*
   * Campanha, Templates e Automações sempre trabalham sobre UM produto: o
   * remetente, a marca e o texto são dele. Escolher o primeiro já na entrada
   * tira o passo invisível de descobrir que o seletor do topo destrava a tela.
   */
  useEffect(() => {
    if (!produto && produtos.length > 0) setProduto(produtos[0]!.slug);
  }, [produto, produtos]);

  // Trocar de produto fecha o editor: o texto aberto era de outro.
  useEffect(() => { setEditando(null); }, [produto]);

  function irPara(a: Aba) {
    setAba(a); setMenuAberto(false); setErro(null); setAviso(null);
  }

  async function importar(slug: string) {
    setErro(null); setAviso(null); setOcupado(true);
    try {
      const res = await fetch('/api/admin/email/importar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ produto: slug }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { templates: number; contas_smtp: number; campanhas: number; avisos: string[] };
        error?: string;
      };
      if (!json.ok || !json.data) throw new Error(json.error || 'Falha ao importar');
      setAviso(
        `Importado de ${slug}: ${json.data.templates} template(s), ${json.data.contas_smtp} conta(s) SMTP, ${json.data.campanhas} campanha(s). ${json.data.avisos.join(' ')}`,
      );
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao importar');
    } finally {
      setOcupado(false);
    }
  }

  async function criarAutomacao(e: React.FormEvent) {
    e.preventDefault();
    if (!produto) { setErro('Escolha o produto da automação'); return; }
    setErro(null); setOcupado(true);
    try {
      const res = await fetch('/api/admin/email/campanhas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...nova, produto, use_brand_layout: true, active: false }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Falha ao criar');
      setCriando(false);
      setNova(CORPO_NOVA_AUTOMACAO);
      setAviso('Automação criada DESATIVADA. Revise o texto e ligue quando estiver pronta.');
      await carregarCampanhas(produto);
    } catch (e2) {
      setErro(e2 instanceof Error ? e2.message : 'Falha ao criar');
    } finally {
      setOcupado(false);
    }
  }

  const naConfiguracao = CONFIGURACAO.some((c) => c.id === aba);
  // Sem produto, as telas que dependem dele ainda não têm o que mostrar.
  const aguardandoProduto = !produto && ['campanhas', 'templates', 'automacoes'].includes(aba);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--card-border)] p-1">
          {PRINCIPAIS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => irPara(a.id)}
              className={`rounded px-3 py-1.5 text-sm transition ${aba === a.id ? shellTabActive : shellTabInactive}`}
            >
              {a.rotulo}
            </button>
          ))}

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuAberto((v) => !v)}
              aria-expanded={menuAberto}
              aria-haspopup="menu"
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-sm transition ${naConfiguracao ? shellTabActive : shellTabInactive}`}
            >
              <Settings2 size={14} aria-hidden />
              {naConfiguracao ? CONFIGURACAO.find((c) => c.id === aba)!.rotulo : 'Configuração'}
              <ChevronDown size={13} aria-hidden />
            </button>
            {menuAberto && (
              <div
                role="menu"
                className="absolute left-0 top-full z-20 mt-1 min-w-[200px] rounded-lg border border-[var(--card-border)] bg-[var(--card-bg)] p-1 shadow-xl"
              >
                {CONFIGURACAO.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="menuitem"
                    onClick={() => irPara(c.id)}
                    className={`block w-full rounded px-3 py-2 text-left text-sm transition ${aba === c.id ? shellTabActive : shellTabInactive}`}
                  >
                    {c.rotulo}
                  </button>
                ))}
              </div>
            )}
          </div>
        </nav>

        {!naConfiguracao && (
          <label className="flex items-center gap-2 text-sm">
            <span className="text-xs uppercase tracking-wider text-muted-foreground">Produto</span>
            <select
              value={produto}
              onChange={(e) => setProduto(e.target.value)}
              aria-label="Produto"
              className="rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-sm"
            >
              {produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
            </select>
          </label>
        )}
      </div>

      {erro && <p className="text-sm text-cz-danger">{erro}</p>}
      {aviso && (
        <p className="rounded-lg border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] px-4 py-3 text-sm leading-relaxed">
          {aviso}
        </p>
      )}

      {aguardandoProduto && <p className="text-sm text-muted-foreground">Carregando produtos…</p>}

      {/* ─── Campanha ─── */}
      {aba === 'campanhas' && produto && <ComposerCampanha produto={produto} />}

      {/* ─── Templates: lista à esquerda, editor com prévia à direita ─── */}
      {aba === 'templates' && produto && (
        <div className="grid gap-4 lg:h-[calc(100dvh-13rem)] lg:min-h-[560px] lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]">
          <section className={`${editando ? 'hidden lg:flex' : 'flex'} min-h-0 flex-col rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)]`}>
            <p className="border-b border-[var(--card-border)] px-4 py-3 text-xs leading-relaxed text-muted">
              Clique num template para editar. O texto é só deste produto — os outros não são afetados.
            </p>
            {!templates ? (
              <p className="p-4 text-sm text-muted-foreground">Carregando…</p>
            ) : (
              <ul className="min-h-0 flex-1 divide-y divide-[var(--card-border)] overflow-y-auto">
                {templates.map((t) => (
                  <li key={t.key}>
                    <button
                      type="button"
                      onClick={() => setEditando(t.key)}
                      className={`block w-full px-4 py-3 text-left transition hover:bg-surface-hover ${editando === t.key ? 'bg-[var(--cz-accent-bg)]' : ''}`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">{t.name}</span>
                        <span className="flex shrink-0 items-center gap-1.5 text-[11px]">
                          <span title={ORIGEM[t.origem].titulo} className="text-muted-foreground">{ORIGEM[t.origem].rotulo}</span>
                          {t.enabled
                            ? <span className="text-cz-ok">ativo</span>
                            : <span className="text-muted-foreground">desligado</span>}
                        </span>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">{t.subject}</span>
                      <span className="mt-1 flex flex-wrap gap-1">
                        {t.events.length > 0 ? t.events.map((ev) => (
                          <span key={ev} className="rounded bg-[var(--cz-accent-bg)] px-1.5 py-0.5 text-[11px]">{rotuloDoEvento(ev)}</span>
                        )) : (
                          <span
                            className="text-[11px] text-muted-foreground"
                            title="Não é disparado por evento de faturamento — sai quando o produto pede, como na recuperação de senha"
                          >
                            sob demanda
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={`${editando ? 'flex' : 'hidden lg:flex'} min-h-0 flex-col overflow-y-auto rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] p-4`}>
            {editando ? (
              <EditorTemplate
                chave={editando}
                produto={produto}
                onFechar={() => setEditando(null)}
                onSalvo={() => { setAviso('Template salvo. A versão anterior ficou guardada.'); void carregarTemplates(produto); }}
              />
            ) : (
              <p className="m-auto max-w-xs text-center text-sm text-muted-foreground">
                Escolha um template na lista para editar e ver a prévia ao vivo.
              </p>
            )}
          </section>
        </div>
      )}

      {/* ─── Automações por evento ─── */}
      {aba === 'automacoes' && produto && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="max-w-2xl text-sm leading-relaxed text-muted">
              Disparadas por evento de pagamento, com atraso opcional — é como se monta régua de
              carrinho abandonado ou de inadimplência sem escrever código.
            </p>
            <button type="button" onClick={() => setCriando((c) => !c)} className={shellPrimaryButton}>
              <Plus size={14} aria-hidden /> Nova automação
            </button>
          </div>

          {criando && (
            <form onSubmit={criarAutomacao} className="grid gap-4 xl:grid-cols-2">
              <div className={`${shellPanel} space-y-4`}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="c-nome" className={shellLabel}>Nome</label>
                    <input id="c-nome" required value={nova.name}
                      onChange={(e) => setNova({ ...nova, name: e.target.value })}
                      placeholder="Carrinho abandonado — 1º aviso" className={shellInput} />
                  </div>
                  <div>
                    <label htmlFor="c-evento" className={shellLabel}>Disparar quando</label>
                    <select id="c-evento" value={nova.event_type}
                      onChange={(e) => setNova({ ...nova, event_type: e.target.value })} className={shellInput}>
                      {EVENTOS.map((e) => <option key={e.valor} value={e.valor}>{e.rotulo}</option>)}
                    </select>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {EVENTOS.find((e) => e.valor === nova.event_type)?.explicacao}
                    </p>
                  </div>
                  <div>
                    <label htmlFor="c-atraso" className={shellLabel}>Quando enviar</label>
                    <select id="c-atraso" value={nova.delay_minutes}
                      onChange={(e) => setNova({ ...nova, delay_minutes: Number(e.target.value) })} className={shellInput}>
                      {ATRASOS.map((a) => <option key={a.minutos} value={a.minutos}>{a.rotulo}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="c-assunto" className={shellLabel}>Assunto</label>
                    <input id="c-assunto" required value={nova.subject}
                      onChange={(e) => setNova({ ...nova, subject: e.target.value })}
                      placeholder="{{PrimeiroNome}}, seu Pix ainda está valendo" className={shellInput} />
                  </div>
                </div>

                <div>
                  <label htmlFor="c-corpo" className={shellLabel}>Corpo (HTML)</label>
                  <textarea id="c-corpo" required rows={12} value={nova.body_html}
                    onChange={(e) => setNova({ ...nova, body_html: e.target.value })}
                    className={`${shellInput} font-mono text-xs`} />
                  <p className="mt-2 text-xs text-muted-foreground">
                    Variáveis: {VARIAVEIS.map((v) => `{{${v.nome}}}`).join(' · ')}
                  </p>
                </div>

                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={nova.stop_if_converted}
                    onChange={(e) => setNova({ ...nova, stop_if_converted: e.target.checked })} className="mt-1" />
                  <span>
                    Não enviar se o cliente já tiver pago
                    <span className="block text-xs text-muted-foreground">
                      Evita cobrar quem converteu entre o evento e o envio.
                    </span>
                  </span>
                </label>

                <div className="flex gap-2">
                  <button type="submit" disabled={ocupado} className={shellPrimaryButton}>
                    {ocupado ? 'Criando…' : 'Criar desativada'}
                  </button>
                  <button type="button" onClick={() => setCriando(false)} className={shellSecondaryButton}>
                    Cancelar
                  </button>
                </div>
              </div>

              <div className={`${shellPanel} flex min-h-[420px] flex-col`}>
                <PreviaEmail
                  produto={produto}
                  subject={nova.subject}
                  bodyHtml={nova.body_html}
                  useBrandLayout
                  className="flex-1"
                />
              </div>
            </form>
          )}

          <div className={shellPanel}>
            {!campanhas ? (
              <p className="text-sm text-muted-foreground">Carregando…</p>
            ) : campanhas.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma automação ainda.</p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--card-border)] text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-3 py-3">Automação</th>
                    <th className="px-3 py-3">Evento</th>
                    <th className="px-3 py-3">Quando</th>
                    <th className="px-3 py-3">Ativa</th>
                  </tr>
                </thead>
                <tbody>
                  {campanhas.map((c) => (
                    <tr key={c.id} className="border-t border-[var(--card-border)]">
                      <td className="px-3 py-3">
                        <span className="font-medium">{c.name}</span>
                        <span className="block max-w-[420px] truncate text-xs text-muted-foreground">{c.subject}</span>
                        {c.products && <span className="block text-xs text-muted-foreground">{c.products.name}</span>}
                      </td>
                      <td className="px-3 py-3 text-xs">{rotuloDoEvento(c.event_type)}</td>
                      <td className="px-3 py-3 text-xs">{rotuloDoAtraso(c.delay_minutes)}</td>
                      <td className="px-3 py-3 text-xs">
                        {c.active ? <span className="text-cz-ok">sim</span> : <span className="text-muted-foreground">não</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {aba === 'contas' && <ContasSmtp />}

      {aba === 'envios' && <Envios produto="" />}

      {/* ─── Importar ─── */}
      {aba === 'importar' && (
        <section className={shellPanel}>
          <h2 className="text-sm font-semibold">Trazer o que o produto já tem</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
            Importa os textos que foram personalizados no produto, os metadados das contas SMTP e as
            campanhas por evento. Os templates que não foram alterados lá já estão aqui idênticos —
            a semente do Cuscuz saiu do mesmo arquivo.
          </p>

          <ul className="mt-4 space-y-2 text-sm leading-relaxed text-muted">
            <li>
              <strong>Senhas de SMTP não vêm.</strong> As contas entram desativadas, para você
              cadastrar a senha — e vale usar caixas próprias: enquanto os dois sistemas enviarem,
              dois contadores contra o mesmo teto diário da Hostinger estouram o limite e a caixa é
              bloqueada, derrubando a recuperação de senha de todos os produtos de uma vez.
            </li>
            <li>
              <strong>Campanhas entram desativadas.</strong> Ligar as duas pontas faz o cliente
              receber cada e-mail duas vezes: o controle de duplicata é por banco, e são dois bancos.
            </li>
          </ul>

          <div className="mt-5 space-y-2">
            {produtos.map((p) => (
              <div key={p.slug} className="flex items-center justify-between gap-3 rounded-lg border border-[var(--card-border)] px-4 py-3">
                <span className="text-sm font-medium">{p.name}</span>
                <button type="button" onClick={() => importar(p.slug)} disabled={ocupado} className={shellSecondaryButton}>
                  <Download size={14} aria-hidden /> {ocupado ? 'Importando…' : 'Importar'}
                </button>
              </div>
            ))}
            {produtos.length === 0 && (
              <button type="button" onClick={() => carregarTemplates('')} className={shellSecondaryButton}>
                <RefreshCw size={14} aria-hidden /> Carregar produtos
              </button>
            )}
          </div>
        </section>
      )}

      {/* Abaixo do trabalho do dia, e não acima: quem abre a página vem montar
          uma campanha; o acompanhamento fica à mão logo depois. */}
      {aba !== 'envios' && <EnviosAoVivo onVerTudo={() => irPara('envios')} />}
    </div>
  );
}
