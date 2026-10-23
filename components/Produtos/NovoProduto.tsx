'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { shellInput, shellLabel, shellPanel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';

/**
 * Cadastro de produto pela tela — o que antes era uma migration.
 *
 * Um clique cria a linha em `products`, a marca e os templates de e-mail e, se
 * a chave de API for informada, grava a credencial no cofre e já faz o
 * handshake. Entrega (`delivery_mode`) e e-mail (`email_mode`) nascem
 * desligados: ligar é uma decisão separada, depois de conferir a integração e
 * mapear as ofertas em Integração.
 */

interface Gateway {
  slug: string;
  name: string;
}

interface Resposta {
  ok: boolean;
  error?: string;
  data?: {
    slug: string;
    provisionamento?: { templates_criados?: number };
    credencial: boolean;
    handshake: { ok: boolean; erro?: string; capabilities?: string[] } | null;
  };
}

export default function NovoProduto({
  gateways,
  onCriado,
}: {
  gateways: Gateway[];
  onCriado: (mensagem: string) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const [nome, setNome] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [escolhidos, setEscolhidos] = useState<string[]>(['cakto']);
  const [dias, setDias] = useState('30');
  const [cor, setCor] = useState('');
  const [chave, setChave] = useState('');

  function alternar(slug: string) {
    setEscolhidos((a) => (a.includes(slug) ? a.filter((x) => x !== slug) : [...a, slug]));
  }

  async function criar(e: React.FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setErro(null);
    try {
      const res = await fetch('/api/admin/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome,
          base_url: baseUrl,
          gateways: escolhidos,
          dias_padrao: Number(dias) || 30,
          ...(cor ? { cor_primaria: cor } : {}),
          ...(chave ? { chave_api: chave } : {}),
        }),
      });
      const json = (await res.json()) as Resposta;
      if (!json.ok || !json.data) throw new Error(json.error || 'Falha ao criar o produto');

      const d = json.data;
      const partes = [`${nome} criado`];
      if (d.provisionamento?.templates_criados) partes.push(`${d.provisionamento.templates_criados} templates de e-mail`);
      if (d.handshake?.ok) partes.push('conector respondeu ao handshake');
      else if (d.credencial) partes.push(`handshake falhou (${d.handshake?.erro ?? 'sem resposta'}) — use Verificar depois`);
      else partes.push('falta cadastrar a chave de API para integrar');

      setNome(''); setBaseUrl(''); setChave(''); setCor(''); setDias('30'); setEscolhidos(['cakto']);
      setAberto(false);
      onCriado(partes.join(' · '));
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao criar o produto');
    } finally {
      setEnviando(false);
    }
  }

  if (!aberto) {
    return (
      <button type="button" onClick={() => setAberto(true)} className={shellPrimaryButton}>
        <Plus size={15} aria-hidden /> Novo produto
      </button>
    );
  }

  return (
    <form onSubmit={criar} className={`${shellPanel} space-y-4`}>
      <h2 className="text-base font-semibold">Novo produto</h2>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="np-nome" className={shellLabel}>Nome</label>
          <input id="np-nome" required value={nome} onChange={(e) => setNome(e.target.value)}
            placeholder="AdsMax" className={shellInput} />
        </div>
        <div>
          <label htmlFor="np-url" className={shellLabel}>Endereço do produto</label>
          <input id="np-url" required type="url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://adsmax.com.br" className={shellInput} />
        </div>
      </div>

      <div>
        <span className={shellLabel}>Gateways que vendem este produto</span>
        <div className="flex flex-wrap gap-3">
          {gateways.map((g) => (
            <label key={g.slug} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={escolhidos.includes(g.slug)} onChange={() => alternar(g.slug)} />
              {g.name}
            </label>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="np-dias" className={shellLabel}>Dias por período</label>
          <input id="np-dias" type="number" min={1} max={3650} value={dias}
            onChange={(e) => setDias(e.target.value)} className={shellInput} />
        </div>
        <div>
          <label htmlFor="np-cor" className={shellLabel}>Cor da marca (e-mail)</label>
          <div className="flex gap-2">
            <input aria-label="Escolher cor" type="color" value={cor || '#10b981'}
              onChange={(e) => setCor(e.target.value)} className="h-10 w-12 rounded-lg border border-[var(--input-border)]" />
            <input id="np-cor" value={cor} onChange={(e) => setCor(e.target.value)}
              placeholder="#0769FE" pattern="#[0-9a-fA-F]{6}" className={shellInput} />
          </div>
        </div>
        <div>
          <label htmlFor="np-chave" className={shellLabel}>Chave de API (CUSCUZ_API_KEY)</label>
          <input id="np-chave" type="password" autoComplete="off" minLength={8} value={chave}
            onChange={(e) => setChave(e.target.value)} placeholder="opcional agora" className={shellInput} />
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Entrega e e-mail nascem desligados. Com a chave, o Cuscuz já pergunta ao produto o que ele sabe
        fazer. Sem ela, cadastre depois em “Editar”.
      </p>

      {erro && <p className="text-sm text-cz-danger">{erro}</p>}

      <div className="flex gap-2">
        <button type="submit" disabled={enviando} className={shellPrimaryButton}>
          {enviando ? 'Criando…' : 'Criar produto'}
        </button>
        <button type="button" onClick={() => setAberto(false)} className={shellSecondaryButton}>Cancelar</button>
      </div>
    </form>
  );
}
