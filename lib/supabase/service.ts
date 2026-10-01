import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSecret } from '@/lib/config/secrets';

/**
 * Cliente service role — SÓ no servidor.
 *
 * Como nos outros três SaaS, a RLS fica ligada em todas as tabelas e o frontend
 * nunca lê o banco direto: tudo passa por rota de API, que valida a capacidade
 * antes de consultar. A anon key não é usada em lugar nenhum.
 *
 * Este client NÃO alcança o schema `vault_app`: ele fica fora de
 * PGRST_DB_SCHEMAS de propósito. O cofre é lido por conexão Postgres direta,
 * em lib/vault/pg.ts.
 *
 * A criação é PREGUIÇOSA: criar o client no topo do módulo faz o `next build`
 * quebrar na coleta de dados das rotas, porque essa fase carrega cada módulo
 * sem as variáveis em mãos — e aí o build passa a exigir credenciais de
 * produção para compilar.
 */

let client: SupabaseClient | null = null;

function getClient(): SupabaseClient {
  if (client) return client;

  // Do cofre, não do ambiente — e sem prefixo NEXT_PUBLIC_, que é o que faria
  // o Next embutir a URL no bundle do cliente.
  const url = getSecret('SUPABASE_URL');
  const serviceKey = getSecret('SUPABASE_SERVICE_ROLE_KEY');

  client = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

/**
 * Proxy sobre o client real: as chamadas continuam sendo
 * `supabaseService.from(...)`, mas o client só nasce na primeira delas.
 */
export const supabaseService = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const real = getClient();
    const value = Reflect.get(real, prop, real);
    return typeof value === 'function' ? value.bind(real) : value;
  },
});
