'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Code2, LayoutTemplate, X } from 'lucide-react';
import { shellInput, shellLabel, shellPanel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';
import { api, post, type Audiencia, type Produto } from '@/components/Email/audiencias-comum';

/**
 * Passo 2: o que vai para a lista, e em nome de quem.
 *
 * Três decisões, na ordem em que a pessoa pensa nelas: para quem (a lista e,
 * se quiser, um recorte por etiqueta), de quem (marca e tipo de mensagem) e o
 * quê (um template do produto ou um HTML escrito aqui). A prévia ao lado é a
 * do SERVIDOR, com o mesmo código do envio real, e acompanha o que está sendo
 * digitado — não só o que já foi salvo.
 */

interface TemplateOpcao { key: string; name: string; subject: string; variables: string[] }
interface Previa { assunto?: string; html?: string; para?: string; remetente?: string; pular?: string }

const CRITICAS = ['{{Senha}}', '{{Código}}'];
const VARIAVEIS = ['{{PrimeiroNome}}', '{{Nome}}', '{{Email}}', '{{Marca}}', '{{Url}}', '{{Plano}}', '{{Validade}}'];

const MODELO = `<h1 style="font-size:20px;margin:0 0 12px;">Olá, {{PrimeiroNome}}!</h1>
<p style="font-size:14px;line-height:1.6;margin:0 0 20px;">
  Escreva aqui a sua mensagem.
</p>
<div style="text-align:center;margin:0 0 20px;">
  <a href="{{Url}}" style="display:inline-block;background:#0769FE;color:#ffffff;font-weight:bold;text-decoration:none;padding:12px 32px;border-radius:10px;">Acessar o {{Marca}}</a>
</div>`;

const opcao = (ativo: boolean) =>
  `flex flex-1 items-start gap-3 rounded-lg border p-3 text-left text-sm transition ${ativo ? 'border-cz-accent bg-[var(--cz-accent-bg)]' : 'border-[var(--card-border)] hover:bg-surface-hover'}`;

export default function NovoDisparo({ audiencia, produtos, onCriado, onFechar, onErro }: {
  audiencia: Audiencia;
  produtos: Produto[];
  onCriado: (msg: string) => void;
  onFechar: () => void;
  onErro: (msg: string | null) => void;
}) {
  const [produto, setProduto] = useState(audiencia.products?.slug ?? produtos[0]?.slug ?? '');
  const [finalidade, setFinalidade] = useState<'marketing' | 'transactional'>('marketing');
  const [etiquetas, setEtiquetas] = useState<{ tag: string; total: number }[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [modo, setModo] = useState<'template' | 'html'>('template');
  const [templates, setTemplates] = useState<TemplateOpcao[]>([]);
  const [template, setTemplate] = useState('');
  const [assunto, setAssunto] = useState('');
  const [corpo, setCorpo] = useState(MODELO);
  const [layout, setLayout] = useState(true);
  const [guardar, setGuardar] = useState(false);
  const [nomeTemplate, setNomeTemplate] = useState('');
  const [nome, setNome] = useState(`${audiencia.name} — disparo`);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [criando, setCriando] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    api<{ tags: { tag: string; total: number }[] }>(`/api/admin/email/audiencias/${audiencia.id}`)
      .then((d) => setEtiquetas(d.tags)).catch(() => setEtiquetas([]));
  }, [audiencia.id]);

  useEffect(() => {
    if (!produto) return;
    let vivo = true;
    api<{ templates: TemplateOpcao[] }>(`/api/admin/email/templates?produto=${produto}`)
      .then((d) => { if (vivo) { setTemplates(d.templates); setTemplate(''); } })
      .catch(() => { if (vivo) setTemplates([]); });
    return () => { vivo = false; };
  }, [produto]);

  const usaveis = useMemo(() => templates.map((t) => ({ ...t, bloqueio: t.variables.find((v) => CRITICAS.includes(v)) })), [templates]);

  const conteudo = useMemo(() => {
    if (modo === 'template') return template ? { template_key: template } : null;
    return corpo.trim() ? { subject: assunto, body_html: corpo, use_brand_layout: layout } : null;
  }, [modo, template, assunto, corpo, layout]);

  useEffect(() => {
    if (!conteudo || !produto) { setPrevia(null); return; }
    let vivo = true;
    const t = setTimeout(() => {
      post<Previa>('/api/admin/email/broadcasts/previa', { produto, purpose: finalidade, audience_id: audiencia.id, ...conteudo })
        .then((p) => { if (vivo) setPrevia(p); })
        .catch((e) => { if (vivo) setPrevia({ pular: e instanceof Error ? e.message : 'Falha na prévia' }); });
    }, 500);
    return () => { vivo = false; clearTimeout(t); };
  }, [conteudo, produto, finalidade, audiencia.id]);

  const alcance = tags.length ? etiquetas.filter((e) => tags.includes(e.tag)).reduce((s, e) => s + e.total, 0) : audiencia.membros;

  function inserir(v: string) {
    const el = area.current;
    if (!el) { setCorpo((c) => c + v); return; }
    const [a, b] = [el.selectionStart, el.selectionEnd];
    setCorpo((c) => c.slice(0, a) + v + c.slice(b));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + v.length, a + v.length); });
  }

  const pronto = modo === 'template' ? !!template : assunto.trim().length > 0 && corpo.trim().length > 0 && (!guardar || nomeTemplate.trim().length > 0);

  async function criar(e: React.FormEvent) {
    e.preventDefault();
    onErro(null); setCriando(true);
    try {
      if (modo === 'html' && guardar) {
        const chave = `custom_${nomeTemplate.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40)}`;
        await api(`/api/admin/email/templates/${chave}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ produto, name: nomeTemplate.trim(), subject: assunto, body_html: corpo, use_brand_layout: layout, enabled: true }),
        });
      }
      await post('/api/admin/email/broadcasts', {
        audience_id: audiencia.id, produto, name: nome, purpose: finalidade, tags_filter: tags,
        ...(modo === 'template' ? { template_key: template } : { subject: assunto, body_html: corpo, use_brand_layout: layout }),
      });
      onCriado(`Disparo "${nome}" criado como rascunho${guardar && modo === 'html' ? ' e o HTML foi salvo como template do produto' : ''}. Envie um teste e depois enfileire.`);
    } catch (e2) {
      onErro(e2 instanceof Error ? e2.message : 'Falha ao criar o disparo');
    } finally {
      setCriando(false);
    }
  }

  return (
    <form onSubmit={criar} className={`${shellPanel} space-y-5`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">2 · Novo disparo para “{audiencia.name}”</h2>
          <p className="mt-1 text-sm text-muted">Isto cria um rascunho. Nada sai até você enviar um teste e enfileirar.</p>
        </div>
        <button type="button" onClick={onFechar} aria-label="Fechar"><X size={18} /></button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <fieldset>
            <legend className={shellLabel}>Para quem</legend>
            <p className="mt-1 text-sm">
              {tags.length ? 'Até ' : ''}<strong className="tabular-nums">{Math.min(alcance, audiencia.membros)}</strong> de {audiencia.membros} pessoa(s) da lista
              {etiquetas.length > 1 && <span className="block text-xs text-muted-foreground">Marque etiquetas para mandar só a um recorte; nenhuma marcada = a lista inteira.</span>}
            </p>
            {etiquetas.length > 1 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {etiquetas.map((t) => {
                  const on = tags.includes(t.tag);
                  return (
                    <button key={t.tag} type="button" onClick={() => setTags(on ? tags.filter((x) => x !== t.tag) : [...tags, t.tag])}
                      className={`rounded-full border px-2.5 py-0.5 text-xs ${on ? 'border-cz-accent bg-[var(--cz-accent-bg)]' : 'border-[var(--card-border)]'}`}>
                      {t.tag} <span className="tabular-nums text-muted-foreground">{t.total}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="n-prod" className={shellLabel}>Enviar como</label>
              <select id="n-prod" value={produto} onChange={(e) => setProduto(e.target.value)} className={shellInput}>
                {produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <span className={shellLabel}>Tipo de mensagem</span>
              <div className="mt-1 flex gap-2">
                {(['marketing', 'transactional'] as const).map((f) => (
                  <button key={f} type="button" onClick={() => setFinalidade(f)} title={f === 'marketing' ? 'Respeita a cota diária e leva link de descadastro' : 'Sem descadastro e fora da cota — só para aviso de conta/acesso'}
                    className={`flex-1 rounded-lg border px-2 py-2 text-sm ${finalidade === f ? 'border-cz-accent bg-[var(--cz-accent-bg)] font-medium' : 'border-[var(--card-border)]'}`}>
                    {f === 'marketing' ? 'Promocional' : 'Aviso de conta'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <fieldset className="space-y-3">
            <legend className={shellLabel}>Conteúdo</legend>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" onClick={() => setModo('template')} className={opcao(modo === 'template')}>
                <LayoutTemplate size={18} aria-hidden className="mt-0.5 shrink-0" />
                <span><span className="font-medium">Template do produto</span><span className="block text-xs text-muted-foreground">Um texto já cadastrado na Central de E-mail.</span></span>
              </button>
              <button type="button" onClick={() => setModo('html')} className={opcao(modo === 'html')}>
                <Code2 size={18} aria-hidden className="mt-0.5 shrink-0" />
                <span><span className="font-medium">HTML personalizado</span><span className="block text-xs text-muted-foreground">Escreva aqui, com prévia ao vivo, e salve como template se quiser reusar.</span></span>
              </button>
            </div>

            {modo === 'template' ? (
              <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1" role="radiogroup" aria-label="Template">
                {usaveis.length === 0 && <p className="text-sm text-muted-foreground">Este produto não tem templates.</p>}
                {usaveis.map((t) => (
                  <label key={t.key} className={`flex items-start gap-2 rounded-lg border p-2.5 text-sm ${t.bloqueio ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'} ${template === t.key ? 'border-cz-accent bg-[var(--cz-accent-bg)]' : 'border-[var(--card-border)]'}`}>
                    <input type="radio" name="tpl" disabled={!!t.bloqueio} checked={template === t.key} onChange={() => setTemplate(t.key)} className="mt-0.5" />
                    <span className="min-w-0">
                      <span className="font-medium">{t.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{t.bloqueio ? `Precisa de ${t.bloqueio} — não serve para envio em massa` : t.subject}</span>
                    </span>
                  </label>
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label htmlFor="n-ass" className={shellLabel}>Assunto</label>
                  <input id="n-ass" value={assunto} onChange={(e) => setAssunto(e.target.value)} placeholder="{{PrimeiroNome}}, uma novidade no {{Marca}}" className={shellInput} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="n-html" className={shellLabel}>HTML</label>
                    <button type="button" onClick={() => setCorpo(MODELO)} className="text-xs text-muted-foreground underline">Recomeçar do modelo</button>
                  </div>
                  <textarea id="n-html" ref={area} rows={12} value={corpo} onChange={(e) => setCorpo(e.target.value)} spellCheck={false} className={`${shellInput} font-mono text-xs`} />
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {VARIAVEIS.map((v) => (
                      <button key={v} type="button" onClick={() => inserir(v)} className="rounded-full bg-surface-hover px-2.5 py-1 font-mono text-xs hover:bg-[var(--cz-accent-bg)]">{v}</button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={layout} onChange={(e) => setLayout(e.target.checked)} />
                  Envolver no layout da marca (logo, cores e rodapé)
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={guardar} onChange={(e) => setGuardar(e.target.checked)} />
                  Salvar também como template do produto, para reusar
                </label>
                {guardar && (
                  <input aria-label="Nome do template" value={nomeTemplate} onChange={(e) => setNomeTemplate(e.target.value)} placeholder="Nome do template — ex.: Oferta Black Friday" className={shellInput} />
                )}
              </div>
            )}
          </fieldset>
        </div>

        <div className="lg:sticky lg:top-4 lg:self-start">
          <p className={shellLabel}>Como vai chegar</p>
          <div className="mt-1 overflow-hidden rounded-lg border border-[var(--card-border)]">
            {previa?.pular ? (
              <p className="flex items-start gap-2 p-4 text-sm text-cz-warn"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />{previa.pular}</p>
            ) : previa?.html ? (
              <>
                <div className="space-y-0.5 border-b border-[var(--card-border)] px-3 py-2 text-xs">
                  <p><span className="text-muted-foreground">De:</span> {previa.remetente}</p>
                  <p><span className="text-muted-foreground">Para:</span> {previa.para}</p>
                  <p className="font-medium"><span className="font-normal text-muted-foreground">Assunto:</span> {previa.assunto || '(sem assunto)'}</p>
                </div>
                <iframe title="Prévia do e-mail" srcDoc={previa.html} sandbox="" className="h-[520px] w-full border-0 bg-white" />
              </>
            ) : (
              <p className="p-4 text-sm text-muted-foreground">{modo === 'template' ? 'Escolha um template para ver a prévia.' : 'Escreva o HTML para ver a prévia.'}</p>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 border-t border-[var(--card-border)] pt-4">
        <div className="min-w-[240px] flex-1">
          <label htmlFor="n-nome" className={shellLabel}>Nome interno do disparo</label>
          <input id="n-nome" required value={nome} onChange={(e) => setNome(e.target.value)} className={shellInput} />
        </div>
        <button type="submit" disabled={!pronto || criando} className={shellPrimaryButton}>{criando ? 'Criando…' : 'Criar rascunho'}</button>
        <button type="button" onClick={onFechar} className={shellSecondaryButton}>Cancelar</button>
      </div>
    </form>
  );
}
