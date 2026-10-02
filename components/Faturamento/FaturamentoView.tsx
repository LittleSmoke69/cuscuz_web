'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { shellInput, shellPanel } from '@/lib/shellStyles';

interface Pagamento {
  id: string;
  pedido: string;
  status: string;
  valor_cents: number | null;
  metodo: string | null;
  oferta: string | null;
  plano: string | null;
  env: string;
  origem: string;
  pago_em: string | null;
  criado_em: string;
  produto: string | null;
  produto_slug: string | null;
  gateway: string | null;
  cliente_id: string | null;
  cliente: { nome: string | null; email: string } | null;
}

interface Dados {
  pagamentos: Pagamento[];
  total: number;
  ve_pii: boolean;
  produtos: { slug: string; name: string }[];
  somas_da_pagina: { recebido_cents: number; reembolsado_cents: number };
}

const brl = (c: number | null) =>
  c == null ? '—' : (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const quando = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';

const STATUS: Record<string, { rotulo: string; classe: string }> = {
  paid: { rotulo: 'pago', classe: 'text-cz-ok' },
  refused: { rotulo: 'recusado', classe: 'text-muted-foreground' },
  scheduled: { rotulo: 'aguardando', classe: 'text-cz-warn' },
  refunded: { rotulo: 'reembolsado', classe: 'text-cz-warn' },
  chargedback: { rotulo: 'chargeback', classe: 'text-cz-danger' },
};

export default function FaturamentoView() {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [produto, setProduto] = useState('');
  const [status, setStatus] = useState('');
  const [dias, setDias] = useState('90');
  const [env, setEnv] = useState('prod');

  const carregar = useCallback(async () => {
    const p = new URLSearchParams({ dias, env });
    if (q.trim()) p.set('q', q.trim());
    if (produto) p.set('produto', produto);
    if (status) p.set('status', status);

    const res = await fetch(`/api/admin/faturamento?${p}`);
    const json = (await res.json()) as { ok: boolean; data?: Dados; error?: string };
    if (!json.ok || !json.data) { setErro(json.error || 'Falha ao carregar'); return; }
    setD(json.data);
    setErro(null);
  }, [q, produto, status, dias, env]);

  useEffect(() => {
    const t = setTimeout(() => void carregar(), 300);
    return () => clearTimeout(t);
  }, [carregar]);

  if (erro) return <p className="text-sm text-cz-danger">{erro}</p>;
  if (!d) return <p className="text-sm text-muted-foreground">Carregando…</p>;

  return (
    <div className="space-y-5">
      <section className={`${shellPanel} grid gap-3 sm:grid-cols-2 lg:grid-cols-5`}>
        <div className="relative lg:col-span-2">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Número do pedido"
            aria-label="Buscar pedido" className={`${shellInput} pl-9`} />
        </div>
        <select value={produto} onChange={(e) => setProduto(e.target.value)} aria-label="Produto" className={shellInput}>
          <option value="">Todos os produtos</option>
          {d.produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Situação" className={shellInput}>
          <option value="">Qualquer situação</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.rotulo}</option>)}
        </select>
        <select value={dias} onChange={(e) => setDias(e.target.value)} aria-label="Período" className={shellInput}>
          <option value="7">7 dias</option>
          <option value="30">30 dias</option>
          <option value="90">90 dias</option>
          <option value="365">1 ano</option>
        </select>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {d.total} pagamento(s) · recebido <strong>{brl(d.somas_da_pagina.recebido_cents)}</strong>
          {d.somas_da_pagina.reembolsado_cents > 0 && (
            <> · devolvido <strong>{brl(d.somas_da_pagina.reembolsado_cents)}</strong></>
          )}
          <span className="block text-xs text-muted-foreground">
            Somas desta página, não do período inteiro.
          </span>
        </p>
        <label className="flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={env === 'test'}
            onChange={(e) => setEnv(e.target.checked ? 'test' : 'prod')} />
          Mostrar eventos de teste
        </label>
      </div>

      {d.pagamentos.length === 0 ? (
        <div className={shellPanel}>
          <p className="text-sm text-muted">
            Nenhum pagamento com esses filtros. Se a lista está vazia por completo, os pagamentos
            entram pelos webhooks e pela sincronização — veja{' '}
            <Link href="/painel/integracao" className="underline">Integração</Link>.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)]">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="border-b border-[var(--card-border)] text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Quando</th>
                <th className="px-4 py-3">Pedido</th>
                <th className="px-4 py-3">Cliente</th>
                <th className="px-4 py-3">Produto</th>
                <th className="px-4 py-3">Valor</th>
                <th className="px-4 py-3">Situação</th>
              </tr>
            </thead>
            <tbody>
              {d.pagamentos.map((p) => {
                const s = STATUS[p.status] ?? { rotulo: p.status, classe: 'text-muted-foreground' };
                return (
                  <tr key={p.id} className="border-t border-[var(--card-border)] align-top">
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {quando(p.pago_em ?? p.criado_em)}
                      {p.env === 'test' && <span className="block text-cz-warn">teste</span>}
                    </td>
                    <td className="px-4 py-3">
                      <code className="text-xs">{p.pedido}</code>
                      <span className="block text-xs text-muted-foreground">
                        {p.gateway ?? '—'}
                        {/* 'product_sync' veio da varredura, sem corpo assinado do
                            gateway — em conflito, perde para o que veio pelo webhook. */}
                        {p.origem === 'product_sync' && ' · da varredura'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {p.cliente ? (
                        p.cliente_id ? (
                          <Link href={`/painel/clientes?q=${encodeURIComponent(p.cliente.email)}`}
                            className="hover:underline">
                            <span className="block max-w-[170px] truncate">{p.cliente.nome || p.cliente.email}</span>
                            {p.cliente.nome && (
                              <span className="block max-w-[170px] truncate text-xs text-muted-foreground">
                                {p.cliente.email}
                              </span>
                            )}
                          </Link>
                        ) : (
                          <span className="text-xs">{p.cliente.email}</span>
                        )
                      ) : (
                        <span className="text-xs text-muted-foreground">sem cliente</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {p.produto ?? '—'}
                      {p.oferta && <span className="block max-w-[180px] truncate text-muted-foreground">{p.oferta}</span>}
                    </td>
                    <td className="px-4 py-3">
                      {brl(p.valor_cents)}
                      {p.metodo && <span className="block text-xs text-muted-foreground">{p.metodo}</span>}
                    </td>
                    <td className={`px-4 py-3 text-xs ${s.classe}`}>{s.rotulo}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
