/**
 * Extração dos campos canônicos do payload Cakto.
 *
 * Porte focado de zapturnomaxweb/lib/billing/cakto-order-helpers.ts: aqui só
 * precisamos do que identifica e descreve o evento. A resolução de PLANO e de
 * COTA fica de fora de propósito — ela mora no produto, é cheia de regra
 * específica (tiers por valor pago com tolerância de centavos, nome de oferta,
 * instâncias aditivas) e centralizá-la seria assumir uma decisão que o Cuscuz
 * não deve tomar.
 */

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function pick(src: Record<string, unknown> | null, ...keys: string[]): string | null {
  if (!src) return null;
  for (const k of keys) {
    const v = src[k];
    if (v == null) continue;
    const s = String(v).trim();
    if (s) return s;
  }
  return null;
}

/** `data.id` → `order_id` → `orderId` → `subscription.id`. Mesma ordem do ZapTurboMax. */
export function extractOrderId(data: Record<string, unknown>): string | null {
  const top = pick(data, 'id', 'order_id', 'orderId');
  if (top) return top;
  const sub = isObj(data.subscription) ? data.subscription : null;
  return pick(sub, 'id');
}

/** `?ref=` da Cakto; a Kiwify vira `refId` no normalizador antes de chegar aqui. */
export function extractRefId(data: Record<string, unknown>): string | null {
  return pick(data, 'refId', 'ref_id');
}

export function extractOfferId(data: Record<string, unknown>): string | null {
  const offer = isObj(data.offer) ? data.offer : null;
  return pick(offer, 'id');
}

export function extractOfferName(data: Record<string, unknown>): string | null {
  const offer = isObj(data.offer) ? data.offer : null;
  const product = isObj(data.product) ? data.product : null;
  return pick(offer, 'name') ?? pick(product, 'name') ?? pick(data, 'offerName', 'productName');
}

export interface CaktoCustomer {
  name: string | null;
  email: string | null;
  phone: string | null;
  docNumber: string | null;
}

/**
 * O comprador vem de vários lugares dependendo do evento: `customer`,
 * `subscription.customer`, `Customer` (Kiwify) e campos soltos no
 * checkout_abandonment. Juntar tudo evita perder o e-mail — que é a única
 * chave de identidade entre os produtos.
 */
export function extractCustomer(data: Record<string, unknown>): CaktoCustomer {
  const base = isObj(data.customer) ? data.customer : {};
  const kiwi = isObj(data.Customer) ? data.Customer : {};
  const sub = isObj(data.subscription) ? data.subscription : null;
  const subCust = sub && isObj(sub.customer) ? sub.customer : {};

  const soltos: Record<string, unknown> = {};
  const nomeSolto = pick(data, 'customerName', 'name', 'full_name');
  if (nomeSolto) soltos.name = nomeSolto;
  const emailSolto = pick(data, 'customerEmail');
  if (emailSolto) soltos.email = emailSolto;
  const foneSolto = pick(data, 'phone', 'cellphone', 'mobile', 'customerPhone', 'customerCellphone');
  if (foneSolto) soltos.phone = foneSolto;

  const src = { ...base, ...kiwi, ...subCust, ...soltos };

  const completo = pick(src, 'full_name', 'name', 'customerName');
  const composto = [pick(src, 'firstName', 'first_name'), pick(src, 'lastName', 'last_name')]
    .filter(Boolean)
    .join(' ')
    .trim();
  const email = pick(src, 'email', 'mail');

  return {
    name: completo || composto || null,
    email: email ? email.toLowerCase() : null,
    phone: pick(src, 'phone', 'mobile', 'telefone', 'phoneNumber', 'cellphone'),
    docNumber: pick(src, 'docNumber', 'doc_number', 'document', 'cpf', 'cnpj'),
  };
}

/**
 * Total em centavos.
 *
 * A heurística do inteiro grande vem do ZapTurboMax e existe porque os dois
 * gateways discordam: a Cakto manda reais (`39.90`) e a Kiwify manda centavos.
 * O normalizador da Kiwify já converte para reais antes de chegar aqui, mas o
 * guarda permanece — é barato e cobre payload fora do padrão.
 */
export function extractAmountCents(data: Record<string, unknown>): number | null {
  const raw = data.total ?? data.amount;
  if (raw == null) return null;
  const n = typeof raw === 'string' ? parseFloat(raw.replace(',', '.')) : Number(raw);
  if (!Number.isFinite(n)) return null;
  if (Number.isInteger(n) && n > 100_000) return n;
  return Math.round(n * 100);
}

export function extractPaymentMethod(data: Record<string, unknown>): string | null {
  const p = isObj(data.payment) ? data.payment : null;
  const raw = pick(p, 'method', 'type') ?? pick(data, 'payment_method', 'paymentMethod');
  if (!raw) return null;
  const s = raw.toLowerCase().replace(/[\s-]/g, '_');
  if (['pix', 'credit_card', 'boleto', 'picpay'].includes(s)) return s;
  if (s === 'creditcard' || s === 'card') return 'credit_card';
  return raw.slice(0, 48);
}

export function extractPaidAt(data: Record<string, unknown>): string | null {
  const raw = pick(data, 'paidAt', 'paid_at', 'createdAt', 'created_at');
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
