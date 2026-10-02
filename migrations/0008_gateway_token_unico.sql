-- =====================================================
-- 0008 — Um token para todos os gateways, e gateway novo sem código
--
-- A 0007 ainda pedia um segredo por gateway (CAKTO_WEBHOOK_TOKEN,
-- KIWIFY_WEBHOOK_TOKEN). Com mais gateways entrando, isso é trabalho que se
-- repete para sempre: cada um novo exigiria uma variável nova, um deploy e uma
-- entrada no cofre.
--
-- Agora o token é UM só (WEBHOOK_TOKEN) e serve para todos.
--
-- Isso NÃO amplia o estrago de um vazamento, e vale explicar por quê: o produto
-- de cada evento já é descoberto pelo payload, não pelo endereço. Então, mesmo
-- com um token por gateway, quem tivesse um deles poderia forjar evento para
-- qualquer produto. O que realmente protege contra corpo forjado é a assinatura
-- HMAC, que continua por gateway e amarrada ao conteúdo.
--
-- O resto da configuração de autenticação vira DADO: onde o gateway põe o
-- token, onde põe a assinatura, e qual algoritmo. Assim entrar com a Hotmart,
-- a Monetizze ou qualquer outra é um INSERT aqui — sem código, sem deploy.
-- =====================================================

ALTER TABLE gateways
  -- Nome do parâmetro de querystring com o token compartilhado. NULL = não usa.
  ADD COLUMN IF NOT EXISTS token_param text DEFAULT 'token',
  -- Header alternativo com o mesmo token. NULL = não usa.
  ADD COLUMN IF NOT EXISTS token_header text DEFAULT 'x-webhook-token',
  -- Onde vem a assinatura do corpo, quando houver.
  ADD COLUMN IF NOT EXISTS signature_param text,
  ADD COLUMN IF NOT EXISTS signature_header text,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN gateways.auth_scheme IS
  'Como verificar a chamada: shared_token (só o token), hmac_sha1 ou hmac_sha256 (assinatura do corpo cru, com o token como chave). A assinatura, quando presente, é conferida ANTES do token.';

-- O CHECK antigo só admitia dois esquemas; agora precisa caber gateway novo.
ALTER TABLE gateways DROP CONSTRAINT IF EXISTS gateways_auth_scheme_check;
ALTER TABLE gateways
  ADD CONSTRAINT gateways_auth_scheme_check
  CHECK (auth_scheme IN ('shared_token', 'hmac_sha1', 'hmac_sha256', 'hmac_sha1_query'));

-- Cakto: token na querystring ou no header. Sem assinatura.
UPDATE gateways
   SET auth_scheme = 'shared_token',
       token_param = 'token',
       token_header = 'x-webhook-token',
       signature_param = NULL,
       signature_header = NULL
 WHERE slug = 'cakto';

-- Kiwify: HMAC-SHA1 do corpo CRU em ?signature=, com o token como chave.
-- O token na querystring continua aceito como alternativa, que é o que o
-- ZapTurboMax já faz — serve para teste manual e para o fluxo em que a Kiwify
-- não assina.
UPDATE gateways
   SET auth_scheme = 'hmac_sha1',
       token_param = 'token',
       token_header = 'x-webhook-token',
       signature_param = 'signature',
       signature_header = NULL
 WHERE slug = 'kiwify';

/*
 * Exemplos para os próximos. Ficam comentados de propósito: cadastrar gateway
 * que ninguém usa só cria endereço ativo sem dono.
 *
 * Hotmart — token num header próprio, sem assinatura:
 *   INSERT INTO gateways (slug, name, auth_scheme, token_param, token_header)
 *   VALUES ('hotmart', 'Hotmart', 'shared_token', NULL, 'x-hotmart-hottok');
 *
 * Gateway com HMAC-SHA256 em header:
 *   INSERT INTO gateways (slug, name, auth_scheme, signature_header)
 *   VALUES ('exemplo', 'Exemplo', 'hmac_sha256', 'x-signature');
 *
 * Em nenhum dos dois há segredo novo: todos usam o WEBHOOK_TOKEN.
 */

INSERT INTO schema_migrations (version, name) VALUES ('0008', 'gateway_token_unico')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
