import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import { getSecret, getOptionalSecret } from '@/lib/config/secrets';
import { Secret } from '@/lib/vault/secret';

/**
 * Cifra autenticada das credenciais dos produtos (AES-256-GCM).
 *
 * Formato do blob: iv(12) || ciphertext || tag(16), guardado como BYTEA.
 *
 * O detalhe que carrega o peso é o AAD. Sem ele, um atacante com UPDATE no
 * banco poderia copiar o ciphertext da linha do GLeads para a linha do
 * ZapTurboMax e ele decifraria normalmente — o Cuscuz passaria a mandar a chave
 * de um produto para o outro. Amarrando `product_id|kind|key_version` no AAD,
 * um blob movido de lugar simplesmente falha a autenticação.
 *
 * A KEK vem do cofre (`CREDENTIALS_MASTER_KEY`) e nunca do banco: um dump do
 * Postgres sem o cofre não decifra nada.
 */

const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

export const CURRENT_KEY_VERSION = 1;

function parseKey(raw: string, name: string): Buffer {
  const key = Buffer.from(raw.trim(), 'base64');
  if (key.length !== KEY_BYTES) {
    throw new Error(
      `${name} precisa ter 32 bytes em base64 (recebeu ${key.length}). Gerar com: openssl rand -base64 32`,
    );
  }
  return key;
}

/** Chamada por instrumentation.ts: KEK malformada derruba o boot, não um webhook. */
export function assertMasterKey(): void {
  parseKey(getSecret('CREDENTIALS_MASTER_KEY'), 'CREDENTIALS_MASTER_KEY');
  const prev = getOptionalSecret('CREDENTIALS_MASTER_KEY_PREV');
  if (prev) parseKey(prev, 'CREDENTIALS_MASTER_KEY_PREV');
}

export interface AadParts {
  productId: string;
  kind: string;
  keyVersion: number;
}

/** AAD das credenciais de produto. */
function credentialAad({ productId, kind, keyVersion }: AadParts): string {
  return `${productId}|${kind}|${keyVersion}`;
}

/**
 * AAD da senha de uma conta SMTP.
 *
 * Amarra o blob à LINHA: um ciphertext copiado de uma conta para outra falha a
 * autenticação em vez de decifrar. Sem isso, quem tivesse UPDATE no banco
 * trocaria as senhas de lugar e os envios sairiam pela caixa errada — com o
 * remetente de um produto e a autenticação de outro, que é exatamente o que
 * quebra alinhamento DMARC.
 */
export function smtpAad(accountId: string, keyVersion = CURRENT_KEY_VERSION): string {
  return `smtp_account|${accountId}|password|${keyVersion}`;
}

/** AAD do segredo TOTP de um operador — mesma ideia, outro domínio. */
export function totpAad(userId: string, keyVersion = CURRENT_KEY_VERSION): string {
  return `cuscuz_user|${userId}|totp|${keyVersion}`;
}

export function encryptWithAad(plaintext: string, aad: string): Buffer {
  const key = parseKey(getSecret('CREDENTIALS_MASTER_KEY'), 'CREDENTIALS_MASTER_KEY');
  const iv = randomBytes(IV_BYTES);

  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);

  return Buffer.concat([iv, ct, cipher.getAuthTag()]);
}

function decryptWith(key: Buffer, blob: Buffer, aad: string): string {
  const iv = blob.subarray(0, IV_BYTES);
  const tag = blob.subarray(blob.length - TAG_BYTES);
  const ct = blob.subarray(IV_BYTES, blob.length - TAG_BYTES);

  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(tag);

  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

/**
 * Decifra tentando a KEK atual e, se falhar, a anterior.
 *
 * Esse fallback é o que torna a rotação da KEK um processo online: o script de
 * rotação re-cifra as linhas enquanto a aplicação continua lendo as duas
 * gerações. Sem ele, rotacionar exigiria janela de manutenção.
 */
export function decryptWithAad(blob: Buffer, aad: string, label: string): Secret {
  if (blob.length <= IV_BYTES + TAG_BYTES) {
    throw new Error(`Segredo "${label}" corrompido: blob curto demais.`);
  }

  try {
    const key = parseKey(getSecret('CREDENTIALS_MASTER_KEY'), 'CREDENTIALS_MASTER_KEY');
    return new Secret(decryptWith(key, blob, aad), label);
  } catch (err) {
    const prevRaw = getOptionalSecret('CREDENTIALS_MASTER_KEY_PREV');
    if (!prevRaw) {
      throw new Error(
        `Falha ao decifrar "${label}". KEK errada, AAD divergente ou blob adulterado.`,
        { cause: err },
      );
    }
    const prev = parseKey(prevRaw, 'CREDENTIALS_MASTER_KEY_PREV');
    return new Secret(decryptWith(prev, blob, aad), label);
  }
}

export function encryptCredential(plaintext: string, aad: AadParts): Buffer {
  return encryptWithAad(plaintext, credentialAad(aad));
}

export function decryptCredential(blob: Buffer, aad: AadParts, label: string): Secret {
  return decryptWithAad(blob, credentialAad(aad), label);
}

/**
 * Impressão digital estável do segredo em claro.
 *
 * Serve para o painel responder "esta é a mesma chave que está no .env do
 * produto?" e para auditar rotação — tudo isso sem decifrar nada nem mostrar
 * o valor. 12 hex (48 bits) é curto para ler na tela e largo o bastante para
 * não colidir por acidente entre algumas dezenas de credenciais.
 */
export function fingerprint(plaintext: string): string {
  return createHash('sha256').update(plaintext, 'utf8').digest('hex').slice(0, 12);
}
