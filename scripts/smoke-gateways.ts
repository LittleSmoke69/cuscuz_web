/**
 * Verificação dos adaptadores de gateway. Não precisa de banco.
 *
 *   npx tsx scripts/smoke-gateways.ts
 *
 * O teste que mais importa aqui é o do sufixo de data na renovação Kiwify. A
 * Kiwify reaproveita o MESMO order_id da compra original (as cobranças ficam
 * aninhadas em Subscription.charges.completed), então sem o sufixo toda
 * renovação cai no dedup `(event, order_id)` e é descartada como duplicada —
 * o cliente paga, perde o acesso, e nada no log denuncia.
 */
import { normalizeKiwifyEvent } from '../lib/gateways/kiwify/normalize';
import {
  extractAmountCents,
  extractCustomer,
  extractOrderId,
  extractRefId,
} from '../lib/gateways/cakto/extract';
import { constantTimeEqual, verifyKiwifySignature } from '../lib/webhooks/verify';
import { normalizarCorpo } from '../lib/ingest/store-raw-event';
import { createHmac } from 'node:crypto';

let falhas = 0;
const check = (nome: string, cond: boolean, extra?: unknown) => {
  console.log(`${cond ? '✓' : '✗'} ${nome}`);
  if (!cond) {
    falhas++;
    if (extra !== undefined) console.log('   →', extra);
  }
};

// ─── Cakto ──────────────────────────────────────────────────────────────────
const cakto = {
  id: 'ORD-123',
  refId: '3b7f0c2e-0000-4000-8000-000000000001',
  total: 39.9,
  paidAt: '2026-10-01T12:00:00.000Z',
  payment: { method: 'pix' },
  offer: { id: 'xc789rd', name: 'ZapTurboMax + 3 instâncias' },
  customer: { name: 'Fulano de Tal', email: 'Fulano@Exemplo.COM', phone: '5511999998888' },
};

check('Cakto: order_id', extractOrderId(cakto) === 'ORD-123');
check('Cakto: refId', extractRefId(cakto) === cakto.refId);
check('Cakto: 39.90 reais vira 3990 centavos', extractAmountCents(cakto) === 3990, extractAmountCents(cakto));
check('Cakto: e-mail normalizado para minúsculo', extractCustomer(cakto).email === 'fulano@exemplo.com');

// Inteiro grande já é centavos (payload fora do padrão)
check('Cakto: inteiro grande tratado como centavos', extractAmountCents({ total: 390000 }) === 390000);

// order_id vindo da assinatura quando não há no topo
check('Cakto: cai para subscription.id', extractOrderId({ subscription: { id: 'SUB-9' } }) === 'SUB-9');

// ─── Kiwify: renovação ──────────────────────────────────────────────────────
const kiwifyRenovacao = {
  webhook_event_type: 'subscription_renewed',
  order_id: 'KWF-555',
  Commissions: { charge_amount: 4990 },
  Customer: { full_name: 'Ciclana', email: 'ciclana@exemplo.com', mobile: '5511888887777' },
  TrackingParameters: { s1: '9a1b0c2e-0000-4000-8000-000000000002' },
  Subscription: {
    id: 'SUBK-1',
    status: 'active',
    plan: { name: 'Mensal', frequency: 'monthly' },
    charges: { completed: [{ created_at: '2026-09-01 10:00', amount: 4990 }, { created_at: '2026-10-01 10:00', amount: 4990 }] },
  },
};

const renov = normalizeKiwifyEvent(kiwifyRenovacao);
check('Kiwify: evento vira o canônico Cakto', renov?.event === 'subscription_renewed', renov?.event);
check(
  'Kiwify: renovação ganha sufixo de data no order_id',
  renov?.data.order_id === 'KWF-555:2026-10-01',
  renov?.data.order_id,
);
check('Kiwify: usa a cobrança MAIS RECENTE para o sufixo', String(renov?.data.order_id).endsWith('2026-10-01'));
check('Kiwify: s1 vira refId', renov?.data.refId === kiwifyRenovacao.TrackingParameters.s1);
check('Kiwify: centavos viram reais (4990 -> 49.9)', renov?.data.total === 49.9, renov?.data.total);

// ─── Kiwify: compra comum NÃO leva sufixo ───────────────────────────────────
const kiwifyCompra = {
  webhook_event_type: 'order_approved',
  order_id: 'KWF-777',
  Commissions: { charge_amount: 1990 },
  Customer: { full_name: 'Beltrano', email: 'beltrano@exemplo.com' },
  approved_date: '2026-10-01 09:30',
};
const compra = normalizeKiwifyEvent(kiwifyCompra);
check('Kiwify: order_approved vira purchase_approved', compra?.event === 'purchase_approved');
check('Kiwify: compra comum NÃO ganha sufixo', compra?.data.order_id === 'KWF-777', compra?.data.order_id);

// Evento fora do mapa não é descartado
const desconhecido = normalizeKiwifyEvent({ webhook_event_type: 'algo_novo', order_id: 'X' });
check('Kiwify: evento desconhecido vira kiwify_<nome>', desconhecido?.event === 'kiwify_algo_novo', desconhecido?.event);

// ─── normalizarCorpo (o caminho real do handler) ────────────────────────────
const corpoCakto = JSON.stringify({ event: 'purchase_approved', data: cakto });
const n1 = normalizarCorpo('cakto', corpoCakto);
check('normalizarCorpo cakto: tipo do evento', n1.eventType === 'purchase_approved');
check('normalizarCorpo cakto: data preservada', extractOrderId(n1.data) === 'ORD-123');

const n2 = normalizarCorpo('kiwify', JSON.stringify(kiwifyRenovacao));
check('normalizarCorpo kiwify: sufixo preservado no caminho real', extractOrderId(n2.data) === 'KWF-555:2026-10-01', extractOrderId(n2.data));

const n3 = normalizarCorpo('cakto', 'isto não é json');
check('normalizarCorpo: corpo inválido vira evento auditável, não exceção', n3.eventType === 'cakto_invalido');

// ─── Assinatura ─────────────────────────────────────────────────────────────
const token = 'token-secreto-de-teste';
const corpo = '{"webhook_event_type":"order_approved","order_id":"A1"}';
const assinatura = createHmac('sha1', token).update(corpo, 'utf8').digest('hex');

check('HMAC Kiwify: assinatura correta passa', verifyKiwifySignature(corpo, assinatura, token));
check('HMAC Kiwify: corpo adulterado falha', !verifyKiwifySignature(corpo + ' ', assinatura, token));
check('HMAC Kiwify: token errado falha', !verifyKiwifySignature(corpo, assinatura, 'outro-token'));
check('HMAC Kiwify: assinatura vazia falha', !verifyKiwifySignature(corpo, '', token));
check('Comparação constante: iguais', constantTimeEqual('abc', 'abc'));
check('Comparação constante: diferentes', !constantTimeEqual('abc', 'abd'));
check('Comparação constante: tamanhos diferentes não estouram', !constantTimeEqual('a', 'aaaaaaaa'));

console.log(falhas === 0 ? '\nTodos passaram.' : `\n${falhas} FALHA(S).`);
process.exit(falhas === 0 ? 0 : 1);
