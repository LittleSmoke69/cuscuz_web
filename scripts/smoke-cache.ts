/**
 * Verificação do cache. Não precisa de banco.
 *
 *   npm run smoke:cache
 *
 * Cache erra em dois lugares: guardando o que não devia e não largando quando
 * o dado muda. Os testes abaixo cobrem os dois — em especial que um ERRO não
 * seja cacheado (um pico de rede viraria falha fixa pelo resto do TTL) e que
 * invalidar por prefixo não derrube chave de outro produto.
 */
import { comCache, estadoDoCache, invalidar, limparTudo, TTL } from '../lib/cache/memoria';

let falhas = 0;
const check = (nome: string, cond: boolean, extra?: unknown) => {
  console.log(`${cond ? '✓' : '✗'} ${nome}`);
  if (!cond) { falhas++; if (extra !== undefined) console.log('   →', extra); }
};
const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  limparTudo();

  // ─── Guarda e reaproveita ────────────────────────────────────────────────
  let chamadas = 0;
  const calc = async () => { chamadas += 1; return `valor-${chamadas}`; };

  const a = await comCache('k1', 60, calc);
  const b = await comCache('k1', 60, calc);
  check('calcula uma vez e reaproveita', chamadas === 1 && a === b, { chamadas, a, b });

  // ─── Expira ──────────────────────────────────────────────────────────────
  chamadas = 0;
  await comCache('curta', 0.3, calc);
  await dorme(400);
  await comCache('curta', 0.3, calc);
  check('recalcula depois do TTL', chamadas === 2, chamadas);

  // ─── Erro NÃO é cacheado ─────────────────────────────────────────────────
  //
  // É o teste mais importante: se um erro ficasse guardado, uma oscilação de
  // rede de um segundo viraria falha fixa por todo o TTL.
  let tentativas = 0;
  const instavel = async () => {
    tentativas += 1;
    if (tentativas === 1) throw new Error('falha de rede');
    return 'ok';
  };

  let estourou = false;
  try { await comCache('instavel', 60, instavel); } catch { estourou = true; }
  check('o erro propaga em vez de virar valor', estourou);

  const depois = await comCache('instavel', 60, instavel);
  check('a tentativa seguinte recalcula (erro não ficou guardado)', depois === 'ok' && tentativas === 2,
    { tentativas, depois });

  // ─── Invalidação ─────────────────────────────────────────────────────────
  limparTudo();
  await comCache('credencial:prodA:internal_api_key', 60, async () => 'chaveA');
  await comCache('credencial:prodB:internal_api_key', 60, async () => 'chaveB');
  await comCache('gateway:cakto', 60, async () => 'cakto');

  check('invalidação por prefixo derruba só o produto alvo',
    invalidar('credencial:prodA:') === 1);

  let recalculouA = false;
  await comCache('credencial:prodA:internal_api_key', 60, async () => { recalculouA = true; return 'nova'; });
  check('a chave invalidada é recalculada', recalculouA);

  let recalculouB = false;
  await comCache('credencial:prodB:internal_api_key', 60, async () => { recalculouB = true; return 'x'; });
  check('a chave do OUTRO produto sobreviveu', !recalculouB);

  let recalculouGw = false;
  await comCache('gateway:cakto', 60, async () => { recalculouGw = true; return 'x'; });
  check('chave de outro domínio sobreviveu', !recalculouGw);

  check('invalidar prefixo inexistente devolve 0', invalidar('nada:') === 0);

  // ─── Prefixo amplo derruba o conjunto ────────────────────────────────────
  limparTudo();
  await comCache('gateway:cakto', 60, async () => 1);
  await comCache('gateway:kiwify', 60, async () => 2);
  await comCache('gateway:lista', 60, async () => 3);
  check('invalidar "gateway:" derruba os três', invalidar('gateway:') === 3);

  // ─── Valor falsy é cacheado ──────────────────────────────────────────────
  //
  // `null` é resposta legítima (produto sem credencial). Se o cache tratasse
  // falsy como ausente, recalcularia sempre e o cache não existiria para o
  // caso que mais se repete.
  limparTudo();
  let nulas = 0;
  const semValor = async () => { nulas += 1; return null; };
  await comCache('vazia', 60, semValor);
  await comCache('vazia', 60, semValor);
  check('null é guardado como valor legítimo', nulas === 1, nulas);

  // ─── TTLs declarados ─────────────────────────────────────────────────────
  check('TTL da credencial é curto (segredo em memória)', TTL.credencial <= 60, TTL.credencial);
  check('TTL de referência é no máximo um minuto', TTL.referencia <= 60);
  check('TTL de contadores é no máximo um minuto', TTL.contadores <= 60);

  const estado = estadoDoCache();
  check('diagnóstico devolve contagem', typeof estado.total === 'number' && typeof estado.vivas === 'number');

  console.log(falhas === 0 ? '\nTodos passaram.' : `\n${falhas} FALHA(S).`);
  process.exit(falhas === 0 ? 0 : 1);
}

main();
