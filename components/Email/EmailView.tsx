'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, Pencil, Plus, RefreshCw } from 'lucide-react';
import { shellInput, shellLabel, shellPanel, shellPrimaryButton, shellSecondaryButton, shellTabActive, shellTabInactive } from '@/lib/shellStyles';
import { ATRASOS, CORPO_PADRAO, EVENTOS, VARIAVEIS, rotuloDoAtraso, rotuloDoEvento } from '@/lib/email/eventos';
import EditorTemplate from '@/components/Email/EditorTemplate';
import ContasSmtp from '@/components/Email/ContasSmtp';
import Envios from '@/components/Email/Envios';
import Audiencias from '@/components/Email/Audiencias';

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

type Aba = 'templates' | 'contas' | 'campanhas' | 'audiencias' | 'envios' | 'importar';

/**
 * Abas em que "todos os produtos" não é um estado possível.
 *
 * Desde a 0012 todo template pertence a um produto — não existe mais linha com
 * `product_id` nulo. Com "Padrão (todos os produtos)" selecionado, a lista
 * mostrava a reserva do CÓDIGO: textos que não existem no banco, que nenhum
 * produto usa como estão e que não há o que salvar. E, como não há produto,
 * o editor não abria — a tela parecia quebrada e não estava, estava num estado
 * que deixou de existir.
 */
const EXIGEM_PRODUTO: Aba[] = ['templates', 'campanhas'];

export default function EmailView() {
  const [aba, setAba] = useState<Aba>('templates');
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [produto, setProduto] = useState<string>('');
  const [templates, setTemplates] = useState<TemplateLinha[] | null>(null);
  const [campanhas, setCampanhas] = useState<Campanha[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [criando, setCriando] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);

  const [nova, setNova] = useState({
    name: '',
    event_type: EVENTOS[0]!.valor,
    delay_minutes: 0,
    subject: '',
    body_html: CORPO_PADRAO,
    stop_if_converted: true,
  });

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

  useEffect(() => {
    if (aba === 'templates') void carregarTemplates(produto);
    if (aba === 'campanhas') void carregarCampanhas(produto);
  }, [aba, produto, carregarTemplates, carregarCampanhas]);

  /*
   * Entrar numa aba que exige produto já escolhe o primeiro.
   *
   * Sem isso a pessoa chega numa lista inerte e precisa descobrir sozinha que
   * o seletor lá em cima é o que destrava a edição. Escolher por ela custa
   * nada e tira o passo invisível.
   */
  useEffect(() => {
    if (EXIGEM_PRODUTO.includes(aba) && !produto && produtos.length > 0) {
      setProduto(produtos[0]!.slug);
    }
  }, [aba, produto, produtos]);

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

  async function criarCampanha(e: React.FormEvent) {
    e.preventDefault();
    if (!produto) { setErro('Escolha o produto da campanha'); return; }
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
      setNova({ name: '', event_type: EVENTOS[0]!.valor, delay_minutes: 0, subject: '', body_html: CORPO_PADRAO, stop_if_converted: true });
      setAviso('Campanha criada DESATIVADA. Revise o texto e ligue quando estiver pronta.');
      await carregarCampanhas(produto);
    } catch (e2) {
      setErro(e2 instanceof Error ? e2.message : 'Falha ao criar');
    } finally {
      setOcupado(false);
    }
  }

  const abas: { id: Aba; rotulo: string }[] = [
    { id: 'templates', rotulo: 'Templates' },
    { id: 'contas', rotulo: 'Contas de envio' },
    { id: 'campanhas', rotulo: 'Campanhas por evento' },
    { id: 'audiencias', rotulo: 'Audiências e disparo' },
    { id: 'envios', rotulo: 'Disparos' },
    { id: 'importar', rotulo: 'Importar do produto' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex gap-1 rounded-lg border border-[var(--card-border)] p-1">
          {abas.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => { setAba(a.id); setErro(null); setAviso(null); }}
              className={`rounded px-3 py-1.5 text-sm transition ${aba === a.id ? shellTabActive : shellTabInactive}`}
            >
              {a.rotulo}
            </button>
          ))}
        </nav>

        <select
          value={produto}
          onChange={(e) => setProduto(e.target.value)}
          aria-label="Produto"
          className="rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-sm"
        >
          {!EXIGEM_PRODUTO.includes(aba) && <option value="">Todos os produtos</option>}
          {produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
        </select>
      </div>

      {erro && <p className="text-sm text-cz-danger">{erro}</p>}
      {aviso && (
        <p className="rounded-lg border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] px-4 py-3 text-sm leading-relaxed">
          {aviso}
        </p>
      )}

      {/* ─── Templates ─── */}
      {aba === 'templates' && (
        <section className={shellPanel}>
          <p className="mb-4 max-w-3xl text-sm leading-relaxed text-muted">
            Clique em qualquer linha para editar. O texto é só deste produto —
            os outros não são afetados.
          </p>

          {!templates ? (
            <p className="text-sm text-muted-foreground">Carregando…</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-[var(--card-border)] text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-3 py-3">Template</th>
                    <th className="px-3 py-3">Assunto</th>
                    <th className="px-3 py-3">Dispara em</th>
                    <th className="px-3 py-3">Origem</th>
                    <th className="px-3 py-3">Ativo</th>
                    <th className="px-3 py-3"><span className="sr-only">Editar</span></th>
                  </tr>
                </thead>
                <tbody>
                  {templates.map((t) => (
                    <tr
                      key={t.key}
                      onClick={() => produto && setEditando(t.key)}
                      className={`border-t border-[var(--card-border)] align-top ${
                        produto ? 'cursor-pointer transition hover:bg-surface-hover' : ''
                      }`}
                    >
                      <td className="px-3 py-3">
                        <span className="font-medium">{t.name}</span>
                        <code className="block text-xs text-muted-foreground">{t.key}</code>
                        {t.trigger && (
                          <p className="mt-1 max-w-[260px] text-xs leading-snug text-muted-foreground">{t.trigger}</p>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span className="block max-w-[260px] truncate">{t.subject}</span>
                        {t.variables.length > 0 && (
                          <span className="mt-1 block text-xs text-muted-foreground">{t.variables.join(' ')}</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {t.events.length > 0 ? (
                          <span className="flex flex-wrap gap-1">
                            {t.events.map((e) => (
                              <span
                                key={e}
                                className="rounded bg-[var(--cz-accent-bg)] px-1.5 py-0.5 text-xs"
                              >
                                {rotuloDoEvento(e)}
                              </span>
                            ))}
                          </span>
                        ) : (
                          <span
                            className="text-xs text-muted-foreground"
                            title="Não é disparado por evento de faturamento — sai quando o produto pede, como na recuperação de senha"
                          >
                            sob demanda
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span title={ORIGEM[t.origem].titulo} className="text-xs">{ORIGEM[t.origem].rotulo}</span>
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {t.enabled ? <span className="text-cz-ok">sim</span> : <span className="text-muted-foreground">não</span>}
                        {!t.toggleable && (
                          <span
                            className="block text-muted-foreground"
                            title="Desligar trancaria o cliente fora da conta sem outro caminho de recuperação"
                          >
                            não desligável
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {/*
                          Botão de verdade, e não só a linha clicável: a linha
                          serve ao mouse, e quem navega por teclado precisa de
                          algo que receba foco e responda a Enter.
                        */}
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setEditando(t.key); }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--card-border)] px-2.5 py-1.5 text-xs font-medium text-muted transition hover:bg-surface-hover hover:text-foreground"
                        >
                          <Pencil size={13} aria-hidden />
                          Editar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ─── Campanhas ─── */}
      {aba === 'campanhas' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="max-w-2xl text-sm leading-relaxed text-muted">
              Disparadas por evento de pagamento, com atraso opcional — é como se monta régua de
              carrinho abandonado ou de inadimplência sem escrever código.
            </p>
            <button type="button" onClick={() => setCriando((c) => !c)} className={shellPrimaryButton}>
              <Plus size={14} aria-hidden /> Nova campanha
            </button>
          </div>

          {criando && (
            <form onSubmit={criarCampanha} className={`${shellPanel} space-y-4`}>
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
                <textarea id="c-corpo" required rows={10} value={nova.body_html}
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
            </form>
          )}

          <div className={shellPanel}>
            {!campanhas ? (
              <p className="text-sm text-muted-foreground">Carregando…</p>
            ) : campanhas.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma campanha ainda.</p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--card-border)] text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-3 py-3">Campanha</th>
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
                        <span className="block max-w-[280px] truncate text-xs text-muted-foreground">{c.subject}</span>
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

      {editando && produto && (
        <EditorTemplate
          chave={editando}
          produto={produto}
          onFechar={() => setEditando(null)}
          onSalvo={() => { setAviso('Template salvo. A versão anterior ficou guardada.'); void carregarTemplates(produto); }}
        />
      )}

      {aba === 'contas' && <ContasSmtp />}

      {aba === 'audiencias' && <Audiencias />}

      {aba === 'envios' && <Envios produto={produto} />}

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
    </div>
  );
}
