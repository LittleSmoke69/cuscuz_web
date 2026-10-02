-- =====================================================
-- 0009 — Central de e-mail
--
-- Porte do motor do ZapTurboMax, generalizado para N produtos.
--
-- Três mudanças em relação ao original, e cada uma resolve um problema que já
-- existe lá:
--
--  1) `product` deixa de ser enum ('zapturbo' | 'gleads') e vira FK para
--     products. Entrar com um SaaS novo não exige migration.
--  2) `wrapEmailLayout` e `wrapGleadsEmailLayout` — duas funções escritas à
--     mão — viram UMA função dirigida por dados (email_brands). Era o lugar
--     onde a limitação a dois produtos estava cravada em código.
--  3) O texto dos templates sai de `system_settings` com chaves montadas por
--     concatenação (`ztm_email_<key>_subject`) e vira tabela própria, com
--     histórico de versões.
-- =====================================================

-- ---------- Marca ----------

CREATE TABLE IF NOT EXISTS email_brands (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  slug        text NOT NULL,
  name        text NOT NULL,              -- 'ZapturbomaxWeb'
  logo_url    text,
  logo_width  integer NOT NULL DEFAULT 200,
  logo_height integer NOT NULL DEFAULT 40,
  site_url    text,
  /*
   * Cores do layout. Substitui as duas funções de layout escritas à mão: com
   * elas, cada produto novo exigia uma função nova e um `if` no remetente.
   */
  tokens      jsonb NOT NULL DEFAULT '{}'::jsonb,
  from_name   text NOT NULL,
  -- Tem que viver sob um domínio verificado: mandar `From: @gleads.digital`
  -- autenticando como caixa de outro domínio quebra o alinhamento DMARC e cai
  -- em spam.
  from_email  text NOT NULL,
  reply_to    text,
  support_email text,
  footer_html text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, slug)
);

ALTER TABLE products ADD COLUMN IF NOT EXISTS default_brand_id uuid REFERENCES email_brands(id) ON DELETE SET NULL;

-- ---------- Contas SMTP ----------

CREATE TABLE IF NOT EXISTS smtp_accounts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  uuid REFERENCES products(id) ON DELETE SET NULL,  -- NULL = serve a todos
  name        text NOT NULL,
  host        text NOT NULL DEFAULT 'smtp.hostinger.com',
  port        integer NOT NULL DEFAULT 465,
  /*
   * A CAIXA REAL que autentica, nunca um alias.
   *
   * Chamada `auth_username` e não `username` de propósito: na Hostinger,
   * `suporte@` autentica e `comercial@` é alias e NÃO autentica. O schema do
   * ZapTurboMax comenta isso mas nada impede de errar; aqui o nome do campo
   * separa as duas coisas, e o cadastro testa a conexão antes de gravar.
   */
  auth_username text NOT NULL,
  password_enc  bytea,                    -- AES-256-GCM, mesma AEAD do cofre
  from_name   text,
  from_email  text NOT NULL,              -- pode ser alias da caixa
  daily_limit integer NOT NULL DEFAULT 1000,
  -- Caixa nova começa devagar: 1000 mensagens frias no primeiro dia é como se
  -- queima a reputação de um domínio.
  warmup_limit integer,
  purpose     text NOT NULL DEFAULT 'any' CHECK (purpose IN ('any','transactional','marketing')),
  is_active   boolean NOT NULL DEFAULT true,
  sent_today  integer NOT NULL DEFAULT 0,
  sent_date   date,
  consecutive_errors integer NOT NULL DEFAULT 0,
  disabled_until timestamptz,
  last_error  text,
  last_used_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_smtp_ativas ON smtp_accounts (product_id) WHERE is_active;

/**
 * Reserva uma conta para enviar. Atômico.
 *
 * Substitui o `pickAccount` em JS do ZapTurboMax, onde dois containers leem o
 * mesmo `sent_today` e escolhem a MESMA caixa — a rotação enviesa e o teto
 * diário é estourado pelo número de envios em voo.
 *
 * Aqui é reserva-depois-libera: incrementa ao escolher e devolve se o envio
 * falhar. `p_strict` falso (transacional) ignora o teto; verdadeiro
 * (marketing) respeita e devolve NULL quando tudo esgotou.
 */
CREATE OR REPLACE FUNCTION claim_smtp_account(
  p_product_id uuid,
  p_strict boolean DEFAULT true,
  p_purpose text DEFAULT 'any'
) RETURNS smtp_accounts
LANGUAGE plpgsql AS $$
DECLARE
  hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  acc  smtp_accounts;
BEGIN
  SELECT * INTO acc FROM smtp_accounts
   WHERE is_active
     AND (product_id = p_product_id OR product_id IS NULL)
     AND (disabled_until IS NULL OR disabled_until < now())
     AND (p_purpose = 'any' OR purpose IN ('any', p_purpose))
     AND (NOT p_strict OR
          (CASE WHEN sent_date = hoje THEN sent_today ELSE 0 END)
            < LEAST(daily_limit, COALESCE(warmup_limit, daily_limit)))
   ORDER BY (product_id IS NULL),  -- conta específica do produto antes da genérica
            (CASE WHEN sent_date = hoje THEN sent_today ELSE 0 END) ASC,
            last_used_at ASC NULLS FIRST
   FOR UPDATE SKIP LOCKED
   LIMIT 1;

  IF NOT FOUND THEN RETURN NULL; END IF;

  UPDATE smtp_accounts
     SET sent_today = CASE WHEN sent_date = hoje THEN sent_today + 1 ELSE 1 END,
         sent_date = hoje, last_used_at = now(), updated_at = now()
   WHERE id = acc.id RETURNING * INTO acc;
  RETURN acc;
END; $$;

/** Devolve a reserva quando o envio falha, e abre o disjuntor após 5 erros. */
CREATE OR REPLACE FUNCTION release_smtp_account(p_id uuid, p_erro text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE smtp_accounts
     SET sent_today = GREATEST(0, sent_today - 1),
         consecutive_errors = consecutive_errors + 1,
         last_error = p_erro,
         disabled_until = CASE WHEN consecutive_errors + 1 >= 5
                               THEN now() + interval '15 minutes' ELSE disabled_until END,
         updated_at = now()
   WHERE id = p_id;
END; $$;

-- ---------- Templates ----------

CREATE TABLE IF NOT EXISTS email_templates (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  uuid REFERENCES products(id) ON DELETE CASCADE,  -- NULL = padrão de todos
  key         text NOT NULL,
  name        text NOT NULL,
  description text,
  variables   text[] NOT NULL DEFAULT '{}',
  subject     text NOT NULL,
  body_html   text NOT NULL,
  use_brand_layout boolean NOT NULL DEFAULT true,
  enabled     boolean NOT NULL DEFAULT true,
  -- `password_reset` não pode ser desligado: desligá-lo tranca o cliente fora
  -- da conta sem nenhum aviso.
  toggleable  boolean NOT NULL DEFAULT true,
  trigger_desc text,
  events      text[] NOT NULL DEFAULT '{}',
  sample_vars jsonb NOT NULL DEFAULT '{}'::jsonb,
  origem      text NOT NULL DEFAULT 'padrao' CHECK (origem IN ('padrao','importado','proprio')),
  updated_by  uuid REFERENCES cuscuz_users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_email_templates
  ON email_templates (COALESCE(product_id, '00000000-0000-0000-0000-000000000000'::uuid), key);

-- Desfazer uma edição ruim sem precisar de SQL.
CREATE TABLE IF NOT EXISTS email_template_revisions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES email_templates(id) ON DELETE CASCADE,
  subject     text NOT NULL,
  body_html   text NOT NULL,
  changed_by  uuid REFERENCES cuscuz_users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_template_revisoes ON email_template_revisions (template_id, created_at DESC);

-- ---------- Campanhas por evento ----------

CREATE TABLE IF NOT EXISTS email_event_campaigns (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  brand_id    uuid REFERENCES email_brands(id) ON DELETE SET NULL,
  name        text NOT NULL,
  event_type  text NOT NULL,
  delay_minutes integer NOT NULL DEFAULT 0,
  subject     text NOT NULL,
  body_html   text NOT NULL,
  use_brand_layout boolean NOT NULL DEFAULT true,
  -- Não manda a cobrança se o cliente já pagou no meio do caminho.
  stop_if_converted boolean NOT NULL DEFAULT true,
  active      boolean NOT NULL DEFAULT false,
  created_by  uuid REFERENCES cuscuz_users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_campanhas_evento
  ON email_event_campaigns (event_type, product_id) WHERE active;

CREATE TABLE IF NOT EXISTS email_event_schedule (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES email_event_campaigns(id) ON DELETE CASCADE,
  product_id  uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  event_type  text NOT NULL,
  /*
   * Chave de "no máximo uma vez, nunca".
   *
   * É isto que dispensa as colunas `*_sent_at` que o ZapTurboMax espalha em
   * profiles (welcome_email_sent_at, free_lead_email_sent_at). O índice único
   * faz o trabalho, no banco, para toda campanha.
   */
  dedup_key   text NOT NULL,
  source_event_id uuid REFERENCES billing_events(id) ON DELETE SET NULL,
  customer_email text NOT NULL,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  due_at      timestamptz NOT NULL DEFAULT now(),
  status      text NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending','processing','sent','skipped','failed','cancelled')),
  attempts    integer NOT NULL DEFAULT 0,
  last_error  text,
  sent_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_schedule_dedup
  ON email_event_schedule (campaign_id, dedup_key);
CREATE INDEX IF NOT EXISTS idx_schedule_fila
  ON email_event_schedule (due_at) WHERE status = 'pending';

-- ---------- Registro de envios ----------

CREATE TABLE IF NOT EXISTS email_logs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  uuid REFERENCES products(id) ON DELETE SET NULL,
  brand_id    uuid REFERENCES email_brands(id) ON DELETE SET NULL,
  recipient   text NOT NULL,
  subject     text,
  template_key text,
  category    text NOT NULL DEFAULT 'transactional'
              CHECK (category IN ('transactional','marketing','test','system')),
  status      text NOT NULL DEFAULT 'queued'
              CHECK (status IN ('queued','sent','failed','suppressed','shadow','bounced','complained')),
  error       text,
  smtp_account_id uuid REFERENCES smtp_accounts(id) ON DELETE SET NULL,
  campaign_id uuid REFERENCES email_event_campaigns(id) ON DELETE SET NULL,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  -- Chamada repetida do mesmo envio não duplica a mensagem.
  dedup_key   text,
  message_id  text,
  opened_at   timestamptz,
  open_count  integer NOT NULL DEFAULT 0,
  clicked_at  timestamptz,
  click_count integer NOT NULL DEFAULT 0,
  sent_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_email_logs_dedup
  ON email_logs (COALESCE(product_id, '00000000-0000-0000-0000-000000000000'::uuid), dedup_key)
  WHERE dedup_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_email_logs_produto ON email_logs (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_logs_destinatario ON email_logs (lower(recipient), created_at DESC);

-- ---------- Supressão ----------
--
-- Nenhum dos três produtos trata bounce: endereço morto é retentado para
-- sempre e consome cota todo dia. É o vazamento de reputação invisível.

CREATE TABLE IF NOT EXISTS email_suppressions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email       text NOT NULL,
  product_id  uuid REFERENCES products(id) ON DELETE CASCADE,  -- NULL = global
  reason      text NOT NULL CHECK (reason IN
              ('hard_bounce','soft_bounce_repeat','complaint','unsubscribe','manual','invalid')),
  detail      text,
  -- Bounce temporário expira; permanente não.
  expires_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_suppressions
  ON email_suppressions (lower(email),
                         COALESCE(product_id, '00000000-0000-0000-0000-000000000000'::uuid),
                         reason);
CREATE INDEX IF NOT EXISTS idx_suppressions_email ON email_suppressions (lower(email));

-- ---------- RLS ----------

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['email_brands','smtp_accounts','email_templates',
                           'email_template_revisions','email_event_campaigns',
                           'email_event_schedule','email_logs','email_suppressions']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I_service ON %I', t, t);
    EXECUTE format(
      'CREATE POLICY %I_service ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

INSERT INTO schema_migrations (version, name) VALUES ('0009', 'email')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
