import { createHash, randomBytes } from 'node:crypto';
import { supabaseService } from '@/lib/supabase/service';
import { signLicense, type AccessStatus, type LicensePayload } from '@/lib/hosted/license';

/**
 * Contas, sessões e situação de acesso dos produtos hospedados no Cuscuz
 * (products.hosted = true). Tudo aqui é servidor; o app desktop só vê o que
 * as rotas /api/desktop/v1/<slug>/* devolvem.
 */

export interface HostedProduct {
  id: string;
  slug: string;
  name: string;
  base_url: string;
  is_active: boolean;
  delivery_mode: string;
  period_rule_json: { default_days?: number; by_interval?: Record<string, number> } | null;
  hosted_config_json: { max_devices?: number; license_ttl_hours?: number } | null;
}

export interface HostedAccount {
  id: string;
  product_id: string;
  customer_id: string | null;
  email_normalized: string;
  full_name: string | null;
  password_hash: string;
  must_change_password: boolean;
  is_active: boolean;
  deactivated_reason: string | null;
  access_until: string | null;
  plan_code: string | null;
}

export interface HostedSession {
  id: string;
  account_id: string;
  device_id: string;
  expires_at: string;
  revoked_at: string | null;
}

/** Sessão desliza: cada /me empurra o vencimento para frente. */
export const SESSION_TTL_DAYS = 30;

const ACCOUNT_COLS =
  'id, product_id, customer_id, email_normalized, full_name, password_hash, must_change_password, is_active, deactivated_reason, access_until, plan_code';

export async function loadHostedProduct(slug: string): Promise<HostedProduct | null> {
  const { data } = await supabaseService
    .from('products')
    .select('id, slug, name, base_url, is_active, delivery_mode, period_rule_json, hosted_config_json')
    .eq('slug', slug)
    .eq('hosted', true)
    .maybeSingle();
  return (data as HostedProduct | null) ?? null;
}

export async function loadAccountByEmail(productId: string, emailNormalized: string): Promise<HostedAccount | null> {
  const { data } = await supabaseService
    .from('hosted_accounts')
    .select(ACCOUNT_COLS)
    .eq('product_id', productId)
    .eq('email_normalized', emailNormalized)
    .maybeSingle();
  return (data as HostedAccount | null) ?? null;
}

export async function loadAccountById(id: string): Promise<HostedAccount | null> {
  const { data } = await supabaseService.from('hosted_accounts').select(ACCOUNT_COLS).eq('id', id).maybeSingle();
  return (data as HostedAccount | null) ?? null;
}

export function accessStatus(acc: Pick<HostedAccount, 'is_active' | 'access_until'>, now = Date.now()): AccessStatus {
  if (!acc.is_active) return 'disabled';
  if (!acc.access_until) return 'no_subscription';
  return new Date(acc.access_until).getTime() > now ? 'active' : 'expired';
}

/** Mesmo campo que o zap-desktop-net lê de /api/billing/me (`has_paid_subscription`). */
export function subscriptionView(acc: HostedAccount, product: HostedProduct) {
  const status = accessStatus(acc);
  const until = acc.access_until;
  const daysLeft =
    status === 'active' && until ? Math.max(0, Math.ceil((new Date(until).getTime() - Date.now()) / 86_400_000)) : 0;
  return {
    status,
    has_paid_subscription: status === 'active',
    access_until: until,
    days_left: daysLeft,
    plan_code: acc.plan_code,
    // Para o app montar o botão "Renovar".
    renew_url: product.base_url,
  };
}

function sha256(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

/**
 * Cria a sessão do app e aplica o limite de PCs.
 *
 * Mesmo device_id = relogin no mesmo PC: a sessão anterior dele cai. Acima do
 * limite, caem as mais antigas — entrar num PC novo desconecta o velho, em vez
 * de recusar o login (recusar travaria quem só trocou de computador).
 */
export async function createHostedSession(params: {
  account: HostedAccount;
  product: HostedProduct;
  deviceId: string;
  deviceName: string | null;
  appVersion: string | null;
  ip: string | null;
}): Promise<{ token: string; session: HostedSession }> {
  const { account, product } = params;
  const now = new Date();

  await supabaseService
    .from('hosted_sessions')
    .update({ revoked_at: now.toISOString(), revoke_reason: 'novo login neste PC' })
    .eq('account_id', account.id)
    .eq('device_id', params.deviceId)
    .is('revoked_at', null);

  const token = randomBytes(32).toString('base64url');
  const expires = new Date(now.getTime() + SESSION_TTL_DAYS * 86_400_000);

  const { data, error } = await supabaseService
    .from('hosted_sessions')
    .insert({
      account_id: account.id,
      token_hash: sha256(token),
      device_id: params.deviceId,
      device_name: params.deviceName,
      app_version: params.appVersion,
      ip: params.ip,
      expires_at: expires.toISOString(),
    })
    .select('id, account_id, device_id, expires_at, revoked_at')
    .single();
  if (error || !data) throw new Error(`falha ao criar sessão: ${error?.message ?? 'sem linha'}`);

  const maxDevices = Math.max(1, Number(product.hosted_config_json?.max_devices ?? 1));
  const { data: vivas } = await supabaseService
    .from('hosted_sessions')
    .select('id')
    .eq('account_id', account.id)
    .is('revoked_at', null)
    .order('created_at', { ascending: false });
  const excedentes = ((vivas ?? []) as { id: string }[]).slice(maxDevices).map((s) => s.id);
  if (excedentes.length > 0) {
    await supabaseService
      .from('hosted_sessions')
      .update({ revoked_at: now.toISOString(), revoke_reason: 'login em outro PC' })
      .in('id', excedentes);
  }

  return { token, session: data as HostedSession };
}

export type SessionCheck =
  | { ok: true; session: HostedSession; account: HostedAccount }
  | { ok: false; status: number; error: string; code: string };

/** Confere o Bearer do app: sessão viva, do produto certo, não vencida. */
export async function authenticateHosted(req: Request, product: HostedProduct): Promise<SessionCheck> {
  const header = req.headers.get('authorization') ?? '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (!token) return { ok: false, status: 401, error: 'Sessão ausente', code: 'no_session' };

  const { data } = await supabaseService
    .from('hosted_sessions')
    .select('id, account_id, device_id, expires_at, revoked_at, revoke_reason')
    .eq('token_hash', sha256(token))
    .maybeSingle();
  const s = data as (HostedSession & { revoke_reason: string | null }) | null;

  if (!s) return { ok: false, status: 401, error: 'Sessão inválida', code: 'invalid_session' };
  if (s.revoked_at) {
    return {
      ok: false,
      status: 401,
      error: s.revoke_reason === 'login em outro PC' ? 'Sua conta entrou em outro computador.' : 'Sessão encerrada',
      code: s.revoke_reason === 'login em outro PC' ? 'other_device' : 'revoked',
    };
  }
  if (new Date(s.expires_at).getTime() <= Date.now()) {
    return { ok: false, status: 401, error: 'Sessão vencida, entre de novo', code: 'expired_session' };
  }

  const account = await loadAccountById(s.account_id);
  if (!account || account.product_id !== product.id) {
    return { ok: false, status: 401, error: 'Sessão inválida', code: 'invalid_session' };
  }

  return { ok: true, session: s, account };
}

export async function touchHostedSession(sessionId: string): Promise<void> {
  const now = Date.now();
  await supabaseService
    .from('hosted_sessions')
    .update({
      last_seen_at: new Date(now).toISOString(),
      expires_at: new Date(now + SESSION_TTL_DAYS * 86_400_000).toISOString(),
    })
    .eq('id', sessionId);
}

export async function revokeHostedSession(sessionId: string, reason: string): Promise<void> {
  await supabaseService
    .from('hosted_sessions')
    .update({ revoked_at: new Date().toISOString(), revoke_reason: reason })
    .eq('id', sessionId)
    .is('revoked_at', null);
}

export async function revokeAllHostedSessions(accountId: string, reason: string, exceptId?: string): Promise<void> {
  let q = supabaseService
    .from('hosted_sessions')
    .update({ revoked_at: new Date().toISOString(), revoke_reason: reason })
    .eq('account_id', accountId)
    .is('revoked_at', null);
  if (exceptId) q = q.neq('id', exceptId);
  await q;
}

/** Licença assinada para esta sessão. Prazo = license_ttl_hours (padrão 72h). */
export function issueLicense(params: {
  product: HostedProduct;
  account: HostedAccount;
  session: HostedSession;
}): string {
  const { product, account, session } = params;
  const ttlHours = Math.min(24 * 14, Math.max(1, Number(product.hosted_config_json?.license_ttl_hours ?? 72)));
  const iat = Math.floor(Date.now() / 1000);
  const payload: LicensePayload = {
    v: 1,
    typ: 'cuscuz-desktop-license',
    prod: product.slug,
    sub: account.id,
    email: account.email_normalized,
    sid: session.id,
    dev: session.device_id,
    status: accessStatus(account),
    until: account.access_until,
    plan: account.plan_code,
    must_change_password: account.must_change_password,
    iat,
    exp: iat + ttlHours * 3600,
  };
  return signLicense(payload);
}

/** O bloco que login e /me devolvem, idêntico nos dois. */
export function sessionResponse(params: {
  product: HostedProduct;
  account: HostedAccount;
  session: HostedSession;
}) {
  const { product, account } = params;
  return {
    account: {
      id: account.id,
      email: account.email_normalized,
      name: account.full_name,
      first_name: account.full_name?.split(/\s+/)[0] ?? null,
      must_change_password: account.must_change_password,
    },
    subscription: subscriptionView(account, product),
    license: issueLicense(params),
    server_time: new Date().toISOString(),
  };
}
