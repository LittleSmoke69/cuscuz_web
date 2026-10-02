import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { listCredentials, setCredential, type CredentialKind } from '@/lib/vault/credentials';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

const TIPOS: CredentialKind[] = [
  'internal_api_key',
  'hmac_secret',
  'reader_db_password',
  'cron_secret',
];

const Body = z.object({
  kind: z.enum(['internal_api_key', 'hmac_secret', 'reader_db_password', 'cron_secret']),
  value: z.string().min(8, 'Credencial curta demais'),
});

async function acharProduto(slug: string) {
  const { data } = await supabaseService
    .from('products')
    .select('id, slug, name')
    .eq('slug', slug)
    .maybeSingle();
  return data as { id: string; slug: string; name: string } | null;
}

/**
 * GET — metadados das credenciais. Nunca o valor.
 *
 * Devolve `hint` ('••••a3f1'), `fingerprint` e idade. Quem precisa conferir se
 * a chave aqui é a mesma do .env do produto compara o fingerprint; quem
 * precisa do valor, rotaciona. Não existe caminho de leitura em claro, e é
 * essa ausência que impede o bug que o GLeads tem hoje.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    await requireCapability(req, 'product.read');
    const { slug } = await params;

    const produto = await acharProduto(slug);
    if (!produto) return fail(404, 'Produto não encontrado');

    const credenciais = await listCredentials(produto.id);
    return ok({
      produto: produto.slug,
      tipos_suportados: TIPOS,
      credenciais: credenciais.map((c) => ({
        kind: c.kind,
        hint: c.hint,
        fingerprint: c.fingerprint,
        created_at: c.createdAt,
        rotated_at: c.rotatedAt,
        retired_at: c.retiredAt,
        viva: c.retiredAt === null,
      })),
    });
  } catch (err) {
    return handleAuthError(err);
  }
}

/** POST — grava ou rotaciona. A anterior fica válida por 24 h (janela de graça). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const ctx = await requireCapability(req, 'credential.write');
    const { slug } = await params;

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch {
      return fail(400, `Informe kind (${TIPOS.join(' | ')}) e value`);
    }

    const produto = await acharProduto(slug);
    if (!produto) return fail(404, 'Produto não encontrado');

    const meta = await withAudit(
      ctx,
      {
        action: 'credential.set',
        productSlug: produto.slug,
        targetKind: 'product_credential',
        targetId: `${produto.slug}:${body.kind}`,
      },
      async () =>
        setCredential({
          productId: produto.id,
          kind: body.kind,
          plaintext: body.value,
          createdBy: ctx.userId,
        }),
    );

    // Só metadados na resposta: o valor que acabou de entrar não volta.
    return ok({
      kind: meta.kind,
      hint: meta.hint,
      fingerprint: meta.fingerprint,
      created_at: meta.createdAt,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
