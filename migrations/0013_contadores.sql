-- =====================================================
-- 0013 — Contadores numa ida só ao banco
--
-- A tela de integração fazia QUATRO varreduras de contagem em billing_events a
-- cada carregamento — total, processados, com erro e sem dono. Com a tabela
-- crescendo, são quatro leituras completas para preencher quatro números.
--
-- Uma função agregadora resolve numa passagem. O ganho não é o tempo de hoje,
-- com a tabela vazia: é não ter uma tela que fica mais lenta a cada compra.
-- =====================================================

CREATE OR REPLACE FUNCTION contar_eventos_billing(p_product_id uuid DEFAULT NULL)
RETURNS TABLE (
  total bigint,
  processados bigint,
  com_erro bigint,
  sem_dono bigint,
  ultimo_em timestamptz
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    count(*)                                              AS total,
    count(*) FILTER (WHERE processed_at IS NOT NULL)      AS processados,
    count(*) FILTER (WHERE process_error IS NOT NULL)     AS com_erro,
    count(*) FILTER (WHERE routing_status <> 'routed')    AS sem_dono,
    max(received_at)                                      AS ultimo_em
  FROM billing_events
  WHERE p_product_id IS NULL OR product_id = p_product_id;
$$;

COMMENT ON FUNCTION contar_eventos_billing(uuid) IS
  'Os quatro contadores da tela de integração numa passagem só, em vez de quatro varreduras.';

REVOKE ALL ON FUNCTION contar_eventos_billing(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION contar_eventos_billing(uuid) TO service_role;

/*
 * Índices que sustentam os filtros acima.
 *
 * Parciais de propósito: a maioria dos eventos está processada e sem erro,
 * então um índice sobre a tabela inteira seria quase todo inútil. O parcial
 * indexa só as linhas que a tela procura — as poucas com problema.
 */
CREATE INDEX IF NOT EXISTS idx_billing_events_com_erro
  ON billing_events (received_at DESC) WHERE process_error IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_billing_events_nao_processados
  ON billing_events (received_at) WHERE processed_at IS NULL;

INSERT INTO schema_migrations (version, name) VALUES ('0013', 'contadores')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
