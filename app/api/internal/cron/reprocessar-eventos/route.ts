import type { NextRequest } from 'next/server';
import { autenticarCron } from '@/lib/auth/cron';
import { supabaseService } from '@/lib/supabase/service';
import { processarEvento } from '@/lib/ingest/process-event';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 300;

/**
 * GET|POST /api/internal/cron/reprocessar-eventos
 *
 * Reprocessa o que ficou com `processed_at` nulo e já tem dono.
 *
 * Três lugares do código prometiam que "o cron reprocessa" — o webhook quando
 * o processamento estoura depois do 200, a atribuição manual quando o lote
 * falha, o roteamento quando devolve um evento à fila. O cron não existia.
 * Uma compra que falhasse por qualquer motivo passageiro (o produto reiniciando,
 * um GRANT faltando no banco dele) ficava parada para sempre, e o cliente
 * continuava sem conta sem ninguém ser avisado.
 *
 * Idempotência: `entregarEvento` recusa evento já entregue e a liberação de
 * plano vai com chave de compra, então repetir é barato e seguro.
 *
 * Cadência sugerida no crontab: a cada 5 minutos.
 */
async function executar(req: NextRequest) {
  const auth = autenticarCron(req);
  if (!auth.ok) return fail(auth.status, auth.erro);

  const limiteBruto = Number(req.nextUrl.searchParams.get('limite') ?? '50');
  const limite = Number.isFinite(limiteBruto) ? Math.min(200, Math.max(1, limiteBruto)) : 50;

  /*
   * Teto de tentativas: um evento que falha por defeito permanente (payload
   * que o produto recusa) não pode consumir o lote de todas as rodadas
   * seguintes e empurrar os eventos novos para fora. Ele fica na tela de
   * integração com o erro, para alguém olhar.
   */
  const MAX_TENTATIVAS = 10;

  const { data, error } = await supabaseService
    .from('billing_events')
    .select('id, process_attempts')
    .is('processed_at', null)
    .not('product_id', 'is', null)
    .lt('process_attempts', MAX_TENTATIVAS)
    .order('received_at', { ascending: true })
    .limit(limite);

  if (error) return fail(500, `Falha ao listar pendentes: ${error.message}`);

  const pendentes = (data ?? []) as { id: string }[];
  let processados = 0;
  const falhas: { id: string; erro: string }[] = [];

  for (const e of pendentes) {
    try {
      await processarEvento(e.id);
      processados += 1;
    } catch (err) {
      // `processarEvento` já gravou o erro e incrementou a tentativa.
      falhas.push({ id: e.id, erro: err instanceof Error ? err.message : String(err) });
    }
  }

  return ok({ pendentes: pendentes.length, processados, falhas });
}

export async function GET(req: NextRequest) {
  return executar(req);
}
export async function POST(req: NextRequest) {
  return executar(req);
}
