import type { NextRequest } from 'next/server';
import { autenticarCron } from '@/lib/auth/cron';
import { drenarFilaDeEmail } from '@/lib/email/disparo';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 300;

/**
 * GET|POST /api/internal/cron/email-schedule
 *
 * Drena a fila de e-mail: o que venceu é renderizado e enviado.
 *
 * Roda separado do ingresso de propósito. O webhook só ENFILEIRA, de forma
 * síncrona e deduplicada; se o envio morasse ali, o 200 que o gateway espera
 * ficaria preso ao tempo de resposta do SMTP da Hostinger — e um timeout lá
 * faria a Cakto reenviar o evento inteiro, não só o e-mail.
 *
 * Cadência sugerida no crontab: a cada minuto. O lote é limitado para que uma
 * fila grande saia em várias passadas em vez de estourar o tempo da requisição.
 */
async function executar(req: NextRequest) {
  const auth = autenticarCron(req);
  if (!auth.ok) return fail(auth.status, auth.erro);

  const limiteBruto = Number(req.nextUrl.searchParams.get('limite') ?? '50');
  const limite = Number.isFinite(limiteBruto) ? Math.min(200, Math.max(1, limiteBruto)) : 50;

  try {
    const r = await drenarFilaDeEmail(limite);
    return ok(r);
  } catch (e) {
    return fail(500, e instanceof Error ? e.message : 'falha ao drenar a fila');
  }
}

export async function GET(req: NextRequest) {
  return executar(req);
}
export async function POST(req: NextRequest) {
  return executar(req);
}
