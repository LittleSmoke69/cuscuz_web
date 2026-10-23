'use client';

import { useState } from 'react';
import { shellInput, shellLabel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';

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
      onSalvo(chave ? `${nome} atualizado e chave gravada — use Verificar` : `${nome} atualizado`);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao salvar');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="mt-4 space-y-4 border-t border-[var(--card-border)] pt-4">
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

      <div>
        <span className={shellLabel}>Gateways</span>
        <div className="flex flex-wrap gap-3">
          {gateways.map((g) => (
            <label key={g.slug} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={escolhidos.includes(g.slug)} onChange={() => alternar(g.slug)} />
              {g.name}
            </label>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`ed-cor-${produto.slug}`} className={shellLabel}>Cor da marca</label>
          <input id={`ed-cor-${produto.slug}`} value={cor} onChange={(e) => setCor(e.target.value)}
            placeholder="#0769FE" pattern="#[0-9a-fA-F]{6}" className={shellInput} />
        </div>
        <div>
          <label htmlFor={`ed-chave-${produto.slug}`} className={shellLabel}>
            Chave de API {produto.integracao.tem_credencial ? '(já cadastrada — preencha para trocar)' : '(não cadastrada)'}
          </label>
          <input id={`ed-chave-${produto.slug}`} type="password" autoComplete="off" minLength={8} value={chave}
            onChange={(e) => setChave(e.target.value)} className={shellInput} />
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} />
        Produto ativo (aparece em Ofertas e na Central de E-mail)
      </label>

      {erro && <p className="text-sm text-cz-danger">{erro}</p>}

      <div className="flex gap-2">
        <button type="submit" disabled={salvando} className={shellPrimaryButton}>
          {salvando ? 'Salvando…' : 'Salvar'}
        </button>
        <button type="button" onClick={onFechar} className={shellSecondaryButton}>Cancelar</button>
      </div>
    </form>
  );
}
