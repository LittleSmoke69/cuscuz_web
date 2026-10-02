/**
 * Implementação de referência do contrato do conector Cuscuz — v1.
 *
 * COPIE ESTE ARQUIVO para o produto novo, ajuste as projeções ao schema dele e
 * exponha as rotas. Está escrito para Next App Router + supabase-js, que é o
 * padrão dos quatro projetos da casa; com outro stack, o que importa é manter
 * o formato das respostas (ver docs/CONTRATO-CONECTOR.md).
 *
 * Não tem dependência além do client do banco. Nada aqui importa código do
 * Cuscuz: o acoplamento é o CONTRATO, não a biblioteca.
 */

// ⚠️ Troque por como o seu produto obtém o client (service role / server side).
import { supabaseService } from '@/lib/supabase/service';

// ⚠️ E por como ele lê segredo (process.env ou um cofre).
const lerChave = () => process.env.CUSCUZ_API_KEY?.trim();

// ─── 1. Autenticação ────────────────────────────────────────────────────────

export class CuscuzAuthError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/** Comparação em tempo constante: `a === b` vaza o segredo pelo tempo de resposta. */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function requireCuscuzKey(req: Request): void {
  const esperada = lerChave();
  // 503 e não 401: é implantação faltando, não credencial errada — e do outro
  // lado isso distingue "ninguém configurou" de "alguém tentou entrar".
  if (!esperada) throw new CuscuzAuthError('CUSCUZ_API_KEY não configurada', 503);

  const bearer = req.headers.get('authorization') || '';
  const doBearer = /^Bearer\s+/i.test(bearer) ? bearer.replace(/^Bearer\s+/i, '').trim() : '';
  // Header only. Querystring vaza em log de acesso, Referer e histórico.
  const fornecida = (req.headers.get('x-internal-api-key') || doBearer).trim();

  if (!fornecida || !timingSafeEqual(fornecida, esperada)) {
    throw new CuscuzAuthError('Unauthorized', 401);
  }
}

export function cuscuzError(e: unknown): Response {
  const err = e as CuscuzAuthError;
  const status = typeof err?.status === 'number' ? err.status : 500;
  return Response.json({ ok: false, error: err?.message || 'Erro interno' }, { status });
}

// ─── 2. Paginação por keyset ────────────────────────────────────────────────

export interface Pagina<T> {
  items: T[];
  next_cursor: string | null;
  has_more: boolean;
  server_time: string;
}

interface Cursor {
  c: string;
  i: string;
}

/*
 * `since` e `cursor` são controlados por quem chama e vão INTERPOLADOS na
 * string de filtro do PostgREST, onde a vírgula separa condições. Sem
 * validar, `2020-01-01,id.in.(…)` vira uma condição OR extra em vez de uma
 * data. Recuse o que não casa o formato; não tente limpar.
 */
const ISO_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function dataValida(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const v = valor.trim();
  if (!ISO_RE.test(v)) return null;
  return Number.isNaN(new Date(v).getTime()) ? null : v;
}

export function lerOpcoes(sp: URLSearchParams) {
  const bruto = parseInt(sp.get('limit') || '200', 10);
  return {
    since: dataValida(sp.get('since')),
    cursor: sp.get('cursor'),
    limit: Math.min(Math.max(Number.isFinite(bruto) ? bruto : 200, 1), 500),
  };
}

function decodificar(raw: string | null): Cursor | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (typeof o?.c !== 'string' || typeof o?.i !== 'string') return null;
    if (!dataValida(o.c) || !UUID_RE.test(o.i)) return null;
    return o;
  } catch {
    return null;
  }
}

const codificar = (c: Cursor) => Buffer.from(JSON.stringify(c), 'utf8').toString('base64url');

/**
 * Consulta paginada genérica.
 *
 * Keyset, não offset: offset pula e repete linhas quando o conjunto muda no
 * meio da varredura, que é o que uma tabela de pagamentos faz em produção.
 *
 * `temUpdatedAt = true` filtra `since` por created_at OU updated_at. É o
 * cuidado que torna seguro um `updated_at` ANULÁVEL (o caso do ZapTurboMax):
 * ordenar por ele descartaria em silêncio toda linha nunca atualizada.
 */
export async function paginar<T extends { id: string; created_at: string }>(
  tabela: string,
  colunas: string,
  opcoes: ReturnType<typeof lerOpcoes>,
  temUpdatedAt = true,
): Promise<Pagina<T>> {
  const cursor = decodificar(opcoes.cursor);

  let query = supabaseService
    .from(tabela)
    .select(colunas)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(opcoes.limit + 1);

  if (opcoes.since) {
    query = temUpdatedAt
      ? query.or(`created_at.gte.${opcoes.since},updated_at.gte.${opcoes.since}`)
      : query.gte('created_at', opcoes.since);
  }
  if (cursor) {
    query = query.or(`created_at.gt.${cursor.c},and(created_at.eq.${cursor.c},id.gt.${cursor.i})`);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const linhas = (data ?? []) as unknown as T[];
  const has_more = linhas.length > opcoes.limit;
  const items = has_more ? linhas.slice(0, opcoes.limit) : linhas;
  const ultimo = items[items.length - 1];

  return {
    items,
    next_cursor: has_more && ultimo ? codificar({ c: ultimo.created_at, i: ultimo.id }) : null,
    has_more,
    server_time: new Date().toISOString(),
  };
}

// ─── 3. Health ──────────────────────────────────────────────────────────────

export interface ConfigHealth {
  productSlug: string;
  /** SÓ o que existe de verdade. Ver docs/CONTRATO-CONECTOR.md. */
  capabilities: string[];
  /** 'materialized' se há job que escreve status='expired'; senão 'computed'. */
  expirySemantics: 'materialized' | 'computed';
  periodRule: Record<string, unknown>;
  /** Tabelas a contar. Falha de banco NÃO derruba a rota. */
  contar?: string[];
}

export async function montarHealth(cfg: ConfigHealth) {
  const counts: Record<string, number | null> = {};
  let erroBanco: string | null = null;

  for (const tabela of cfg.contar ?? []) {
    // try/catch por tabela: o health precisa responder JUSTAMENTE quando algo
    // está errado. Derrubar a rota por uma contagem faria o Cuscuz ver
    // "produto fora do ar" e perder a resposta inteira — inclusive a versão do
    // contrato, que é o que ele precisa saber nessa hora.
    try {
      const { count, error } = await supabaseService
        .from(tabela)
        .select('id', { count: 'exact', head: true });
      if (error) {
        erroBanco ??= error.message;
        counts[tabela] = null;
      } else {
        counts[tabela] = count ?? null;
      }
    } catch (e) {
      erroBanco ??= e instanceof Error ? e.message : String(e);
      counts[tabela] = null;
    }
  }

  return {
    product_slug: cfg.productSlug,
    contract_versions: [1],
    capabilities: cfg.capabilities,
    expiry_semantics: cfg.expirySemantics,
    period_rule: cfg.periodRule,
    counts,
    database_ok: erroBanco === null,
    database_error: erroBanco,
    server_time: new Date().toISOString(),
  };
}

// ─── 4. Exemplo de rota ─────────────────────────────────────────────────────
//
// app/api/internal/cuscuz/v1/health/route.ts
//
//   export const runtime = 'nodejs';
//   export async function GET(req: Request) {
//     try {
//       requireCuscuzKey(req);
//       return Response.json({ ok: true, data: await montarHealth({
//         productSlug: 'meusaas',
//         capabilities: ['export_users'],
//         expirySemantics: 'computed',
//         periodRule: { default_days: 30 },
//         contar: ['profiles'],
//       })});
//     } catch (e) { return cuscuzError(e); }
//   }
//
// app/api/internal/cuscuz/v1/users/route.ts
//
//   export async function GET(req: Request) {
//     try {
//       requireCuscuzKey(req);
//       const opcoes = lerOpcoes(new URL(req.url).searchParams);
//       const pagina = await paginar('profiles',
//         // password_hash JAMAIS entra aqui.
//         'id, email, full_name, role, is_active, created_at, updated_at',
//         opcoes);
//       return Response.json({ ok: true, data: {
//         ...pagina,
//         items: pagina.items.map((p: any) => ({
//           external_user_id: p.id, email: p.email, full_name: p.full_name,
//           role: p.role, is_active: p.is_active,
//           created_at: p.created_at, updated_at: p.updated_at,
//         })),
//       }});
//     } catch (e) { return cuscuzError(e); }
//   }
