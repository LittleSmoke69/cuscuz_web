/**
 * Tipo marcado para segredos decifrados.
 *
 * O vazamento realista de credencial não é dump de banco — é um
 * `return ok({ product })` onde `product` carregava a chave junto, ou um
 * `console.log(config)` num debug que ficou. O GLeads tem exatamente esse bug
 * hoje: `GET /api/admin/webhook` devolve o `CAKTO_WEBHOOK_TOKEN` no corpo JSON
 * para qualquer papel admin, inclusive `dono_banca`.
 *
 * `Secret` torna isso impossível por construção: serializar devolve
 * '[redacted]', interpolar em string devolve '[redacted]', e o valor real só
 * sai por `.reveal()`, que é fácil de auditar com um grep.
 */
export class Secret {
  readonly #value: string;

  /** Rótulo para log e mensagem de erro. Nunca contém o segredo. */
  readonly label: string;

  constructor(value: string, label: string) {
    this.#value = value;
    this.label = label;
  }

  /** O valor em claro. Único caminho de saída — `grep -rn '\.reveal()'` audita todos. */
  reveal(): string {
    return this.#value;
  }

  /** Últimos 4 caracteres, para a UI confirmar "é esta chave mesmo" sem expô-la. */
  hint(): string {
    const v = this.#value;
    return v.length <= 4 ? '••••' : `••••${v.slice(-4)}`;
  }

  get length(): number {
    return this.#value.length;
  }

  toString(): string {
    return '[redacted]';
  }

  toJSON(): string {
    return '[redacted]';
  }

  /** Cobre `${secret}` e `console.log(secret)` no Node. */
  [Symbol.toPrimitive](): string {
    return '[redacted]';
  }

  get [Symbol.toStringTag](): string {
    return 'Secret';
  }
}

/** Inspeção no Node (`console.log`, `util.inspect`) também sai redigida. */
Object.defineProperty(Secret.prototype, Symbol.for('nodejs.util.inspect.custom'), {
  value: function (this: Secret) {
    return `Secret(${this.label}: [redacted])`;
  },
  enumerable: false,
});
