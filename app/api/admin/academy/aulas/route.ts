import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { withAudit } from '@/lib/audit/with-audit';
import { criarAula } from '@/lib/academy/edicao';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Body = z.object({
  module_id: z.string().uuid(),
  title: z.string().trim().min(2, 'Dê um título à aula'),
  content_kind: z.enum(['video_upload', 'video_url', 'text']).optional(),
  video_url: z.string().url().nullable().optional(),
  body_md: z.string().nullable().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'academy.write');

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch (e) {
      return fail(400, e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos');
    }

    const criada = await withAudit(
      ctx,
      { action: 'academy.aula.criar', targetKind: 'academy_lesson', before: { module_id: body.module_id } },
      async () => criarAula(body),
    );

    return ok(criada);
  } catch (err) {
    return handleAuthError(err);
  }
}
