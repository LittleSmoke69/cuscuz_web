'use client';

import { useCallback, useEffect, useState } from 'react';
import { Activity, ArrowRight, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { shellPanel, shellSecondaryButton } from '@/lib/shellStyles';

/**
 * Card de E-mails: o que os eventos que chegam estão mandando.
 *
 * O acompanhamento completo existe ("Acompanhar envios"), mas mora atrás do
 * menu de configuração — e é justamente o que se quer ver sem procurar: a
 * compra que acabou de entrar gerou a boas-vindas? saiu? ficou presa por quê?
 *
 * Os números do topo SÃO os filtros: clicar em "Falhas" mostra só as falhas.
 * "Sem e-mail" lista o outro lado — eventos que chegaram e não acharam
 * template nem automação, e por isso nem entraram na fila. Atualiza sozinho a
 * cada 30 s enquanto a aba está visível.
 */

type Filtro = 'todos' | 'sent' | 'fila' | 'skipped' | 'failed' | 'sem_email';

interface Item {
  id: string;
  produto: string;
  evento: string;
  origem: string | null;
  destinatario: string;
  status: string;
  motivo: string | null;
  quando: string;
  agendado_para: string | null;
}

interface Resumo {
  horas: number;
  pagina: number;
  por_pagina: number;
  total: number;
  contagens: Record<'pending' | 'processing' | 'sent' | 'skipped' | 'failed' | 'cancelled', number>;
  sem_email: number;
  itens: Item[];
}

const JANELAS = [
  { horas: 1, rotulo: '1 h' },
  { horas: 24, rotulo: '24 h' },
  { horas: 168, rotulo: '7 dias' },
];

const STATUS: Record<string, { rotulo: string; classe: string }> = {
  sent: { rotulo: 'enviado', classe: 'bg-cz-ok/15 text-cz-ok' },
  pending: { rotulo: 'na fila', classe: 'bg-cz-warn/15 text-cz-warn' },
  processing: { rotulo: 'enviando', classe: 'bg-cz-warn/15 text-cz-warn' },
  skipped: { rotulo: 'pulado', classe: 'bg-slate-500/15 text-slate-600 dark:text-slate-400' },
  failed: { rotulo: 'falhou', classe: 'bg-cz-danger/15 text-cz-danger' },
  cancelled: { rotulo: 'cancelado', classe: 'bg-slate-500/15 text-slate-600 dark:text-slate-400' },
  sem_email: { rotulo: 'sem e-mail', classe: 'bg-cz-warn/15 text-cz-warn' },
};

const VAZIO: Record<Filtro, string> = {
  todos: 'Nenhum e-mail gerado por evento neste período.',
  sent: 'Nenhum e-mail enviado neste período.',
  fila: 'A fila está vazia — nada esperando para sair.',
  skipped: 'Nenhum e-mail pulado neste período.',
  failed: 'Nenhuma falha neste período.',
  sem_email: 'Todo evento que chegou neste período achou um template ou automação.',
};

const absoluta = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

function relativa(iso: string): string {
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  const futuro = s < 0;
  const a = Math.abs(s);
  const txt = a < 60 ? 'segundos' : a < 3600 ? `${Math.round(a / 60)} min` : a < 86_400 ? `${Math.round(a / 3600)} h` : `${Math.round(a / 86_400)} d`;
  return a < 60 ? (futuro ? 'em instantes' : 'agora') : futuro ? `em ${txt}` : `há ${txt}`;
}

export default function EnviosAoVivo({ onVerTudo }: { onVerTudo: () => void }) {
  const [horas, setHoras] = useState(24);
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [pagina, setPagina] = useState(1);
  const [r, setR] = useState<Resumo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [atualizado, setAtualizado] = useState<Date | null>(null);
  const [carregando, setCarregando] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const q = new URLSearchParams({ horas: String(horas), filtro, pagina: String(pagina) });
      const res = await fetch(`/api/admin/email/envios/resumo?${q}`);
      const json = (await res.json()) as { ok: boolean; data?: Resumo; error?: string };
      if (!json.ok || !json.data) throw new Error(json.error || 'Falha ao carregar');
      setR(json.data); setErro(null); setAtualizado(new Date());
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar');
    } finally {
      setCarregando(false);
    }
  }, [horas, filtro, pagina]);

  useEffect(() => {
    void carregar();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void carregar(); }, 30_000);
    return () => clearInterval(t);
  }, [carregar]);

  function filtrar(f: Filtro) { setFiltro(f); setPagina(1); }
  function janela(h: number) { setHoras(h); setPagina(1); }

  const c = r?.contagens;
  const blocos: { id: Filtro; rotulo: string; valor: number; tom: string; dica?: string }[] = c ? [
    { id: 'todos', rotulo: 'Todos', valor: c.sent + c.pending + c.processing + c.skipped + c.failed + c.cancelled, tom: '' },
    { id: 'sent', rotulo: 'Enviados', valor: c.sent, tom: 'text-cz-ok' },
    { id: 'fila', rotulo: 'Na fila', valor: c.pending + c.processing, tom: c.pending + c.processing ? 'text-cz-warn' : '' },
    { id: 'skipped', rotulo: 'Pulados', valor: c.skipped, tom: '', dica: 'Não saíram de propósito: template desligado, faltou senha, link ou endereço suprimido' },
    { id: 'failed', rotulo: 'Falhas', valor: c.failed, tom: c.failed ? 'text-cz-danger' : '', dica: 'O servidor de e-mail recusou depois de todas as tentativas' },
    { id: 'sem_email', rotulo: 'Sem e-mail', valor: r!.sem_email, tom: r!.sem_email ? 'text-cz-warn' : '', dica: 'Eventos que chegaram e não acharam template nem automação' },
  ] : [];

  const totalPaginas = r ? Math.max(1, Math.ceil(r.total / r.por_pagina)) : 1;
  const primeiro = r && r.total ? (r.pagina - 1) * r.por_pagina + 1 : 0;
  const ultimo = r ? Math.min(r.total, r.pagina * r.por_pagina) : 0;

  return (
    <section className={`${shellPanel} space-y-4`} aria-labelledby="envios-ao-vivo">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Activity size={16} aria-hidden className="text-cz-accent" />
            <h2 id="envios-ao-vivo" className="text-sm font-semibold">E-mails disparados por eventos</h2>
          </div>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${erro ? 'bg-cz-danger' : 'bg-cz-ok'} ${carregando ? 'animate-pulse' : ''}`} aria-hidden />
            {erro ? 'Sem conexão — tentando de novo' : atualizado ? `Ao vivo · atualizado às ${atualizado.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : 'Carregando…'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-[var(--card-border)] p-0.5" role="radiogroup" aria-label="Período">
            {JANELAS.map((j) => (
              <button key={j.horas} type="button" role="radio" aria-checked={horas === j.horas} onClick={() => janela(j.horas)}
                className={`rounded px-2.5 py-1 text-xs transition ${horas === j.horas ? 'bg-[var(--cz-accent-bg)] font-medium' : 'text-muted-foreground hover:text-[var(--foreground)]'}`}>
                {j.rotulo}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void carregar()} aria-label="Atualizar agora" title="Atualizar agora" className={shellSecondaryButton}>
            <RefreshCw size={14} aria-hidden className={carregando ? 'animate-spin' : ''} />
          </button>
          <button type="button" onClick={onVerTudo} className={shellSecondaryButton}>
            Acompanhamento completo <ArrowRight size={14} aria-hidden />
          </button>
        </div>
      </div>

      {erro && !r && <p className="text-sm text-cz-danger">{erro}</p>}
      {!r && !erro && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6" aria-hidden>
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-surface-hover" />)}
        </div>
      )}

      {r && (
        <>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6" role="group" aria-label="Filtrar por situação">
            {blocos.map((b) => (
              <button key={b.id} type="button" aria-pressed={filtro === b.id} onClick={() => filtrar(b.id)} title={b.dica}
                className={`rounded-lg border px-3 py-2 text-left transition ${filtro === b.id ? 'border-cz-accent bg-[var(--cz-accent-bg)] ring-1 ring-cz-accent' : 'border-[var(--card-border)] hover:bg-surface-hover'}`}>
                <span className="block text-xs text-muted-foreground">{b.rotulo}</span>
                <span className={`block text-xl font-semibold tabular-nums ${b.tom}`}>{b.valor}</span>
              </button>
            ))}
          </div>

          <div className={`transition-opacity ${carregando ? 'opacity-60' : ''}`}>
            {r.itens.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--card-border)] px-4 py-6 text-center text-sm text-muted-foreground">{VAZIO[filtro]}</p>
            ) : (
              <ul className="divide-y divide-[var(--card-border)] rounded-lg border border-[var(--card-border)]">
                {r.itens.map((l) => {
                  const s = STATUS[l.status] ?? { rotulo: l.status, classe: '' };
                  const alerta = l.status === 'failed' ? 'text-cz-danger' : 'text-muted-foreground';
                  return (
                    <li key={l.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2.5 sm:flex-nowrap">
                      <span className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-xs ${s.classe}`}>{s.rotulo}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm"><span className="font-medium">{l.produto}</span> <span className="text-muted-foreground">·</span> {l.evento}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {l.destinatario}{l.origem ? ` · ${l.origem}` : ''}
                        </p>
                        {l.motivo && <p className={`mt-0.5 text-xs ${alerta}`}>{l.motivo}</p>}
                      </div>
                      <div className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                        <time dateTime={l.quando} title={absoluta(l.quando)}>{relativa(l.quando)}</time>
                        {l.agendado_para && <span className="block" title={absoluta(l.agendado_para)}>sai {relativa(l.agendado_para)}</span>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {r.total > 0 && (
            <nav className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground" aria-label="Paginação">
              <span className="tabular-nums">Mostrando {primeiro}–{ultimo} de {r.total}</span>
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => setPagina((p) => Math.max(1, p - 1))} disabled={pagina <= 1 || carregando}
                  aria-label="Página anterior" className={`${shellSecondaryButton} disabled:opacity-40`}>
                  <ChevronLeft size={14} aria-hidden />
                </button>
                <span className="px-2 tabular-nums">Página {r.pagina} de {totalPaginas}</span>
                <button type="button" onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))} disabled={pagina >= totalPaginas || carregando}
                  aria-label="Próxima página" className={`${shellSecondaryButton} disabled:opacity-40`}>
                  <ChevronRight size={14} aria-hidden />
                </button>
              </div>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
