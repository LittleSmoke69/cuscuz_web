'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { shellInput, shellPanel, shellPrimaryButton } from '@/lib/shellStyles';

/**
 * Quem envia o e-mail de cada SaaS, e com que nome.
 *
 * O `from_email` não é editável aqui de propósito. Ele tem que ficar no domínio
 * da caixa que autentica, senão DKIM e SPF desalinham e o DMARC do destinatário
 * manda a mensagem para spam — uma falha que não aparece no envio, só na
 * entrega, dias depois. Quem quiser mudar o domínio cadastra uma caixa naquele
 * domínio; aí o campo passa a refletir isso sozinho.
 */

interface Linha {
  slug: string;
  name: string;
  email_mode: 'produto' | 'cuscuz' | 'off';
  tem_motor_proprio: boolean;
  marca: { from_name: string; from_email: string; reply_to: string | null } | null;
  caixa: string | null;
  alinhado: boolean;
}

const MODOS: { valor: Linha['email_mode']; rotulo: string; explicacao: string }[] = [
  {
    valor: 'produto',
    rotulo: 'O próprio SaaS',
    explicacao: 'O produto manda pelo motor dele. O Cuscuz registra e acompanha, sem enviar nada.',
  },
  {
    valor: 'cuscuz',
    rotulo: 'O Cuscuz',
    explicacao: 'O Cuscuz envia, com o template e a marca deste produto.',
  },
  { valor: 'off', rotulo: 'Ninguém', explicacao: 'Nenhum e-mail sai para os eventos deste produto.' },
];

export default function Remetente() {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState<Record<string, { modo: Linha['email_mode']; nome: string }>>({});

  const carregar = useCallback(async () => {
    const res = await fetch('/api/admin/email/remetente');
    const json = (await res.json()) as { ok: boolean; data?: { produtos: Linha[] }; error?: string };
    if (!json.ok || !json.data) { setErro(json.error || 'Falha ao carregar'); return; }
    setLinhas(json.data.produtos);
    setRascunho(
      Object.fromEntries(
        json.data.produtos.map((p) => [p.slug, { modo: p.email_mode, nome: p.marca?.from_name ?? p.name }]),
      ),
    );
  }, []);

  useEffect(() => { void carregar(); }, [carregar]);

  async function salvar(slug: string) {
    const d = rascunho[slug];
    if (!d) return;
    setSalvando(slug); setErro(null); setAviso(null);
    try {
      const res = await fetch('/api/admin/email/remetente', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ produto: slug, email_mode: d.modo, from_name: d.nome }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Falha ao salvar');
      setAviso(`${d.nome}: configuração salva.`);
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar');
    } finally {
      setSalvando(null);
    }
  }

  if (erro && !linhas) return <p className="text-sm text-cz-danger">{erro}</p>;
  if (!linhas) return <p className="text-sm text-muted">Carregando…</p>;

  return (
    <section className={shellPanel}>
      <h2 className="mb-1 text-sm font-semibold">Quem envia</h2>
      <p className="mb-4 max-w-3xl text-sm leading-relaxed text-muted">
        Um SaaS com motor de e-mail próprio continua mandando o dele — o Cuscuz
        só registra e acompanha. Ligar os dois faria o cliente receber cada aviso
        duas vezes, e nenhum dos dois dedups perceberia: eles vivem em bancos
        diferentes, cegos um para o outro.
      </p>

      {erro && <p className="mb-3 text-sm text-cz-danger">{erro}</p>}
      {aviso && (
        <p className="mb-3 rounded-lg border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] px-3 py-2 text-sm">
          {aviso}
        </p>
      )}

      <div className="space-y-3">
        {linhas.map((p) => {
          const d = rascunho[p.slug] ?? { modo: p.email_mode, nome: p.name };
          const mudou = d.modo !== p.email_mode || d.nome !== (p.marca?.from_name ?? p.name);
          const enviaPeloCuscuz = d.modo === 'cuscuz';

          return (
            <div key={p.slug} className="rounded-lg border border-[var(--card-border)] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">{p.name}</p>
                  {p.tem_motor_proprio && (
                    <p className="text-xs text-muted">Tem motor de e-mail próprio</p>
                  )}
                </div>
                {mudou && (
                  <button
                    type="button"
                    onClick={() => void salvar(p.slug)}
                    disabled={salvando === p.slug}
                    className={shellPrimaryButton}
                  >
                    {salvando === p.slug ? 'Salvando…' : 'Salvar'}
                  </button>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-[1fr_1fr]">
                <div>
                  <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Quem envia
                  </label>
                  <select
                    value={d.modo}
                    onChange={(e) =>
                      setRascunho((r) => ({
                        ...r,
                        [p.slug]: { ...d, modo: e.target.value as Linha['email_mode'] },
                      }))
                    }
                    className={shellInput}
                  >
                    {MODOS.map((m) => (
                      <option key={m.valor} value={m.valor}>{m.rotulo}</option>
                    ))}
                  </select>
                  <p className="mt-1 text-xs leading-snug text-muted">
                    {MODOS.find((m) => m.valor === d.modo)?.explicacao}
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Nome que o cliente vê
                  </label>
                  <input
                    value={d.nome}
                    onChange={(e) => setRascunho((r) => ({ ...r, [p.slug]: { ...d, nome: e.target.value } }))}
                    disabled={!enviaPeloCuscuz}
                    className={`${shellInput} disabled:opacity-50`}
                  />
                  {p.marca && (
                    <p className="mt-1 text-xs text-muted">
                      Sai como <strong>{d.nome || p.marca.from_name}</strong> &lt;{p.marca.from_email}&gt;
                      {p.marca.reply_to && <> · resposta para {p.marca.reply_to}</>}
                    </p>
                  )}
                </div>
              </div>

              {enviaPeloCuscuz && p.caixa && (
                <p className="mt-3 flex items-start gap-1.5 text-xs leading-snug">
                  {p.alinhado ? (
                    <>
                      <Check size={13} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden />
                      <span className="text-muted">
                        Autentica por <strong>{p.caixa}</strong>, mesmo domínio do remetente — alinhado.
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber-600" aria-hidden />
                      <span className="text-muted">
                        Autentica por <strong>{p.caixa}</strong>, domínio diferente do remetente. DKIM e SPF
                        desalinham e o DMARC do destinatário pode mandar para spam. Uma caixa no domínio do
                        remetente resolve.
                      </span>
                    </>
                  )}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
