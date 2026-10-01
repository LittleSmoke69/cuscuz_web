import * as OTPAuth from 'otpauth';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { CURRENT_KEY_VERSION, decryptWithAad, encryptWithAad, totpAad } from '@/lib/vault/aead';

/**
 * TOTP (RFC 6238) para `owner` e `staff`.
 *
 * Esta é a única peça de cripto do Cuscuz que NÃO é feita à mão, e a exceção é
 * deliberada. JWT e HMAC a casa já escreve sozinha e escreve certo — comparação
 * em tempo constante, formato explícito, fácil de revisar. TOTP não é assim:
 * os erros são janela de drift e replay do mesmo código dentro do período de
 * validade, e os dois passam despercebidos em qualquer teste manual (o código
 * "funciona"). Então usa-se `otpauth`, que é pequeno e sem dependências, e
 * guarda-se `totp_last_counter` para fechar o replay — que a lib não resolve.
 */

const PERIOD = 30;
const DIGITS = 6;
const ALGORITHM = 'SHA1'; // o que Google Authenticator e Authy assumem
const WINDOW = 1; // ±30s de tolerância de relógio

const ISSUER = 'Cuscuz Com Marketing';

export interface TotpEnrollment {
  /** Segredo em base32, para digitar à mão quando a câmera não coopera. */
  secretBase32: string;
  /** URI otpauth:// que vira o QR code. */
  uri: string;
  /** Blob cifrado para gravar em cuscuz_users.totp_secret_enc. */
  secretEncrypted: Buffer;
}

export function createEnrollment(userId: string, email: string): TotpEnrollment {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: ISSUER,
    label: email,
    algorithm: ALGORITHM,
    digits: DIGITS,
    period: PERIOD,
    secret,
  });

  return {
    secretBase32: secret.base32,
    uri: totp.toString(),
    secretEncrypted: encryptWithAad(secret.base32, totpAad(userId, CURRENT_KEY_VERSION)),
  };
}

export interface TotpVerdict {
  valid: boolean;
  /** Contador aceito. Grave em totp_last_counter — é o que impede o replay. */
  counter: number | null;
  reason?: 'invalid' | 'replayed';
}

/**
 * Confere um código e devolve o contador correspondente.
 *
 * `lastCounter` é o último contador já aceito para este usuário. Sem essa
 * checagem, o mesmo código de 6 dígitos vale durante todo o período (e mais a
 * janela de tolerância), então quem o viu de relance — por cima do ombro, num
 * screenshot, num log — consegue reusá-lo. Com ela, cada código serve uma vez.
 */
export function verifyCode(params: {
  userId: string;
  email: string;
  secretEncrypted: Buffer;
  code: string;
  lastCounter: number | null;
  keyVersion?: number;
}): TotpVerdict {
  const { userId, email, secretEncrypted, code, lastCounter } = params;

  const cleaned = code.replace(/\D/g, '');
  if (cleaned.length !== DIGITS) return { valid: false, counter: null, reason: 'invalid' };

  const secretBase32 = decryptWithAad(
    secretEncrypted,
    totpAad(userId, params.keyVersion ?? CURRENT_KEY_VERSION),
    `totp@${userId}`,
  ).reveal();

  const totp = new OTPAuth.TOTP({
    issuer: ISSUER,
    label: email,
    algorithm: ALGORITHM,
    digits: DIGITS,
    period: PERIOD,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });

  const delta = totp.validate({ token: cleaned, window: WINDOW });
  if (delta === null) return { valid: false, counter: null, reason: 'invalid' };

  const counter = Math.floor(Date.now() / 1000 / PERIOD) + delta;
  if (lastCounter !== null && counter <= lastCounter) {
    return { valid: false, counter, reason: 'replayed' };
  }

  return { valid: true, counter };
}

// ─── Códigos de recuperação ─────────────────────────────────────────────────

const RECOVERY_COUNT = 10;
const RECOVERY_ROUNDS = 10;

/**
 * Gera os códigos de recuperação e seus hashes.
 *
 * Importa mais aqui do que num SaaS comum: o dono é hoje o único `owner` e o
 * único revisor do core-guard do ZapTurboMax. Perder o celular sem código de
 * recuperação significa entrar no banco por SSH para se readmitir — exatamente
 * o procedimento que este painel existe para tornar desnecessário. Imprimir
 * esses dez códigos e guardá-los fora do computador faz parte da instalação.
 */
export function generateRecoveryCodes(): { codes: string[]; hashes: string[] } {
  const codes: string[] = [];
  for (let i = 0; i < RECOVERY_COUNT; i++) {
    const raw = randomBytes(5).toString('hex').toUpperCase(); // 10 hex
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }
  return { codes, hashes: codes.map((c) => bcrypt.hashSync(c, RECOVERY_ROUNDS)) };
}

/**
 * Consome um código de recuperação.
 *
 * Devolve o array SEM o hash usado: cada código serve uma única vez, e a
 * remoção é a forma de garantir isso sem mais uma coluna de controle.
 */
export async function consumeRecoveryCode(
  code: string,
  hashes: readonly string[],
): Promise<{ accepted: boolean; remaining: string[] }> {
  const normalized = code.trim().toUpperCase();

  for (let i = 0; i < hashes.length; i++) {
    const hash = hashes[i]!;
    if (await bcrypt.compare(normalized, hash)) {
      return { accepted: true, remaining: hashes.filter((_, idx) => idx !== i) };
    }
  }
  return { accepted: false, remaining: [...hashes] };
}
