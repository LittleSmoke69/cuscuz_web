import type { NextRequest } from 'next/server';
import { getOptionalSecret } from '@/lib/config/secrets';
import { constantTimeEqual } from '@/lib/webhooks/verify';

export type VeredictoCron =
  | { ok: true }
  | { ok: false; status: 501 | 401; erro: string };

/**
 * Autenticação dos crons, no mesmo formato do ZapTurboMax: header
 * `x-cron-secret`, `Authorization: Bearer` ou `?token=`.
 *
 * A distinção entre 501 e 401 é de propósito e importa para o alerta:
 *   501 — o segredo não está configurado. É erro de implantação, e um cron que
 *         silenciosamente nunca roda é pior que um que falha barulhento.
 *   401 — o segredo está configurado e veio errado. Aí é chamada indevida.
 */
export function autenticarCron(req: NextRequest): VeredictoCron {
  const segredo = getOptionalSecret('CRON_SECRET');
  if (!segredo) return { ok: false, status: 501, erro: 'CRON_SECRET não configurado' };

  const auth = req.headers.get('authorization') || '';
  const fornecido =
    req.headers.get('x-cron-secret') ||
    (auth.startsWith('Bearer ') ? auth.slice(7) : '') ||
    req.nextUrl.searchParams.get('token') ||
    '';

  if (!fornecido || !constantTimeEqual(fornecido.trim(), segredo)) {
    return { ok: false, status: 401, erro: 'Unauthorized' };
  }
  return { ok: true };
}
