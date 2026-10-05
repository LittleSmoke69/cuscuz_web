import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { academyAuthResposta, produtoChamando } from '@/lib/academy/auth-produto';
import { aulaVisivelPara } from '@/lib/academy/acervo';
import { supabaseService } from '@/lib/supabase/service';

export const runtime = 'nodejs';

/**
 * Progresso do aluno, guardado no Cuscuz.
 *
 * GET  ?external_user_id=…   → o que ele já viu
 * POST { external_user_id, lesson_slug, status, seconds_watched }
 *
 * Mora aqui, e não no banco de cada produto, porque o aluno é a mesma pessoa
 * nos três: terminar a aula pelo ZapFlows e reencontrá-la como "não assistida"
 * no ZapTurboMax seria o mesmo acervo fingindo ser dois.
 */

const Body = z.object({
  external_user_id: z.string().trim().min(1),
  lesson_slug: z.string().trim().min(1),
  status: z.enum(['in_progress', 'completed']).default('in_progress'),
  seconds_watched: z.number().int().nonnegative().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const produto = await produtoChamando(req);
    const usuario = req.nextUrl.searchParams.get('external_user_id');
    if (!usuario) return Response.json({ ok: false, error: 'Informe external_user_id' }, { status: 400 });

    const { data, error } = await supabaseService
      .from('academy_progress')
      .select('lesson_id, status, seconds_watched, completed_at, updated_at, academy_lessons(slug)')
      .eq('product_id', produto.id)
      .eq('external_user_id', usuario);

    if (error) throw new Error(error.message);

    const itens = ((data ?? []) as unknown as {
      lesson_id: string;
      status: string;
      seconds_watched: number;
      completed_at: string | null;
      updated_at: string;
      academy_lessons: { slug: string } | null;
    }[]).map((r) => ({
      lesson_id: r.lesson_id,
      lesson_slug: r.academy_lessons?.slug ?? null,
      status: r.status,
      seconds_watched: r.seconds_watched,
      completed_at: r.completed_at,
      updated_at: r.updated_at,
    }));

    return Response.json({ ok: true, data: { itens } });
  } catch (e) {
    return academyAuthResposta(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const produto = await produtoChamando(req);

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch {
      return Response.json({ ok: false, error: 'Dados inválidos' }, { status: 400 });
    }

    /*
     * A aula é conferida contra a visibilidade do produto, não só contra a
     * existência: aceitar qualquer slug deixaria um produto gravar progresso
     * em aula que ele nem mostra — ruído que depois ninguém sabe explicar.
     */
    const lessonId = await aulaVisivelPara(produto.id, body.lesson_slug);
    if (!lessonId) return Response.json({ ok: false, error: 'Aula não disponível' }, { status: 404 });

    const agora = new Date().toISOString();

    const { error } = await supabaseService.from('academy_progress').upsert(
      {
        product_id: produto.id,
        external_user_id: body.external_user_id,
        lesson_id: lessonId,
        status: body.status,
        ...(body.seconds_watched != null ? { seconds_watched: body.seconds_watched } : {}),
        ...(body.status === 'completed' ? { completed_at: agora } : {}),
        updated_at: agora,
      },
      { onConflict: 'product_id,external_user_id,lesson_id' },
    );

    if (error) throw new Error(error.message);
    return Response.json({ ok: true, data: { lesson_id: lessonId, status: body.status } });
  } catch (e) {
    return academyAuthResposta(e);
  }
}
