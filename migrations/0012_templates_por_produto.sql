-- =====================================================
-- 0012 — Um conjunto de templates POR produto
--
-- Correção de desenho. A 0010 criou um conjunto único (product_id NULL) que
-- todos herdavam, com sobrescrita opcional por produto. Para esta operação
-- está errado: os textos falam de marcas diferentes, com tom, assinatura e
-- endereço diferentes. Herdar o texto do ZapTurboMax e precisar sobrescrever
-- cada um para o GLeads é trabalho que se repete a cada template novo — e a
-- herança esconde qual produto está com qual texto.
--
-- Agora cada SaaS tem o conjunto COMPLETO, independente. Editar o do GLeads
-- não toca no do ZapTurboMax, e a tela mostra os três lado a lado.
--
-- A reserva em código continua valendo: se uma linha sumir ou for salva vazia,
-- o envio degrada para o padrão em vez de quebrar.
-- =====================================================

/*
 * Transação explícita por causa do `ON COMMIT DROP` abaixo.
 *
 * O SQL Editor do Supabase roda o arquivo inteiro como UMA transação, então
 * sem isto funcionava lá e só lá: com `psql -f`, que é autocommit, a tabela
 * temporária é descartada no commit implícito do próprio CREATE e o INSERT
 * seguinte falha com "relation _tpl does not exist". Como `psql -f` é o
 * caminho de recuperação de desastre, uma migration que só roda pela interface
 * web é uma migration que não roda quando mais importa.
 */
BEGIN;

CREATE TEMP TABLE _tpl (
  key text, name text, description text, variables text[],
  subject text, body_html text, toggleable boolean,
  trigger_desc text, events text[], sample_vars jsonb
) ON COMMIT DROP;

INSERT INTO _tpl VALUES
  ('password_reset', 'Recuperação de senha', 'Enviado com o código de 6 dígitos quando o usuário escolhe recuperar a senha por e-mail.',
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
   '{"Código":"123456"}'::jsonb),
  ('welcome', 'Boas-vindas (novo acesso)', 'Enviado automaticamente quando um novo acesso é criado por uma compra (checkout Cakto/Kiwify), com login e senha padrão.',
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
   '{"Nome":"Usuário de Teste","Email":"usuario@exemplo.com","Senha":"senha-exemplo"}'::jsonb),
  ('team_invite', 'Convite de equipe (CRM de Demandas)', 'Enviado quando alguém sem conta na plataforma é convidado pra trabalhar no CRM de Demandas de outra pessoa.',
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
   '{"Nome":"Usuário Convidado","Dono":"Fulano de Tal"}'::jsonb),
  ('team_added', 'Adicionado à equipe (CRM de Demandas)', 'Enviado quando uma conta que já existe na plataforma é adicionada ao CRM de Demandas de outra pessoa.',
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
   '{"Nome":"Usuário de Teste","Dono":"Fulano de Tal"}'::jsonb),
  ('renewal', 'Renovação de assinatura', 'Enviado quando a assinatura do usuário é renovada na Cakto (subscription_renewed). Não dispara na primeira compra — nesse caso sai o boas-vindas.',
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
   '{"Nome":"Usuário de Teste","Email":"usuario@exemplo.com","Plano":"Plano Pro","Validade":"12/08/2026"}'::jsonb),
  ('free_plan_upgrade', 'Incentivo ao plano pago (lead free)', 'Enviado uma vez para quem está no plano gratuito há 7 dias ou mais, incentivando a assinar um plano pago.',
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
   '{"Nome":"Usuário de Teste","Email":"usuario@exemplo.com"}'::jsonb),
  ('payment_overdue', 'Assinatura atrasada', 'Enviado quando a cobrança recorrente da assinatura falha (subscription_renewal_refused) e o status vira "past_due".',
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
   '{"Nome":"Usuário de Teste","Email":"usuario@exemplo.com","Plano":"Plano Pro"}'::jsonb),
  ('refund_winback', 'Reembolso — reengajamento com desconto', 'Enviado quando um reembolso é processado (refund), com uma oferta para o cliente voltar a assinar. Edite o texto abaixo para incluir o percentual/cupom da campanha atual.',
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
   '{"Nome":"Usuário de Teste","Email":"usuario@exemplo.com"}'::jsonb)
;

/*
 * Um conjunto por produto ATIVO. O ZapFlows entra com os mesmos textos: ele
 * não tem faturamento, mas tem conta e senha — então recuperação de senha e
 * boas-vindas valem igual, e é por isso que ele ganha e-mail agora.
 */
INSERT INTO email_templates
  (product_id, key, name, description, variables, subject, body_html,
   toggleable, trigger_desc, events, sample_vars, origem)
SELECT p.id, t.key, t.name, t.description, t.variables, t.subject, t.body_html,
       t.toggleable, t.trigger_desc, t.events, t.sample_vars, 'padrao'
  FROM products p
 CROSS JOIN _tpl t
 WHERE p.is_active
   AND NOT EXISTS (
     SELECT 1 FROM email_templates e
      WHERE e.product_id = p.id AND e.key = t.key
   );

/*
 * Os textos herdados (product_id NULL) saem de cena.
 *
 * Deixá-los criaria duas respostas para "qual é o template de boas-vindas?" —
 * e a resolução escolheria o do produto, tornando o padrão um fantasma que
 * ninguém edita e que confunde quem for depurar.
 */
DELETE FROM email_templates WHERE product_id IS NULL;

-- `password_reset` não é desligável: desligá-lo tranca o cliente fora da conta
-- sem nenhum outro caminho de recuperação.
UPDATE email_templates SET toggleable = false WHERE key = 'password_reset';

INSERT INTO schema_migrations (version, name) VALUES ('0012', 'templates_por_produto')
ON CONFLICT (version) DO NOTHING;

COMMIT;

NOTIFY pgrst, 'reload schema';
