import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { withAudit } from '@/lib/audit/with-audit';
import { invalidar } from '@/lib/cache/memoria';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * PATCH /api/admin/products/:slug
 *
 * Liga e desliga a ENTREGA de eventos para um produto.
 *
 * O campo existia no banco desde a 0002 e nascia `off` em todos — por decisão:
 * ligar a entrega é operação, não migration. Só que não havia caminho de
 * escrita em lugar nenhum, então "decisão de operação" virava "editar o banco
 * à mão", e na prática ninguém ligou: as compras do ZapFlows chegavam,
 * viravam pagamento no armazém e paravam ali, sem conta criada do outro lado.
 *
 * `replay_raw` não entra na lista porque a rota de entrega ainda não o
 * implementa — oferecer um modo que responde "ainda não implementado" seria
 * um botão que quebra a integração em silêncio.
 */

const MODOS = ['off', 'shadow', 'apply'] as const;

const Body = z.object({
  delivery_mode: z.enum(MODOS),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const ctx = await requireCapability(req, 'product.write');
    const { slug } = await params;

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch {
      return fail(400, `Modo inválido. Use: ${MODOS.join(', ')}.`);
    }

    const { data } = await supabaseService
      .from('products')
      .select('id, slug, name, delivery_mode, capabilities_json')
      .eq('slug', slug)
      .maybeSingle();

    if (!data) return fail(404, 'Produto não encontrado');
    const produto = data as {
      id: string;
      slug: string;
      name: string;
      delivery_mode: string;
      capabilities_json: string[] | null;
    };

    /*
     * Recusa `apply` para quem não declarou como receber.
     *
     * Ligado assim, cada compra tentaria entregar e falharia no mesmo ponto,
     * uma vez por tentativa do cron — ruído que esconde as falhas de verdade.
     * O handshake é o que preenche `capabilities_json`, então a saída é
     * "Verificar" na mesma tela.
     */
    const capacidades = Array.isArray(produto.capabilities_json) ? produto.capabilities_json : [];
    const sabeReceber = capacidades.includes('billing_apply') || capacidades.includes('account.create');
    if (body.delivery_mode === 'apply' && !sabeReceber) {
      return fail(
        409,
        `${produto.name} não declara billing_apply nem account.create. Rode "Verificar" antes de ligar a entrega.`,
      );
    }

    const resultado = await withAudit(
      ctx,
      {
        action: 'product.delivery_mode',
        productSlug: produto.slug,
        targetKind: 'product',
        targetId: produto.id,
        before: { delivery_mode: produto.delivery_mode },
      },
      async () => {
        const { error } = await supabaseService
          .from('products')
          .update({ delivery_mode: body.delivery_mode, updated_at: new Date().toISOString() })
          .eq('id', produto.id);
        if (error) throw new Error(error.message);

        // O roteamento guarda produtos em cache; sem invalidar, a entrega
        // continuaria desligada até o TTL vencer.
        invalidar('produtos:');

        return { slug: produto.slug, delivery_mode: body.delivery_mode };
      },
    );

    return ok(resultado);
  } catch (err) {
    return handleAuthError(err);
  }
}

/**
 * PUT é o mesmo handler.
 *
 * O proxy na frente dos apps da casa (BunkerWeb) só deixa passar
 * GET|POST|HEAD|QUERY|PUT|DELETE|OPTIONS: PATCH volta 405 do proxy, sem chegar
 * à aplicação, e a tela mostra um erro que não existe no código. A tela chama
 * PUT; PATCH fica para quem chama sem passar pelo proxy.
 */
export const PUT = PATCH;
