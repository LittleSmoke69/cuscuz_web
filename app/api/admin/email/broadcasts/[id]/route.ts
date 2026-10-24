import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { enfileirarDisparo } from '@/lib/email/audiencias';
import { lerDisparo, lerMarca, renderizarDisparo, variaveisDoMembro } from '@/lib/email/disparo';
import { enviar } from '@/lib/email/smtp';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 120;

const Acao = z.discriminatedUnion('acao', [
  z.object({ acao: z.literal('enfileirar') }),
  z.object({ acao: z.literal('cancelar') }),
  z.object({ acao: z.literal('teste'), para: z.string().email() }),
]);

/**
 * POST — ações sobre um disparo: testar, enfileirar, cancelar.
 *
 * Enfileirar é uma ação à parte e explícita, de propósito: criar o disparo só
 * grava o rascunho. O teste usa o MESMO caminho de renderização do envio real,
 * então o que chega na caixa de quem testa é o que a lista vai receber.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireCapability(req, 'email.write');
    const { id } = await params;

    let body: z.infer<typeof Acao>;
    try {
      body = Acao.parse(await req.json());
    } catch (e) {
      const msg = e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos';
      return fail(400, msg);
    }

    const d = await lerDisparo(id);
    if (!d) return fail(404, 'Disparo não encontrado');

    if (body.acao === 'teste') {
      const marca = await lerMarca(d.product_id);
      if (!marca) return fail(409, 'Produto sem marca de e-mail');

      // Variáveis do primeiro membro real: o teste mostra como um destinatário
      // verdadeiro vai ver, não um texto de exemplo.
      const { data: m } = await supabaseService
        .from('email_audience_members')
        .select('email_normalized, name, phone, vars_json')
        .eq('audience_id', (await audienciaDe(id)) ?? '')
        .limit(1)
        .maybeSingle();
      const membro = m as { email_normalized: string; name: string | null; phone: string | null; vars_json: Record<string, string> | null } | null;
      const vars = variaveisDoMembro({
        email: body.para,
        name: membro?.name ?? null,
        phone: membro?.phone ?? null,
        vars_json: membro?.vars_json ?? null,
      });

      const r = await renderizarDisparo(d, marca, body.para, vars);
      if ('pular' in r) return fail(409, r.pular);

      const envio = await enviar({
        productId: d.product_id,
        envio: {
          para: body.para,
          assunto: `[TESTE] ${r.assunto}`,
          html: r.html,
          texto: r.texto,
          fromName: marca.marca.from_name,
          fromEmail: marca.marca.from_email,
          headers: r.cabecalhos,
        },
        // Teste não pode ser barrado pela cota de marketing do dia.
        estrito: false,
        purpose: 'any',
      });
      if (!envio.enviado) return fail(502, envio.motivo ?? 'O envio de teste falhou');
      return ok({ enviado_para: body.para });
    }

    if (body.acao === 'enfileirar') {
      const r = await withAudit(
        ctx,
        { action: 'email_broadcast.queue', targetKind: 'email_broadcast', targetId: id },
        async () => enfileirarDisparo(id),
      );
      if (!r) return fail(409, 'Este disparo já foi enfileirado ou cancelado.');
      return ok(r);
    }

    // cancelar: marca o disparo e tira da fila o que ainda não saiu. O que já
    // saiu fica registrado em email_logs; não há como desenviar.
    const cancelado = await withAudit(
      ctx,
      { action: 'email_broadcast.cancel', targetKind: 'email_broadcast', targetId: id },
      async () => {
        const { error } = await supabaseService
          .from('email_broadcasts')
          .update({ status: 'cancelled' })
          .eq('id', id)
          .in('status', ['draft', 'queued']);
        if (error) throw new Error(error.message);
        const { data } = await supabaseService
          .from('email_event_schedule')
          .update({ status: 'cancelled', last_error: 'disparo cancelado' })
          .eq('broadcast_id', id)
          .eq('status', 'pending')
          .select('id');
        return { removidos_da_fila: (data ?? []).length };
      },
    );
    return ok(cancelado);
  } catch (err) {
    return handleAuthError(err);
  }
}

async function audienciaDe(broadcastId: string): Promise<string | null> {
  const { data } = await supabaseService.from('email_broadcasts').select('audience_id').eq('id', broadcastId).maybeSingle();
  return (data as { audience_id: string } | null)?.audience_id ?? null;
}
