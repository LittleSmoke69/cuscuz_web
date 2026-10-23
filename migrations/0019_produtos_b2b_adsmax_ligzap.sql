-- =====================================================
-- 0019 — Provisionamento de produto + B2B Extrator, AdsMax e LigZap
--
-- Até aqui, cadastrar um SaaS novo era um INSERT em `products` MAIS um conjunto
-- de INSERTs soltos (marca de e-mail, 8+ templates, marca padrão) copiados de
-- uma migration anterior (0010, 0012, 0018). Esquecer um deles deixava o produto
-- aparecendo na tela de Produtos e ausente da Central de E-mail, sem erro
-- nenhum — a 0018 (ZapGrupos), por exemplo, nasceu sem marca e sem templates.
--
-- `provisionar_produto` concentra esse "resto" numa função só, idempotente. Ela
-- é chamada daqui (para os três produtos abaixo) e pela API
-- `POST /api/admin/products` (para o que o painel criar), então os dois
-- caminhos produzem exatamente o mesmo resultado.
--
-- O que ela faz para um produto que já existe em `products`:
--   1. cria a marca de e-mail `padrao` (nome, remetente, cores);
--   2. aponta `products.default_brand_id` para ela;
--   3. clona o conjunto de templates de um produto de referência, trocando o
--      nome da marca por {{Marca}} e as cores pelas da marca nova.
--
-- O que ela NÃO faz, de propósito: ligar entrega (`delivery_mode`) ou envio de
-- e-mail (`email_mode`). Os dois nascem 'off' — ligar é decisão de operação.
-- =====================================================

CREATE OR REPLACE FUNCTION provisionar_produto(
  p_product_id uuid,
  -- Sobrescreve cores da marca: {"accent":"#0769FE","headerBg":"#0A1F4D",…}
  p_tokens jsonb DEFAULT '{}'::jsonb,
  -- Slug do produto cujos templates servem de modelo. NULL = o que tiver mais.
  p_modelo_slug text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  prod        products%ROWTYPE;
  v_host      text;
  v_tokens    jsonb;
  v_brand_id  uuid;
  v_from      text;
  v_modelo    uuid;
  v_templates integer := 0;
BEGIN
  SELECT * INTO prod FROM products WHERE id = p_product_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'produto % não existe', p_product_id;
  END IF;

  v_host := regexp_replace(regexp_replace(prod.base_url, '^https?://', ''), '[/:].*$', '');
  v_host := regexp_replace(v_host, '^www\.', '');

  -- Cores: as do layout padrão, depois as do produto, depois as passadas.
  v_tokens := jsonb_build_object(
    'accent',      COALESCE(prod.brand_primary_color, '#10b981'),
    'accentDark',  COALESCE(prod.brand_accent, prod.brand_primary_color, '#0f7669'),
    'headerBg',    '#0e161a',
    'pageBg',      '#f4f7f6',
    'cardBorder',  '#dfe8e5',
    'text',        '#0e161a',
    'textMuted',   '#5c6b70'
  ) || COALESCE(p_tokens, '{}'::jsonb);

  /*
   * O ENDEREÇO de envio é o de uma caixa que já autentica, não o do domínio do
   * produto novo: `From: @dominio-novo` saindo de uma caixa de outro domínio
   * desalinha DKIM/SPF e o DMARC manda para spam (ver 0015 e 0016). O nome
   * visível e o `reply_to` são do produto; quem responder fala com ele.
   */
  SELECT b.from_email INTO v_from
    FROM email_brands b JOIN products p ON p.id = b.product_id
   WHERE b.slug = 'padrao' AND p.id <> prod.id
   ORDER BY (p.slug = 'zapturbomax') DESC, p.sort_order
   LIMIT 1;
  v_from := COALESCE(v_from, 'suporte@' || v_host);

  INSERT INTO email_brands (product_id, slug, name, logo_url, site_url, tokens,
                            from_name, from_email, reply_to, support_email)
  VALUES (prod.id, 'padrao', prod.name, prod.brand_logo_url, prod.base_url, v_tokens,
          prod.name, v_from, 'suporte@' || v_host, 'suporte@' || v_host)
  ON CONFLICT (product_id, slug) DO NOTHING;

  SELECT id INTO v_brand_id FROM email_brands WHERE product_id = prod.id AND slug = 'padrao';

  UPDATE products SET default_brand_id = v_brand_id, updated_at = now()
   WHERE id = prod.id AND default_brand_id IS NULL;

  -- Modelo dos templates: o pedido, ou o produto com o conjunto mais completo.
  IF p_modelo_slug IS NOT NULL THEN
    SELECT id INTO v_modelo FROM products WHERE slug = p_modelo_slug AND id <> prod.id;
  END IF;
  IF v_modelo IS NULL THEN
    SELECT t.product_id INTO v_modelo
      FROM email_templates t JOIN products p ON p.id = t.product_id
     WHERE t.product_id <> prod.id
     GROUP BY t.product_id, p.sort_order
     ORDER BY count(*) DESC, p.sort_order
     LIMIT 1;
  END IF;

  IF v_modelo IS NOT NULL THEN
    INSERT INTO email_templates
      (product_id, key, name, description, variables, subject, body_html,
       use_brand_layout, enabled, toggleable, trigger_desc, events, sample_vars, origem)
    SELECT prod.id, t.key, t.name, t.description, t.variables,
           replace(replace(t.subject, 'ZapturbomaxWeb', '{{Marca}}'), 'Zapturbomax', '{{Marca}}'),
           replace(replace(replace(replace(replace(t.body_html,
             'ZapturbomaxWeb', '{{Marca}}'), 'Zapturbomax', '{{Marca}}'),
             '#10b981', v_tokens->>'accent'),
             '#0f7669', v_tokens->>'accentDark'),
             '#0e161a', v_tokens->>'text'),
           t.use_brand_layout, t.enabled, t.toggleable, t.trigger_desc, t.events,
           t.sample_vars, 'padrao'
      FROM email_templates t
     WHERE t.product_id = v_modelo
       AND NOT EXISTS (
         SELECT 1 FROM email_templates e WHERE e.product_id = prod.id AND e.key = t.key
       );
    GET DIAGNOSTICS v_templates = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object('brand_id', v_brand_id, 'templates_criados', v_templates);
END; $$;

COMMENT ON FUNCTION provisionar_produto(uuid, jsonb, text) IS
  'Cria marca de e-mail + templates de um produto já inserido em products. Idempotente. Chamada pela migration 0019 e por POST /api/admin/products.';

-- Só a service role chama: a função escreve em tabelas com RLS.
REVOKE ALL ON FUNCTION provisionar_produto(uuid, jsonb, text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION provisionar_produto(uuid, jsonb, text) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION provisionar_produto(uuid, jsonb, text) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION provisionar_produto(uuid, jsonb, text) TO service_role;
  END IF;
END $$;

-- ---------- Os três produtos ----------
/*
 * AJUSTAR base_url antes de ligar qualquer coisa: os endereços abaixo são
 * PROVISÓRIOS. Dá para corrigir em Produtos > Editar, sem SQL.
 *
 * B2B Extrator: mesmo banco do GLeads, separado pela coluna `app`. O conector
 * dele (rotas /api/internal/cuscuz/v1) já existe e declara `billing_apply`, então a
 * entrega em modo `apply` funciona assim que a chave estiver cadastrada. O
 * e-mail do cliente existe nos DOIS produtos (GLeads e B2B), por isso o
 * roteamento por e-mail fica ambíguo: cada oferta precisa estar mapeada em
 * Integração > Ofertas.
 *
 * AdsMax e LigZap: nascem só cadastrados. Sem conector publicado
 * (contract_version 0), a integração aparece como "pendente" até o produto
 * implementar o contrato (docs/CONTRATO-CONECTOR.md).
 */
INSERT INTO products (slug, name, base_url, contract_version, expiry_semantics,
                      period_rule_json, delivery_mode, email_mode, sort_order,
                      brand_primary_color, brand_accent)
VALUES
  ('b2bextrator', 'B2B Extrator', 'https://b2bextrator.com.br', 0, 'computed',
   '{"default_days":365,"by_interval":{"month":30,"year":365}}'::jsonb, 'off', 'off', 5,
   '#0769FE', '#0550D1'),
  ('adsmax', 'AdsMax', 'https://adsmax.com.br', 0, 'computed',
   '{"default_days":30}'::jsonb, 'off', 'off', 6,
   NULL, NULL),
  ('ligzap', 'LigZap', 'https://ligzap.com.br', 0, 'computed',
   '{"default_days":30}'::jsonb, 'off', 'off', 7,
   NULL, NULL)
ON CONFLICT (slug) DO NOTHING;

UPDATE products SET architecture_json = jsonb_build_object(
  'gateways',    jsonb_build_array('cakto'),
  'email',       'none',
  'cron',        'none',
  'auth',        'bcrypt + JWT HS256 proprio (cookie b2b_session)',
  'banco',       'compartilhado com o gleads (mesmo supabase, coluna app = b2b)',
  'desktop',     false,
  'observacoes', jsonb_build_array(
                   'conector v1 pronto: billing_apply + export_users/payments/subscriptions/events',
                   'health responde product_slug "b2b" — o slug aqui é b2bextrator, e o Cuscuz não compara os dois',
                   'o e-mail existe em GLeads e B2B: cada oferta precisa estar mapeada, senão o roteamento fica ambiguo',
                   'ja recebe o webhook da Cakto direto: manter delivery_mode em off ou shadow ate conferir, para nao liberar a conta duas vezes')
) WHERE slug = 'b2bextrator' AND architecture_json = '{}'::jsonb;

UPDATE products SET architecture_json = jsonb_build_object(
  'gateways',    jsonb_build_array('cakto'),
  'email',       'none',
  'cron',        'none',
  'auth',        'a confirmar',
  'banco',       'a confirmar',
  'desktop',     false,
  'observacoes', jsonb_build_array('cadastrado pelo painel; conector v1 ainda nao publicado')
) WHERE slug IN ('adsmax', 'ligzap') AND architecture_json = '{}'::jsonb;

-- Marca de e-mail e templates. O B2B usa o azul-noite do próprio produto.
SELECT provisionar_produto(id, '{"headerBg":"#0A1F4D","pageBg":"#f3f6fb","cardBorder":"#dbe3f0","text":"#0A1F4D","textMuted":"#5b6b85"}'::jsonb)
  FROM products WHERE slug = 'b2bextrator';
SELECT provisionar_produto(id) FROM products WHERE slug IN ('adsmax', 'ligzap');

INSERT INTO schema_migrations (version, name) VALUES ('0019', 'produtos_b2b_adsmax_ligzap')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
