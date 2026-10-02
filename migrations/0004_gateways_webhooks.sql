-- =====================================================
-- 0004 — Gateways, endpoints de webhook e eventos brutos
--
-- O Cuscuz passa a ser o endereço único da Cakto/Kiwify. Um endpoint por
-- (gateway, produto): é a linha que a URL cadastrada no painel do gateway
-- aponta, e é ela que diz para qual SaaS o evento pertence.
-- =====================================================

CREATE TABLE IF NOT EXISTS gateways (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        text NOT NULL UNIQUE,          -- cakto | kiwify | (futuros)
  name        text NOT NULL,
  -- Como o gateway autentica a chamada:
  --   shared_token      — token na querystring ou header (Cakto)
  --   hmac_sha1_query   — HMAC-SHA1 do corpo CRU em ?signature= (Kiwify)
  auth_scheme text NOT NULL CHECK (auth_scheme IN ('shared_token', 'hmac_sha1_query')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gateway_endpoints (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gateway_id uuid NOT NULL REFERENCES gateways(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,

  /*
   * O token NÃO fica aqui — fica cifrado em vault_app.product_credentials,
   * tipo 'gateway_webhook_token'. Aqui ficam só o hash (para achar o endpoint
   * e conferir em tempo constante) e um fim visível para a UI.
   *
   * A Kiwify assina o corpo com HMAC, então o valor em claro precisa existir
   * do lado do servidor — daí o cofre, e não só o hash.
   *
   * Consequência de desenho: a URL completa, com token, aparece UMA vez, na
   * criação ou na rotação. Depois a tela mostra '…a3f1'. É o oposto do que o
   * GLeads faz hoje, onde GET /api/admin/webhook devolve o CAKTO_WEBHOOK_TOKEN
   * no corpo para qualquer dono_banca — que é justamente o token com que se
   * forja uma compra aprovada.
   */
  token_sha256 text NOT NULL UNIQUE,
  token_hint   text NOT NULL,

  is_active    boolean NOT NULL DEFAULT true,
  last_event_at timestamptz,
  total_events  bigint NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  rotated_at   timestamptz,

  UNIQUE (gateway_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_gateway_endpoints_token
  ON gateway_endpoints (token_sha256) WHERE is_active;

-- ---------- Eventos brutos ----------

CREATE TABLE IF NOT EXISTS billing_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gateway_id  uuid NOT NULL REFERENCES gateways(id) ON DELETE RESTRICT,
  product_id  uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,

  /*
   * Coluna, não prefixo no order_id.
   * O GLeads prefixa 'test:' e depois precisa de slice(5) em toda leitura; o
   * modo de teste vira pegadinha em vez de dado.
   */
  env         text NOT NULL DEFAULT 'prod' CHECK (env IN ('prod', 'test')),

  -- ─── Bruto, gravado ANTES do 200 ───
  raw_body        text  NOT NULL,
  raw_body_sha256 text  NOT NULL,
  raw_headers     jsonb NOT NULL DEFAULT '{}'::jsonb,
  raw_query       jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at     timestamptz NOT NULL DEFAULT now(),
  -- direct  — o gateway chamou o Cuscuz
  -- shadow  — o produto reencaminhou uma cópia (período de sombra)
  -- pull    — puxado da API interna do produto (ex.: GLeads webhook-events)
  ingest_source   text NOT NULL DEFAULT 'direct'
                  CHECK (ingest_source IN ('direct', 'shadow', 'pull', 'manual')),
  -- id do evento no produto de origem, quando veio por pull
  external_event_id text,

  -- ─── Normalizado (preenchido depois, em after()) ───
  event_type        text,
  external_order_id text,
  external_offer_id text,
  ref_id            text,
  customer_email    text,
  customer_name     text,
  customer_phone    text,
  amount_cents      integer,
  currency          text DEFAULT 'BRL',
  payment_method    text,
  paid_at           timestamptz,
  normalized_json   jsonb,
  customer_id       uuid,

  processed_at     timestamptz,
  process_error    text,
  process_attempts integer NOT NULL DEFAULT 0
);

-- Idempotência principal, espelhando o índice que ZTM e GLeads já usam.
CREATE UNIQUE INDEX IF NOT EXISTS uq_billing_events_order
  ON billing_events (gateway_id, product_id, env, event_type, external_order_id)
  WHERE external_order_id IS NOT NULL AND external_order_id <> '';

-- Rede de segurança para evento sem pedido (checkout_abandonment, payload inválido).
CREATE UNIQUE INDEX IF NOT EXISTS uq_billing_events_body
  ON billing_events (gateway_id, product_id, env, raw_body_sha256)
  WHERE external_order_id IS NULL OR external_order_id = '';

-- Puxar duas vezes a mesma página da API do produto não pode duplicar nada.
CREATE UNIQUE INDEX IF NOT EXISTS uq_billing_events_external
  ON billing_events (product_id, external_event_id)
  WHERE external_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_billing_events_received
  ON billing_events (received_at DESC);
CREATE INDEX IF NOT EXISTS idx_billing_events_pendentes
  ON billing_events (received_at) WHERE processed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_billing_events_produto
  ON billing_events (product_id, received_at DESC);

/** Marca uso do endpoint. Atômico: dois eventos simultâneos contam dois. */
CREATE OR REPLACE FUNCTION bump_gateway_endpoint(p_id uuid)
RETURNS void LANGUAGE sql AS $$
  UPDATE gateway_endpoints
     SET last_event_at = now(), total_events = total_events + 1
   WHERE id = p_id;
$$;

ALTER TABLE gateways          ENABLE ROW LEVEL SECURITY;
ALTER TABLE gateway_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_events    ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['gateways','gateway_endpoints','billing_events']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_service ON %I', t, t);
    EXECUTE format(
      'CREATE POLICY %I_service ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

INSERT INTO gateways (slug, name, auth_scheme) VALUES
  ('cakto',  'Cakto',  'shared_token'),
  ('kiwify', 'Kiwify', 'hmac_sha1_query')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO schema_migrations (version, name) VALUES ('0004', 'gateways_webhooks')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
