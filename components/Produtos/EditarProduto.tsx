'use client';

import { useState } from 'react';
import { shellInput, shellLabel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';
import { Aviso, Interruptor } from '@/components/ui/painel';

/**
 * Edição de um produto já cadastrado: endereço, nome, gateways, cor, ativo e
 * a chave de API do par Cuscuz ↔ produto.
 *
 * A chave só entra, nunca sai: não existe leitura de credencial em claro, e o
 * campo fica sempre vazio. Preencher grava/rotaciona (a anterior vale 24 h).
 */

interface Gateway {
  slug: string;
  name: string;
}

export interface ProdutoEditavel {
  slug: string;
  name: string;
  base_url: string;
  is_active: boolean;
  brand_primary_color: string | null;
  gateways: string[];
  integracao: { tem_credencial: boolean };
}

async function chamar(url: string, metodo: string, corpo: unknown): Promise<void> {
  const res = await fetch(url, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });
  const json = (await res.json()) as { ok: boolean; error?: string };
  if (!json.ok) throw new Error(json.error || 'Falha ao salvar');
}

export default function EditarProduto({
  produto,
  gateways,
  onSalvo,
  onFechar,
}: {
  produto: ProdutoEditavel;
  gateways: Gateway[];
  onSalvo: (mensagem: string) => void;
  onFechar: () => void;
}) {
  const [nome, setNome] = useState(produto.name);
  const [baseUrl, setBaseUrl] = useState(produto.base_url);
  const [ativo, setAtivo] = useState(produto.is_active);
  const [cor, setCor] = useState(produto.brand_primary_color ?? '');
  const [escolhidos, setEscolhidos] = useState<string[]>(produto.gateways);
  const [chave, setChave] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  function alternar(slug: string) {
    setEscolhidos((a) => (a.includes(slug) ? a.filter((x) => x !== slug) : [...a, slug]));
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setSalvando(true);
    setErro(null);
    try {
      await chamar(`/api/admin/products/${produto.slug}`, 'PUT', {
        name: nome,
        base_url: baseUrl,
        is_active: ativo,
        brand_primary_color: cor || null,
        gateways: escolhidos,
      });
      if (chave) {
        await chamar(`/api/admin/products/${produto.slug}/credentials`, 'POST', {
          kind: 'internal_api_key',
          value: chave,
        });
      }
      onSalvo(
        chave
          ? `${nome} atualizado e chave gravada. Clique em Verificar para testar a conexão.`
          : `${nome} atualizado.`,
      );
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao salvar');
    } finally {
      setSalvando(false);
    }
  }

  const corValida = /^#[0-9a-f]{6}$/i.test(cor);

  return (
    <form onSubmit={salvar} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`ed-nome-${produto.slug}`} className={shellLabel}>Nome</label>
          <input id={`ed-nome-${produto.slug}`} required value={nome}
            onChange={(e) => setNome(e.target.value)} className={shellInput} />
        </div>
        <div>
          <label htmlFor={`ed-url-${produto.slug}`} className={shellLabel}>Endereço</label>
          <input id={`ed-url-${produto.slug}`} required type="url" value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)} className={shellInput} />
        </div>
      </div>

      <fieldset>
        <legend className={shellLabel}>Gateways que vendem este produto</legend>
        <div className="flex flex-wrap gap-2">
          {gateways.map((g) => {
            const marcado = escolhidos.includes(g.slug);
            return (
              <label
                key={g.slug}
                className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${
                  marcado ? 'border-cz-accent bg-[var(--cz-accent-bg)]' : 'border-[var(--card-border)] hover:bg-surface-hover'
                }`}
              >
                <input type="checkbox" checked={marcado} onChange={() => alternar(g.slug)} className="accent-[var(--cz-accent-dark)]" />
                {g.name}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`ed-cor-${produto.slug}`} className={shellLabel}>Cor da marca</label>
          <div className="flex gap-2">
            <input aria-label="Escolher cor" type="color" value={corValida ? cor : '#0b1c42'}
              onChange={(e) => setCor(e.target.value)} className="h-[42px] w-12 shrink-0 cursor-pointer rounded-xl border border-[var(--input-border)] bg-transparent" />
            <input id={`ed-cor-${produto.slug}`} value={cor} onChange={(e) => setCor(e.target.value)}
              placeholder="#0769FE" pattern="#[0-9a-fA-F]{6}" className={shellInput} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Usada nos e-mails enviados em nome do produto.</p>
        </div>
        <div>
          <label htmlFor={`ed-chave-${produto.slug}`} className={shellLabel}>Chave de API</label>
          <input id={`ed-chave-${produto.slug}`} type="password" autoComplete="off" minLength={8} value={chave}
            placeholder={produto.integracao.tem_credencial ? '•••••••• (cadastrada)' : 'cole a CUSCUZ_API_KEY'}
            onChange={(e) => setChave(e.target.value)} className={shellInput} />
          <p className="mt-1 text-xs text-muted-foreground">
            {produto.integracao.tem_credencial
              ? 'Em branco mantém a atual. Uma nova substitui a anterior, que ainda vale por 24 h.'
              : 'Sem ela o Cuscuz não consegue falar com o produto.'}
          </p>
        </div>
      </div>

      <div className="flex items-start justify-between gap-4 rounded-xl border border-[var(--card-border)] px-4 py-3">
        <div>
          <p className="text-sm font-medium">Produto ativo</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Desligado, some de Ofertas, E-mails e da Visão geral. O histórico continua guardado.
          </p>
        </div>
        <Interruptor ligado={ativo} onChange={setAtivo} rotulo="Produto ativo" />
      </div>

      {erro && <Aviso tom="danger">{erro}</Aviso>}

      <div className="flex justify-end gap-2 border-t border-[var(--card-border)] pt-4">
        <button type="button" onClick={onFechar} className={shellSecondaryButton}>Cancelar</button>
        <button type="submit" disabled={salvando} className={shellPrimaryButton}>
          {salvando ? 'Salvando…' : 'Salvar alterações'}
        </button>
      </div>
    </form>
  );
}
