/**
 * Verificação da matriz de arquitetura. Não precisa de banco.
 *
 *   npm run smoke:matriz
 *
 * Usa dados que imitam o estado real dos três produtos. O que isto protege:
 * que a matriz continue distinguindo as TRÊS origens de dado (descoberto,
 * declarado, contado) e que não transforme ausência em zero — "sem e-mail" e
 * "e-mail com zero envios" são coisas diferentes, e confundi-las faria o
 * painel esconder exatamente a lacuna que ele existe para mostrar.
 */
import { montarMatriz } from '../lib/matriz/montar';

let falhas = 0;
const check = (nome: string, cond: boolean, extra?: unknown) => {
  console.log(`${cond ? '✓' : '✗'} ${nome}`);
  if (!cond) {
    falhas++;
    if (extra !== undefined) console.log('   →', extra);
  }
};

const linhas = [
  {
    slug: 'zapturbomax',
    name: 'ZapTurboMax',
    base_url: 'https://zapturbomaxweb.com.br',
    is_active: true,
    sort_order: 1,
    contract_version: 1,
    capabilities_json: ['export_users', 'export_payments', 'export_subscriptions', 'export_events'],
    architecture_json: { gateways: ['cakto', 'kiwify'], email: 'proprio', cron: 'crontab_vps', desktop: true, banco: 'supabase self-hosted', auth: 'bcrypt + JWT' },
    delivery_mode: 'shadow',
    expiry_semantics: 'materialized',
    endpoints: { cakto: { token_hint: '••••a3f1', total_events: 412, last_event_at: new Date().toISOString() } },
    ultima_saude: { ok: true, latency_ms: 180, checked_at: new Date().toISOString(), error: null },
    contas: 1842, eventos: 412, pagamentos_pagos: 390, receita_30d_cents: 1_250_000,
    ultima_sync: new Date().toISOString(),
  },
  {
    slug: 'gleads',
    name: 'GLeads',
    base_url: 'https://gleads.digital',
    is_active: true,
    sort_order: 2,
    contract_version: 1,
    capabilities_json: ['export_users', 'export_payments', 'export_subscriptions', 'export_events'],
    architecture_json: { gateways: ['cakto'], email: 'none', cron: 'none', desktop: true, banco: 'supabase self-hosted', auth: 'bcrypt + JWT (jose)' },
    delivery_mode: 'off',
    expiry_semantics: 'computed',
    endpoints: {},
    ultima_saude: { ok: true, latency_ms: 240, checked_at: new Date().toISOString(), error: null },
    contas: 4210, eventos: 0, pagamentos_pagos: 0, receita_30d_cents: 0,
    ultima_sync: null,
  },
  {
    slug: 'zapflows',
    name: 'ZapFlows',
    base_url: 'https://zapflows.com.br',
    is_active: true,
    sort_order: 3,
    contract_version: 0,
    capabilities_json: [],
    architecture_json: { gateways: [], email: 'none', cron: 'none', desktop: false, banco: 'supabase self-hosted', auth: 'bcrypt + JWT' },
    delivery_mode: 'off',
    expiry_semantics: 'computed',
    endpoints: {},
    ultima_saude: null,
    contas: 0, eventos: 0, pagamentos_pagos: 0, receita_30d_cents: 0,
    ultima_sync: null,
  },
];

const m = montarMatriz(linhas as unknown as Record<string, unknown>[]);
const cel = (dim: string, slug: string) => m.dimensoes.find((d) => d.chave === dim)?.celulas[slug];

check('três produtos nas colunas', m.produtos.length === 3);
check('dimensões agrupadas', new Set(m.dimensoes.map((d) => d.grupo)).size === 4);

// Contrato: descoberto, e v0 tem que aparecer como ausente
check('ZapFlows sem contrato aparece como ausente', cel('contrato', 'zapflows')?.estado === 'ausente');
check('ZapTurboMax com contrato v1 é ok', cel('contrato', 'zapturbomax')?.estado === 'ok');
check('contrato é marcado como descoberto', cel('contrato', 'gleads')?.origem === 'descoberto');

// Capacidades vêm do handshake
check('GLeads exporta pagamentos', cel('export_payments', 'gleads')?.estado === 'ok');
check('ZapFlows NÃO exporta pagamentos', cel('export_payments', 'zapflows')?.estado === 'ausente');

// A lacuna mais importante: e-mail
check('ZapTurboMax tem e-mail próprio', cel('email', 'zapturbomax')?.estado === 'ok');
check('GLeads aparece SEM e-mail', cel('email', 'gleads')?.estado === 'ausente');
check(
  'a ausência de e-mail vem com o motivo, não só "não"',
  (cel('email', 'gleads')?.detalhe ?? '').includes('recuperação de senha'),
  cel('email', 'gleads'),
);
check('e-mail é declarado, não descoberto', cel('email', 'gleads')?.origem === 'declarado');

// Expiração — o campo que evita divergência falsa
check('GLeads: expiração calculada na leitura', cel('expiracao', 'gleads')?.estado === 'parcial');
check(
  'e explica por que isso importa',
  (cel('expiracao', 'gleads')?.detalhe ?? '').includes('effective_active'),
);
check('ZapTurboMax: expiração materializada', cel('expiracao', 'zapturbomax')?.estado === 'ok');

// Webhook: sem endereço gerado ≠ zero eventos
check('GLeads sem endereço de webhook', cel('webhook', 'gleads')?.valor === 'sem endereço gerado');
check('ZapTurboMax em sombra', (cel('webhook', 'zapturbomax')?.valor ?? '').includes('sombra'));
check('e mostra o volume recebido', (cel('webhook', 'zapturbomax')?.detalhe ?? '').includes('412'));

// Volume medido
check('receita formatada em BRL', (cel('receita', 'zapturbomax')?.valor ?? '').includes('12.500,00'), cel('receita', 'zapturbomax')?.valor);
check('receita zero é neutra, não erro', cel('receita', 'gleads')?.estado === 'neutro');
check('contagem é marcada como medida', cel('contas', 'gleads')?.origem === 'medido');
check('nunca sincronizado aparece como ausente', cel('ultima_sync', 'zapflows')?.estado === 'ausente');
check('nunca sondado não vira falha', cel('saude', 'zapflows')?.estado === 'neutro', cel('saude', 'zapflows'));
check('sondagem recente mostra latência', (cel('saude', 'zapturbomax')?.valor ?? '').includes('180 ms'));

// Toda célula tem origem declarada
const semOrigem = m.dimensoes.flatMap((d) =>
  Object.entries(d.celulas).filter(([, c]) => !c.origem).map(([s]) => `${d.chave}/${s}`),
);
check('toda célula declara a origem do dado', semOrigem.length === 0, semOrigem);

console.log(falhas === 0 ? '\nTodos passaram.' : `\n${falhas} FALHA(S).`);
process.exit(falhas === 0 ? 0 : 1);
