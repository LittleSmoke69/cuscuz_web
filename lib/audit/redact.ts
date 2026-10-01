/**
 * Redação por LISTA DE PERMITIDOS, não de proibidos.
 *
 * A diferença não é estilística. Uma lista de proibidos ('password', 'token',
 * 'secret'...) protege contra os nomes que alguém lembrou de escrever; o campo
 * novo que o produto passar a devolver amanhã entra inteiro no log. E há um
 * caso concreto esperando: `POST /api/admin/users` do GLeads devolve a senha
 * em claro no corpo da resposta, hoje, em produção. Se o conector gravar a
 * resposta na auditoria sem filtro, a senha vira linha permanente de log.
 *
 * Com lista de permitidos, campo desconhecido não passa — e aparece como
 * '[não auditado]', que é um convite explícito a decidir se ele deve entrar.
 */

/** Campos que podem ser gravados em before_json/after_json. */
const ALLOWED_KEYS = new Set<string>([
  'id',
  'email',
  'full_name',
  'phone',
  'role',
  'status',
  'job_title',
  'is_active',
  'plan_slug',
  'plan_code',
  'plan_id',
  'period_end',
  'current_period_end',
  'current_period_start',
  'subscription_status',
  'max_instances',
  'max_leads_per_day',
  'max_leads_per_day_desktop',
  'max_flows',
  'max_executions_day',
  'allow_ai',
  'external_user_id',
  'external_order_id',
  'product_slug',
  'product_id',
  'customer_id',
  'amount_cents',
  'currency',
  'payment_method',
  'paid_at',
  'delivery_mode',
  'contract_version',
  'capabilities_json',
  'kind',
  'fingerprint',
  'hint',
  'key_version',
  'applies_to',
  'cidr',
  'label',
  'reason',
  'created_at',
  'updated_at',
]);

const REDACTED = '[não auditado]';
const MAX_DEPTH = 4;
const MAX_STRING = 500;

export function redact(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;

  if (depth >= MAX_DEPTH) return REDACTED;

  if (Array.isArray(value)) {
    // 50 itens cobrem qualquer diff que um humano vá ler. Além disso é ruído
    // que só faz a tabela crescer.
    return value.slice(0, 50).map((v) => redact(v, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      out[key] = ALLOWED_KEYS.has(key) ? redact(v, depth + 1) : REDACTED;
    }
    return out;
  }

  // function, symbol, bigint — nada disso deveria chegar aqui.
  return REDACTED;
}

export function redactObject(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) return null;
  const out = redact(value);
  return typeof out === 'object' && out !== null && !Array.isArray(out)
    ? (out as Record<string, unknown>)
    : { value: out };
}
