'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Megaphone, RefreshCw, Send, Trash2 } from 'lucide-react';
import { shellPanel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';
import MontarLista from '@/components/Email/MontarLista';
import NovoDisparo from '@/components/Email/NovoDisparo';
import { ROTULO_ORIGEM, api, dataCurta, post, type Audiencia, type Produto } from '@/components/Email/audiencias-comum';

/**
 * Audiências e disparo em massa.
 *
 * Três passos, e cada um é um objeto salvo, não um assistente que se perde ao
 * fechar a aba:
 *
 *   1. LISTA — quem recebe (MontarLista).
 *   2. DISPARO — qual texto e qual marca vão para essa lista (NovoDisparo).
 *      Nasce como rascunho; testar é grátis e não toca ninguém da lista.
 *   3. FILA — só quando alguém aperta "Enfileirar". O cron esvazia a fila
 *      respeitando a cota diária da caixa.
 */

interface Disparo {
  id: string;
  name: string;
  status: 'draft' | 'queued' | 'cancelled';
  purpose: 'marketing' | 'transactional';
  template_key: string | null;
  subject: string | null;
  total_queued: number;
  created_at: string;
  email_audiences: { id: string; name: string } | null;
  products: Produto | null;
  fila: Record<string, number>;
}

const STATUS_DISPARO = {
  draft: { rotulo: 'rascunho', classe: 'bg-slate-500/15 text-slate-600 dark:text-slate-400' },
  queued: { rotulo: 'na fila', classe: 'bg-cz-warn/15 text-cz-warn' },
  cancelled: { rotulo: 'cancelado', classe: 'bg-slate-500/15 text-slate-600 dark:text-slate-400' },
} as const;

export default function Audiencias() {
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [audiencias, setAudiencias] = useState<Audiencia[] | null>(null);
  const [disparos, setDisparos] = useState<Disparo[] | null>(null);
  const [cotaHoje, setCotaHoje] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aoDisparar, setAoDisparar] = useState<Audiencia | null>(null);
  const [testeEmail, setTesteEmail] = useState('');
  const formDisparo = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([
        api<{ audiencias: Audiencia[]; produtos: Produto[] }>('/api/admin/email/audiencias'),
        api<{ disparos: Disparo[]; cotaHoje: number }>('/api/admin/email/broadcasts'),
      ]);
      setAudiencias(a.audiencias);
      setProdutos(a.produtos);
      setDisparos(b.disparos);
      setCotaHoje(b.cotaHoje);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar');
    }
  }, []);

  useEffect(() => { void carregar(); }, [carregar]);

  useEffect(() => {
    if (aoDisparar) formDisparo.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [aoDisparar]);

  function avisar(msg: string) {
    setErro(null);
    setAviso(msg);
    void carregar();
  }

  async function excluir(a: Audiencia) {
    if (!window.confirm(`Excluir a lista "${a.name}" e seus ${a.membros} e-mails?`)) return;
    setErro(null); setAviso(null);
    try {
      await api(`/api/admin/email/audiencias/${a.id}`, { method: 'DELETE' });
      if (aoDisparar?.id === a.id) setAoDisparar(null);
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao excluir');
    }
  }

  async function acao(d: Disparo, qual: 'teste' | 'enfileirar' | 'cancelar') {
    setErro(null); setAviso(null);
    if (qual === 'teste' && !testeEmail.includes('@')) { setErro('Informe, acima da lista de disparos, o e-mail que receberá o teste.'); return; }
    if (qual === 'enfileirar') {
      const alvo = d.email_audiences?.name ?? 'a lista';
      if (!window.confirm(`Enfileirar "${d.name}" para ${alvo}?\n\nOs e-mails passam a sair no ritmo da cota diária da caixa. Cancelar depois tira da fila só o que ainda não saiu.`)) return;
    }
    if (qual === 'cancelar' && !window.confirm(`Cancelar "${d.name}"? O que ainda está na fila não sai.`)) return;

    setOcupado(true);
    try {
      const r = await post(`/api/admin/email/broadcasts/${d.id}`, { acao: qual, ...(qual === 'teste' ? { para: testeEmail } : {}) });
      if (qual === 'teste') setAviso(`Teste enviado para ${testeEmail}.`);
      if (qual === 'enfileirar') setAviso(`${r.enfileirados as number} e-mail(s) na fila; ${r.suprimidos as number} descartado(s) por supressão/descadastro.`);
      if (qual === 'cancelar') setAviso(`Cancelado. ${r.removidos_da_fila as number} item(ns) tirado(s) da fila.`);
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha na ação');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="space-y-5">
      {erro && <p className="text-sm text-cz-danger">{erro}</p>}
      {aviso && (
        <p className="rounded-lg border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] px-4 py-3 text-sm leading-relaxed">{aviso}</p>
      )}

      <MontarLista produtos={produtos} onSalva={avisar} onErro={setErro} />

      <section className={shellPanel}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">Listas salvas</h2>
          <button type="button" onClick={() => void carregar()} className={shellSecondaryButton}>
            <RefreshCw size={14} aria-hidden /> Atualizar
          </button>
        </div>
        {!audiencias ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : audiencias.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma lista ainda. Monte a primeira acima.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-[var(--card-border)] text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Lista</th>
                  <th className="px-3 py-2">Origem</th>
                  <th className="px-3 py-2 text-right">E-mails</th>
                  <th className="px-3 py-2">Criada</th>
                  <th className="px-3 py-2"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {audiencias.map((a) => (
                  <tr key={a.id} className={`border-t border-[var(--card-border)] ${aoDisparar?.id === a.id ? 'bg-[var(--cz-accent-bg)]' : ''}`}>
                    <td className="px-3 py-2.5">
                      <span className="font-medium">{a.name}</span>
                      {a.products && <span className="block text-xs text-muted-foreground">{a.products.name}</span>}
                    </td>
                    <td className="px-3 py-2.5 text-xs">{ROTULO_ORIGEM[a.source] ?? a.source}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{a.membros}</td>
                    <td className="px-3 py-2.5 text-xs text-muted">{dataCurta(a.created_at)}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => { setAoDisparar(a); setErro(null); setAviso(null); }} className={shellPrimaryButton}>
                          <Megaphone size={14} aria-hidden /> Disparar
                        </button>
                        <button type="button" onClick={() => void excluir(a)} aria-label={`Excluir ${a.name}`} className={shellSecondaryButton}>
                          <Trash2 size={14} aria-hidden />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div ref={formDisparo}>
        {aoDisparar && (
          <NovoDisparo
            key={aoDisparar.id}
            audiencia={aoDisparar}
            produtos={produtos}
            onCriado={(msg) => { setAoDisparar(null); avisar(msg); }}
            onFechar={() => setAoDisparar(null)}
            onErro={setErro}
          />
        )}
      </div>

      <section className={shellPanel}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">3 · Disparos</h2>
          <div className="flex flex-wrap items-center gap-3">
            {cotaHoje !== null && (
              <span className="text-xs text-muted-foreground" title="Soma do que as caixas ativas ainda podem enviar hoje, antes do teto diário">
                Cota promocional restante hoje: <strong className="tabular-nums">{cotaHoje}</strong>
              </span>
            )}
            <input type="email" value={testeEmail} onChange={(e) => setTesteEmail(e.target.value)} placeholder="e-mail para testes"
              aria-label="E-mail que receberá os testes" className="rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-1.5 text-sm" />
          </div>
        </div>

        {!disparos ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : disparos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum disparo ainda. Escolha “Disparar” numa lista salva.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-[var(--card-border)] text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Disparo</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Andamento</th>
                  <th className="px-3 py-2"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {disparos.map((d) => (
                  <tr key={d.id} className="border-t border-[var(--card-border)] align-top">
                    <td className="px-3 py-2.5">
                      <span className="font-medium">{d.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {d.products?.name} · {d.email_audiences?.name} · {d.purpose === 'marketing' ? 'promocional' : 'aviso de conta'}
                      </span>
                      <span className="block max-w-[320px] truncate text-xs text-muted-foreground">{d.template_key ? `template ${d.template_key}` : d.subject}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`rounded px-1.5 py-0.5 text-xs ${STATUS_DISPARO[d.status].classe}`}>{STATUS_DISPARO[d.status].rotulo}</span>
                    </td>
                    <td className="px-3 py-2.5 text-xs tabular-nums text-muted">
                      {d.status === 'draft' ? '—' : (
                        <>
                          <span className="text-cz-ok">{d.fila.sent ?? 0} enviados</span> · {(d.fila.pending ?? 0) + (d.fila.processing ?? 0)} na fila
                          {(d.fila.skipped ?? 0) > 0 && <> · {d.fila.skipped} pulados</>}
                          {(d.fila.failed ?? 0) > 0 && <span className="text-cz-danger"> · {d.fila.failed} falhas</span>}
                          <span className="block">de {d.total_queued}</span>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap justify-end gap-2">
                        {d.status !== 'cancelled' && (
                          <button type="button" onClick={() => void acao(d, 'teste')} disabled={ocupado} className={shellSecondaryButton}>Testar</button>
                        )}
                        {d.status === 'draft' && (
                          <button type="button" onClick={() => void acao(d, 'enfileirar')} disabled={ocupado} className={shellPrimaryButton}>
                            <Send size={14} aria-hidden /> Enfileirar
                          </button>
                        )}
                        {d.status !== 'cancelled' && (
                          <button type="button" onClick={() => void acao(d, 'cancelar')} disabled={ocupado} className={shellSecondaryButton}>Cancelar</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
