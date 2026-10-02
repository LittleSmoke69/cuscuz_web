-- =====================================================
-- 0014 — Agregados da visão geral e do faturamento
--
-- Mesma razão da 0013: a alternativa seria o painel disparar uma dúzia de
-- contagens a cada carregamento, e ficar mais lento a cada compra.
-- =====================================================

/**
 * Resumo por produto (p_product_id NULL = todos, consolidado).
 *
 * Assinantes ativos conta ASSINATURA VIVA, não conta de usuário: alguém com
 * conta e sem plano não é assinante, e misturar os dois inflaria o número.
 */
CREATE OR REPLACE FUNCTION resumo_faturamento(p_dias integer DEFAULT 30)
RETURNS TABLE (
  product_id uuid,
  product_slug text,
  product_name text,
  clientes bigint,
  assinantes_ativos bigint,
  recebido_cents bigint,
  reembolsado_cents bigint,
  pagamentos bigint,
  recusados bigint,
  ultimo_pagamento_em timestamptz
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    p.id,
    p.slug,
    p.name,
    (SELECT count(DISTINCT pa.customer_id) FROM product_accounts pa
      WHERE pa.product_id = p.id AND pa.customer_id IS NOT NULL),
    (SELECT count(*) FROM subscriptions s
      WHERE s.product_id = p.id AND s.status IN ('active','trialing')),
    COALESCE((SELECT sum(pm.amount_cents) FROM payments pm
      WHERE pm.product_id = p.id AND pm.status = 'paid' AND pm.env = 'prod'
        AND pm.paid_at >= now() - make_interval(days => p_dias)), 0),
    COALESCE((SELECT sum(pm.amount_cents) FROM payments pm
      WHERE pm.product_id = p.id AND pm.status IN ('refunded','chargedback') AND pm.env = 'prod'
        AND pm.updated_at >= now() - make_interval(days => p_dias)), 0),
    (SELECT count(*) FROM payments pm
      WHERE pm.product_id = p.id AND pm.status = 'paid' AND pm.env = 'prod'
        AND pm.paid_at >= now() - make_interval(days => p_dias)),
    (SELECT count(*) FROM payments pm
      WHERE pm.product_id = p.id AND pm.status = 'refused' AND pm.env = 'prod'
        AND pm.created_at >= now() - make_interval(days => p_dias)),
    (SELECT max(pm.paid_at) FROM payments pm
      WHERE pm.product_id = p.id AND pm.status = 'paid' AND pm.env = 'prod')
  FROM products p
  WHERE p.is_active
  ORDER BY p.sort_order;
$$;

/**
 * Recebido por dia, para o gráfico.
 *
 * `generate_series` garante uma linha por dia MESMO sem pagamento. Sem isso o
 * gráfico pularia os dias vazios e um fim de semana sem venda pareceria um
 * período mais curto — distorção que some num gráfico e engana.
 *
 * O dia é agrupado em America/Sao_Paulo. Em UTC, tudo que entra depois das 21h
 * cairia no dia seguinte.
 */
CREATE OR REPLACE FUNCTION recebido_por_dia(p_dias integer DEFAULT 30, p_product_id uuid DEFAULT NULL)
RETURNS TABLE (dia date, recebido_cents bigint, pagamentos bigint)
LANGUAGE sql
STABLE
AS $$
  WITH dias AS (
    SELECT generate_series(
      (now() AT TIME ZONE 'America/Sao_Paulo')::date - (p_dias - 1),
      (now() AT TIME ZONE 'America/Sao_Paulo')::date,
      '1 day'::interval
    )::date AS dia
  )
  SELECT
    d.dia,
    COALESCE(sum(pm.amount_cents), 0)::bigint,
    count(pm.id)::bigint
  FROM dias d
  LEFT JOIN payments pm
    ON (pm.paid_at AT TIME ZONE 'America/Sao_Paulo')::date = d.dia
   AND pm.status = 'paid' AND pm.env = 'prod'
   AND (p_product_id IS NULL OR pm.product_id = p_product_id)
  GROUP BY d.dia
  ORDER BY d.dia;
$$;

REVOKE ALL ON FUNCTION resumo_faturamento(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION recebido_por_dia(integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resumo_faturamento(integer) TO service_role;
GRANT EXECUTE ON FUNCTION recebido_por_dia(integer, uuid) TO service_role;

CREATE INDEX IF NOT EXISTS idx_payments_pagos_data
  ON payments (product_id, paid_at DESC) WHERE status = 'paid' AND env = 'prod';

INSERT INTO schema_migrations (version, name) VALUES ('0014', 'visao_geral')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
