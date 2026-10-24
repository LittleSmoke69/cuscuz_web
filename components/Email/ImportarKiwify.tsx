'use client';

import { useEffect, useMemo, useState } from 'react';
import { Upload } from 'lucide-react';
import { shellInput, shellLabel } from '@/lib/shellStyles';
import {
  csvParaObjetos,
  ehExportacaoKiwify,
  filtrarVendas,
  unicosPorEmail,
  vendasDaKiwify,
  type VendaKiwify,
} from '@/lib/email/csv';

const ROTULO_STATUS_KIWIFY: Record<string, string> = {
  paid: 'Pago',
  refused: 'Recusado',
  waiting_payment: 'Aguardando pagamento',
  refunded: 'Reembolsado',
  chargedback: 'Chargeback',
};

export interface SelecaoKiwify {
  membros: { email: string; nome: string | null; telefone: string | null; documento: string | null; ref: string; tags: string[] }[];
  filtros: Record<string, unknown>;
}

/**
 * Exportação de vendas da Kiwify, lida no navegador. Só os e-mails que passam
 * nos filtros vão para o servidor — a planilha inteira (com CPF e endereço de
 * todo mundo) nunca sai da máquina de quem a escolheu.
 */
export default function ImportarKiwify({ onSelecao, onErro }: {
  onSelecao: (s: SelecaoKiwify | null) => void;
  onErro: (msg: string | null) => void;
}) {
  const [vendas, setVendas] = useState<VendaKiwify[] | null>(null);
  const [arquivo, setArquivo] = useState<{ nome: string; linhas: number; descartadas: number } | null>(null);
  const [statusSel, setStatusSel] = useState<string[]>(['paid']);
  const [produtosSel, setProdutosSel] = useState<string[]>([]);
  const [desde, setDesde] = useState('');
  const [ate, setAte] = useState('');

  async function lerArquivo(f: File | undefined) {
    onErro(null); setVendas(null); setArquivo(null); onSelecao(null);
    if (!f) return;
    try {
      const linhas = csvParaObjetos(await f.text());
      if (!ehExportacaoKiwify(linhas)) {
        throw new Error('Este arquivo não parece a exportação de vendas da Kiwify (faltam as colunas "ID da venda", "Email" e "Data de Criação").');
      }
      const r = vendasDaKiwify(linhas);
      setVendas(r.vendas);
      setArquivo({ nome: f.name, linhas: linhas.length, descartadas: r.descartadas });
      setStatusSel(r.vendas.some((v) => v.status === 'paid') ? ['paid'] : []);
      setProdutosSel([]);
    } catch (e) {
      onErro(e instanceof Error ? e.message : 'Falha ao ler o arquivo');
    }
  }

  const statusDoArquivo = useMemo(() => [...new Set((vendas ?? []).map((v) => v.status))].sort(), [vendas]);
  const produtosDoArquivo = useMemo(() => [...new Set((vendas ?? []).map((v) => v.produto))].sort(), [vendas]);

  const selecionadas = useMemo(() => {
    if (!vendas) return [];
    return unicosPorEmail(filtrarVendas(vendas, { status: statusSel, produtos: produtosSel, desde: desde || undefined, ate: ate || undefined }));
  }, [vendas, statusSel, produtosSel, desde, ate]);

  // A seleção sobe a cada mudança: quem salva é a tela de cima.
  useEffect(() => {
    if (!vendas) return;
    onSelecao({
      membros: selecionadas.map((v) => ({
        email: v.email, nome: v.nome, telefone: v.telefone, documento: v.documento,
        ref: `kiwify:${v.idVenda}`, tags: ['kiwify', `status:${v.status}`],
      })),
      filtros: { arquivo: arquivo?.nome, status: statusSel, produtos: produtosSel, desde: desde || null, ate: ate || null },
    });
  }, [selecionadas]); // eslint-disable-line react-hooks/exhaustive-deps

  const alternar = (lista: string[], v: string, set: (x: string[]) => void) =>
    set(lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="k-csv" className={shellLabel}>Exportação de vendas (.csv)</label>
        <label htmlFor="k-csv" className="mt-1 flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-[var(--card-border)] px-4 py-3 text-sm hover:bg-surface-hover">
          <Upload size={15} aria-hidden />
          {arquivo ? `${arquivo.nome} — ${arquivo.linhas} linhas` : 'Escolher arquivo'}
        </label>
        <input id="k-csv" type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void lerArquivo(e.target.files?.[0])} />
        <p className="mt-1 text-xs text-muted-foreground">O arquivo é lido no seu navegador; só os e-mails que passarem nos filtros vão para o servidor.</p>
      </div>

      {vendas && (
        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset>
            <legend className={shellLabel}>Status da venda</legend>
            <div className="mt-2 space-y-1.5">
              {statusDoArquivo.map((s) => (
                <label key={s} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={statusSel.includes(s)} onChange={() => alternar(statusSel, s, setStatusSel)} />
                  {ROTULO_STATUS_KIWIFY[s] ?? s}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className={shellLabel}>Produto (vazio = todos)</legend>
            <div className="mt-2 space-y-1.5">
              {produtosDoArquivo.map((p) => (
                <label key={p} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={produtosSel.includes(p)} onChange={() => alternar(produtosSel, p, setProdutosSel)} />
                  {p}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="k-desde" className={shellLabel}>Vendas desde <span className="font-normal normal-case text-muted-foreground">(opcional)</span></label>
            <input id="k-desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className={shellInput} />
          </div>
          <div>
            <label htmlFor="k-ate" className={shellLabel}>Até <span className="font-normal normal-case text-muted-foreground">(opcional)</span></label>
            <input id="k-ate" type="date" value={ate} onChange={(e) => setAte(e.target.value)} className={shellInput} />
          </div>
          <p className="text-sm sm:col-span-2">
            <strong className="tabular-nums">{selecionadas.length}</strong> e-mail(s) distintos na seleção
            {arquivo && arquivo.descartadas > 0 && (
              <span className="block text-xs text-muted-foreground">{arquivo.descartadas} linha(s) sem e-mail ou data válidos foram ignoradas.</span>
            )}
          </p>
        </div>
      )}
    </div>
  );
}
