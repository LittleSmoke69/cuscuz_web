import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { criarConta, enviadosHoje, listarContas } from '@/lib/email/smtp';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 60;

const Criar = z.object({
  produto: z.string().nullable().optional(),
  name: z.string().min(1, 'Dê um nome à conta'),
  host: z.string().min(1).default('smtp.hostinger.com'),
  port: z.number().int().min(1).max(65535).default(465),
  auth_username: z.string().email('A caixa de autenticação precisa ser um e-mail'),
  senha: z.string().min(1, 'Senha obrigatória'),
  from_name: z.string().nullable().optional(),
  from_email: z.string().email('Remetente inválido'),
  daily_limit: z.number().int().min(1).max(100000).default(1000),
  warmup_limit: z.number().int().min(1).nullable().optional(),
  purpose: z.enum(['any', 'transactional', 'marketing']).default('any'),
});

/**
 * GET — contas cadastradas, com o uso do dia.
 *
 * A senha NUNCA sai daqui. A tela mostra a caixa que autentica, o remetente e
 * quanto já foi enviado hoje — que é o que o operador precisa para decidir.
 */
export async function GET(req: NextRequest) {
  try {
    await requireCapability(req, 'email.read');

    const contas = (await listarContas(req.nextUrl.searchParams.get('produto'))).map((c) => ({
      id: c.id,
      nome: c.name,
      produto: c.products?.name ?? null,
      produto_slug: c.products?.slug ?? null,
      host: c.host,
      port: c.port,
      // Rotulada como "caixa que autentica" de propósito: na Hostinger ela é
      // diferente do remetente, e confundir as duas é o erro mais comum.
      caixa: c.auth_username,
      remetente: c.from_email,
      remetente_nome: c.from_name,
      finalidade: c.purpose,
      ativa: c.is_active,
      enviados_hoje: enviadosHoje(c),
      teto_dia: Math.min(c.daily_limit, c.warmup_limit ?? c.daily_limit),
      limite_diario: c.daily_limit,
      aquecimento: c.warmup_limit,
      erros_seguidos: c.consecutive_errors,
      bloqueada_ate: c.disabled_until,
      ultimo_erro: c.last_error,
      usada_em: c.last_used_at,
      // Importada do produto entra sem senha: ela não atravessa a exportação.
      senha_pendente: false,
    }));

    // Marca quais ainda estão sem senha, sem ler o conteúdo cifrado.
    const { data: semSenha } = await supabaseService
      .from('smtp_accounts')
      .select('id')
      .is('password_enc', null);
    const pendentes = new Set(((semSenha ?? []) as { id: string }[]).map((x) => x.id));
    for (const c of contas) c.senha_pendente = pendentes.has(c.id);

    const { data: produtos } = await supabaseService
      .from('products')
      .select('slug, name')
      .eq('is_active', true)
      .order('sort_order');

    return ok({ contas, produtos: produtos ?? [] });
  } catch (err) {
    return handleAuthError(err);
  }
}

/**
 * POST — cadastra uma conta.
 *
 * Testa a conexão ANTES de gravar. É o que impede um alias da Hostinger entrar
 * na tabela: ele passa no formulário e só falha no primeiro envio real — que
 * costuma ser uma recuperação de senha, com o cliente esperando.
 */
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

    let productId: string | null = null;
    if (body.produto) {
      const { data } = await supabaseService
        .from('products')
        .select('id')
        .eq('slug', body.produto)
        .maybeSingle();
      if (!data) return fail(404, 'Produto não encontrado');
      productId = (data as { id: string }).id;
    }

    const conta = await withAudit(
      ctx,
      {
        action: 'smtp_account.create',
        productSlug: body.produto ?? null,
        targetKind: 'smtp_account',
        targetId: body.auth_username,
      },
      async () =>
        criarConta({
          productId,
          name: body.name,
          host: body.host,
          port: body.port,
          authUsername: body.auth_username,
          senha: body.senha,
          fromName: body.from_name ?? null,
          fromEmail: body.from_email,
          dailyLimit: body.daily_limit,
          warmupLimit: body.warmup_limit ?? null,
          purpose: body.purpose,
        }),
    );

    return ok({
      id: conta.id,
      nome: conta.name,
      caixa: conta.auth_username,
      remetente: conta.from_email,
      aviso:
        conta.warmup_limit == null
          ? 'Caixa nova enviando no limite cheio queima reputação de domínio. Considere um aquecimento: 50/dia na primeira semana, 200 na segunda.'
          : null,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
