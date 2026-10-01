-- =====================================================
-- 0003 — Cofre de credenciais dos produtos
--
-- O schema é `vault_app`, NÃO `public`, e isso é o controle principal: o
-- PostgREST só expõe os schemas listados em PGRST_DB_SCHEMAS. Deixando
-- vault_app de fora, o ciphertext fica inalcançável por HTTP — inclusive com a
-- service role. A aplicação lê por conexão Postgres direta (lib/vault/pg.ts).
--
-- Isso transforma "nenhuma rota devolve credencial" de convenção em garantia de
-- configuração. O GLeads prova por que isso importa: o
-- GET /api/admin/webhook dele devolve o CAKTO_WEBHOOK_TOKEN no corpo JSON para
-- qualquer papel admin, inclusive dono_banca (revendedor).
--
-- ⚠️ DEPOIS DE APLICAR: confirme que PGRST_DB_SCHEMAS NÃO contém 'vault_app'
--    (padrão do Supabase self-hosted: 'public,storage,graphql_public').
-- =====================================================

CREATE SCHEMA IF NOT EXISTS vault_app;

CREATE TABLE IF NOT EXISTS vault_app.product_credentials (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN (
                'internal_api_key',       -- Cuscuz → API interna do produto
                'hmac_secret',            -- assinatura do corpo Cuscuz → produto
                'gateway_webhook_token',  -- token registrado no painel da Cakto/Kiwify
                'reader_db_password',     -- senha do papel cuscuz_reader (fase 1)
                'cron_secret')),

  -- AES-256-GCM: iv(12) || ciphertext || tag(16).
  -- AAD = 'product_id|kind|key_version'. Sem o AAD, quem tivesse UPDATE aqui
  -- poderia copiar o blob da linha do GLeads para a do ZapTurboMax e ele
  -- decifraria — o Cuscuz passaria a mandar a chave de um produto para o
  -- outro. Com ele, blob movido de lugar falha a autenticação.
  ciphertext  bytea NOT NULL,
  key_version smallint NOT NULL DEFAULT 1,

  -- sha256(texto em claro)[:12]. Permite responder "a chave do .env do produto
  -- ainda bate com a do cofre?" sem decifrar nem exibir nada — que é a
  -- pergunta que leva gente a criar rota devolvendo o segredo.
  fingerprint text NOT NULL,
  hint        text,                       -- '••••a3f1', o que a UI mostra

  created_by  uuid REFERENCES public.cuscuz_users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  rotated_at  timestamptz,

  -- Janela de graça, marcada no FUTURO. Trocar a chave de um produto não é
  -- atômico (no ZapTurboMax é editar .env na VPS e reiniciar dois containers);
  -- enquanto este instante não chega, o cliente HTTP ainda tenta a antiga
  -- quando leva 401. Passou, ela some das leituras sem job de limpeza.
  retired_at  timestamptz
);

-- Uma credencial viva por (produto, tipo); histórico ilimitado de aposentadas.
CREATE UNIQUE INDEX IF NOT EXISTS uq_cred_live
  ON vault_app.product_credentials (product_id, kind) WHERE retired_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_cred_grace
  ON vault_app.product_credentials (product_id, kind, retired_at)
  WHERE retired_at IS NOT NULL;

COMMENT ON TABLE vault_app.product_credentials IS
  'Credenciais dos SaaS, cifradas com a KEK que vive no cofre externo (CREDENTIALS_MASTER_KEY) e nunca no banco. Dump do Postgres sem o cofre não decifra nada.';

-- Fora do alcance de qualquer papel do PostgREST. A aplicação usa uma conexão
-- Postgres direta, com um papel próprio (cuscuz_app) criado abaixo.
REVOKE ALL ON SCHEMA vault_app FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA vault_app FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON SCHEMA vault_app FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON SCHEMA vault_app FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE ALL ON SCHEMA vault_app FROM service_role;
  END IF;
END $$;

/*
 * Papel da aplicação para o cofre.
 *
 * Trocar '<SENHA_FORTE_AQUI>' antes de rodar e guardar o resultado em
 * VAULT_DATABASE_URL no cofre externo:
 *   postgres://cuscuz_app:<senha>@<host>:5432/postgres
 *
 * Só este papel enxerga vault_app, e ele não tem nada em public — se a URL
 * vazar, o estrago é o cofre cifrado, não o banco inteiro.
 */
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cuscuz_app') THEN
    CREATE ROLE cuscuz_app LOGIN PASSWORD '<SENHA_FORTE_AQUI>' NOINHERIT CONNECTION LIMIT 8;
  END IF;
END $$;

GRANT USAGE ON SCHEMA vault_app TO cuscuz_app;
GRANT SELECT, INSERT, UPDATE ON vault_app.product_credentials TO cuscuz_app;
-- Sem DELETE de propósito: credencial sai de cena por `retired_at`, não some.
-- O histórico de rotação é o que permite auditar um incidente depois.

INSERT INTO schema_migrations (version, name) VALUES ('0003', 'vault')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
