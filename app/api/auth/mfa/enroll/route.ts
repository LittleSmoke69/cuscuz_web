import type { NextRequest } from 'next/server';
import QRCode from 'qrcode';
import { supabaseService } from '@/lib/supabase/service';
import { handleAuthError, resolveAccess } from '@/lib/middleware/auth';
import { createEnrollment } from '@/lib/auth/totp';
import { bufferToBytea } from '@/lib/vault/bytea';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';

/**
 * POST /api/auth/mfa/enroll
 *
 * Gera o segredo e devolve o QR. O segredo é gravado cifrado, mas
 * `totp_enabled_at` continua NULL: a matrícula só vale depois que o usuário
 * provar que o app dele gera o código certo, em /api/auth/mfa/verify. Marcar
 * como habilitado antes dessa prova é como se tranca alguém fora da própria
 * conta com um QR que ele leu errado.
 *
 * Aceita pré-sessão porque é exatamente aqui que cai quem acabou de digitar a
 * senha e ainda não tem segunda etapa configurada.
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveAccess(req, { allowPreSession: true });

    if (ctx.user.totp_enabled_at) {
      // Re-matrícula não passa por aqui: trocar de aparelho exige desativar
      // antes (com senha), senão quem pegar uma sessão aberta troca o segundo
      // fator sozinho — e a segunda etapa deixa de ser segunda etapa.
      return fail(409, 'Verificação em duas etapas já ativa. Desative antes de cadastrar outro aparelho.');
    }

    const enrollment = createEnrollment(ctx.userId, ctx.user.email);

    const { error } = await supabaseService
      .from('cuscuz_users')
      .update({
        totp_secret_enc: bufferToBytea(enrollment.secretEncrypted),
        totp_last_counter: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', ctx.userId);

    if (error) {
      console.error('[mfa/enroll] falha ao gravar segredo:', error.message);
      return fail(500, 'Não foi possível iniciar o cadastro');
    }

    // QR gerado AQUI, no servidor, e devolvido como SVG embutido na resposta.
    // A alternativa preguiçosa — apontar um <img> para um serviço de QR na
    // internet — entregaria o segredo TOTP de um `owner` a um terceiro, dentro
    // de uma query string que fica no log de acesso dele.
    const qrSvg = await QRCode.toString(enrollment.uri, {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
    });

    return ok({
      uri: enrollment.uri,
      secret_base32: enrollment.secretBase32,
      qr_svg: qrSvg,
      // Os códigos de recuperação só nascem na confirmação. Entregá-los agora
      // significaria dar códigos válidos para uma matrícula que pode nunca se
      // completar.
      next: 'Confirme um código do aplicativo em /api/auth/mfa/verify',
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
