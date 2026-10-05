import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { withAudit } from '@/lib/audit/with-audit';
import { adicionarMaterial, apagarMaterial } from '@/lib/academy/edicao';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Body = z
  .object({
    module_id: z.string().uuid().nullable().optional(),
    lesson_id: z.string().uuid().nullable().optional(),
    title: z.string().trim().min(1),
    file_path: z.string().min(1),
    mime_type: z.string().nullable().optional(),
    size_bytes: z.number().int().nonnegative().nullable().optional(),
  })
  .refine((b) => b.module_id || b.lesson_id, { message: 'O material precisa de um módulo ou de uma aula' });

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
      { action: 'academy.material.anexar', targetKind: 'academy_material', before: { title: body.title } },
      async () => adicionarMaterial(body),
    );

    return ok(criado);
  } catch (err) {
    return handleAuthError(err);
  }
}

/** DELETE /api/admin/academy/materiais?id=… — apaga a linha e o arquivo. */
export async function DELETE(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'academy.write');
    const id = req.nextUrl.searchParams.get('id');
    if (!id) return fail(400, 'Informe id');

    await withAudit(
      ctx,
      { action: 'academy.material.apagar', targetKind: 'academy_material', targetId: id },
      async () => {
        await apagarMaterial(id);
        return { id };
      },
    );

    return ok({ id });
  } catch (err) {
    return handleAuthError(err);
  }
}
