import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { rotuloDoEvento } from '@/lib/email/eventos';
import { ok } from '@/lib/http';

export const runtime = 'nodejs';

const STATUS = ['pending', 'processing', 'sent', 'skipped', 'failed', 'cancelled'] as const;
const JANELAS = new Set([1, 24, 168]);
const POR_PAGINA = 10;

/** Filtro da lista: um grupo de status da fila, ou os eventos que não geraram e-mail. */
const FILTROS: Record<string, readonly string[] | 'sem_email'> = {
  todos: STATUS,
  sent: ['sent'],
  fila: ['pending', 'processing'],
  skipped: ['skipped'],
  failed: ['failed'],
  sem_email: 'sem_email',
};

/**
 * GET /api/admin/email/envios/resumo?horas=24&filtro=todos&pagina=1
 *
 * O card de E-mails: o que os EVENTOS que chegam estão mandando. Só a parte
 * da fila que nasce de evento (template ou automação) — disparo em massa tem o
 * andamento dele na tela de campanha, e misturar os dois esconderia uma
 * boas-vindas parada atrás de mil promoções.
 *
 * `sem_email` são os eventos da janela que terminaram com erro de e-mail
 * ("nenhum template nem campanha para …"): o buraco que só aparece olhando
 * para o evento, porque na fila ele não deixa linha nenhuma. Fica de fora o
 * produto que envia pelo próprio motor — o silêncio do Cuscuz ali é o certo.
 */
export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'email.read');

    const sp = req.nextUrl.searchParams;
    const pedidas = Number(sp.get('horas') ?? 24);
    const horas = JANELAS.has(pedidas) ? pedidas : 24;
    const desde = new Date(Date.now() - horas * 3_600_000).toISOString();
    const filtro = (sp.get('filtro') ?? 'todos') in FILTROS ? (sp.get('filtro') ?? 'todos') : 'todos';
    const pagina = Math.max(1, Math.floor(Number(sp.get('pagina') ?? 1)) || 1);
    const de = (pagina - 1) * POR_PAGINA;

    const semEmail = () =>
      supabaseService
        .from('billing_events')
        .select('id, event_type, customer_email, received_at, process_error, products(slug, name)', { count: 'exact' })
        .gte('received_at', desde)
        .ilike('process_error', 'e-mail:%')
        .not('process_error', 'ilike', '%próprio produto%');

    const [contagens, totalSemEmail] = await Promise.all([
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
        .not('process_error', 'ilike', '%próprio produto%'),
    ]);

    let itens: unknown[] = [];
    let total = 0;

    if (FILTROS[filtro] === 'sem_email') {
      const { data, count, error } = await semEmail().order('received_at', { ascending: false }).range(de, de + POR_PAGINA - 1);
      if (error) throw new Error(error.message);
      total = count ?? 0;
      itens = ((data ?? []) as unknown as {
        id: string; event_type: string; customer_email: string | null; received_at: string; process_error: string;
        products: { slug: string; name: string } | null;
      }[]).map((l) => ({
        id: l.id,
        produto: l.products?.name ?? 'sem produto',
        evento: rotuloDoEvento(l.event_type),
        origem: null,
        destinatario: l.customer_email ?? '—',
        status: 'sem_email',
        motivo: l.process_error.replace(/^e-mail:\s*/, ''),
        quando: l.received_at,
        agendado_para: null,
      }));
    } else {
      const { data, count, error } = await supabaseService
        .from('email_event_schedule')
        .select('id, event_type, template_key, customer_email, status, last_error, due_at, sent_at, created_at, products(slug, name)', { count: 'exact' })
        .is('broadcast_id', null)
        .gte('created_at', desde)
        .in('status', FILTROS[filtro] as string[])
        .order('created_at', { ascending: false })
        .range(de, de + POR_PAGINA - 1);
      if (error) throw new Error(error.message);
      total = count ?? 0;
      itens = ((data ?? []) as unknown as {
        id: string; event_type: string; template_key: string | null; customer_email: string; status: string;
        last_error: string | null; due_at: string; sent_at: string | null; created_at: string;
        products: { slug: string; name: string } | null;
      }[]).map((l) => ({
        id: l.id,
        produto: l.products?.name ?? '—',
        evento: rotuloDoEvento(l.event_type),
        origem: l.template_key ? `template ${l.template_key}` : 'automação',
        destinatario: l.customer_email,
        status: l.status,
        motivo: l.status === 'sent' ? null : l.last_error,
        quando: l.sent_at ?? l.created_at,
        agendado_para: l.status === 'pending' ? l.due_at : null,
      }));
    }

    return ok({
      horas,
      filtro,
      pagina,
      por_pagina: POR_PAGINA,
      total,
      contagens: Object.fromEntries(contagens) as Record<(typeof STATUS)[number], number>,
      sem_email: totalSemEmail.count ?? 0,
      itens,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
