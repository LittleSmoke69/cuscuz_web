import type { NextRequest } from 'next/server';
import { academyAuthResposta, produtoChamando } from '@/lib/academy/auth-produto';
import { catalogoDoProduto } from '@/lib/academy/acervo';

export const runtime = 'nodejs';

/**
 * GET /api/internal/academy/v1/catalogo
 *
 * O que ESTE produto mostra: módulos publicados marcados para ele, com as
 * aulas que herdam ou escolheram o mesmo sistema.
 *
 * O produto não guarda nada disto. Ele pergunta a cada carregamento, e é por
 * isso que despublicar uma aula no Cuscuz tira ela do ar nos três SaaS sem
 * deploy nenhum.
 */
export async function GET(req: NextRequest) {
  try {
    const produto = await produtoChamando(req);
    const modulos = await catalogoDoProduto(produto.id);
    return Response.json({ ok: true, data: { produto: produto.slug, modulos } });
  } catch (e) {
    return academyAuthResposta(e);
  }
}
