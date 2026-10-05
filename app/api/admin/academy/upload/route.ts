import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { caminhoDe, urlDeUpload, LIMITE_BYTES } from '@/lib/academy/storage';
import { checkRateLimit } from '@/lib/middleware/rate-limit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * POST /api/admin/academy/upload
 *
 * Devolve uma URL de upload assinada. O arquivo vai do NAVEGADOR direto para o
 * Storage — não passa por aqui.
 *
 * Um vídeo de aula tem centenas de megabytes. Subi-lo por uma rota do Next
 * significaria o container segurando o arquivo inteiro em memória e, antes
 * disso, o proxy devolvendo 413 por limite de corpo. Com a URL assinada, o
 * servidor só decide QUEM pode subir e ONDE; os bytes nunca o atravessam.
 *
 * A URL vale poucos minutos e é de uso único, para um caminho específico.
 */

const Body = z.object({
  escopo: z.enum(['aulas', 'modulos', 'materiais']),
  /** id da aula ou do módulo dono do arquivo — é o que agrupa no bucket. */
  dono: z.string().uuid(),
  nome: z.string().trim().min(1),
  /** Tamanho declarado pelo navegador, para recusar antes de mandar os bytes. */
  tamanho: z.number().int().positive().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireCapability(req, 'academy.write');

    /*
     * Teto de assinaturas por operador.
     *
     * A capacidade `academy.write` fica de FORA da allowlist de IP de
     * propósito — publicar aula é trabalho de conteúdo, e exigir IP fixo
     * impediria subir material do celular numa viagem. O preço disso é que uma
     * sessão roubada poderia pedir URL de upload em laço e encher o disco da
     * VPS. Sessenta por dez minutos cobre com folga uma tarde de gravação e
     * fecha a torneira de um script.
     */
    const limite = await checkRateLimit({
      key: `academy:upload:${ctx.userId}`,
      limit: 60,
      windowSeconds: 600,
    });
    if (!limite.allowed) return fail(429, 'Muitos envios seguidos. Tente de novo em alguns minutos.');

    let body: z.infer<typeof Body>;
    try {
      body = Body.parse(await req.json());
    } catch {
      return fail(400, 'Dados inválidos');
    }

    if (body.tamanho != null && body.tamanho > LIMITE_BYTES) {
      const mb = Math.round(LIMITE_BYTES / 1024 / 1024);
      return fail(413, `O arquivo tem mais de ${mb} MB. Comprima o vídeo antes de subir.`);
    }

    const caminho = caminhoDe(body.escopo, body.dono, body.nome);
    const { url } = await urlDeUpload(caminho);

    return ok({ url, caminho });
  } catch (err) {
    return handleAuthError(err);
  }
}
