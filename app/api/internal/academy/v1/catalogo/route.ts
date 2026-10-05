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

    /*
     * `?publico=1` devolve só os módulos marcados como grátis.
     *
     * É a mesma rota de propósito: o corte entre o que é de aluno e o que é de
     * visitante é UM filtro, e duplicar o endpoint faria a vitrine grátis
     * envelhecer separada do catálogo pago na primeira mudança de formato.
     */
    const recorte = req.nextUrl.searchParams.get('publico') === '1' ? 'publico' : 'interno';
    const modulos = await catalogoDoProduto(produto.id, recorte);
    return Response.json({ ok: true, data: { produto: produto.slug, recorte, modulos } });
  } catch (e) {
    return academyAuthResposta(e);
  }
}
