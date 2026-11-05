'use client';

import { useState } from 'react';
import { shellInput, shellLabel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';
import { Aviso } from '@/components/ui/painel';

/**
 * Cadastro de produto pela tela — o que antes era uma migration.
 *
 * Um clique cria a linha em `products`, a marca e os templates de e-mail e, se
 * a chave de API for informada, grava a credencial no cofre e já faz o
 * handshake. Entrega (`delivery_mode`) e e-mail (`email_mode`) nascem
 * desligados: ligar é uma decisão separada, depois de conferir a integração e
 * mapear as ofertas em Integração.
 *
 * Vive dentro de um modal (ProdutosView); aqui é só o formulário.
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
  onCancelar,
}: {
  gateways: Gateway[];
  onCriado: (mensagem: string) => void;
  onCancelar: () => void;
}) {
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
    if (escolhidos.length === 0) {
      setErro('Marque ao menos um gateway — sem ele, nenhuma venda chega a este produto.');
      return;
    }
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
      if (d.handshake?.ok) partes.push('o produto respondeu à verificação');
      else if (d.credencial) partes.push(`a verificação falhou (${d.handshake?.erro ?? 'sem resposta'}) — tente “Verificar” depois`);
      else partes.push('falta cadastrar a chave de API para integrar');

      onCriado(`${partes.join(' · ')}.`);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao criar o produto');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={criar} className="space-y-5">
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

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="np-dias" className={shellLabel}>Dias por período</label>
          <input id="np-dias" type="number" min={1} max={3650} value={dias}
            onChange={(e) => setDias(e.target.value)} className={shellInput} />
          <p className="mt-1 text-xs text-muted-foreground">Quanto dura um plano comprado, se a oferta não disser.</p>
        </div>
        <div>
          <label htmlFor="np-cor" className={shellLabel}>Cor da marca</label>
          <div className="flex gap-2">
            <input aria-label="Escolher cor" type="color" value={cor || '#0b1c42'}
              onChange={(e) => setCor(e.target.value)} className="h-[42px] w-12 shrink-0 cursor-pointer rounded-xl border border-[var(--input-border)] bg-transparent" />
            <input id="np-cor" value={cor} onChange={(e) => setCor(e.target.value)}
              placeholder="#0769FE" pattern="#[0-9a-fA-F]{6}" className={shellInput} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Usada nos e-mails do produto.</p>
        </div>
        <div>
          <label htmlFor="np-chave" className={shellLabel}>Chave de API</label>
          <input id="np-chave" type="password" autoComplete="off" minLength={8} value={chave}
            onChange={(e) => setChave(e.target.value)} placeholder="opcional agora" className={shellInput} />
          <p className="mt-1 text-xs text-muted-foreground">A <code>CUSCUZ_API_KEY</code> do produto.</p>
        </div>
      </div>

      <Aviso tom="info">
        Com a chave, o Cuscuz já pergunta ao produto o que ele sabe fazer. Sem ela, o produto fica
        cadastrado e a chave entra depois, em “Editar”.
      </Aviso>

      {erro && <Aviso tom="danger">{erro}</Aviso>}

      <div className="flex justify-end gap-2 border-t border-[var(--card-border)] pt-4">
        <button type="button" onClick={onCancelar} className={shellSecondaryButton}>Cancelar</button>
        <button type="submit" disabled={enviando} className={shellPrimaryButton}>
          {enviando ? 'Criando…' : 'Criar produto'}
        </button>
      </div>
    </form>
  );
}
