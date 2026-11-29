-- =====================================================
-- 0030 — WaDefender vira produto web com conector padrão
--
-- Na 0029 o WaDefender era um app desktop sem backend, e o Cuscuz guardava
-- as contas dele (products.hosted). Agora o WaDefender é 100% web, em
-- https://wadefender.online, com banco e contas próprios — igual aos outros
-- SaaS. Ele implementa o contrato v1 (docs/CONTRATO-CONECTOR.md) declarando
-- `account.create` + `account.activate_plan` + `account.set_active` (sem
-- `billing_apply`), então a compra segue o fluxo padrão:
--
--   1. POST /v1/users          → o WaDefender cria a conta e devolve a SENHA GERADA
--   2. e-mail de boas-vindas   → o Cuscuz manda login + senha ({{Senha}})
--   3. POST /v1/users/:id/plan → plano que a OFERTA aponta (Integração → Ofertas)
--   reembolso/chargeback       → POST /v1/users/:id/active {is_active:false}
--
-- Recuperação de senha: o WaDefender pede o `password_reset` por
-- POST /api/internal/email/v1/enviar (mesma CUSCUZ_API_KEY).
--
-- O modo hospedado (0029) continua existindo para um próximo app sem backend;
-- só deixa de valer para o WaDefender. As tabelas hosted_* ficam vazias.
-- Nada aqui liga a entrega: delivery_mode fica 'off' até o handshake.
-- =====================================================

BEGIN;

UPDATE products
   SET hosted = false,
       delivery_mode = 'off',
       base_url = 'https://wadefender.online',
       external_user_id_format = 'uuid',
       admin_url_template = NULL,
       updated_at = now()
 WHERE slug = 'wadefender';

UPDATE products SET architecture_json = jsonb_build_object(
  'gateways',    COALESCE(architecture_json->'gateways', jsonb_build_array('cakto', 'kiwify')),
  'email',       'cuscuz (boas-vindas pela entrega; código de senha por /api/internal/email/v1/enviar)',
  'cron',        'none',
  'auth',        'bcrypt + JWT HS256 próprio (cookie wadefender_session); senha gerada na compra, troca obrigatória no 1º acesso',
  'banco',       'Supabase próprio do WaDefender',
  'desktop',     false,
  'observacoes', jsonb_build_array(
                   'web em https://wadefender.online; WhatsApp conectado por QR num worker do servidor (Playwright), como o LigZap',
                   'conector v1: export_users + account.create/activate_plan/set_active (sem billing_apply, de propósito)',
                   'cadastrar a CUSCUZ_API_KEY em Produtos → WaDefender → Credenciais e rodar Verificar antes de ligar a entrega',
                   'cada oferta precisa apontar um plano do WaDefender (basico, pro, agencia ou o que estiver em /painel → Planos)')
) WHERE slug = 'wadefender';

-- Boas-vindas: agora o acesso é pelo site, não por download.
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
  <a href="{{Url}}/login" style="display:inline-block;background:#2563EB;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Acessar o {{Marca}}</a>
</div>
<p style="font-size:12px;color:#5b6b85;margin:0;line-height:1.6;">
  No primeiro acesso você cria a sua senha. Depois é só conectar o WhatsApp pelo
  QR Code e clicar em Analisar — o resultado sai em poucos minutos.
</p>',
       description = 'Enviado quando a compra cria a conta do WaDefender, com a senha inicial gerada para o cliente.',
       updated_at  = now()
  FROM products p
 WHERE p.id = t.product_id AND p.slug = 'wadefender' AND t.key = 'welcome';

-- Marca de e-mail: site e respostas no domínio novo.
UPDATE email_brands b
   SET site_url = 'https://wadefender.online',
       reply_to = 'suporte@wadefender.online',
       support_email = 'suporte@wadefender.online'
  FROM products p
 WHERE p.id = b.product_id AND p.slug = 'wadefender' AND b.slug = 'padrao';

INSERT INTO schema_migrations (version, name) VALUES ('0030', 'wadefender_web_conector')
ON CONFLICT (version) DO NOTHING;

COMMIT;

NOTIFY pgrst, 'reload schema';
