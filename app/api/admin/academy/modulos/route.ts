import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { withAudit } from '@/lib/audit/with-audit';
import { criarModulo } from '@/lib/academy/edicao';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Body = z.object({
  title: z.string().trim().min(2, 'Dê um título ao módulo'),
  description: z.string().nullable().optional(),
  /** Slugs dos SaaS: o módulo nasce marcado, em vez de nascer invisível. */
  produtos: z.array(z.string()).optional(),
});

/** POST /api/admin/academy/modulos — cria o módulo. O slug é gerado do título. */
export async function POST(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'academy.write');

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch (e) {
      return fail(400, e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos');
    }

    const criado = await withAudit(
      ctx,
      { action: 'academy.modulo.criar', targetKind: 'academy_module' },
      async () => criarModulo(body),
    );

    return ok(criado);
  } catch (err) {
    return handleAuthError(err);
  }
}
