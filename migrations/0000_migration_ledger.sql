-- =====================================================
-- 0000 — Registro de migrations aplicadas
--
-- Nenhum dos três SaaS tem isto. O ZapTurboMax tem 298 arquivos aplicados à
-- mão, com números colidindo e um migrations_order.txt para desempatar; o
-- GLeads tem um schema.sql idempotente e dois arquivos datados. A consequência
-- prática é que ninguém consegue responder "o que este ambiente realmente tem".
--
-- O Cuscuz existe para supervisionar os outros, então ele é o primeiro lugar
-- onde isso precisa estar certo. Toda migration daqui pra frente termina com o
-- INSERT correspondente.
-- =====================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version     text PRIMARY KEY,          -- '0001'
  name        text NOT NULL,             -- 'core_identity'
  applied_at  timestamptz NOT NULL DEFAULT now(),
  applied_by  text NOT NULL DEFAULT current_user
);

COMMENT ON TABLE schema_migrations IS
  'Uma linha por arquivo de migrations/ já aplicado. Conferir antes de rodar qualquer coisa: SELECT version FROM schema_migrations ORDER BY version;';

ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;

-- Política explícita em vez de "RLS ligada e nenhuma policy". O efeito é o
-- mesmo (só a service role entra), mas fica dito em voz alta em vez de
-- depender de quem lê saber que a ausência de policy nega tudo.
DROP POLICY IF EXISTS schema_migrations_service ON schema_migrations;
CREATE POLICY schema_migrations_service ON schema_migrations
  FOR ALL TO service_role USING (true) WITH CHECK (true);

INSERT INTO schema_migrations (version, name) VALUES ('0000', 'migration_ledger')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
