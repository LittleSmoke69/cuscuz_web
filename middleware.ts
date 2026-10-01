import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE } from '@/lib/auth/session-cookie';

/**
 * Middleware DECORATIVO. Só redireciona para melhorar a navegação.
 *
 * Isto precisa estar dito em voz alta porque o `middleware.ts` do GLeads
 * parece fazer controle de acesso — ele confere a PRESENÇA do cookie e nunca
 * verifica a assinatura — e é fácil alguém ler aquilo e concluir que as rotas
 * estão protegidas pelo matcher.
 *
 * Aqui não estão. Toda checagem real vive em `lib/middleware/auth.ts`, dentro
 * de cada rota: verificação do JWT, linha viva em `cuscuz_sessions`, usuário
 * ativo, papel atual, capacidade e allowlist de IP. O Edge não alcança o cofre
 * de segredos (ver instrumentation.ts), então nem teria como verificar nada.
 *
 * Um cookie forjado passa por aqui e morre na rota. É o desenho, não um furo.
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasCookie = Boolean(req.cookies.get(SESSION_COOKIE)?.value);

  if (pathname.startsWith('/painel') && !hasCookie) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  if (pathname === '/login' && hasCookie) {
    const url = req.nextUrl.clone();
    url.pathname = '/painel';
    url.search = '';
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/painel/:path*', '/login'],
};
