import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { supabaseService } from '@/lib/supabase/service';
import { burnPasswordTime, verifyPassword } from '@/lib/auth/password';
import { signSession } from '@/lib/auth/jwt';
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from '@/lib/auth/session-cookie';
import { createSession } from '@/lib/auth/sessions';
import { requiresMfa, type CuscuzRole } from '@/lib/auth/capabilities';
import { checkLoginLimits, registerFailedLogin } from '@/lib/middleware/rate-limit';
import { clientIp, fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Body = z.object({
  email: z.string().email('E-mail inválido'),
  password: z.string().min(1, 'Senha obrigatória'),
});

interface UserRow {
  id: string;
  email: string;
  full_name: string | null;
  role: CuscuzRole;
  is_active: boolean;
  password_hash: string;
  totp_enabled_at: string | null;
}

/**
 * POST /api/auth/login
 *
 * Primeiro passo de dois. Para `owner` e `staff`, a senha correta NÃO devolve
 * uma sessão utilizável: devolve uma pré-sessão de 5 minutos que autoriza
 * exatamente uma rota, POST /api/auth/mfa/verify. Qualquer outra rota recusa
 * esse cookie.
 */
export async function POST(req: NextRequest) {
  const ip = clientIp(req);

  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch {
    return fail(400, 'E-mail e senha são obrigatórios');
  }

  const email = body.email.trim().toLowerCase();

  const limit = await checkLoginLimits(ip, email);
  if (!limit.allowed) {
    return fail(429, 'Muitas tentativas. Tente de novo em alguns minutos.', {
      reset_at: limit.resetAt,
    });
  }

  const { data, error } = await supabaseService
    .from('cuscuz_users')
    .select('id, email, full_name, role, is_active, password_hash, totp_enabled_at')
    .ilike('email', email)
    .maybeSingle();

  if (error) {
    console.error('[login] consulta falhou:', error.message);
    return fail(500, 'Erro interno');
  }

  const user = data as UserRow | null;

  if (!user) {
    // Gasta o mesmo tempo de um bcrypt real. Sem isso, e-mail inexistente
    // responde visivelmente mais rápido que senha errada — dá para enumerar
    // contas com um cronômetro.
    await burnPasswordTime();
    await registerFailedLogin(email);
    return fail(401, 'E-mail ou senha incorretos');
  }

  const passwordOk = await verifyPassword(body.password, user.password_hash);
  if (!passwordOk) {
    await registerFailedLogin(email);
    return fail(401, 'E-mail ou senha incorretos');
  }

  if (!user.is_active) return fail(403, 'Conta desativada');

  // Quem já ligou o TOTP é sempre desafiado. Quem não ligou entra direto,
  // a menos que o papel dele passe a ser obrigatório (MFA_REQUIRED_ROLES) —
  // e aí cai no cadastro antes de conseguir usar o painel.
  const hasTotp = Boolean(user.totp_enabled_at);
  const mustEnroll = requiresMfa(user.role) && !hasTotp;
  const mfaSatisfied = !hasTotp && !mustEnroll;

  const session = await createSession({
    userId: user.id,
    ip,
    userAgent: req.headers.get('user-agent'),
    mfaSatisfied,
  });

  const token = await signSession({
    userId: user.id,
    sessionId: session.id,
    role: user.role,
    mfaSatisfied,
  });

  if (mfaSatisfied) {
    await supabaseService
      .from('cuscuz_users')
      .update({ last_login_at: new Date().toISOString() })
      .eq('id', user.id);
  }

  const response = ok({
    user: { id: user.id, email: user.email, full_name: user.full_name, role: user.role },
    // O cliente usa isto para decidir a próxima tela.
    mfa_required: hasTotp,
    mfa_setup_required: mustEnroll,
  });

  response.cookies.set(SESSION_COOKIE, token, SESSION_COOKIE_OPTIONS);
  return response;
}
