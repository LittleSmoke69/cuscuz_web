/**
 * Importa UMA caixa SMTP do ZapTurboMax para o Cuscuz.
 *
 *   npx tsx scripts/importa-smtp-do-ztm.ts <caixa> [--produto=<slug>] [--nome="ZapFlows"] [--executa]
 *
 * Por que um script e não uma rota do conector: a senha de SMTP do ZapTurboMax
 * está em TEXTO PURO no banco dele, e `exportarConfigDeEmail` a exclui da
 * projeção de propósito. Alargar o conector para devolvê-la faria a API key do
 * Cuscuz valer, para sempre, como credencial de envio dos domínios do ZTM —
 * um ganho de uma importação paga com uma ampliação permanente de alcance.
 *
 * Aqui a senha é lida uma vez, localmente, testada contra o servidor e gravada
 * CIFRADA (AES-256-GCM com AAD amarrado à linha). Depois disso o Cuscuz nunca
 * mais precisa do banco do ZTM para enviar.
 *
 * Sem `--executa` ele só mostra o que faria.
 */
import { loadSecrets } from '../lib/config/secrets';
import { criarConta, verificarConexao } from '../lib/email/smtp';
import { supabaseService } from '../lib/supabase/service';

const ZTM_URL = process.env.ZTM_SUPABASE_URL;
const ZTM_KEY = process.env.ZTM_SERVICE_ROLE_KEY;

interface ContaZtm {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  from_name: string | null;
  from_email: string;
  daily_limit: number;
  is_active: boolean;
  password: string;
}

async function lerContasDoZtm(): Promise<ContaZtm[]> {
  if (!ZTM_URL || !ZTM_KEY) {
    throw new Error(
      'Defina ZTM_SUPABASE_URL e ZTM_SERVICE_ROLE_KEY no ambiente (não no .env do Cuscuz: ' +
        'o Cuscuz não precisa de acesso permanente ao banco do ZapTurboMax).',
    );
  }
  const r = await fetch(
    `${ZTM_URL}/rest/v1/smtp_accounts?select=id,name,host,port,username,from_name,from_email,daily_limit,is_active,password`,
    { headers: { apikey: ZTM_KEY, Authorization: `Bearer ${ZTM_KEY}` } },
  );
  if (!r.ok) throw new Error(`ZapTurboMax respondeu ${r.status}`);
  return (await r.json()) as ContaZtm[];
}

async function main() {
  await loadSecrets();

  const args = process.argv.slice(2);
  const caixa = args.find((a) => !a.startsWith('--'));
  const executa = args.includes('--executa');
  const slug = args.find((a) => a.startsWith('--produto='))?.split('=')[1] ?? null;
  const nomeExibicao = args.find((a) => a.startsWith('--nome='))?.slice('--nome='.length) ?? null;

  const contas = await lerContasDoZtm();

  if (!caixa) {
    console.log('Caixas disponíveis no ZapTurboMax:\n');
    for (const c of contas) {
      console.log(`  ${c.username}  (${c.host}:${c.port}, from=${c.from_email}, ativa=${c.is_active})`);
    }
    console.log('\nEscolha uma e rode de novo passando o endereço.');
    return;
  }

  const alvo = contas.find((c) => c.username.toLowerCase() === caixa.toLowerCase());
  if (!alvo) throw new Error(`Caixa "${caixa}" não existe no ZapTurboMax.`);

  let productId: string | null = null;
  if (slug) {
    const { data } = await supabaseService.from('products').select('id').eq('slug', slug).maybeSingle();
    if (!data) throw new Error(`Produto "${slug}" não existe no Cuscuz.`);
    productId = (data as { id: string }).id;
  }

  const { data: jaTem } = await supabaseService
    .from('smtp_accounts')
    .select('id')
    .eq('auth_username', alvo.username)
    .maybeSingle();

  if (jaTem) {
    console.log(`A caixa ${alvo.username} já está no Cuscuz (${(jaTem as { id: string }).id}). Nada a fazer.`);
    return;
  }

  /*
   * `from_email` fica no domínio da caixa que AUTENTICA, mesmo quando o nome
   * exibido é de outro produto.
   *
   * Mandar `From: @zapflows.com.br` autenticando por uma caixa
   * `@zapturbomaxweb.com.br` desalinha DKIM e SPF; o DMARC do destinatário
   * então manda a mensagem para spam ou a rejeita. Trocar o NOME é seguro —
   * o cliente lê "ZapFlows" — e trocar o domínio não é.
   */
  const dominioDaCaixa = alvo.username.split('@')[1];
  const fromEmail = alvo.from_email.endsWith(`@${dominioDaCaixa}`) ? alvo.from_email : alvo.username;

  console.log('Vai importar:');
  console.log(`  autentica como : ${alvo.username}`);
  console.log(`  servidor       : ${alvo.host}:${alvo.port}`);
  console.log(`  remetente      : ${nomeExibicao ?? alvo.from_name} <${fromEmail}>`);
  console.log(`  produto        : ${slug ?? 'TODOS (product_id nulo)'}`);
  console.log(`  limite diário  : ${alvo.daily_limit}`);

  const teste = await verificarConexao({
    host: alvo.host,
    port: alvo.port,
    authUsername: alvo.username,
    senha: alvo.password,
  });
  console.log(`\n  conexão SMTP   : ${teste.ok ? 'OK' : `FALHOU — ${teste.erro}`}`);
  if (!teste.ok) process.exit(1);

  if (!executa) {
    console.log('\n(simulação — rode com --executa para gravar)');
    return;
  }

  const criada = await criarConta({
    productId,
    name: nomeExibicao ? `${nomeExibicao} via ${alvo.username}` : alvo.name,
    host: alvo.host,
    port: alvo.port,
    authUsername: alvo.username,
    senha: alvo.password,
    fromName: nomeExibicao ?? alvo.from_name,
    fromEmail,
    dailyLimit: alvo.daily_limit,
    /*
     * Teto de aquecimento BAIXO, e não o limite cheio do ZapTurboMax.
     *
     * A caixa é a mesma na Hostinger, com um teto só. O ZapTurboMax já contou
     * quase 900 envios hoje contra esse teto, e o contador do Cuscuz é
     * independente — ele não enxerga o do outro. Dois contadores contra um
     * limite estouram sem aviso e a Hostinger bloqueia a caixa, derrubando
     * junto a recuperação de senha do ZapTurboMax.
     */
    warmupLimit: 50,
    purpose: 'any',
  });

  console.log(`\nImportada: ${criada.id}`);
  console.log('A senha foi gravada cifrada. O banco do ZapTurboMax não é mais consultado.');
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
