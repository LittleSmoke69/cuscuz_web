import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { withAudit } from '@/lib/audit/with-audit';
import { atualizarAula, apagarAula } from '@/lib/academy/edicao';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Body = z.object({
  title: z.string().trim().min(2).optional(),
  description: z.string().nullable().optional(),
  content_kind: z.enum(['video_upload', 'video_url', 'text']).optional(),
  video_path: z.string().nullable().optional(),
  video_url: z.string().nullable().optional(),
  body_md: z.string().nullable().optional(),
  thumbnail_path: z.string().nullable().optional(),
  duration_seconds: z.number().int().positive().nullable().optional(),
  is_published: z.boolean().optional(),
  /**
   * `null` devolve a aula à herança do módulo — que é diferente de `[]`, que a
   * esconde em todos os sistemas. A tela manda um ou outro de propósito.
   */
  produtos: z.array(z.string()).nullable().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireCapability(req, 'academy.write');
    const { id } = await params;

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch (e) {
      return fail(400, e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos');
    }

    await withAudit(
      ctx,
      { action: 'academy.aula.editar', targetKind: 'academy_lesson', targetId: id, before: body },
      async () => atualizarAula(id, body),
    );

    return ok({ id });
  } catch (err) {
    return handleAuthError(err);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireCapability(req, 'academy.write');
    const { id } = await params;

    await withAudit(
      ctx,
      { action: 'academy.aula.apagar', targetKind: 'academy_lesson', targetId: id },
      async () => {
        await apagarAula(id);
        return { id };
      },
    );

    return ok({ id });
  } catch (err) {
    return handleAuthError(err);
  }
}

export const PUT = PATCH;
