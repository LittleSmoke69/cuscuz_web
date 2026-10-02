/**
 * Mapa de eventos Kiwify (`webhook_event_type`) → evento canônico do pipeline de billing.
 * O pipeline (process-cakto-event) trabalha com os nomes Cakto; a Kiwify entra por adapter.
 */
export const KIWIFY_EVENT_TO_CANONICAL: Record<string, string> = {
  order_approved: 'purchase_approved',
  order_rejected: 'purchase_refused',
  order_refunded: 'refund',
  chargeback: 'chargeback',
  order_chargedback: 'chargeback',
  subscription_canceled: 'subscription_canceled',
  subscription_late: 'subscription_renewal_refused',
  subscription_renewed: 'subscription_renewed',
  pix_created: 'pix_gerado',
  billet_created: 'boleto_gerado',
  boleto_created: 'boleto_gerado',
  abandoned_cart: 'checkout_abandonment',
  checkout_abandoned: 'checkout_abandonment',
};

/** Normaliza o nome do evento Kiwify e devolve o evento canônico, ou null se desconhecido. */
export function canonicalEventFromKiwify(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const n = raw.trim().toLowerCase().replace(/-/g, '_');
  return KIWIFY_EVENT_TO_CANONICAL[n] ?? null;
}
