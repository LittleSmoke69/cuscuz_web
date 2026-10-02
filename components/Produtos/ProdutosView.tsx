'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { shellPanel } from '@/lib/shellStyles';

/**
 * Lista dos produtos geridos.
 *
 * NÃO tem mais botão de gerar endereço de webhook: o endereço é um só por
 * gateway, vem da configuração e é exibido em /painel/integracao. Gerar um por
 * produto obrigava a cadastrar vários endereços no painel da Cakto — trabalho
 * manual que só existia por causa da modelagem.
 */

interface Produto {
  id: string;
  slug: string;
  name: string;
  base_url: string;
  delivery_mode: string;
  contract_version: number;
  is_active: boolean;
}

const MODO: Record<string, { rotulo: string; explicacao: string }> = {
  off: { rotulo: 'desligado', explicacao: 'O Cuscuz não entrega eventos a este produto.' },
  shadow: { rotulo: 'sombra', explicacao: 'Recebe e calcula, mas não entrega nada ao produto.' },
  replay_raw: { rotulo: 'reenvio bruto', explicacao: 'Reenvia o corpo original à rota que o produto já tem.' },
  apply: { rotulo: 'aplicando', explicacao: 'Chama o conector com o evento normalizado.' },
};

export default function ProdutosView() {
  const [produtos, setProdutos] = useState<Produto[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/admin/products')
      .then((r) => r.json())
      .then((json: { ok: boolean; data?: { produtos: Produto[] }; error?: string }) => {
        if (!json.ok || !json.data) {
          setErro(json.error || 'Não foi possível carregar');
          return;
        }
        setProdutos(json.data.produtos);
      })
      .catch(() => setErro('Não foi possível carregar'));
  }, []);

  if (erro) return <p className="text-sm text-cz-danger">{erro}</p>;
  if (!produtos) return <p className="text-sm text-muted-foreground">Carregando…</p>;

  return (
    <div className="space-y-4">
      <div className={shellPanel}>
        <p className="text-sm leading-relaxed text-muted">
          Os endereços de webhook são <strong>um por gateway</strong>, atendendo todos os produtos, e
          ficam em{' '}
          <Link href="/painel/integracao" className="font-medium underline">
            Integração
          </Link>
          . Para o detalhe de arquitetura de cada um, veja a{' '}
          <Link href="/painel/matriz" className="font-medium underline">
            Matriz de SaaS
          </Link>
          .
        </p>
      </div>

      {produtos.map((p) => {
        const m = MODO[p.delivery_mode] ?? MODO.off!;
        return (
          <article key={p.id} className={shellPanel}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-semibold">{p.name}</h2>
                <a
                  href={p.base_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:underline"
                >
                  {p.base_url}
                  <ExternalLink size={11} aria-hidden />
                </a>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ${
                    p.contract_version >= 1
                      ? 'bg-[var(--cz-accent-bg)] text-cz-accent-text dark:text-cz-accent'
                      : 'bg-surface-hover text-muted-foreground'
                  }`}
                >
                  contrato v{p.contract_version}
                </span>
                <span
                  title={m.explicacao}
                  className="rounded-full bg-surface-hover px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  {m.rotulo}
                </span>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
