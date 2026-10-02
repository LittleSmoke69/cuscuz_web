import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { withAudit } from '@/lib/audit/with-audit';
import { invalidarProdutos } from '@/lib/ingest/rotear-evento';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * Quem envia o e-mail de cada produto, e com que nome.
 *
 * Duas coisas na mesma tela porque se decidem juntas: ligar o envio pelo Cuscuz
 * sem acertar o remetente produz e-mail saindo com o nome do produto errado,
 * que é pior que não enviar.
 */

const Salvar = z.object({
  produto: z.string().min(1),
  email_mode: z.enum(['produto', 'cuscuz', 'off']),
  from_name: z.string().min(1).max(80).optional(),
  reply_to: z.string().email().nullish(),
});

export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'email.read');

    const { data: produtos, error } = await supabaseService
      .from('products')
      .select('id, slug, name, email_mode, architecture_json')
      .order('sort_order');
    if (error) throw new Error(error.message);

    const { data: marcas } = await supabaseService
      .from('email_brands')
      .select('product_id, name, from_name, from_email, reply_to');

    const porProduto = new Map(
      ((marcas ?? []) as {
        product_id: string;
        name: string;
        from_name: string;
        from_email: string;
        reply_to: string | null;
      }[]).map((m) => [m.product_id, m]),
    );

    const { data: contasData } = await supabaseService
      .from('smtp_accounts')
      .select('auth_username, product_id')
      .eq('is_active', true);

    const contas = (contasData ?? []) as { auth_username: string; product_id: string | null }[];

    const linhas = ((produtos ?? []) as {
      id: string;
      slug: string;
      name: string;
      email_mode: string;
      architecture_json: { email?: string } | null;
    }[]).map((p) => {
      const marca = porProduto.get(p.id);

      /*
       * A caixa que atenderia este produto: a dedicada, se existir, senão a
       * compartilhada. É o que permite a tela avisar que o remetente sai por um
       * domínio que não é o do produto — a causa de e-mail em spam que mais
       * custa tempo para diagnosticar depois, porque nada falha na hora.
       */
      const caixa =
        contas.find((c) => c.product_id === p.id) ?? contas.find((c) => c.product_id === null) ?? null;

      const dominioCaixa = caixa?.auth_username.split('@')[1] ?? null;
      const dominioRemetente = marca?.from_email.split('@')[1] ?? null;

      return {
        slug: p.slug,
        name: p.name,
        email_mode: p.email_mode,
        tem_motor_proprio: p.architecture_json?.email === 'proprio',
        marca: marca
          ? {
              from_name: marca.from_name,
              from_email: marca.from_email,
              reply_to: marca.reply_to,
            }
          : null,
        caixa: caixa?.auth_username ?? null,
        // Alinhamento DMARC: o domínio do remetente tem que ser o da caixa.
        alinhado: Boolean(dominioCaixa && dominioRemetente && dominioCaixa === dominioRemetente),
      };
    });

    return ok({ produtos: linhas });
  } catch (e) {
    const r = handleAuthError(e);
    if (r) return r;
    return fail(500, e instanceof Error ? e.message : 'Falha ao ler a configuração');
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'email.write');
    const corpo = Salvar.safeParse(await req.json());
    if (!corpo.success) return fail(400, corpo.error.issues[0]?.message ?? 'Dados inválidos');
    const d = corpo.data;

    const { data: produto } = await supabaseService
      .from('products')
      .select('id, slug')
      .eq('slug', d.produto)
      .maybeSingle();

    const p = produto as { id: string; slug: string } | null;
    if (!p) return fail(404, `Produto "${d.produto}" não existe.`);

    /*
     * Ligar o envio pelo Cuscuz exige caixa ativa que atenda o produto.
     *
     * Sem a trava, o modo gravaria 'cuscuz', os eventos entrariam na fila e
     * cada um morreria em "nenhuma conta disponível" — um acúmulo silencioso
     * que só apareceria quando alguém abrisse a tela de disparos. Recusar na
     * hora diz o que fazer enquanto a pessoa ainda está olhando.
     */
    if (d.email_mode === 'cuscuz') {
      const { data: contas } = await supabaseService
        .from('smtp_accounts')
        .select('id')
        .eq('is_active', true)
        .or(`product_id.eq.${p.id},product_id.is.null`)
        .limit(1);

      if (!contas || contas.length === 0) {
        return fail(
          409,
          'Nenhuma caixa de envio ativa atende este produto. Cadastre uma em "Contas de envio" antes de ligar o envio pelo Cuscuz.',
        );
      }
    }

    return await withAudit(
      ctx,
      {
        action: 'email_sender.update',
        productSlug: p.slug,
        targetKind: 'product',
        targetId: p.id,
      },
      async () => {
        const { error } = await supabaseService
          .from('products')
          .update({ email_mode: d.email_mode, updated_at: new Date().toISOString() })
          .eq('id', p.id);
        if (error) throw new Error(error.message);

        if (d.from_name || d.reply_to !== undefined) {
          const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
          if (d.from_name) {
            patch.from_name = d.from_name;
            patch.name = d.from_name;
          }
          if (d.reply_to !== undefined) patch.reply_to = d.reply_to;

          const { error: e2 } = await supabaseService
            .from('email_brands')
            .update(patch)
            .eq('product_id', p.id);
          if (e2) throw new Error(e2.message);
        }

        // O roteamento guarda produtos em cache; mudar o modo sem derrubá-lo
        // deixaria a decisão antiga valendo por até um minuto.
        invalidarProdutos();

        return { salvo: true, produto: p.slug, email_mode: d.email_mode };
      },
    ).then((r) => ok(r));
  } catch (e) {
    const r = handleAuthError(e);
    if (r) return r;
    return fail(500, e instanceof Error ? e.message : 'Falha ao salvar');
  }
}
