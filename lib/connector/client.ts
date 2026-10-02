import { getCredential, getRetiredCredentialInGrace } from '@/lib/vault/credentials';
import { comCache, invalidar, TTL } from '@/lib/cache/memoria';

/**
 * Cliente server-to-server do Cuscuz para a API interna dos produtos.
 *
 * Espelha o padrão que ZapTurboMax e GLeads já usam entre si
 * (`lib/gleads/config.ts` e `lib/zapturbomax/config.ts`): header
 * `X-Internal-Api-Key`, nunca querystring. Reusar o esquema que já está em
 * produção vale mais que inventar um terceiro — quatro produtos com três
 * mecanismos de autenticação é pior que quatro com um.
 */

export interface RespostaConector<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

/**
 * Os produtos divergem no envelope: o GLeads responde `{ok, data, error}` e o
 * ZapTurboMax responde `{success, data, error}`. Normaliza aqui, na borda, em
 * vez de espalhar o caso especial por quem chama.
 */
function desembrulhar<T>(corpo: unknown): { ok: boolean; data?: T; error?: string } {
  if (!corpo || typeof corpo !== 'object') return { ok: false, error: 'resposta não é objeto' };
  const o = corpo as Record<string, unknown>;

  const sucesso = typeof o.ok === 'boolean' ? o.ok : typeof o.success === 'boolean' ? o.success : null;
  if (sucesso === null) return { ok: true, data: corpo as T };

  return {
    ok: sucesso,
    data: o.data as T | undefined,
    error: typeof o.error === 'string' ? o.error : undefined,
  };
}

export async function chamarProduto<T>(params: {
  productId: string;
  baseUrl: string;
  caminho: string;
  metodo?: 'GET' | 'POST' | 'PATCH';
  corpo?: unknown;
  timeoutMs?: number;
}): Promise<RespostaConector<T>> {
  /*
   * A chave vem do cache por alguns segundos.
   *
   * Sem isso, cada chamada ao produto custa uma ida ao Postgres do cofre mais
   * uma decifragem AES — e uma rodada de sincronização faz dezenas de
   * chamadas, todas com a MESMA chave. Era trabalho puro.
   *
   * O TTL é curto de propósito: manter segredo decifrado em memória é uma
   * troca, e 30 segundos já elimina a releitura dentro de uma rodada sem
   * estender muito a janela. Rotacionar a credencial invalida na hora
   * (lib/vault/credentials.ts), então o TTL só importa se a chave mudar por
   * fora do painel.
   */
  const chave = await comCache(
    `credencial:${params.productId}:internal_api_key`,
    TTL.credencial,
    () => getCredential(params.productId, 'internal_api_key'),
  );

  if (!chave) {
    return { ok: false, status: 0, error: 'Produto sem chave de API interna no cofre' };
  }

  const executar = async (valorChave: string): Promise<Response> =>
    fetch(`${params.baseUrl.replace(/\/+$/, '')}${params.caminho}`, {
      method: params.metodo ?? 'GET',
      headers: {
        'X-Internal-Api-Key': valorChave,
        ...(params.corpo ? { 'Content-Type': 'application/json' } : {}),
      },
      body: params.corpo ? JSON.stringify(params.corpo) : undefined,
      signal: AbortSignal.timeout(params.timeoutMs ?? 15_000),
      cache: 'no-store',
    });

  try {
    let res = await executar(chave.reveal());

    /*
     * 401 com janela de graça aberta: a chave pode ter sido rotacionada aqui e
     * ainda não no produto. Trocar a chave do ZapTurboMax é editar .env na VPS
     * e reiniciar dois containers — não é atômico, e sem esta tentativa toda
     * entrega falharia durante esses segundos.
     */
    if (res.status === 401) {
      // Tomou 401: a chave em cache pode estar velha. Derruba antes de tentar
      // a aposentada, senão as próximas chamadas repetiriam o mesmo 401 até o
      // TTL acabar.
      invalidarCredencial(params.productId);
      const anterior = await getRetiredCredentialInGrace(params.productId, 'internal_api_key');
      if (anterior) res = await executar(anterior.reveal());
    }

    const texto = await res.text();
    let corpo: unknown;
    try {
      corpo = JSON.parse(texto);
    } catch {
      return { ok: false, status: res.status, error: texto.slice(0, 300) || 'resposta não-JSON' };
    }

    const { ok, data, error } = desembrulhar<T>(corpo);
    return { ok: res.ok && ok, status: res.status, data, error };
  } catch (e) {
    const detalhe = e instanceof Error ? e.message : String(e);
    return { ok: false, status: 0, error: detalhe };
  }
}

/** Derruba a chave em cache de um produto. Chamada ao rotacionar e no 401. */
export function invalidarCredencial(productId: string): void {
  invalidar(`credencial:${productId}:`);
}
