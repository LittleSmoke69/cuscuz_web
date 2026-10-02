-- =====================================================
-- 0005 — Armazém: clientes, contas por produto, planos, pagamentos, assinaturas
--
-- Três correções estruturais em relação ao que os produtos fazem hoje, e cada
-- uma resolve um problema que já existe:
--
--  1) subscriptions SEM `user_id UNIQUE`. Os três sobrescrevem a assinatura a
--     cada mudança de plano, então não existe histórico em lugar nenhum. Aqui
--     o índice único cobre só as assinaturas VIVAS; as encerradas ficam.
--  2) order_id único por (gateway, produto), não global. Global quebra assim
--     que dois produtos compartilham uma conta Cakto, e no modo de teste.
--  3) preço é do Cuscuz. billing_plans do ZapTurboMax não tem coluna de preço
--     nenhuma, então MRR não é calculável a partir dos produtos.
-- =====================================================

-- ---------- Identidade entre produtos ----------

CREATE TABLE IF NOT EXISTS customers (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  /*
   * NFKC + trim + lower, e só. Nada de remover ponto do Gmail nem dobrar
   * +alias: os produtos indexam a string literal, então joao.silva@ e
   * joaosilva@ são DUAS contas reais, com assinaturas separadas. Juntá-las
   * aqui faria "desativar conta" acertar a errada.
   */
  email_normalized text NOT NULL,
  display_name     text,
  phone            text,
  doc_number       text,
  notes            text,
  merged_into      uuid REFERENCES customers(id),   -- mesclagem é soft, nunca DELETE
  first_seen_at    timestamptz NOT NULL DEFAULT now(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_email
  ON customers (email_normalized) WHERE merged_into IS NULL;
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers (phone);

-- E-mails alternativos. O ZapTurboMax já detecta divergência entre o e-mail do
-- checkout e o do perfil (logEmailMismatchIfAny) e só loga; aqui vira dado.
CREATE TABLE IF NOT EXISTS customer_emails (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id      uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  email_normalized text NOT NULL UNIQUE,
  source           text NOT NULL,     -- gateway_payload | product_sync | manual
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS product_accounts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id       uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  customer_id      uuid REFERENCES customers(id) ON DELETE SET NULL,
  -- profiles.id DENTRO do produto. É o que volta no ?ref= (Cakto) e no s1 (Kiwify),
  -- e só tem significado dentro daquele SaaS.
  external_user_id text,
  email_raw        text NOT NULL,
  email_normalized text NOT NULL,
  full_name        text,
  phone            text,
  status_remote    text,              -- profiles.status / role, como o produto chama
  is_active        boolean,
  plan_slug        text,
  period_end       timestamptz,
  subscription_status text,
  quotas_json      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at_remote timestamptz,
  last_synced_at   timestamptz NOT NULL DEFAULT now(),
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_accounts_ext
  ON product_accounts (product_id, external_user_id) WHERE external_user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_accounts_email
  ON product_accounts (product_id, email_normalized);
CREATE INDEX IF NOT EXISTS idx_product_accounts_customer ON product_accounts (customer_id);

-- ---------- Catálogo ----------

CREATE TABLE IF NOT EXISTS plans (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  code        text NOT NULL,            -- free | pro | beta | enterprise
  name        text NOT NULL,
  /*
   * UUID do plano DENTRO do produto. Nunca tratar UUID de plano como global:
   * GLeads e ZapTurboMax seedam os MESMOS UUIDs (free = ...0001) em bancos
   * diferentes, com significados diferentes.
   */
  external_plan_id text,
  limits_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, code)
);

-- Preço com vigência: trocar o preço não pode reescrever o MRR do trimestre passado.
CREATE TABLE IF NOT EXISTS plan_prices (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id    uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  plan_code     text NOT NULL,
  interval      text NOT NULL DEFAULT 'month' CHECK (interval IN ('month','year','one_time')),
  price_cents   integer NOT NULL,
  currency      text NOT NULL DEFAULT 'BRL',
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_to   date,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, plan_code, interval, effective_from)
);

-- ---------- Pagamentos ----------

CREATE TABLE IF NOT EXISTS payments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id        uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  gateway_id        uuid REFERENCES gateways(id) ON DELETE SET NULL,
  customer_id       uuid REFERENCES customers(id) ON DELETE SET NULL,
  external_order_id text NOT NULL,
  env               text NOT NULL DEFAULT 'prod' CHECK (env IN ('prod','test')),
  status            text NOT NULL,     -- paid|refused|scheduled|refunded|chargedback
  amount_cents      integer,
  currency          text NOT NULL DEFAULT 'BRL',
  plan_code         text,
  offer_name        text,
  ref_id            text,
  payment_method    text,
  paid_at           timestamptz,
  refunded_at       timestamptz,
  chargedback_at    timestamptz,
  source_event_id   uuid REFERENCES billing_events(id) ON DELETE SET NULL,
  details_json      jsonb NOT NULL DEFAULT '{}'::jsonb,
  source            text NOT NULL DEFAULT 'gateway',  -- gateway | product_sync
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_order
  ON payments (gateway_id, product_id, env, external_order_id);
CREATE INDEX IF NOT EXISTS idx_payments_customer ON payments (customer_id, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_pagos
  ON payments (paid_at DESC) WHERE status = 'paid';
CREATE INDEX IF NOT EXISTS idx_payments_produto ON payments (product_id, paid_at DESC);

-- ---------- Assinaturas, com histórico ----------

CREATE TABLE IF NOT EXISTS subscriptions (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id           uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  customer_id          uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  plan_code            text,
  gateway_id           uuid REFERENCES gateways(id) ON DELETE SET NULL,
  external_sub_id      text,
  status               text NOT NULL CHECK (status IN
                         ('trialing','active','past_due','canceled','expired','refunded','chargedback')),
  started_at           timestamptz NOT NULL,
  current_period_start timestamptz,
  current_period_end   timestamptz,
  next_payment_date    timestamptz,
  ended_at             timestamptz,
  cancel_reason        text,
  last_order_id        text,
  source               text NOT NULL DEFAULT 'gateway',  -- gateway | admin_grant | derived
  -- 'derived' = reconstruída a partir de pagamentos no backfill, não observada.
  -- Relatório de churn anterior ao Cuscuz tem que vir rotulado como estimativa.
  confidence           text NOT NULL DEFAULT 'exact' CHECK (confidence IN ('exact','derived')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

-- ★ A correção do `user_id UNIQUE`: uma assinatura VIVA por (produto, cliente),
--   histórico ilimitado de encerradas.
CREATE UNIQUE INDEX IF NOT EXISTS uq_subscriptions_viva
  ON subscriptions (product_id, customer_id)
  WHERE status IN ('trialing','active','past_due');

CREATE INDEX IF NOT EXISTS idx_subscriptions_customer
  ON subscriptions (customer_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscriptions_vencendo
  ON subscriptions (current_period_end) WHERE status IN ('active','past_due');

-- Uma linha por período pago. É daqui que sai MRR e churn de verdade.
CREATE TABLE IF NOT EXISTS subscription_periods (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  period_start    timestamptz NOT NULL,
  period_end      timestamptz NOT NULL,
  payment_id      uuid REFERENCES payments(id) ON DELETE SET NULL,
  amount_cents    integer,
  kind            text NOT NULL CHECK (kind IN ('initial','renewal','grant','adjustment')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subscription_id, period_start)
);

-- ---------- Sincronização ----------

CREATE TABLE IF NOT EXISTS sync_cursors (
  product_id   uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  resource     text NOT NULL,          -- billing_events | users | payments | subscriptions
  cursor       text,
  watermark_at timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, resource)
);

CREATE TABLE IF NOT EXISTS sync_runs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id   uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  resource     text NOT NULL,
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  pages        integer NOT NULL DEFAULT 0,
  rows_seen    integer NOT NULL DEFAULT 0,
  rows_written integer NOT NULL DEFAULT 0,
  error        text
);

CREATE INDEX IF NOT EXISTS idx_sync_runs_produto
  ON sync_runs (product_id, started_at DESC);

-- Divergências entre o Cuscuz e a verdade do produto. Auto-correção é
-- deliberadamente estreita: o resto abre linha aqui e aparece no painel. Um
-- reconciliador que conserta tudo sozinho amplifica o próprio bug para a base
-- inteira.
CREATE TABLE IF NOT EXISTS drift_findings (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id   uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  customer_id  uuid REFERENCES customers(id) ON DELETE SET NULL,
  kind         text NOT NULL,
  severity     text NOT NULL DEFAULT 'warn' CHECK (severity IN ('info','warn','critical')),
  cuscuz_json  jsonb,
  product_json jsonb,
  resolution   text NOT NULL DEFAULT 'open',
  fingerprint  text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  resolved_at  timestamptz,
  UNIQUE (product_id, fingerprint)
);

-- Snapshot diário. Começa a valer no dia em que o cron rodar pela primeira
-- vez: antes disso não existe número correto a recuperar, porque os produtos
-- sobrescrevem a assinatura. O painel mostra "sem dados", nunca estima.
CREATE TABLE IF NOT EXISTS metric_snapshots (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id         uuid REFERENCES products(id) ON DELETE CASCADE,  -- NULL = consolidado
  snapshot_date      date NOT NULL,
  active_subscribers integer NOT NULL DEFAULT 0,
  mrr_cents          bigint  NOT NULL DEFAULT 0,
  new_signups        integer NOT NULL DEFAULT 0,
  churned            integer NOT NULL DEFAULT 0,
  paid_cents_30d     bigint  NOT NULL DEFAULT 0,
  refunded_cents_30d bigint  NOT NULL DEFAULT 0,
  detail_json        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_metric_snapshots
  ON metric_snapshots (COALESCE(product_id, '00000000-0000-0000-0000-000000000000'::uuid), snapshot_date);

ALTER TABLE billing_events ADD CONSTRAINT billing_events_customer_fk
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customers','customer_emails','product_accounts','plans','plan_prices',
                           'payments','subscriptions','subscription_periods','sync_cursors',
                           'sync_runs','drift_findings','metric_snapshots']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I_service ON %I', t, t);
    EXECUTE format(
      'CREATE POLICY %I_service ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

INSERT INTO schema_migrations (version, name) VALUES ('0005', 'warehouse')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
