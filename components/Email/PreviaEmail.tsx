'use client';

import { useEffect, useState } from 'react';
import { Monitor, Smartphone } from 'lucide-react';

/**
 * Prévia do e-mail, ao vivo.
 *
 * O HTML vem do SERVIDOR (`/api/admin/email/previa`), renderizado pelo mesmo
 * caminho do envio real — layout da marca e substituição de variáveis. O texto
 * pode ainda não estar salvo: a chamada espera a pessoa parar de digitar e
 * renderiza o que está na tela, não o que está no banco.
 */

interface Props {
  produto: string;
  /** Template salvo. Ignorado quando `bodyHtml` é informado. */
  templateKey?: string;
  subject?: string;
  bodyHtml?: string;
  useBrandLayout?: boolean;
  purpose?: 'marketing' | 'transactional';
  className?: string;
}

interface Resposta {
  subject: string;
  html: string;
  semExemplo: string[];
}

const ESPERA_MS = 400;

export default function PreviaEmail({ produto, templateKey, subject, bodyHtml, useBrandLayout, purpose, className = '' }: Props) {
  const [aparelho, setAparelho] = useState<'desktop' | 'mobile'>('desktop');
  const [r, setR] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  const semConteudo = !templateKey && !bodyHtml;

  useEffect(() => {
    if (semConteudo) return;
    const ctrl = new AbortController();
    setCarregando(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/admin/email/previa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            produto: produto || null,
            template_key: bodyHtml ? undefined : templateKey,
            subject,
            body_html: bodyHtml,
            use_brand_layout: useBrandLayout,
            purpose,
          }),
        });
        const json = (await res.json()) as { ok: boolean; data?: Resposta; error?: string };
        if (!json.ok || !json.data) throw new Error(json.error || 'Falha na prévia');
        setR(json.data);
        setErro(null);
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        setErro(e instanceof Error ? e.message : 'Falha na prévia');
      } finally {
        if (!ctrl.signal.aborted) setCarregando(false);
      }
    }, ESPERA_MS);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [produto, templateKey, subject, bodyHtml, useBrandLayout, purpose, semConteudo]);

  return (
    <div className={`flex min-h-0 flex-col ${className}`}>
      <div className="flex items-center justify-between gap-2 pb-2">
        <p className="min-w-0 truncate text-sm">
          <span className="text-xs uppercase tracking-wider text-muted-foreground">Assunto </span>
          <span className="font-medium">{semConteudo ? '—' : (r?.subject ?? '…')}</span>
        </p>
        <div className="flex shrink-0 gap-1" role="group" aria-label="Aparelho da prévia">
          {([['desktop', Monitor, 'Computador'], ['mobile', Smartphone, 'Celular']] as const).map(([id, Icone, rotulo]) => (
            <button
              key={id}
              type="button"
              onClick={() => setAparelho(id)}
              aria-pressed={aparelho === id}
              aria-label={rotulo}
              title={rotulo}
              className={`rounded-lg border p-1.5 transition ${
                aparelho === id
                  ? 'border-cz-accent bg-[var(--cz-accent-bg)]'
                  : 'border-[var(--card-border)] text-muted hover:bg-surface-hover'
              }`}
            >
              <Icone size={14} aria-hidden />
            </button>
          ))}
        </div>
      </div>

      <div className="relative flex min-h-[320px] flex-1 justify-center overflow-auto rounded-lg border border-[var(--card-border)] bg-[#e9eeed] p-2">
        {semConteudo ? (
          <p className="self-center text-sm text-slate-600">Escolha um template ou escreva o texto para ver a prévia.</p>
        ) : (
          <iframe
            title="Prévia do e-mail"
            srcDoc={r?.html ?? ''}
            sandbox=""
            style={{ width: aparelho === 'mobile' ? 375 : '100%' }}
            className={`h-full min-h-[300px] max-w-full rounded border-0 bg-white transition-opacity ${carregando ? 'opacity-60' : ''}`}
          />
        )}
      </div>

      {erro && <p className="pt-2 text-xs text-cz-danger">{erro}</p>}
      {r && r.semExemplo.length > 0 && (
        <p className="pt-2 text-xs text-muted-foreground">
          Sem valor de exemplo (aparece como escrito na prévia; no envio é preenchido):{' '}
          {r.semExemplo.map((n) => `{{${n}}}`).join(' ')}
        </p>
      )}
    </div>
  );
}
