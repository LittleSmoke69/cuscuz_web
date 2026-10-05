'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, Eye, EyeOff, RefreshCw, X } from 'lucide-react';
import Ofertas from '@/components/Integracao/Ofertas';

/**
 * Mesmo formato da tela de webhooks do ZapTurboMax
 * (app/admin/webhooks/evolution/page.tsx): cartões PROD e TEST lado a lado com
 * a URL num input somente leitura e botão de copiar, ponto de status com o
 * último evento, tabela de eventos recebidos e modal do payload.
 *
 * Duas diferenças, e as duas são por necessidade desta tela:
 *
 *  - são DOIS gateways (Cakto e Kiwify), então o par PROD/TEST se repete por
 *    gateway;
 *  - o token só é revelado a quem administra credenciais. A URL precisa
 *    contê-lo para ser colada no painel do gateway, mas quem só acompanha
 *    eventos não precisa do valor.
 */

interface GatewayUrls {
  slug: string;
  nome: string;
  configurado: boolean;
  base_url: string;
  url_prod: string | null;
  url_teste: string | null;
  url_mascarada: string;
  token_hint: string | null;
  como_autentica: string;
  header_alternativo: string | null;
  ultimo_evento_em?: string | null;
}

interface Evento {
  id: string;
  event_type: string | null;
  external_order_id: string | null;
  external_offer_id: string | null;
  env: string;
  routing_status: string;
  routing_reason: string | null;
  customer_email: string | null;
  customer_name: string | null;
  amount_cents: number | null;
  payment_method: string | null;
  received_at: string;
  processed_at: string | null;
  process_error: string | null;
  normalized_json: unknown;
  products: { slug: string; name: string } | null;
  gateways: { slug: string; name: string } | null;
}

interface Dados {
  pode_revelar_token: boolean;
  gateways: GatewayUrls[];
  produtos: { slug: string; name: string }[];
  stats: { total: number; processados: number; erros: number; sem_dono: number; ultimo_em: string | null };
  eventos: Evento[];
}

const brl = (c: number | null) =>
  c == null ? '—' : (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const dataHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';

function tempoAtras(iso: string | null): string {
  if (!iso) return 'nunca';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `há ${s}s`;
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return `há ${Math.round(s / 86400)} d`;
}

/** Verde até 1 h, âmbar até 24 h, vermelho além — e cinza se nunca chegou nada. */
function corDoStatus(iso: string | null): string {
  if (!iso) return 'bg-muted-foreground';
  const h = (Date.now() - new Date(iso).getTime()) / 3600000;
  if (h < 1) return 'bg-cz-ok';
  // `cz-warn` e não âmbar do Tailwind: com o acento amarelo da marca, um âmbar
  // genérico ao lado dele vira a mesma cor e o alerta deixa de alertar.
  if (h < 24) return 'bg-cz-warn';
  return 'bg-cz-danger';
}

export default function IntegracaoView() {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revelados, setRevelados] = useState<Record<string, boolean>>({});
  const [selecionado, setSelecionado] = useState<Evento | null>(null);
  const [carregando, setCarregando] = useState(false);

  const carregar = useCallback(async (status: string) => {
    setCarregando(true);
    try {
      const res = await fetch(`/api/admin/integracao${status ? `?status=${status}` : ''}`);
      const json = (await res.json()) as { ok: boolean; data?: Dados; error?: string };
      if (!json.ok || !json.data) {
        setErro(json.error || 'Falha ao carregar');
        return;
      }
      setD(json.data);
      setErro(null);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar(filtro);
  }, [carregar, filtro]);

  async function copyToClipboard(texto: string, id: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      /* clipboard bloqueado: o input continua selecionável */
    }
  }

  async function atribuir(eventoId: string, produtoSlug: string) {
    try {
      const res = await fetch(`/api/admin/integracao/eventos/${eventoId}/atribuir`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ produto: produtoSlug, aprender_oferta: true }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Falha ao atribuir');
      await carregar(filtro);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao atribuir');
    }
  }

  if (erro && !d) return <p className="text-sm text-cz-danger">{erro}</p>;
  if (!d) return <p className="text-sm text-muted-foreground">Carregando…</p>;

  const cartao = (
    g: GatewayUrls,
    tipo: 'PROD' | 'TEST',
  ): { id: string; url: string; segredo: boolean } => {
    const id = `${g.slug}-${tipo.toLowerCase()}`;
    const real = tipo === 'PROD' ? g.url_prod : g.url_teste;
    const mascarada = tipo === 'PROD' ? g.url_mascarada : `${g.url_mascarada}&mode=test`;
    const visivel = revelados[id] ?? false;
    return { id, url: real && visivel ? real : mascarada, segredo: Boolean(real) };
  };

  return (
    <div className="space-y-6">
      {erro && <p className="text-sm text-cz-danger">{erro}</p>}

      {/* ─── Webhooks: um endereço por gateway, para todos os SaaS ─── */}
      {d.gateways.map((g) => (
        <section key={g.slug} className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl font-semibold">{g.nome}</h2>
            {g.configurado ? (
              <span className="rounded-full bg-[var(--cz-accent-bg)] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-cz-accent-text dark:text-cz-accent">
                token {g.token_hint}
              </span>
            ) : (
              <span className="text-xs text-cz-danger">sem token — defina WEBHOOK_TOKEN</span>
            )}
            <span className="text-xs text-muted-foreground">{g.como_autentica}</span>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {(['PROD', 'TEST'] as const).map((tipo) => {
              const c = cartao(g, tipo);
              return (
                <div
                  key={c.id}
                  className="rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] p-6 shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none"
                >
                  <h3 className="mb-4 text-xl font-semibold">Webhook {tipo}</h3>
                  <div className="space-y-4">
                    <div>
                      <label htmlFor={c.id} className="text-sm font-medium text-muted">
                        URL:
                      </label>
                      <div className="mt-1 flex gap-2">
                        <input
                          id={c.id}
                          type="text"
                          value={c.url}
                          readOnly
                          onFocus={(e) => e.currentTarget.select()}
                          className="min-w-0 flex-1 rounded-lg border border-[var(--input-border)] bg-surface-hover px-3 py-2 font-mono text-sm"
                        />
                        {c.segredo && (
                          <button
                            type="button"
                            aria-label={revelados[c.id] ? 'Ocultar token' : 'Revelar token'}
                            onClick={() => setRevelados((r) => ({ ...r, [c.id]: !r[c.id] }))}
                            className="rounded-lg border border-[var(--card-border)] px-4 py-2 transition hover:bg-surface-hover"
                          >
                            {revelados[c.id] ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label="Copiar URL"
                          onClick={() =>
                            copyToClipboard(
                              (tipo === 'PROD' ? g.url_prod : g.url_teste) ?? c.url,
                              c.id,
                            )
                          }
                          className="rounded-lg border border-[var(--card-border)] px-4 py-2 transition hover:bg-surface-hover"
                        >
                          {copiedId === c.id ? (
                            <CheckCircle2 className="h-5 w-5 text-cz-ok" />
                          ) : (
                            <Copy className="h-5 w-5" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className={`h-3 w-3 rounded-full ${corDoStatus(d.stats.ultimo_em)}`} />
                      <span className="text-sm text-muted">
                        Último evento: {tempoAtras(d.stats.ultimo_em)}
                      </span>
                    </div>

                    {tipo === 'TEST' && (
                      <p className="text-xs text-muted-foreground">
                        Grava e normaliza igual à produção, mas não altera plano nenhum.
                      </p>
                    )}
                    {tipo === 'PROD' && (
                      <p className="text-xs text-muted-foreground">
                        Um endereço para <strong>todos os SaaS</strong>, e o mesmo token de todos os
                        gateways.
                        {g.header_alternativo && (
                          <> Alternativa ao token na URL: header <code>{g.header_alternativo}</code>.</>
                        )}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {!d.pode_revelar_token && (
        <p className="text-xs text-muted-foreground">
          As URLs aparecem com o token mascarado no seu perfil. Só quem administra credenciais vê o
          valor — e o botão de copiar leva a versão mascarada.
        </p>
      )}

      {/* ─── Contadores ─── */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { r: 'Eventos', v: d.stats.total, alerta: false },
          { r: 'Processados', v: d.stats.processados, alerta: false },
          { r: 'Com erro', v: d.stats.erros, alerta: d.stats.erros > 0 },
          { r: 'Sem dono', v: d.stats.sem_dono, alerta: d.stats.sem_dono > 0 },
        ].map((c) => (
          <div
            key={c.r}
            className={`rounded-[14px] border p-4 shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none ${
              c.alerta
                ? 'border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)]'
                : 'border-[var(--card-border)] bg-[var(--card-bg)]'
            }`}
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {c.r}
            </p>
            <p className="mt-1 text-2xl font-bold">{c.v.toLocaleString('pt-BR')}</p>
          </div>
        ))}
      </div>

      {d.stats.sem_dono > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] p-4">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-cz-warn" aria-hidden />
          <p className="text-sm leading-relaxed">
            {d.stats.sem_dono} evento(s) chegaram sem produto identificado — quase sempre uma oferta
            nova criada no painel do gateway. Nada foi perdido: atribua na tabela e a oferta fica
            mapeada, resolvendo também os próximos.
          </p>
        </div>
      )}

      {/* ─── Ofertas ─── */}
      <Ofertas />

      {/* ─── Eventos recebidos ─── */}
      <section className="rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] p-6 shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Eventos recebidos</h2>
          <div className="flex gap-2">
            <select
              value={filtro}
              onChange={(e) => setFiltro(e.target.value)}
              aria-label="Filtrar eventos"
              className="rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-sm"
            >
              <option value="">Todos</option>
              <option value="unrouted">Sem dono</option>
              <option value="ambiguous">Ambíguos</option>
              <option value="routed">Atribuídos</option>
            </select>
            <button
              type="button"
              onClick={() => carregar(filtro)}
              className="flex items-center gap-2 rounded-lg bg-[image:var(--cz-gradient)] px-4 py-2 text-sm font-semibold text-cz-on-accent transition hover:opacity-95"
            >
              <RefreshCw className="h-4 w-4" />
              {carregando ? 'Atualizando…' : 'Atualizar'}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[840px] text-left text-sm">
            <thead className="border-b border-[var(--card-border)] text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-3 py-3">Recebido</th>
                <th className="px-3 py-3">Evento</th>
                <th className="px-3 py-3">Produto</th>
                <th className="px-3 py-3">Cliente</th>
                <th className="px-3 py-3">Valor</th>
                <th className="px-3 py-3">Situação</th>
              </tr>
            </thead>
            <tbody>
              {d.eventos.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">
                    Nenhum evento ainda.
                  </td>
                </tr>
              )}
              {d.eventos.map((e) => (
                <tr
                  key={e.id}
                  className="border-t border-[var(--card-border)] align-top transition hover:bg-surface-hover"
                >
                  <td className="px-3 py-3 text-xs text-muted-foreground">{dataHora(e.received_at)}</td>
                  <td className="px-3 py-3">
                    <button
                      type="button"
                      onClick={() => setSelecionado(e)}
                      className="text-left font-medium underline-offset-2 hover:underline"
                    >
                      {e.event_type ?? '—'}
                    </button>
                    <span className="block text-xs text-muted-foreground">
                      {e.gateways?.name ?? '—'}
                      {e.env === 'test' && ' · teste'}
                    </span>
                    {e.external_order_id && (
                      <code className="block text-xs text-muted-foreground">{e.external_order_id}</code>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {e.products ? (
                      <span>{e.products.name}</span>
                    ) : (
                      <div className="min-w-[150px]">
                        <span className="text-xs text-cz-warn">sem dono</span>
                        <select
                          defaultValue=""
                          aria-label="Atribuir a um produto"
                          onChange={(ev) => ev.target.value && atribuir(e.id, ev.target.value)}
                          className="mt-1 block w-full rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-2 py-1 text-xs"
                        >
                          <option value="">Atribuir a…</option>
                          {d.produtos.map((p) => (
                            <option key={p.slug} value={p.slug}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                        {e.external_offer_id && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            oferta <code>{e.external_offer_id}</code>
                          </p>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <span className="block max-w-[180px] truncate text-xs">{e.customer_email ?? '—'}</span>
                    {e.customer_name && (
                      <span className="block max-w-[180px] truncate text-xs text-muted-foreground">
                        {e.customer_name}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs">
                    {brl(e.amount_cents)}
                    {e.payment_method && (
                      <span className="block text-muted-foreground">{e.payment_method}</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs">
                    {e.process_error ? (
                      <span className="text-cz-danger">{e.process_error.slice(0, 80)}</span>
                    ) : e.processed_at ? (
                      <span className="text-cz-ok">processado</span>
                    ) : e.routing_status !== 'routed' ? (
                      <span className="text-cz-warn">{e.routing_reason ?? 'aguardando atribuição'}</span>
                    ) : (
                      <span className="text-muted-foreground">na fila</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ─── Modal do payload ─── */}
      {selecionado && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          onClick={() => setSelecionado(null)}
          role="presentation"
        >
          <div
            className="max-h-[80vh] w-full max-w-3xl overflow-hidden rounded-lg border border-[var(--card-border)] bg-[var(--card-bg)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Payload do evento"
          >
            <div className="flex items-center justify-between border-b border-[var(--card-border)] px-6 py-4">
              <h3 className="text-xl font-semibold">Payload do Evento</h3>
              <button type="button" onClick={() => setSelecionado(null)} aria-label="Fechar">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[55vh] overflow-auto px-6 py-4">
              <pre className="whitespace-pre-wrap break-all rounded-lg bg-surface-hover p-4 font-mono text-xs">
                {JSON.stringify(selecionado.normalized_json, null, 2)}
              </pre>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--card-border)] px-6 py-4">
              <button
                type="button"
                onClick={() =>
                  copyToClipboard(JSON.stringify(selecionado.normalized_json, null, 2), 'modal-payload')
                }
                className="flex items-center gap-2 rounded-lg border border-[var(--card-border)] px-4 py-2 text-sm transition hover:bg-surface-hover"
              >
                {copiedId === 'modal-payload' ? (
                  <CheckCircle2 className="h-4 w-4 text-cz-ok" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                Copiar JSON
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
