import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { urlDeLeitura } from '@/lib/academy/storage';
import { fail } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * GET /api/admin/academy/midia?path=…
 *
 * Redireciona para a URL assinada do arquivo. É o que faz o painel conseguir
 * ver o vídeo que acabou de subir sem o bucket virar público — e é redirect,
 * não JSON, para poder ir direto no `src` de um `<video>` ou `<img>`.
 */
export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'academy.read');

    const caminho = req.nextUrl.searchParams.get('path');
    if (!caminho) return fail(400, 'Informe path');

    return Response.redirect(await urlDeLeitura(caminho), 307);
  } catch (err) {
    return handleAuthError(err);
  }
}
