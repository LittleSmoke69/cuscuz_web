import { getSecret } from '@/lib/config/secrets';

/**
 * JWT HS256 sem dependência externa — Web Crypto (Node 18+ e Edge runtime).
 * Mesmo formato dos outros três SaaS, com uma adição que muda tudo: `sid`.
 *
 * Nos produtos o JWT é a sessão inteira: 30 dias (7 no desktop do GLeads),
 * sem revogação, sem lista de invalidação. Um token roubado vale um mês.
 * Aqui ele é só um portador — quem decide se a sessão vale é a linha
 * `cuscuz_sessions` apontada por `sid`, conferida a cada request.
 */

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

/** TTL curto: a sessão desliza no banco, o token é só o portador. */
export const ACCESS_TTL_SECONDS = 60 * 60;

/** Pré-sessão entre a senha e o TOTP. Autoriza exatamente uma rota. */
export const PRE_SESSION_TTL_SECONDS = 5 * 60;

export interface SessionPayload {
  /** cuscuz_users.id */
  sub: string;
  /** cuscuz_sessions.id — sem ele não há revogação. */
  sid: string;
  /** 'owner' | 'staff' | 'analyst' | 'readonly' */
  role: string;
  /** false = pré-sessão: só POST /api/auth/mfa/verify aceita. */
  mfa: boolean;
  iat: number;
  exp: number;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(input: string): Uint8Array {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  const b64 = (input + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function getSigningSecret(): string {
  const s = getSecret('JWT_SECRET');
  if (s.trim().length < 32) {
    throw new Error('JWT_SECRET curto demais (mínimo 32 caracteres).');
  }
  return s;
}

async function importKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    ENCODER.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

/** Comparação em tempo constante (mitiga timing attack na verificação do MAC). */
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export async function signSession(input: {
  userId: string;
  sessionId: string;
  role: string;
  mfaSatisfied: boolean;
  ttlSeconds?: number;
}): Promise<string> {
  if (!input.userId || !input.sessionId) {
    throw new Error('userId e sessionId são obrigatórios para assinar a sessão.');
  }

  const now = Math.floor(Date.now() / 1000);
  const ttl =
    input.ttlSeconds ?? (input.mfaSatisfied ? ACCESS_TTL_SECONDS : PRE_SESSION_TTL_SECONDS);

  const payload: SessionPayload = {
    sub: input.userId,
    sid: input.sessionId,
    role: input.role,
    mfa: input.mfaSatisfied,
    iat: now,
    exp: now + ttl,
  };

  const headerB64 = base64UrlEncode(ENCODER.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payloadB64 = base64UrlEncode(ENCODER.encode(JSON.stringify(payload)));
  const data = `${headerB64}.${payloadB64}`;

  const key = await importKey(getSigningSecret());
  const sig = await crypto.subtle.sign('HMAC', key, ENCODER.encode(data));

  return `${data}.${base64UrlEncode(new Uint8Array(sig))}`;
}

export async function verifySession(token: string): Promise<SessionPayload | null> {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];

  let header: { alg?: string };
  try {
    header = JSON.parse(DECODER.decode(base64UrlDecode(headerB64)));
  } catch {
    return null;
  }
  if (header.alg !== 'HS256') return null;

  const data = `${headerB64}.${payloadB64}`;
  let key: CryptoKey;
  try {
    key = await importKey(getSigningSecret());
  } catch {
    return null;
  }

  let expected: ArrayBuffer;
  try {
    expected = await crypto.subtle.sign('HMAC', key, ENCODER.encode(data));
  } catch {
    return null;
  }

  let actual: Uint8Array;
  try {
    actual = base64UrlDecode(sigB64);
  } catch {
    return null;
  }
  if (!timingSafeEqual(new Uint8Array(expected), actual)) return null;

  let payload: SessionPayload;
  try {
    payload = JSON.parse(DECODER.decode(base64UrlDecode(payloadB64)));
  } catch {
    return null;
  }
  if (!payload.sub || !payload.sid || typeof payload.exp !== 'number') return null;
  if (payload.exp <= Math.floor(Date.now() / 1000)) return null;

  return payload;
}
