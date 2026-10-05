import type { NextRequest } from 'next/server';
import { supabaseService } from '@/lib/supabase/service';
import { getCredential, getRetiredCredentialInGrace } from '@/lib/vault/credentials';
import { constantTimeEqual } from '@/lib/webhooks/verify';
import { comCache, TTL } from '@/lib/cache/memoria';
import { checkRateLimit } from '@/lib/middleware/rate-limit';

/**
 * Autenticação do PRODUTO chamando o Cuscuz.
 *
 * Até aqui o conector só andava num sentido: o Cuscuz chamava o SaaS. A
 * Academy inverte — o ZapFlows precisa perguntar "quais aulas eu mostro".
 *
 * A chave é a MESMA `internal_api_key` que o produto já tem no cofre dele
 * (`CUSCUZ_API_KEY`) e o Cuscuz já guarda no vault. Criar uma segunda chave
 * por produto só para a volta significaria mais um segredo para cadastrar,
 * rotacionar e esquecer — e o par de confiança é exatamente o mesmo. O que
 * NÃO se compartilha é chave entre produtos: cada um tem a sua, e o header
 * `x-cuscuz-product` diz contra qual conferir.
 *
 * A credencial aposentada em janela de graça também vale: rotacionar a chave
 * é editar o .env da VPS e reiniciar containers, o que não é atômico.
 */

export class AcademyAuthError extends Error {
  status: number;
  constructor(mensagem: string, status = 401) {
    super(mensagem);
    this.status = status;
  }
}

export interface ProdutoChamador {
  id: string;
  slug: string;
  name: string;
}

export async function produtoChamando(req: NextRequest): Promise<ProdutoChamador> {
  const slug = (req.headers.get('x-cuscuz-product') || '').trim().toLowerCase();
  if (!slug) throw new AcademyAuthError('Informe o header x-cuscuz-product');

  const auth = req.headers.get('authorization') || '';
  const fornecida = (
    req.headers.get('x-internal-api-key') ||
    (/^Bearer\s+/i.test(auth) ? auth.replace(/^Bearer\s+/i, '') : '')
  ).trim();
  if (!fornecida) throw new AcademyAuthError('Unauthorized');

  const produto = await comCache(`produtos:academy:${slug}`, TTL.referencia, async () => {
    const { data } = await supabaseService
      .from('products')
      .select('id, slug, name')
      .eq('slug', slug)
      .eq('is_active', true)
      .maybeSingle();
    return (data as ProdutoChamador | null) ?? null;
  });

  if (!produto) throw new AcademyAuthError('Produto desconhecido', 404);

  const atual = await getCredential(produto.id, 'internal_api_key');
  if (!atual) {
    // 503 e não 401: é implantação faltando, não credencial errada. Com 401 o
    // alerta não distingue "ninguém cadastrou a chave" de "alguém tentou".
    throw new AcademyAuthError('Produto sem chave no cofre', 503);
  }

  if (constantTimeEqual(fornecida, atual.reveal())) return comTeto(produto);

  const emGraca = await getRetiredCredentialInGrace(produto.id, 'internal_api_key');
  if (emGraca && constantTimeEqual(fornecida, emGraca.reveal())) return comTeto(produto);

  throw new AcademyAuthError('Unauthorized');
}

/**
 * Teto por produto, aplicado na AUTENTICAÇÃO e não em cada rota.
 *
 * Amarrado aqui, rota nova da Academy já nasce com limite — é a mesma escolha
 * que `requireCapability` faz com a allowlist de IP. Sem ele, uma chave vazada
 * (ou um laço de retry mal escrito no produto) varre o acervo inteiro e carrega
 * o banco sem nada acusar.
 *
 * 600 por minuto é folgado para o uso real — uma turma inteira abrindo aula ao
 * mesmo tempo fica longe disso — e corta um script em segundos. Falha ABERTO:
 * banco oscilando não pode tirar a Academy do ar, que é conteúdo e não dinheiro.
 */
async function comTeto(produto: ProdutoChamador): Promise<ProdutoChamador> {
  const limite = await checkRateLimit({
    key: `academy:produto:${produto.slug}`,
    limit: 600,
    windowSeconds: 60,
  });

  if (!limite.allowed) throw new AcademyAuthError('Muitas chamadas seguidas', 429);
  return produto;
}

export function academyAuthResposta(e: unknown): Response {
  const err = e as AcademyAuthError;
  const status = typeof err?.status === 'number' ? err.status : 500;
  return Response.json({ ok: false, error: err?.message || 'Erro interno' }, { status });
}
