import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { withAudit } from '@/lib/audit/with-audit';
import { atualizarModulo, apagarModulo } from '@/lib/academy/edicao';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Body = z.object({
  title: z.string().trim().min(2).optional(),
  description: z.string().nullable().optional(),
  thumbnail_path: z.string().nullable().optional(),
  is_published: z.boolean().optional(),
  /** true = também aparece na landing do produto, para quem não tem conta. */
  is_public: z.boolean().optional(),
  /** Slugs dos SaaS onde o módulo aparece. Lista vazia = não aparece em nenhum. */
  produtos: z.array(z.string()).optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireCapability(req, 'academy.write');
    const { id } = await params;

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch {
      return fail(400, 'Dados inválidos');
    }

    await withAudit(
      ctx,
      { action: 'academy.modulo.editar', targetKind: 'academy_module', targetId: id, before: body },
      async () => atualizarModulo(id, body),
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
      { action: 'academy.modulo.apagar', targetKind: 'academy_module', targetId: id },
      async () => {
        await apagarModulo(id);
        return { id };
      },
    );

    return ok({ id });
  } catch (err) {
    return handleAuthError(err);
  }
}

/**
 * PUT é o mesmo handler: o proxy na frente dos apps da casa só deixa passar
 * GET|POST|HEAD|QUERY|PUT|DELETE|OPTIONS, e PATCH volta 405 sem chegar aqui.
 */
export const PUT = PATCH;
