-- =====================================================
-- 0025 — Carrinho abandonado do B2B Extractor Web
--
-- Os abandonos do B2B chegavam e paravam em "nenhum template nem campanha
-- para checkout_abandonment": dez em uma noite, ninguém chamado de volta.
--
-- O botão usa {{LinkCheckout}}, que o disparo preenche com o `recoveryLink` da
-- Cakto (o link que já reabre o checkout com os dados da pessoa). Sem o link
-- o e-mail não sai — ver VARIAVEIS_CRITICAS em lib/email/disparo.ts.
-- =====================================================

BEGIN;

INSERT INTO email_templates
  (product_id, key, name, description, variables, subject, body_html,
   use_brand_layout, enabled, toggleable, trigger_desc, events, sample_vars, origem)
SELECT p.id,
       'checkout_abandonment',
       'Carrinho abandonado',
       'Enviado quando a pessoa chega ao checkout do B2B Extractor Web e não conclui, com o link que reabre o pagamento.',
       ARRAY['{{Nome}}', '{{PrimeiroNome}}', '{{LinkCheckout}}', '{{Valor}}'],
       '{{PrimeiroNome}}, sua assinatura do {{Marca}} ficou pela metade',
'<div style="text-align:center;margin:0 0 24px;">
  <img src="https://b2bextractor.com.br/logo.png" alt="B2B Extractor Web" width="180" style="display:inline-block;width:180px;max-width:100%;height:auto;border:0;outline:none;">
</div>
<h1 style="font-size:20px;color:#0A1F4D;margin:0 0 12px;">Faltou só um passo, {{PrimeiroNome}}</h1>
<p style="font-size:14px;color:#5b6b85;margin:0 0 16px;line-height:1.6;">
  Você começou a assinar o <strong>{{Marca}}</strong> e o pagamento não chegou a ser concluído.
  Guardamos o seu pedido: é só voltar e finalizar.
</p>
<div style="background:#eef4ff;border:1px solid #0769FE;border-radius:12px;padding:18px 22px;margin:0 0 24px;">
  <p style="font-size:14px;color:#0A1F4D;margin:0 0 8px;"><strong>O que você libera:</strong></p>
  <p style="font-size:14px;color:#0A1F4D;margin:0;line-height:1.7;">
    ✔ Listas de empresas com telefone, e-mail e CNPJ<br>
    ✔ Filtro por segmento e cidade<br>
    ✔ Exportação pronta para a sua prospecção
  </p>
</div>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{LinkCheckout}}" style="display:inline-block;background:#0769FE;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Concluir minha assinatura</a>
</div>
<p style="font-size:12px;color:#5b6b85;margin:0;line-height:1.6;">
  Travou em algum ponto do pagamento ou ficou com alguma dúvida? Responda este
  e-mail que a gente te ajuda a concluir.
</p>',
       true, true, true,
       'Carrinho abandonado na Cakto (um envio por pessoa por dia)',
       ARRAY['checkout_abandonment'],
       '{"Nome": "Maria Souza", "PrimeiroNome": "Maria", "LinkCheckout": "https://pay.cakto.com.br/exemplo", "Valor": "R$ 47,00"}'::jsonb,
       'proprio'
  FROM products p
 WHERE p.slug = 'b2bextrator'
   AND NOT EXISTS (
     SELECT 1 FROM email_templates t WHERE t.product_id = p.id AND t.key = 'checkout_abandonment'
   );

INSERT INTO schema_migrations (version, name) VALUES ('0025', 'b2b_carrinho_abandonado')
ON CONFLICT (version) DO NOTHING;

COMMIT;
