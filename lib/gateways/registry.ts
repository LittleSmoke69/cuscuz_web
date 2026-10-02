import { randomBytes } from 'node:crypto';
import { supabaseService } from '@/lib/supabase/service';
import { sha256Hex } from '@/lib/webhooks/verify';
import { getCredential, setCredential } from '@/lib/vault/credentials';
import { getOptionalSecret } from '@/lib/config/secrets';

/**
 * Endpoints de webhook: um por (gateway, produto).
 *
 * O token em claro NUNCA volta por HTTP depois de criado. Ele é mostrado uma
 * única vez, na criação ou na rotação, e daí em diante a tela exibe só o fim
 * ('…a3f1'). O contraexemplo está em produção: `GET /api/admin/webhook` do
 * GLeads devolve o `CAKTO_WEBHOOK_TOKEN` no corpo para qualquer papel admin,
 * inclusive `dono_banca` — e é com esse token que se forja uma compra
 * aprovada.
 */

export interface EndpointResolvido {
  endpointId: string;
  productId: string;
  productSlug: string;
  gatewayId: string;
  gatewaySlug: string;
  authScheme: 'shared_token' | 'hmac_sha1_query';
}

interface LinhaEndpoint {
  id: string;
  token_sha256: string;
  products: { id: string; slug: string } | null;
  gateways: { id: string; slug: string; auth_scheme: string } | null;
}

const SELECT_ENDPOINT =
  'id, token_sha256, products!inner(id, slug), gateways!inner(id, slug, auth_scheme)';

/**
 * Acha o endpoint ativo de (gateway, produto).
 *
 * A resolução vem do CAMINHO da URL, não do payload. Para autenticar é preciso
 * saber qual segredo usar, e descobrir isso lendo um corpo ainda não
 * autenticado é a inversão exata que a verificação existe para impedir — além
 * de dar ao atacante um oráculo para enumerar produtos sem credencial.
 */
export async function resolverEndpoint(
  gatewaySlug: string,
  productSlug: string,
): Promise<EndpointResolvido | null> {
  const { data, error } = await supabaseService
    .from('gateway_endpoints')
    .select(SELECT_ENDPOINT)
    .eq('is_active', true)
    .eq('products.slug', productSlug)
    .eq('gateways.slug', gatewaySlug)
    .maybeSingle();

  if (error) {
    console.error('[gateways] falha ao resolver endpoint:', error.message);
    return null;
  }
  const linha = data as unknown as LinhaEndpoint | null;
  if (!linha?.products || !linha.gateways) return null;

  return {
    endpointId: linha.id,
    productId: linha.products.id,
    productSlug: linha.products.slug,
    gatewayId: linha.gateways.id,
    gatewaySlug: linha.gateways.slug,
    authScheme: linha.gateways.auth_scheme as EndpointResolvido['authScheme'],
  };
}

/** Token em claro, do cofre. Só o servidor chama isto. */
export async function lerTokenDoEndpoint(productId: string) {
  return getCredential(productId, 'gateway_webhook_token');
}

/** Hash do token guardado na linha — confere sem decifrar nada. */
export async function conferirHashDoToken(endpointId: string, token: string): Promise<boolean> {
  const { data } = await supabaseService
    .from('gateway_endpoints')
    .select('token_sha256')
    .eq('id', endpointId)
    .maybeSingle();
  const linha = data as { token_sha256: string } | null;
  return linha ? linha.token_sha256 === sha256Hex(token) : false;
}

export interface EndpointCriado {
  endpointId: string;
  /** URL completa, COM o token. Aparece uma vez só. */
  urlProd: string;
  urlTeste: string;
  tokenHint: string;
}

function baseUrl(): string {
  return (getOptionalSecret('APP_URL') || 'http://localhost:3000').replace(/\/+$/, '');
}

export function montarUrls(gatewaySlug: string, productSlug: string, token: string) {
  const base = `${baseUrl()}/api/webhooks/${gatewaySlug}/${productSlug}?token=${token}`;
  // Teste é o MESMO endpoint com ?mode=test: o evento é gravado e normalizado
  // igual, mas nada é entregue ao produto. Endereço separado só criaria mais
  // um segredo para rotacionar.
  return { urlProd: base, urlTeste: `${base}&mode=test` };
}

/**
 * Cria ou rotaciona o endpoint, devolvendo a URL completa UMA vez.
 *
 * O token vai cifrado para o cofre (a Kiwify precisa do valor em claro no
 * servidor para conferir o HMAC) e só o hash fica na linha.
 */
export async function criarOuRotacionarEndpoint(params: {
  gatewayId: string;
  gatewaySlug: string;
  productId: string;
  productSlug: string;
  atorId: string | null;
}): Promise<EndpointCriado> {
  const token = randomBytes(32).toString('hex');
  const hint = `••••${token.slice(-4)}`;

  await setCredential({
    productId: params.productId,
    kind: 'gateway_webhook_token',
    plaintext: token,
    createdBy: params.atorId,
    // Janela curta: trocar a URL no painel do gateway é imediato, diferente de
    // editar .env e reiniciar container. Mas não é zero, porque pode haver
    // evento em voo assinado com o token anterior.
    graceHours: 2,
  });

  const { data, error } = await supabaseService
    .from('gateway_endpoints')
    .upsert(
      {
        gateway_id: params.gatewayId,
        product_id: params.productId,
        token_sha256: sha256Hex(token),
        token_hint: hint,
        is_active: true,
        rotated_at: new Date().toISOString(),
      },
      { onConflict: 'gateway_id,product_id' },
    )
    .select('id')
    .single();

  if (error || !data) {
    throw new Error(`Falha ao gravar o endpoint: ${error?.message ?? 'sem retorno'}`);
  }

  const urls = montarUrls(params.gatewaySlug, params.productSlug, token);
  return { endpointId: (data as { id: string }).id, ...urls, tokenHint: hint };
}
