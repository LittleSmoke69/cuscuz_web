'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { shellInput, shellLabel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';

/**
 * Cadastra uma oferta antes da primeira venda.
 *
 * É o caminho para liberar um produto sem esperar uma compra: o código da
 * oferta (o que o gateway manda) é digitado, o produto é escolhido, e a venda
 * que chegar já entra roteada. Se já houver vendas dessa oferta "sem dono", o
 * Cuscuz as atribui na hora.
 */

interface Produto {
  slug: string;
  name: string;
  planos: { code: string; name: string }[];
}

export default function NovaOferta({
  gateways,
  produtos,
  onCriada,
}: {
  gateways: { slug: string; name: string }[];
  produtos: Produto[];
  onCriada: (mensagem: string) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [gateway, setGateway] = useState('cakto');
  const [codigo, setCodigo] = useState('');
  const [nome, setNome] = useState('');
  const [produto, setProduto] = useState('');
  const [plano, setPlano] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const planos = produtos.find((p) => p.slug === produto)?.planos ?? [];

  async function criar(e: React.FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setErro(null);
    try {
      const res = await fetch('/api/admin/integracao/ofertas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gateway,
          external_offer_id: codigo,
          ...(nome ? { label: nome } : {}),
          ...(produto ? { produto } : {}),
          ...(plano ? { plan_code: plano } : {}),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        data?: { eventos_atribuidos: number };
      };
      if (!json.ok) throw new Error(json.error || 'Falha ao criar a oferta');

      const atrib = json.data?.eventos_atribuidos ?? 0;
      onCriada(
        atrib > 0
          ? `Oferta ${codigo} criada · ${atrib} venda(s) que estavam sem dono foram atribuídas`
          : `Oferta ${codigo} criada`,
      );
      setCodigo(''); setNome(''); setProduto(''); setPlano('');
      setAberto(false);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao criar a oferta');
    } finally {
      setEnviando(false);
    }
  }

  if (!aberto) {
    return (
      <button type="button" onClick={() => setAberto(true)} className={shellSecondaryButton}>
        <Plus size={14} aria-hidden /> Nova oferta
      </button>
    );
  }

  return (
    <form onSubmit={criar} className="mb-4 space-y-3 rounded-xl border border-[var(--card-border)] p-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <div>
          <label htmlFor="no-gw" className={shellLabel}>Gateway</label>
          <select id="no-gw" value={gateway} onChange={(e) => setGateway(e.target.value)} className={shellInput}>
            {gateways.map((g) => <option key={g.slug} value={g.slug}>{g.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="no-cod" className={shellLabel}>Código da oferta</label>
          <input id="no-cod" required value={codigo} onChange={(e) => setCodigo(e.target.value)}
            placeholder="zwomhe2" className={shellInput} />
        </div>
        <div>
          <label htmlFor="no-nome" className={shellLabel}>Nome (opcional)</label>
          <input id="no-nome" value={nome} onChange={(e) => setNome(e.target.value)}
            placeholder="B2B Extrator Pro anual" className={shellInput} />
        </div>
        <div>
          <label htmlFor="no-prod" className={shellLabel}>Produto</label>
          <select id="no-prod" value={produto}
            onChange={(e) => { setProduto(e.target.value); setPlano(''); }} className={shellInput}>
            <option value="">sem dono</option>
            {produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
          </select>
        </div>
      </div>

      {planos.length > 0 && (
        <div className="sm:w-1/4">
          <label htmlFor="no-plano" className={shellLabel}>Plano que vende</label>
          <select id="no-plano" value={plano} onChange={(e) => setPlano(e.target.value)} className={shellInput}>
            <option value="">nenhum</option>
            {planos.map((pl) => <option key={pl.code} value={pl.code}>{pl.name}</option>)}
          </select>
        </div>
      )}

      {erro && <p className="text-sm text-cz-danger">{erro}</p>}

      <div className="flex gap-2">
        <button type="submit" disabled={enviando} className={shellPrimaryButton}>
          {enviando ? 'Salvando…' : 'Criar oferta'}
        </button>
        <button type="button" onClick={() => setAberto(false)} className={shellSecondaryButton}>Cancelar</button>
      </div>
    </form>
  );
}
