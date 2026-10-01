# Cuscuz — painel central da agência

Painel de gestão da **Cuscuz Com Marketing** acima dos SaaS da casa
(ZapTurboMax, GLeads, ZapFlows) e dos que vierem. Mais o site institucional,
no mesmo app e separado por route group.

O que ele centraliza: faturamento e assinantes dos três produtos, o ingresso dos
webhooks de pagamento, a automação de e-mail e as ações administrativas que
hoje exigem abrir três painéis diferentes.

O que ele **não** faz: substituir o admin de nenhum produto. Os três `/admin`
continuam funcionando intactos. O Cuscuz é aditivo.

## Stack

Next 16 (App Router, `output: 'standalone'`) · Supabase self-hosted próprio ·
TypeScript `strict` · Tailwind v4 · Docker Compose atrás do nginx do host.

Mesma gramática dos outros três projetos, com três desvios deliberados:

| | Cuscuz | Produtos |
|---|---|---|
| Erros de tipo na build | quebram | o ZTM tem `ignoreBuildErrors: true` |
| Segredos | cofre externo; `env` em produção só declarado e provisório | `.env` na VPS |
| Sessão | 60 min deslizantes, teto de 12 h, revogável, TOTP obrigatório | JWT de 30 dias sem revogação |

O motivo dos três é o mesmo: uma sessão aqui é, por transitividade, sessão nos
três SaaS, e este banco guarda as credenciais de todos eles.

## Rodar local

```bash
npm install
cp .env.example .env     # preencha SECRETS_PROVIDER=env para desenvolvimento
npm run dev
```

Em desenvolvimento, `SECRETS_PROVIDER=env` lê os segredos do próprio `.env`.
Em produção só vale com `SECRETS_PROVIDER=env` declarado, como solução
provisória até o cofre externo — o boot avisa no log. Ver `lib/config/secrets.ts`.

Segredos necessários (no cofre, ou no `.env` em dev):

```
SUPABASE_URL  SUPABASE_SERVICE_ROLE_KEY  JWT_SECRET
CREDENTIALS_MASTER_KEY     # openssl rand -base64 32
VAULT_DATABASE_URL         # postgres://cuscuz_app:...@host:5432/postgres
```

## Instalação do banco

As migrations são aplicadas à mão no SQL editor do Supabase, **em ordem**, como
nos outros três projetos. A diferença é que aqui existe um registro do que já
foi aplicado:

```sql
SELECT version, name, applied_at FROM schema_migrations ORDER BY version;
```

Toda migration nova termina inserindo a própria linha. Antes de rodar qualquer
coisa, confira essa consulta.

Depois da `0003_vault.sql`, duas conferências que não dá para pular:

1. Troque `<SENHA_FORTE_AQUI>` do papel `cuscuz_app` antes de executar, e guarde
   a URL resultante em `VAULT_DATABASE_URL`.
2. Confirme que `PGRST_DB_SCHEMAS` **não** contém `vault_app`. É isso que torna
   o cofre inalcançável por HTTP, inclusive com a chave service-role — a
   garantia vem da configuração, não de nenhuma linha de código.

Primeiro usuário:

```bash
npm run seed:owner -- --email voce@dominio.com --nome "Seu Nome"
```

Não existe rota `/register`. No primeiro login o painel pede o cadastro do TOTP
e devolve dez códigos de recuperação, uma única vez. **Imprima e guarde fora do
computador**: hoje há um único `owner`, e perder o celular sem eles significa
recuperar a conta direto no banco.

## Como as peças se encaixam

```
lib/config/secrets.ts     cofre externo → memória, no boot (instrumentation.ts)
lib/vault/                credenciais dos produtos: AES-256-GCM, schema vault_app
lib/auth/                 JWT com sid, sessões no banco, TOTP, matriz de capacidades
lib/middleware/           autenticação, rate limit em Postgres, allowlist de IP
lib/audit/                auditoria append-only, redação por lista de permitidos
app/(site)/               site institucional, público
app/(painel)/             painel, atrás de sessão
migrations/               SQL do banco do Cuscuz
migrations/products/      SQL aplicado nos bancos DOS PRODUTOS (fase 1)
```

Regra que vale a pena manter: **nenhuma página passa de ~300 linhas**. O
`app/admin/page.tsx` do ZapTurboMax tem 5291 e é o que acontece quando essa
regra não existe. Busca de dados em `app/api/**`, renderização em
`components/**`.

## Segurança — o que não é negociável

- **Nenhuma rota devolve credencial em claro.** Existe `POST` de credencial,
  não existe `GET`. A UI mostra `hint` + `fingerprint` + idade. O
  `GET /api/admin/webhook` do GLeads, que devolve o `CAKTO_WEBHOOK_TOKEN` no
  corpo para qualquer `dono_banca`, é o exemplo concreto do que evitar.
- **O tipo `Secret` não serializa.** `toJSON()` e `toString()` devolvem
  `[redacted]`; o valor sai só por `.reveal()`, que um grep audita.
- **Auditoria falha fechada.** Se a linha de auditoria não abre, a ação não
  acontece. Escrita em produto sem registro é pior que escrita que não ocorreu.
- **Redação por lista de permitidos**, nunca de proibidos — `POST
  /api/admin/users` do GLeads devolve senha em claro, e uma lista de proibidos
  não a pegaria.
- **O `middleware.ts` é decorativo.** Só redireciona. Toda checagem real vive
  em `lib/middleware/auth.ts`, dentro das rotas.
- Recomendado, e vale mais que tudo acima: o painel atrás de **Cloudflare
  Access ou Tailscale**. Ele não tem usuário anônimo e não precisa estar na
  internet aberta.

## Fases

| | | Estado |
|---|---|---|
| 0 | Fundação: autenticação, auditoria, cofre, site | em andamento |
| 1 | Espelho read-only dos três bancos → painel consolidado | planejada |
| 2 | Webhook único (sombra → `replay_raw` → apply) | planejada |
| 3 | Central de e-mail (GLeads e ZapFlows primeiro) | planejada |
| 4 | Conector de escrita, operações e alertas | planejada |
| 5 | ZTM migra o e-mail, identidade, SSO | planejada |

Plano completo e as armadilhas de cada fase:
`~/.claude/plans/quero-criar-o-sistema-sleepy-puzzle.md`.
