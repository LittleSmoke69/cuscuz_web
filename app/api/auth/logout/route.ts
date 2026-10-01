import type { NextRequest } from 'next/server';
import { verifySession } from '@/lib/auth/jwt';
import { CLEARED_SESSION_COOKIE, SESSION_COOKIE } from '@/lib/auth/session-cookie';
import { revokeSession } from '@/lib/auth/sessions';
import { ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * POST /api/auth/logout
 *
 * Revoga a linha da sessão, não só apaga o cookie. Nos produtos o logout é
 * cosmético: o JWT continua válido por mais 30 dias e quem tiver uma cópia
 * segue entrando. Aqui ele morre de verdade.
 *
 * Sempre 200, mesmo sem cookie ou com token inválido: a resposta do logout não
 * é lugar para contar ao cliente se a sessão existia.
 */
export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;

  if (token) {
    const payload = await verifySession(token);
    if (payload) {
      await revokeSession(payload.sid, 'logout').catch((err) => {
        console.warn('[logout] revogação falhou:', err);
      });
    }
  }

  const response = ok({ loggedOut: true });
  response.cookies.set(SESSION_COOKIE, '', CLEARED_SESSION_COOKIE);
  return response;
}
