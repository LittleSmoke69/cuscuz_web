'use client';

import { useState } from 'react';
import { shellInput, shellLabel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';
import { Aviso } from '@/components/ui/painel';

/**
 * Cadastra uma oferta antes da primeira venda.
 *
 * É o caminho para liberar um produto sem esperar uma compra: o código da
 * oferta (o que o gateway manda) é digitado, o produto é escolhido, e a venda
 * que chegar já entra roteada. Se já houver vendas dessa oferta "sem dono", o
 * Cuscuz as atribui na hora.
 *
 * Vive dentro de um modal (Ofertas); aqui é só o formulário.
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
  onCancelar,
}: {
  gateways: { slug: string; name: string }[];
  produtos: Produto[];
  onCriada: (mensagem: string) => void;
  onCancelar: () => void;
}) {
  const [gateway, setGateway] = useState(gateways[0]?.slug ?? 'cakto');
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
          external_offer_id: codigo.trim(),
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
          ? `Oferta ${codigo} criada · ${atrib} venda(s) que estavam sem dono foram atribuídas.`
          : `Oferta ${codigo} criada. A próxima venda dela já chega com dono.`,
      );
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao criar a oferta');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={criar} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="no-gw" className={shellLabel}>Gateway</label>
          <select id="no-gw" value={gateway} onChange={(e) => setGateway(e.target.value)} className={shellInput}>
            {gateways.map((g) => <option key={g.slug} value={g.slug}>{g.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="no-cod" className={shellLabel}>Código da oferta</label>
          <input id="no-cod" required value={codigo} onChange={(e) => setCodigo(e.target.value)}
            placeholder="zwomhe2" className={`${shellInput} font-mono`} />
          <p className="mt-1 text-xs text-muted-foreground">O identificador que aparece no link de checkout do gateway.</p>
        </div>
      </div>

      <div>
        <label htmlFor="no-nome" className={shellLabel}>Nome para reconhecer (opcional)</label>
        <input id="no-nome" value={nome} onChange={(e) => setNome(e.target.value)}
          placeholder="B2B Extrator Pro anual" className={shellInput} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="no-prod" className={shellLabel}>Vende qual produto</label>
          <select id="no-prod" value={produto}
            onChange={(e) => { setProduto(e.target.value); setPlano(''); }} className={shellInput}>
            <option value="">decidir depois</option>
            {produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="no-plano" className={shellLabel}>Libera qual plano</label>
          <select id="no-plano" value={plano} onChange={(e) => setPlano(e.target.value)} className={shellInput}
            disabled={!produto || planos.length === 0}>
            <option value="">{!produto ? 'escolha o produto antes' : planos.length === 0 ? 'produto sem planos declarados' : 'nenhum'}</option>
            {planos.map((pl) => <option key={pl.code} value={pl.code}>{pl.name}</option>)}
          </select>
        </div>
      </div>

      {produto && !plano && planos.length > 0 && (
        <Aviso tom="warn">Sem plano, a compra cria a conta no produto mas não libera o que foi comprado.</Aviso>
      )}
      {erro && <Aviso tom="danger">{erro}</Aviso>}

      <div className="flex justify-end gap-2 border-t border-[var(--card-border)] pt-4">
        <button type="button" onClick={onCancelar} className={shellSecondaryButton}>Cancelar</button>
        <button type="submit" disabled={enviando} className={shellPrimaryButton}>
          {enviando ? 'Salvando…' : 'Criar oferta'}
        </button>
      </div>
    </form>
  );
}
