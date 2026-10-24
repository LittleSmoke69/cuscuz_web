-- =====================================================
-- 0028 — Suporte do ZapFlows em @zapflows.online
--
-- Completa a 0027: reply_to e support_email ainda apontavam para
-- @zapflows.com.br, domínio que não existe. O domínio correto é
-- zapflows.online. Para as respostas chegarem, zapflows.online precisa de MX
-- (hoje não tem) e da caixa suporte@ criada no provedor.
-- =====================================================

BEGIN;

UPDATE email_brands b
   SET reply_to      = 'suporte@zapflows.online',
       support_email = 'suporte@zapflows.online'
  FROM products p
 WHERE p.id = b.product_id AND p.slug = 'zapflows';

INSERT INTO schema_migrations (version, name) VALUES ('0028', 'zapflows_suporte_online')
ON CONFLICT (version) DO NOTHING;

COMMIT;
