-- =====================================================
-- 0026 — Carrinho abandonado do ZapFlows
--
-- Mesmo buraco do B2B (0025): o abandono chegava e parava em "nenhum template
-- nem campanha para checkout_abandonment". O ZapFlows tem 100 abandonos
-- registrados e nenhum foi chamado de volta.
--
-- Texto no estilo dos templates que o ZapFlows já tem (cores e botão do
-- payment_overdue), com o logo no topo. O botão usa {{LinkCheckout}}, o
-- `recoveryLink` da Cakto; sem ele o e-mail não sai.
-- =====================================================

BEGIN;

INSERT INTO email_templates
  (product_id, key, name, description, variables, subject, body_html,
   use_brand_layout, enabled, toggleable, trigger_desc, events, sample_vars, origem)
SELECT p.id,
       'checkout_abandonment',
       'Carrinho abandonado',
       'Enviado quando a pessoa chega ao checkout do ZapFlows e não conclui, com o link que reabre o pagamento.',
       ARRAY['{{Nome}}', '{{PrimeiroNome}}', '{{LinkCheckout}}', '{{Valor}}'],
       '{{PrimeiroNome}}, seu ZapFlows ficou a um passo',
'<div style="text-align:center;margin:0 0 24px;">
  <img src="https://zapflows.online/zapflows-logo.png" alt="ZapFlows" width="180" style="display:inline-block;width:180px;max-width:100%;height:auto;border:0;outline:none;">
</div>
<h1 style="font-size:20px;color:#0e161a;margin:0 0 12px;">Faltou só um passo, {{PrimeiroNome}}</h1>
<p style="font-size:14px;color:#5c6b70;margin:0 0 16px;line-height:1.6;">
  Você começou a assinar o <strong>{{Marca}}</strong> e o pagamento não chegou a ser concluído.
  Guardamos o seu pedido: é só voltar e finalizar.
</p>
<div style="background:#eefbf6;border:1px solid #10b981;border-radius:12px;padding:18px 22px;margin:0 0 24px;">
  <p style="font-size:14px;color:#0e161a;margin:0 0 8px;"><strong>O que você libera:</strong></p>
  <p style="font-size:14px;color:#0e161a;margin:0;line-height:1.7;">
    ✔ Fluxos automáticos de atendimento e vendas no WhatsApp<br>
    ✔ Respostas e follow-up rodando sozinhos, 24 horas<br>
    ✔ Seus contatos e conversas organizados num lugar só
  </p>
</div>
<div style="text-align:center;margin:0 0 24px;">
  <a href="{{LinkCheckout}}" style="display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;">Concluir minha assinatura</a>
</div>
<p style="font-size:12px;color:#5c6b70;margin:0;line-height:1.6;">
  Travou em algum ponto do pagamento ou ficou com dúvida? Responda esta mensagem
  que nosso suporte te ajuda a concluir.
</p>',
       true, true, true,
       'Carrinho abandonado na Cakto (um envio por pessoa por dia)',
       ARRAY['checkout_abandonment'],
       '{"Nome": "Maria Souza", "PrimeiroNome": "Maria", "LinkCheckout": "https://pay.cakto.com.br/exemplo", "Valor": "R$ 97,00"}'::jsonb,
       'proprio'
  FROM products p
 WHERE p.slug = 'zapflows'
   AND NOT EXISTS (
     SELECT 1 FROM email_templates t WHERE t.product_id = p.id AND t.key = 'checkout_abandonment'
   );

INSERT INTO schema_migrations (version, name) VALUES ('0026', 'zapflows_carrinho_abandonado')
ON CONFLICT (version) DO NOTHING;

COMMIT;
