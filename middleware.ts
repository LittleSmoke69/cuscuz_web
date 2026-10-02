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
 *
 * ─────────────────────────────────────────────────────────────────────────
 * O QUE NÃO PODE VOLTAR: o redirecionamento /login → /painel quando existe
 * cookie.
 *
 * Ele parecia uma conveniência boa ("já está logado, não precisa ver o
 * login") e criou uma armadilha sem saída. Com um cookie que a rota rejeita
 * — pré-sessão vencida, sessão revogada, usuário desativado — acontecia isto:
 *
 *   /painel → middleware deixa passar (o cookie existe)
 *           → AppShell chama /api/auth/me, recebe 401
 *           → manda para /login
 *   /login  → middleware vê o cookie e manda de volta para /painel
 *           → laço infinito, tela presa em "Carregando…"
 *
 * E a pessoa não conseguia alcançar o formulário para se autenticar de novo.
 * A causa de fundo é decidir com base numa informação que este arquivo não
 * tem como verificar. Quem está logado e visita /login agora vê a tela de
 * login, que confere a sessão DE VERDADE e aí sim redireciona.
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasCookie = Boolean(req.cookies.get(SESSION_COOKIE)?.value);

  // Sem cookie nenhum não há o que tentar: manda direto para o login, guardando
  // para onde a pessoa queria ir. Aqui o risco de laço não existe, porque a
  // ausência de cookie é um fato, não um palpite.
  if (pathname.startsWith('/painel') && !hasCookie) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/painel/:path*'],
};
