/**
 * ⚠️ PORTE LITERAL de zapturnomaxweb/lib/kiwify/normalize.ts. NÃO REESCREVER.
 *
 * O detalhe que parece decoração e não é: em `subscription_renewed` o
 * `order_id` recebe o sufixo `:AAAA-MM-DD` da última cobrança. A Kiwify
 * reaproveita o MESMO order_id da compra original (as cobranças ficam
 * aninhadas em Subscription.charges.completed), então sem o sufixo toda
 * renovação cai no dedup `(event, order_id)` e é descartada como duplicada —
 * o cliente paga e perde o acesso, em silêncio.
 *
 * Qualquer mudança aqui tem que ser conferida contra payloads reais de
 * `webhook_events_cakto WHERE source = 'kiwify'` no banco do ZapTurboMax.
 */
import { canonicalEventFromKiwify } from '@/lib/gateways/kiwify/types';

/**
 * Adapter Kiwify → formato canônico do pipeline de billing (mesmo shape do payload Cakto).
 *
 * Diferenças de formato tratadas AQUI para o restante do pipeline não mudar:
 * - `webhook_event_type` (order_approved, ...) → nomes canônicos (purchase_approved, ...);
 * - valores em CENTAVOS inteiros (`Commissions.charge_amount`) → reais decimais em `total`,
 *   como a Cakto envia (`parseAmountCents` volta a multiplicar por 100);
 * - `Customer.mobile/full_name/CPF|cnpj` → `customer.phone/name/docNumber`;
 * - `TrackingParameters.s1|s2|s3` → `refId` (user_id anexado na URL de checkout);
 * - datas "YYYY-MM-DD HH:mm" (sem timezone; painel Kiwify envia UTC) → ISO;
 * - renovação de assinatura reaproveita o MESMO `order_id` da compra original (as cobranças
 *   ficam aninhadas em `Subscription.charges.completed`) → o id recebe sufixo com a data da
 *   última cobrança para não cair no dedup (event, order_id) nem sobrescrever o pagamento
 *   original em `payments`.
 */

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Payload Kiwify: tem `webhook_event_type` + identificação de pedido/assinatura. */
export function isKiwifyPayload(payload: unknown): payload is Record<string, unknown> {
  if (!isPlainObject(payload)) return false;
  if (typeof payload.webhook_event_type !== 'string' || !payload.webhook_event_type.trim()) {
    return false;
  }
  return (
    payload.order_id != null ||
    payload.order_ref != null ||
    payload.subscription_id != null ||
    isPlainObject(payload.Subscription)
  );
}

/** "2026-07-17 01:32" (UTC sem timezone) → "2026-07-17T01:32:00Z"; ISO passa direto. */
function kiwifyDateToIso(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim();
  if (!t) return null;
  if (t.includes('T')) return t;
  const m = t.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})(:\d{2})?$/);
  if (m) return `${m[1]}T${m[2]}${m[3] ?? ':00'}Z`;
  return t;
}

/** Centavos inteiros (Kiwify) → reais decimais (formato Cakto). */
function centsToReais(raw: unknown): number | null {
  const n =
    typeof raw === 'string' ? parseInt(raw, 10) : typeof raw === 'number' ? raw : NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n) / 100;
}

function pickString(src: Record<string, unknown> | null, ...keys: string[]): string | null {
  if (!src) return null;
  for (const k of keys) {
    const v = src[k];
    if (v == null) continue;
    const s = String(v).trim();
    if (s) return s;
  }
  return null;
}

type KiwifyCharge = { amount?: unknown; created_at?: unknown };

/** Última cobrança concluída em `Subscription.charges.completed` (renovações). */
function lastCompletedCharge(sub: Record<string, unknown> | null): KiwifyCharge | null {
  if (!sub || !isPlainObject(sub.charges)) return null;
  const completed = (sub.charges as Record<string, unknown>).completed;
  if (!Array.isArray(completed) || completed.length === 0) return null;
  let latest: KiwifyCharge | null = null;
  let latestMs = -Infinity;
  for (const c of completed) {
    if (!isPlainObject(c)) continue;
    const iso = kiwifyDateToIso(c.created_at);
    const ms = iso ? new Date(iso).getTime() : NaN;
    if (Number.isFinite(ms) && ms >= latestMs) {
      latestMs = ms;
      latest = c as KiwifyCharge;
    } else if (latest == null) {
      latest = c as KiwifyCharge;
    }
  }
  return latest;
}

/**
 * Converte um payload Kiwify em `{ event, data }` no formato canônico (Cakto).
 * Retorna null se o payload não for Kiwify ou o evento for desconhecido.
 * `data` preserva todos os campos originais (viram `details_json` do pagamento).
 */
export function normalizeKiwifyEvent(payload: unknown): {
  event: string;
  data: Record<string, unknown>;
} | null {
  if (!isKiwifyPayload(payload)) return null;
  const rawEvent = String(payload.webhook_event_type).trim().toLowerCase().replace(/-/g, '_');
  // Evento fora do mapa NÃO é descartado: entra na auditoria como `kiwify_<nome>`
  // (o dispatch loga "evento desconhecido" e marca processado, sem ação de billing).
  const event = canonicalEventFromKiwify(rawEvent) ?? `kiwify_${rawEvent}`;

  const productSrc = isPlainObject(payload.Product) ? payload.Product : null;
  const sub = isPlainObject(payload.Subscription) ? payload.Subscription : null;
  const plan = sub && isPlainObject(sub.plan) ? (sub.plan as Record<string, unknown>) : null;
  const commissions = isPlainObject(payload.Commissions) ? payload.Commissions : null;
  const cust = isPlainObject(payload.Customer) ? payload.Customer : null;
  const tracking = isPlainObject(payload.TrackingParameters) ? payload.TrackingParameters : null;
  const charge = lastCompletedCharge(sub);

  const refId = pickString(tracking, 's1', 's2', 's3');
  const baseOrderId = pickString(payload, 'order_id', 'order_ref');

  let paidAtIso =
    kiwifyDateToIso(payload.approved_date) ??
    (charge ? kiwifyDateToIso(charge.created_at) : null) ??
    kiwifyDateToIso(payload.updated_at) ??
    kiwifyDateToIso(payload.created_at);

  // Valor pago pelo cliente: SEMPRE Commissions.charge_amount. O amount das cobranças em
  // Subscription.charges.completed é o LÍQUIDO do produtor (= my_commission) — só último recurso.
  const totalReais =
    centsToReais(commissions?.charge_amount) ??
    centsToReais(commissions?.product_base_price) ??
    (charge ? centsToReais(charge.amount) : null);

  let orderId = baseOrderId;
  if (event === 'subscription_renewed') {
    const chargeIso = charge ? kiwifyDateToIso(charge.created_at) : null;
    if (chargeIso) paidAtIso = chargeIso;
    const stamp = (chargeIso ?? paidAtIso ?? '').slice(0, 10);
    if (baseOrderId && stamp) orderId = `${baseOrderId}:${stamp}`;
  }

  const productId = pickString(productSrc, 'product_id', 'id');
  const productName = pickString(productSrc, 'product_name', 'name');
  const planName = pickString(plan, 'name');
  const frequency = (pickString(plan, 'frequency') || '').toLowerCase();
  const interval =
    frequency.includes('year') || frequency.includes('annual') || frequency.includes('anual')
      ? 'year'
      : 'month';

  const subscriptionId = pickString(sub, 'id') ?? pickString(payload, 'subscription_id');
  const subscriptionStatus = pickString(sub, 'status');

  const checkoutUrl =
    pickString(payload, 'checkout_link', 'checkoutLink', 'checkout_url', 'checkoutUrl') ||
    pickString(productSrc, 'checkout_link', 'checkout_url', 'checkoutUrl');
  const nextPayment =
    pickString(sub, 'next_payment', 'next_payment_date') ||
    pickString(payload, 'next_payment', 'next_payment_date');

  const data: Record<string, unknown> = {
    ...payload,
    ...(orderId ? { id: orderId, order_id: orderId } : {}),
    ...(refId ? { refId } : {}),
    ...(payload.order_status != null ? { status: String(payload.order_status) } : {}),
    ...(paidAtIso ? { paidAt: paidAtIso } : {}),
    ...(totalReais != null ? { total: totalReais } : {}),
    ...(checkoutUrl ? { checkoutUrl } : {}),
    product: {
      ...(productId ? { id: productId } : {}),
      ...(productName ? { name: productName } : {}),
    },
    offer: {
      ...(productId ? { id: productId } : {}),
      ...(planName || productName ? { name: planName ?? productName } : {}),
      interval,
    },
    customer: {
      ...(pickString(cust, 'full_name', 'name', 'first_name')
        ? {
            name:
              pickString(cust, 'full_name', 'name') ||
              [pickString(cust, 'first_name'), pickString(cust, 'last_name')].filter(Boolean).join(' '),
          }
        : {}),
      ...(pickString(cust, 'email') ? { email: pickString(cust, 'email') } : {}),
      ...(pickString(cust, 'mobile', 'phone') ? { phone: pickString(cust, 'mobile', 'phone') } : {}),
      ...(pickString(cust, 'cpf', 'CPF', 'cnpj') ? { docNumber: pickString(cust, 'cpf', 'CPF', 'cnpj') } : {}),
    },
    ...(subscriptionId
      ? {
          subscription: {
            id: subscriptionId,
            ...(subscriptionStatus ? { status: subscriptionStatus } : {}),
            ...(nextPayment ? { next_payment_date: nextPayment } : {}),
          },
        }
      : {}),
  };

  return { event, data };
}
