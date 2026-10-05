import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { acervoCompleto } from '@/lib/academy/acervo';
import { ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * GET /api/admin/academy
 *
 * O acervo inteiro numa resposta: módulos, aulas, materiais e em quais SaaS
 * cada coisa aparece. É pouca linha — dezenas, não milhares — e a tela precisa
 * de tudo junto para mostrar herança de visibilidade sem uma consulta por aula.
 */
export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'academy.read');
    return ok(await acervoCompleto());
  } catch (err) {
    return handleAuthError(err);
  }
}
