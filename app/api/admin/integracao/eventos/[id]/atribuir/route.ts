import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { atribuirEvento } from '@/lib/ingest/rotear-evento';
import { processarEvento } from '@/lib/ingest/process-event';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Body = z.object({
  produto: z.string().min(1),
  /** true grava o mapa oferta→produto, resolvendo todos os eventos dela. */
  aprender_oferta: z.boolean().default(true),
});

/**
 * POST /api/admin/integracao/eventos/:id/atribuir
 *
 * Diz a que produto pertence um evento que o roteamento não resolveu.
 *
 * Com `aprender_oferta`, a oferta fica mapeada e TODOS os eventos pendentes
 * dela são atribuídos de uma vez — é o que evita repetir a mesma decisão a
 * cada compra de uma oferta nova. Os eventos voltam para a fila e são
 * processados em seguida.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireCapability(req, 'ops.write');
    const { id } = await params;

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch {
      return fail(400, 'Informe o produto');
    }

    const { data } = await supabaseService
      .from('products')
      .select('id, slug')
      .eq('slug', body.produto)
      .maybeSingle();
    if (!data) return fail(404, 'Produto não encontrado');
    const produto = data as { id: string; slug: string };

    const resultado = await withAudit(
      ctx,
      {
        action: 'billing_event.atribuir',
        productSlug: produto.slug,
        targetKind: 'billing_event',
        targetId: id,
      },
      async () =>
        atribuirEvento({
          eventoId: id,
          productId: produto.id,
          aprenderOferta: body.aprender_oferta,
        }),
    );

    // Processa o que acabou de ganhar dono. Falha aqui não desfaz a
    // atribuição: o evento fica com processed_at nulo e o cron reprocessa.
    const { data: pendentes } = await supabaseService
      .from('billing_events')
      .select('id')
      .eq('product_id', produto.id)
      .is('processed_at', null)
      .limit(200);

    let processados = 0;
    for (const e of (pendentes ?? []) as { id: string }[]) {
      try {
        await processarEvento(e.id);
        processados += 1;
      } catch (err) {
        console.error('[integracao] processar após atribuir:', err);
      }
    }

    return ok({ ...resultado, processados });
  } catch (err) {
    return handleAuthError(err);
  }
}
