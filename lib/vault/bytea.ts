/**
 * Conversão de `bytea` lido pelo PostgREST.
 *
 * A conexão direta do cofre (lib/vault/pg.ts) já devolve Buffer, mas o
 * `totp_secret_enc` fica em `public.cuscuz_users` e é lido pelo supabase-js —
 * que entrega o formato de texto do Postgres, '\x' seguido de hex. Sem esta
 * conversão o valor vira uma string de 2 * n caracteres e a decifragem falha
 * com uma mensagem que não aponta para a causa.
 */

export function byteaToBuffer(value: unknown): Buffer | null {
  if (value === null || value === undefined) return null;
  if (Buffer.isBuffer(value)) return value;

  if (typeof value === 'string') {
    if (value.startsWith('\\x')) return Buffer.from(value.slice(2), 'hex');
    // base64 é o que algumas versões do PostgREST devolvem conforme o Accept.
    return Buffer.from(value, 'base64');
  }

  if (value instanceof Uint8Array) return Buffer.from(value);
  return null;
}

/** Buffer no formato que o PostgREST aceita gravar em uma coluna bytea. */
export function bufferToBytea(buf: Buffer): string {
  return `\\x${buf.toString('hex')}`;
}
