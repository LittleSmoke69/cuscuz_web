import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';
import { vaultQuery } from '@/lib/vault/pg';
import { setCredential } from '@/lib/vault/credentials';
import { executarHandshake, type ResultadoHandshake } from '@/lib/connector/handshake';
import { invalidarProdutos } from '@/lib/ingest/rotear-evento';
import { licenseConfigured } from '@/lib/hosted/license';
import { idsHospedados } from '@/lib/hosted/produtos';

export const runtime = 'nodejs';

interface SaudeRow {
  ok: boolean;
  latency_ms: number | null;
  checked_at: string;
  error: string | null;
}

interface ProdutoRow {
  id: string;
  slug: string;
  name: string;
  base_url: string;
  delivery_mode: string;
  contract_version: number;
  is_active: boolean;
  sort_order: number;
  capabilities_json: string[] | null;
  expiry_semantics: string;
  email_mode: string;
  admin_url_template: string | null;
  brand_primary_color: string | null;
  brand_accent: string | null;
  architecture_json: { gateways?: string[] } | null;
  product_health_checks: SaudeRow[] | null;
}

/**
 * GET /api/admin/products
 *
 * Produtos e o ESTADO DA INTEGRAÇÃO de cada um.
 *
 * "Integração ativa" não é um campo que alguém marca à mão — seria uma
 * declaração que envelhece. É derivada de três fatos verificáveis: o produto
 * respondeu ao último handshake, declarou contrato v1 e tem credencial no
 * cofre. Se qualquer um cair, a tela mostra o que está faltando em vez de
 * continuar dizendo "ativa".
 *
 * Webhook não aparece aqui: o endereço é um só por gateway, para todos os
 * produtos, e vive em /painel/integracao.
 */
export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'product.read');

    const { data, error } = await supabaseService
      .from('products')
      .select(
        `id, slug, name, base_url, delivery_mode, contract_version, is_active, sort_order,
         capabilities_json, expiry_semantics, email_mode, admin_url_template,
         brand_primary_color, brand_accent, architecture_json,
         product_health_checks ( ok, latency_ms, checked_at, error )`,
      )
      .order('sort_order');

    if (error) throw new Error(error.message);

    const linhas = (data ?? []) as unknown as ProdutoRow[];

    // Quais produtos têm credencial viva no cofre. Uma consulta para todos, em
    // vez de uma por produto.
    const comCredencial = new Set(await produtosComCredencial());
    const hospedados = await idsHospedados();

    const produtos = linhas.map((p) => {
      const saude = (p.product_health_checks ?? [])
        .slice()
        .sort((a, b) => (a.checked_at < b.checked_at ? 1 : -1))[0] ?? null;

      const capacidades = Array.isArray(p.capabilities_json) ? p.capabilities_json : [];
      const hosted = hospedados.has(p.id);
      /*
       * Produto hospedado não tem conector: não há chave de API para guardar,
       * contrato para publicar nem /health para sondar. O único pré-requisito
       * real é a chave que assina a licença dos apps — sem ela o login cai.
       */
      const chaveLicenca = hosted ? licenseConfigured() : true;
      const temCredencial = hosted ? chaveLicenca : comCredencial.has(p.id);
      const contratoOk = hosted ? true : p.contract_version >= 1;
      const saudeOk = hosted ? chaveLicenca : saude?.ok === true;

      const faltando: string[] = [];
      if (hosted) {
        if (!chaveLicenca) faltando.push('DESKTOP_LICENSE_PRIVATE_KEY no cofre');
      } else {
        if (!temCredencial) faltando.push('credencial no cofre');
        if (!contratoOk) faltando.push('conector v1 publicado');
        if (!saudeOk) faltando.push(saude ? 'última sondagem falhou' : 'nunca sondado');
      }

      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        base_url: p.base_url,
        delivery_mode: p.delivery_mode,
        hosted,
        contract_version: p.contract_version,
        is_active: p.is_active,
        expiry_semantics: p.expiry_semantics,
        email_mode: p.email_mode,
        admin_url_template: p.admin_url_template,
        brand_primary_color: p.brand_primary_color,
        brand_accent: p.brand_accent,
        gateways: Array.isArray(p.architecture_json?.gateways) ? p.architecture_json.gateways : [],
        capacidades,
        integracao: {
          ativa: temCredencial && contratoOk && saudeOk,
          tem_credencial: temCredencial,
          contrato_ok: contratoOk,
          saude_ok: saudeOk,
          faltando,
          latencia_ms: saude?.latency_ms ?? null,
          verificada_em: saude?.checked_at ?? null,
          erro: saude?.error ?? null,
        },
      };
    });

    const { data: gateways } = await supabaseService.from('gateways').select('slug, name').order('slug');

    return ok({ produtos, gateways_disponiveis: (gateways ?? []) as { slug: string; name: string }[] });
  } catch (err) {
    return handleAuthError(err);
  }
}

/**
 * Ids dos produtos com credencial de API viva no cofre.
 *
 * Lê só o product_id — nunca o ciphertext. Saber QUEM tem credencial não exige
 * tocar no segredo, e manter essa separação é o que faz a tela não precisar de
 * permissão de credencial para dizer se a integração está de pé.
 */
async function produtosComCredencial(): Promise<string[]> {
  const linhas = await vaultQuery<{ product_id: string }>(
    `SELECT DISTINCT product_id FROM vault_app.product_credentials
      WHERE kind = 'internal_api_key' AND retired_at IS NULL`,
  );
  return linhas.map((l) => l.product_id);
}

const COR = /^#[0-9a-fA-F]{6}$/;

const NovoProduto = z.object({
  nome: z.string().trim().min(2, 'Informe o nome').max(60),
  /** Vazio = derivado do nome. */
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,39}$/, 'Slug: letras minúsculas, números e hífen')
    .optional(),
  base_url: z
    .string()
    .trim()
    .url('Endereço inválido')
    .refine((u) => /^https?:\/\//i.test(u), 'Use http:// ou https://'),
  /** Gateways que vendem este produto (slug em `gateways`). */
  gateways: z.array(z.string().min(1)).default(['cakto']),
  cor_primaria: z.string().regex(COR).optional(),
  cor_secundaria: z.string().regex(COR).optional(),
  /** Duração do período quando a oferta não diz (period_rule_json.default_days). */
  dias_padrao: z.number().int().min(1).max(3650).default(30),
  expiry_semantics: z.enum(['computed', 'materialized']).default('computed'),
  /** Chave do par Cuscuz ↔ produto (CUSCUZ_API_KEY do lado dele). Opcional. */
  chave_api: z.string().min(8, 'Credencial curta demais').optional(),
});

/** "Meu SaaS Novo!" → "meu-saas-novo". */
function slugDe(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/**
 * POST /api/admin/products
 *
 * Cria um produto SEM migration e sem deploy: linha em `products`, marca e
 * templates de e-mail (`provisionar_produto`, migration 0019) e — se vier a
 * chave — credencial no cofre e handshake na mesma chamada.
 *
 * `delivery_mode` e `email_mode` nascem 'off'. Ligar é uma ação à parte, na
 * tela de Produtos, depois de conferir o handshake e mapear as ofertas.
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'product.write');

    let body: z.infer<typeof NovoProduto>;
    try {
      body = NovoProduto.parse(await req.json());
    } catch (e) {
      const msg = e instanceof z.ZodError ? e.issues[0]?.message : null;
      return fail(400, msg ?? 'Dados inválidos');
    }

    // Credencial é outra capacidade: criar o produto não pode ser o atalho
    // para quem não poderia gravar chave.
    if (body.chave_api) await requireCapability(req, 'credential.write');

    const slug = body.slug ?? slugDe(body.nome);
    if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(slug)) return fail(400, 'Não foi possível gerar o slug; informe um');

    const { data: existente } = await supabaseService
      .from('products').select('id').eq('slug', slug).maybeSingle();
    if (existente) return fail(409, `Já existe um produto com o slug "${slug}"`);

    // Gateways informados têm que existir: o roteamento por "gateway único"
    // lê esta lista, e um nome errado deixaria o produto sem nunca ser escolhido.
    const { data: conhecidos } = await supabaseService.from('gateways').select('slug');
    const validos = new Set(((conhecidos ?? []) as { slug: string }[]).map((g) => g.slug));
    const desconhecido = body.gateways.find((g) => !validos.has(g));
    if (desconhecido) return fail(400, `Gateway desconhecido: ${desconhecido}`);

    const { data: ultimo } = await supabaseService
      .from('products').select('sort_order').order('sort_order', { ascending: false }).limit(1).maybeSingle();
    const ordem = ((ultimo as { sort_order: number } | null)?.sort_order ?? 0) + 1;

    const resultado = await withAudit(
      ctx,
      { action: 'product.create', productSlug: slug, targetKind: 'product', targetId: slug },
      async () => {
        const { data: criado, error } = await supabaseService
          .from('products')
          .insert({
            slug,
            name: body.nome,
            base_url: body.base_url.replace(/\/+$/, ''),
            contract_version: 0,
            expiry_semantics: body.expiry_semantics,
            period_rule_json: { default_days: body.dias_padrao },
            delivery_mode: 'off',
            email_mode: 'off',
            brand_primary_color: body.cor_primaria ?? null,
            brand_accent: body.cor_secundaria ?? null,
            architecture_json: { gateways: body.gateways, email: 'none', observacoes: ['cadastrado pelo painel'] },
            sort_order: ordem,
          })
          .select('id')
          .single();
        if (error || !criado) throw new Error(error?.message ?? 'Falha ao criar o produto');
        const id = (criado as { id: string }).id;

        const { data: prov, error: provErro } = await supabaseService.rpc('provisionar_produto', {
          p_product_id: id,
        });
        if (provErro) {
          // Produto sem marca nem templates apareceria em Produtos e sumiria da
          // Central de E-mail sem erro nenhum — melhor não criar.
          await supabaseService.from('products').delete().eq('id', id);
          throw new Error(
            `Falha ao provisionar e-mail (${provErro.message}). A migration 0019 foi aplicada?`,
          );
        }

        let credencial = false;
        let handshake: ResultadoHandshake | null = null;
        if (body.chave_api) {
          await setCredential({
            productId: id,
            kind: 'internal_api_key',
            plaintext: body.chave_api,
            createdBy: ctx.userId,
          });
          credencial = true;
          // Falha do handshake NÃO desfaz o cadastro: o produto pode ainda não
          // ter publicado o conector. A tela mostra "pendente" e o botão Verificar.
          handshake = await executarHandshake({
            productId: id,
            productSlug: slug,
            baseUrl: body.base_url,
          });
        }

        invalidarProdutos();
        return { id, slug, provisionamento: prov, credencial, handshake };
      },
    );

    return ok(resultado, { status: 201 });
  } catch (err) {
    return handleAuthError(err);
  }
}
