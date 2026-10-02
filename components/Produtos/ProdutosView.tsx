'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, RefreshCw } from 'lucide-react';
import { shellPanel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';

interface Endpoint {
  id: string;
  gateway_slug: string;
  gateway_name: string;
  token_hint: string;
  is_active: boolean;
  last_event_at: string | null;
  total_events: number;
  rotated_at: string | null;
}

interface Produto {
  id: string;
  slug: string;
  name: string;
  base_url: string;
  delivery_mode: string;
  contract_version: number;
  is_active: boolean;
  endpoints: Endpoint[];
}

interface UrlsGeradas {
  produto: string;
  gateway: string;
  url_prod: string;
  url_teste: string;
}

const GATEWAYS = [
  { slug: 'cakto', nome: 'Cakto' },
  { slug: 'kiwify', nome: 'Kiwify' },
];

const MODO_ENTREGA: Record<string, { rotulo: string; explicacao: string; classe: string }> = {
  off: {
    rotulo: 'desligado',
    explicacao: 'O Cuscuz não recebe eventos deste produto.',
    classe: 'bg-surface-hover text-muted-foreground',
  },
  shadow: {
    rotulo: 'sombra',
    explicacao: 'Recebe cópia e calcula tudo, mas não entrega nada ao produto.',
    classe: 'bg-[var(--cz-accent-bg)] text-cz-accent-text dark:text-cz-accent',
  },
  replay_raw: {
    rotulo: 'reenvio bruto',
    explicacao: 'Reenvia o corpo original para a rota que o produto já tem.',
    classe: 'bg-[var(--cz-accent-bg)] text-cz-accent-text dark:text-cz-accent',
  },
  apply: {
    rotulo: 'aplicando',
    explicacao: 'Chama o conector do produto com o evento normalizado.',
    classe: 'bg-[var(--cz-accent-bg)] text-cz-accent-text dark:text-cz-accent',
  },
};

function formatarData(iso: string | null): string {
  if (!iso) return 'nunca';
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

function CampoUrl({ rotulo, valor }: { rotulo: string; valor: string }) {
  const [copiado, setCopiado] = useState(false);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(valor);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* clipboard bloqueado: a URL continua selecionável na tela */
    }
  }

  return (
    <div>
      <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {rotulo}
      </p>
      <div className="flex items-stretch gap-2">
        <code className="min-w-0 flex-1 break-all rounded-lg bg-surface-hover px-3 py-2 font-mono text-xs">
          {valor}
        </code>
        <button
          type="button"
          onClick={copiar}
          aria-label={`Copiar ${rotulo}`}
          className="shrink-0 rounded-lg border border-[var(--card-border)] px-3 text-muted transition hover:bg-surface-hover hover:text-foreground"
        >
          {copiado ? <Check size={15} className="text-cz-ok" /> : <Copy size={15} />}
        </button>
      </div>
    </div>
  );
}

export default function ProdutosView() {
  const [produtos, setProdutos] = useState<Produto[] | null>(null);
  const [urls, setUrls] = useState<UrlsGeradas | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const res = await fetch('/api/admin/products');
    const json = (await res.json()) as { ok: boolean; data?: { produtos: Produto[] }; error?: string };
    if (!json.ok || !json.data) {
      setErro(json.error || 'Não foi possível carregar os produtos');
      return;
    }
    setProdutos(json.data.produtos);
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function gerar(produtoSlug: string, gatewaySlug: string) {
    setErro(null);
    setOcupado(`${produtoSlug}:${gatewaySlug}`);
    try {
      const res = await fetch(`/api/admin/products/${produtoSlug}/endpoints`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gateway: gatewaySlug }),
      });
      const json = (await res.json()) as { ok: boolean; data?: UrlsGeradas; error?: string };
      if (!json.ok || !json.data) throw new Error(json.error || 'Falha ao gerar');
      setUrls(json.data);
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao gerar o endereço');
    } finally {
      setOcupado(null);
    }
  }

  if (erro && !produtos) return <p className="text-sm text-cz-danger">{erro}</p>;
  if (!produtos) return <p className="text-sm text-muted-foreground">Carregando…</p>;

  return (
    <div className="space-y-5">
      {erro && <p className="text-sm text-cz-danger">{erro}</p>}

      {urls && (
        <section className="rounded-xl border-2 border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound size={16} aria-hidden />
            Endereços de {urls.gateway} · {urls.produto}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            <strong>Copie agora.</strong> Estas URLs contêm o token e não aparecem de novo — não há
            rota que as recupere. Perdeu? Gere outras, e troque no painel do gateway.
          </p>
          <div className="mt-4 space-y-3">
            <CampoUrl rotulo="Produção" valor={urls.url_prod} />
            <CampoUrl rotulo="Teste (grava e normaliza, mas não entrega)" valor={urls.url_teste} />
          </div>
          <button type="button" onClick={() => setUrls(null)} className={`${shellSecondaryButton} mt-4`}>
            Já copiei, fechar
          </button>
        </section>
      )}

      {produtos.map((p) => {
        const modo = MODO_ENTREGA[p.delivery_mode] ?? MODO_ENTREGA.off!;
        return (
          <article key={p.id} className={shellPanel}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">{p.name}</h2>
                <p className="mt-1 text-xs text-muted-foreground">{p.base_url}</p>
              </div>
              <span
                title={modo.explicacao}
                className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ${modo.classe}`}
              >
                {modo.rotulo}
              </span>
            </div>

            <div className="mt-5 space-y-2">
              {GATEWAYS.map((g) => {
                const ep = p.endpoints.find((e) => e.gateway_slug === g.slug);
                const chave = `${p.slug}:${g.slug}`;
                return (
                  <div
                    key={g.slug}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--card-border)] px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{g.nome}</p>
                      {ep ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          token <code className="font-mono">{ep.token_hint}</code> ·{' '}
                          {ep.total_events} evento(s) · último: {formatarData(ep.last_event_at)}
                        </p>
                      ) : (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Nenhum endereço gerado ainda
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => gerar(p.slug, g.slug)}
                      disabled={ocupado === chave}
                      className={ep ? shellSecondaryButton : shellPrimaryButton}
                    >
                      {ocupado === chave ? (
                        'Gerando…'
                      ) : ep ? (
                        <>
                          <RefreshCw size={14} aria-hidden /> Rotacionar
                        </>
                      ) : (
                        'Gerar endereço'
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </article>
        );
      })}
    </div>
  );
}
