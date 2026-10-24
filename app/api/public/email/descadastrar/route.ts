import type { NextRequest } from 'next/server';
import { supabaseService } from '@/lib/supabase/service';
import { validarDescadastro } from '@/lib/email/descadastro';

export const runtime = 'nodejs';

/**
 * Descadastro de e-mail. Pública de propósito: quem clica não tem sessão — a
 * autorização é a assinatura do link (lib/email/descadastro.ts).
 *
 * GET só MOSTRA a confirmação e POST executa. Fazer a baixa no GET deixaria
 * qualquer antivírus ou pré-visualizador de link que abre a URL descadastrar
 * todo mundo sem ninguém ter clicado. O POST também é o que o Gmail usa no
 * "cancelar inscrição" de um clique (RFC 8058).
 */

function pagina(titulo: string, corpo: string, status = 200): Response {
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${titulo}</title></head><body style="font-family:Arial,Helvetica,sans-serif;background:#f4f6fb;margin:0;padding:48px 16px;color:#1b2540"><main style="max-width:440px;margin:0 auto;background:#fff;border:1px solid #dbe3f0;border-radius:14px;padding:28px"><h1 style="font-size:20px;margin:0 0 12px">${titulo}</h1>${corpo}</main></body></html>`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

function parametros(sp: URLSearchParams) {
  return { e: sp.get('e') ?? '', p: sp.get('p') ?? '', t: sp.get('t') ?? '' };
}

export async function GET(req: NextRequest) {
  const { e, p, t } = parametros(req.nextUrl.searchParams);
  if (!validarDescadastro(e, p, t)) return pagina('Link inválido', '<p>Este link de descadastro não é válido.</p>', 400);

  const q = new URLSearchParams({ e, p, t }).toString();
  const seguro = e.replace(/[<>&"]/g, '');
  return pagina(
    'Deixar de receber e-mails?',
    `<p style="line-height:1.5">O endereço <strong>${seguro}</strong> deixará de receber nossas mensagens promocionais.</p>
     <form method="post" action="/api/public/email/descadastrar?${q}"><button type="submit" style="background:#0769FE;color:#fff;border:0;border-radius:10px;padding:12px 22px;font-size:15px;cursor:pointer">Confirmar descadastro</button></form>`,
  );
}

export async function POST(req: NextRequest) {
  const { e, p, t } = parametros(req.nextUrl.searchParams);
  if (!validarDescadastro(e, p, t)) return pagina('Link inválido', '<p>Este link de descadastro não é válido.</p>', 400);

  const email = e.trim().toLowerCase();
  const { data: ja } = await supabaseService
    .from('email_suppressions')
    .select('id')
    .eq('email', email)
    .eq('product_id', p)
    .eq('reason', 'unsubscribe')
    .maybeSingle();

  if (!ja) {
    const { error } = await supabaseService
      .from('email_suppressions')
      .insert({ email, product_id: p, reason: 'unsubscribe', detail: 'link de descadastro' });
    // 23505: duas confirmações ao mesmo tempo. O resultado é o desejado.
    if (error && error.code !== '23505') {
      return pagina('Não foi possível concluir', '<p>Tente novamente em alguns instantes.</p>', 500);
    }
  }
  return pagina('Pronto', '<p>Você não receberá mais nossas mensagens promocionais.</p>');
}
