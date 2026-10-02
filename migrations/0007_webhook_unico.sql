-- =====================================================
-- 0007 — Um webhook por gateway, não um por produto
--
-- Correção de desenho. A 0004 criava um endereço por (gateway, produto), com
-- token gerado no painel. Está errado para esta operação: a conta da Cakto é
-- uma só, e cadastrar N endereços diferentes lá é trabalho manual que só
-- existe por causa da modelagem.
--
-- Agora é UM endereço por gateway, com o token vindo da configuração
-- (CAKTO_WEBHOOK_TOKEN / KIWIFY_WEBHOOK_TOKEN), igual ao que o GLeads já faz.
-- A URL não é "gerada": ela já existe e o painel só a exibe para copiar.
--
-- O produto passa a ser resolvido PELO PAYLOAD. É o que eu havia evitado — e a
-- objeção continua válida: não dá para autenticar antes de saber o produto.
-- O que muda é que, com token único por gateway, a autenticação não depende
-- mais de saber o produto: autentica-se primeiro, com o token do gateway, e só
-- depois se descobre a quem o evento pertence. A ordem fica correta.
-- =====================================================

-- A tabela de endpoints por produto perde a razão de existir. O token agora é
-- do gateway e vem da configuração.
DROP TABLE IF EXISTS gateway_endpoints;

/*
 * Evento sem dono não é descartado.
 *
 * Uma oferta nova criada no painel da Cakty numa sexta à noite chega sem
 * mapeamento. Descartar seria perder dinheiro em silêncio; adivinhar seria
 * pior. Ele fica gravado com product_id NULL e aparece na tela de integração
 * para ser atribuído — e a atribuição ensina o mapa para as próximas.
 */
ALTER TABLE billing_events ALTER COLUMN product_id DROP NOT NULL;

ALTER TABLE billing_events
  ADD COLUMN IF NOT EXISTS routing_status text NOT NULL DEFAULT 'routed'
    CHECK (routing_status IN ('routed', 'unrouted', 'ambiguous')),
  ADD COLUMN IF NOT EXISTS routing_reason text;

COMMENT ON COLUMN billing_events.routing_status IS
  'routed = produto identificado; unrouted = nenhuma regra casou; ambiguous = mais de um produto possível. Os dois últimos aparecem na tela de integração para atribuição manual.';

-- Os índices únicos incluíam product_id, que agora pode ser NULL — e em
-- Postgres NULL nunca é igual a NULL, então o dedup deixaria de funcionar para
-- evento sem dono. Refeitos com COALESCE para um UUID sentinela.
DROP INDEX IF EXISTS uq_billing_events_order;
DROP INDEX IF EXISTS uq_billing_events_body;

CREATE UNIQUE INDEX uq_billing_events_order
  ON billing_events (gateway_id,
                     COALESCE(product_id, '00000000-0000-0000-0000-000000000000'::uuid),
                     env, event_type, external_order_id)
  WHERE external_order_id IS NOT NULL AND external_order_id <> '';

CREATE UNIQUE INDEX uq_billing_events_body
  ON billing_events (gateway_id,
                     COALESCE(product_id, '00000000-0000-0000-0000-000000000000'::uuid),
                     env, raw_body_sha256)
  WHERE external_order_id IS NULL OR external_order_id = '';

CREATE INDEX IF NOT EXISTS idx_billing_events_sem_dono
  ON billing_events (received_at DESC) WHERE routing_status <> 'routed';

/*
 * Mapa oferta → produto. É o que resolve o roteamento.
 *
 * `offers` já existia (0005) com external_offer_id e product_id; aqui ele
 * ganha o índice que o torna consultável por (gateway, oferta) e o campo que
 * registra como a linha nasceu — manual ou aprendida de uma atribuição.
 */
ALTER TABLE offers
  ADD COLUMN IF NOT EXISTS origem text NOT NULL DEFAULT 'manual'
    CHECK (origem IN ('manual', 'aprendida')),
  ADD COLUMN IF NOT EXISTS primeiro_evento_em timestamptz,
  ADD COLUMN IF NOT EXISTS ultimo_evento_em timestamptz,
  ADD COLUMN IF NOT EXISTS total_eventos bigint NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS uq_offers_gateway_externa
  ON offers (gateway_id, external_offer_id) WHERE external_offer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_offers_produto ON offers (product_id);

/** Contabiliza o uso de uma oferta. Atômico. */
CREATE OR REPLACE FUNCTION bump_offer(p_id uuid)
RETURNS void LANGUAGE sql AS $$
  UPDATE offers
     SET total_eventos = total_eventos + 1,
         ultimo_evento_em = now(),
         primeiro_evento_em = COALESCE(primeiro_evento_em, now())
   WHERE id = p_id;
$$;

INSERT INTO schema_migrations (version, name) VALUES ('0007', 'webhook_unico')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
