'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  FileText,
  Megaphone,
  Pencil,
  Plus,
  RefreshCw,
  Settings2,
  Workflow,
} from 'lucide-react';
import { shellInput, shellLabel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';
import { ATRASOS, CORPO_PADRAO, EVENTOS, VARIAVEIS, rotuloDoAtraso, rotuloDoEvento } from '@/lib/email/eventos';
import EditorTemplate from '@/components/Email/EditorTemplate';
import ComposerCampanha from '@/components/Email/ComposerCampanha';
import PreviaEmail from '@/components/Email/PreviaEmail';
import ContasSmtp from '@/components/Email/ContasSmtp';
import Envios from '@/components/Email/Envios';
import EnviosAoVivo from '@/components/Email/EnviosAoVivo';
import { Abas, Aviso, Esqueleto, Interruptor, PageHeader, Pill, Secao, Vazio, tabela } from '@/components/ui/painel';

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

interface FormAutomacao {
  name: string;
  event_type: string;
  delay_minutes: number;
  subject: string;
  body_html: string;
  stop_if_converted: boolean;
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
 *
 * Cada aba diz, logo abaixo, o que ela faz: "Templates" e "Automações" eram
 * indistinguíveis para quem não sabia que um é o e-mail que o sistema manda
 * sozinho e o outro é a régua montada por evento de pagamento.
 */
type Aba = 'campanhas' | 'templates' | 'automacoes' | 'contas' | 'envios' | 'importar';

const DESCRICAO: Record<Aba, string> = {
  campanhas: 'Envio avulso para uma lista: escolha o público, escreva a mensagem, confira a prévia e dispare. Para novidades, promoções e comunicados.',
  templates: 'Os e-mails que o sistema manda sozinho — boas-vindas, recuperação de senha, recibo. Cada produto pode ter o próprio texto.',
  automacoes: 'Réguas disparadas por um evento de pagamento, com atraso opcional: carrinho abandonado, Pix não pago, renovação recusada.',
  contas: 'As caixas de e-mail (SMTP) que fazem o envio, com o limite diário de cada uma.',
  envios: 'Tudo o que saiu, falhou ou está na fila — por produto, campanha e destinatário.',
  importar: 'Traz para o Cuscuz os textos, contas e campanhas que já existiam dentro de cada produto.',
};

const CONFIGURACAO: { id: Aba; rotulo: string }[] = [
  { id: 'contas', rotulo: 'Caixas de envio' },
  { id: 'envios', rotulo: 'Acompanhar envios' },
  { id: 'importar', rotulo: 'Importar do produto' },
];

const FORM_VAZIO: FormAutomacao = {
  name: '',
  event_type: EVENTOS[0]!.valor as string,
  delay_minutes: 0,
  subject: '',
  body_html: CORPO_PADRAO,
  stop_if_converted: true,
};

/** Formulário de automação — o mesmo para criar e para editar. */
function EditorAutomacao({
  produto,
  inicial,
  editando,
  ocupado,
  onSalvar,
  onCancelar,
}: {
  produto: string;
  inicial: FormAutomacao;
  editando: boolean;
  ocupado: boolean;
  onSalvar: (f: FormAutomacao) => void;
  onCancelar: () => void;
}) {
  const [f, setF] = useState(inicial);
  const evento = EVENTOS.find((e) => e.valor === f.event_type);
  const permiteParar = Boolean(evento?.convertePor?.length);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSalvar(f);
      }}
      className="grid gap-4 xl:grid-cols-2"
    >
      <Secao titulo={editando ? 'Editar automação' : 'Nova automação'} descricao={editando ? undefined : 'Nasce desligada: revise o texto e a prévia antes de ligar.'}>
        <div className="space-y-4">
          <div>
            <label htmlFor="c-nome" className={shellLabel}>Nome interno</label>
            <input id="c-nome" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })}
              placeholder="Carrinho abandonado — 1º aviso" className={shellInput} />
          </div>

          {/* Gatilho em forma de frase: "Quando X acontecer, enviar Y". */}
          <div className="rounded-xl border border-[var(--card-border)] bg-[var(--shell-main)]/50 p-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="c-evento" className={shellLabel}>Quando</label>
                <select id="c-evento" value={f.event_type} onChange={(e) => setF({ ...f, event_type: e.target.value })} className={shellInput}>
                  {EVENTOS.map((e) => <option key={e.valor} value={e.valor}>{e.rotulo}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="c-atraso" className={shellLabel}>Enviar</label>
                <select id="c-atraso" value={f.delay_minutes} onChange={(e) => setF({ ...f, delay_minutes: Number(e.target.value) })} className={shellInput}>
                  {ATRASOS.map((a) => <option key={a.minutos} value={a.minutos}>{a.rotulo}</option>)}
                  {!ATRASOS.some((a) => a.minutos === f.delay_minutes) && (
                    <option value={f.delay_minutes}>{rotuloDoAtraso(f.delay_minutes)}</option>
                  )}
                </select>
              </div>
            </div>
            {evento?.explicacao && <p className="mt-2 text-xs text-muted-foreground">{evento.explicacao}</p>}
            {permiteParar && (
              <label className="mt-3 flex items-start gap-2.5 text-sm">
                <input type="checkbox" checked={f.stop_if_converted} onChange={(e) => setF({ ...f, stop_if_converted: e.target.checked })}
                  className="mt-1 accent-[var(--cz-accent-dark)]" />
                <span>
                  Cancelar se o cliente pagar antes do envio
                  <span className="block text-xs text-muted-foreground">Evita cobrar quem já converteu entre o evento e o e-mail.</span>
                </span>
              </label>
            )}
          </div>

          <div>
            <label htmlFor="c-assunto" className={shellLabel}>Assunto</label>
            <input id="c-assunto" required value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })}
              placeholder="{{PrimeiroNome}}, seu Pix ainda está valendo" className={shellInput} />
          </div>

          <div>
            <label htmlFor="c-corpo" className={shellLabel}>Mensagem (HTML)</label>
            <textarea id="c-corpo" required rows={12} value={f.body_html} onChange={(e) => setF({ ...f, body_html: e.target.value })}
              className={`${shellInput} font-mono text-xs`} />
            <p className="mt-2 flex flex-wrap gap-1 text-xs text-muted-foreground">
              <span className="mr-1">Variáveis:</span>
              {VARIAVEIS.map((v) => (
                <button
                  key={v.nome}
                  type="button"
                  title={v.descricao}
                  onClick={() => setF({ ...f, body_html: `${f.body_html}{{${v.nome}}}` })}
                  className="rounded bg-foreground/[0.06] px-1.5 py-0.5 font-mono text-[11px] transition hover:bg-[var(--cz-accent-bg)]"
                >
                  {`{{${v.nome}}}`}
                </button>
              ))}
            </p>
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--card-border)] pt-4">
            <button type="button" onClick={onCancelar} className={shellSecondaryButton}>Cancelar</button>
            <button type="submit" disabled={ocupado} className={shellPrimaryButton}>
              {ocupado ? 'Salvando…' : editando ? 'Salvar alterações' : 'Criar desligada'}
            </button>
          </div>
        </div>
      </Secao>

      <Secao titulo="Prévia" descricao="Como o cliente vai ver, com dados de exemplo." corpo="flex min-h-[480px] flex-col p-4">
        <PreviaEmail produto={produto} subject={f.subject} bodyHtml={f.body_html} useBrandLayout className="flex-1" />
      </Secao>
    </form>
  );
}

export default function EmailView() {
  const [aba, setAba] = useState<Aba>('campanhas');
  const [menuAberto, setMenuAberto] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [produto, setProduto] = useState<string>('');
  const [templates, setTemplates] = useState<TemplateLinha[] | null>(null);
  const [campanhas, setCampanhas] = useState<Campanha[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [formAutomacao, setFormAutomacao] = useState<{ id: string | null; dados: FormAutomacao } | null>(null);
  const [editando, setEditando] = useState<string | null>(null);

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
    if (aba === 'automacoes') { setCampanhas(null); void carregarCampanhas(produto); }
  }, [aba, produto, carregarTemplates, carregarCampanhas]);

  /*
   * Campanha, Templates e Automações sempre trabalham sobre UM produto: o
   * remetente, a marca e o texto são dele. Escolher o primeiro já na entrada
   * tira o passo invisível de descobrir que o seletor do topo destrava a tela.
   */
  useEffect(() => {
    if (!produto && produtos.length > 0) setProduto(produtos[0]!.slug);
  }, [produto, produtos]);

  // Trocar de produto fecha os editores: o texto aberto era de outro.
  useEffect(() => { setEditando(null); setFormAutomacao(null); }, [produto]);

  useEffect(() => {
    if (!menuAberto) return;
    const fora = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuAberto(false); };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc); };
  }, [menuAberto]);

  function irPara(a: Aba) {
    setAba(a); setMenuAberto(false); setErro(null); setAviso(null);
  }

  async function importar(slug: string) {
    setErro(null); setAviso(null); setOcupado(`importar:${slug}`);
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
        `Importado de ${produtos.find((p) => p.slug === slug)?.name ?? slug}: ${json.data.templates} template(s), ${json.data.contas_smtp} caixa(s) de envio, ${json.data.campanhas} automação(ões). ${json.data.avisos.join(' ')}`,
      );
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao importar');
    } finally {
      setOcupado(null);
    }
  }

  async function abrirEdicao(c: Campanha) {
    setErro(null);
    setOcupado(`abrir:${c.id}`);
    try {
      const res = await fetch(`/api/admin/email/campanhas/${c.id}`);
      const json = (await res.json()) as { ok: boolean; data?: FormAutomacao & { id: string }; error?: string };
      if (!json.ok || !json.data) throw new Error(json.error || 'Falha ao abrir');
      const d = json.data;
      setFormAutomacao({
        id: c.id,
        dados: {
          name: d.name,
          event_type: d.event_type,
          delay_minutes: d.delay_minutes,
          subject: d.subject,
          body_html: d.body_html,
          stop_if_converted: d.stop_if_converted,
        },
      });
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao abrir a automação');
    } finally {
      setOcupado(null);
    }
  }

  async function salvarAutomacao(dados: FormAutomacao) {
    if (!produto || !formAutomacao) return;
    setErro(null); setOcupado('salvar-automacao');
    try {
      const editar = formAutomacao.id != null;
      const res = await fetch(editar ? `/api/admin/email/campanhas/${formAutomacao.id}` : '/api/admin/email/campanhas', {
        method: editar ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editar ? dados : { ...dados, produto, use_brand_layout: true, active: false }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Falha ao salvar');
      setFormAutomacao(null);
      setAviso(editar ? 'Automação salva.' : 'Automação criada desligada. Confira a prévia e ligue na lista quando estiver pronta.');
      await carregarCampanhas(produto);
    } catch (e2) {
      setErro(e2 instanceof Error ? e2.message : 'Falha ao salvar');
    } finally {
      setOcupado(null);
    }
  }

  async function alternarAutomacao(c: Campanha, ligar: boolean) {
    if (
      ligar &&
      !window.confirm(
        `Ligar "${c.name}"?\n\nA partir de agora, todo "${rotuloDoEvento(c.event_type)}" do ${c.products?.name ?? 'produto'} envia este e-mail (${rotuloDoAtraso(c.delay_minutes).toLowerCase()}).`,
      )
    )
      return;
    setErro(null); setOcupado(`toggle:${c.id}`);
    // Otimista: o interruptor responde na hora; se o servidor recusar, volta.
    setCampanhas((l) => l?.map((x) => (x.id === c.id ? { ...x, active: ligar } : x)) ?? l);
    try {
      const res = await fetch(`/api/admin/email/campanhas/${c.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: ligar }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Falha ao alterar');
      setAviso(`"${c.name}" ${ligar ? 'ligada' : 'desligada'}.`);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao alterar');
      setCampanhas((l) => l?.map((x) => (x.id === c.id ? { ...x, active: !ligar } : x)) ?? l);
    } finally {
      setOcupado(null);
    }
  }

  const naConfiguracao = CONFIGURACAO.some((c) => c.id === aba);
  // Sem produto, as telas que dependem dele ainda não têm o que mostrar.
  const aguardandoProduto = !produto && ['campanhas', 'templates', 'automacoes'].includes(aba);
  const nomeProduto = produtos.find((p) => p.slug === produto)?.name ?? '';

  return (
    <>
      <PageHeader
        titulo="E-mails"
        descricao="Tudo o que o Cuscuz envia por e-mail em nome dos produtos: disparos avulsos, os e-mails automáticos do sistema e as réguas por evento de pagamento."
        ajuda={{
          id: 'emails',
          passos: [
            { titulo: 'Escolha o produto', texto: 'Remetente, marca e textos são de cada produto. O seletor ao lado das abas define qual você está editando.' },
            { titulo: 'Campanha', texto: 'Para mandar uma mensagem agora a uma lista: quem comprou, quem abandonou o carrinho, uma planilha.' },
            { titulo: 'Templates', texto: 'Os e-mails que saem sozinhos (boas-vindas, senha, recibo). Só se edita o texto — o gatilho é fixo.' },
            { titulo: 'Automações', texto: 'Monte a sua régua: “quando o Pix for gerado, esperar 1 hora e lembrar”. Nasce desligada; ligue na lista.' },
          ],
          rodape: 'Em Configuração ficam as caixas de envio (SMTP), o acompanhamento do que saiu e a importação do que já existia nos produtos.',
        }}
      />

      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-end gap-2">
            <div className="min-w-0 flex-1">
              <Abas
                valor={naConfiguracao ? ('' as Aba) : aba}
                onChange={irPara}
                abas={[
                  { valor: 'campanhas', rotulo: 'Campanha', icone: Megaphone },
                  { valor: 'templates', rotulo: 'Templates', icone: FileText },
                  { valor: 'automacoes', rotulo: 'Automações', icone: Workflow },
                ]}
              />
            </div>
            <div ref={menuRef} className="relative mb-1.5">
              <button
                type="button"
                onClick={() => setMenuAberto((v) => !v)}
                aria-expanded={menuAberto}
                aria-haspopup="menu"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[13px] transition ${
                  naConfiguracao
                    ? 'border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] font-medium text-cz-accent-text dark:text-cz-accent'
                    : 'border-[var(--card-border)] text-muted hover:text-foreground'
                }`}
              >
                <Settings2 size={14} aria-hidden />
                {naConfiguracao ? CONFIGURACAO.find((c) => c.id === aba)!.rotulo : 'Configuração'}
                <ChevronDown size={13} aria-hidden />
              </button>
              {menuAberto && (
                <div role="menu" className="absolute right-0 top-full z-20 mt-1 min-w-[210px] rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] p-1 shadow-xl">
                  {CONFIGURACAO.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="menuitem"
                      onClick={() => irPara(c.id)}
                      className={`block w-full rounded-lg px-3 py-2 text-left text-sm transition ${
                        aba === c.id ? 'bg-[var(--cz-accent-bg)] font-medium' : 'text-muted hover:bg-surface-hover hover:text-foreground'
                      }`}
                    >
                      {c.rotulo}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {!naConfiguracao && produtos.length > 0 && (
            <label className="mb-1 flex items-center gap-2 text-sm">
              <span className="text-[12.5px] text-muted">Produto</span>
              <select value={produto} onChange={(e) => setProduto(e.target.value)} aria-label="Produto" className={`${shellInput} w-auto py-1.5 text-[13px] font-medium`}>
                {produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
              </select>
            </label>
          )}
        </div>

        <p className="text-[13px] leading-relaxed text-muted">{DESCRICAO[aba]}</p>

        {erro && <Aviso tom="danger" onFechar={() => setErro(null)}>{erro}</Aviso>}
        {aviso && <Aviso tom="ok" onFechar={() => setAviso(null)}>{aviso}</Aviso>}

        {aguardandoProduto && <Esqueleto linhas={3} />}

        {/* ─── Campanha ─── */}
        {aba === 'campanhas' && produto && <ComposerCampanha produto={produto} />}

        {/* ─── Templates: lista à esquerda, editor com prévia à direita ─── */}
        {aba === 'templates' && produto && (
          <div className="grid gap-4 lg:h-[calc(100dvh-16rem)] lg:min-h-[560px] lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]">
            <section className={`${editando ? 'hidden lg:flex' : 'flex'} min-h-0 flex-col overflow-hidden rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)]`}>
              <p className="border-b border-[var(--card-border)] px-4 py-3 text-xs leading-relaxed text-muted">
                Textos do <strong className="text-foreground">{nomeProduto}</strong>. Mudar aqui não afeta os outros produtos.
              </p>
              {!templates ? (
                <div className="p-3"><Esqueleto linhas={5} /></div>
              ) : (
                <ul className="min-h-0 flex-1 divide-y divide-[var(--card-border)] overflow-y-auto">
                  {templates.map((t) => (
                    <li key={t.key}>
                      <button
                        type="button"
                        onClick={() => setEditando(t.key)}
                        aria-current={editando === t.key}
                        className={`relative block w-full px-4 py-3 text-left transition hover:bg-surface-hover ${editando === t.key ? 'bg-[var(--cz-accent-bg)]' : ''}`}
                      >
                        {editando === t.key && <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-cz-accent" />}
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium">{t.name}</span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            {t.origem === 'produto' && <Pill tom="accent" title={ORIGEM.produto.titulo}>personalizado</Pill>}
                            {t.enabled ? <Pill tom="ok" ponto>ligado</Pill> : <Pill tom="neutro">desligado</Pill>}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">{t.subject}</span>
                        <span className="mt-1.5 block text-[11.5px] text-muted-foreground">
                          {t.events.length > 0 ? (
                            <>Sai quando: {t.events.map((ev) => rotuloDoEvento(ev)).join(', ')}</>
                          ) : (
                            <span title="Não é disparado por pagamento — sai quando o produto pede, como na recuperação de senha">
                              Sai quando o produto pede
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
                <Vazio icone={FileText} titulo="Escolha um template">
                  Clique num e-mail da lista para editar o texto e ver a prévia ao vivo.
                </Vazio>
              )}
            </section>
          </div>
        )}

        {/* ─── Automações por evento ─── */}
        {aba === 'automacoes' && produto && (
          <div className="space-y-4">
            {formAutomacao ? (
              <EditorAutomacao
                key={formAutomacao.id ?? 'nova'}
                produto={produto}
                inicial={formAutomacao.dados}
                editando={formAutomacao.id != null}
                ocupado={ocupado === 'salvar-automacao'}
                onSalvar={(f) => void salvarAutomacao(f)}
                onCancelar={() => setFormAutomacao(null)}
              />
            ) : (
              <Secao
                titulo={`Automações do ${nomeProduto}`}
                descricao="O interruptor liga e desliga cada uma. Desligada, nada é enviado — nem o que já estava agendado."
                corpo=""
                acoes={
                  <button type="button" onClick={() => setFormAutomacao({ id: null, dados: FORM_VAZIO })} className={shellPrimaryButton}>
                    <Plus size={14} aria-hidden /> Nova automação
                  </button>
                }
              >
                {!campanhas ? (
                  <div className="p-4"><Esqueleto linhas={3} /></div>
                ) : campanhas.length === 0 ? (
                  <Vazio
                    icone={Workflow}
                    titulo="Nenhuma automação ainda"
                    acao={
                      <button type="button" onClick={() => setFormAutomacao({ id: null, dados: FORM_VAZIO })} className={shellSecondaryButton}>
                        <Plus size={14} aria-hidden /> Criar a primeira
                      </button>
                    }
                  >
                    Comece por “Carrinho abandonado, 30 minutos depois” — é a régua que mais recupera venda.
                  </Vazio>
                ) : (
                  <div className={tabela.wrap}>
                    <table className={`${tabela.table} min-w-[680px]`}>
                      <thead className={tabela.thead}>
                        <tr>
                          <th className={`${tabela.th} w-14`}>Ligada</th>
                          <th className={tabela.th}>Automação</th>
                          <th className={tabela.th}>Gatilho</th>
                          <th className={`${tabela.th} text-right`}></th>
                        </tr>
                      </thead>
                      <tbody>
                        {campanhas.map((c) => (
                          <tr key={c.id} className={tabela.tr}>
                            <td className={tabela.td}>
                              <Interruptor
                                ligado={c.active}
                                disabled={ocupado === `toggle:${c.id}`}
                                onChange={(v) => void alternarAutomacao(c, v)}
                                rotulo={c.active ? `Desligar ${c.name}` : `Ligar ${c.name}`}
                              />
                            </td>
                            <td className={tabela.td}>
                              <span className="font-medium">{c.name}</span>
                              <span className="block max-w-[420px] truncate text-xs text-muted-foreground">Assunto: {c.subject}</span>
                            </td>
                            <td className={tabela.td}>
                              <span className="text-[13px]">{rotuloDoEvento(c.event_type)}</span>
                              <span className="block text-xs text-muted-foreground">
                                {rotuloDoAtraso(c.delay_minutes)}
                                {c.stop_if_converted && ' · cancela se pagar'}
                              </span>
                            </td>
                            <td className={`${tabela.td} text-right`}>
                              <button
                                type="button"
                                onClick={() => void abrirEdicao(c)}
                                disabled={ocupado === `abrir:${c.id}`}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--card-border)] px-2.5 py-1.5 text-[12.5px] text-muted transition hover:bg-surface-hover hover:text-foreground"
                              >
                                <Pencil size={13} aria-hidden /> {ocupado === `abrir:${c.id}` ? 'Abrindo…' : 'Editar'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Secao>
            )}
          </div>
        )}

        {aba === 'contas' && <ContasSmtp />}

        {aba === 'envios' && <Envios produto="" />}

        {/* ─── Importar ─── */}
        {aba === 'importar' && (
          <Secao titulo="Trazer o que o produto já tem">
            <p className="max-w-3xl text-sm leading-relaxed text-muted">
              Importa os textos que foram personalizados dentro do produto, os dados das caixas de envio e as automações
              por evento. Os templates que não foram alterados lá já estão aqui idênticos.
            </p>

            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <Aviso tom="warn" titulo="Senhas das caixas não vêm">
                As caixas entram desligadas para você cadastrar a senha. Prefira caixas próprias: enquanto os dois sistemas
                enviarem pela mesma, os dois contadores somam contra o mesmo limite diário e a caixa pode ser bloqueada —
                derrubando a recuperação de senha de todos os produtos.
              </Aviso>
              <Aviso tom="warn" titulo="Automações entram desligadas">
                Com as duas pontas ligadas, o cliente recebe cada e-mail duas vezes: o controle de duplicata é por banco,
                e são dois bancos. Desligue no produto antes de ligar aqui.
              </Aviso>
            </div>

            <div className="mt-5 overflow-hidden rounded-xl border border-[var(--card-border)]">
              {produtos.map((p) => (
                <div key={p.slug} className="flex items-center justify-between gap-3 border-b border-[var(--card-border)] px-4 py-3 last:border-b-0">
                  <span className="text-sm font-medium">{p.name}</span>
                  <button type="button" onClick={() => void importar(p.slug)} disabled={ocupado != null} className={shellSecondaryButton}>
                    <Download size={14} aria-hidden /> {ocupado === `importar:${p.slug}` ? 'Importando…' : 'Importar'}
                  </button>
                </div>
              ))}
              {produtos.length === 0 && (
                <div className="p-4">
                  <button type="button" onClick={() => void carregarTemplates('')} className={shellSecondaryButton}>
                    <RefreshCw size={14} aria-hidden /> Carregar produtos
                  </button>
                </div>
              )}
            </div>
          </Secao>
        )}

        {/* Abaixo do trabalho do dia, e não acima: quem abre a página vem montar
            uma campanha; o acompanhamento fica à mão logo depois. */}
        {aba !== 'envios' && <EnviosAoVivo onVerTudo={() => irPara('envios')} />}
      </div>
    </>
  );
}
