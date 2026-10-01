import type { NextRequest } from 'next/server';
import { handleAuthError, resolveAccess } from '@/lib/middleware/auth';
import { signSession } from '@/lib/auth/jwt';
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from '@/lib/auth/session-cookie';
import { shouldRefreshToken } from '@/lib/auth/sessions';
import { ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * GET /api/auth/me
 *
 * Também é onde a sessão desliza: quando o token passou da metade do TTL, um
 * novo é emitido. O teto absoluto da linha em `cuscuz_sessions` não muda, então
 * deslizar não transforma a sessão em eterna — ela morre em 12 h de qualquer
 * forma, trabalhando ou não.
 */
export async function GET(req: NextRequest) {
  try {
    // allowPreSession: a tela precisa saber que falta o TOTP para mandar o
    // usuário à etapa seguinte em vez de mostrar um 401 seco.
    const ctx = await resolveAccess(req, { allowPreSession: true });

    const response = ok({
      user: {
        id: ctx.user.id,
        email: ctx.user.email,
        full_name: ctx.user.full_name,
        role: ctx.role,
        totp_enabled: Boolean(ctx.user.totp_enabled_at),
      },
      capabilities: ctx.capabilities,
      mfa_satisfied: ctx.payload.mfa,
    });

    if (ctx.payload.mfa && shouldRefreshToken(ctx.payload)) {
      const token = await signSession({
        userId: ctx.userId,
        sessionId: ctx.sessionId,
        role: ctx.role,
        mfaSatisfied: true,
      });
      response.cookies.set(SESSION_COOKIE, token, SESSION_COOKIE_OPTIONS);
    }

    return response;
  } catch (err) {
    return handleAuthError(err);
  }
}
