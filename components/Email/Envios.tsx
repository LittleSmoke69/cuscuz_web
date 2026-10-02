'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { shellPanel, shellSecondaryButton } from '@/lib/shellStyles';
import Remetente from '@/components/Email/Remetente';

/**
 * Acompanhamento dos disparos: o que cada evento gerou, se saiu, e por onde.
 *
 * A coluna que carrega o peso é a de STATUS com o motivo junto. "Não saiu" tem
 * causas que pedem ações opostas — fila ainda não drenada, template desligado,
 * conta não criada, SMTP recusando — e uma tela que só mostrasse "enviado /
 * não enviado" deixaria quem olha adivinhando qual delas é.
 */

interface Caixa {
  remetente: string;
  autentica: string;
  nome: string | null;
}

interface Linha {
  id: string;
  produto: { slug: string; name: string } | null;
  evento: string | null;
  evento_rotulo: string;
  origem: 'template' | 'campanha' | 'avulso';
  template: string | null;
  destinatario: string;
  assunto: string | null;
  status: string;
  motivo: string | null;
  tentativas: number;
  enviado_em: string | null;
  criado_em: string;
  caixa: Caixa | null;
}

interface PorProduto {
  slug: string;
  name: string;
  total: number;
  enviados: number;
  pendentes: number;
  pulados: number;
  falhas: number;
  ultimo_envio: string | null;
}

interface SemEmail {
  id: string;
  produto: { slug: string; name: string } | null;
  evento: string;
  evento_rotulo: string;
  destinatario: string;
  recebido_em: string;
  situacao: string | null;
  cobertoPeloProduto: boolean;
}

interface Dados {
  resumo: { total: number; enviados: number; pendentes: number; pulados: number; falhas: number };
  porProduto: PorProduto[];
  linhas: Linha[];
  semEmail: SemEmail[];
}

const STATUS: Record<string, { rotulo: string; classe: string; titulo: string }> = {
  sent: { rotulo: 'enviado', classe: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400', titulo: 'Saiu pelo SMTP sem erro' },
  pending: { rotulo: 'na fila', classe: 'bg-amber-500/15 text-amber-700 dark:text-amber-400', titulo: 'Agendado, esperando o cron drenar' },
  processing: { rotulo: 'enviando', classe: 'bg-amber-500/15 text-amber-700 dark:text-amber-400', titulo: 'Reservado por uma execução do cron' },
  skipped: { rotulo: 'pulado', classe: 'bg-slate-500/15 text-slate-600 dark:text-slate-400', titulo: 'Decidiu-se não enviar — o motivo está ao lado' },
  suppressed: { rotulo: 'suprimido', classe: 'bg-slate-500/15 text-slate-600 dark:text-slate-400', titulo: 'Endereço na lista de supressão' },
  failed: { rotulo: 'falhou', classe: 'bg-red-500/15 text-red-700 dark:text-red-400', titulo: 'Tentativas esgotadas' },
  cancelled: { rotulo: 'cancelado', classe: 'bg-slate-500/15 text-slate-600 dark:text-slate-400', titulo: 'Cancelado antes de sair' },
};

function quando(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });
}

export default function Envios({ produto }: { produto: string }) {
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  const carregar = useCallback(async (slug: string) => {
    setCarregando(true);
    setErro(null);
    try {
      const res = await fetch(`/api/admin/email/envios${slug ? `?produto=${slug}` : ''}`);
      const json = (await res.json()) as { ok: boolean; data?: Dados; error?: string };
      if (!json.ok || !json.data) throw new Error(json.error || 'Falha ao carregar');
      setDados(json.data);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar');
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { void carregar(produto); }, [produto, carregar]);

  if (erro) return <p className="text-sm text-cz-danger">{erro}</p>;
  if (!dados) return <p className="text-sm text-muted">Carregando…</p>;

  const vazio = dados.linhas.length === 0;

  return (
    <div className="space-y-5">
      <Remetente />

      <section className={shellPanel}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="text-sm text-muted">
            Cada linha é um e-mail que um evento de faturamento mandou enviar.
          </p>
          <button
            type="button"
            onClick={() => void carregar(produto)}
            disabled={carregando}
            className={shellSecondaryButton}
          >
            <RefreshCw size={14} className={carregando ? 'animate-spin' : ''} aria-hidden />
            Atualizar
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            { r: 'Total', v: dados.resumo.total },
            { r: 'Enviados', v: dados.resumo.enviados },
            { r: 'Na fila', v: dados.resumo.pendentes },
            { r: 'Pulados', v: dados.resumo.pulados },
            { r: 'Falhas', v: dados.resumo.falhas },
          ].map((c) => (
            <div key={c.r} className="rounded-lg border border-[var(--card-border)] px-3 py-2.5">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{c.r}</p>
              <p className="mt-0.5 text-xl font-semibold tabular-nums">{c.v}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ─── Por SaaS ─── */}
      <section className={shellPanel}>
        <h2 className="mb-1 text-sm font-semibold">Por SaaS</h2>
        <p className="mb-4 text-sm text-muted">Qual produto disparou o quê.</p>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-[var(--card-border)] text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="pb-2 font-medium">Produto</th>
                <th className="pb-2 text-right font-medium">Enviados</th>
                <th className="pb-2 text-right font-medium">Na fila</th>
                <th className="pb-2 text-right font-medium">Pulados</th>
                <th className="pb-2 text-right font-medium">Falhas</th>
                <th className="pb-2 font-medium">Último envio</th>
              </tr>
            </thead>
            <tbody>
              {dados.porProduto.map((p) => (
                <tr key={p.slug} className="border-b border-[var(--card-border)] last:border-0">
                  <td className="py-2.5 font-medium">{p.name}</td>
                  <td className="py-2.5 text-right tabular-nums">{p.enviados || '—'}</td>
                  <td className="py-2.5 text-right tabular-nums">{p.pendentes || '—'}</td>
                  <td className="py-2.5 text-right tabular-nums">{p.pulados || '—'}</td>
                  <td className={`py-2.5 text-right tabular-nums ${p.falhas ? 'text-cz-danger' : ''}`}>
                    {p.falhas || '—'}
                  </td>
                  <td className="py-2.5 text-muted">{quando(p.ultimo_envio)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ─── Eventos que não geraram e-mail ─── */}
      {dados.semEmail.length > 0 && (() => {
        const descobertos = dados.semEmail.filter((e) => !e.cobertoPeloProduto);
        const cobertos = dados.semEmail.length - descobertos.length;
        return (
        <section className={shellPanel}>
          <h2 className={`mb-1 text-sm font-semibold ${descobertos.length ? 'text-cz-danger' : ''}`}>
            Eventos sem e-mail do Cuscuz ({dados.semEmail.length})
          </h2>
          <p className="mb-4 max-w-3xl text-sm leading-relaxed text-muted">
            {descobertos.length > 0 ? (
              <>
                <strong>{descobertos.length}</strong> são de SaaS sem motor de e-mail
                próprio — nesses o cliente pagou e não recebeu nada.
              </>
            ) : (
              <>Nenhum cliente ficou sem aviso.</>
            )}
            {cobertos > 0 && (
              <>
                {' '}Os outros <strong>{cobertos}</strong> são de um produto que
                manda os próprios e-mails: ali o silêncio do Cuscuz é o certo, e
                reprocessar mandaria uma segunda cópia para quem já recebeu.
              </>
            )}
          </p>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-[var(--card-border)] text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="pb-2 font-medium">Recebido</th>
                  <th className="pb-2 font-medium">Produto</th>
                  <th className="pb-2 font-medium">Evento</th>
                  <th className="pb-2 font-medium">Cliente</th>
                  <th className="pb-2 font-medium">Quem avisa o cliente</th>
                </tr>
              </thead>
              <tbody>
                {[...descobertos, ...dados.semEmail.filter((e) => e.cobertoPeloProduto)].map((e) => (
                  <tr key={e.id} className="border-b border-[var(--card-border)] align-top last:border-0">
                    <td className="py-2.5 whitespace-nowrap text-muted">{quando(e.recebido_em)}</td>
                    <td className="py-2.5 whitespace-nowrap font-medium">{e.produto?.name ?? '—'}</td>
                    <td className="py-2.5 whitespace-nowrap">{e.evento_rotulo}</td>
                    <td className="py-2.5 whitespace-nowrap">{e.destinatario}</td>
                    <td className="py-2.5">
                      {e.cobertoPeloProduto ? (
                        <span
                          className="inline-block rounded bg-slate-500/15 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-400"
                          title="Este SaaS tem motor de e-mail próprio e já avisou o cliente"
                        >
                          o próprio produto
                        </span>
                      ) : (
                        <span
                          className="inline-block rounded bg-red-500/15 px-1.5 py-0.5 text-xs font-medium text-red-700 dark:text-red-400"
                          title="Este SaaS não tem motor de e-mail — ninguém avisou o cliente"
                        >
                          ninguém
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        );
      })()}

      {/* ─── Linha a linha ─── */}
      <section className={shellPanel}>
        <h2 className="mb-1 text-sm font-semibold">Disparos</h2>
        <p className="mb-4 text-sm text-muted">Do mais recente para o mais antigo.</p>

        {vazio ? (
          <div className="rounded-lg border border-dashed border-[var(--card-border)] px-4 py-8 text-center">
            <p className="text-sm font-medium">Nenhum disparo ainda</p>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
              Um e-mail entra aqui quando um evento de faturamento chega e existe
              template ou campanha para aquele evento.
              {dados.semEmail.length > 0
                ? ' Há eventos na seção acima esperando — eles chegaram antes desta ligação existir.'
                : ' Se houve compra e nada apareceu, confira se o cron email-schedule está rodando.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-sm">
              <thead>
                <tr className="border-b border-[var(--card-border)] text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="pb-2 font-medium">Quando</th>
                  <th className="pb-2 font-medium">Produto</th>
                  <th className="pb-2 font-medium">Evento</th>
                  <th className="pb-2 font-medium">E-mail</th>
                  <th className="pb-2 font-medium">Destinatário</th>
                  <th className="pb-2 font-medium">Saiu por</th>
                  <th className="pb-2 font-medium">Situação</th>
                </tr>
              </thead>
              <tbody>
                {dados.linhas.map((l) => {
                  const s = STATUS[l.status] ?? {
                    rotulo: l.status,
                    classe: 'bg-slate-500/15 text-slate-600',
                    titulo: l.status,
                  };
                  return (
                    <tr key={l.id} className="border-b border-[var(--card-border)] align-top last:border-0">
                      <td className="py-2.5 whitespace-nowrap text-muted">{quando(l.criado_em)}</td>
                      <td className="py-2.5 whitespace-nowrap font-medium">{l.produto?.name ?? '—'}</td>
                      <td className="py-2.5 whitespace-nowrap">{l.evento_rotulo}</td>
                      <td className="py-2.5">
                        <span className="font-medium">{l.template ?? (l.origem === 'campanha' ? 'campanha' : '—')}</span>
                        {l.assunto && (
                          <span className="block max-w-[240px] truncate text-xs text-muted" title={l.assunto}>
                            {l.assunto}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 whitespace-nowrap">{l.destinatario}</td>
                      <td className="py-2.5 whitespace-nowrap">
                        {l.caixa ? (
                          <>
                            <span>{l.caixa.remetente}</span>
                            {l.caixa.autentica !== l.caixa.remetente && (
                              <span
                                className="block text-xs text-muted"
                                title="Caixa que de fato autenticou no SMTP — pode diferir do remetente exibido"
                              >
                                via {l.caixa.autentica}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="py-2.5">
                        <span
                          title={s.titulo}
                          className={`inline-block rounded px-1.5 py-0.5 text-xs font-medium ${s.classe}`}
                        >
                          {s.rotulo}
                        </span>
                        {l.enviado_em && l.status === 'sent' && (
                          <span className="block text-xs text-muted">{quando(l.enviado_em)}</span>
                        )}
                        {l.motivo && (
                          <span className="mt-0.5 block max-w-[280px] text-xs leading-snug text-muted" title={l.motivo}>
                            {l.motivo}
                          </span>
                        )}
                        {l.tentativas > 1 && (
                          <span className="block text-xs text-muted">{l.tentativas} tentativas</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
