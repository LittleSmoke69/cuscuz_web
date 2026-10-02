-- =====================================================
-- 0015 — Roteamento corrigível, identidade do produto e plano vindo do produto
--
-- Três defeitos encontrados num evento real do ZapFlows (oferta `zwomhe2`,
-- pedido db0b1d4d-…):
--
--  1) Um evento DESSA oferta ficou atribuído ao ZapTurboMax. Ele chegou antes
--     de a oferta ser mapeada, foi roteado pela regra fraca "e-mail de cliente
--     conhecido", e quando a oferta foi aprendida o reprocessamento pulou todos
--     os eventos `routed` — inclusive os roteados errado. Não havia como saber
--     QUAL regra decidiu cada evento, então não havia como corrigir só os que
--     mereciam correção. É o que `routing_rule` resolve.
--
--  2) `product_accounts.external_user_id` recebeu o `?ref=` da Cakto (`8JQVEJ7`)
--     como se fosse o `profiles.id` do produto. 49 contas ficaram com um id que
--     não existe do outro lado: qualquer escrita no conector
--     (`/v1/users/8JQVEJ7/plan`) responderia "conta não encontrada", e o
--     roteamento por refId passaria a casar com lixo. O formato esperado vira
--     dado em `products` para que o 4º SaaS continue sendo um INSERT.
--
--  3) O ZapFlows declara `plans` no /health desde que ganhou `account.activate_plan`,
--     mas o Cuscuz descartava essa parte da resposta. Sem catálogo não há como
--     dizer QUAL plano a oferta vende, e `payments.plan_code` nascia nulo.
-- =====================================================

-- ---------- 1. Qual regra decidiu o dono ----------
/*
 * Guardar a regra, e não só o texto de `routing_reason`, é o que permite
 * reclassificar com segurança: a oferta mapeada é o sinal mais forte, então
 * aprender uma oferta PODE sobrescrever o que o e-mail ou o gateway decidiram,
 * e NÃO pode sobrescrever uma atribuição manual — alguém olhou e decidiu.
 * Comparar strings livres de motivo para tomar essa decisão seria frágil.
 */
ALTER TABLE billing_events
  ADD COLUMN IF NOT EXISTS routing_rule text;

COMMENT ON COLUMN billing_events.routing_rule IS
  'Regra que atribuiu o produto, da mais forte para a mais fraca: manual, oferta, ref, email, gateway_unico. NULL = eventos anteriores a 0015.';

CREATE INDEX IF NOT EXISTS idx_billing_events_regra
  ON billing_events (routing_rule) WHERE routing_rule IS NOT NULL;

/*
 * Entrega como FATO, não como texto em `routing_reason`.
 *
 * Reatribuir o dono de um evento é seguro enquanto nada saiu daqui. Depois que
 * o Cuscuz escreveu no produto A, mudar a linha para o produto B deixaria o
 * banco afirmando algo que contradiz o que foi feito lá fora. Com a entrega
 * registrada em coluna, a reatribuição sabe a diferença entre "ainda dá para
 * corrigir" e "já foi, abre divergência para alguém olhar".
 */
ALTER TABLE billing_events
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS delivered_product_id uuid REFERENCES products(id) ON DELETE SET NULL;

-- ---------- 2. A oferta diz qual plano ela vende ----------
ALTER TABLE offers
  ADD COLUMN IF NOT EXISTS plan_code text,
  ADD COLUMN IF NOT EXISTS label text;

COMMENT ON COLUMN offers.plan_code IS
  'Código do plano DENTRO do produto (plans.code). É o que liga o que foi pago ao que precisa ser liberado.';

-- ---------- 3. Formato do id de usuário de cada produto ----------
/*
 * Os três produtos usam UUID em `profiles.id`. Em vez de cravar isso no código
 * do Cuscuz, fica em `products`: um SaaS futuro com id numérico ou slug declara
 * `any` e o resto continua funcionando sem deploy.
 */
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS external_user_id_format text NOT NULL DEFAULT 'uuid'
    CHECK (external_user_id_format IN ('uuid', 'any'));

COMMENT ON COLUMN products.external_user_id_format IS
  'Forma do profiles.id do produto. O ingresso só aceita o ?ref= do gateway como external_user_id quando ele casa com este formato.';

-- ---------- 4. Limpeza das contas envenenadas ----------
/*
 * NULL, e não um palpite: conta sem `external_user_id` é um estado legítimo que
 * a sincronização preenche com o id verdadeiro na próxima rodada. Deixar o ref
 * da Cakto ali é pior que não ter nada, porque parece válido.
 *
 * O ref não se perde: ele já está em `payments.ref_id` e em
 * `billing_events.ref_id`, que é onde dado de rastreamento do gateway pertence.
 */
WITH envenenadas AS (
  SELECT pa.id
  FROM product_accounts pa
  JOIN products p ON p.id = pa.product_id
  WHERE p.external_user_id_format = 'uuid'
    AND pa.external_user_id IS NOT NULL
    AND pa.external_user_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
)
UPDATE product_accounts
   SET external_user_id = NULL,
       -- Epoch, e não NULL: a coluna é NOT NULL (um NULL aqui aborta a
       -- migration inteira) e uma data antiga é o que faz a próxima
       -- sincronização tratar a conta como desatualizada e reconciliá-la.
       last_synced_at = to_timestamp(0)
 WHERE id IN (SELECT id FROM envenenadas);

-- ---------- 5. ZapFlows vende pela Cakto ----------
/*
 * `gateways: []` era verdade quando o ZapFlows não tinha faturamento. Ele já
 * recebe compra pela Cakto, e com a lista vazia a regra de fallback "único
 * produto que usa este gateway" nunca poderia escolhê-lo — todo evento de
 * oferta nova dele cairia como `unrouted`.
 */
UPDATE products
   SET architecture_json = jsonb_set(
         architecture_json,
         '{gateways}',
         '["cakto"]'::jsonb,
         true
       ),
       updated_at = now()
 WHERE slug = 'zapflows'
   AND COALESCE(jsonb_array_length(architecture_json->'gateways'), 0) = 0;

-- ---------- 6. Fila de e-mail disparada por TEMPLATE, não só por campanha ----------
/*
 * `email_templates.events` já diz em que evento cada template entra — é assim
 * que `welcome` sai numa compra aprovada. Mas a fila exigia uma campanha
 * (`campaign_id NOT NULL`), então o caminho template→evento não tinha onde ser
 * agendado e simplesmente nunca rodou: `email_logs` estava com zero linha.
 *
 * Campanha continua existindo para o que ela é boa — texto próprio, atraso,
 * régua de inadimplência. O template cobre o transacional, que é a maioria.
 */
ALTER TABLE email_event_schedule
  ALTER COLUMN campaign_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS template_key text,
  ADD COLUMN IF NOT EXISTS product_account_email text;

ALTER TABLE email_event_campaigns
  ADD COLUMN IF NOT EXISTS template_key text;

COMMENT ON COLUMN email_event_campaigns.template_key IS
  'Quando preenchido, a campanha RENDERIZA este template em vez do corpo próprio — é o que permite editar o texto num lugar só.';

/*
 * O índice antigo era UNIQUE (campaign_id, dedup_key). Dois problemas com o
 * caminho novo:
 *
 *  - com `campaign_id` nulo, NULLs são distintos entre si no Postgres e o
 *    dedup deixaria de valer justamente onde ele passou a importar;
 *  - trocar por COALESCE(campaign_id, …) resolveria no banco e quebraria no
 *    cliente: PostgREST não infere índice de EXPRESSÃO num ON CONFLICT, então
 *    o `upsert` do app falharia em tempo de execução.
 *
 * A saída é a chave carregar o escopo dentro dela — `tpl:<template>:<produto>:
 * <pedido>` e `camp:<campanha>:<pedido>` já são únicas por construção. Um
 * índice de COLUNA, que o PostgREST entende, passa a bastar.
 */
DROP INDEX IF EXISTS uq_schedule_dedup;
CREATE UNIQUE INDEX IF NOT EXISTS uq_schedule_dedup
  ON email_event_schedule (dedup_key);

ALTER TABLE email_event_schedule
  DROP CONSTRAINT IF EXISTS email_event_schedule_check_destino;
ALTER TABLE email_event_schedule
  ADD CONSTRAINT email_event_schedule_check_destino
  CHECK (campaign_id IS NOT NULL OR template_key IS NOT NULL);

-- ---------- 7. A marca do ZapFlows sai pela caixa que autentica ----------
/*
 * Enquanto o ZapFlows não tiver caixa própria, ele envia pela caixa do
 * ZapTurboMax. O nome visível vira "ZapFlows", mas o ENDEREÇO precisa continuar
 * no domínio que autentica: `From: @zapflows.com.br` saindo de uma caixa
 * `@zapturbomaxweb.com.br` desalinha DKIM e SPF, e o DMARC manda a mensagem
 * para spam ou a rejeita. Trocar só o nome é seguro; trocar o domínio não é.
 *
 * `reply_to` preserva o endereço do ZapFlows: quem responder fala com o
 * ZapFlows, mesmo o remetente sendo do outro domínio.
 */
UPDATE email_brands
   SET from_name = 'ZapFlows',
       from_email = 'suporte@zapturbomaxweb.com.br',
       reply_to = COALESCE(reply_to, 'suporte@zapflows.com.br'),
       updated_at = now()
 WHERE product_id = (SELECT id FROM products WHERE slug = 'zapflows');

-- ---------- 8. Templates deixam de cravar o nome de outro produto ----------
/*
 * Os templates nasceram de uma extração do ZapTurboMax e carregaram
 * "ZapturbomaxWeb" no texto. Num e-mail do ZapFlows isso aparece como o nome
 * errado para o cliente. `{{Marca}}` já é preenchido pela marca do produto em
 * `renderizarTemplate`, então a troca resolve para todos de uma vez — e os
 * templates DO ZapTurboMax continuam escrevendo "ZapturbomaxWeb", porque é o
 * nome da marca dele.
 */
UPDATE email_templates t
   SET subject   = replace(replace(t.subject,   'ZapturbomaxWeb', '{{Marca}}'), 'Zapturbomax', '{{Marca}}'),
       body_html = replace(replace(t.body_html, 'ZapturbomaxWeb', '{{Marca}}'), 'Zapturbomax', '{{Marca}}'),
       updated_at = now()
 WHERE t.product_id IS DISTINCT FROM (SELECT id FROM products WHERE slug = 'zapturbomax')
   AND (t.subject LIKE '%Zapturbomax%' OR t.body_html LIKE '%Zapturbomax%');

INSERT INTO schema_migrations (version, name) VALUES ('0015', 'roteamento_planos')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
