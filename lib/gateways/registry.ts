import { supabaseService } from '@/lib/supabase/service';
import { getOptionalSecret, type SecretName } from '@/lib/config/secrets';

/**
 * Gateways e suas URLs de webhook.
 *
 * UM endereço por gateway, não por produto. O token vem da configuração
 * (CAKTO_WEBHOOK_TOKEN / KIWIFY_WEBHOOK_TOKEN) e NÃO é gerado pelo painel: a
 * conta da Cakto é uma só, e cadastrar um endereço por produto lá seria
 * trabalho manual existindo só por causa da modelagem.
 *
 * Consequência da ordem de operações: autentica-se com o token do gateway
 * ANTES de saber a que produto o evento pertence, e o produto é descoberto
 * depois, pelo payload (lib/ingest/rotear-evento.ts). Isso mantém a regra que
 * importa — nunca parsear corpo não autenticado para decidir qual segredo usar.
 */

export interface Gateway {
  id: string;
  slug: string;
  name: string;
  authScheme: 'shared_token' | 'hmac_sha1_query';
}

const TOKEN_POR_GATEWAY: Record<string, SecretName> = {
  cakto: 'CAKTO_WEBHOOK_TOKEN',
  kiwify: 'KIWIFY_WEBHOOK_TOKEN',
};

export async function resolverGateway(slug: string): Promise<Gateway | null> {
  const { data, error } = await supabaseService
    .from('gateways')
    .select('id, slug, name, auth_scheme')
    .eq('slug', slug)
    .maybeSingle();

  if (error || !data) return null;
  const g = data as { id: string; slug: string; name: string; auth_scheme: string };
  return {
    id: g.id,
    slug: g.slug,
    name: g.name,
    authScheme: g.auth_scheme as Gateway['authScheme'],
  };
}

/** Token do gateway, da configuração. `null` quando não configurado. */
export function lerTokenDoGateway(gatewaySlug: string): string | null {
  const nome = TOKEN_POR_GATEWAY[gatewaySlug];
  if (!nome) return null;
  return getOptionalSecret(nome)?.trim() || null;
}

export function baseUrlDoApp(): string {
  return (getOptionalSecret('APP_URL') || 'http://localhost:3000').replace(/\/+$/, '');
}

export interface UrlsDoGateway {
  slug: string;
  nome: string;
  configurado: boolean;
  base_url: string;
  /** Com o token. Só entregue a quem pode revelar credencial. */
  url_prod: string | null;
  url_teste: string | null;
  /** Sempre entregue: serve para conferir o endereço sem expor o segredo. */
  url_mascarada: string;
  token_hint: string | null;
  header_alternativo: string;
}

/**
 * Monta as URLs de um gateway.
 *
 * `revelarToken` decide se o valor sai em claro. A URL PRECISA conter o token
 * para ser colada no painel do gateway, então esconder por completo
 * inviabilizaria a tela — mas quem só acompanha os eventos não precisa dele.
 * É a diferença para o GET /api/admin/webhook do GLeads, que entrega o token a
 * qualquer papel admin, inclusive `dono_banca`.
 */
export function montarUrlsDoGateway(gateway: Gateway, revelarToken: boolean): UrlsDoGateway {
  const token = lerTokenDoGateway(gateway.slug);
  const base = `${baseUrlDoApp()}/api/webhooks/${gateway.slug}`;
  const hint = token ? `••••${token.slice(-4)}` : null;

  return {
    slug: gateway.slug,
    nome: gateway.name,
    configurado: Boolean(token),
    base_url: base,
    url_prod: token && revelarToken ? `${base}?token=${encodeURIComponent(token)}` : null,
    // Mesmo endereço com mode=test: grava e normaliza igual, mas não entrega
    // nada ao produto. Endereço separado só criaria outro segredo para cuidar.
    url_teste: token && revelarToken ? `${base}?token=${encodeURIComponent(token)}&mode=test` : null,
    url_mascarada: token ? `${base}?token=${hint}` : `${base}?token=(não configurado)`,
    token_hint: hint,
    header_alternativo: 'X-Webhook-Token',
  };
}
