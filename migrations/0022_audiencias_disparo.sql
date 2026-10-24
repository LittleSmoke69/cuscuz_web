-- =====================================================
-- 0022 — Audiências e disparo em massa
--
-- A fila de e-mail (`email_event_schedule`) só sabia nascer de um evento de
-- faturamento: sem evento, sem e-mail. Mandar uma mensagem para uma LISTA —
-- clientes de um produto, compradores de uma exportação da Kiwify — não tinha
-- onde morar.
--
-- Três peças, todas reaproveitando o que já existe:
--
--  1) `email_audiences` / `email_audience_members` — a lista. Nasce de três
--     fontes: eventos que o Cuscuz já recebeu, contas dos produtos, ou um
--     arquivo externo (exportação da Kiwify). Os membros são uma FOTO do
--     momento da criação: a lista não muda sozinha entre o dia em que alguém a
--     revisou e o dia em que ela dispara.
--  2) `email_broadcasts` — um disparo: qual lista, qual texto, qual produto
--     (marca e remetente). Nasce `draft`; só vira fila por ação explícita.
--  3) `email_event_schedule.broadcast_id` — o disparo usa a MESMA fila e o
--     mesmo cron dos e-mails transacionais, então herda o que já está
--     resolvido ali: reserva antes de enviar, retentativa, supressão, dedup por
--     índice único.
--
-- Roda à mão no SQL editor do Supabase do Cuscuz.
-- =====================================================

-- ---------- Audiências ----------

CREATE TABLE IF NOT EXISTS email_audiences (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Produto "dono" da lista: define a marca e o remetente do disparo. NULL =
  -- lista que mistura produtos; o disparo escolhe a marca na hora.
  product_id  uuid REFERENCES products(id) ON DELETE SET NULL,
  name        text NOT NULL,
  description text,
  source      text NOT NULL CHECK (source IN ('eventos', 'contas', 'kiwify_csv', 'csv', 'manual')),
  -- Os filtros que geraram a lista, para a tela mostrar de onde ela veio.
  filters_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by  uuid REFERENCES cuscuz_users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audiences_produto ON email_audiences (product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS email_audience_members (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audience_id      uuid NOT NULL REFERENCES email_audiences(id) ON DELETE CASCADE,
  -- NFKC + trim + lower, como em customers (lib/identity/normalize.ts).
  email_normalized text NOT NULL,
  email_raw        text NOT NULL,
  name             text,
  phone            text,
  doc_number       text,
  -- Recortes dentro da lista (`conta-nova`, `conta-existente`…): o disparo pode
  -- mirar uma tag em vez da lista inteira.
  tags             text[] NOT NULL DEFAULT '{}',
  -- Variáveis extras para o template ({{Plano}}, {{Validade}}…).
  vars_json        jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- De onde veio a linha: `kiwify:<id da venda>`, `evento:<id>`, `conta:<id>`.
  source_ref       text,
  customer_id      uuid REFERENCES customers(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (audience_id, email_normalized)
);

CREATE INDEX IF NOT EXISTS idx_audience_members_lista ON email_audience_members (audience_id);
CREATE INDEX IF NOT EXISTS idx_audience_members_tags ON email_audience_members USING gin (tags);

-- ---------- Disparos ----------

CREATE TABLE IF NOT EXISTS email_broadcasts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audience_id uuid NOT NULL REFERENCES email_audiences(id) ON DELETE RESTRICT,
  -- Marca e remetente. Obrigatório: e-mail sem marca não tem de quem sair.
  product_id  uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  name        text NOT NULL,
  -- Ou um template existente do produto, ou texto próprio.
  template_key text,
  subject     text,
  body_html   text,
  use_brand_layout boolean NOT NULL DEFAULT true,
  -- `marketing` respeita o teto diário da caixa; `transactional` não. Aviso de
  -- acesso a quem pagou é transacional; promoção não é.
  purpose     text NOT NULL DEFAULT 'marketing' CHECK (purpose IN ('marketing', 'transactional')),
  -- Quando preenchido, só os membros com ao menos uma destas tags.
  tags_filter text[] NOT NULL DEFAULT '{}',
  status      text NOT NULL DEFAULT 'draft'
              CHECK (status IN ('draft', 'queued', 'cancelled')),
  total_queued integer NOT NULL DEFAULT 0,
  scheduled_for timestamptz,
  created_by  uuid REFERENCES cuscuz_users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  queued_at   timestamptz,
  CONSTRAINT broadcast_tem_conteudo CHECK (
    template_key IS NOT NULL OR (subject IS NOT NULL AND body_html IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_broadcasts_audiencia ON email_broadcasts (audience_id, created_at DESC);

-- ---------- A fila aprende a ter um disparo como origem ----------

ALTER TABLE email_event_schedule
  ADD COLUMN IF NOT EXISTS broadcast_id uuid REFERENCES email_broadcasts(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_schedule_broadcast
  ON email_event_schedule (broadcast_id) WHERE broadcast_id IS NOT NULL;

ALTER TABLE email_event_schedule
  DROP CONSTRAINT IF EXISTS email_event_schedule_check_destino;
ALTER TABLE email_event_schedule
  ADD CONSTRAINT email_event_schedule_check_destino
  CHECK (campaign_id IS NOT NULL OR template_key IS NOT NULL OR broadcast_id IS NOT NULL);

COMMENT ON COLUMN email_event_schedule.broadcast_id IS
  'Quando preenchido, o item é um destinatário de um disparo em massa (email_broadcasts). event_type fica como ''broadcast''. dedup_key = bc:<disparo>:<e-mail>.';

-- ---------- RLS ----------

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['email_audiences', 'email_audience_members', 'email_broadcasts']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I_service ON %I', t, t);
    EXECUTE format(
      'CREATE POLICY %I_service ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

INSERT INTO schema_migrations (version, name) VALUES ('0022', 'audiencias_disparo')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
