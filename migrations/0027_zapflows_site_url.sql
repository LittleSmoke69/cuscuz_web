-- =====================================================
-- 0027 — Endereço do ZapFlows na marca de e-mail
--
-- A marca apontava para https://zapflows.com.br, domínio que não existe no
-- DNS. É ele que preenche {{Url}}: o "Acessar a plataforma" do boas-vindas e
-- os botões de renovação e pagamento atrasado levavam a lugar nenhum. O
-- produto está em https://zapflows.online.
--
-- reply_to e support_email continuam em @zapflows.com.br e TAMBÉM não
-- recebem — mas zapflows.online não tem MX, então não há endereço certo para
-- pôr no lugar sem inventar um. Fica para quem tiver a caixa de suporte.
-- =====================================================

BEGIN;

UPDATE email_brands b
   SET site_url = 'https://zapflows.online'
  FROM products p
 WHERE p.id = b.product_id AND p.slug = 'zapflows' AND b.site_url = 'https://zapflows.com.br';

INSERT INTO schema_migrations (version, name) VALUES ('0027', 'zapflows_site_url')
ON CONFLICT (version) DO NOTHING;

COMMIT;
