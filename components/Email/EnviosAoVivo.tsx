'use client';

import { useCallback, useEffect, useState } from 'react';
import { Activity, ArrowRight, RefreshCw } from 'lucide-react';
import { shellPanel, shellSecondaryButton } from '@/lib/shellStyles';

/**
 * Card fixo no topo de E-mails: o que os eventos que chegam estão mandando.
 *
 * O acompanhamento completo existe ("Acompanhar envios"), mas mora atrás do
 * menu de configuração — e é justamente o que se quer ver sem procurar: a
 * compra que acabou de entrar gerou a boas-vindas? saiu? ficou presa por quê?
 * Atualiza sozinho a cada 30 s enquanto a aba está visível.
 */

interface Resumo {
  horas: number;
  contagens: Record<'pending' | 'processing' | 'sent' | 'skipped' | 'failed' | 'cancelled', number>;
  sem_email: number;
  recentes: {
    id: string;
    produto: string;
    evento: string;
    origem: string;
    destinatario: string;
    status: string;
    motivo: string | null;
    tentativas: number;
    quando: string;
    agendado_para: string | null;
  }[];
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
};

function hora(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo',
  });
}

export default function EnviosAoVivo({ onVerTudo }: { onVerTudo: () => void }) {
  const [horas, setHoras] = useState(24);
  const [r, setR] = useState<Resumo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [atualizado, setAtualizado] = useState<Date | null>(null);
  const [carregando, setCarregando] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const res = await fetch(`/api/admin/email/envios/resumo?horas=${horas}`);
      const json = (await res.json()) as { ok: boolean; data?: Resumo; error?: string };
      if (!json.ok || !json.data) throw new Error(json.error || 'Falha ao carregar');
      setR(json.data); setErro(null); setAtualizado(new Date());
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar');
    } finally {
      setCarregando(false);
    }
  }, [horas]);

  useEffect(() => {
    void carregar();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void carregar(); }, 30_000);
    return () => clearInterval(t);
  }, [carregar]);

  const c = r?.contagens;
  const numeros = c ? [
    { rotulo: 'Enviados', valor: c.sent, classe: 'text-cz-ok' },
    { rotulo: 'Na fila', valor: c.pending + c.processing, classe: c.pending + c.processing ? 'text-cz-warn' : '' },
    { rotulo: 'Pulados', valor: c.skipped, classe: '' },
    { rotulo: 'Falhas', valor: c.failed, classe: c.failed ? 'text-cz-danger' : '' },
    { rotulo: 'Eventos sem e-mail', valor: r.sem_email, classe: r.sem_email ? 'text-cz-warn' : '', dica: 'Eventos que chegaram e não acharam template nem automação' },
  ] : [];

  return (
    <section className={`${shellPanel} space-y-4`} aria-labelledby="envios-ao-vivo">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Activity size={16} aria-hidden className="text-cz-accent" />
          <h2 id="envios-ao-vivo" className="text-sm font-semibold">E-mails disparados por eventos</h2>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${erro ? 'bg-cz-danger' : 'bg-cz-ok'} ${carregando ? 'animate-pulse' : ''}`} aria-hidden />
            {erro ? 'sem conexão' : atualizado ? `atualizado ${atualizado.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : 'carregando'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-[var(--card-border)] p-0.5" role="radiogroup" aria-label="Período">
            {JANELAS.map((j) => (
              <button key={j.horas} type="button" role="radio" aria-checked={horas === j.horas} onClick={() => setHoras(j.horas)}
                className={`rounded px-2.5 py-1 text-xs ${horas === j.horas ? 'bg-[var(--cz-accent-bg)] font-medium' : 'text-muted-foreground'}`}>
                {j.rotulo}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void carregar()} aria-label="Atualizar agora" className={shellSecondaryButton}>
            <RefreshCw size={14} aria-hidden className={carregando ? 'animate-spin' : ''} />
          </button>
          <button type="button" onClick={onVerTudo} className={shellSecondaryButton}>
            Ver tudo <ArrowRight size={14} aria-hidden />
          </button>
        </div>
      </div>

      {erro && !r && <p className="text-sm text-cz-danger">{erro}</p>}

      {r && (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {numeros.map((n) => (
              <div key={n.rotulo} className="rounded-lg border border-[var(--card-border)] px-3 py-2" title={n.dica}>
                <dt className="text-xs text-muted-foreground">{n.rotulo}</dt>
                <dd className={`text-xl font-semibold tabular-nums ${n.classe}`}>{n.valor}</dd>
              </div>
            ))}
          </dl>

          {r.recentes.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum e-mail gerado por evento ainda.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <caption className="sr-only">Últimos e-mails gerados por eventos</caption>
                <thead className="border-b border-[var(--card-border)] text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-2 py-1.5">Quando</th>
                    <th className="px-2 py-1.5">Produto · evento</th>
                    <th className="px-2 py-1.5">Para</th>
                    <th className="px-2 py-1.5">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {r.recentes.map((l) => {
                    const s = STATUS[l.status] ?? { rotulo: l.status, classe: '' };
                    return (
                      <tr key={l.id} className="border-t border-[var(--card-border)] align-top">
                        <td className="whitespace-nowrap px-2 py-2 text-xs tabular-nums text-muted">{hora(l.quando)}</td>
                        <td className="px-2 py-2">
                          <span className="font-medium">{l.produto}</span> · {l.evento}
                          <span className="block text-xs text-muted-foreground">{l.origem}</span>
                        </td>
                        <td className="max-w-[240px] truncate px-2 py-2 text-xs">{l.destinatario}</td>
                        <td className="px-2 py-2">
                          <span className={`rounded px-1.5 py-0.5 text-xs ${s.classe}`}>{s.rotulo}</span>
                          {l.agendado_para && <span className="block text-xs text-muted-foreground">sai {hora(l.agendado_para)}</span>}
                          {l.motivo && l.status !== 'sent' && (
                            <span className="mt-0.5 block max-w-[320px] text-xs text-muted-foreground" title={l.motivo}>{l.motivo}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
