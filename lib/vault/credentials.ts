import { vaultQuery, vaultTransaction } from '@/lib/vault/pg';
import {
  CURRENT_KEY_VERSION,
  decryptCredential,
  encryptCredential,
  fingerprint,
} from '@/lib/vault/aead';
import type { Secret } from '@/lib/vault/secret';
import { invalidar } from '@/lib/cache/memoria';

/**
 * ÚNICO módulo que nomeia `vault_app.product_credentials`.
 *
 * Nenhuma rota devolve credencial em claro: existe `POST`, não existe `GET`. A
 * UI mostra `hint`, `fingerprint` e idade. Precisou do valor? Rotaciona — que é
 * o que se deveria fazer de qualquer forma.
 */

export type CredentialKind =
  /** Chave que o Cuscuz usa para chamar a API interna do produto. */
  | 'internal_api_key'
  /** Segredo HMAC das requisições Cuscuz → produto. */
  | 'hmac_secret'
  /** Token do webhook do gateway, registrado no painel da Cakto/Kiwify. */
  | 'gateway_webhook_token'
  /** Senha do papel `cuscuz_reader` no Postgres do produto (fase 1). */
  | 'reader_db_password'
  /** Segredo de cron do produto, quando o Cuscuz precisa disparar um job lá. */
  | 'cron_secret';

export interface CredentialMeta {
  id: string;
  productId: string;
  kind: CredentialKind;
  keyVersion: number;
  fingerprint: string;
  hint: string | null;
  createdAt: string;
  rotatedAt: string | null;
  retiredAt: string | null;
}

interface CredentialRow extends Record<string, unknown> {
  id: string;
  product_id: string;
  kind: string;
  ciphertext: Buffer;
  key_version: number;
  fingerprint: string;
  hint: string | null;
  created_at: Date;
  rotated_at: Date | null;
  retired_at: Date | null;
}

const META_COLUMNS = `id, product_id, kind, key_version, fingerprint, hint,
                      created_at, rotated_at, retired_at`;

function toMeta(row: CredentialRow): CredentialMeta {
  return {
    id: row.id,
    productId: row.product_id,
    kind: row.kind as CredentialKind,
    keyVersion: row.key_version,
    fingerprint: row.fingerprint,
    hint: row.hint,
    createdAt: row.created_at.toISOString(),
    rotatedAt: row.rotated_at?.toISOString() ?? null,
    retiredAt: row.retired_at?.toISOString() ?? null,
  };
}

/** Prefixo visível na UI: '••••a3f1'. Nunca o segredo inteiro. */
function buildHint(plaintext: string): string {
  return plaintext.length <= 4 ? '••••' : `••••${plaintext.slice(-4)}`;
}

/** Credencial viva do produto. `null` quando não há nenhuma cadastrada. */
export async function getCredential(
  productId: string,
  kind: CredentialKind,
): Promise<Secret | null> {
  const rows = await vaultQuery<CredentialRow>(
    `SELECT id, product_id, kind, ciphertext, key_version, fingerprint, hint,
            created_at, rotated_at, retired_at
       FROM vault_app.product_credentials
      WHERE product_id = $1 AND kind = $2 AND retired_at IS NULL
      LIMIT 1`,
    [productId, kind],
  );

  const row = rows[0];
  if (!row) return null;

  return decryptCredential(
    row.ciphertext,
    { productId: row.product_id, kind: row.kind, keyVersion: row.key_version },
    `${kind}@${productId}`,
  );
}

/**
 * Credencial recém-aposentada, ainda dentro da janela de graça.
 *
 * Trocar a chave de um produto não é atômico: no ZapTurboMax significa editar o
 * `.env` na VPS e reiniciar dois containers. Durante esses segundos o produto
 * ainda valida pela chave antiga. O cliente HTTP tenta uma vez com esta quando
 * leva 401, e assim a rotação não derruba nenhuma entrega.
 */
export async function getRetiredCredentialInGrace(
  productId: string,
  kind: CredentialKind,
): Promise<Secret | null> {
  const rows = await vaultQuery<CredentialRow>(
    `SELECT id, product_id, kind, ciphertext, key_version, fingerprint, hint,
            created_at, rotated_at, retired_at
       FROM vault_app.product_credentials
      WHERE product_id = $1 AND kind = $2
        AND retired_at IS NOT NULL AND retired_at > NOW()
      ORDER BY retired_at DESC
      LIMIT 1`,
    [productId, kind],
  );

  const row = rows[0];
  if (!row) return null;

  return decryptCredential(
    row.ciphertext,
    { productId: row.product_id, kind: row.kind, keyVersion: row.key_version },
    `${kind}@${productId} (aposentada)`,
  );
}

/**
 * Grava uma credencial, aposentando a anterior com janela de graça.
 *
 * `retired_at` é marcado no FUTURO (agora + graceHours): enquanto esse instante
 * não chega, `getRetiredCredentialInGrace` ainda a devolve. Passou, ela some
 * das duas leituras sem precisar de nenhum job de limpeza.
 */
export async function setCredential(params: {
  productId: string;
  kind: CredentialKind;
  plaintext: string;
  createdBy: string | null;
  graceHours?: number;
}): Promise<CredentialMeta> {
  const { productId, kind, plaintext, createdBy, graceHours = 24 } = params;

  const trimmed = plaintext.trim();
  if (!trimmed) throw new Error('Credencial vazia.');

  const ciphertext = encryptCredential(trimmed, {
    productId,
    kind,
    keyVersion: CURRENT_KEY_VERSION,
  });

  return vaultTransaction(async (client) => {
    await client.query(
      `UPDATE vault_app.product_credentials
          SET retired_at = NOW() + ($3 || ' hours')::interval,
              rotated_at = NOW()
        WHERE product_id = $1 AND kind = $2 AND retired_at IS NULL`,
      [productId, kind, String(graceHours)],
    );

    const { rows } = await client.query<CredentialRow>(
      `INSERT INTO vault_app.product_credentials
         (product_id, kind, ciphertext, key_version, fingerprint, hint, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${META_COLUMNS}`,
      [
        productId,
        kind,
        ciphertext,
        CURRENT_KEY_VERSION,
        fingerprint(trimmed),
        buildHint(trimmed),
        createdBy,
      ],
    );

    const row = rows[0];
    if (!row) throw new Error('INSERT da credencial não devolveu linha.');

    // Derruba o cache na hora: sem isto, a chave antiga continuaria sendo
    // usada até o TTL vencer, e a rotação pareceria não ter funcionado.
    invalidar(`credencial:${productId}:`);

    return toMeta(row);
  });
}

/** Metadados de todas as credenciais de um produto. Nunca decifra nada. */
export async function listCredentials(productId: string): Promise<CredentialMeta[]> {
  const rows = await vaultQuery<CredentialRow>(
    `SELECT ${META_COLUMNS}
       FROM vault_app.product_credentials
      WHERE product_id = $1
      ORDER BY kind, created_at DESC`,
    [productId],
  );
  return rows.map(toMeta);
}

/**
 * Confere se o valor que o operador tem em mãos é o mesmo que está no cofre,
 * sem decifrar nem exibir coisa alguma. Resolve "a chave do .env do produto
 * ainda bate com a do Cuscuz?" — a pergunta que leva gente a criar rota que
 * devolve o segredo.
 */
export async function credentialMatches(
  productId: string,
  kind: CredentialKind,
  candidate: string,
): Promise<boolean> {
  const rows = await vaultQuery<{ fingerprint: string }>(
    `SELECT fingerprint FROM vault_app.product_credentials
      WHERE product_id = $1 AND kind = $2 AND retired_at IS NULL
      LIMIT 1`,
    [productId, kind],
  );
  const row = rows[0];
  return row ? row.fingerprint === fingerprint(candidate.trim()) : false;
}
