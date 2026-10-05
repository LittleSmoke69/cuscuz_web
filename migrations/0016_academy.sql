-- =====================================================
-- 0016 — Academy: um acervo, vários SaaS
--
-- A Academy existe hoje dentro do ZapTurboMax: `academy_modules`,
-- `academy_lessons`, materiais no Storage dele e player VTurb. Ela é boa, e é
-- o lugar errado — o conteúdo é da AGÊNCIA, não de um produto. Com ela ali,
-- levar a mesma aula para o GLeads ou o ZapFlows significa cadastrar tudo de
-- novo em cada banco, e no dia seguinte as três cópias já divergiram.
--
-- Aqui o acervo é um só e cada módulo/aula DIZ em quais sistemas aparece. O
-- produto não guarda conteúdo: ele pergunta ao Cuscuz o que mostrar para o
-- usuário dele.
--
-- Duas decisões que mudam em relação ao ZapTurboMax:
--
--  1. **Sem VTurb.** O vídeo é arquivo no Storage do Cuscuz, servido por URL
--     assinada de vida curta. O VTurb continua possível como `video_url`
--     (qualquer embed), mas não é mais o caminho padrão — e nada depende da
--     API de analytics dele para a aula existir.
--  2. **Visibilidade é dado, não deploy.** `academy_module_products` e
--     `academy_lesson_products` são a resposta a "em qual sistema isto
--     aparece". Produto novo não exige coluna nova.
-- =====================================================

-- ---------- Módulos ----------

CREATE TABLE IF NOT EXISTS academy_modules (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug          text NOT NULL UNIQUE,
  title         text NOT NULL,
  description   text,
  /* Caminho no bucket `academy`. Nunca URL assinada: ela expira, e expirada
     dentro do banco vira imagem quebrada sem causa aparente. */
  thumbnail_path text,
  order_index   integer NOT NULL DEFAULT 0,
  is_published  boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_academy_modules_ordem ON academy_modules (order_index, created_at);

-- ---------- Aulas ----------

CREATE TABLE IF NOT EXISTS academy_lessons (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id     uuid NOT NULL REFERENCES academy_modules(id) ON DELETE CASCADE,
  slug          text NOT NULL UNIQUE,
  title         text NOT NULL,
  description   text,

  /*
   * Três formas de aula, e a coluna preenchida muda com ela:
   *   video_upload — arquivo nosso, em `video_path`
   *   video_url    — embed de terceiro (YouTube, Vimeo, VTurb), em `video_url`
   *   text         — aula escrita, em `body_md`
   * O CHECK obriga a coerência: aula de vídeo sem vídeo é aula que o aluno
   * abre e não acontece nada, e isso só aparecia em produção.
   */
  content_kind  text NOT NULL DEFAULT 'video_upload'
                CHECK (content_kind IN ('video_upload', 'video_url', 'text')),
  video_path    text,
  video_url     text,
  body_md       text,

  thumbnail_path    text,
  duration_seconds  integer,
  order_index   integer NOT NULL DEFAULT 0,
  is_published  boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT academy_lessons_conteudo_coerente CHECK (
    (content_kind = 'video_upload' AND video_path IS NOT NULL)
    OR (content_kind = 'video_url' AND video_url IS NOT NULL)
    OR (content_kind = 'text' AND body_md IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_academy_lessons_modulo ON academy_lessons (module_id, order_index);

-- ---------- Material de apoio ----------

CREATE TABLE IF NOT EXISTS academy_materials (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  /* Material é da AULA quando lesson_id está preenchido, e do MÓDULO quando
     só module_id está. Os dois nulos seria material de lugar nenhum. */
  module_id    uuid REFERENCES academy_modules(id) ON DELETE CASCADE,
  lesson_id    uuid REFERENCES academy_lessons(id) ON DELETE CASCADE,
  title        text NOT NULL,
  file_path    text NOT NULL,
  mime_type    text,
  size_bytes   bigint,
  order_index  integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academy_materials_tem_dono CHECK (module_id IS NOT NULL OR lesson_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_academy_materials_aula ON academy_materials (lesson_id, order_index);
CREATE INDEX IF NOT EXISTS idx_academy_materials_modulo ON academy_materials (module_id, order_index);

-- ---------- Em qual sistema aparece ----------

/*
 * Tabela de ligação, e não um array de slugs, porque a FK é o que impede o
 * caso silencioso: produto renomeado ou removido deixaria o array apontando
 * para um sistema que não existe mais, e a aula sumiria da vitrine sem erro
 * nenhum.
 */
CREATE TABLE IF NOT EXISTS academy_module_products (
  module_id  uuid NOT NULL REFERENCES academy_modules(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  PRIMARY KEY (module_id, product_id)
);

/*
 * Visibilidade por AULA é exceção, não regra: sem nenhuma linha aqui, a aula
 * herda os sistemas do módulo. É o que permite "este módulo inteiro vai para
 * os três, menos a aula de instâncias, que só faz sentido no ZapFlows" sem
 * marcar sistema em cada aula do acervo.
 */
CREATE TABLE IF NOT EXISTS academy_lesson_products (
  lesson_id  uuid NOT NULL REFERENCES academy_lessons(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  PRIMARY KEY (lesson_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_academy_module_products_produto ON academy_module_products (product_id);
CREATE INDEX IF NOT EXISTS idx_academy_lesson_products_produto ON academy_lesson_products (product_id);

-- ---------- Progresso do aluno ----------

/*
 * O progresso mora aqui, e não em cada produto, porque o aluno é a mesma
 * pessoa nos três: quem assistiu a aula de automação pelo ZapFlows não deve
 * reassisti-la ao abrir a Academy do ZapTurboMax.
 *
 * A chave é (produto, usuário do produto): `customer_id` seria mais bonito e
 * exigiria que toda conta já estivesse espelhada e casada por e-mail — não
 * está, e aula travada por falha de espelhamento é pior que progresso
 * duplicado de um mesmo e-mail em dois sistemas.
 */
CREATE TABLE IF NOT EXISTS academy_progress (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id       uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  external_user_id text NOT NULL,
  lesson_id        uuid NOT NULL REFERENCES academy_lessons(id) ON DELETE CASCADE,
  status           text NOT NULL DEFAULT 'in_progress'
                   CHECK (status IN ('in_progress', 'completed')),
  seconds_watched  integer NOT NULL DEFAULT 0,
  completed_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, external_user_id, lesson_id)
);

CREATE INDEX IF NOT EXISTS idx_academy_progress_aluno
  ON academy_progress (product_id, external_user_id);

-- ---------- RLS e GRANTs ----------

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'academy_modules', 'academy_lessons', 'academy_materials',
    'academy_module_products', 'academy_lesson_products', 'academy_progress'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I_service ON %I', t, t);
    EXECUTE format(
      'CREATE POLICY %I_service ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
    -- GRANT explícito: no Supabase self-hosted, tabela criada pelo SQL Editor
    -- não herda os privilégios padrão de service_role, e o sintoma é
    -- "permission denied" devolvido como erro genérico pelo PostgREST. Custou
    -- dias no ZapFlows (migration 0008 de lá).
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- ---------- Storage ----------

/*
 * Bucket privado. Aula é conteúdo de quem comprou: público aqui significa que
 * uma URL vazada no grupo do WhatsApp dá acesso vitalício ao curso inteiro.
 * O acesso sai por URL assinada de vida curta, emitida pelo Cuscuz depois de
 * conferir que aquele produto pode ver aquela aula.
 *
 * 200 MB por arquivo. O teto é do NEGÓCIO, não do formato: uma aula de 15-20
 * minutos em 1080p bem comprimida cabe folgado, e quem passa disso está
 * subindo o master em vez do arquivo final — o que enche o disco da VPS e faz
 * o aluno de 4G esperar o vídeo inteiro.
 *
 * ATENÇÃO: o limite do bucket não vence o limite global do storage-api
 * (`FILE_SIZE_LIMIT` no .env do Supabase self-hosted, 50 MB por padrão). Se o
 * upload falhar com 413 antes dos 200 MB, é lá que o teto precisa subir.
 */
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'academy',
  'academy',
  false,
  209715200,
  ARRAY[
    'video/mp4', 'video/webm', 'video/ogg', 'video/quicktime', 'video/x-matroska',
    'image/png', 'image/jpeg', 'image/webp', 'image/gif',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain', 'text/csv',
    'application/zip', 'application/x-zip-compressed',
    'application/octet-stream'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

/*
 * Nenhuma policy para `anon`/`authenticated`: o bucket é tocado só pela
 * service role, que ignora RLS. O upload do painel também não usa sessão de
 * usuário do Supabase — ele vai por URL de upload assinada, emitida pelo
 * servidor para quem já passou pela capacidade `academy.write`.
 */
DROP POLICY IF EXISTS academy_storage_service ON storage.objects;
CREATE POLICY academy_storage_service
  ON storage.objects FOR ALL TO service_role
  USING (bucket_id = 'academy') WITH CHECK (bucket_id = 'academy');

INSERT INTO schema_migrations (version, name) VALUES ('0016', 'academy')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
