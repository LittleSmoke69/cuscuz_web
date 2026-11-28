import type { NextRequest } from 'next/server';
import { ok } from '@/lib/http';
import { sessionResponse, touchHostedSession } from '@/lib/hosted/accounts';
import { requireHostedSession } from '@/lib/hosted/route-helpers';

export const runtime = 'nodejs';

/**
 * GET /api/desktop/v1/[produto]/me
 *
 * O "billing/me" do app: situação do acesso + licença nova. O app chama na
 * abertura e de tempos em tempos; cada chamada desliza a sessão e renova a
 * licença offline. Conta desativada ou vencida responde 200 com o `status`
 * certo — quem decide a tela é o app, e ele precisa saber o porquê.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ produto: string }> }) {
  const { produto } = await params;
  const r = await requireHostedSession(req, produto);
  if (!r.ok) return r.res;

  await touchHostedSession(r.auth.session.id);
  return ok(sessionResponse({ product: r.product, account: r.auth.account, session: r.auth.session }));
}
