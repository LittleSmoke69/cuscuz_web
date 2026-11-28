-- =====================================================
-- 0029 — Produto hospedado no Cuscuz + WaDefender
--
-- Até aqui o Cuscuz só REGISTRAVA a compra e entregava ao produto, que criava
-- a conta e decidia o acesso (ver lib/ingest/entregar-ao-produto.ts). Isso
-- pressupõe que todo produto tem backend próprio.
--
-- O WaDefender não tem: é um app desktop (Windows/Mac) que mede a saúde de
-- uma conta de WhatsApp. Em vez de subir um backend só para guardar login e
-- validade, o próprio Cuscuz vira o dono da conta desse produto:
--
--   products.hosted = true          o Cuscuz guarda conta, senha e validade
--   delivery_mode   = 'hosted'      a compra cria/estende a conta AQUI, sem HTTP
--
-- O app fala com /api/desktop/v1/<slug>/{login,me,logout,senha}. A resposta
-- traz uma licença assinada em Ed25519 (chave privada no cofre, chave pública
-- embutida no app): o app confere a assinatura e só aceita validade que o
-- Cuscuz assinou — o oposto do WaDefender original, cuja "licença" era um
-- base64 sem assinatura que qualquer um forjava.
--
-- Nada aqui liga a entrega: `delivery_mode` nasce 'off', como todo produto.
-- Ligar é Produtos > WaDefender > Entrega > "hospedado no Cuscuz".
-- =====================================================

BEGIN;

-- ---------- products: modo hospedado ----------

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS hosted boolean NOT NULL DEFAULT false,
  /*
   * Parâmetros do produto hospedado:
   *   max_devices        quantos PCs logados ao mesmo tempo (o mais antigo cai)
   *   license_ttl_hours  quanto tempo o app roda offline com a última licença
   */
  ADD COLUMN IF NOT EXISTS hosted_config_json jsonb NOT NULL
    DEFAULT '{"max_devices":1,"license_ttl_hours":72}'::jsonb;

COMMENT ON COLUMN products.hosted IS
  'true = o Cuscuz é o backend de contas deste produto (sem base_url de verdade). Crons de conector o ignoram.';

-- O CHECK inline da 0002 não tem nome explícito: derruba por definição.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'products'::regclass AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%delivery_mode%'
  LOOP
    EXECUTE format('ALTER TABLE products DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE products
  ADD CONSTRAINT products_delivery_mode_check
    CHECK (delivery_mode IN ('off', 'shadow', 'replay_raw', 'apply', 'hosted')),
  -- Produto com backend não pode cair no modo hospedado (criaria uma segunda
  -- conta, aqui, que o produto nunca veria) e vice-versa.
  ADD CONSTRAINT products_hosted_mode_check
    CHECK ((hosted AND delivery_mode IN ('off', 'shadow', 'hosted'))
        OR (NOT hosted AND delivery_mode <> 'hosted'));

-- ---------- Contas hospedadas ----------

CREATE TABLE IF NOT EXISTS hosted_accounts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id       uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  customer_id      uuid REFERENCES customers(id) ON DELETE SET NULL,
  email_normalized text NOT NULL,
  full_name        text,
  password_hash    text NOT NULL,
  -- A senha inicial vai por e-mail; o app obriga a troca no primeiro login.
  must_change_password boolean NOT NULL DEFAULT true,
  -- Liga/desliga manual ou por reembolso. Independe da validade.
  is_active        boolean NOT NULL DEFAULT true,
  deactivated_reason text,
  -- Até quando o acesso vale. NULL = nunca pagou (conta criada sem período).
  access_until     timestamptz,
  plan_code        text,
  created_via      text NOT NULL DEFAULT 'purchase' CHECK (created_via IN ('purchase', 'admin')),
  last_login_at    timestamptz,
  password_changed_at timestamptz,
  -- "Esqueci a senha": código de 6 dígitos por e-mail (só o SHA-256 fica aqui).
  reset_code_hash       text,
  reset_code_expires_at timestamptz,
  reset_attempts        integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, email_normalized)
);

CREATE INDEX IF NOT EXISTS idx_hosted_accounts_customer ON hosted_accounts (customer_id);
CREATE INDEX IF NOT EXISTS idx_hosted_accounts_vencendo
  ON hosted_accounts (product_id, access_until) WHERE is_active;

/*
 * Um período concedido por evento de pagamento.
 *
 * UNIQUE(billing_event_id) é a idempotência: o cron reprocessa evento que
 * falhou no e-mail, e sem isto cada passada somaria mais 30 dias.
 */
CREATE TABLE IF NOT EXISTS hosted_access_grants (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id       uuid NOT NULL REFERENCES hosted_accounts(id) ON DELETE CASCADE,
  billing_event_id uuid UNIQUE REFERENCES billing_events(id) ON DELETE SET NULL,
  kind             text NOT NULL CHECK (kind IN ('purchase', 'renewal', 'admin', 'revoke')),
  days             integer NOT NULL DEFAULT 0,
  access_before    timestamptz,
  access_after     timestamptz,
  note             text,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hosted_grants_account ON hosted_access_grants (account_id, created_at DESC);

/*
 * Sessões do app. O token é opaco (32 bytes aleatórios) e só o SHA-256 dele
 * fica aqui — vazar esta tabela não entrega sessão nenhuma.
 *
 * Não é JWT de propósito: o JWT_SECRET é o do painel, e um token de cliente
 * assinado com ele seria um bilhete a um erro de distância do /painel.
 */
CREATE TABLE IF NOT EXISTS hosted_sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    uuid NOT NULL REFERENCES hosted_accounts(id) ON DELETE CASCADE,
  token_hash    text NOT NULL UNIQUE,
  device_id     text NOT NULL,
  device_name   text,
  app_version   text,
  ip            text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  revoke_reason text
);

CREATE INDEX IF NOT EXISTS idx_hosted_sessions_vivas
  ON hosted_sessions (account_id, created_at) WHERE revoked_at IS NULL;

ALTER TABLE hosted_accounts      ENABLE ROW LEVEL SECURITY;
ALTER TABLE hosted_access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE hosted_sessions      ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hosted_accounts','hosted_access_grants','hosted_sessions']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_service ON %I', t, t);
    EXECUTE format(
      'CREATE POLICY %I_service ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

/*
 * Concede dias de acesso de forma atômica e idempotente.
 *
 * Renovação soma a partir do que ainda resta (quem renova antes do fim não
 * perde os dias que já pagou); conta vencida recomeça de agora. Devolve o
 * novo `access_until`, ou NULL quando o evento já tinha sido aplicado.
 */
CREATE OR REPLACE FUNCTION hosted_conceder_acesso(
  p_account_id uuid,
  p_billing_event_id uuid,
  p_kind text,
  p_days integer,
  p_plan_code text DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS timestamptz
LANGUAGE plpgsql AS $$
DECLARE
  v_antes  timestamptz;
  v_depois timestamptz;
  v_grant  uuid;
BEGIN
  SELECT access_until INTO v_antes FROM hosted_accounts WHERE id = p_account_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'conta hospedada % não existe', p_account_id;
  END IF;

  v_depois := GREATEST(COALESCE(v_antes, now()), now()) + make_interval(days => p_days);

  INSERT INTO hosted_access_grants (account_id, billing_event_id, kind, days, access_before, access_after, note)
  VALUES (p_account_id, p_billing_event_id, p_kind, p_days, v_antes, v_depois, p_note)
  ON CONFLICT (billing_event_id) DO NOTHING
  RETURNING id INTO v_grant;

  IF v_grant IS NULL THEN
    RETURN NULL;  -- evento já aplicado
  END IF;

  UPDATE hosted_accounts
     SET access_until = v_depois,
         plan_code = COALESCE(p_plan_code, plan_code),
         is_active = true,
         deactivated_reason = NULL,
         updated_at = now()
   WHERE id = p_account_id;

  RETURN v_depois;
END; $$;

REVOKE ALL ON FUNCTION hosted_conceder_acesso(uuid, uuid, text, integer, text, text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION hosted_conceder_acesso(uuid, uuid, text, integer, text, text) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION hosted_conceder_acesso(uuid, uuid, text, integer, text, text) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION hosted_conceder_acesso(uuid, uuid, text, integer, text, text) TO service_role;
  END IF;
END $$;

-- ---------- WaDefender ----------
/*
 * base_url é a página do produto (vai no {{Url}} dos e-mails, como link de
 * download). PROVISÓRIA — ajustar em Produtos > Editar antes de vender.
 */
INSERT INTO products (slug, name, base_url, contract_version, expiry_semantics,
                      period_rule_json, delivery_mode, email_mode, sort_order,
                      brand_primary_color, brand_accent, external_user_id_format,
                      hosted, hosted_config_json)
VALUES
  ('wadefender', 'WaDefender', 'https://wadefender.com.br', 0, 'computed',
   '{"default_days":30,"by_interval":{"month":30,"year":365}}'::jsonb, 'off', 'off', 9,
   '#2563EB', '#1D4ED8', 'any',
   true, '{"max_devices":1,"license_ttl_hours":72}'::jsonb)
ON CONFLICT (slug) DO NOTHING;

UPDATE products SET architecture_json = jsonb_build_object(
  'gateways',    jsonb_build_array('cakto', 'kiwify'),
  'email',       'cuscuz',
  'cron',        'none',
  'auth',        'hospedado no Cuscuz: bcrypt + sessão opaca revogável + licença Ed25519',
  'banco',       'o do próprio Cuscuz (hosted_accounts)',
  'desktop',     true,
  'observacoes', jsonb_build_array(
                   'sem backend: o Cuscuz guarda conta, senha e validade',
                   'app chama /api/desktop/v1/wadefender/{login,me,logout,senha}',
                   'precisa do segredo DESKTOP_LICENSE_PRIVATE_KEY no cofre antes de ligar',
                   'ofertas precisam estar mapeadas em Integração > Ofertas')
) WHERE slug = 'wadefender' AND architecture_json = '{}'::jsonb;

SELECT provisionar_produto(id, '{"headerBg":"#0B1B3F","pageBg":"#f3f6fb","cardBorder":"#dbe3f0","text":"#0B1B3F","textMuted":"#5b6b85"}'::jsonb)
  FROM products WHERE slug = 'wadefender';

-- Boas-vindas com a senha gerada para ESTE cliente (vem da entrega, {{Senha}}).
UPDATE email_templates t
   SET variables   = ARRAY['{{Nome}}', '{{Email}}', '{{Senha}}', '{{Url}}'],
       sample_vars = '{"Nome": "Usuário de Teste", "Email": "usuario@exemplo.com", "Senha": "Ab3dEf6hJk"}'::jsonb,
       subject     = 'Seu acesso ao {{Marca}} chegou',
       body_html   = '
<h1 style="font-size:20px;color:#0B1B3F;margin:0 0 12px;">Bem-vindo ao {{Marca}}, {{Nome}}!</h1>
<p style="font-size:14px;color:#5b6b85;margin:0 0 24px;line-height:1.6;">
  Sua compra foi aprovada. O {{Marca}} analisa a sua conta de WhatsApp e mostra,
  ponto a ponto, o que deixa o número forte ou em risco de bloqueio — e o que
  fazer para melhorar antes de começar a disparar.
</p>
<div style="background:#eef4ff;border:1px solid #2563EB;border-radius:12px;padding:18px 22px;margin:0 0 24px;">
  <p style="font-size:14px;color:#0B1B3F;margin:0 0 8px;"><strong>Login:</strong> {{Email}}</p>
  <p style="font-size:14px;color:#0B1B3F;margin:0;"><strong>Senha inicial:</strong> {{Senha}}</p>
</div>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{Url}}" style="display:inline-block;background:#2563EB;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Baixar o {{Marca}}</a>
</div>
<p style="font-size:12px;color:#5b6b85;margin:0;line-height:1.6;">
  O aplicativo pede para trocar a senha no primeiro acesso. Ele funciona em um
  computador por vez: entrar em outro desconecta o anterior.
</p>',
       description = 'Enviado quando a compra cria a conta do WaDefender, com a senha inicial gerada para o cliente.',
       updated_at  = now()
  FROM products p
 WHERE p.id = t.product_id AND p.slug = 'wadefender' AND t.key = 'welcome';

INSERT INTO schema_migrations (version, name) VALUES ('0029', 'produto_hospedado_wadefender')
ON CONFLICT (version) DO NOTHING;

COMMIT;

NOTIFY pgrst, 'reload schema';
