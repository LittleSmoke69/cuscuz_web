import { supabaseService } from '@/lib/supabase/service';
import { getOptionalSecret } from '@/lib/config/secrets';
import { comCache, invalidar, TTL } from '@/lib/cache/memoria';
import type { ConfigGateway } from '@/lib/webhooks/verify';

/**
 * Gateways e as URLs de webhook.
 *
 * UM endereço por gateway e UM token para todos eles. Gateway novo é uma linha
 * em `gateways` — sem segredo novo, sem deploy.
 */

export interface Gateway extends ConfigGateway {
  id: string;
  name: string;
}

const COLUNAS =
  'id, slug, name, auth_scheme, token_param, token_header, signature_param, signature_header';

interface GatewayRow {
  id: string;
  slug: string;
  name: string;
  auth_scheme: string;
  token_param: string | null;
  token_header: string | null;
  signature_param: string | null;
  signature_header: string | null;
}

function paraGateway(g: GatewayRow): Gateway {
  return {
    id: g.id,
    slug: g.slug,
    name: g.name,
    authScheme: g.auth_scheme as Gateway['authScheme'],
    tokenParam: g.token_param,
    tokenHeader: g.token_header,
    signatureParam: g.signature_param,
    signatureHeader: g.signature_header,
  };
}

/**
 * Gateway pelo slug.
 *
 * Em cache por um minuto: é lido em TODO webhook que chega e a linha muda
 * quando alguém cadastra ou reconfigura um gateway, o que é raro. Um minuto de
 * dado velho aqui significa, no pior caso, um gateway recém-cadastrado
 * demorando até um minuto para responder — e `invalidarGateways()` cobre o
 * caminho pelo painel.
 */
export async function resolverGateway(slug: string): Promise<Gateway | null> {
  return comCache(`gateway:${slug}`, TTL.referencia, () => buscarGateway(slug));
}

async function buscarGateway(slug: string): Promise<Gateway | null> {
  const { data, error } = await supabaseService
    .from('gateways')
    .select(COLUNAS)
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle();

  if (error || !data) return null;
  return paraGateway(data as GatewayRow);
}

export async function listarGateways(): Promise<Gateway[]> {
  return comCache('gateway:lista', TTL.referencia, async () => {
    const { data, error } = await supabaseService
      .from('gateways')
      .select(COLUNAS)
      .eq('is_active', true)
      .order('slug');

    if (error || !data) return [];
    return (data as GatewayRow[]).map(paraGateway);
  });
}

/** Chamar ao cadastrar ou alterar gateway. */
export function invalidarGateways(): void {
  invalidar('gateway:');
}

/** O token compartilhado por todos os gateways. `null` quando não configurado. */
export function lerTokenDeWebhook(): string | null {
  return getOptionalSecret('WEBHOOK_TOKEN')?.trim() || null;
}

export function baseUrlDoApp(): string {
  return (getOptionalSecret('APP_URL') || 'http://localhost:3000').replace(/\/+$/, '');
}

export interface UrlsDoGateway {
  slug: string;
  nome: string;
  configurado: boolean;
  base_url: string;
  url_prod: string | null;
  url_teste: string | null;
  url_mascarada: string;
  token_hint: string | null;
  /** Como este gateway autentica, em linguagem de gente — para a tela explicar. */
  como_autentica: string;
  header_alternativo: string | null;
}

export function montarUrlsDoGateway(gateway: Gateway, revelarToken: boolean): UrlsDoGateway {
  const token = lerTokenDeWebhook();
  const base = `${baseUrlDoApp()}/api/webhooks/${gateway.slug}`;
  const hint = token ? `••••${token.slice(-4)}` : null;
  const param = gateway.tokenParam ?? 'token';

  const comUrl = (extra = '') =>
    token ? `${base}?${param}=${encodeURIComponent(token)}${extra}` : null;

  const assina = gateway.authScheme !== 'shared_token';

  return {
    slug: gateway.slug,
    nome: gateway.name,
    configurado: Boolean(token),
    base_url: base,
    url_prod: revelarToken ? comUrl() : null,
    // Mesmo endereço com mode=test: grava e normaliza igual, mas não entrega
    // nada ao produto.
    url_teste: revelarToken ? comUrl('&mode=test') : null,
    url_mascarada: token ? `${base}?${param}=${hint}` : `${base}?${param}=(não configurado)`,
    token_hint: hint,
    como_autentica: assina
      ? `assinatura ${gateway.authScheme.replace('hmac_', 'HMAC-').replace('_query', '').toUpperCase()} do corpo em ${gateway.signatureParam ? `?${gateway.signatureParam}=` : gateway.signatureHeader}, com o token como chave`
      : 'token compartilhado na URL ou no header',
    header_alternativo: gateway.tokenHeader,
  };
}
