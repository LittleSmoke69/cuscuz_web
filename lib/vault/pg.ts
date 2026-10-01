import { Pool, type PoolClient } from 'pg';
import { getSecret } from '@/lib/config/secrets';

/**
 * Conexão Postgres direta ao próprio banco do Cuscuz, usada SÓ pelo cofre.
 *
 * Por que não o client do Supabase: o schema `vault_app` fica fora de
 * `PGRST_DB_SCHEMAS`, então o PostgREST não o expõe — nem com a service role.
 * Isso transforma "ninguém lê as credenciais por HTTP" de convenção em garantia
 * de configuração: mesmo uma rota de admin mal escrita não consegue alcançar a
 * tabela, porque o caminho HTTP simplesmente não existe.
 *
 * O pool é pequeno de propósito: leitura de credencial acontece no máximo
 * algumas vezes por minuto, e o banco também atende a aplicação inteira pelo
 * PostgREST.
 */

let pool: Pool | null = null;

function getPool(): Pool {
  if (pool) return pool;

  pool = new Pool({
    connectionString: getSecret('VAULT_DATABASE_URL'),
    max: 4,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: 'cuscuz_vault',
  });

  // Sem este handler, um erro em conexão ociosa derruba o processo inteiro
  // (o Pool emite 'error' e um 'error' sem ouvinte é exceção não tratada).
  pool.on('error', (err) => {
    console.error('[vault/pg] erro em conexão ociosa:', err.message);
  });

  return pool;
}

export async function vaultQuery<T extends Record<string, unknown>>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  const result = await getPool().query<T>(text, params as unknown[]);
  return result.rows;
}

/**
 * Executa dentro de uma transação. Rotacionar credencial é duas escritas
 * (aposenta a antiga, grava a nova) que não podem ficar pela metade — o índice
 * único parcial `(product_id, kind) WHERE retired_at IS NULL` recusaria a
 * segunda e deixaria o produto sem credencial viva.
 */
export async function vaultTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
