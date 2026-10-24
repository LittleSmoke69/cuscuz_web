import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { EVENTOS } from '@/lib/email/eventos';
import {
  adicionarMembros,
  candidatosDeContas,
  candidatosDeEventos,
  candidatosDeTexto,
  candidatosDoProduto,
  previaDe,
  type Candidato,
} from '@/lib/email/audiencias';
import { emailValido, normalizarEmail } from '@/lib/identity/normalize';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 120;

const Data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data no formato AAAA-MM-DD').optional();

const Membro = z.object({
  email: z.string(),
  nome: z.string().nullish(),
  telefone: z.string().nullish(),
  documento: z.string().nullish(),
  ref: z.string().nullish(),
  tags: z.array(z.string().max(60)).max(20).default([]),
  vars: z.record(z.string(), z.string()).optional(),
});

const Corpo = z.discriminatedUnion('origem', [
  z.object({
    origem: z.literal('produto'),
    nome: z.string().trim().min(1, 'Dê um nome à audiência').max(160),
    produto: z.string().min(1),
    tipos: z.array(z.string()).default([]),
    contas: z.enum(['nenhuma', 'todas', 'ativas', 'inativas']).default('ativas'),
    desde: Data,
    ate: Data,
    previa: z.boolean().default(false),
  }),
  z.object({
    origem: z.literal('eventos'),
    nome: z.string().trim().min(1, 'Dê um nome à audiência').max(160),
    produto: z.string().min(1),
    tipos: z.array(z.string()).min(1, 'Escolha ao menos um evento'),
    desde: Data,
    ate: Data,
    previa: z.boolean().default(false),
  }),
  z.object({
    origem: z.literal('contas'),
    nome: z.string().trim().min(1, 'Dê um nome à audiência').max(160),
    produto: z.string().min(1),
    situacao: z.enum(['todas', 'ativas', 'inativas']).default('ativas'),
    desde: Data,
    ate: Data,
    previa: z.boolean().default(false),
  }),
  z.object({
    origem: z.literal('manual'),
    nome: z.string().trim().min(1, 'Dê um nome à audiência').max(160),
    produto: z.string().nullish(),
    texto: z.string().min(3, 'Cole ao menos um e-mail').max(500_000),
    previa: z.boolean().default(false),
  }),
  // Arquivo externo: a tela lê o CSV e manda só as linhas que passaram nos
  // filtros, em blocos. O primeiro bloco cria a audiência; os seguintes trazem
  // `audience_id` e só acrescentam.
  z.object({
    origem: z.literal('kiwify_csv'),
    nome: z.string().trim().min(1, 'Dê um nome à audiência').max(160),
    produto: z.string().nullish(),
    audience_id: z.string().uuid().optional(),
    filtros: z.record(z.string(), z.unknown()).optional(),
    membros: z.array(Membro).min(1).max(1000),
  }),
]);

/** GET — audiências com o tamanho de cada uma, e o catálogo para montar novas. */
export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'email.read');

    const { data, error } = await supabaseService
      .from('email_audiences')
      .select('id, name, description, source, filters_json, created_at, products(slug, name), email_audience_members(count)')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);

    const { data: produtos } = await supabaseService
      .from('products')
      .select('slug, name')
      .eq('is_active', true)
      .order('sort_order');

    const audiencias = ((data ?? []) as unknown as {
      id: string; name: string; description: string | null; source: string;
      filters_json: Record<string, unknown>; created_at: string;
      products: { slug: string; name: string } | null;
      email_audience_members: { count: number }[];
    }[]).map(({ email_audience_members, ...a }) => ({ ...a, membros: email_audience_members[0]?.count ?? 0 }));

    return ok({ audiencias, produtos: produtos ?? [], eventos: EVENTOS });
  } catch (err) {
    return handleAuthError(err);
  }
}

/**
 * POST — cria uma audiência (ou, com `previa`, só conta quantos entrariam).
 *
 * A prévia existe porque "quem teve Pix gerado nos últimos 30 dias" é uma
 * pergunta cuja resposta o operador precisa ver ANTES de gravar e, mais ainda,
 * antes de mandar algo para essa gente.
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'email.write');

    let body: z.infer<typeof Corpo>;
    try {
      body = Corpo.parse(await req.json());
    } catch (e) {
      const msg = e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos';
      return fail(400, msg);
    }

    // ── Acréscimo a uma audiência de arquivo já criada ───────────────────
    if (body.origem === 'kiwify_csv' && body.audience_id) {
      const { data: existente } = await supabaseService
        .from('email_audiences').select('id, source').eq('id', body.audience_id).maybeSingle();
      if (!existente) return fail(404, 'Audiência não encontrada');
      if ((existente as { source: string }).source !== 'kiwify_csv') return fail(409, 'Esta audiência não aceita acréscimos');

      const gravados = await adicionarMembros(body.audience_id, membrosValidos(body.membros));
      return ok({ id: body.audience_id, adicionados: gravados });
    }

    let produtoId: string | null = null;
    let produtoSlug: string | null = null;
    let lista: Candidato[] = [];
    let filtros: Record<string, unknown> = {};
    let invalidos: string[] = [];

    try {
      if (body.origem === 'produto') {
        const r = await candidatosDoProduto({ produto: body.produto, tipos: body.tipos, contas: body.contas, desde: body.desde, ate: body.ate });
        produtoId = r.produto.id; produtoSlug = r.produto.slug; lista = r.lista;
        filtros = { tipos: body.tipos, contas: body.contas, desde: body.desde ?? null, ate: body.ate ?? null };
      } else if (body.origem === 'eventos') {
        const r = await candidatosDeEventos({ produto: body.produto, tipos: body.tipos, desde: body.desde, ate: body.ate });
        produtoId = r.produto.id; produtoSlug = r.produto.slug; lista = r.lista;
        filtros = { tipos: body.tipos, desde: body.desde ?? null, ate: body.ate ?? null };
      } else if (body.origem === 'contas') {
        const r = await candidatosDeContas({ produto: body.produto, situacao: body.situacao, desde: body.desde, ate: body.ate });
        produtoId = r.produto.id; produtoSlug = r.produto.slug; lista = r.lista;
        filtros = { situacao: body.situacao, desde: body.desde ?? null, ate: body.ate ?? null };
      } else if (body.origem === 'manual') {
        const r = candidatosDeTexto(body.texto);
        lista = r.lista; invalidos = r.invalidos;
        if (body.produto) {
          const { data: p } = await supabaseService.from('products').select('id, slug').eq('slug', body.produto).maybeSingle();
          if (!p) return fail(404, 'Produto não encontrado');
          produtoId = (p as { id: string }).id; produtoSlug = (p as { slug: string }).slug;
        }
      } else {
        lista = membrosValidos(body.membros);
        filtros = body.filtros ?? {};
        if (body.produto) {
          const { data: p } = await supabaseService.from('products').select('id, slug').eq('slug', body.produto).maybeSingle();
          if (!p) return fail(404, 'Produto não encontrado');
          produtoId = (p as { id: string }).id; produtoSlug = (p as { slug: string }).slug;
        }
      }
    } catch (e) {
      return fail(400, e instanceof Error ? e.message : 'Falha ao montar a lista');
    }

    if ('previa' in body && body.previa) {
      return ok({ ...(await previaDe(lista, produtoId)), invalidos: invalidos.slice(0, 20), totalInvalidos: invalidos.length });
    }
    if (lista.length === 0) return fail(400, 'Nenhum e-mail válido para esta seleção');

    const criada = await withAudit(
      ctx,
      { action: 'email_audience.create', productSlug: produtoSlug, targetKind: 'email_audience', targetId: body.nome },
      async () => {
        const { data, error } = await supabaseService
          .from('email_audiences')
          .insert({
            product_id: produtoId,
            name: body.nome,
            source: body.origem,
            filters_json: filtros,
            created_by: ctx.userId,
          })
          .select('id, name')
          .single();
        if (error || !data) throw new Error(error?.message ?? 'sem retorno');
        const a = data as { id: string; name: string };

        try {
          const membros = await adicionarMembros(a.id, lista);
          return { id: a.id, name: a.name, membros };
        } catch (e) {
          // Lista pela metade é pior que lista nenhuma: quem a abrisse depois
          // acharia que tem a base toda.
          if (body.origem !== 'kiwify_csv') await supabaseService.from('email_audiences').delete().eq('id', a.id);
          throw e;
        }
      },
    );

    return ok(criada);
  } catch (err) {
    return handleAuthError(err);
  }
}

function membrosValidos(membros: z.infer<typeof Membro>[]): Candidato[] {
  const vistos = new Map<string, Candidato>();
  for (const m of membros) {
    const email = normalizarEmail(m.email);
    if (!emailValido(email) || vistos.has(email)) continue;
    vistos.set(email, {
      email,
      nome: m.nome?.trim() || null,
      telefone: m.telefone?.replace(/\D/g, '') || null,
      documento: m.documento?.replace(/\D/g, '') || null,
      tags: m.tags,
      vars: m.vars,
      ref: m.ref ?? null,
    });
  }
  return [...vistos.values()];
}
