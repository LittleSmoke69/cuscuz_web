-- =====================================================
-- 0007 — Um webhook por gateway, não um por produto
--
-- Correção de desenho. A 0004 criava um endereço por (gateway, produto), com
-- token gerado no painel. Está errado para esta operação: a conta da Cakto é
-- uma só, e cadastrar N endereços diferentes lá é trabalho manual que só
-- existe por causa da modelagem.
--
-- Agora é UM endereço por gateway, com o token vindo da configuração
-- (CAKTO_WEBHOOK_TOKEN / KIWIFY_WEBHOOK_TOKEN), igual ao que o GLeads já faz.
-- A URL não é "gerada": ela já existe e o painel só a exibe para copiar.
--
-- O produto passa a ser resolvido PELO PAYLOAD. É o que eu havia evitado — e a
-- objeção continua válida: não dá para autenticar antes de saber o produto.
-- O que muda é que, com token único por gateway, a autenticação não depende
-- mais de saber o produto: autentica-se primeiro, com o token do gateway, e só
-- depois se descobre a quem o evento pertence. A ordem fica correta.
-- =====================================================

-- A tabela de endpoints por produto perde a razão de existir. O token agora é
-- do gateway e vem da configuração.
--
-- A v_matriz_saas da 0006 lê gateway_endpoints, então sai antes e volta logo
-- abaixo sem ela — sem isso o DROP TABLE recusa por dependência.
DROP VIEW IF EXISTS v_matriz_saas;
DROP TABLE IF EXISTS gateway_endpoints;

/*
 * Mesma view da 0006, com `endpoints` no desenho novo: o endereço é um por
 * gateway e vale para todos os produtos, então cada gateway aparece em todo
 * produto, com o que aquele produto já recebeu por ele. `token_hint` fica
 * vazio — o token mora na configuração (CAKTO_WEBHOOK_TOKEN etc.), não no banco.
 */
CREATE OR REPLACE VIEW v_matriz_saas AS
SELECT
  p.id,
  p.slug,
  p.name,
  p.base_url,
  p.is_active,
  p.sort_order,
  p.contract_version,
  p.capabilities_json,
  p.architecture_json,
  p.delivery_mode,
  p.expiry_semantics,
  p.period_rule_json,
  COALESCE((
    SELECT jsonb_object_agg(g.slug, jsonb_build_object(
             'token_hint', '',
             'total_events', (SELECT count(*) FROM billing_events be
                               WHERE be.product_id = p.id AND be.gateway_id = g.id),
             'last_event_at', (SELECT max(be.received_at) FROM billing_events be
                                WHERE be.product_id = p.id AND be.gateway_id = g.id)))
    FROM gateways g
  ), '{}'::jsonb) AS endpoints,
  (SELECT jsonb_build_object('ok', h.ok, 'latency_ms', h.latency_ms,
                             'checked_at', h.checked_at, 'error', h.error,
                             'reported', h.reported)
     FROM product_health_checks h
    WHERE h.product_id = p.id
    ORDER BY h.checked_at DESC LIMIT 1) AS ultima_saude,
  (SELECT count(*) FROM product_accounts pa WHERE pa.product_id = p.id)   AS contas,
  (SELECT count(*) FROM billing_events be WHERE be.product_id = p.id)     AS eventos,
  (SELECT count(*) FROM payments pm
    WHERE pm.product_id = p.id AND pm.status = 'paid' AND pm.env = 'prod') AS pagamentos_pagos,
  (SELECT COALESCE(sum(pm.amount_cents), 0) FROM payments pm
    WHERE pm.product_id = p.id AND pm.status = 'paid' AND pm.env = 'prod'
      AND pm.paid_at >= now() - interval '30 days')                        AS receita_30d_cents,
  (SELECT max(sr.finished_at) FROM sync_runs sr WHERE sr.product_id = p.id) AS ultima_sync
FROM products p;

COMMENT ON VIEW v_matriz_saas IS
  'Uma linha por produto: o que ele declara, o que foi descoberto e quanto já foi espelhado. Base da tela /painel/matriz.';

/*
 * Evento sem dono não é descartado.
 *
 * Uma oferta nova criada no painel da Cakty numa sexta à noite chega sem
 * mapeamento. Descartar seria perder dinheiro em silêncio; adivinhar seria
 * pior. Ele fica gravado com product_id NULL e aparece na tela de integração
 * para ser atribuído — e a atribuição ensina o mapa para as próximas.
 */
ALTER TABLE billing_events ALTER COLUMN product_id DROP NOT NULL;

ALTER TABLE billing_events
  ADD COLUMN IF NOT EXISTS routing_status text NOT NULL DEFAULT 'routed'
    CHECK (routing_status IN ('routed', 'unrouted', 'ambiguous')),
  ADD COLUMN IF NOT EXISTS routing_reason text;

COMMENT ON COLUMN billing_events.routing_status IS
  'routed = produto identificado; unrouted = nenhuma regra casou; ambiguous = mais de um produto possível. Os dois últimos aparecem na tela de integração para atribuição manual.';

-- Os índices únicos incluíam product_id, que agora pode ser NULL — e em
-- Postgres NULL nunca é igual a NULL, então o dedup deixaria de funcionar para
-- evento sem dono. Refeitos com COALESCE para um UUID sentinela.
DROP INDEX IF EXISTS uq_billing_events_order;
DROP INDEX IF EXISTS uq_billing_events_body;

CREATE UNIQUE INDEX uq_billing_events_order
  ON billing_events (gateway_id,
                     COALESCE(product_id, '00000000-0000-0000-0000-000000000000'::uuid),
                     env, event_type, external_order_id)
  WHERE external_order_id IS NOT NULL AND external_order_id <> '';

CREATE UNIQUE INDEX uq_billing_events_body
  ON billing_events (gateway_id,
                     COALESCE(product_id, '00000000-0000-0000-0000-000000000000'::uuid),
                     env, raw_body_sha256)
  WHERE external_order_id IS NULL OR external_order_id = '';

CREATE INDEX IF NOT EXISTS idx_billing_events_sem_dono
  ON billing_events (received_at DESC) WHERE routing_status <> 'routed';

/*
 * Mapa oferta → produto. É o que resolve o roteamento.
 *
 * `offers` já existia (0005) com external_offer_id e product_id; aqui ele
 * ganha o índice que o torna consultável por (gateway, oferta) e o campo que
 * registra como a linha nasceu — manual ou aprendida de uma atribuição.
 */
-- Nenhuma migration anterior cria `offers` (a 0005 não a tem, apesar do
-- comentário acima). Criada aqui com as colunas que o código lê e grava; IF NOT
-- EXISTS para não brigar com um banco onde ela já exista por fora.
CREATE TABLE IF NOT EXISTS offers (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gateway_id        uuid NOT NULL REFERENCES gateways(id) ON DELETE RESTRICT,
  -- NULL = oferta vista mas ainda sem produto atribuído.
  product_id        uuid REFERENCES products(id) ON DELETE SET NULL,
  external_offer_id text,
  created_at        timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE offers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS offers_service ON offers;
CREATE POLICY offers_service ON offers FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE offers
  ADD COLUMN IF NOT EXISTS origem text NOT NULL DEFAULT 'manual'
    CHECK (origem IN ('manual', 'aprendida')),
  ADD COLUMN IF NOT EXISTS primeiro_evento_em timestamptz,
  ADD COLUMN IF NOT EXISTS ultimo_evento_em timestamptz,
  ADD COLUMN IF NOT EXISTS total_eventos bigint NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS uq_offers_gateway_externa
  ON offers (gateway_id, external_offer_id) WHERE external_offer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_offers_produto ON offers (product_id);

/** Contabiliza o uso de uma oferta. Atômico. */
CREATE OR REPLACE FUNCTION bump_offer(p_id uuid)
RETURNS void LANGUAGE sql AS $$
  UPDATE offers
     SET total_eventos = total_eventos + 1,
         ultimo_evento_em = now(),
         primeiro_evento_em = COALESCE(primeiro_evento_em, now())
   WHERE id = p_id;
$$;

INSERT INTO schema_migrations (version, name) VALUES ('0007', 'webhook_unico')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
