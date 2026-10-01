import type { NextRequest } from 'next/server';
import { verifySession, type SessionPayload } from '@/lib/auth/jwt';
import { SESSION_COOKIE } from '@/lib/auth/session-cookie';
import { loadLiveSession, touchSession } from '@/lib/auth/sessions';
import { supabaseService } from '@/lib/supabase/service';
import {
  capabilitiesFor,
  hasCapability,
  isIpRestricted,
  requiresMfa,
  type Capability,
  type CuscuzRole,
} from '@/lib/auth/capabilities';
import { isIpAllowed } from '@/lib/middleware/ip-allowlist';
import { clientIp, fail, newRequestId } from '@/lib/http';

export class AuthError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export interface CuscuzUser {
  id: string;
  email: string;
  full_name: string | null;
  role: CuscuzRole;
  is_active: boolean;
  totp_enabled_at: string | null;
}

export interface AccessContext {
  userId: string;
  user: CuscuzUser;
  role: CuscuzRole;
  sessionId: string;
  capabilities: readonly Capability[];
  ip: string | null;
  requestId: string;
  /** Para a rota reemitir o cookie quando o token passou da metade do TTL. */
  payload: SessionPayload;
}

const USER_COLUMNS = 'id, email, full_name, role, is_active, totp_enabled_at';

function readToken(req: NextRequest): string | null {
  const cookie = req.cookies.get(SESSION_COOKIE)?.value;
  if (cookie) return cookie;
  // Bearer aceito para scripts de operação (seed, rotação de KEK) rodando
  // contra a API. Mesmo token, mesma sessão no banco — não é um bypass.
  const header = req.headers.get('authorization');
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return null;
}

/**
 * Autentica e carrega o contexto.
 *
 * Três conferências, nesta ordem, e nenhuma delas é dispensável:
 *   1. assinatura e validade do JWT;
 *   2. a linha `cuscuz_sessions` apontada por `sid` — é o que permite revogar;
 *   3. o usuário continua ativo e o papel dele é o de AGORA, não o que estava
 *      no token quando foi emitido. Rebaixar alguém de `owner` para `analyst`
 *      tem efeito no próximo request, não quando o token dele expirar.
 */
export async function resolveAccess(
  req: NextRequest,
  opts?: { allowPreSession?: boolean },
): Promise<AccessContext> {
  const token = readToken(req);
  if (!token) throw new AuthError('Não autenticado', 401);

  const payload = await verifySession(token);
  if (!payload) throw new AuthError('Sessão inválida ou expirada', 401);

  const session = await loadLiveSession(payload.sid);
  if (!session) throw new AuthError('Sessão revogada ou expirada', 401);

  // A pré-sessão (senha ok, TOTP pendente) só vale onde explicitamente aceita.
  if (!session.mfa_satisfied && !opts?.allowPreSession) {
    throw new AuthError('Verificação em duas etapas pendente', 401);
  }

  const { data, error } = await supabaseService
    .from('cuscuz_users')
    .select(USER_COLUMNS)
    .eq('id', payload.sub)
    .maybeSingle();

  if (error) throw new AuthError('Falha ao carregar usuário', 500);
  if (!data) throw new AuthError('Usuário não encontrado', 401);

  const user = data as CuscuzUser;
  if (!user.is_active) throw new AuthError('Conta desativada', 403);

  // Papel que exige MFA e ainda não matriculou: só as rotas de matrícula
  // passam, e elas pedem `allowPreSession`.
  if (requiresMfa(user.role) && !user.totp_enabled_at && !opts?.allowPreSession) {
    throw new AuthError('Cadastre a verificação em duas etapas para continuar', 403);
  }

  touchSession(session.id);

  return {
    userId: user.id,
    user,
    role: user.role,
    sessionId: session.id,
    capabilities: capabilitiesFor(user.role),
    ip: clientIp(req),
    requestId: newRequestId(),
    payload,
  };
}

/**
 * Autentica e exige uma capacidade.
 *
 * Para as capacidades da lista restrita, também confere a allowlist de IP —
 * e aqui está o ponto: a checagem fica amarrada à CAPACIDADE, não a cada rota.
 * Rota nova que peça `credential.write` já nasce protegida, sem ninguém
 * precisar lembrar de adicionar a verificação.
 */
export async function requireCapability(
  req: NextRequest,
  capability: Capability,
): Promise<AccessContext> {
  const ctx = await resolveAccess(req);

  if (!hasCapability(ctx.role, capability)) {
    throw new AuthError(`Seu perfil não permite esta ação (${capability})`, 403);
  }

  if (isIpRestricted(capability)) {
    const allowed = await isIpAllowed(ctx.ip, 'write');
    if (!allowed) {
      throw new AuthError('Ação bloqueada: este IP não está na lista permitida', 403);
    }
  }

  return ctx;
}

/**
 * Converte AuthError em resposta. Erro inesperado vira 500 genérico — detalhe
 * de exceção em corpo de resposta é como mensagem de banco acaba na tela.
 */
export function handleAuthError(err: unknown) {
  if (err instanceof AuthError) return fail(err.status, err.message);
  console.error('[auth] erro inesperado:', err);
  return fail(500, 'Erro interno');
}
