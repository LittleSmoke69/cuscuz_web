import { supabaseService } from '@/lib/supabase/service';

/**
 * Rate limit em Postgres — porte do ZapFlows, com uma mudança importante.
 *
 * ZapTurboMax e GLeads usam contador em memória por processo. O ZapTurboMax
 * roda DOIS containers atrás do nginx, então o limite dele já vale o dobro do
 * configurado, de forma silenciosa. Em Postgres o contador é um só.
 *
 * A mudança: lá o limite falha ABERTO quando o banco está fora (o catch libera
 * a chamada). Aqui o login falha FECHADO. O raciocínio é que, sem banco, o
 * login não teria como funcionar de qualquer jeito — a sessão mora lá. Liberar
 * nesse caso não salva ninguém e só alarga a janela de força bruta de graça.
 */

export interface RateVerdict {
  allowed: boolean;
  used: number;
  resetAt: string;
}

export async function checkRateLimit(params: {
  key: string;
  limit: number;
  windowSeconds: number;
  /** false = só consulta, não incrementa. Ver o uso em `login` abaixo. */
  increment?: boolean;
  /** true = erro de banco bloqueia. Use em autenticação. */
  failClosed?: boolean;
}): Promise<RateVerdict> {
  const { key, limit, windowSeconds, increment = true, failClosed = false } = params;

  try {
    const { data, error } = await supabaseService.rpc('check_rate_limit', {
      p_key: key,
      p_limit: limit,
      p_window_seconds: windowSeconds,
      p_increment: increment,
    });

    if (error) throw new Error(error.message);

    const row = (Array.isArray(data) ? data[0] : data) as
      | { allowed: boolean; used: number; reset_at: string }
      | undefined;

    if (!row) throw new Error('check_rate_limit não devolveu linha');

    return { allowed: row.allowed, used: row.used, resetAt: row.reset_at };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.error(`[rate-limit] falha em "${key}":`, detail);

    const resetAt = new Date(Date.now() + windowSeconds * 1000).toISOString();
    if (failClosed) return { allowed: false, used: limit, resetAt };
    return { allowed: true, used: 0, resetAt };
  }
}

/**
 * Limite do login: por IP e por conta, as duas coisas.
 *
 * O limite por conta só anda quando a tentativa FALHA (`increment: false` na
 * consulta, e `registerFailedLogin` depois). Incrementar no sucesso deixaria
 * qualquer um trancar a conta alheia de fora só repetindo requests com o
 * e-mail certo — negação de serviço contra uma pessoa específica.
 */
export async function checkLoginLimits(ip: string | null, email: string): Promise<RateVerdict> {
  const normalized = email.trim().toLowerCase();

  const byIp = await checkRateLimit({
    key: `login:ip:${ip ?? 'desconhecido'}`,
    limit: 10,
    windowSeconds: 900,
    increment: true,
    failClosed: true,
  });
  if (!byIp.allowed) return byIp;

  return checkRateLimit({
    key: `login:conta:${normalized}`,
    limit: 5,
    windowSeconds: 900,
    increment: false,
    failClosed: true,
  });
}

export async function registerFailedLogin(email: string): Promise<void> {
  await checkRateLimit({
    key: `login:conta:${email.trim().toLowerCase()}`,
    limit: 5,
    windowSeconds: 900,
    increment: true,
  });
}

/** Limite do TOTP: sem ele, 6 dígitos são 1 milhão de tentativas em minutos. */
export async function checkMfaLimit(userId: string): Promise<RateVerdict> {
  return checkRateLimit({
    key: `mfa:${userId}`,
    limit: 8,
    windowSeconds: 300,
    increment: true,
    failClosed: true,
  });
}
