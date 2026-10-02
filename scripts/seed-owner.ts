/**
 * Cria o primeiro usuário `owner`.
 *
 *   npm run seed:owner -- --email voce@dominio.com --nome "Seu Nome"
 *
 * A senha é lida do stdin, nunca de argv: argumento de linha de comando fica
 * visível em `ps`, no histórico do shell e em qualquer log de auditoria do
 * sistema operacional.
 *
 * Não existe rota /register no Cuscuz. O ZapFlows mostra por que: lá o PRIMEIRO
 * cadastro vira admin por `COUNT(*) === 0`, com registro público aberto — se o
 * banco for esvaziado ou o app apontar para uma base nova, o próximo
 * desconhecido a se cadastrar vira admin. Num painel que guarda as credenciais
 * de três SaaS isso seria catastrófico, então a porta simplesmente não existe.
 */
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { loadSecrets } from '../lib/config/secrets';
import { hashPassword, MIN_PASSWORD_LENGTH } from '../lib/auth/password';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function readSecret(prompt: string): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout, terminal: true });
  // O readline do Node não tem modo oculto nativo; sem TTY (CI, pipe) o eco
  // não é problema, com TTY o aviso abaixo evita a surpresa de ver a senha.
  if (stdin.isTTY) console.log('A senha vai aparecer enquanto você digita.\n');
  const value = await rl.question(prompt);
  rl.close();
  return value.trim();
}

async function main() {
  const email = arg('email');
  const nome = arg('nome') ?? null;

  if (!email) {
    console.error('Uso: npm run seed:owner -- --email voce@dominio.com --nome "Seu Nome"');
    process.exit(1);
  }

  await loadSecrets();
  const { supabaseService } = await import('../lib/supabase/service');

  const { data: existente, error: erroConsulta } = await supabaseService
    .from('cuscuz_users')
    .select('id, email, role')
    .ilike('email', email.trim().toLowerCase())
    .maybeSingle();

  if (erroConsulta) {
    console.error('Falha ao consultar usuários:', erroConsulta.message);
    process.exit(1);
  }
  if (existente) {
    console.error(`Já existe um usuário com ${email}. Para trocar a senha, use o painel.`);
    process.exit(1);
  }

  const senha = await readSecret(`Senha (mínimo ${MIN_PASSWORD_LENGTH} caracteres): `);
  const confirmacao = await readSecret('Repita a senha: ');

  if (senha !== confirmacao) {
    console.error('As senhas não conferem.');
    process.exit(1);
  }

  const hash = await hashPassword(senha);

  const { data, error } = await supabaseService
    .from('cuscuz_users')
    .insert({
      email: email.trim().toLowerCase(),
      full_name: nome,
      password_hash: hash,
      role: 'owner',
      is_active: true,
    })
    .select('id, email, role')
    .single();

  if (error || !data) {
    console.error('Falha ao criar o usuário:', error?.message ?? 'sem retorno');
    process.exit(1);
  }

  console.log(`\n✓ owner criado: ${(data as { email: string }).email}`);
  console.log('\nPróximo passo: entre no painel com essa senha.');
  console.log('\nA verificação em duas etapas está OPCIONAL por enquanto e liga-se em');
  console.log('/painel/perfil. Enquanto ela estiver desligada, esta senha é o único');
  console.log('fator que protege as credenciais dos três SaaS guardadas no cofre.\n');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
