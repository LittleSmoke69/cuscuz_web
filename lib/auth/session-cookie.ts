/** Nome próprio — não colide com zapturbomax_session, gleads_session nem zapflows_session. */
export const SESSION_COOKIE = 'cuscuz_session';

/**
 * `sameSite: 'strict'` em vez do 'lax' dos produtos.
 *
 * 'lax' deixa o cookie viajar em navegação de topo vinda de outro site, o que
 * é razoável num SaaS em que o usuário chega por link de e-mail. O Cuscuz não
 * tem fluxo nenhum assim: ninguém chega ao painel por link externo, e 'strict'
 * fecha a porta de CSRF por navegação sem custar nada de usabilidade.
 *
 * Sem `maxAge`: é cookie de sessão do navegador. A validade de verdade está na
 * linha `cuscuz_sessions`, que é o que pode ser revogado.
 */
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
};

export const CLEARED_SESSION_COOKIE = {
  ...SESSION_COOKIE_OPTIONS,
  maxAge: 0,
};
