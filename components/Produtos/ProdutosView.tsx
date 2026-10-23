'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ExternalLink, Pencil, RefreshCw, XCircle } from 'lucide-react';
import { shellPanel, shellSecondaryButton } from '@/lib/shellStyles';
import NovoProduto from '@/components/Produtos/NovoProduto';
import EditarProduto from '@/components/Produtos/EditarProduto';

/**
 * Lista dos produtos geridos, com o ESTADO DA INTEGRAÇÃO.
 *
 * "Ativa" não é uma marcação manual — seria uma declaração que envelhece. É
 * derivada de três fatos verificáveis: credencial no cofre, conector v1
 * publicado e a última sondagem tendo respondido. Se qualquer um cair, a tela
 * diz o que está faltando em vez de continuar dizendo "ativa".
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

const CAPACIDADE: Record<string, string> = {
  export_users: 'usuários',
  export_payments: 'pagamentos',
  export_subscriptions: 'assinaturas',
  export_events: 'eventos',
  export_email_config: 'config de e-mail',
  billing_apply: 'aplicar cobrança',
  'account.create': 'criar conta',
  'account.reset_password': 'trocar senha',
  'account.change_plan': 'trocar plano',
  'account.activate_plan': 'liberar plano comprado',
  'account.adjust_quota': 'ajustar cota',
  'account.set_active': 'cortar acesso no reembolso',
};

const MODO: Record<string, string> = {
  off: 'entrega desligada',
  shadow: 'sombra — calcula e não entrega',
  replay_raw: 'reenvio bruto',
  apply: 'aplicando no produto',
};

/*
 * `replay_raw` fica fora do select: a rota de entrega ainda não o implementa,
 * e oferecer um modo que responde "ainda não implementado" seria desligar a
 * integração sem dizer. Produto que já está nele continua aparecendo no texto.
 */
const MODOS_EDITAVEIS = ['off', 'shadow', 'apply'] as const;

function quando(iso: string | null): string {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `há ${h} h` : `há ${Math.round(h / 24)} d`;
}

export default function ProdutosView() {
  const [produtos, setProdutos] = useState<Produto[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [verificando, setVerificando] = useState<string | null>(null);
  const [mudandoEntrega, setMudandoEntrega] = useState<string | null>(null);
  const [gateways, setGateways] = useState<Gateway[]>([]);
  const [editando, setEditando] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const res = await fetch('/api/admin/products');
    const json = (await res.json()) as {
      ok: boolean;
      data?: { produtos: Produto[]; gateways_disponiveis: Gateway[] };
      error?: string;
    };
    if (!json.ok || !json.data) { setErro(json.error || 'Não foi possível carregar'); return; }
    setProdutos(json.data.produtos);
    setGateways(json.data.gateways_disponiveis);
    setErro(null);
  }, []);

  useEffect(() => { void carregar(); }, [carregar]);

  async function trocarEntrega(slug: string, modo: string) {
    setMudandoEntrega(slug);
    setErro(null);
    try {
      const res = await fetch(`/api/admin/products/${slug}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delivery_mode: modo }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Falha ao mudar a entrega');
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao mudar a entrega');
    } finally {
      setMudandoEntrega(null);
    }
  }

  async function verificar(slug: string) {
    setVerificando(slug);
    setErro(null);
    try {
      const res = await fetch(`/api/admin/products/${slug}/handshake`, { method: 'POST' });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Falha ao verificar');
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao verificar');
    } finally {
      setVerificando(null);
    }
  }

  if (erro && !produtos) return <p className="text-sm text-cz-danger">{erro}</p>;
  if (!produtos) return <p className="text-sm text-muted-foreground">Carregando…</p>;

  return (
    <div className="space-y-4">
      {erro && <p className="text-sm text-cz-danger">{erro}</p>}
      {aviso && <p className="rounded-lg border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] p-3 text-sm">{aviso}</p>}

      <NovoProduto gateways={gateways} onCriado={(m) => { setAviso(m); void carregar(); }} />

      {produtos.map((p) => {
        const i = p.integracao;
        return (
          <article key={p.id} className={shellPanel}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {i.ativa ? (
                    <CheckCircle2 size={17} className="shrink-0 text-cz-ok" aria-hidden />
                  ) : (
                    <XCircle size={17} className="shrink-0 text-muted-foreground" aria-hidden />
                  )}
                  <h2 className="text-base font-semibold">{p.name}</h2>
                  {!p.is_active && (
                    <span className="rounded-full bg-surface-hover px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      inativo
                    </span>
                  )}
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ${
                      i.ativa
                        ? 'bg-[var(--cz-accent-bg)] text-cz-accent-text dark:text-cz-accent'
                        : 'bg-surface-hover text-muted-foreground'
                    }`}
                  >
                    {i.ativa ? 'integração ativa' : 'integração pendente'}
                  </span>
                </div>

                <a href={p.base_url} target="_blank" rel="noopener noreferrer"
                  className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:underline">
                  {p.base_url}
                  <ExternalLink size={11} aria-hidden />
                </a>
              </div>

              <div className="flex gap-2">
                <button type="button" onClick={() => setEditando(editando === p.slug ? null : p.slug)}
                  className={shellSecondaryButton}>
                  <Pencil size={14} aria-hidden /> Editar
                </button>
                <button type="button" onClick={() => verificar(p.slug)} disabled={verificando === p.slug}
                  className={shellSecondaryButton}>
                  <RefreshCw size={14} aria-hidden /> {verificando === p.slug ? 'Verificando…' : 'Verificar'}
                </button>
              </div>
            </div>

            {editando === p.slug && (
              <EditarProduto
                produto={p}
                gateways={gateways}
                onFechar={() => setEditando(null)}
                onSalvo={(m) => { setAviso(m); setEditando(null); void carregar(); }}
              />
            )}

            {/* Os três fatos que sustentam o "ativa" */}
            <dl className="mt-4 grid gap-3 sm:grid-cols-3">
              {[
                { r: 'Credencial no cofre', ok: i.tem_credencial },
                { r: 'Conector', ok: i.contrato_ok, detalhe: `v${p.contract_version}` },
                {
                  r: 'Última sondagem',
                  ok: i.saude_ok,
                  detalhe: i.verificada_em
                    ? `${quando(i.verificada_em)}${i.latencia_ms != null ? ` · ${i.latencia_ms} ms` : ''}`
                    : 'nunca',
                },
              ].map((f) => (
                <div key={f.r} className="rounded-lg border border-[var(--card-border)] px-3 py-2">
                  <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{f.r}</dt>
                  <dd className={`mt-0.5 text-sm ${f.ok ? 'text-cz-ok' : 'text-muted-foreground'}`}>
                    {f.ok ? 'ok' : 'faltando'}
                    {f.detalhe && <span className="block text-xs text-muted-foreground">{f.detalhe}</span>}
                  </dd>
                </div>
              ))}
            </dl>

            {!i.ativa && (
              <p className="mt-3 text-sm text-muted">
                Falta: {i.faltando.join(', ')}.
                {i.erro && <span className="mt-1 block text-xs text-cz-danger">{i.erro}</span>}
              </p>
            )}

            {p.capacidades.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  O que este produto permite
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {p.capacidades.map((c) => (
                    <span key={c} className="rounded-full bg-surface-hover px-2.5 py-1 text-[10px] font-medium">
                      {CAPACIDADE[c] ?? c}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4 border-t border-[var(--card-border)] pt-3">
              <label htmlFor={`entrega-${p.slug}`} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Entrega de eventos
              </label>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <select
                  id={`entrega-${p.slug}`}
                  value={p.delivery_mode}
                  disabled={mudandoEntrega === p.slug || !MODOS_EDITAVEIS.includes(p.delivery_mode as (typeof MODOS_EDITAVEIS)[number])}
                  onChange={(e) => void trocarEntrega(p.slug, e.target.value)}
                  className="rounded-lg border border-[var(--card-border)] bg-[var(--card-bg)] px-2.5 py-1.5 text-xs disabled:opacity-60"
                >
                  {!MODOS_EDITAVEIS.includes(p.delivery_mode as (typeof MODOS_EDITAVEIS)[number]) && (
                    <option value={p.delivery_mode}>{MODO[p.delivery_mode] ?? p.delivery_mode}</option>
                  )}
                  {MODOS_EDITAVEIS.map((m) => (
                    <option key={m} value={m}>{MODO[m]}</option>
                  ))}
                </select>
                {mudandoEntrega === p.slug && (
                  <span className="text-xs text-muted-foreground">salvando…</span>
                )}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {p.delivery_mode === 'apply'
                  ? 'Compra aprovada cria a conta e libera o plano neste produto.'
                  : p.delivery_mode === 'shadow'
                    ? 'Calcula tudo e não escreve nada — é o período de conferência.'
                    : 'Nada é entregue: a compra vira pagamento no armazém e para aí.'}
              </p>
            </div>
          </article>
        );
      })}

      <p className="text-xs text-muted-foreground">
        Endereços de webhook ficam em{' '}
        <Link href="/painel/integracao" className="underline">Integração</Link> — é um só por
        gateway, atendendo todos os produtos.
      </p>
    </div>
  );
}
