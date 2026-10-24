-- =====================================================
-- 0021 — Boas-vindas do B2B com a senha inicial do próprio produto
--
-- O B2B entra por `billing_apply`: o Cuscuz manda o evento e o B2B cria a
-- conta. A resposta não traz a senha, então `{{Senha}}` nunca chega, e o
-- disparo pula o boas-vindas de propósito ("template promete Senha e o valor
-- não veio"). Resultado: conta criada, cliente sem login.
--
-- A conta criada pelo checkout nasce com a senha padrão do B2B, `1234mudar`
-- (CAKTO_CHECKOUT_DEFAULT_PASSWORD, padrão do código em lib/billing/cakto.ts
-- do gleads_web). Ela é a mesma para todo cliente, não é segredo por conta, e
-- o texto manda trocar no primeiro acesso. Por isso vai escrita no template,
-- e `{{Senha}}` sai da lista de variáveis — é ela que fazia o envio pular.
--
-- Se um dia CAKTO_CHECKOUT_DEFAULT_PASSWORD for definida no B2B, este texto
-- precisa mudar junto (Central de E-mail > B2B Extrator > Boas-vindas).
-- =====================================================

BEGIN;

UPDATE email_templates t
   SET variables   = ARRAY['{{Nome}}', '{{Email}}', '{{Url}}'],
       sample_vars = '{"Nome": "Usuário de Teste", "Email": "usuario@exemplo.com"}'::jsonb,
       body_html   = '
<h1 style="font-size:20px;color:#0A1F4D;margin:0 0 12px;">Bem-vindo ao {{Marca}}, {{Nome}}!</h1>
<p style="font-size:14px;color:#5b6b85;margin:0 0 24px;line-height:1.6;">
  Sua compra foi aprovada e a sua conta já está criada. A partir de agora você
  extrai listas de empresas com telefone, e-mail e CNPJ, filtradas por segmento
  e cidade, prontas para a sua prospecção.
</p>
<div style="background:#eef4ff;border:1px solid #0769FE;border-radius:12px;padding:18px 22px;margin:0 0 24px;">
  <p style="font-size:14px;color:#0A1F4D;margin:0 0 8px;"><strong>Login:</strong> {{Email}}</p>
  <p style="font-size:14px;color:#0A1F4D;margin:0;"><strong>Senha inicial:</strong> 1234mudar</p>
</div>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{Url}}" style="display:inline-block;background:#0769FE;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Fazer minha primeira extração</a>
</div>
<p style="font-size:12px;color:#5b6b85;margin:0 0 12px;line-height:1.6;">
  Troque a senha no primeiro acesso. Se você já tinha conta no {{Marca}}, continue
  entrando com a senha que você usa.
</p>
<p style="font-size:12px;color:#5b6b85;margin:0;line-height:1.6;">
  Se a primeira lista não trouxer o que você esperava, responda este e-mail com
  o segmento e a região que você procura e a gente ajusta o filtro com você.
</p>',
       description = 'Enviado quando a compra cria o acesso ao B2B Extrator, com o login e a senha inicial padrão do produto (1234mudar).',
       updated_at  = now()
  FROM products p
 WHERE p.id = t.product_id AND p.slug = 'b2bextrator' AND t.key = 'welcome';

INSERT INTO schema_migrations (version, name) VALUES ('0021', 'b2b_welcome_senha_padrao')
ON CONFLICT (version) DO NOTHING;

COMMIT;
