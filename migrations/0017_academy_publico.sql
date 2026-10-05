-- =====================================================
-- 0017 — Módulo público: a aula como isca, não só como entrega
--
-- Até aqui a Academy era inteira de quem comprou. O acervo passa a ter duas
-- prateleiras: a de dentro, que exige conta, e a PÚBLICA, que aparece na
-- landing de cada SaaS para quem ainda não é cliente.
--
-- A escolha é por MÓDULO, não por aula. Com a marcação por aula, a vitrine
-- grátis viraria uma lista solta de pedaços de trilhas diferentes — e a
-- pergunta "esta aula é pública?" teria duas respostas quando a do módulo e a
-- da aula discordassem. O módulo inteiro vai, ou não vai.
--
-- `is_public` NÃO dispensa as outras duas condições: o módulo continua
-- precisando estar publicado e marcado para aquele produto. Três chaves
-- separadas porque elas respondem perguntas diferentes — "está pronto?",
-- "em qual SaaS?" e "precisa pagar?".
-- =====================================================

ALTER TABLE academy_modules
  ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN academy_modules.is_public IS
  'true = o módulo aparece na landing do produto, sem conta. Exige is_published e marcação de produto.';

CREATE INDEX IF NOT EXISTS idx_academy_modules_publico
  ON academy_modules (is_public) WHERE is_public = true;

INSERT INTO schema_migrations (version, name) VALUES ('0017', 'academy_publico')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
