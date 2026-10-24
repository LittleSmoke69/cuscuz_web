'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Save } from 'lucide-react';
import { shellInput, shellLabel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';
import PreviaEmail from '@/components/Email/PreviaEmail';

/**
 * Editor de um template, por produto, com a prévia ao lado.
 *
 * Cada SaaS tem o conjunto completo e independente, então editar aqui mexe só
 * no texto DAQUELE produto — o dos outros não é tocado.
 *
 * A prévia vem do SERVIDOR, renderizada pelo mesmo caminho do envio real
 * (layout da marca + substituição de variáveis), e acompanha o que está sendo
 * digitado: não é preciso salvar para ver. Reimplementar a renderização no
 * navegador daria uma prévia que concorda consigo mesma e discorda do que o
 * cliente recebe.
 */

interface Template {
  key: string;
  name: string;
  subject: string;
  bodyHtml: string;
  variables: string[];
  useBrandLayout: boolean;
  enabled: boolean;
  toggleable: boolean;
  origem: 'produto' | 'padrao' | 'codigo';
}

interface Detalhe {
  template: Template;
  marca: { name: string; from_name: string; from_email: string };
  variaveis_exemplo: Record<string, string>;
}

export default function EditorTemplate({
  chave,
  produto,
  onFechar,
  onSalvo,
}: {
  chave: string;
  produto: string;
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const [d, setD] = useState<Detalhe | null>(null);
  const [assunto, setAssunto] = useState('');
  const [corpo, setCorpo] = useState('');
  const [layout, setLayout] = useState(true);
  const [ativo, setAtivo] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const corpoRef = useRef<HTMLTextAreaElement>(null);

  const carregar = useCallback(async () => {
    const res = await fetch(`/api/admin/email/templates/${chave}?produto=${produto}`);
    const json = (await res.json()) as { ok: boolean; data?: Detalhe; error?: string };
    if (!json.ok || !json.data) { setErro(json.error || 'Falha ao carregar'); return; }
    setD(json.data);
    setAssunto(json.data.template.subject);
    setCorpo(json.data.template.bodyHtml);
    setLayout(json.data.template.useBrandLayout);
    setAtivo(json.data.template.enabled);
  }, [chave, produto]);

  useEffect(() => { setD(null); void carregar(); }, [carregar]);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setSalvando(true);
    setErro(null);
    try {
      const res = await fetch(`/api/admin/email/templates/${chave}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          produto,
          subject: assunto,
          body_html: corpo,
          use_brand_layout: layout,
          enabled: ativo,
          variables: d?.template.variables,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Falha ao salvar');
      await carregar();
      onSalvo();
    } catch (e2) {
      setErro(e2 instanceof Error ? e2.message : 'Falha ao salvar');
    } finally {
      setSalvando(false);
    }
  }

  /** Insere na posição do cursor, e não no fim do texto. */
  function inserirVariavel(v: string) {
    const el = corpoRef.current;
    if (!el) { setCorpo((c) => `${c}${v}`); return; }
    const ini = el.selectionStart ?? corpo.length;
    const fim = el.selectionEnd ?? corpo.length;
    setCorpo(`${corpo.slice(0, ini)}${v}${corpo.slice(fim)}`);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(ini + v.length, ini + v.length);
    });
  }

  if (!d) {
    return <p className="text-sm text-muted-foreground">{erro ?? 'Carregando…'}</p>;
  }

  return (
    <form onSubmit={salvar} className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button type="button" onClick={onFechar} className="mb-1 inline-flex items-center gap-1 text-xs text-muted hover:text-foreground">
            <ArrowLeft size={13} aria-hidden /> Voltar à lista
          </button>
          <h2 className="truncate text-lg font-semibold">{d.template.name}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            <code>{chave}</code> · {d.marca.name} · remetente {d.marca.from_email}
          </p>
          {d.template.origem !== 'produto' && (
            <p className="mt-1 text-xs text-cz-warn">
              Ainda não personalizado neste produto — salvar cria a versão dele, sem tocar nos outros.
            </p>
          )}
        </div>
        <button type="submit" disabled={salvando} className={shellPrimaryButton}>
          <Save size={14} aria-hidden /> {salvando ? 'Salvando…' : 'Salvar'}
        </button>
      </div>

      {erro && <p className="text-sm text-cz-danger">{erro}</p>}

      <div className="grid min-h-0 flex-1 gap-4 xl:grid-cols-2">
        <div className="flex min-h-0 flex-col gap-3">
          <div>
            <label htmlFor="assunto" className={shellLabel}>Assunto</label>
            <input id="assunto" required value={assunto} onChange={(e) => setAssunto(e.target.value)} className={shellInput} />
          </div>

          <div className="flex min-h-[260px] flex-1 flex-col">
            <label htmlFor="corpo" className={shellLabel}>Corpo (HTML)</label>
            <textarea
              id="corpo"
              ref={corpoRef}
              required
              value={corpo}
              onChange={(e) => setCorpo(e.target.value)}
              className={`${shellInput} min-h-[240px] flex-1 resize-none font-mono text-xs`}
            />
          </div>

          {d.template.variables.length > 0 && (
            <div>
              <p className={shellLabel}>Variáveis (clique para inserir no cursor)</p>
              <div className="flex flex-wrap gap-1.5">
                {d.template.variables.map((v) => (
                  <button key={v} type="button" onClick={() => inserirVariavel(v)}
                    title={d.variaveis_exemplo[v.replace(/[{}]/g, '')] ?? ''}
                    className="rounded-full bg-surface-hover px-2.5 py-1 font-mono text-xs transition hover:bg-[var(--cz-accent-bg)]">
                    {v}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-5">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={layout} onChange={(e) => setLayout(e.target.checked)} className="mt-1" />
              <span>
                Usar o layout da marca
                <span className="block text-xs text-muted-foreground">Cabeçalho com logo e rodapé de {d.marca.name}.</span>
              </span>
            </label>

            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={ativo} disabled={!d.template.toggleable}
                onChange={(e) => setAtivo(e.target.checked)} className="mt-1" />
              <span>
                Ativo
                {!d.template.toggleable && (
                  <span className="block text-xs text-muted-foreground">
                    Não desligável: sem ele o cliente fica sem como recuperar a conta.
                  </span>
                )}
              </span>
            </label>
          </div>

          <p className="text-xs text-muted-foreground">
            A versão anterior é guardada antes de sobrescrever — texto de e-mail só se percebe errado
            depois que o cliente recebeu.
          </p>
        </div>

        <PreviaEmail
          produto={produto}
          subject={assunto}
          bodyHtml={corpo}
          useBrandLayout={layout}
          className="min-h-[420px]"
        />
      </div>

      <div className="flex gap-2 xl:hidden">
        <button type="button" onClick={onFechar} className={shellSecondaryButton}>Fechar</button>
      </div>
    </form>
  );
}
