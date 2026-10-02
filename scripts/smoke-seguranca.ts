/**
 * Invariantes de segurança. Não precisa de banco.
 *
 *   npm run smoke:seguranca
 *
 * Codifica o que foi verificado à mão na revisão, para não regredir em
 * silêncio. Cada caso corresponde a um erro que EXISTE em produção em algum
 * dos produtos — não são hipóteses.
 */
import { Secret } from '../lib/vault/secret';
import {
  CAPABILITIES,
  capabilitiesFor,
  hasCapability,
  isIpRestricted,
  type Capability,
} from '../lib/auth/capabilities';
import { montarUrlsDoGateway, type Gateway } from '../lib/gateways/registry';
import { redactObject } from '../lib/audit/redact';

let falhas = 0;
const check = (nome: string, cond: boolean, extra?: unknown) => {
  console.log(`${cond ? '✓' : '✗'} ${nome}`);
  if (!cond) { falhas++; if (extra !== undefined) console.log('   →', extra); }
};

const SEGREDO = 'chave-super-secreta-abcdef123456';
const s = new Secret(SEGREDO, 'teste');

// ─── O tipo Secret não vaza por nenhum caminho de serialização ──────────────
//
// O GLeads tem este bug hoje: GET /api/admin/webhook devolve o
// CAKTO_WEBHOOK_TOKEN no corpo JSON. O vazamento realista não é dump de banco
// — é um objeto que carregava a chave junto indo para uma resposta.
check('JSON.stringify não vaza', !JSON.stringify({ s }).includes(SEGREDO));
check('JSON.stringify aninhado não vaza', !JSON.stringify({ a: { b: [s] } }).includes(SEGREDO));
check('template string não vaza', !`${s}`.includes(SEGREDO));
check('String() não vaza', !String(s).includes(SEGREDO));
check('concatenação não vaza', !('x' + s).includes(SEGREDO));
check('toString() não vaza', !s.toString().includes(SEGREDO));
check('hint mostra só o fim', s.hint() === '••••3456');
check('reveal() devolve o valor (único caminho)', s.reveal() === SEGREDO);

// ─── Matriz de capacidades ──────────────────────────────────────────────────
check('só owner escreve credencial',
  hasCapability('owner', 'credential.write') &&
  !hasCapability('staff', 'credential.write') &&
  !hasCapability('analyst', 'credential.write') &&
  !hasCapability('readonly', 'credential.write'));

check('readonly NÃO vê PII do cliente', !hasCapability('readonly', 'customer.pii'));
check('readonly NÃO escreve em cliente', !hasCapability('readonly', 'customer.write'));
check('readonly NÃO lê faturamento', !hasCapability('readonly', 'billing.read'));
check('analyst lê mas não escreve',
  hasCapability('analyst', 'billing.read') && !hasCapability('analyst', 'customer.write'));
check('staff atende cliente sem tocar credencial',
  hasCapability('staff', 'customer.write') && !hasCapability('staff', 'credential.write'));
check('só owner administra usuários do painel',
  hasCapability('owner', 'users.manage') && !hasCapability('staff', 'users.manage'));

// Nenhum papel pode ter capacidade que não exista no catálogo.
const todas = new Set<string>(CAPABILITIES);
for (const papel of ['owner', 'staff', 'analyst', 'readonly'] as const) {
  const fora = capabilitiesFor(papel).filter((c) => !todas.has(c));
  check(`${papel}: todas as capacidades existem no catálogo`, fora.length === 0, fora);
}

// ─── Allowlist de IP cobre o que faz estrago ────────────────────────────────
const perigosas: Capability[] = [
  'credential.write', 'product.write', 'users.manage', 'customer.write', 'ops.write',
];
for (const c of perigosas) {
  check(`allowlist de IP cobre ${c}`, isIpRestricted(c));
}
check('leitura NÃO é restrita por IP (travaria o dono fora)',
  !isIpRestricted('dashboard.read') && !isIpRestricted('billing.read'));

// ─── URL de webhook: token só para quem pode revelar ────────────────────────
const gw: Gateway = {
  id: 'x', slug: 'cakto', name: 'Cakto', authScheme: 'shared_token',
  tokenParam: 'token', tokenHeader: 'x-webhook-token',
  signatureParam: null, signatureHeader: null,
};

const semPermissao = montarUrlsDoGateway(gw, false);
check('sem permissão: url_prod vem nula', semPermissao.url_prod === null);
check('sem permissão: url_teste vem nula', semPermissao.url_teste === null);
check('sem permissão: a mascarada não traz token inteiro',
  !semPermissao.url_mascarada.includes('token=e323') &&
  (semPermissao.url_mascarada.includes('••••') || semPermissao.url_mascarada.includes('não configurado')));

// ─── Redação da auditoria é por lista de PERMITIDOS ─────────────────────────
//
// O POST /api/admin/users do GLeads devolve a senha em claro. Se uma resposta
// dessas for auditada com lista de PROIBIDOS, o campo novo de amanhã entra
// inteiro no log.
const auditado = redactObject({
  email: 'cliente@exemplo.com',
  password: 'senha-em-claro',
  password_used: 'outra-senha',
  token: 'tok_123',
  api_key: 'chave',
  campo_novo_que_ninguem_previu: 'valor sensível',
  plan_slug: 'pro',
});
const comoTexto = JSON.stringify(auditado);

check('campo permitido passa', comoTexto.includes('cliente@exemplo.com') && comoTexto.includes('pro'));
check('senha NÃO entra na auditoria', !comoTexto.includes('senha-em-claro'));
check('password_used do GLeads NÃO entra', !comoTexto.includes('outra-senha'));
check('token NÃO entra', !comoTexto.includes('tok_123'));
check('CAMPO DESCONHECIDO não entra (lista de permitidos)',
  !comoTexto.includes('valor sensível'), auditado);

console.log(falhas === 0 ? '\nTodos passaram.' : `\n${falhas} FALHA(S).`);
process.exit(falhas === 0 ? 0 : 1);
