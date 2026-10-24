import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { EVENTOS } from '@/lib/email/eventos';
import { resumoDoProduto } from '@/lib/email/audiencias';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const DATA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/admin/email/audiencias/resumo?produto=<slug>&desde=&ate=
 *
 * Quantas contas e quantos eventos de cada tipo o produto tem, antes de a
 * pessoa escolher. A tela mostra o número ao lado de cada opção e ordena os
 * eventos pelos que existem — escolher às cegas era o que fazia o B2B parecer
 * sem clientes.
 */
export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'email.read');

    const sp = req.nextUrl.searchParams;
    const produto = sp.get('produto');
    if (!produto) return fail(400, 'Informe o produto');
    const desde = sp.get('desde') || undefined;
    const ate = sp.get('ate') || undefined;
    if ((desde && !DATA.test(desde)) || (ate && !DATA.test(ate))) return fail(400, 'Data no formato AAAA-MM-DD');

    try {
      const r = await resumoDoProduto(produto, EVENTOS.map((e) => e.valor), desde, ate);
      return ok(r);
    } catch (e) {
      return fail(404, e instanceof Error ? e.message : 'Produto não encontrado');
    }
  } catch (err) {
    return handleAuthError(err);
  }
}
