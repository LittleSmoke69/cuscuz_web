import type { NextRequest } from 'next/server';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { ok } from '@/lib/http';
import { vaultQuery } from '@/lib/vault/pg';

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
         capabilities_json, expiry_semantics,
         product_health_checks ( ok, latency_ms, checked_at, error )`,
      )
      .order('sort_order');

    if (error) throw new Error(error.message);

    const linhas = (data ?? []) as unknown as ProdutoRow[];

    // Quais produtos têm credencial viva no cofre. Uma consulta para todos, em
    // vez de uma por produto.
    const comCredencial = new Set(await produtosComCredencial());

    const produtos = linhas.map((p) => {
      const saude = (p.product_health_checks ?? [])
        .slice()
        .sort((a, b) => (a.checked_at < b.checked_at ? 1 : -1))[0] ?? null;

      const capacidades = Array.isArray(p.capabilities_json) ? p.capabilities_json : [];
      const temCredencial = comCredencial.has(p.id);
      const contratoOk = p.contract_version >= 1;
      const saudeOk = saude?.ok === true;

      const faltando: string[] = [];
      if (!temCredencial) faltando.push('credencial no cofre');
      if (!contratoOk) faltando.push('conector v1 publicado');
      if (!saudeOk) faltando.push(saude ? 'última sondagem falhou' : 'nunca sondado');

      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        base_url: p.base_url,
        delivery_mode: p.delivery_mode,
        contract_version: p.contract_version,
        is_active: p.is_active,
        expiry_semantics: p.expiry_semantics,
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

    return ok({ produtos });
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
