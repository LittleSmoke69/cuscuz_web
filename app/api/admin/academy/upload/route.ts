import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { caminhoDe, urlDeUpload } from '@/lib/academy/storage';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * POST /api/admin/academy/upload
 *
 * Devolve uma URL de upload assinada. O arquivo vai do NAVEGADOR direto para o
 * Storage — não passa por aqui.
 *
 * Um vídeo de aula tem centenas de megabytes. Subi-lo por uma rota do Next
 * significaria o container segurando o arquivo inteiro em memória e, antes
 * disso, o proxy devolvendo 413 por limite de corpo. Com a URL assinada, o
 * servidor só decide QUEM pode subir e ONDE; os bytes nunca o atravessam.
 *
 * A URL vale poucos minutos e é de uso único, para um caminho específico.
 */

const Body = z.object({
  escopo: z.enum(['aulas', 'modulos', 'materiais']),
  /** id da aula ou do módulo dono do arquivo — é o que agrupa no bucket. */
  dono: z.string().uuid(),
  nome: z.string().trim().min(1),
});

export async function POST(req: NextRequest) {
  try {
    await requireCapability(req, 'academy.write');

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch {
      return fail(400, 'Dados inválidos');
    }

    const caminho = caminhoDe(body.escopo, body.dono, body.nome);
    const { url } = await urlDeUpload(caminho);

    return ok({ url, caminho });
  } catch (err) {
    return handleAuthError(err);
  }
}
