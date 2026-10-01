-- =====================================================
-- 0002 — Registro de produtos
--
-- É a espinha do painel: cadastrar o 4º SaaS tem que ser um INSERT aqui, não
-- um deploy. Nenhum lugar do código pode conter `if (product === 'gleads')`.
-- =====================================================

CREATE TABLE IF NOT EXISTS products (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug               text NOT NULL UNIQUE,     -- 'zapturbomax' | 'gleads' | 'zapflows'
  name               text NOT NULL,
  base_url           text NOT NULL,            -- https://gleads.digital
  -- Modelo do link profundo para o admin do próprio produto, usado no que é
  -- stateful demais para o Cuscuz reimplementar (flows, maturador, QR da
  -- Evolution). Placeholders: {base}, {external_user_id}, {tab}.
  admin_url_template text,

  -- Leitura direta da fase 1: papel Postgres restrito + views cuscuz.v_*.
  -- A senha NÃO fica aqui; fica cifrada em vault_app.product_credentials.
  db_host     text,
  db_port     integer NOT NULL DEFAULT 5432,
  db_name     text,
  db_user     text NOT NULL DEFAULT 'cuscuz_reader',
  db_ssl_mode text NOT NULL DEFAULT 'require',

  -- Marca, para o painel e para o layout dos e-mails.
  brand_primary_color text,
  brand_accent        text,
  brand_logo_url      text,

  -- 0 = só leitura pelas views; 1 = conector HTTP implementado.
  contract_version  integer NOT NULL DEFAULT 0,

  /*
   * O que este produto sabe fazer, declarado pelo próprio produto no /health.
   *
   * Não é enfeite: o ZapFlows não tem NENHUM caminho de escrita em
   * user_settings (as colunas são puro default de DDL e só max_instances é
   * lido), então 'account.adjust_quota' genuinamente não existe lá. A UI
   * desabilita o botão a partir deste array e a API recusa com 409. Nunca
   * presumir paridade entre os produtos.
   */
  capabilities_json jsonb NOT NULL DEFAULT '[]'::jsonb,

  /*
   * Como o produto trata vencimento de assinatura.
   *   'materialized' — existe job que escreve status='expired' (ZapTurboMax).
   *   'computed'     — só calculado na leitura (GLeads: classifySubscription(),
   *                    e o produto não tem cron nenhum).
   * Sem isto, a reconciliação apontaria como divergência toda assinatura
   * vencida do GLeads que ainda consta 'active' — ruído infinito e falso.
   */
  expiry_semantics text NOT NULL DEFAULT 'computed'
                   CHECK (expiry_semantics IN ('materialized', 'computed')),

  /*
   * Regra de período que o produto JÁ usa hoje, para o Cuscuz calcular igual.
   *   ZapTurboMax: {"default_days":30}
   *   GLeads:      {"default_days":365,"by_interval":{"month":30,"year":365}}
   * Divergir disso é fonte silenciosa de drift em current_period_end.
   */
  period_rule_json jsonb NOT NULL DEFAULT '{"default_days":30}'::jsonb,

  /*
   * Chave de corte do webhook, uma coluna por produto:
   *   'off'        — o Cuscuz não recebe nada deste produto
   *   'shadow'     — recebe cópia, calcula tudo, mas NÃO entrega (outbox suppressed)
   *   'replay_raw' — reenvia o corpo bruto original para a rota que o produto já tem
   *   'apply'      — chama /v1/billing/apply com o payload normalizado
   * Voltar de 'replay_raw' para 'shadow' é o rollback, e é um UPDATE.
   */
  delivery_mode text NOT NULL DEFAULT 'off'
                CHECK (delivery_mode IN ('off', 'shadow', 'replay_raw', 'apply')),

  is_active  boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_active
  ON products (sort_order) WHERE is_active;

COMMENT ON TABLE products IS
  'Um SaaS gerido pela agência. Entrar com um produto novo = INSERT aqui + credenciais no cofre + implementar o contrato no produto.';

-- ---------- Saúde ----------

CREATE TABLE IF NOT EXISTS product_health_checks (
  id         bigserial PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  checked_at timestamptz NOT NULL DEFAULT now(),
  ok         boolean NOT NULL,
  latency_ms integer,
  http_status integer,
  contract_version integer,
  -- O que o produto respondeu sobre o próprio schema. É a resposta para "nenhum
  -- produto tem registro de migrations, então o Cuscuz não sabe o que há lá":
  -- em vez de presumir, ele pergunta — e abre alerta quando a resposta muda.
  reported   jsonb,
  error      text
);

CREATE INDEX IF NOT EXISTS idx_health_product
  ON product_health_checks (product_id, checked_at DESC);

ALTER TABLE products              ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_health_checks ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['products','product_health_checks']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_service ON %I', t, t);
    EXECUTE format(
      'CREATE POLICY %I_service ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

-- ---------- Semente ----------
--
-- base_url e period_rule_json refletem o comportamento VERIFICADO de cada
-- produto hoje, não o desejado. delivery_mode nasce 'off' em todos: ligar é
-- decisão de operação, não de migration.

INSERT INTO products (slug, name, base_url, contract_version, expiry_semantics,
                      period_rule_json, delivery_mode, sort_order)
VALUES
  ('zapturbomax', 'ZapTurboMax', 'https://zapturbomaxweb.com.br', 0, 'materialized',
   '{"default_days":30}'::jsonb, 'off', 1),
  ('gleads', 'GLeads', 'https://gleads.digital', 0, 'computed',
   '{"default_days":365,"by_interval":{"month":30,"year":365}}'::jsonb, 'off', 2),
  ('zapflows', 'ZapFlows', 'https://zapflows.com.br', 0, 'computed',
   '{"default_days":30}'::jsonb, 'off', 3)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO schema_migrations (version, name) VALUES ('0002', 'products')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
