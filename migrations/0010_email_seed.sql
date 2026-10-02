-- =====================================================
-- 0010 — Semente: marcas e os templates que o ZapTurboMax já usa
--
-- Os textos abaixo NÃO foram redigitados: foram extraídos do próprio
-- lib/services/email-templates.ts do ZapTurboMax e convertidos em SQL. Copiar
-- à mão oito corpos de HTML é como se introduz diferença silenciosa entre o
-- que o cliente recebia e o que passa a receber.
--
-- Entram com product_id NULL = padrão de TODOS os produtos. Cada produto pode
-- sobrescrever um template criando a sua própria linha; sem isso, herda este.
-- É o que faz o GLeads e o ZapFlows já nascerem com recuperação de senha e
-- boas-vindas, que é o motivo de a fase 3 existir.
-- =====================================================

-- ---------- Marcas ----------

INSERT INTO email_brands (product_id, slug, name, logo_url, logo_width, logo_height, site_url,
                          tokens, from_name, from_email, support_email)
SELECT p.id, 'padrao', 'ZapturbomaxWeb',
       'https://zapturbomaxweb.com.br/ZAPTURBOMAXWEB-LOGO.png', 233, 42,
       'https://zapturbomaxweb.com.br',
       '{"accent":"#10b981","accentDark":"#0f7669","headerBg":"#0e161a","pageBg":"#f4f7f6","cardBorder":"#dfe8e5","text":"#0e161a","textMuted":"#5c6b70"}'::jsonb,
       'ZapturbomaxWeb', 'suporte@zapturbomaxweb.com.br', 'suporte@zapturbomaxweb.com.br'
  FROM products p WHERE p.slug = 'zapturbomax'
ON CONFLICT (product_id, slug) DO NOTHING;

INSERT INTO email_brands (product_id, slug, name, logo_url, logo_width, logo_height, site_url,
                          tokens, from_name, from_email, support_email)
SELECT p.id, 'padrao', 'GleadWeb',
       'https://gleads.digital/logo-white.png', 180, 35, 'https://gleads.digital',
       '{"accent":"#2563EB","accentDark":"#1B2A4A","headerBg":"#1B2A4A","pageBg":"#f3f6fb","cardBorder":"#dbe3f0","text":"#1B2A4A","textMuted":"#5b6b85"}'::jsonb,
       'GleadWeb', 'suporte@gleads.digital', 'suporte@gleads.digital'
  FROM products p WHERE p.slug = 'gleads'
ON CONFLICT (product_id, slug) DO NOTHING;

INSERT INTO email_brands (product_id, slug, name, logo_url, logo_width, logo_height, site_url,
                          tokens, from_name, from_email, support_email)
SELECT p.id, 'padrao', 'ZapFlows', NULL, 200, 40, 'https://zapflows.com.br',
       '{"accent":"#16d89a","accentDark":"#0a9a6c","headerBg":"#0a1014","pageBg":"#f5f8f7","cardBorder":"#e3ebe8","text":"#08130f","textMuted":"#47584f"}'::jsonb,
       'ZapFlows', 'suporte@zapflows.com.br', 'suporte@zapflows.com.br'
  FROM products p WHERE p.slug = 'zapflows'
ON CONFLICT (product_id, slug) DO NOTHING;

UPDATE products p
   SET default_brand_id = b.id
  FROM email_brands b
 WHERE b.product_id = p.id AND b.slug = 'padrao' AND p.default_brand_id IS NULL;

-- ---------- Templates padrão (product_id NULL) ----------

INSERT INTO email_templates
  (product_id, key, name, description, variables, subject, body_html,
   toggleable, trigger_desc, events, sample_vars, origem)
VALUES
  (NULL, 'password_reset', 'Recuperação de senha', 'Enviado com o código de 6 dígitos quando o usuário escolhe recuperar a senha por e-mail.',
   ARRAY['{{Código}}']::text[],
   'Código de recuperação de senha: {{Código}}',
   '
<h1 style="font-size:20px;color:#0e161a;margin:0 0 12px;">Recuperação de senha</h1>
<p style="font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;">
  Recebemos um pedido para redefinir a senha da sua conta <strong>ZapturbomaxWeb</strong>.
  Use o código abaixo para continuar. Ele é válido por <strong>15 minutos</strong>.
</p>
<div style="text-align:center;margin:0 0 24px;">
  <span style="display:inline-block;background:#eefbf6;border:2px dashed #10b981;border-radius:12px;padding:16px 32px;font-size:30px;font-weight:bold;letter-spacing:10px;color:#0f7669;font-family:''Courier New'',monospace;">{{Código}}</span>
</div>
<p style="font-size:12px;color:#5c6b70;margin:0;line-height:1.6;">
  Se você não solicitou a recuperação de senha, ignore este e-mail — nada será alterado.
  Nunca compartilhe este código com ninguém, nem mesmo com o suporte.
</p>',
   false, 'Usuário pede para recuperar a senha por e-mail', ARRAY[]::text[],
   '{"Código":"123456"}'::jsonb, 'padrao'),
  (NULL, 'welcome', 'Boas-vindas (novo acesso)', 'Enviado automaticamente quando um novo acesso é criado por uma compra (checkout Cakto/Kiwify), com login e senha padrão.',
   ARRAY['{{Nome}}','{{Email}}','{{Senha}}','{{Url}}']::text[],
   'Bem-vindo à ZapturbomaxWeb! Seu acesso está pronto 🚀',
   '
<h1 style="font-size:20px;color:#0e161a;margin:0 0 12px;">Bem-vindo, {{Nome}}! 🎉</h1>
<p style="font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;">
  Seu acesso à <strong>ZapturbomaxWeb</strong> foi criado com sucesso.
  Guarde os dados abaixo para entrar na plataforma:
</p>
<div style="background:#eefbf6;border:1px solid #10b981;border-radius:12px;padding:18px 22px;margin:0 0 24px;">
  <p style="font-size:14px;color:#0e161a;margin:0 0 8px;"><strong>Login:</strong> {{Email}}</p>
  <p style="font-size:14px;color:#0e161a;margin:0;"><strong>Senha:</strong> {{Senha}}</p>
</div>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{Url}}" style="display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Acessar a plataforma</a>
</div>
<p style="font-size:12px;color:#5c6b70;margin:0;line-height:1.6;">
  Recomendamos trocar a senha no primeiro acesso. Precisa de ajuda? Fale com nosso suporte respondendo este e-mail.
</p>',
   true, 'Compra aprovada, assinatura criada ou renovada — só para conta criada pelo checkout, ainda com a senha padrão (envio único por usuário)', ARRAY['purchase_approved','subscription_created','subscription_renewed']::text[],
   '{"Nome":"Usuário de Teste","Email":"usuario@exemplo.com","Senha":"senha-exemplo"}'::jsonb, 'padrao'),
  (NULL, 'team_invite', 'Convite de equipe (CRM de Demandas)', 'Enviado quando alguém sem conta na plataforma é convidado pra trabalhar no CRM de Demandas de outra pessoa.',
   ARRAY['{{Nome}}','{{Dono}}','{{Url}}']::text[],
   '{{Dono}} te convidou pro CRM de Demandas 📋',
   '
<h1 style="font-size:20px;color:#0e161a;margin:0 0 12px;">Você foi convidado(a)! 📋</h1>
<p style="font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;">
  <strong>{{Dono}}</strong> te convidou pra trabalhar junto no CRM de Demandas da
  <strong>ZapturbomaxWeb</strong>. Clique no botão abaixo pra criar sua senha e começar
  a usar — o link expira em 7 dias.
</p>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{Url}}" style="display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Criar minha senha e entrar</a>
</div>
<p style="font-size:12px;color:#5c6b70;margin:0;line-height:1.6;">
  Esse acesso é restrito ao CRM de Demandas dessa equipe. Se você não esperava esse convite, pode ignorar este e-mail.
</p>',
   false, 'Pessoa sem conta é convidada para o CRM de Demandas', ARRAY[]::text[],
   '{"Nome":"Usuário Convidado","Dono":"Fulano de Tal"}'::jsonb, 'padrao'),
  (NULL, 'team_added', 'Adicionado à equipe (CRM de Demandas)', 'Enviado quando uma conta que já existe na plataforma é adicionada ao CRM de Demandas de outra pessoa.',
   ARRAY['{{Nome}}','{{Dono}}','{{Url}}']::text[],
   '{{Dono}} te adicionou ao CRM de Demandas 📋',
   '
<h1 style="font-size:20px;color:#0e161a;margin:0 0 12px;">Você faz parte de uma equipe agora! 📋</h1>
<p style="font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;">
  <strong>{{Dono}}</strong> te adicionou como membro do CRM de Demandas dele(a) na
  <strong>ZapturbomaxWeb</strong>. Entre com sua conta de sempre pra ver o board.
</p>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{Url}}" style="display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Abrir o CRM de Demandas</a>
</div>',
   false, 'Conta existente é adicionada ao CRM de Demandas', ARRAY[]::text[],
   '{"Nome":"Usuário de Teste","Dono":"Fulano de Tal"}'::jsonb, 'padrao'),
  (NULL, 'renewal', 'Renovação de assinatura', 'Enviado quando a assinatura do usuário é renovada na Cakto (subscription_renewed). Não dispara na primeira compra — nesse caso sai o boas-vindas.',
   ARRAY['{{Nome}}','{{Email}}','{{Plano}}','{{Validade}}','{{Url}}']::text[],
   'Assinatura renovada com sucesso ✅',
   '
<h1 style="font-size:20px;color:#0e161a;margin:0 0 12px;">Assinatura renovada, {{Nome}}! ✅</h1>
<p style="font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;">
  Recebemos o pagamento e sua assinatura da <strong>ZapturbomaxWeb</strong> foi renovada.
  Está tudo certo para você continuar usando a plataforma sem interrupções.
</p>
<div style="background:#eefbf6;border:1px solid #10b981;border-radius:12px;padding:18px 22px;margin:0 0 24px;">
  <p style="font-size:14px;color:#0e161a;margin:0 0 8px;"><strong>Plano:</strong> {{Plano}}</p>
  <p style="font-size:14px;color:#0e161a;margin:0;"><strong>Válida até:</strong> {{Validade}}</p>
</div>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{Url}}" style="display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Acessar a plataforma</a>
</div>
<p style="font-size:12px;color:#5c6b70;margin:0;line-height:1.6;">
  Alguma dúvida sobre a cobrança ou o plano? Fale com nosso suporte respondendo este e-mail.
</p>',
   true, 'Assinatura renovada (quando o boas-vindas não saiu no mesmo evento)', ARRAY['subscription_renewed']::text[],
   '{"Nome":"Usuário de Teste","Email":"usuario@exemplo.com","Plano":"Plano Pro","Validade":"12/08/2026"}'::jsonb, 'padrao'),
  (NULL, 'free_plan_upgrade', 'Incentivo ao plano pago (lead free)', 'Enviado uma vez para quem está no plano gratuito há 7 dias ou mais, incentivando a assinar um plano pago.',
   ARRAY['{{Nome}}','{{Email}}','{{Url}}']::text[],
   'Que tal liberar todo o potencial da ZapturbomaxWeb, {{Nome}}?',
   '
<h1 style="font-size:20px;color:#0e161a;margin:0 0 12px;">Ainda no plano gratuito, {{Nome}}?</h1>
<p style="font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;">
  Notamos que você está usando a <strong>ZapturbomaxWeb</strong> no plano gratuito.
  Com um plano pago você libera mais instâncias, mais disparos por dia e recursos
  avançados de automação — tudo para vender mais no WhatsApp.
</p>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{Url}}" style="display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Conhecer os planos</a>
</div>
<p style="font-size:12px;color:#5c6b70;margin:0;line-height:1.6;">
  Dúvidas sobre qual plano combina com você? Responda este e-mail e nosso time te ajuda.
</p>',
   true, 'Cron /api/cron/free-plan-lead-email: plano gratuito há 7 dias ou mais (envio único)', ARRAY[]::text[],
   '{"Nome":"Usuário de Teste","Email":"usuario@exemplo.com"}'::jsonb, 'padrao'),
  (NULL, 'payment_overdue', 'Assinatura atrasada', 'Enviado quando a cobrança recorrente da assinatura falha (subscription_renewal_refused) e o status vira "past_due".',
   ARRAY['{{Nome}}','{{Email}}','{{Plano}}','{{Url}}']::text[],
   'Não conseguimos confirmar o pagamento da sua assinatura ⚠️',
   '
<h1 style="font-size:20px;color:#0e161a;margin:0 0 12px;">Sua assinatura está com pagamento pendente</h1>
<p style="font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;">
  Olá, {{Nome}}. Tentamos cobrar a renovação da sua assinatura do <strong>{{Plano}}</strong>
  na <strong>ZapturbomaxWeb</strong>, mas o pagamento não foi aprovado.
  Para evitar a interrupção do seu acesso, regularize o quanto antes.
</p>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{Url}}" style="display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Regularizar pagamento</a>
</div>
<p style="font-size:12px;color:#5c6b70;margin:0;line-height:1.6;">
  Se você já regularizou, pode ignorar este e-mail. Dúvidas? Responda esta mensagem que nosso suporte te ajuda.
</p>',
   true, 'Renovação recusada — a assinatura passa para past_due', ARRAY['subscription_renewal_refused']::text[],
   '{"Nome":"Usuário de Teste","Email":"usuario@exemplo.com","Plano":"Plano Pro"}'::jsonb, 'padrao'),
  (NULL, 'refund_winback', 'Reembolso — reengajamento com desconto', 'Enviado quando um reembolso é processado (refund), com uma oferta para o cliente voltar a assinar. Edite o texto abaixo para incluir o percentual/cupom da campanha atual.',
   ARRAY['{{Nome}}','{{Email}}','{{Url}}']::text[],
   'Sentimos sua falta, {{Nome}} — que tal voltar com uma condição especial?',
   '
<h1 style="font-size:20px;color:#0e161a;margin:0 0 12px;">Seu reembolso foi processado</h1>
<p style="font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;">
  Olá, {{Nome}}. Confirmamos o reembolso da sua assinatura na <strong>ZapturbomaxWeb</strong>.
  Se foi algo que poderíamos ter feito diferente, queremos te dar uma segunda chance:
  preparamos uma <strong>condição especial de desconto</strong> para você voltar a assinar.
</p>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{Url}}" style="display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Aproveitar a oferta</a>
</div>
<p style="font-size:12px;color:#5c6b70;margin:0;line-height:1.6;">
  Se preferir, responda este e-mail e conte pra gente o que podemos melhorar.
</p>',
   true, 'Reembolso processado', ARRAY['refund']::text[],
   '{"Nome":"Usuário de Teste","Email":"usuario@exemplo.com"}'::jsonb, 'padrao')

ON CONFLICT (COALESCE(product_id, '00000000-0000-0000-0000-000000000000'::uuid), key)
DO NOTHING;

-- Ajusta as colunas que a lista posicional acima não cobre.
UPDATE email_templates SET origem = 'padrao' WHERE origem IS NULL;

-- `password_reset` não é desligável e isso é regra, não preferência: desligá-lo
-- tranca o cliente fora da conta sem nenhum aviso, e o produto não tem outro
-- caminho de recuperação.
UPDATE email_templates SET toggleable = false WHERE key = 'password_reset';

INSERT INTO schema_migrations (version, name) VALUES ('0010', 'email_seed')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
