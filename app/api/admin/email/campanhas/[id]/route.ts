import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { EVENTOS } from '@/lib/email/eventos';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * Uma automação por evento: ler inteira, editar, ligar ou desligar.
 *
 * Antes desta rota a automação só podia ser CRIADA — e nascia desligada, com a
 * tela dizendo "ligue quando estiver pronta" sem existir onde ligar. Toda
 * automação criada pelo painel ficava parada para sempre.
 */

const CAMPOS = 'id, name, event_type, delay_minutes, subject, body_html, use_brand_layout, stop_if_converted, active, products(slug, name)';

const Editar = z
  .object({
    name: z.string().min(1, 'Dê um nome à automação'),
    event_type: z.string().min(1),
    delay_minutes: z.number().int().min(0).max(43200),
    subject: z.string().min(1, 'Assunto obrigatório'),
    body_html: z.string().min(1, 'Corpo obrigatório'),
    stop_if_converted: z.boolean(),
    active: z.boolean(),
  })
  .partial();

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireCapability(req, 'email.read');
    const { id } = await params;
    const { data, error } = await supabaseService.from('email_event_campaigns').select(CAMPOS).eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return fail(404, 'Automação não encontrada');
    return ok(data);
  } catch (err) {
    return handleAuthError(err);
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireCapability(req, 'email.write');
    const { id } = await params;

    let body: z.infer<typeof Editar>;
    try {
      body = Editar.parse(await req.json());
    } catch (e) {
      const msg = e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos';
      return fail(400, msg);
    }
    if (Object.keys(body).length === 0) return fail(400, 'Nada para alterar');
    if (body.event_type && !EVENTOS.some((e) => e.valor === body.event_type)) return fail(400, 'Evento desconhecido');

    const { data: atual } = await supabaseService
      .from('email_event_campaigns')
      .select('id, name, event_type, delay_minutes, subject, active, stop_if_converted, products(slug)')
      .eq('id', id)
      .maybeSingle();
    if (!atual) return fail(404, 'Automação não encontrada');
    const antes = atual as unknown as { name: string; active: boolean; products: { slug: string } | null };

    // Ligar/desligar tem ação própria na auditoria: é a mudança que alcança
    // clientes, e é a que se procura quando alguém pergunta "quem ligou isso?".
    const soAtivacao = Object.keys(body).length === 1 && body.active !== undefined;
    const acao = soAtivacao ? (body.active ? 'email_campaign.activate' : 'email_campaign.deactivate') : 'email_campaign.update';

    const linha = await withAudit(
      ctx,
      {
        action: acao,
        productSlug: antes.products?.slug ?? null,
        targetKind: 'email_event_campaign',
        targetId: id,
        before: atual,
      },
      async () => {
        const { data, error } = await supabaseService
          .from('email_event_campaigns')
          .update({ ...body, updated_at: new Date().toISOString() })
          .eq('id', id)
          .select(CAMPOS)
          .single();
        if (error || !data) throw new Error(error?.message ?? 'sem retorno');
        return data;
      },
    );

    return ok(linha);
  } catch (err) {
    return handleAuthError(err);
  }
}
