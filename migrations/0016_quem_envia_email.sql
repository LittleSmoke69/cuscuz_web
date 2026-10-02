-- =====================================================
-- 0016 — Quem envia o e-mail de cada produto, como interruptor
--
-- Até aqui a decisão morava em `architecture_json.email` ('proprio' | 'none'),
-- que é DESCRIÇÃO de como o produto é — não um controle. A tela de disparos já
-- lia esse campo para explicar por que não mandou nada, e isso funcionava por
-- coincidência: no dia em que o ZapTurboMax migrar o e-mail para o Cuscuz, a
-- descrição continuaria dizendo 'proprio' e o Cuscuz seguiria calado, sem nada
-- na interface para mudar isso.
--
-- `email_mode` separa as duas coisas. A arquitetura continua descrevendo o que
-- o produto TEM; o modo diz quem DEVE enviar hoje — e é editável no painel.
--
--   produto — o SaaS manda pelo motor dele. O Cuscuz registra e acompanha,
--             e não enfileira nada: enfileirar aqui mandaria uma segunda
--             cópia de cada aviso para quem já recebeu a do produto.
--   cuscuz  — o Cuscuz manda. É o caso de quem não tem motor nenhum.
--   off     — ninguém manda. Estado explícito, para não confundir "desligado
--             de propósito" com "esqueceram de configurar".
-- =====================================================

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS email_mode text NOT NULL DEFAULT 'off'
    CHECK (email_mode IN ('produto', 'cuscuz', 'off'));

COMMENT ON COLUMN products.email_mode IS
  'Quem envia o e-mail transacional deste produto hoje. Diferente de architecture_json.email, que descreve o que ele tem.';

/*
 * Semeia a partir do que já é verdade, para nenhum produto nascer em 'off' por
 * omissão e alguém descobrir isso numa compra.
 */
UPDATE products
   SET email_mode = CASE
         WHEN architecture_json->>'email' = 'proprio' THEN 'produto'
         ELSE 'cuscuz'
       END,
       updated_at = now()
 WHERE email_mode = 'off';

-- ---------- Marca do GLeads ----------
/*
 * Mesma regra que valeu para o ZapFlows: o NOME exibido é o do produto, o
 * ENDEREÇO fica no domínio da caixa que autentica.
 *
 * Enquanto o GLeads enviar pela caixa `@zapturbomaxweb.com.br`, um
 * `From: @gleads.digital` desalinha DKIM e SPF e o DMARC do destinatário manda
 * para spam ou rejeita. `reply_to` guarda o endereço do GLeads, então quem
 * responder fala com o GLeads mesmo assim.
 *
 * Quando o GLeads ganhar caixa própria em `gleads.digital`, é aqui que se
 * desfaz: `from_email` volta para o domínio dele e o alinhamento passa a valer
 * sozinho.
 */
UPDATE email_brands
   SET name = 'GLeads',
       from_name = 'GLeads',
       from_email = 'suporte@zapturbomaxweb.com.br',
       reply_to = COALESCE(reply_to, 'suporte@gleads.digital'),
       support_email = COALESCE(support_email, 'suporte@gleads.digital'),
       updated_at = now()
 WHERE product_id = (SELECT id FROM products WHERE slug = 'gleads');

-- ---------- A caixa compartilhada deixa de ter nome de um produto só ----------
/*
 * Ela foi importada para o ZapFlows e agora serve GLeads também. O `from_name`
 * da conta é só o padrão de quando o envio não traz marca — e todo envio por
 * evento traz. Um nome de produto aqui faria parecer que a caixa é dele.
 */
UPDATE smtp_accounts
   SET name = 'Hostinger suporte@ (compartilhada)',
       from_name = NULL,
       updated_at = now()
 WHERE auth_username = 'suporte@zapturbomaxweb.com.br'
   AND product_id IS NULL;

INSERT INTO schema_migrations (version, name) VALUES ('0016', 'quem_envia_email')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
