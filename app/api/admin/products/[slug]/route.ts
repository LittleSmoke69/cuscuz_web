import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { withAudit } from '@/lib/audit/with-audit';
import { invalidar } from '@/lib/cache/memoria';
import { fail, ok } from '@/lib/http';
import { licenseConfigured } from '@/lib/hosted/license';
import { idsHospedados } from '@/lib/hosted/produtos';

export const runtime = 'nodejs';

/**
 * PATCH /api/admin/products/:slug
 *
 * Edita um produto: liga/desliga a ENTREGA de eventos, endereço, nome, cores,
 * gateways e se está ativo.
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

const MODOS = ['off', 'shadow', 'apply', 'hosted'] as const;

const COR = /^#[0-9a-fA-F]{6}$/;

/**
 * Tudo opcional, mas ao menos um campo. A tela de Produtos usa o mesmo endpoint
 * para o seletor de entrega (só `delivery_mode`) e para o formulário de edição
 * (nome, endereço, cores…) — antes, trocar o endereço de um produto era SQL.
 */
const Body = z
  .object({
    delivery_mode: z.enum(MODOS),
    name: z.string().trim().min(2).max(60),
    base_url: z
      .string()
      .trim()
      .url()
      .refine((u) => /^https?:\/\//i.test(u)),
    is_active: z.boolean(),
    admin_url_template: z.string().trim().max(300).nullable(),
    brand_primary_color: z.string().regex(COR).nullable(),
    brand_accent: z.string().regex(COR).nullable(),
    gateways: z.array(z.string().min(1)),
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'Nada a mudar');

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const ctx = await requireCapability(req, 'product.write');
    const { slug } = await params;

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch {
      return fail(400, `Dados inválidos. Modo de entrega: ${MODOS.join(', ')}.`);
    }

    const { data } = await supabaseService
      .from('products')
      .select('id, slug, name, base_url, is_active, delivery_mode, capabilities_json, architecture_json')
      .eq('slug', slug)
      .maybeSingle();

    if (!data) return fail(404, 'Produto não encontrado');
    const bruto = data as {
      id: string;
      slug: string;
      name: string;
      base_url: string;
      is_active: boolean;
      delivery_mode: string;
      capabilities_json: string[] | null;
      architecture_json: Record<string, unknown> | null;
    };
    const produto = { ...bruto, hosted: (await idsHospedados()).has(bruto.id) };

    /*
     * Hospedado e conector são excludentes (o banco também recusa, 0029):
     * `hosted` num produto com backend criaria uma segunda conta que ele nunca
     * veria; `apply` num hospedado não tem para onde entregar.
     */
    if (body.delivery_mode === 'hosted' && !produto.hosted) {
      return fail(409, `${produto.name} tem backend próprio: use "Aplicando", não "Hospedado".`);
    }
    if (produto.hosted && body.delivery_mode === 'apply') {
      return fail(409, `${produto.name} é hospedado no Cuscuz: use "Hospedado" para entregar as compras.`);
    }
    if (body.delivery_mode === 'hosted' && !licenseConfigured()) {
      return fail(409, 'Cadastre DESKTOP_LICENSE_PRIVATE_KEY no cofre antes: sem ela o app não consegue fazer login.');
    }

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

    if (body.gateways) {
      const { data: conhecidos } = await supabaseService.from('gateways').select('slug');
      const validos = new Set(((conhecidos ?? []) as { slug: string }[]).map((g) => g.slug));
      const desconhecido = body.gateways.find((g) => !validos.has(g));
      if (desconhecido) return fail(400, `Gateway desconhecido: ${desconhecido}`);
    }

    const mudanca: Record<string, unknown> = {};
    if (body.delivery_mode !== undefined) mudanca.delivery_mode = body.delivery_mode;
    if (body.name !== undefined) mudanca.name = body.name;
    if (body.base_url !== undefined) mudanca.base_url = body.base_url.replace(/\/+$/, '');
    if (body.is_active !== undefined) mudanca.is_active = body.is_active;
    if (body.admin_url_template !== undefined) mudanca.admin_url_template = body.admin_url_template || null;
    if (body.brand_primary_color !== undefined) mudanca.brand_primary_color = body.brand_primary_color;
    if (body.brand_accent !== undefined) mudanca.brand_accent = body.brand_accent;
    if (body.gateways !== undefined) {
      // Só a chave `gateways`: o resto de architecture_json é descrição do
      // produto e não é editado por aqui.
      mudanca.architecture_json = { ...(produto.architecture_json ?? {}), gateways: body.gateways };
    }

    const resultado = await withAudit(
      ctx,
      {
        action: 'product.update',
        productSlug: produto.slug,
        targetKind: 'product',
        targetId: produto.id,
        before: { delivery_mode: produto.delivery_mode, name: produto.name, base_url: produto.base_url, is_active: produto.is_active },
      },
      async () => {
        const { error } = await supabaseService
          .from('products')
          .update({ ...mudanca, updated_at: new Date().toISOString() })
          .eq('id', produto.id);
        if (error) throw new Error(error.message);

        // O roteamento guarda produtos em cache; sem invalidar, a mudança
        // (entrega, gateways, ativo) só valeria quando o TTL vencesse.
        invalidar('produtos:');

        return { slug: produto.slug, ...mudanca };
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
