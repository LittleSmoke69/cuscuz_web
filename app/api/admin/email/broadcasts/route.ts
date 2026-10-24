import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { enviadosHoje, listarContas } from '@/lib/email/smtp';
import { lerMarca } from '@/lib/email/disparo';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const Criar = z
  .object({
    audience_id: z.string().uuid(),
    produto: z.string().min(1),
    name: z.string().trim().min(1, 'Dê um nome ao disparo').max(160),
    template_key: z.string().min(1).optional(),
    subject: z.string().trim().min(1).max(300).optional(),
    body_html: z.string().min(1).max(200_000).optional(),
    use_brand_layout: z.boolean().default(true),
    purpose: z.enum(['marketing', 'transactional']).default('marketing'),
    tags_filter: z.array(z.string().max(60)).max(20).default([]),
    scheduled_for: z.string().datetime().optional(),
  })
  .refine((b) => b.template_key || (b.subject && b.body_html), {
    message: 'Escolha um template ou escreva assunto e corpo',
  });

const STATUS_FILA = ['pending', 'processing', 'sent', 'skipped', 'failed', 'cancelled'] as const;

/** GET — disparos com o andamento de cada um, e o que ainda cabe na cota de hoje. */
export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'email.read');

    const { data, error } = await supabaseService
      .from('email_broadcasts')
      .select('id, name, status, purpose, template_key, subject, tags_filter, total_queued, scheduled_for, created_at, queued_at, email_audiences(id, name), products(slug, name)')
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);

    const disparos = await Promise.all(
      ((data ?? []) as unknown as { id: string; status: string }[]).map(async (d) => {
        const fila: Record<string, number> = {};
        if (d.status === 'queued' || d.status === 'cancelled') {
          await Promise.all(
            STATUS_FILA.map(async (s) => {
              const { count } = await supabaseService
                .from('email_event_schedule')
                .select('id', { count: 'exact', head: true })
                .eq('broadcast_id', d.id)
                .eq('status', s);
              fila[s] = count ?? 0;
            }),
          );
        }
        return { ...d, fila };
      }),
    );

    // Cota restante: soma do que cada caixa ativa ainda pode mandar hoje.
    const contas = await listarContas();
    const cotaHoje = contas
      .filter((c) => c.is_active && c.purpose !== 'transactional')
      .reduce((soma, c) => soma + Math.max(0, (c.warmup_limit ?? c.daily_limit) - enviadosHoje(c)), 0);

    return ok({ disparos, cotaHoje });
  } catch (err) {
    return handleAuthError(err);
  }
}

/** POST — cria o disparo como RASCUNHO. Nada sai até alguém enfileirar. */
export async function POST(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'email.write');

    let body: z.infer<typeof Criar>;
    try {
      body = Criar.parse(await req.json());
    } catch (e) {
      const msg = e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos';
      return fail(400, msg);
    }

    const { data: p } = await supabaseService.from('products').select('id, slug').eq('slug', body.produto).maybeSingle();
    if (!p) return fail(404, 'Produto não encontrado');
    const produto = p as { id: string; slug: string };

    if (!(await lerMarca(produto.id))) {
      return fail(409, 'Este produto não tem marca de e-mail cadastrada — sem ela não há remetente nem layout.');
    }

    const { data: aud } = await supabaseService.from('email_audiences').select('id').eq('id', body.audience_id).maybeSingle();
    if (!aud) return fail(404, 'Audiência não encontrada');

    const criado = await withAudit(
      ctx,
      { action: 'email_broadcast.create', productSlug: produto.slug, targetKind: 'email_broadcast', targetId: body.name },
      async () => {
        const { data, error } = await supabaseService
          .from('email_broadcasts')
          .insert({
            audience_id: body.audience_id,
            product_id: produto.id,
            name: body.name,
            template_key: body.template_key ?? null,
            subject: body.template_key ? null : body.subject,
            body_html: body.template_key ? null : body.body_html,
            use_brand_layout: body.use_brand_layout,
            purpose: body.purpose,
            tags_filter: body.tags_filter,
            scheduled_for: body.scheduled_for ?? null,
            created_by: ctx.userId,
          })
          .select('id, name, status')
          .single();
        if (error || !data) throw new Error(error?.message ?? 'sem retorno');
        return data;
      },
    );

    return ok(criado);
  } catch (err) {
    return handleAuthError(err);
  }
}
