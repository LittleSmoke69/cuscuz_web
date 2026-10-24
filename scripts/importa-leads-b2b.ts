/**
 * Importa os compradores do B2B Extrator (exportação de vendas da Kiwify):
 *
 *   1. cria a CONTA no B2B (profiles + user_settings + subscriptions + payments),
 *      com a senha padrão do produto, para quem tem assinatura vigente;
 *   2. grava os e-mails como AUDIÊNCIA no Cuscuz, pronta para a aba de disparos.
 *
 *   npm run importa:leads-b2b -- --csv "leads b2b.csv" --env-b2b ../../gleads/gleads_web/.env
 *   npm run importa:leads-b2b -- --csv "leads b2b.csv" --env-b2b ... --aplicar
 *
 * Sem `--aplicar` é ensaio: lê, filtra, cruza com os bancos e mostra o que faria.
 * Nada é gravado e nenhuma senha é impressa.
 *
 * O banco do B2B é o do GLeads (mesmo Supabase, separado pela coluna `app`), por
 * isso as credenciais dele vêm de um arquivo à parte (`--env-b2b`): as do
 * Cuscuz continuam no `.env` de sempre e as duas nunca se misturam.
 *
 * Regras que protegem conta que já existe:
 *  - e-mail que já tem perfil no GLeads NÃO é tocado: sem senha trocada e sem o
 *    app `b2b` acrescentado. O login exige assinatura paga em AMBOS os produtos
 *    quando a conta tem os dois (app-access.ts), então acrescentar o b2b em
 *    massa poderia trancar para fora quem hoje entra no GLeads. Essas contas
 *    entram na audiência com a tag `conta-existente` para a mensagem não
 *    prometer uma "senha inicial" que elas não têm.
 *  - reexecutar é seguro: tudo é gravado com ignoreDuplicates.
 */
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  csvParaObjetos,
  ehExportacaoKiwify,
  filtrarVendas,
  vendasDaKiwify,
  type VendaKiwify,
} from '../lib/email/csv';

function arg(nome: string): string | undefined {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (nome: string) => process.argv.includes(`--${nome}`);

const CSV = arg('csv');
const ENV_B2B = arg('env-b2b');
const DESDE = arg('desde') ?? '2025-10-23';
const ATE = arg('ate') ?? '2026-10-23';
const APLICAR = flag('aplicar');
const DIAS_ASSINATURA = 365;
const LOTE = 25;

if (!CSV || !ENV_B2B) {
  console.error('Uso: --csv <arquivo> --env-b2b <.env do GLeads/B2B> [--desde AAAA-MM-DD] [--ate AAAA-MM-DD] [--aplicar]');
  process.exit(1);
}

const envB2b = parseEnv(readFileSync(ENV_B2B, 'utf8'));
// Mesma regra do produto (lib/billing/cakto.ts): env, senão o padrão de fábrica.
const SENHA_PADRAO = (envB2b.CAKTO_CHECKOUT_DEFAULT_PASSWORD || '').trim() || '1234mudar';

function cliente(url?: string, chave?: string, nome = ''): SupabaseClient {
  if (!url || !chave) throw new Error(`Credenciais do banco ${nome} ausentes`);
  return createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });
}

const b2b = cliente(envB2b.SUPABASE_URL ?? envB2b.NEXT_PUBLIC_SUPABASE_URL, envB2b.SUPABASE_SERVICE_ROLE_KEY, 'B2B');
const cuscuz = cliente(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, 'Cuscuz');

/**
 * Tenta de novo quando a conexão cai (`fetch failed`). Observado contra o
 * Supabase do GLeads: a terceira escrita seguida de um lote grande perdia a
 * conexão. Todas as escritas daqui são idempotentes, então repetir é seguro.
 */
async function comRetry<T extends { error: { message: string } | null }>(
  rotulo: string,
  fn: () => PromiseLike<T>,
): Promise<T> {
  let ultimo: unknown;
  for (let tentativa = 1; tentativa <= 5; tentativa++) {
    try {
      return await fn();
    } catch (e) {
      ultimo = e;
      const espera = 1500 * tentativa;
      console.warn(`  ↻ ${rotulo}: ${e instanceof Error ? e.message : e} — nova tentativa em ${espera}ms`);
      await new Promise((r) => setTimeout(r, espera));
    }
  }
  throw new Error(`${rotulo}: ${ultimo instanceof Error ? ultimo.message : ultimo}`);
}

function lotes<T>(xs: T[], n = LOTE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

function dataBr(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

interface Alvo {
  email: string;
  /** Venda mais recente: define nome, telefone e o início da vigência. */
  venda: VendaKiwify;
  /** Todas as vendas pagas do e-mail na janela. */
  vendas: VendaKiwify[];
  fim: Date;
}

async function main() {
  console.log(APLICAR ? '▶ MODO APLICAR — vai gravar' : '▶ ENSAIO — nada será gravado');
  console.log(`  janela: ${DESDE} → ${ATE} · vigência: ${DIAS_ASSINATURA} dias a partir da última compra paga\n`);

  // ── 1. CSV → quem tem assinatura vigente ───────────────────────────────
  const linhas = csvParaObjetos(readFileSync(CSV!, 'utf8'));
  if (!ehExportacaoKiwify(linhas)) throw new Error('O arquivo não parece a exportação de vendas da Kiwify');
  const { vendas, descartadas } = vendasDaKiwify(linhas);

  const pagas = filtrarVendas(vendas, { status: ['paid'], desde: DESDE, ate: ATE }).filter((v) =>
    v.produto.toUpperCase().startsWith('B2B'),
  );

  const agora = Date.now();
  const porEmail = new Map<string, VendaKiwify[]>();
  for (const v of pagas) porEmail.set(v.email, [...(porEmail.get(v.email) ?? []), v]);

  const alvos: Alvo[] = [];
  let vencidas = 0;
  for (const [email, vs] of porEmail) {
    vs.sort((a, b) => Date.parse(b.criadaEm) - Date.parse(a.criadaEm));
    const venda = vs[0]!;
    const fim = new Date(Date.parse(venda.criadaEm) + DIAS_ASSINATURA * 86_400_000);
    if (fim.getTime() <= agora) { vencidas++; continue; }
    alvos.push({ email, venda, vendas: vs, fim });
  }

  console.log(`CSV: ${linhas.length} linhas (${descartadas} sem e-mail/data válidos)`);
  console.log(`Vendas B2B pagas na janela: ${pagas.length} · e-mails distintos: ${porEmail.size}`);
  console.log(`Vigência já encerrada hoje: ${vencidas} · com assinatura ativa: ${alvos.length}\n`);

  // ── 2. O que já existe no banco do B2B ─────────────────────────────────
  const existentes = new Map<string, { id: string; apps: string[] }>();
  for (const l of lotes(alvos.map((a) => a.email), 80)) {
    const { data, error } = await b2b.from('profiles').select('id, email, apps').in('email', l);
    if (error) throw new Error(`profiles: ${error.message}`);
    for (const p of (data ?? []) as { id: string; email: string; apps: string[] }[]) {
      existentes.set(p.email.toLowerCase(), { id: p.id, apps: p.apps ?? [] });
    }
  }

  const novos = alvos.filter((a) => !existentes.has(a.email));
  const jaB2b = alvos.filter((a) => existentes.get(a.email)?.apps.includes('b2b'));
  const doGleads = alvos.filter((a) => {
    const e = existentes.get(a.email);
    return e && !e.apps.includes('b2b');
  });

  console.log(`Contas a CRIAR no B2B:            ${novos.length}`);
  console.log(`Já são B2B (só completa o que falta): ${jaB2b.length}`);
  console.log(`Já têm conta no GLeads (NÃO tocadas): ${doGleads.length}\n`);

  const { data: plano, error: errPlano } = await b2b
    .from('billing_plans').select('id, limits_json').eq('app', 'b2b').eq('slug', 'anual').eq('active', true).maybeSingle();
  if (errPlano || !plano) throw new Error('Plano b2b/anual não encontrado no banco do B2B');
  const limites = (plano.limits_json ?? {}) as { max_leads_per_day?: number; max_instances?: number };

  // Estado do Cuscuz: as tabelas da 0022 existem?
  // GET de verdade: um HEAD em tabela inexistente volta sem erro (sem corpo para carregá-lo).
  const sonda = await cuscuz.from('email_audiences').select('id').limit(1);
  const temAudiencias = !sonda.error;
  console.log(
    temAudiencias
      ? 'Cuscuz: tabelas de audiência presentes.'
      : 'Cuscuz: tabelas de audiência AUSENTES — aplique migrations/0022_audiencias_disparo.sql e rode de novo (a etapa de contas é idempotente).',
  );

  if (!APLICAR) {
    console.log('\nEnsaio concluído. Rode de novo com --aplicar para gravar.');
    return;
  }

  // ── 3. Contas no B2B ───────────────────────────────────────────────────
  const idDe = new Map<string, string>();
  for (const [email, p] of existentes) idDe.set(email, p.id);

  let criados = 0;
  for (const l of lotes(novos)) {
    const linhasPerfil = l.map((a) => {
      const id = randomUUID();
      idDe.set(a.email, id);
      const tel = a.venda.telefone.replace(/^55/, '');
      return {
        id,
        email: a.email,
        full_name: a.venda.nome || null,
        phone: tel.length >= 10 && tel.length <= 11 ? tel : null,
        // Um salt por conta (como no cadastro normal do produto).
        password_hash: bcrypt.hashSync(SENHA_PADRAO, bcrypt.genSaltSync(10)),
        status: 'usuario',
        apps: ['b2b'],
      };
    });

    // upsert + ignoreDuplicates: e-mail que já existe (de uma execução anterior
    // interrompida) fica como está, sem a senha reescrita.
    let { error } = await comRetry('profiles', () =>
      b2b.from('profiles').upsert(linhasPerfil, { onConflict: 'email', ignoreDuplicates: true }),
    );
    if (error && /phone/i.test(error.message)) {
      // Base antiga sem a coluna de telefone: o produto faz o mesmo retry.
      ({ error } = await comRetry('profiles', () =>
        b2b.from('profiles').upsert(linhasPerfil.map(({ phone: _p, ...r }) => r), { onConflict: 'email', ignoreDuplicates: true }),
      ));
    }
    if (error) throw new Error(`profiles (lote): ${error.message}`);

    // Os ids sorteados acima só valem para as linhas que entraram; relê o real.
    const { data: reais, error: errIds } = await comRetry('profiles(ids)', () =>
      b2b.from('profiles').select('id, email').in('email', l.map((a) => a.email)),
    );
    if (errIds) throw new Error(`profiles (ids): ${errIds.message}`);
    for (const p of (reais ?? []) as { id: string; email: string }[]) idDe.set(p.email.toLowerCase(), p.id);
    criados += linhasPerfil.length;
  }

  // Completa limites, assinatura e pagamentos para novos + contas B2B que já existiam.
  const completar = [...novos, ...jaB2b];
  for (const l of lotes(completar)) {
    const settings = l.map((a) => ({
      user_id: idDe.get(a.email)!,
      app: 'b2b',
      max_leads_per_day: limites.max_leads_per_day ?? 5000,
      max_instances: limites.max_instances ?? 2,
      is_active: true,
    }));
    const subs = l.map((a) => ({
      user_id: idDe.get(a.email)!,
      app: 'b2b',
      plan_id: plano.id,
      status: 'active',
      current_period_start: a.venda.criadaEm,
      current_period_end: a.fim.toISOString(),
      next_payment_date: a.fim.toISOString(),
      last_order_id: `kiwify:${a.venda.idVenda}`,
    }));
    const pags = l.flatMap((a) =>
      a.vendas.map((v) => ({
        user_id: idDe.get(a.email)!,
        app: 'b2b',
        // Prefixo: order_id é único no banco inteiro e os da Cakto são UUIDs.
        order_id: `kiwify:${v.idVenda}`,
        status: 'paid',
        plan_id: plano.id,
        amount_cents: v.valorCents,
        payment_method: v.pagamento || null,
        paid_at: v.criadaEm,
        offer_name: v.produto,
        details_json: { origem: 'importacao_csv_kiwify', gateway: 'kiwify' },
      })),
    );

    const destinos: [string, Record<string, unknown>[], string][] = [
      ['user_settings', settings, 'user_id,app'],
      ['subscriptions', subs, 'user_id,app'],
      ['payments', pags, 'order_id'],
    ];
    for (const [tabela, rows, conflito] of destinos) {
      const { error } = await comRetry(tabela, () =>
        b2b.from(tabela).upsert(rows, { onConflict: conflito, ignoreDuplicates: true }),
      );
      if (error) throw new Error(`${tabela} (lote): ${error.message}`);
    }
  }
  console.log(`✔ B2B: ${criados} perfil(is) gravado(s) nesta execução; ${completar.length} conta(s) com limites, assinatura e pagamentos garantidos.`);

  // ── 4. Audiência no Cuscuz ─────────────────────────────────────────────
  if (!temAudiencias) {
    console.log('✖ Audiência NÃO gravada (migration 0022 pendente).');
    return;
  }

  const { data: prod } = await cuscuz.from('products').select('id').eq('slug', 'b2bextrator').maybeSingle();
  if (!prod) throw new Error('Produto b2bextrator não existe no Cuscuz');

  const nome = `B2B Extrator — assinantes ativos ${dataBr(`${DESDE}T12:00:00-03:00`)} a ${dataBr(`${ATE}T12:00:00-03:00`)}`;
  let { data: aud } = await cuscuz.from('email_audiences').select('id').eq('name', nome).eq('product_id', prod.id).maybeSingle();
  if (!aud) {
    const { data, error } = await cuscuz
      .from('email_audiences')
      .insert({
        product_id: prod.id,
        name: nome,
        source: 'kiwify_csv',
        description: 'Compradores do B2B Extrator com assinatura vigente, importados da exportação de vendas da Kiwify.',
        filters_json: { status: ['paid'], desde: DESDE, ate: ATE, produto_prefixo: 'B2B', vigencia_dias: DIAS_ASSINATURA },
      })
      .select('id')
      .single();
    if (error || !data) throw new Error(`audiência: ${error?.message}`);
    aud = data;
  }

  const gleadsSet = new Set(doGleads.map((a) => a.email));
  const membros = alvos.map((a) => ({
    audience_id: aud!.id,
    email_normalized: a.email,
    email_raw: a.email,
    name: a.venda.nome || null,
    phone: a.venda.telefone || null,
    doc_number: a.venda.documento || null,
    tags: ['b2b', 'assinatura-ativa', gleadsSet.has(a.email) ? 'conta-existente' : 'conta-nova'],
    vars_json: { Plano: 'Anual', Validade: dataBr(a.fim.toISOString()) },
    source_ref: `kiwify:${a.venda.idVenda}`,
  }));
  for (const l of lotes(membros, 200)) {
    const { error } = await cuscuz
      .from('email_audience_members')
      .upsert(l, { onConflict: 'audience_id,email_normalized', ignoreDuplicates: true });
    if (error) throw new Error(`membros: ${error.message}`);
  }
  console.log(`✔ Cuscuz: audiência "${nome}" com ${membros.length} e-mail(s).`);
}

main().catch((e) => {
  console.error('✖', e instanceof Error ? e.message : e);
  process.exit(1);
});
