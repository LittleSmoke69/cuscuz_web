import type { NextRequest } from 'next/server';
import { academyAuthResposta, produtoChamando } from '@/lib/academy/auth-produto';
import { caminhoLiberadoPara } from '@/lib/academy/acervo';
import { urlDeLeitura } from '@/lib/academy/storage';

export const runtime = 'nodejs';

/**
 * GET /api/internal/academy/v1/midia?path=…[&redirect=1]
 *
 * Devolve uma URL assinada e de vida curta para o arquivo — vídeo, thumbnail
 * ou material.
 *
 * A conferência de visibilidade acontece AQUI, de novo, e não só na montagem
 * do catálogo: sem ela, um produto com a chave pediria a URL de qualquer
 * caminho do bucket, inclusive do curso marcado só para outro sistema. Catálogo
 * filtra o que se vê; esta rota filtra o que se baixa.
 *
 * Com `redirect=1` ela responde 307 para a URL assinada, o que permite usar a
 * própria rota do produto como `src` de um `<video>`.
 */
export async function GET(req: NextRequest) {
  try {
    const produto = await produtoChamando(req);

    const caminho = req.nextUrl.searchParams.get('path');
    if (!caminho) return Response.json({ ok: false, error: 'Informe path' }, { status: 400 });

    /*
     * O recorte viaja junto na conferência.
     *
     * Sem isso, a página pública pediria a URL de uma aula paga e o Cuscuz
     * assinaria — ela está no catálogo interno do mesmo produto. O filtro
     * precisa ser o MESMO que montou a lista que o visitante viu.
     */
    const recorte = req.nextUrl.searchParams.get('publico') === '1' ? 'publico' : 'interno';

    if (!(await caminhoLiberadoPara(produto.id, caminho, recorte))) {
      return Response.json({ ok: false, error: 'Arquivo não disponível para este produto' }, { status: 403 });
    }

    const url = await urlDeLeitura(caminho);

    if (req.nextUrl.searchParams.get('redirect') === '1') return Response.redirect(url, 307);
    return Response.json({ ok: true, data: { url } });
  } catch (e) {
    return academyAuthResposta(e);
  }
}
