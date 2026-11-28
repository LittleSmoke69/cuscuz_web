import type { NextRequest } from 'next/server';
import { ok } from '@/lib/http';
import { revokeHostedSession } from '@/lib/hosted/accounts';
import { requireHostedSession } from '@/lib/hosted/route-helpers';

export const runtime = 'nodejs';

/** POST /api/desktop/v1/[produto]/logout — encerra a sessão deste PC. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ produto: string }> }) {
  const { produto } = await params;
  const r = await requireHostedSession(req, produto);
  if (!r.ok) return r.res;

  await revokeHostedSession(r.auth.session.id, 'logout');
  return ok({ logged_out: true });
}
