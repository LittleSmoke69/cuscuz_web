# Kit de integração

Para plugar um SaaS novo no Cuscuz.

- **`cuscuz-conector.ts`** — copie para o produto, ajuste as projeções ao schema
  dele e exponha as rotas. Sem dependência do código do Cuscuz: o acoplamento é
  o contrato, não a biblioteca.
- **`../docs/CONTRATO-CONECTOR.md`** — a especificação, o checklist de entrada e
  as armadilhas que já custaram caro aqui.

Implementações reais para olhar de lado:

| | Onde | Serve de exemplo de |
|---|---|---|
| ZapTurboMax | `zapturnomaxweb/lib/cuscuz/` | contrato completo, com faturamento |
| ZapFlows | `zapflows/lib/cuscuz/` | o caso mínimo: só usuários |

No ZapTurboMax repare onde o código mora: `lib/cuscuz/`, e não
`lib/middleware/` ou `lib/services/`. O `core-guard` daquele repositório exige
aprovação do dono em qualquer PR que toque `app/api/`, `lib/middleware/`,
`lib/services/`, `migrations/`, `scripts/` ou **qualquer `.md`**. Mantendo a
lógica fora desses caminhos, só os arquivos de rota ficam na fila — e eles têm
umas 12 linhas cada.
