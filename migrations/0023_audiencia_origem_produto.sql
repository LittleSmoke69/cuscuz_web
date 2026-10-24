-- =====================================================
-- 0023 — Audiência "clientes do produto"
--
-- A tela montava a lista OU por eventos OU por contas, e abria em eventos. No
-- B2B isso escondia a base inteira: os 606 compradores importados são contas,
-- e eventos ele tinha 12. Quem escolhia o produto via uma lista quase vazia.
--
-- A origem `produto` junta as duas coisas numa seleção só — quem teve estes
-- eventos E/OU quem tem conta nesta situação, com período opcional — e é a que
-- a tela usa daqui em diante. `eventos` e `contas` continuam válidas para as
-- audiências já gravadas.
-- =====================================================

ALTER TABLE email_audiences DROP CONSTRAINT IF EXISTS email_audiences_source_check;
ALTER TABLE email_audiences
  ADD CONSTRAINT email_audiences_source_check
  CHECK (source IN ('produto', 'eventos', 'contas', 'kiwify_csv', 'csv', 'manual'));

INSERT INTO schema_migrations (version, name) VALUES ('0023', 'audiencia_origem_produto')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
