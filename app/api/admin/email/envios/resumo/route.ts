import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { rotuloDoEvento } from '@/lib/email/eventos';
import { ok } from '@/lib/http';

export const runtime = 'nodejs';

const STATUS = ['pending', 'processing', 'sent', 'skipped', 'failed', 'cancelled'] as const;
const JANELAS = new Set([1, 24, 168]);

/**
 * GET /api/admin/email/envios/resumo?horas=24
 *
 * O card do topo da página de e-mails: o que os EVENTOS que chegam estão
 * mandando agora. Só a parte da fila que nasce de evento (template ou
 * automação) — disparo em massa tem o andamento dele na tela de campanha, e
 * misturar os dois esconderia uma boas-vindas parada atrás de mil promoções.
 *
 * `sem_email` conta os eventos da janela que terminaram com erro de e-mail
 * ("nenhum template nem campanha para …"): é o buraco que só aparece olhando
 * para o evento, porque na fila ele não deixa linha nenhuma. Fica de fora o
 * produto que envia pelo próprio motor — o silêncio do Cuscuz ali é o certo.
 */
export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'email.read');

    const pedidas = Number(req.nextUrl.searchParams.get('horas') ?? 24);
    const horas = JANELAS.has(pedidas) ? pedidas : 24;
    const desde = new Date(Date.now() - horas * 3_600_000).toISOString();

    const [contagens, semEmail, recentes] = await Promise.all([
      Promise.all(
        STATUS.map(async (s) => {
          const { count } = await supabaseService
            .from('email_event_schedule')
            .select('id', { count: 'exact', head: true })
            .is('broadcast_id', null)
            .eq('status', s)
            .gte('created_at', desde);
          return [s, count ?? 0] as const;
        }),
      ),
      supabaseService
        .from('billing_events')
        .select('id', { count: 'exact', head: true })
        .gte('received_at', desde)
        .ilike('process_error', 'e-mail:%')
        // Produto com motor próprio (ZapTurboMax) avisa o cliente sozinho: não é buraco.
        .not('process_error', 'ilike', '%próprio produto%'),
      supabaseService
        .from('email_event_schedule')
        .select('id, event_type, template_key, campaign_id, customer_email, status, last_error, attempts, due_at, sent_at, created_at, products(slug, name)')
        .is('broadcast_id', null)
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    if (recentes.error) throw new Error(recentes.error.message);

    return ok({
      horas,
      contagens: Object.fromEntries(contagens) as Record<(typeof STATUS)[number], number>,
      sem_email: semEmail.count ?? 0,
      recentes: ((recentes.data ?? []) as unknown as {
        id: string; event_type: string; template_key: string | null; campaign_id: string | null;
        customer_email: string; status: string; last_error: string | null; attempts: number;
        due_at: string; sent_at: string | null; created_at: string;
        products: { slug: string; name: string } | null;
      }[]).map((l) => ({
        id: l.id,
        produto: l.products?.name ?? '—',
        evento: rotuloDoEvento(l.event_type),
        origem: l.template_key ? `template ${l.template_key}` : 'automação',
        destinatario: l.customer_email,
        status: l.status,
        motivo: l.last_error,
        tentativas: l.attempts,
        quando: l.sent_at ?? l.created_at,
        agendado_para: l.status === 'pending' ? l.due_at : null,
      })),
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
