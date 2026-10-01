import { supabaseService } from '@/lib/supabase/service';
import { redactObject } from '@/lib/audit/redact';
import type { AccessContext } from '@/lib/middleware/auth';

/**
 * Auditoria que não dá para esquecer.
 *
 * O padrão é: grava a linha como 'pending' ANTES de agir, executa, fecha a
 * linha com o resultado. Se o processo morrer no meio, sobra uma linha
 * 'pending' — que é exatamente o que se quer ver, em vez de uma ação sem
 * registro nenhum.
 *
 * `AuditContext` é passado como PRIMEIRO parâmetro de toda função de escrita
 * de conector, e `lib/connector/client.ts` se recusa a enviar sem ele. Não é
 * disciplina, é tipo: uma chamada sem auditoria não compila.
 */

export interface AuditSpec {
  /** 'credential.rotate', 'customer.set_active', 'product.update' */
  action: string;
  productSlug?: string | null;
  targetKind?: string | null;
  targetId?: string | null;
  before?: unknown;
}

export interface AuditContext {
  readonly id: number;
  readonly requestId: string;
  readonly actorId: string;
  readonly productSlug: string | null;
}

async function openAuditRow(ctx: AccessContext, spec: AuditSpec): Promise<number> {
  const { data, error } = await supabaseService
    .from('cuscuz_audit_log')
    .insert({
      actor_id: ctx.userId,
      actor_email: ctx.user.email,
      actor_ip: ctx.ip,
      session_id: ctx.sessionId,
      action: spec.action,
      product_slug: spec.productSlug ?? null,
      target_kind: spec.targetKind ?? null,
      target_id: spec.targetId ?? null,
      before_json: redactObject(spec.before),
      outcome: 'pending',
      request_id: ctx.requestId,
    })
    .select('id')
    .single();

  if (error || !data) {
    // Falha fechada: sem auditoria, a ação não acontece. Uma escrita em
    // produto feita sem registro é pior que uma escrita que não aconteceu —
    // a segunda o operador repete, a primeira ninguém descobre.
    throw new Error(`Não foi possível abrir a auditoria: ${error?.message ?? 'sem retorno'}`);
  }
  return (data as { id: number }).id;
}

async function closeAuditRow(
  id: number,
  outcome: 'ok' | 'denied' | 'error',
  error: string | null,
  after: unknown,
): Promise<void> {
  const { error: rpcError } = await supabaseService.rpc('cuscuz_audit_finish', {
    p_id: id,
    p_outcome: outcome,
    p_error: error,
    p_after_json: redactObject(after),
  });

  if (rpcError) {
    // Não propaga: a ação já aconteceu, e estourar aqui faria o chamador achar
    // que ela falhou. A linha fica 'pending' e o painel de auditoria mostra.
    console.error(`[audit] falha ao fechar a linha ${id}:`, rpcError.message);
  }
}

/**
 * Executa `fn` com auditoria em volta.
 *
 * O valor devolvido por `fn` é gravado em `after_json` depois de passar pela
 * redação por lista de permitidos — ver lib/audit/redact.ts, e a razão
 * concreta: o GLeads devolve senha em claro em uma das respostas que o
 * conector vai consumir.
 */
export async function withAudit<T>(
  ctx: AccessContext,
  spec: AuditSpec,
  fn: (audit: AuditContext) => Promise<T>,
): Promise<T> {
  const id = await openAuditRow(ctx, spec);

  const audit: AuditContext = {
    id,
    requestId: ctx.requestId,
    actorId: ctx.userId,
    productSlug: spec.productSlug ?? null,
  };

  try {
    const result = await fn(audit);
    await closeAuditRow(id, 'ok', null, result);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await closeAuditRow(id, 'error', message, null);
    throw err;
  }
}

/** Registra uma tentativa barrada por permissão ou allowlist. */
export async function recordDenied(ctx: AccessContext, spec: AuditSpec, reason: string): Promise<void> {
  try {
    const id = await openAuditRow(ctx, spec);
    await closeAuditRow(id, 'denied', reason, null);
  } catch (err) {
    console.error('[audit] falha ao registrar negativa:', err);
  }
}
