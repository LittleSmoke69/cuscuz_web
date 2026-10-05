import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { reordenar } from '@/lib/academy/edicao';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Body = z.object({
  tipo: z.enum(['modulos', 'aulas']),
  ids: z.array(z.string().uuid()).min(1),
});

/** POST /api/admin/academy/ordem — grava a ordem que a tela mostra. */
export async function POST(req: NextRequest) {
  try {
    await requireCapability(req, 'academy.write');

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch {
      return fail(400, 'Dados inválidos');
    }

    await reordenar(body.tipo === 'modulos' ? 'academy_modules' : 'academy_lessons', body.ids);
    return ok({ total: body.ids.length });
  } catch (err) {
    return handleAuthError(err);
  }
}
