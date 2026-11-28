import { createPrivateKey, sign, type KeyObject } from 'node:crypto';
import { getOptionalSecret } from '@/lib/config/secrets';

/**
 * Licença assinada dos apps desktop hospedados (WaDefender e os próximos).
 *
 * Formato: `base64url(payload JSON) . base64url(assinatura Ed25519)`.
 * A assinatura cobre os BYTES EXATOS do payload decodificado — o app não
 * reserializa nada, confere e só então faz o parse. É o mesmo esquema do
 * auto-update do zap-desktop-net (Ed25519 destacada sobre o manifesto), e o
 * app embute só a chave PÚBLICA.
 *
 * O que ela resolve: no WaDefender original a "licença" era um base64 sem
 * assinatura em C:\ProgramData, e bastava editar a data. Aqui o app só
 * acredita em validade que o Cuscuz assinou, e a licença tem prazo curto
 * (`exp`): sem falar com o servidor, o app roda até lá e para.
 */

export interface LicensePayload {
  v: 1;
  typ: 'cuscuz-desktop-license';
  /** slug do produto — o app recusa licença de outro produto. */
  prod: string;
  /** hosted_accounts.id */
  sub: string;
  email: string;
  /** hosted_sessions.id — revogar a sessão invalida a próxima renovação. */
  sid: string;
  /** device_id informado no login; o app confere com o do próprio PC. */
  dev: string;
  /** Situação do acesso no instante da emissão. */
  status: AccessStatus;
  /** ISO de até quando o acesso foi pago. */
  until: string | null;
  plan: string | null;
  must_change_password: boolean;
  /** emitida em / expira em — segundos Unix. */
  iat: number;
  exp: number;
}

export type AccessStatus = 'active' | 'expired' | 'no_subscription' | 'disabled';

let cachedKey: { raw: string; key: KeyObject } | null = null;

function privateKey(): KeyObject {
  const raw = getOptionalSecret('DESKTOP_LICENSE_PRIVATE_KEY');
  if (!raw?.trim()) {
    throw new Error('DESKTOP_LICENSE_PRIVATE_KEY ausente no cofre — os apps desktop não conseguem validar login.');
  }
  if (cachedKey?.raw === raw) return cachedKey.key;

  // Aceita PEM ou o DER PKCS#8 em base64 (uma linha, mais fácil de colar no cofre).
  const key = raw.includes('BEGIN')
    ? createPrivateKey(raw)
    : createPrivateKey({ key: Buffer.from(raw.trim(), 'base64'), format: 'der', type: 'pkcs8' });

  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error('DESKTOP_LICENSE_PRIVATE_KEY não é uma chave Ed25519.');
  }
  cachedKey = { raw, key };
  return key;
}

function b64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function signLicense(payload: LicensePayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const sig = sign(null, body, privateKey());
  return `${b64url(body)}.${b64url(sig)}`;
}

/** Falha cedo (no login) em vez de devolver um token sem licença. */
export function licenseConfigured(): boolean {
  try {
    privateKey();
    return true;
  } catch {
    return false;
  }
}
