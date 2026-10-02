'use client';

import { useCallback, useEffect, useState } from 'react';
import { Eye, Save, X } from 'lucide-react';
import { shellInput, shellLabel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';

/**
 * Editor de um template, por produto.
 *
 * Cada SaaS tem o conjunto completo e independente, então editar aqui mexe só
 * no texto DAQUELE produto — o dos outros não é tocado.
 *
 * A prévia vem do SERVIDOR, renderizada pelo mesmo caminho do envio real
 * (layout da marca + substituição de variáveis). Reimplementar a renderização
 * no navegador daria uma prévia que concorda consigo mesma e discorda do que
 * o cliente recebe.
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
  previa: { subject: string; html: string } | null;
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
  const [vendoPrevia, setVendoPrevia] = useState(false);
  const [previaHtml, setPreviaHtml] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const res = await fetch(`/api/admin/email/templates/${chave}?produto=${produto}`);
    const json = (await res.json()) as { ok: boolean; data?: Detalhe; error?: string };
    if (!json.ok || !json.data) { setErro(json.error || 'Falha ao carregar'); return; }
    setD(json.data);
    setAssunto(json.data.template.subject);
    setCorpo(json.data.template.bodyHtml);
    setLayout(json.data.template.useBrandLayout);
    setAtivo(json.data.template.enabled);
    setPreviaHtml(json.data.previa?.html ?? null);
  }, [chave, produto]);

  useEffect(() => { void carregar(); }, [carregar]);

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

  function inserirVariavel(v: string) {
    setCorpo((c) => `${c}${v}`);
  }

  if (!d) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm">
        <p className="text-sm text-white">{erro ?? 'Carregando…'}</p>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
      <div className="my-8 w-full max-w-4xl rounded-lg border border-[var(--card-border)] bg-[var(--card-bg)] shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--card-border)] px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold">{d.template.name}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              <code>{chave}</code> · {d.marca.name} · remetente {d.marca.from_email}
            </p>
            {d.template.origem !== 'produto' && (
              <p className="mt-1 text-xs text-cz-warn">
                Ainda não personalizado neste produto — salvar cria a versão dele, sem tocar nos outros.
              </p>
            )}
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar"><X className="h-5 w-5" /></button>
        </div>

        <form onSubmit={salvar} className="space-y-4 px-6 py-5">
          <div>
            <label htmlFor="assunto" className={shellLabel}>Assunto</label>
            <input id="assunto" required value={assunto} onChange={(e) => setAssunto(e.target.value)}
              className={shellInput} />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="corpo" className={shellLabel}>Corpo (HTML)</label>
              <button type="button" onClick={() => setVendoPrevia((v) => !v)} className={shellSecondaryButton}>
                <Eye size={14} aria-hidden /> {vendoPrevia ? 'Editar' : 'Prévia'}
              </button>
            </div>

            {vendoPrevia ? (
              <div className="rounded-lg border border-[var(--card-border)] bg-white p-2">
                {/* A prévia é do SERVIDOR, com o mesmo layout e as mesmas
                    variáveis do envio real. Ela só reflete o que está SALVO —
                    por isso o aviso abaixo. */}
                <iframe
                  title="Prévia do e-mail"
                  srcDoc={previaHtml ?? '<p>Sem prévia</p>'}
                  sandbox=""
                  className="h-[420px] w-full rounded border-0"
                />
                <p className="px-2 py-2 text-xs text-muted-foreground">
                  Mostra o que está salvo. Para ver suas mudanças, salve primeiro.
                </p>
              </div>
            ) : (
              <textarea id="corpo" required rows={16} value={corpo}
                onChange={(e) => setCorpo(e.target.value)}
                className={`${shellInput} font-mono text-xs`} />
            )}
          </div>

          {d.template.variables.length > 0 && (
            <div>
              <p className={shellLabel}>Variáveis (clique para inserir)</p>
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
                <span className="block text-xs text-muted-foreground">
                  Cabeçalho com logo e rodapé de {d.marca.name}.
                </span>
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

          {erro && <p className="text-sm text-cz-danger">{erro}</p>}

          <div className="flex gap-2 border-t border-[var(--card-border)] pt-4">
            <button type="submit" disabled={salvando} className={shellPrimaryButton}>
              <Save size={14} aria-hidden /> {salvando ? 'Salvando…' : 'Salvar'}
            </button>
            <button type="button" onClick={onFechar} className={shellSecondaryButton}>Fechar</button>
          </div>
          <p className="text-xs text-muted-foreground">
            A versão anterior é guardada antes de sobrescrever — texto de e-mail só se percebe
            errado depois que o cliente recebeu.
          </p>
        </form>
      </div>
    </div>
  );
}
