/**
 * Cache em memória, por processo, com TTL curto e invalidação explícita.
 *
 * ONDE USAR: dado de referência que muda raramente e é lido o tempo todo —
 * produtos, gateways, credencial de conector. São poucas linhas, mudam quando
 * alguém mexe no painel, e hoje são relidas a cada evento.
 *
 * ONDE NÃO USAR: a lista de eventos e de pagamentos. Cache ali esconderia
 * dinheiro que acabou de entrar, e "o painel demorou meio segundo a mais" é um
 * problema menor que "o evento não apareceu".
 *
 * ESCOPO: é por PROCESSO. O Cuscuz roda um container de propósito
 * (docker-compose.yml explica), então na prática é um cache só. Se um dia
 * rodar dois, cada um terá o seu — aceitável para dado de referência com TTL
 * de segundos, e é por isso que o TTL é curto em vez de "até invalidar".
 *
 * Vive em `globalThis` pelo mesmo motivo do cache de segredos: o Next compila
 * rotas e instrumentação em grafos de módulo separados, e um `const` no módulo
 * viraria vários caches sem ninguém perceber.
 */

interface Entrada<T> {
  valor: T;
  expiraEm: number;
}

const CHAVE = Symbol.for('cuscuz.cache.memoria');

function mapa(): Map<string, Entrada<unknown>> {
  const g = globalThis as unknown as Record<symbol, Map<string, Entrada<unknown>> | undefined>;
  if (!g[CHAVE]) g[CHAVE] = new Map();
  return g[CHAVE];
}

/**
 * Lê do cache ou calcula.
 *
 * Uma chamada que falha NÃO é cacheada: um erro transitório de rede viraria
 * erro fixo pelo resto do TTL.
 */
export async function comCache<T>(
  chave: string,
  ttlSegundos: number,
  calcular: () => Promise<T>,
): Promise<T> {
  const m = mapa();
  const agora = Date.now();
  const atual = m.get(chave);

  if (atual && atual.expiraEm > agora) return atual.valor as T;

  const valor = await calcular();
  m.set(chave, { valor, expiraEm: agora + ttlSegundos * 1000 });

  // Faxina oportunista. Um cron para limpar meia dúzia de chaves seria mais
  // peça para manter de pé do que o problema que resolve.
  if (m.size > 200) {
    for (const [k, v] of m) if (v.expiraEm <= agora) m.delete(k);
  }

  return valor;
}

/** Invalida uma chave ou um prefixo. Chamar ao gravar o dado correspondente. */
export function invalidar(chaveOuPrefixo: string): number {
  const m = mapa();
  if (m.delete(chaveOuPrefixo)) return 1;

  let n = 0;
  for (const k of m.keys()) {
    if (k.startsWith(chaveOuPrefixo)) {
      m.delete(k);
      n += 1;
    }
  }
  return n;
}

export function limparTudo(): void {
  mapa().clear();
}

/** Diagnóstico para a tela de operações: quantas chaves, quantas vivas. */
export function estadoDoCache(): { total: number; vivas: number } {
  const m = mapa();
  const agora = Date.now();
  let vivas = 0;
  for (const v of m.values()) if (v.expiraEm > agora) vivas += 1;
  return { total: m.size, vivas };
}

/** TTLs, num lugar só, para ficar fácil ver a janela de dado velho aceita. */
export const TTL = {
  /** Produtos e gateways: mudam quando alguém edita no painel. */
  referencia: 60,
  /**
   * Credencial de conector decifrada.
   *
   * Curto de propósito: manter segredo decifrado em memória é uma troca, e 30s
   * já elimina a releitura por chamada numa rodada de sincronização sem
   * estender muito a janela. A rotação invalida na hora, então o limite só
   * importa se a chave mudar por fora.
   */
  credencial: 30,
  /** Contadores de tela: meio minuto de atraso num número agregado é aceitável. */
  contadores: 30,
} as const;
