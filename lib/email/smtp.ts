import nodemailer from 'nodemailer';
import { supabaseService } from '@/lib/supabase/service';
import { decryptWithAad, encryptWithAad, smtpAad } from '@/lib/vault/aead';
import { byteaToBuffer, bufferToBytea } from '@/lib/vault/bytea';

/**
 * Contas SMTP: cadastro, verificação e envio.
 *
 * A senha é cifrada com a mesma AEAD do cofre de credenciais, com o AAD
 * amarrado ao id da linha. Ela NUNCA volta por HTTP — a tela mostra o
 * usuário, o remetente e o uso do dia.
 *
 * Contas importadas do ZapTurboMax entram sem senha e desativadas, porque a
 * senha não atravessa a exportação. As novas nascem aqui, no banco do Cuscuz.
 */

export interface ContaSmtp {
  id: string;
  product_id: string | null;
  name: string;
  host: string;
  port: number;
  auth_username: string;
  from_name: string | null;
  from_email: string;
  daily_limit: number;
  warmup_limit: number | null;
  purpose: 'any' | 'transactional' | 'marketing';
  is_active: boolean;
  sent_today: number;
  sent_date: string | null;
  consecutive_errors: number;
  disabled_until: string | null;
  last_error: string | null;
  last_used_at: string | null;
}

/** Colunas seguras. `password_enc` JAMAIS entra aqui. */
const COLUNAS =
  'id, product_id, name, host, port, auth_username, from_name, from_email, daily_limit, ' +
  'warmup_limit, purpose, is_active, sent_today, sent_date, consecutive_errors, ' +
  'disabled_until, last_error, last_used_at';

function hojeSaoPaulo(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

/** Envios de hoje. Contador de ontem conta como zero. */
export function enviadosHoje(c: Pick<ContaSmtp, 'sent_today' | 'sent_date'>): number {
  return c.sent_date === hojeSaoPaulo() ? c.sent_today : 0;
}

export async function listarContas(productId?: string | null) {
  let q = supabaseService.from('smtp_accounts').select(`${COLUNAS}, products(slug, name)`);
  if (productId) q = q.eq('product_id', productId);

  const { data, error } = await q.order('created_at');
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as (ContaSmtp & { products: { slug: string; name: string } | null })[];
}

export interface DadosConta {
  productId: string | null;
  name: string;
  host: string;
  port: number;
  authUsername: string;
  senha: string;
  fromName: string | null;
  fromEmail: string;
  dailyLimit: number;
  warmupLimit: number | null;
  purpose: 'any' | 'transactional' | 'marketing';
}

/**
 * Testa a conexão ANTES de gravar.
 *
 * É o que impede o erro mais comum da Hostinger entrar na tabela: `suporte@` é
 * caixa real e autentica; `comercial@` é alias e NÃO autentica. Um alias passa
 * no cadastro e só falha no primeiro envio de verdade — que costuma ser uma
 * recuperação de senha, com o cliente esperando.
 *
 * O schema do ZapTurboMax comenta essa diferença, mas nada a impede.
 */
export async function verificarConexao(d: {
  host: string;
  port: number;
  authUsername: string;
  senha: string;
}): Promise<{ ok: true } | { ok: false; erro: string }> {
  const transporter = nodemailer.createTransport({
    host: d.host,
    port: d.port,
    secure: d.port === 465,
    auth: { user: d.authUsername, pass: d.senha },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
  });

  try {
    await transporter.verify();
    return { ok: true };
  } catch (e) {
    const bruto = e instanceof Error ? e.message : String(e);
    // Traduz o erro de autenticação para o diagnóstico que quase sempre é o
    // certo, em vez de deixar "535 5.7.8" na tela.
    const erro = /auth|535|credential/i.test(bruto)
      ? `${bruto} — confira se este endereço é uma CAIXA REAL. Alias não autentica em SMTP.`
      : bruto;
    return { ok: false, erro };
  } finally {
    transporter.close();
  }
}

export async function criarConta(d: DadosConta): Promise<ContaSmtp> {
  const verificacao = await verificarConexao(d);
  if (!verificacao.ok) throw new Error(`A conexão falhou: ${verificacao.erro}`);

  // O AAD precisa do id, que só existe depois do INSERT — daí gravar primeiro
  // sem senha e cifrar em seguida.
  const { data, error } = await supabaseService
    .from('smtp_accounts')
    .insert({
      product_id: d.productId,
      name: d.name,
      host: d.host,
      port: d.port,
      auth_username: d.authUsername,
      from_name: d.fromName,
      from_email: d.fromEmail,
      daily_limit: d.dailyLimit,
      warmup_limit: d.warmupLimit,
      purpose: d.purpose,
      is_active: true,
    })
    .select(COLUNAS)
    .single();

  if (error || !data) throw new Error(`Falha ao gravar a conta: ${error?.message ?? 'sem retorno'}`);
  const conta = data as unknown as ContaSmtp;

  const cifrada = encryptWithAad(d.senha, smtpAad(conta.id));
  const { error: e2 } = await supabaseService
    .from('smtp_accounts')
    .update({ password_enc: bufferToBytea(cifrada) })
    .eq('id', conta.id);

  if (e2) {
    // Conta sem senha é conta que falha no envio. Desfaz em vez de deixar uma
    // linha quebrada que alguém vai ativar sem saber.
    await supabaseService.from('smtp_accounts').delete().eq('id', conta.id);
    throw new Error(`Falha ao gravar a senha: ${e2.message}`);
  }

  return conta;
}

export async function trocarSenhaDaConta(id: string, senha: string): Promise<void> {
  const { data } = await supabaseService
    .from('smtp_accounts')
    .select('host, port, auth_username')
    .eq('id', id)
    .maybeSingle();
  if (!data) throw new Error('Conta não encontrada');
  const c = data as { host: string; port: number; auth_username: string };

  const v = await verificarConexao({ host: c.host, port: c.port, authUsername: c.auth_username, senha });
  if (!v.ok) throw new Error(`A conexão falhou: ${v.erro}`);

  const { error } = await supabaseService
    .from('smtp_accounts')
    .update({
      password_enc: bufferToBytea(encryptWithAad(senha, smtpAad(id))),
      // Senha nova zera o disjuntor: os erros anteriores eram dela.
      consecutive_errors: 0,
      disabled_until: null,
      last_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);

  if (error) throw new Error(error.message);
}

async function lerSenha(id: string): Promise<string | null> {
  const { data } = await supabaseService
    .from('smtp_accounts')
    .select('password_enc')
    .eq('id', id)
    .maybeSingle();

  const blob = byteaToBuffer((data as { password_enc: string | null } | null)?.password_enc);
  if (!blob) return null;
  return decryptWithAad(blob, smtpAad(id), `smtp@${id}`).reveal();
}

export interface Envio {
  para: string;
  assunto: string;
  html: string;
  texto?: string;
  fromName?: string | null;
  fromEmail?: string | null;
  /** Cabeçalhos extras (List-Unsubscribe nos disparos em massa). */
  headers?: Record<string, string>;
}

/**
 * Envia por uma conta específica, reservando a cota de forma atômica.
 *
 * `estrito` falso (transacional) ignora o teto diário: recuperação de senha
 * tem que sair mesmo com a cota estourada. `estrito` verdadeiro (marketing)
 * respeita, e devolve `null` quando tudo esgotou — aí a newsletter pausa e
 * retoma no dia seguinte.
 */
export async function enviar(params: {
  productId: string | null;
  envio: Envio;
  estrito?: boolean;
  purpose?: 'any' | 'transactional' | 'marketing';
}): Promise<{ enviado: boolean; contaId?: string; motivo?: string; semConta?: boolean }> {
  const { data, error } = await supabaseService.rpc('claim_smtp_account', {
    p_product_id: params.productId,
    p_strict: params.estrito ?? true,
    p_purpose: params.purpose ?? 'any',
  });

  if (error) throw new Error(`Falha ao reservar conta SMTP: ${error.message}`);
  const conta = (Array.isArray(data) ? data[0] : data) as ContaSmtp | null;
  // `semConta` separa "não há caixa com cota hoje" de "o SMTP recusou": o
  // primeiro se resolve esperando, o segundo é falha de verdade e gasta tentativa.
  if (!conta) return { enviado: false, semConta: true, motivo: 'nenhuma conta disponível (ou cota do dia esgotada)' };

  const senha = await lerSenha(conta.id);
  if (!senha) {
    await supabaseService.rpc('release_smtp_account', { p_id: conta.id, p_erro: 'sem senha cadastrada' });
    return { enviado: false, contaId: conta.id, motivo: 'conta sem senha cadastrada' };
  }

  const transporter = nodemailer.createTransport({
    host: conta.host,
    port: conta.port,
    secure: conta.port === 465,
    auth: { user: conta.auth_username, pass: senha },
  });

  try {
    await transporter.sendMail({
      from: `${params.envio.fromName ?? conta.from_name ?? conta.from_email} <${params.envio.fromEmail ?? conta.from_email}>`,
      to: params.envio.para,
      subject: params.envio.assunto,
      html: params.envio.html,
      text: params.envio.texto,
      ...(params.envio.headers ? { headers: params.envio.headers } : {}),
    });

    await supabaseService
      .from('smtp_accounts')
      .update({ consecutive_errors: 0, last_error: null })
      .eq('id', conta.id);

    return { enviado: true, contaId: conta.id };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // Devolve a reserva: sem isso, uma falha consumiria cota de um envio que
    // não aconteceu, e o teto diário seria atingido antes da hora.
    await supabaseService.rpc('release_smtp_account', { p_id: conta.id, p_erro: msg });
    return { enviado: false, contaId: conta.id, motivo: msg };
  } finally {
    transporter.close();
  }
}
