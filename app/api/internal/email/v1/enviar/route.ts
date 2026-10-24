import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { academyAuthResposta, produtoChamando } from '@/lib/academy/auth-produto';
import { supabaseService } from '@/lib/supabase/service';
import { checkRateLimit } from '@/lib/middleware/rate-limit';
import { lerMarca } from '@/lib/email/disparo';
import { renderizarTemplate } from '@/lib/email/templates';
import { motivoDeSupressao } from '@/lib/email/supressao';
import { enviar } from '@/lib/email/smtp';
import { emailValido, normalizarEmail } from '@/lib/identity/normalize';

export const runtime = 'nodejs';

/**
 * POST /api/internal/email/v1/enviar — o PRODUTO pede um e-mail transacional.
 *
 * Até aqui o Cuscuz só mandava e-mail quando chegava evento de faturamento.
 * Recuperação de senha não é evento de faturamento: nasce dentro do produto,
 * quando a pessoa pede o código. O B2B não tem motor de e-mail, então pede
 * aqui, e a mensagem sai com o template, a marca e o remetente dele.
 *
 * Autenticação: `x-cuscuz-product` + `x-internal-api-key`, a mesma da Academy.
 *
 * O que esta rota NÃO é: um disparador de texto livre. Só os templates da
 * lista abaixo podem ser pedidos por fora, cada um com as variáveis sem as
 * quais a mensagem mente. Uma chave vazada não vira canal de spam com a marca
 * do produto — no pior caso, manda códigos de senha para quem já tem conta.
 *
 *   { "template": "password_reset", "para": "a@b.com", "vars": { "Código": "482913" } }
 */

const PERMITIDOS: Record<string, string[]> = {
  password_reset: ['Código'],
};

const Corpo = z.object({
  template: z.string().refine((t) => t in PERMITIDOS, 'Template não pode ser pedido por esta rota'),
  para: z.string().min(3).max(320),
  vars: z.record(z.string().max(40), z.string().max(500)).default({}),
});

/** Supressões que barram até e-mail de senha: endereço morto ou que reclamou de spam. */
const SUPRESSAO_QUE_VALE = new Set(['hard_bounce', 'complaint', 'invalid']);

export async function POST(req: NextRequest) {
  let produto;
  try {
    produto = await produtoChamando(req);
  } catch (e) {
    return academyAuthResposta(e);
  }

  let body: z.infer<typeof Corpo>;
  try {
    body = Corpo.parse(await req.json());
  } catch (e) {
    const msg = e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos';
    return Response.json({ ok: false, error: msg }, { status: 400 });
  }

  const para = normalizarEmail(body.para);
  if (!emailValido(para)) return Response.json({ ok: false, error: 'E-mail inválido' }, { status: 400 });

  const faltando = PERMITIDOS[body.template]!.filter((v) => !body.vars[v]?.trim());
  if (faltando.length > 0) {
    return Response.json({ ok: false, error: `Faltou ${faltando.join(', ')} em vars` }, { status: 400 });
  }

  /*
   * Dois tetos. Por destinatário: quem clica "reenviar código" cinco vezes
   * recebe cinco, o sexto espera — e ninguém consegue inundar a caixa de um
   * terceiro usando o formulário do produto. Por produto: um laço de retry
   * mal escrito para em minutos, antes de queimar a reputação da caixa.
   */
  const [porPessoa, porProduto] = await Promise.all([
    checkRateLimit({ key: `email-ext:${produto.slug}:${body.template}:${para}`, limit: 5, windowSeconds: 900 }),
    checkRateLimit({ key: `email-ext:${produto.slug}`, limit: 300, windowSeconds: 3600 }),
  ]);
  if (!porPessoa.allowed || !porProduto.allowed) {
    return Response.json({ ok: false, error: 'Muitos envios seguidos; tente de novo em alguns minutos' }, { status: 429 });
  }

  const marca = await lerMarca(produto.id);
  if (!marca) return Response.json({ ok: false, error: 'Produto sem marca de e-mail cadastrada' }, { status: 409 });

  // `unsubscribe` não bloqueia: quem saiu das promoções continua precisando
  // do código para entrar na própria conta.
  const supressao = await motivoDeSupressao(para, produto.id);
  if (supressao && SUPRESSAO_QUE_VALE.has(supressao)) {
    return Response.json({ ok: false, error: `Endereço bloqueado para envio: ${supressao}` }, { status: 422 });
  }

  const r = await renderizarTemplate({ key: body.template, productId: produto.id, marca: marca.marca, vars: body.vars });
  if (!r) return Response.json({ ok: false, error: 'Template não encontrado' }, { status: 404 });
  if (!r.enabled) return Response.json({ ok: false, error: 'Template desligado na Central de E-mail' }, { status: 409 });

  let envio: Awaited<ReturnType<typeof enviar>>;
  try {
    envio = await enviar({
      productId: produto.id,
      envio: {
        para,
        assunto: r.subject,
        html: r.html,
        texto: r.text,
        fromName: marca.marca.from_name,
        fromEmail: marca.marca.from_email,
      },
      // Transacional: o código de senha não pode esperar a cota de marketing.
      estrito: false,
      purpose: 'transactional',
    });
  } catch (e) {
    console.error('[email-ext] falha ao enviar:', e);
    envio = { enviado: false, motivo: e instanceof Error ? e.message : 'falha no envio' };
  }

  // O código não fica no Cuscuz: o assunto do B2B o traz, então vai mascarado
  // para o histórico.
  let assuntoLog = r.subject;
  for (const v of PERMITIDOS[body.template]!) {
    const valor = body.vars[v];
    if (valor) assuntoLog = assuntoLog.split(valor).join('••••••');
  }

  const { error: erroLog } = await supabaseService.from('email_logs').insert({
    product_id: produto.id,
    brand_id: marca.id,
    recipient: para,
    subject: assuntoLog,
    template_key: body.template,
    category: 'transactional',
    status: envio.enviado ? 'sent' : 'failed',
    error: envio.enviado ? null : (envio.motivo ?? null),
    smtp_account_id: envio.contaId ?? null,
    sent_at: envio.enviado ? new Date().toISOString() : null,
  });
  if (erroLog) console.error('[email-ext] falha ao registrar envio:', erroLog.message);

  if (!envio.enviado) {
    return Response.json({ ok: false, error: envio.motivo ?? 'Falha no envio' }, { status: 502 });
  }
  return Response.json({ ok: true, data: { enviado: true } });
}
