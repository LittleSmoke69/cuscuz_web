-- =====================================================
-- 0024 — Logo do B2B Extractor Web no topo dos templates dele
--
-- A marca do B2B não tem `logo_url`, então o cabeçalho do layout mostra só o
-- nome. O logo entra no corpo de cada template, no mesmo bloco centralizado
-- que a recuperação de senha nova já traz.
--
-- A versão anterior de cada template vai para `email_template_revisions`,
-- como faz a edição pelo painel.
-- =====================================================

BEGIN;

CREATE TEMP TABLE _logo ON COMMIT DROP AS SELECT
'<div style="text-align:center;margin:0 0 24px;">
  <img src="https://b2bextractor.com.br/logo.png" alt="B2B Extractor Web" width="180" style="display:inline-block;width:180px;max-width:100%;height:auto;border:0;outline:none;">
</div>
'::text AS bloco;

INSERT INTO email_template_revisions (template_id, subject, body_html)
SELECT t.id, t.subject, t.body_html
  FROM email_templates t JOIN products p ON p.id = t.product_id
 WHERE p.slug = 'b2bextrator'
   AND position('b2bextractor.com.br/logo.png' in t.body_html) = 0;

-- Recuperação de senha: o texto inteiro, já com o logo.
UPDATE email_templates t
   SET body_html = (SELECT bloco FROM _logo) ||
'<h1 style="font-size:20px;color:#0A1F4D;margin:0 0 12px;">Recuperação de senha</h1>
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
       origem = 'proprio',
       updated_at = now()
  FROM products p
 WHERE p.id = t.product_id AND p.slug = 'b2bextrator' AND t.key = 'password_reset';

-- Os outros: o mesmo bloco no topo, uma vez só.
UPDATE email_templates t
   SET body_html = (SELECT bloco FROM _logo) || ltrim(t.body_html, E' \n'),
       updated_at = now()
  FROM products p
 WHERE p.id = t.product_id AND p.slug = 'b2bextrator'
   AND t.key <> 'password_reset'
   AND position('b2bextractor.com.br/logo.png' in t.body_html) = 0;

INSERT INTO schema_migrations (version, name) VALUES ('0024', 'b2b_logo_nos_templates')
ON CONFLICT (version) DO NOTHING;

COMMIT;
