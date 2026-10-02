# Contrato do conector Cuscuz — v1

Para um SaaS entrar no painel, ele implementa estas rotas. O Cuscuz **nunca
abre conexão com o banco do produto** e **nunca presume o que existe do outro
lado**: ele pergunta no `/health` e obedece à resposta.

É isso que torna plugar o quarto produto um `INSERT`, não um deploy. Não existe
`if (produto === 'x')` em lugar nenhum do painel.

## Autenticação

Header `X-Internal-Api-Key` (ou `Authorization: Bearer`). **Nunca querystring** —
querystring vaza em log de acesso, em `Referer` e no histórico do navegador.

Três regras, e cada uma vem de um erro já cometido na casa:

| Regra | Por quê |
|---|---|
| Comparação em tempo constante | `a === b` vaza o segredo por tempo de resposta |
| **503** quando a chave não está configurada | É erro de implantação, não credencial errada. Com 401 o alerta não distingue "ninguém configurou" de "alguém tentou entrar" |
| Chave **própria por peer** | O ZapTurboMax e o GLeads compartilham uma chave hoje. Vazar uma vira acesso aos dois, e não dá para rotacionar um sem derrubar o outro |

## Rotas

### `GET /api/internal/cuscuz/v1/health` — obrigatória

É o handshake. O produto declara o que sabe fazer.

```jsonc
{
  "ok": true,
  "data": {
    "product_slug": "meusaas",
    "contract_versions": [1],
    "capabilities": ["export_users", "export_payments",
                     "export_subscriptions", "export_events"],
    "expiry_semantics": "materialized",       // ou "computed" — ver abaixo
    "period_rule": { "default_days": 30 },
    "counts": { "profiles": 1842 },
    "database_ok": true,
    "database_error": null,
    "server_time": "2026-10-02T01:00:00.000Z"
  }
}
```

**`capabilities` é carga útil, não enfeite.** O painel desabilita botão e a API
recusa com 409 a partir desse array. Declare só o que existe de verdade: o
ZapFlows não tem nenhum caminho de escrita em `user_settings`, então
`account.adjust_quota` fica de fora — declarar o que não se faz é como o painel
acaba com um botão que falha em silêncio.

**O banco vai em `try/catch`.** O health precisa responder *justamente* quando
algo está errado. Se uma falha de contagem derruba a rota, o Cuscuz vê "produto
fora do ar" sem distinguir aplicação caída de banco oscilando — e perde o resto
da resposta, que é o que diz a versão do contrato.

**`expiry_semantics`** evita divergência falsa na reconciliação:
- `materialized` — existe job que escreve `status = 'expired'`
- `computed` — a expiração só é calculada na leitura

No segundo caso, `status` continua `'active'` em conta vencida. É o caso do
GLeads. Sem esse campo, o Cuscuz acusaria divergência em toda assinatura
vencida dele, para sempre.

### `GET /api/internal/cuscuz/v1/{users,payments,subscriptions,billing-events}`

Opcionais, cada uma ligada à capacidade correspondente.

Query: `?since=<iso>&cursor=<opaco>&limit=<1..500>`

```jsonc
{ "ok": true, "data": { "items": [...], "next_cursor": "eyJ…", "has_more": true,
                        "server_time": "..." } }
```

#### Paginação por keyset, não por offset

Offset pula e repete linhas quando o conjunto muda durante a varredura — que é
exatamente o que uma tabela de pagamentos faz em produção.

O cursor é opaco para o Cuscuz: `base64url({c: created_at, i: id})`. A consulta é
`(created_at, id) > (c, i)`, que em PostgREST vira:

```ts
query.or(`created_at.gt.${c},and(created_at.eq.${c},id.gt.${i})`)
```

> **Cuidado com `updated_at` anulável.** No ZapTurboMax,
> `payments.updated_at` e `subscriptions.updated_at` não têm default. Ordenar
> por "última alteração" descartaria em silêncio toda linha nunca atualizada.
>
> A saída: filtrar `since` por `created_at >= since OR updated_at >= since`, e
> ordenar por `created_at`. Como cada rodada de sincronização começa **sem
> cursor**, uma linha antiga que foi alterada reaparece no início da varredura
> e é capturada. O cursor só avança dentro de uma mesma rodada.

#### O que NUNCA entra na projeção

`password_hash`, chaves de API, tokens, segredos de webhook. O conector precisa
de faturamento e identidade; mandar o resto só amplia o estrago de um vazamento
da chave, sem ganho nenhum.

Atenção ao caso real: o `POST /api/admin/users` do GLeads devolve a senha em
claro no corpo. Se uma projeção copiar um campo desses, ele vira linha
permanente de log do outro lado.

#### Campos esperados

```jsonc
// users
{"external_user_id","email","full_name","phone","role","is_active",
 "quota":{},"created_at","updated_at"}

// payments
{"external_order_id","external_user_id","gateway","status","amount_cents",
 "currency","payment_method","offer_name","external_plan_id","ref_id",
 "paid_at","refunded_at","chargedback_at","created_at","updated_at"}

// subscriptions
{"external_subscription_id","external_user_id","external_plan_id","status",
 "current_period_start","current_period_end","next_payment_date",
 "last_order_id","canceled_at","effective_active","created_at","updated_at"}

// billing-events  — nomes normalizados pelo contrato
{"external_event_id","event","gateway","env","order_id","processed_at",
 "error","created_at","payload":{"event":"...","data":{}}}
```

**`effective_active`** é "esta assinatura vale AGORA, segundo este produto". É o
campo que o Cuscuz compara, nunca `status` cru.

**`payload` na forma `{event, data}`** é a mesma que chega pelo webhook. Assim um
evento puxado e um recebido direto passam pelo mesmo caminho de normalização.

> **UUID de plano não é global.** GLeads e ZapTurboMax seedam os **mesmos**
> UUIDs (`free = …0001`) em bancos diferentes, com significados diferentes. Por
> isso `external_plan_id` é tratado como dado mapeado, e o Cuscuz chaveia plano
> por `(produto, código)`.

## Checklist para entrar

1. Copie `integracao/cuscuz-conector.ts` e adapte as projeções ao seu schema
2. Crie a rota de `/health` e as de exportação que fizerem sentido
3. Declare em `capabilities` **só o que existe**
4. `CUSCUZ_API_KEY` no ambiente (ou cofre) do produto
5. No Cuscuz: `INSERT INTO products (slug, name, base_url) …`
6. Cadastre a mesma chave: `POST /api/admin/products/<slug>/credentials`
   com `{"kind":"internal_api_key","value":"…"}`
7. `POST /api/admin/products/<slug>/handshake` — confirma e grava as capacidades
8. Webhook: **nada a fazer.** O endereço é um só por gateway, já está em
   `/painel/integracao` e atende todos os produtos. O que pode ser necessário é
   mapear a oferta — e isso se resolve sozinho: o primeiro evento de uma oferta
   nova fica "sem dono" na tela, você atribui uma vez e os seguintes já entram
   certos
9. `delivery_mode`: `shadow` → 7 dias de paridade → `replay_raw` → `apply`

Zero deploy no Cuscuz em qualquer um desses passos.

## Estado hoje

| Produto | Contrato | Exporta |
|---|---|---|
| **ZapTurboMax** | v1 | usuários, pagamentos, assinaturas, eventos |
| **ZapFlows** | v1 | usuários (não tem faturamento) |
| **GLeads** | v0 (rota legada) | eventos, via `/api/internal/webhook-events` |

A rota legada do GLeads tem teto de 100 e **não aceita `since`**: serve para o
fluxo recente, não para backfill. Implementar o contrato v1 nele é o que
destrava o histórico.
