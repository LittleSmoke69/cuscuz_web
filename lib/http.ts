import { NextResponse } from 'next/server';

/**
 * Envelope único das respostas: { ok, data } | { ok: false, error }.
 *
 * Os produtos divergem — o GLeads usa { ok, data, error } e o ZapTurboMax usa
 * { success, data, error }, e cada cliente tem um caso especial para o outro.
 * O Cuscuz fala com os três, então fixa o próprio formato e normaliza na
 * borda, em lib/connector/.
 */

export type ApiOk<T> = { ok: true; data: T };
export type ApiErr = { ok: false; error: string; detail?: unknown };

export function ok<T>(data: T, init?: ResponseInit): NextResponse<ApiOk<T>> {
  return NextResponse.json({ ok: true as const, data }, init);
}

export function fail(status: number, error: string, detail?: unknown): NextResponse<ApiErr> {
  return NextResponse.json({ ok: false as const, error, ...(detail ? { detail } : {}) }, { status });
}

/** Identificador por request, para amarrar log, auditoria e resposta. */
export function newRequestId(): string {
  return crypto.randomUUID();
}

/**
 * IP do cliente atrás do nginx.
 *
 * Só confiável porque o único caminho até o app é o proxy da própria VPS, que
 * define X-Forwarded-For. Exposto direto na internet, este header é de
 * controle do cliente e não serviria para allowlist nem para rate limit.
 */
export function clientIp(req: Request): string | null {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || null;
}
