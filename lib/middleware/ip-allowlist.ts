import { supabaseService } from '@/lib/supabase/service';

/**
 * Allowlist de IP para as ações que fazem estrago.
 *
 * Nunca cobre o login — ver o comentário em lib/auth/capabilities.ts. Cobre
 * gravar credencial, mexer no registro de produtos, administrar usuários e
 * escrever nos produtos.
 *
 * Isto é a SEGUNDA camada. A primeira deveria ser o painel atrás de Cloudflare
 * Access ou Tailscale: o Cuscuz não tem usuário anônimo e não precisa estar na
 * internet aberta. Trinta minutos de configuração que removem uma classe
 * inteira de risco, e nada aqui substitui isso.
 */

export interface AllowlistEntry {
  id: string;
  cidr: string;
  label: string;
  applies_to: 'write' | 'all';
}

/**
 * Lista vazia = allowlist DESLIGADA, tudo passa.
 *
 * Decisão consciente: a alternativa (lista vazia bloqueia tudo) significa que
 * aplicar a migration tranca o dono fora do próprio painel antes de ele ter
 * como cadastrar o primeiro IP. Ligar a allowlist é um ato explícito — cadastrar
 * a primeira faixa.
 */
export async function isIpAllowed(ip: string | null, scope: 'write' | 'all'): Promise<boolean> {
  const { data, error } = await supabaseService
    .from('cuscuz_ip_allowlist')
    .select('id, cidr, label, applies_to')
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);

  if (error) {
    // Falha fechada: se não dá para saber se o IP é permitido, não se executa
    // uma ação da lista restrita. Diferente do rate limit, aqui o erro não é
    // "deixa passar que depois a gente vê".
    console.error('[ip-allowlist] falha ao consultar:', error.message);
    return false;
  }

  const entries = (data ?? []) as AllowlistEntry[];
  const applicable = entries.filter((e) => e.applies_to === 'all' || e.applies_to === scope);

  if (applicable.length === 0) return true; // allowlist não configurada
  if (!ip) return false;

  return applicable.some((e) => ipMatchesCidr(ip, e.cidr));
}

/**
 * Casamento de IP com CIDR, IPv4 e IPv6.
 *
 * Feito à mão porque a alternativa é mais uma dependência para comparar
 * prefixo de bits. O Postgres faria isso nativamente com `inet <<= cidr`, mas
 * a consulta passa pelo PostgREST, que não expõe esse operador — daí a
 * comparação vir para cá depois de buscar as (poucas) faixas cadastradas.
 */
export function ipMatchesCidr(ip: string, cidr: string): boolean {
  const [range, bitsRaw] = cidr.split('/');
  if (!range) return false;

  const ipBytes = parseIp(ip);
  const rangeBytes = parseIp(range);
  if (!ipBytes || !rangeBytes || ipBytes.length !== rangeBytes.length) return false;

  const bits = bitsRaw === undefined ? ipBytes.length * 8 : Number(bitsRaw);
  if (!Number.isInteger(bits) || bits < 0 || bits > ipBytes.length * 8) return false;

  const fullBytes = Math.floor(bits / 8);
  for (let i = 0; i < fullBytes; i++) {
    if (ipBytes[i] !== rangeBytes[i]) return false;
  }

  const remaining = bits % 8;
  if (remaining === 0) return true;

  const mask = (0xff << (8 - remaining)) & 0xff;
  return (ipBytes[fullBytes]! & mask) === (rangeBytes[fullBytes]! & mask);
}

function parseIp(value: string): number[] | null {
  const raw = value.trim();

  if (raw.includes('.') && !raw.includes(':')) {
    const parts = raw.split('.');
    if (parts.length !== 4) return null;
    const bytes = parts.map(Number);
    if (bytes.some((b) => !Number.isInteger(b) || b < 0 || b > 255)) return null;
    return bytes;
  }

  if (raw.includes(':')) return parseIpv6(raw);
  return null;
}

function parseIpv6(value: string): number[] | null {
  // Endereço mapeado (::ffff:1.2.3.4) vira IPv4: é como o nginx entrega um
  // cliente IPv4 quando o socket é IPv6, e comparar isso com uma faixa IPv6
  // nunca casaria.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(value);
  if (mapped?.[1]) return parseIp(mapped[1]);

  const [headRaw, tailRaw, extra] = value.split('::');
  if (extra !== undefined) return null;

  const toGroups = (s: string | undefined): number[] | null => {
    if (!s) return [];
    const out: number[] = [];
    for (const g of s.split(':')) {
      if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
      const n = parseInt(g, 16);
      out.push((n >> 8) & 0xff, n & 0xff);
    }
    return out;
  };

  const head = toGroups(headRaw);
  const tail = tailRaw === undefined ? [] : toGroups(tailRaw);
  if (head === null || tail === null) return null;

  if (tailRaw === undefined) return head.length === 16 ? head : null;

  const fill = 16 - head.length - tail.length;
  if (fill < 0) return null;
  return [...head, ...new Array<number>(fill).fill(0), ...tail];
}
