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
