import { fail } from '@/lib/http';
import { licenseConfigured } from '@/lib/hosted/license';
import { authenticateHosted, loadHostedProduct, type HostedProduct, type SessionCheck } from '@/lib/hosted/accounts';

/**
 * Abertura comum das rotas /api/desktop/v1/[produto]/*.
 *
 * Produto que não é hospedado responde 404 igual a produto inexistente: a rota
 * não serve de oráculo para descobrir quais slugs existem no Cuscuz.
 */
export async function openHostedProduct(
  slug: string,
): Promise<{ ok: true; product: HostedProduct } | { ok: false; res: Response }> {
  const product = await loadHostedProduct(slug);
  if (!product || !product.is_active) return { ok: false, res: fail(404, 'Produto não encontrado') };
  if (!licenseConfigured()) {
    console.error('[desktop] DESKTOP_LICENSE_PRIVATE_KEY ausente — login dos apps desligado');
    return { ok: false, res: fail(503, 'Login temporariamente indisponível. Tente em alguns minutos.') };
  }
  return { ok: true, product };
}

export async function requireHostedSession(
  req: Request,
  slug: string,
): Promise<
  | { ok: true; product: HostedProduct; auth: Extract<SessionCheck, { ok: true }> }
  | { ok: false; res: Response }
> {
  const p = await openHostedProduct(slug);
  if (!p.ok) return p;
  const auth = await authenticateHosted(req, p.product);
  if (!auth.ok) return { ok: false, res: fail(auth.status, auth.error, { code: auth.code }) };
  return { ok: true, product: p.product, auth };
}
