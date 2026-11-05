'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Receipt, Search, X } from 'lucide-react';
import { shellInput, shellSecondaryButton } from '@/lib/shellStyles';
import {
  Aviso,
  Esqueleto,
  GradeNumeros,
  PageHeader,
  Pill,
  Segmentado,
  Vazio,
  brl,
  dataHora,
  haQuanto,
  tabela,
  type Tom,
} from '@/components/ui/painel';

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

const STATUS: Record<string, { rotulo: string; tom: Tom; explicacao: string }> = {
  paid: { rotulo: 'Pago', tom: 'ok', explicacao: 'Dinheiro confirmado pelo gateway.' },
  scheduled: { rotulo: 'Aguardando', tom: 'accent', explicacao: 'Pix ou boleto emitido, ainda não pago.' },
  refused: { rotulo: 'Recusado', tom: 'neutro', explicacao: 'O pagamento não passou.' },
  refunded: { rotulo: 'Reembolsado', tom: 'warn', explicacao: 'O valor foi devolvido ao cliente.' },
  chargedback: { rotulo: 'Chargeback', tom: 'danger', explicacao: 'O cliente contestou no cartão.' },
};

const METODO: Record<string, string> = {
  credit_card: 'Cartão',
  pix: 'Pix',
  boleto: 'Boleto',
  picpay: 'PicPay',
};

export default function FaturamentoView() {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [q, setQ] = useState('');
  const [produto, setProduto] = useState('');
  const [status, setStatus] = useState('');
  const [dias, setDias] = useState('90');
  const [env, setEnv] = useState<'prod' | 'test'>('prod');
  const [limite, setLimite] = useState(100);

  const carregar = useCallback(async () => {
    const p = new URLSearchParams({ dias, env, limit: String(limite) });
    if (q.trim()) p.set('q', q.trim());
    if (produto) p.set('produto', produto);
    if (status) p.set('status', status);

    setCarregando(true);
    try {
      const res = await fetch(`/api/admin/faturamento?${p}`);
      const json = (await res.json()) as { ok: boolean; data?: Dados; error?: string };
      if (!json.ok || !json.data) {
        setErro(json.error || 'Falha ao carregar');
        return;
      }
      setD(json.data);
      setErro(null);
    } catch {
      setErro('Não foi possível falar com o servidor.');
    } finally {
      setCarregando(false);
    }
  }, [q, produto, status, dias, env, limite]);

  useEffect(() => {
    const t = setTimeout(() => void carregar(), 300);
    return () => clearTimeout(t);
  }, [carregar]);

  // Mudar filtro volta para a primeira página: "mostrar mais" de uma busca
  // não vale para a próxima.
  useEffect(() => {
    setLimite(100);
  }, [q, produto, status, dias, env]);

  const filtrando = Boolean(q.trim() || produto || status);

  const cabecalho = (
    <PageHeader
      titulo="Faturamento"
      descricao="Todos os pagamentos que os gateways informaram, de todos os produtos, num lugar só. É o extrato: cada linha é um pedido."
    />
  );

  if (!d) {
    return (
      <>
        {cabecalho}
        {erro ? <Aviso tom="danger" titulo="Não foi possível carregar os pagamentos">{erro}</Aviso> : <Esqueleto linhas={6} />}
      </>
    );
  }

  const pagos = d.pagamentos.filter((p) => p.status === 'paid');
  const ticket = pagos.length > 0 ? d.somas_da_pagina.recebido_cents / pagos.length : 0;
  const chegouNoLimite = d.total >= limite;

  return (
    <>
      {cabecalho}

      <div className="space-y-4">
        {/* ─── Filtros ─── */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Número do pedido"
              aria-label="Buscar pedido"
              className={`${shellInput} py-2 pl-9 text-[13px]`}
            />
          </div>
          <select value={produto} onChange={(e) => setProduto(e.target.value)} aria-label="Produto" className={`${shellInput} w-auto min-w-[170px] py-2 text-[13px]`}>
            <option value="">Todos os produtos</option>
            {d.produtos.map((p) => (
              <option key={p.slug} value={p.slug}>{p.name}</option>
            ))}
          </select>
          <Segmentado
            rotulo="Período"
            tamanho="sm"
            valor={dias}
            onChange={setDias}
            opcoes={[
              { valor: '7', rotulo: '7d' },
              { valor: '30', rotulo: '30d' },
              { valor: '90', rotulo: '90d' },
              { valor: '365', rotulo: '1 ano' },
            ]}
          />
          <Segmentado
            rotulo="Ambiente"
            tamanho="sm"
            valor={env}
            onChange={setEnv}
            opcoes={[
              { valor: 'prod', rotulo: 'Produção' },
              { valor: 'test', rotulo: 'Teste', title: 'Compras feitas pelo endereço de teste do webhook' },
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Segmentado
            rotulo="Situação"
            tamanho="sm"
            valor={status}
            onChange={setStatus}
            opcoes={[{ valor: '', rotulo: 'Todas as situações' }, ...Object.entries(STATUS).map(([k, v]) => ({ valor: k, rotulo: v.rotulo, title: v.explicacao }))]}
          />
          {filtrando && (
            <button
              type="button"
              onClick={() => {
                setQ('');
                setProduto('');
                setStatus('');
              }}
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[13px] text-muted transition hover:bg-surface-hover hover:text-foreground"
            >
              <X size={14} aria-hidden /> Limpar filtros
            </button>
          )}
        </div>

        {erro && <Aviso tom="danger" onFechar={() => setErro(null)}>{erro}</Aviso>}
        {env === 'test' && (
          <Aviso tom="warn">Mostrando pagamentos de <strong>teste</strong>. Eles não entram em nenhuma soma da Visão geral.</Aviso>
        )}

        <GradeNumeros
          itens={[
            { rotulo: 'Pedidos listados', valor: d.total.toLocaleString('pt-BR'), detalhe: chegouNoLimite ? `os ${limite} mais recentes` : 'todos do filtro' },
            { rotulo: 'Recebido', valor: brl(d.somas_da_pagina.recebido_cents), tom: 'ok', detalhe: `${pagos.length} pago(s) na lista` },
            {
              rotulo: 'Devolvido',
              valor: brl(d.somas_da_pagina.reembolsado_cents),
              tom: d.somas_da_pagina.reembolsado_cents > 0 ? 'warn' : 'neutro',
              detalhe: 'reembolsos e chargebacks',
            },
            { rotulo: 'Ticket médio', valor: brl(ticket), detalhe: 'dos pagos na lista' },
          ]}
        />
        {chegouNoLimite && (
          <p className="-mt-1 text-xs text-muted-foreground">
            As somas acima são dos {limite} pedidos mostrados, não do período inteiro. Para os totais do período, veja a Visão geral.
          </p>
        )}

        {d.pagamentos.length === 0 ? (
          <div className="rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)]">
            <Vazio icone={Receipt} titulo={filtrando ? 'Nenhum pagamento com esses filtros' : 'Nenhum pagamento no período'}>
              {filtrando ? (
                'Tente outro período ou limpe os filtros.'
              ) : (
                <>
                  Os pagamentos entram pelos webhooks dos gateways e pela sincronização com os produtos. Se nada aparece há
                  muito tempo, confira a <Link href="/painel/integracao" className="underline">Integração</Link>.
                </>
              )}
            </Vazio>
          </div>
        ) : (
          <div
            className={`overflow-hidden rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none ${
              carregando ? 'opacity-70' : ''
            }`}
          >
            <div className={tabela.wrap}>
              <table className={`${tabela.table} min-w-[900px]`}>
                <thead className={tabela.thead}>
                  <tr>
                    <th className={tabela.th}>Quando</th>
                    <th className={tabela.th}>Cliente</th>
                    <th className={tabela.th}>Produto</th>
                    <th className={tabela.th}>Pedido</th>
                    <th className={`${tabela.th} text-right`}>Valor</th>
                    <th className={tabela.th}>Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {d.pagamentos.map((p) => {
                    const s = STATUS[p.status] ?? { rotulo: p.status, tom: 'neutro' as Tom, explicacao: '' };
                    const quando = p.pago_em ?? p.criado_em;
                    return (
                      <tr key={p.id} className={tabela.tr}>
                        <td className={`${tabela.td} whitespace-nowrap`}>
                          <span className="text-[13px]">{haQuanto(quando)}</span>
                          <span className="block text-xs text-muted-foreground">{dataHora(quando)}</span>
                        </td>
                        <td className={tabela.td}>
                          {p.cliente ? (
                            p.cliente_id ? (
                              <Link
                                href={`/painel/clientes?q=${encodeURIComponent(p.cliente.email)}`}
                                title="Abrir em Clientes"
                                className="group block"
                              >
                                <span className="block max-w-[200px] truncate group-hover:underline">{p.cliente.nome || p.cliente.email}</span>
                                {p.cliente.nome && (
                                  <span className="block max-w-[200px] truncate text-xs text-muted-foreground">{p.cliente.email}</span>
                                )}
                              </Link>
                            ) : (
                              <span className="text-[13px]">{p.cliente.email}</span>
                            )
                          ) : (
                            <span className="text-xs text-muted-foreground">sem cliente</span>
                          )}
                        </td>
                        <td className={tabela.td}>
                          <span className="text-[13px]">{p.produto ?? '—'}</span>
                          {(p.oferta || p.plano) && (
                            <span className="block max-w-[200px] truncate text-xs text-muted-foreground">{p.oferta ?? p.plano}</span>
                          )}
                        </td>
                        <td className={tabela.td}>
                          <code className="text-xs">{p.pedido}</code>
                          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                            {p.gateway ?? '—'}
                            {/* 'product_sync' veio da varredura, sem corpo assinado do
                                gateway — em conflito, perde para o que veio pelo webhook. */}
                            {p.origem === 'product_sync' && (
                              <span title="Veio da sincronização com o produto, não do webhook do gateway">· via produto</span>
                            )}
                          </span>
                        </td>
                        <td className={`${tabela.td} whitespace-nowrap text-right`}>
                          <span className="font-medium tabular-nums">{brl(p.valor_cents)}</span>
                          {p.metodo && <span className="block text-xs text-muted-foreground">{METODO[p.metodo] ?? p.metodo}</span>}
                        </td>
                        <td className={tabela.td}>
                          <Pill tom={s.tom} ponto title={s.explicacao}>
                            {s.rotulo}
                          </Pill>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {chegouNoLimite && limite < 300 && (
              <div className="border-t border-[var(--card-border)] px-5 py-3 text-center">
                <button type="button" onClick={() => setLimite(300)} disabled={carregando} className={shellSecondaryButton}>
                  {carregando ? 'Carregando…' : 'Mostrar até 300 pedidos'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
