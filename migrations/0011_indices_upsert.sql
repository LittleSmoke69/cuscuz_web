-- =====================================================
-- 0011 — Índices que o upsert consegue inferir
--
-- Correção de um erro que não aparece em typecheck nem em build: só em
-- produção, na primeira sincronização.
--
-- `uq_offers_gateway_externa` e `uq_subscriptions_externa` foram criados com
-- predicado parcial (`WHERE ... IS NOT NULL`). Em Postgres, `ON CONFLICT (col)`
-- só infere um índice parcial se a própria instrução trouxer o mesmo WHERE —
-- e o PostgREST, que é por onde o supabase-js fala, não emite isso. O upsert
-- não acharia o índice e a chamada estouraria.
--
-- Tirar o predicado não muda a semântica: em Postgres NULL nunca é igual a
-- NULL, então linhas com a coluna nula continuam podendo se repetir, que é
-- exatamente o que o `WHERE` estava tentando dizer. Ele era redundante.
-- =====================================================

DROP INDEX IF EXISTS uq_offers_gateway_externa;
CREATE UNIQUE INDEX IF NOT EXISTS uq_offers_gateway_externa
  ON offers (gateway_id, external_offer_id);

DROP INDEX IF EXISTS uq_subscriptions_externa;
CREATE UNIQUE INDEX IF NOT EXISTS uq_subscriptions_externa
  ON subscriptions (product_id, external_sub_id);

/*
 * `payments.gateway_id` é anulável e entra na chave de conflito. Pagamento
 * gravado sem gateway nunca casaria no upsert e viraria linha duplicada a
 * cada sincronização. Todos os caminhos hoje preenchem o campo; o NOT NULL
 * garante que continue assim.
 */
UPDATE payments p
   SET gateway_id = (SELECT id FROM gateways WHERE slug = 'cakto' LIMIT 1)
 WHERE p.gateway_id IS NULL;

ALTER TABLE payments ALTER COLUMN gateway_id SET NOT NULL;

INSERT INTO schema_migrations (version, name) VALUES ('0011', 'indices_upsert')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
