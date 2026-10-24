# Migrations

Dois conjuntos, com destinos diferentes.

## `migrations/NNNN_*.sql` — banco do Cuscuz

Aplicadas à mão no SQL editor do Supabase do Cuscuz, em ordem numérica. Toda
migration termina inserindo a própria linha em `schema_migrations`.

Antes de rodar qualquer coisa:

```sql
SELECT version, name, applied_at FROM schema_migrations ORDER BY version;
```

| | |
|---|---|
| `0000` | registro de migrations aplicadas |
| `0001` | usuários do painel, sessões, auditoria, allowlist, rate limit |
| `0002` | registro de produtos e histórico de saúde |
| `0003` | cofre de credenciais (schema `vault_app`) |
| `0004` | gateways, webhooks e eventos de faturamento |
| `0005` | armazém: clientes, contas, planos, pagamentos, assinaturas |
| `0006` | matriz de arquitetura dos SaaS |
| `0007` | webhook único, com roteamento pelo conteúdo |
| `0008` | token único para todos os gateways |
| `0009` | motor de e-mail: marcas, contas SMTP, templates, campanhas |
| `0010` | semente dos templates extraídos do ZapTurboMax |
| `0011` | índices que o upsert do PostgREST consegue inferir |
| `0012` | conjunto independente de templates por produto |
| `0013` | contadores de evento numa ida só ao banco |
| `0014` | funções da visão geral e do faturamento |
| `0015` | regra de roteamento, formato do id de usuário, planos e fila de e-mail |
| `0016` | quem envia o e-mail de cada produto; marca do GLeads |
| `0017` | template de reembolso solicitado, um texto por SaaS |
| `0019` | `provisionar_produto`; cadastro de B2B Extrator, AdsMax e LigZap |
| `0020` | templates próprios do B2B Extrator; o Cuscuz passa a enviar o e-mail dele |
| `0021` | boas-vindas do B2B com a senha inicial padrão do produto |
| `0022` | audiências e disparo em massa (listas, disparos, origem `broadcast_id` na fila) |
| `0023` | audiência "clientes do produto": eventos e contas numa seleção só |
| `0024` | logo do B2B Extractor Web no topo dos templates dele; nova recuperação de senha |
| `0025` | carrinho abandonado do B2B Extractor Web |
| `0026` | carrinho abandonado do ZapFlows |
| `0027` | endereço do ZapFlows na marca de e-mail (`zapflows.online`) |
| `0028` | suporte e resposta do ZapFlows em `@zapflows.online` |

### Depois da `0015`

A migration conserta dados além de criar colunas. Confira o que ela mexeu:

```sql
-- contas que tinham o ?ref= do gateway no lugar do id do produto
SELECT p.slug, count(*) FROM product_accounts pa JOIN products p ON p.id = pa.product_id
WHERE pa.external_user_id IS NULL GROUP BY p.slug;

-- eventos cujo dono contradiz a oferta (deve voltar vazio depois do reparo)
SELECT e.id, e.external_offer_id, e.routing_rule
FROM billing_events e JOIN offers o
  ON o.gateway_id = e.gateway_id AND o.external_offer_id = e.external_offer_id
WHERE o.product_id IS NOT NULL AND e.product_id IS DISTINCT FROM o.product_id;
```

Depois rode, nesta ordem:

```bash
npx tsx scripts/repara-roteamento.ts              # mostra o que faria
npx tsx scripts/repara-roteamento.ts --executa --reprocessa
```

### Depois da `0003`

1. Troque `<SENHA_FORTE_AQUI>` **antes** de executar, e guarde a URL resultante
   em `VAULT_DATABASE_URL` no cofre.
2. Confirme que `PGRST_DB_SCHEMAS` não contém `vault_app`. O padrão do Supabase
   self-hosted é `public,storage,graphql_public` — se `vault_app` entrar ali, o
   ciphertext passa a ser legível por HTTP e a principal proteção do cofre cai.

## `migrations/products/<slug>/*.sql` — bancos DOS PRODUTOS

Aplicadas à mão no SQL editor **de cada produto**, não no do Cuscuz.

Elas moram aqui, e não no repositório do produto, por um motivo concreto: o
`core-guard` do ZapTurboMax exige aprovação do dono em qualquer PR que toque
`app/api/`, `lib/middleware/`, `lib/services/`, `migrations/`, `scripts/`,
`.github/workflows/` ou **qualquer `.md`**. Não existe PR isento lá. Mantendo o
SQL deste lado, a fase 1 inteira — o espelho de leitura que gera o painel
consolidado — acontece sem abrir um único PR em nenhum dos três produtos.

O que esses arquivos criam em cada banco de produto:

- o papel `cuscuz_reader`, com `LOGIN`, `NOINHERIT` e limite de conexões;
- o schema `cuscuz` com as views `v_accounts`, `v_subscriptions`, `v_payments`
  e, onde existir, `v_emails`;
- `GRANT SELECT` só nessas views, e `REVOKE ALL` no schema `public`.

**A view é o contrato.** Quando o ZapTurboMax renomear uma coluna, conserta-se a
definição da view dentro do banco dele e o Cuscuz não percebe nada. Um papel com
`SELECT` em quatro views também é categoricamente mais fraco que entregar ao
Cuscuz a chave service-role de cada produto.

Escrita **nunca** passa por aqui. Escrita é HTTP, pelo conector, para que
`applyPlanBySlug`, o hash de senha e os efeitos colaterais de cota do produto
continuem rodando.
