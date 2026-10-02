/**
 * Verificação do cofre e da allowlist — rodar depois de mexer em
 * lib/vault/** ou em lib/middleware/ip-allowlist.ts.
 *
 *   SECRETS_PROVIDER=env ... npx tsx scripts/smoke-vault.ts
 *
 * Não precisa de banco: só exercita funções puras. O que ele prova e um teste
 * de rota não provaria:
 *
 *  - a ligação do AAD. Um blob cifrado para o GLeads tem que FALHAR ao ser
 *    decifrado como se fosse do ZapTurboMax. Sem isso, quem tiver UPDATE no
 *    banco troca as credenciais de lugar e o Cuscuz passa a mandar a chave de
 *    um produto para o outro — e nada no comportamento normal denunciaria.
 *  - que `Secret` não vaza em JSON.stringify, em template string nem em
 *    String(). É a proteção contra o bug que o GLeads tem hoje em produção,
 *    onde a resposta de uma rota de admin carrega o token do webhook junto.
 */
import { loadSecrets } from '../lib/config/secrets';
import { encryptCredential, decryptCredential, fingerprint } from '../lib/vault/aead';
import { ipMatchesCidr } from '../lib/middleware/ip-allowlist';
import { encryptWithAad, decryptWithAad, smtpAad } from '../lib/vault/aead';

async function main() {
  await loadSecrets();
  let falhas = 0;
  const check = (nome: string, cond: boolean) => {
    console.log(`${cond ? '✓' : '✗'} ${nome}`);
    if (!cond) falhas++;
  };

  const P1 = '00000000-0000-0000-0000-0000000000a1';
  const P2 = '00000000-0000-0000-0000-0000000000b2';
  const segredo = 'chave-interna-do-gleads-abcdef123456';

  const blob = encryptCredential(segredo, { productId: P1, kind: 'internal_api_key', keyVersion: 1 });
  check('ida e volta devolve o mesmo valor',
    decryptCredential(blob, { productId: P1, kind: 'internal_api_key', keyVersion: 1 }, 'x').reveal() === segredo);

  // O ponto do AAD: mover o blob para outro produto tem que FALHAR.
  let moveuDeProduto = false;
  try { decryptCredential(blob, { productId: P2, kind: 'internal_api_key', keyVersion: 1 }, 'x'); }
  catch { moveuDeProduto = true; }
  check('blob movido para outro produto NAO decifra', moveuDeProduto);

  let trocouTipo = false;
  try { decryptCredential(blob, { productId: P1, kind: 'gateway_webhook_token', keyVersion: 1 }, 'x'); }
  catch { trocouTipo = true; }
  check('blob com outro tipo de credencial NAO decifra', trocouTipo);

  // Vira um bit do tag de autenticação. `writeUInt8` em vez de `[i] ^=` porque
  // `noUncheckedIndexedAccess` trata o acesso indexado como possivelmente
  // indefinido — e aqui a build quebra em aviso de tipo, de propósito.
  const adulterado = Buffer.from(blob);
  const ultimo = adulterado.length - 1;
  adulterado.writeUInt8(adulterado.readUInt8(ultimo) ^ 0xff, ultimo);
  let detectou = false;
  try { decryptCredential(adulterado, { productId: P1, kind: 'internal_api_key', keyVersion: 1 }, 'x'); }
  catch { detectou = true; }
  check('adulteracao do tag e detectada', detectou);

  const b2 = encryptCredential(segredo, { productId: P1, kind: 'internal_api_key', keyVersion: 1 });
  check('dois ciframentos do mesmo valor diferem (IV aleatorio)', !blob.equals(b2));
  check('fingerprint e estavel', fingerprint(segredo) === fingerprint(segredo));
  check('fingerprint difere para valores diferentes', fingerprint(segredo) !== fingerprint(segredo + 'x'));

  const s = decryptCredential(blob, { productId: P1, kind: 'internal_api_key', keyVersion: 1 }, 'gleads');
  check('Secret nao vaza em JSON.stringify', !JSON.stringify({ s }).includes('abcdef123456'));
  check('Secret nao vaza em template string', !`${s}`.includes('abcdef123456'));
  check('Secret nao vaza em String()', !String(s).includes('abcdef123456'));
  check('Secret.hint mostra so o final', s.hint() === '••••3456');

  check('CIDR /24 casa', ipMatchesCidr('189.40.12.7', '189.40.12.0/24'));
  check('CIDR /24 recusa fora da faixa', !ipMatchesCidr('189.40.13.7', '189.40.12.0/24'));
  check('CIDR /32 exato', ipMatchesCidr('189.40.12.7', '189.40.12.7/32'));
  check('CIDR /20 casa', ipMatchesCidr('10.1.15.200', '10.1.0.0/20'));
  check('CIDR /20 recusa', !ipMatchesCidr('10.1.16.1', '10.1.0.0/20'));
  check('IPv6 casa', ipMatchesCidr('2804:14d:1::5', '2804:14d::/32'));
  check('IPv4 mapeado em IPv6 casa faixa v4', ipMatchesCidr('::ffff:189.40.12.7', '189.40.12.0/24'));

  // ─── Senha de conta SMTP ──────────────────────────────────────────────
  //
  // O AAD amarra o blob à LINHA. Sem isso, quem tivesse UPDATE no banco
  // trocaria as senhas de duas contas de lugar e os envios sairiam com o
  // remetente de um domínio autenticando pela caixa de outro — que é
  // exatamente o que quebra alinhamento DMARC e manda tudo para spam.
  const CONTA_A = '11111111-1111-4111-8111-111111111111';
  const CONTA_B = '22222222-2222-4222-8222-222222222222';
  const senhaSmtp = 'senha-da-caixa-suporte-2026';

  const blobSmtp = encryptWithAad(senhaSmtp, smtpAad(CONTA_A));
  check('SMTP: ida e volta devolve a senha',
    decryptWithAad(blobSmtp, smtpAad(CONTA_A), 'x').reveal() === senhaSmtp);

  let trocouDeConta = false;
  try { decryptWithAad(blobSmtp, smtpAad(CONTA_B), 'x'); } catch { trocouDeConta = true; }
  check('SMTP: senha movida para OUTRA conta NAO decifra', trocouDeConta);

  check('SMTP: a senha nao aparece no blob cifrado',
    !blobSmtp.toString('utf8').includes(senhaSmtp) && !blobSmtp.toString('latin1').includes(senhaSmtp));

  const smtpSecret = decryptWithAad(blobSmtp, smtpAad(CONTA_A), 'smtp');
  check('SMTP: a senha decifrada nao vaza em JSON',
    !JSON.stringify({ smtpSecret }).includes(senhaSmtp));

  console.log(falhas === 0 ? '\nTodos passaram.' : `\n${falhas} FALHA(S).`);
  process.exit(falhas === 0 ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
