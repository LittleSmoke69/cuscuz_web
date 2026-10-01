import { createHash } from 'node:crypto';
import { supabaseService } from '@/lib/supabase/service';
import { ACCESS_TTL_SECONDS, PRE_SESSION_TTL_SECONDS, type SessionPayload } from '@/lib/auth/jwt';

/**
 * Sessões com estado no banco.
 *
 * Os três produtos tratam o JWT como a sessão inteira — 30 dias (7 no desktop
 * do GLeads), sem revogação e sem lista de invalidação. Lá isso é um
 * incômodo; aqui seria inaceitável, porque quem entra no Cuscuz alcança os
 * três SaaS. Uma query a mais por request compra logout global imediato.
 */

/** Teto absoluto da sessão. Nunca estendido, por mais ativa que ela esteja. */
const ABSOLUTE_LIFETIME_SECONDS = 12 * 60 * 60;

export interface SessionRow {
  id: string;
  user_id: string;
  issued_at: string;
  last_seen_at: string;
  absolute_expiry: string;
  revoked_at: string | null;
  mfa_satisfied: boolean;
}

const COLUMNS = 'id, user_id, issued_at, last_seen_at, absolute_expiry, revoked_at, mfa_satisfied';

/** O user-agent é guardado como hash: serve para detectar troca, não para perfilar. */
export function hashUserAgent(ua: string | null): string | null {
  return ua ? createHash('sha256').update(ua).digest('hex').slice(0, 32) : null;
}

export async function createSession(params: {
  userId: string;
  ip: string | null;
  userAgent: string | null;
  mfaSatisfied: boolean;
}): Promise<SessionRow> {
  // A pré-sessão vive 5 minutos: ela só serve para o usuário digitar o TOTP.
  const lifetime = params.mfaSatisfied ? ABSOLUTE_LIFETIME_SECONDS : PRE_SESSION_TTL_SECONDS;
  const absoluteExpiry = new Date(Date.now() + lifetime * 1000).toISOString();

  const { data, error } = await supabaseService
    .from('cuscuz_sessions')
    .insert({
      user_id: params.userId,
      absolute_expiry: absoluteExpiry,
      ip: params.ip,
      user_agent_hash: hashUserAgent(params.userAgent),
      mfa_satisfied: params.mfaSatisfied,
    })
    .select(COLUMNS)
    .single();

  if (error || !data) throw new Error(`Falha ao criar sessão: ${error?.message ?? 'sem retorno'}`);
  return data as SessionRow;
}

/** Sessão viva: existe, não revogada e dentro do teto absoluto. */
export async function loadLiveSession(sessionId: string): Promise<SessionRow | null> {
  const { data, error } = await supabaseService
    .from('cuscuz_sessions')
    .select(COLUMNS)
    .eq('id', sessionId)
    .is('revoked_at', null)
    .gt('absolute_expiry', new Date().toISOString())
    .maybeSingle();

  if (error) throw new Error(`Falha ao carregar sessão: ${error.message}`);
  return (data as SessionRow | null) ?? null;
}

/**
 * Promove a pré-sessão a sessão plena depois do TOTP.
 *
 * Estende o teto absoluto porque até aqui ele era de 5 minutos. É o único
 * momento em que `absolute_expiry` anda para frente.
 */
export async function markMfaSatisfied(sessionId: string): Promise<void> {
  const absoluteExpiry = new Date(Date.now() + ABSOLUTE_LIFETIME_SECONDS * 1000).toISOString();

  const { error } = await supabaseService
    .from('cuscuz_sessions')
    .update({ mfa_satisfied: true, absolute_expiry: absoluteExpiry, last_seen_at: new Date().toISOString() })
    .eq('id', sessionId)
    .is('revoked_at', null);

  if (error) throw new Error(`Falha ao confirmar MFA: ${error.message}`);
}

/**
 * Atualiza `last_seen_at` sem bloquear a resposta.
 *
 * Se falhar, a sessão continua válida — o campo é para a tela de sessões
 * ativas, não para a decisão de acesso. Derrubar um request por causa dele
 * seria trocar uma informação cosmética por indisponibilidade.
 */
export function touchSession(sessionId: string): void {
  void supabaseService
    .from('cuscuz_sessions')
    .update({ last_seen_at: new Date().toISOString() })
    .eq('id', sessionId)
    .then(({ error }) => {
      if (error) console.warn('[sessions] touch falhou:', error.message);
    });
}

export async function revokeSession(sessionId: string, reason: string): Promise<void> {
  const { error } = await supabaseService
    .from('cuscuz_sessions')
    .update({ revoked_at: new Date().toISOString(), revoked_reason: reason })
    .eq('id', sessionId)
    .is('revoked_at', null);

  if (error) throw new Error(`Falha ao revogar sessão: ${error.message}`);
}

/** Usado ao trocar senha, desativar conta ou re-matricular o TOTP. */
export async function revokeAllForUser(userId: string, reason: string): Promise<number> {
  const { data, error } = await supabaseService
    .from('cuscuz_sessions')
    .update({ revoked_at: new Date().toISOString(), revoked_reason: reason })
    .eq('user_id', userId)
    .is('revoked_at', null)
    .select('id');

  if (error) throw new Error(`Falha ao revogar sessões: ${error.message}`);
  return data?.length ?? 0;
}

export async function listLiveSessions(userId: string): Promise<SessionRow[]> {
  const { data, error } = await supabaseService
    .from('cuscuz_sessions')
    .select(COLUMNS)
    .eq('user_id', userId)
    .is('revoked_at', null)
    .gt('absolute_expiry', new Date().toISOString())
    .order('last_seen_at', { ascending: false });

  if (error) throw new Error(`Falha ao listar sessões: ${error.message}`);
  return (data ?? []) as SessionRow[];
}

/**
 * true quando o token já passou da metade do TTL.
 *
 * É assim que a sessão "desliza": a rota reemite o cookie, o teto absoluto não
 * muda, e quem está trabalhando não é deslogado de hora em hora. Reemitir a
 * cada request gastaria um Set-Cookie por chamada sem ganho nenhum.
 */
export function shouldRefreshToken(payload: SessionPayload): boolean {
  const now = Math.floor(Date.now() / 1000);
  return payload.exp - now < ACCESS_TTL_SECONDS / 2;
}
