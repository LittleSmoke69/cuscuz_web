-- =====================================================
-- 0017 — Template de reembolso solicitado, um por SaaS
--
-- Um pedido real chegou e morreu em "nenhum template nem campanha para
-- refund_requested": o tipo não existia no catálogo e nenhum template o
-- declarava. O cliente do ZapFlows comprou às 20:17 e pediu reembolso às 21:09,
-- e ninguém falou com ele no meio.
--
-- `refund_requested` não é `refund`. Entre os dois existe uma janela em que o
-- dinheiro ainda não voltou e a conta continua ativa — a única chance de
-- entender o que deu errado e, se der, resolver. O `refund_winback` que já
-- existia só entra DEPOIS, quando não há mais o que salvar.
--
-- Os três textos são diferentes de propósito. O motivo de um pedido de
-- reembolso é específico do produto: no ZapTurboMax quase sempre é instância
-- que não conecta; no GLeads, extração que não traz o que a pessoa esperava;
-- no ZapFlows, o primeiro fluxo que não saiu do lugar. Um texto genérico
-- ("conte o que houve") desperdiça a única mensagem que o cliente ainda vai
-- abrir, porque não oferece ajuda para o problema que ele de fato teve.
-- =====================================================

BEGIN;

CREATE TEMP TABLE _reemb (
  slug text, subject text, body_html text, trigger_desc text
) ON COMMIT DROP;

INSERT INTO _reemb VALUES

-- ---------- ZapTurboMax ----------
('zapturbomax',
 'Recebemos seu pedido de reembolso, {{PrimeiroNome}}',
 '
<h1 style="font-size:20px;color:#0e161a;margin:0 0 12px;">Recebemos seu pedido de reembolso</h1>
<p style="font-size:14px;color:#5c6b70;margin:0 0 16px;line-height:1.6;">
  Olá, {{Nome}}. Seu pedido de reembolso de <strong>{{Valor}}</strong> está registrado
  e será processado pela Cakto — você não precisa fazer mais nada.
</p>
<div style="background:#f4f7f6;border-radius:10px;padding:14px 16px;margin:0 0 20px;">
  <p style="font-size:13px;color:#5c6b70;margin:0;line-height:1.6;">
    <strong>Você escreveu:</strong><br>{{Motivo}}
  </p>
</div>
<p style="font-size:14px;color:#5c6b70;margin:0 0 16px;line-height:1.6;">
  Se o problema foi <strong>instância que não conecta ou cai sozinha</strong>, isso
  quase sempre se resolve em minutos — é a causa mais comum de desistência, e
  normalmente não é a sua conta, é o pareamento do número. Responda este e-mail
  antes do reembolso sair e a gente olha junto.
</p>
<p style="font-size:12px;color:#5c6b70;margin:0;line-height:1.6;">
  Sua conta segue ativa até o reembolso ser concluído. Pedido {{Pedido}}.
</p>',
 'Pedido de reembolso registrado'),

-- ---------- GLeads ----------
('gleads',
 'Recebemos seu pedido de reembolso, {{PrimeiroNome}}',
 '
<h1 style="font-size:20px;color:#0e161a;margin:0 0 12px;">Recebemos seu pedido de reembolso</h1>
<p style="font-size:14px;color:#5c6b70;margin:0 0 16px;line-height:1.6;">
  Olá, {{Nome}}. Seu pedido de reembolso de <strong>{{Valor}}</strong> está registrado
  e será processado pela Cakto — você não precisa fazer mais nada.
</p>
<div style="background:#f4f7f6;border-radius:10px;padding:14px 16px;margin:0 0 20px;">
  <p style="font-size:13px;color:#5c6b70;margin:0;line-height:1.6;">
    <strong>Você escreveu:</strong><br>{{Motivo}}
  </p>
</div>
<p style="font-size:14px;color:#5c6b70;margin:0 0 16px;line-height:1.6;">
  Se a extração <strong>não trouxe os contatos que você esperava</strong>, vale uma
  conversa rápida: o resultado muda bastante conforme o filtro e a região usados,
  e dá para ajustar isso com você antes do reembolso sair.
</p>
<p style="font-size:12px;color:#5c6b70;margin:0;line-height:1.6;">
  Seu acesso segue ativo até o reembolso ser concluído. Pedido {{Pedido}}.
</p>',
 'Pedido de reembolso registrado'),

-- ---------- ZapFlows ----------
('zapflows',
 'Recebemos seu pedido de reembolso, {{PrimeiroNome}}',
 '
<h1 style="font-size:20px;color:#0e161a;margin:0 0 12px;">Recebemos seu pedido de reembolso</h1>
<p style="font-size:14px;color:#5c6b70;margin:0 0 16px;line-height:1.6;">
  Olá, {{Nome}}. Seu pedido de reembolso de <strong>{{Valor}}</strong> está registrado
  e será processado pela Cakto — você não precisa fazer mais nada.
</p>
<div style="background:#f4f7f6;border-radius:10px;padding:14px 16px;margin:0 0 20px;">
  <p style="font-size:13px;color:#5c6b70;margin:0;line-height:1.6;">
    <strong>Você escreveu:</strong><br>{{Motivo}}
  </p>
</div>
<p style="font-size:14px;color:#5c6b70;margin:0 0 16px;line-height:1.6;">
  Se você <strong>não chegou a colocar o primeiro fluxo no ar</strong>, é o ponto em
  que quase todo mundo trava — e é rápido de destravar com alguém junto. Responda
  este e-mail antes do reembolso sair que a gente monta o primeiro com você.
</p>
<p style="font-size:12px;color:#5c6b70;margin:0;line-height:1.6;">
  Sua conta segue ativa até o reembolso ser concluído. Pedido {{Pedido}}.
</p>',
 'Pedido de reembolso registrado')
;

/*
 * `NOT EXISTS` em vez de `ON CONFLICT`: se alguém já editou o texto no painel,
 * reaplicar a migration não pode desfazer a edição.
 */
INSERT INTO email_templates
  (product_id, key, name, description, variables, subject, body_html,
   toggleable, trigger_desc, events, sample_vars, origem)
SELECT p.id,
       'refund_requested',
       'Reembolso solicitado',
       'Enviado quando o cliente PEDE o reembolso, antes de o dinheiro voltar. É a última mensagem que ele ainda abre: o texto oferece ajuda para o problema típico deste produto em vez de só confirmar o pedido.',
       ARRAY['{{Nome}}','{{PrimeiroNome}}','{{Email}}','{{Valor}}','{{Pedido}}','{{Motivo}}']::text[],
       r.subject,
       r.body_html,
       true,
       r.trigger_desc,
       ARRAY['refund_requested']::text[],
       '{"Nome":"Usuário de Teste","PrimeiroNome":"Usuário","Email":"usuario@exemplo.com","Valor":"R$ 50,89","Pedido":"41acffa8-a21b-44a5-9f9f-f0d28840826d","Motivo":"Preciso do dinheiro para outras coisas"}'::jsonb,
       'padrao'
  FROM products p
  JOIN _reemb r ON r.slug = p.slug
 WHERE p.is_active
   AND NOT EXISTS (
     SELECT 1 FROM email_templates e
      WHERE e.product_id = p.id AND e.key = 'refund_requested'
   );

COMMIT;

INSERT INTO schema_migrations (version, name) VALUES ('0017', 'template_reembolso')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
