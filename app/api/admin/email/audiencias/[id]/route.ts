import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

/** GET — a audiência, uma amostra dos membros e quantos há por tag. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireCapability(req, 'email.read');
    const { id } = await params;

    const { data: a } = await supabaseService
      .from('email_audiences')
      .select('id, name, description, source, filters_json, created_at, products(slug, name)')
      .eq('id', id)
      .maybeSingle();
    if (!a) return fail(404, 'Audiência não encontrada');

    const { data: amostra } = await supabaseService
      .from('email_audience_members')
      .select('email_normalized, name, tags')
      .eq('audience_id', id)
      .order('created_at', { ascending: true })
      .limit(30);

    // Contagem por tag, sem trazer a lista inteira: uma consulta por tag
    // conhecida (as tags de uma audiência são poucas).
    const { data: tagsBrutas } = await supabaseService
      .from('email_audience_members')
      .select('tags')
      .eq('audience_id', id)
      .limit(1000);
    const nomes = new Set<string>();
    for (const t of (tagsBrutas ?? []) as { tags: string[] }[]) for (const x of t.tags) nomes.add(x);

    const tags: { tag: string; total: number }[] = [];
    for (const tag of [...nomes].slice(0, 30)) {
      const { count } = await supabaseService
        .from('email_audience_members')
        .select('id', { count: 'exact', head: true })
        .eq('audience_id', id)
        .contains('tags', [tag]);
      tags.push({ tag, total: count ?? 0 });
    }

    return ok({ audiencia: a, amostra: amostra ?? [], tags: tags.sort((x, y) => y.total - x.total) });
  } catch (err) {
    return handleAuthError(err);
  }
}

/** DELETE — apaga a lista. Recusa se algum disparo ainda aponta para ela. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireCapability(req, 'email.write');
    const { id } = await params;

    const { count } = await supabaseService
      .from('email_broadcasts')
      .select('id', { count: 'exact', head: true })
      .eq('audience_id', id);
    if ((count ?? 0) > 0) {
      return fail(409, 'Há disparos usando esta audiência. Eles guardam o histórico do que foi enviado; mantenha a lista.');
    }

    await withAudit(
      ctx,
      { action: 'email_audience.delete', targetKind: 'email_audience', targetId: id },
      async () => {
        const { error } = await supabaseService.from('email_audiences').delete().eq('id', id);
        if (error) throw new Error(error.message);
        return { id };
      },
    );
    return ok({ id });
  } catch (err) {
    return handleAuthError(err);
  }
}
