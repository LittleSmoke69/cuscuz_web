-- =====================================================
-- 0020 — Templates próprios do B2B Extrator, e o Cuscuz passa a enviar
--
-- A 0019 provisionou o B2B clonando o conjunto do produto com mais templates.
-- O clone trocou marca e cores, mas não o assunto: o reembolso falava de
-- "instância que não conecta" (ZapTurboMax), o incentivo ao plano pago
-- prometia "mais disparos no WhatsApp", e vieram junto os dois convites do
-- CRM de Demandas, que é do GLeads e não existe no B2B.
--
-- O B2B não recebe a Cakto: quem recebe o webhook, cria a conta e avisa o
-- cliente é o Cuscuz. Por isso `email_mode` vira 'cuscuz' aqui — sem isso a
-- compra entra, a conta nasce e o cliente fica sem login e senha.
--
-- Os textos ficam com origem 'proprio': não são mais o padrão clonado, e uma
-- nova rodada de `provisionar_produto` não os toca (ela só insere chave que
-- falta).
-- =====================================================

BEGIN;

-- O CRM de Demandas é do GLeads. No B2B esses dois nunca teriam gatilho.
DELETE FROM email_templates
 WHERE product_id = (SELECT id FROM products WHERE slug = 'b2bextrator')
   AND key IN ('team_added', 'team_invite');

CREATE TEMP TABLE _b2b (
  key text, subject text, body_html text, description text, trigger_desc text
) ON COMMIT DROP;

INSERT INTO _b2b VALUES

-- ---------- Boas-vindas ----------
('welcome',
 'Seu acesso ao {{Marca}} está pronto, {{Nome}} 🚀',
 '
<h1 style="font-size:20px;color:#0A1F4D;margin:0 0 12px;">Bem-vindo ao {{Marca}}, {{Nome}}!</h1>
<p style="font-size:14px;color:#5b6b85;margin:0 0 24px;line-height:1.6;">
  Sua compra foi aprovada e a sua conta já está criada. A partir de agora você
  extrai listas de empresas com telefone, e-mail e CNPJ, filtradas por segmento
  e cidade, prontas para a sua prospecção.
</p>
<div style="background:#eef4ff;border:1px solid #0769FE;border-radius:12px;padding:18px 22px;margin:0 0 24px;">
  <p style="font-size:14px;color:#0A1F4D;margin:0 0 8px;"><strong>Login:</strong> {{Email}}</p>
  <p style="font-size:14px;color:#0A1F4D;margin:0;"><strong>Senha:</strong> {{Senha}}</p>
</div>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{Url}}" style="display:inline-block;background:#0769FE;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Fazer minha primeira extração</a>
</div>
<p style="font-size:12px;color:#5b6b85;margin:0;line-height:1.6;">
  Troque a senha no primeiro acesso. Se a primeira lista não trouxer o que você
  esperava, responda este e-mail com o segmento e a região que você procura e a
  gente ajusta o filtro com você.
</p>',
 'Enviado quando a compra cria o acesso ao B2B Extrator, com login e senha inicial.',
 'Compra aprovada ou assinatura criada — conta nova criada pelo Cuscuz (envio único por pedido)'),

-- ---------- Renovação ----------
('renewal',
 'Assinatura do {{Marca}} renovada ✅',
 '
<h1 style="font-size:20px;color:#0A1F4D;margin:0 0 12px;">Assinatura renovada, {{Nome}}!</h1>
<p style="font-size:14px;color:#5b6b85;margin:0 0 24px;line-height:1.6;">
  Recebemos o pagamento e o seu acesso ao <strong>{{Marca}}</strong> continua liberado.
  Suas listas e extrações salvas seguem onde você deixou.
</p>
<div style="background:#eef4ff;border:1px solid #0769FE;border-radius:12px;padding:18px 22px;margin:0 0 24px;">
  <p style="font-size:14px;color:#0A1F4D;margin:0 0 8px;"><strong>Plano:</strong> {{Plano}}</p>
  <p style="font-size:14px;color:#0A1F4D;margin:0;"><strong>Válido até:</strong> {{Validade}}</p>
</div>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{Url}}" style="display:inline-block;background:#0769FE;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Continuar extraindo</a>
</div>
<p style="font-size:12px;color:#5b6b85;margin:0;line-height:1.6;">
  Dúvida sobre a cobrança ou o plano? Responda este e-mail.
</p>',
 'Enviado quando a assinatura do B2B Extrator é renovada na Cakto.',
 'Assinatura renovada (quando o boas-vindas não saiu no mesmo evento)'),

-- ---------- Pagamento atrasado ----------
('payment_overdue',
 'O pagamento do seu {{Marca}} não foi aprovado ⚠️',
 '
<h1 style="font-size:20px;color:#0A1F4D;margin:0 0 12px;">Seu acesso ao {{Marca}} está em risco</h1>
<p style="font-size:14px;color:#5b6b85;margin:0 0 24px;line-height:1.6;">
  Olá, {{Nome}}. A cobrança da renovação do <strong>{{Plano}}</strong> não foi aprovada.
  Regularize para não perder o acesso às extrações e às listas que você já montou.
</p>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{Url}}" style="display:inline-block;background:#0769FE;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Regularizar pagamento</a>
</div>
<p style="font-size:12px;color:#5b6b85;margin:0;line-height:1.6;">
  Se você já regularizou, ignore este e-mail. Precisa de ajuda? Responda esta mensagem.
</p>',
 'Enviado quando a cobrança recorrente do B2B Extrator falha e a assinatura fica pendente.',
 'Renovação recusada — a assinatura passa para past_due'),

-- ---------- Reembolso solicitado ----------
('refund_requested',
 'Recebemos seu pedido de reembolso, {{PrimeiroNome}}',
 '
<h1 style="font-size:20px;color:#0A1F4D;margin:0 0 12px;">Recebemos seu pedido de reembolso</h1>
<p style="font-size:14px;color:#5b6b85;margin:0 0 16px;line-height:1.6;">
  Olá, {{Nome}}. Seu pedido de reembolso de <strong>{{Valor}}</strong> está registrado
  e será processado pela Cakto — você não precisa fazer mais nada.
</p>
<div style="background:#f3f6fb;border-radius:10px;padding:14px 16px;margin:0 0 20px;">
  <p style="font-size:13px;color:#5b6b85;margin:0;line-height:1.6;">
    <strong>Você escreveu:</strong><br>{{Motivo}}
  </p>
</div>
<p style="font-size:14px;color:#5b6b85;margin:0 0 16px;line-height:1.6;">
  Se o problema foi <strong>a lista não trazer as empresas que você queria</strong>
  — segmento errado, poucos contatos, região sem resultado —, isso quase sempre é
  filtro, e se resolve em poucos minutos. Responda este e-mail com o tipo de
  empresa e a cidade que você procura, antes do reembolso sair, e a gente monta
  a extração junto com você.
</p>
<p style="font-size:12px;color:#5b6b85;margin:0;line-height:1.6;">
  Sua conta segue ativa até o reembolso ser concluído. Pedido {{Pedido}}.
</p>',
 'Enviado quando o cliente pede o reembolso, antes de o dinheiro voltar. Oferece ajuda para o motivo típico do B2B: extração que não trouxe as empresas esperadas.',
 'Pedido de reembolso registrado'),

-- ---------- Reembolso processado ----------
('refund_winback',
 'Sentimos sua falta, {{Nome}} — volte ao {{Marca}} com desconto',
 '
<h1 style="font-size:20px;color:#0A1F4D;margin:0 0 12px;">Seu reembolso foi processado</h1>
<p style="font-size:14px;color:#5b6b85;margin:0 0 24px;line-height:1.6;">
  Olá, {{Nome}}. Confirmamos o reembolso da sua assinatura do <strong>{{Marca}}</strong>.
  Se a sua prospecção ainda precisa de uma base de empresas, preparamos uma
  <strong>condição especial</strong> para você voltar.
</p>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{Url}}" style="display:inline-block;background:#0769FE;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Ver a condição especial</a>
</div>
<p style="font-size:12px;color:#5b6b85;margin:0;line-height:1.6;">
  Se preferir, responda e conte o que faltou nas listas — é o que usamos para melhorar a ferramenta.
</p>',
 'Enviado quando o reembolso do B2B Extrator é processado, com oferta para voltar. Edite para incluir o cupom da campanha atual.',
 'Reembolso processado'),

-- ---------- Incentivo ao plano pago ----------
('free_plan_upgrade',
 'Libere extrações completas no {{Marca}}, {{Nome}}',
 '
<h1 style="font-size:20px;color:#0A1F4D;margin:0 0 12px;">Ainda no plano gratuito, {{Nome}}?</h1>
<p style="font-size:14px;color:#5b6b85;margin:0 0 24px;line-height:1.6;">
  No plano pago do <strong>{{Marca}}</strong> você extrai mais empresas por dia,
  exporta as listas completas com telefone e e-mail e filtra por segmento e cidade
  sem limite.
</p>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{Url}}" style="display:inline-block;background:#0769FE;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Conhecer os planos</a>
</div>
<p style="font-size:12px;color:#5b6b85;margin:0;line-height:1.6;">
  Dúvida sobre qual plano serve para o seu volume de prospecção? Responda este e-mail.
</p>',
 'Incentivo para quem está no plano gratuito do B2B Extrator assinar um plano pago.',
 'Plano gratuito há 7 dias ou mais (envio único)'),

-- ---------- Recuperação de senha ----------
('password_reset',
 'Código para redefinir sua senha do {{Marca}}: {{Código}}',
 '
<h1 style="font-size:20px;color:#0A1F4D;margin:0 0 12px;">Recuperação de senha</h1>
<p style="font-size:14px;color:#5b6b85;margin:0 0 24px;line-height:1.6;">
  Recebemos um pedido para redefinir a senha da sua conta <strong>{{Marca}}</strong>.
  Use o código abaixo. Ele vale por <strong>15 minutos</strong>.
</p>
<div style="text-align:center;margin:0 0 24px;">
  <span style="display:inline-block;background:#eef4ff;border:2px dashed #0769FE;border-radius:12px;padding:16px 32px;font-size:30px;font-weight:bold;letter-spacing:10px;color:#0550D1;font-family:''Courier New'',monospace;">{{Código}}</span>
</div>
<p style="font-size:12px;color:#5b6b85;margin:0;line-height:1.6;">
  Se não foi você, ignore este e-mail — nada será alterado.
  Nunca compartilhe este código com ninguém, nem com o suporte.
</p>',
 'Enviado com o código de 6 dígitos quando o usuário pede para recuperar a senha.',
 'Usuário pede para recuperar a senha por e-mail');

UPDATE email_templates t
   SET subject      = b.subject,
       body_html    = b.body_html,
       description  = b.description,
       trigger_desc = b.trigger_desc,
       origem       = 'proprio',
       updated_at   = now()
  FROM _b2b b
 WHERE t.product_id = (SELECT id FROM products WHERE slug = 'b2bextrator')
   AND t.key = b.key;

-- Quem avisa o cliente do B2B é o Cuscuz: o produto não tem motor de e-mail.
UPDATE products SET email_mode = 'cuscuz', updated_at = now()
 WHERE slug = 'b2bextrator' AND email_mode = 'off';

UPDATE products SET architecture_json = jsonb_set(
         architecture_json, '{observacoes}',
         (architecture_json->'observacoes') - 'ja recebe o webhook da Cakto direto: manter delivery_mode em off ou shadow ate conferir, para nao liberar a conta duas vezes'
         || '"nao recebe a Cakto: o Cuscuz recebe o webhook, cria a conta (delivery apply) e envia o e-mail"'::jsonb)
 WHERE slug = 'b2bextrator' AND architecture_json ? 'observacoes';

INSERT INTO schema_migrations (version, name) VALUES ('0020', 'templates_b2bextrator')
ON CONFLICT (version) DO NOTHING;

COMMIT;

NOTIFY pgrst, 'reload schema';
