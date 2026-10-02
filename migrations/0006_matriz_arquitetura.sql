-- =====================================================
-- 0006 — Matriz de arquitetura dos SaaS
--
-- A matriz tem duas naturezas de informação, e misturá-las seria o erro:
--
--   DESCOBERTO  — vem do /health a cada hora: versão do contrato, capacidades,
--                 semântica de expiração, saúde do banco. Muda sozinho e o
--                 painel tem que refletir a mudança.
--   DECLARADO   — fatos de arquitetura que nenhuma API revela: qual gateway o
--                 produto usa, se ele tem motor de e-mail, se tem agendador,
--                 se tem aplicativo desktop. Isso é conhecimento de operação e
--                 é mantido à mão.
--
-- O descoberto JAMAIS é escrito aqui: ele vive em capabilities_json e
-- contract_version, preenchidos pelo handshake. Se os dois pudessem divergir,
-- a matriz viraria documentação desatualizada — que é pior que nenhuma.
-- =====================================================

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS architecture_json jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN products.architecture_json IS
  'Fatos de arquitetura DECLARADOS (gateway, e-mail, cron, desktop, banco). O que é descoberto pelo handshake vive em capabilities_json/contract_version e nunca é duplicado aqui.';

/*
 * Semente: o estado VERIFICADO em 02/10/2026, não o desejado.
 *
 * `email: 'none'` no GLeads e no ZapFlows não é lacuna de cadastro — é o
 * motivo pelo qual a fase 3 existe. O GLeads cria conta pela Cakto com senha
 * fixa e nunca avisa ninguém, e nenhum dos dois tem recuperação de senha.
 */
UPDATE products SET architecture_json = jsonb_build_object(
  'gateways',    jsonb_build_array('cakto', 'kiwify'),
  'email',       'proprio',
  'cron',        'crontab_vps',
  'auth',        'bcrypt + JWT HS256 proprio',
  'banco',       'supabase self-hosted',
  'desktop',     true,
  'observacoes', jsonb_build_array(
                   'core-guard exige aprovacao do dono em app/api, lib/services, migrations e *.md',
                   'roda dois containers: nada pode depender de estado em processo',
                   'next.config tem ignoreBuildErrors: erro de tipo chega em producao')
) WHERE slug = 'zapturbomax';

UPDATE products SET architecture_json = jsonb_build_object(
  'gateways',    jsonb_build_array('cakto'),
  'email',       'none',
  'cron',        'none',
  'auth',        'bcrypt + JWT HS256 (jose)',
  'banco',       'supabase self-hosted',
  'desktop',     true,
  'observacoes', jsonb_build_array(
                   'sem recuperacao de senha; conta criada pela Cakto recebe senha fixa e nao e avisada',
                   'expiracao nao e materializada: status fica active em conta vencida',
                   'JWT do desktop dura 7 dias e nao e revogavel',
                   'consumeQuota nao e atomico e usa dia em UTC, nao BRT')
) WHERE slug = 'gleads';

UPDATE products SET architecture_json = jsonb_build_object(
  'gateways',    jsonb_build_array(),
  'email',       'none',
  'cron',        'none',
  'auth',        'bcrypt + JWT HS256 proprio',
  'banco',       'supabase self-hosted',
  'desktop',     false,
  'observacoes', jsonb_build_array(
                   'sem faturamento: fase 7 do plano dele',
                   'user_settings nao tem caminho de escrita: as colunas sao default de DDL',
                   'segredos vem de cofre externo no boot, nao de .env',
                   'registro publico: o primeiro cadastro vira admin por COUNT(*) = 0')
) WHERE slug = 'zapflows';

/*
 * Chave de conflito do espelhamento de assinaturas.
 *
 * Faltava na 0005: sem ela, o upsert por (product_id, external_sub_id) não
 * tem em que se apoiar e falha. Repare que ela convive com
 * `uq_subscriptions_viva`, que é parcial e garante UMA assinatura viva por
 * (produto, cliente) — as duas restrições juntas são o que permite ter
 * histórico sem permitir duas assinaturas ativas ao mesmo tempo.
 */
CREATE UNIQUE INDEX IF NOT EXISTS uq_subscriptions_externa
  ON subscriptions (product_id, external_sub_id) WHERE external_sub_id IS NOT NULL;

/*
 * Visão consolidada da matriz.
 *
 * Existe como view para o painel não precisar recalcular junções a cada
 * carregamento, e para a mesma resposta servir a uma consulta manual no SQL
 * editor quando algo parecer errado na tela.
 */
CREATE OR REPLACE VIEW v_matriz_saas AS
SELECT
  p.id,
  p.slug,
  p.name,
  p.base_url,
  p.is_active,
  p.sort_order,
  p.contract_version,
  p.capabilities_json,
  p.architecture_json,
  p.delivery_mode,
  p.expiry_semantics,
  p.period_rule_json,
  -- Endpoints de webhook configurados, por gateway
  COALESCE((
    SELECT jsonb_object_agg(g.slug, jsonb_build_object(
             'token_hint', ge.token_hint,
             'total_events', ge.total_events,
             'last_event_at', ge.last_event_at))
    FROM gateway_endpoints ge
    JOIN gateways g ON g.id = ge.gateway_id
    WHERE ge.product_id = p.id AND ge.is_active
  ), '{}'::jsonb) AS endpoints,
  -- Última sonda de saúde
  (SELECT jsonb_build_object('ok', h.ok, 'latency_ms', h.latency_ms,
                             'checked_at', h.checked_at, 'error', h.error,
                             'reported', h.reported)
     FROM product_health_checks h
    WHERE h.product_id = p.id
    ORDER BY h.checked_at DESC LIMIT 1) AS ultima_saude,
  -- Volumes já espelhados no armazém
  (SELECT count(*) FROM product_accounts pa WHERE pa.product_id = p.id)   AS contas,
  (SELECT count(*) FROM billing_events be WHERE be.product_id = p.id)     AS eventos,
  (SELECT count(*) FROM payments pm
    WHERE pm.product_id = p.id AND pm.status = 'paid' AND pm.env = 'prod') AS pagamentos_pagos,
  (SELECT COALESCE(sum(pm.amount_cents), 0) FROM payments pm
    WHERE pm.product_id = p.id AND pm.status = 'paid' AND pm.env = 'prod'
      AND pm.paid_at >= now() - interval '30 days')                        AS receita_30d_cents,
  (SELECT max(sr.finished_at) FROM sync_runs sr WHERE sr.product_id = p.id) AS ultima_sync
FROM products p;

COMMENT ON VIEW v_matriz_saas IS
  'Uma linha por produto: o que ele declara, o que foi descoberto e quanto já foi espelhado. Base da tela /painel/matriz.';

INSERT INTO schema_migrations (version, name) VALUES ('0006', 'matriz_arquitetura')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
