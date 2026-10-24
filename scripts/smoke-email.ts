/**
 * Verificação do motor de e-mail. Não precisa de banco.
 *
 *   npm run smoke:email
 *
 * O que protege: que os 8 templates do ZapTurboMax tenham chegado íntegros,
 * que o layout dirigido por dados produza marcas diferentes a partir das mesmas
 * funções, e que a substituição de variáveis não deixe `{{Placeholder}}` vazar
 * para o cliente.
 */
import { TEMPLATES_PADRAO } from '../lib/email/templates-padrao';
import { aplicarVariaveis, htmlParaTexto, montarLayout, type Marca } from '../lib/email/layout';
import { EVENTOS, VARIAVEIS, rotuloDoAtraso, rotuloDoEvento } from '../lib/email/eventos';
import { csvParaObjetos, dataKiwify, ehExportacaoKiwify, filtrarVendas, unicosPorEmail, vendasDaKiwify } from '../lib/email/csv';
import { candidatosDeTexto } from '../lib/email/audiencias';

let falhas = 0;
const check = (nome: string, cond: boolean, extra?: unknown) => {
  console.log(`${cond ? '✓' : '✗'} ${nome}`);
  if (!cond) { falhas++; if (extra !== undefined) console.log('   →', extra); }
};

const chaves = Object.keys(TEMPLATES_PADRAO);
check('os 8 templates do ZapTurboMax vieram', chaves.length === 8, chaves);
for (const esperada of ['password_reset','welcome','renewal','free_plan_upgrade','payment_overdue','refund_winback','team_invite','team_added']) {
  check(`template presente: ${esperada}`, chaves.includes(esperada));
}

check('password_reset NÃO é desligável',
  TEMPLATES_PADRAO.password_reset?.toggleable === false);
check('welcome é desligável', TEMPLATES_PADRAO.welcome?.toggleable === true);
check('nenhum template veio com assunto vazio',
  chaves.every((k) => (TEMPLATES_PADRAO[k]?.subject ?? '').trim().length > 0));
check('nenhum template veio com corpo vazio',
  chaves.every((k) => (TEMPLATES_PADRAO[k]?.body ?? '').trim().length > 0));

/*
 * A direção que importa: variável USADA no texto e NÃO declarada.
 *
 * Essa é a perigosa — o painel não a oferece, ninguém passa o valor, e o
 * cliente recebe `{{Alguma}}` literal no e-mail.
 *
 * A direção oposta (declarada e não usada) é cosmética e EXISTE hoje no
 * ZapTurboMax: free_plan_upgrade, payment_overdue e refund_winback oferecem
 * {{Email}} no admin e não o usam no texto. Fica registrado abaixo em vez de
 * silenciado, mas não reprova.
 */
for (const k of chaves) {
  const t = TEMPLATES_PADRAO[k]!;
  const texto = `${t.subject} ${t.body}`;
  const usadas = [...texto.matchAll(/\{\{([^}]+)\}\}/g)].map((m) => `{{${m[1]}}}`);
  const naoDeclaradas = [...new Set(usadas)].filter((v) => !t.variables.includes(v));
  check(`${k}: nenhuma variável usada ficou sem declarar`, naoDeclaradas.length === 0, naoDeclaradas);
}

const declaradasSemUso = chaves.flatMap((k) => {
  const t = TEMPLATES_PADRAO[k]!;
  const texto = `${t.subject} ${t.body}`;
  return t.variables.filter((v) => !texto.includes(v)).map((v) => `${k}:${v}`);
});
if (declaradasSemUso.length > 0) {
  console.log(`· herdado do ZapTurboMax — variáveis oferecidas no admin que o texto não usa: ${declaradasSemUso.join(', ')}`);
}

// ─── Layout dirigido por dados ──────────────────────────────────────────────
const ztm: Marca = {
  name: 'ZapturbomaxWeb', logo_url: 'https://x/logo.png', logo_width: 233, logo_height: 42,
  site_url: 'https://zapturbomaxweb.com.br',
  tokens: { accent: '#10b981', headerBg: '#0e161a', pageBg: '#f4f7f6' },
  from_name: 'ZTM', from_email: 'a@b.com', footer_html: null, support_email: null,
};
const gleads: Marca = { ...ztm, name: 'GleadWeb', site_url: 'https://gleads.digital',
  tokens: { accent: '#2563EB', headerBg: '#1B2A4A', pageBg: '#f3f6fb' } };

const h1 = montarLayout(ztm, '<p>Oi</p>');
const h2 = montarLayout(gleads, '<p>Oi</p>');

check('layout aplica a cor da marca do ZapTurboMax', h1.includes('#0e161a') && h1.includes('#10b981'));
check('layout aplica a cor da marca do GLeads', h2.includes('#1B2A4A') && h2.includes('#2563EB'));
check('as duas marcas saem DIFERENTES da mesma função', h1 !== h2);
check('o corpo é preservado', h1.includes('<p>Oi</p>'));
check('o rodapé traz o site da marca', h2.includes('gleads.digital'));

// Marca sem logo não pode quebrar o HTML
const semLogo = montarLayout({ ...ztm, logo_url: null }, '<p>x</p>');
check('marca sem logo cai para o nome, sem <img> quebrada',
  !semLogo.includes('<img') && semLogo.includes('ZapturbomaxWeb'));

check('descadastro só aparece quando há link',
  !h1.includes('Não quero mais receber') &&
  montarLayout(ztm, '<p>x</p>', { unsubscribeUrl: 'https://x/u' }).includes('Não quero mais receber'));

// ─── Variáveis ──────────────────────────────────────────────────────────────
check('substitui a variável', aplicarVariaveis('Olá {{Nome}}', { Nome: 'Ana' }) === 'Olá Ana');
check('substitui todas as ocorrências',
  aplicarVariaveis('{{A}}-{{A}}', { A: 'x' }) === 'x-x');
check('variável ausente vira string vazia, não "undefined"',
  aplicarVariaveis('[{{Some}}]', { Some: undefined as unknown as string }) === '[]');
check('variável com acento funciona (o template usa {{Código}})',
  aplicarVariaveis('Seu código: {{Código}}', { 'Código': '123456' }) === 'Seu código: 123456');
check('texto sem variável passa intacto',
  aplicarVariaveis('nada aqui', { X: 'y' }) === 'nada aqui');

// Renderizar password_reset de ponta a ponta não pode deixar placeholder
const pr = TEMPLATES_PADRAO.password_reset!;
const renderizado = aplicarVariaveis(pr.body, pr.sample);
check('password_reset renderizado não deixa {{...}} sobrando',
  !/\{\{[^}]+\}\}/.test(renderizado),
  renderizado.match(/\{\{[^}]+\}\}/g));

check('htmlParaTexto remove as tags', htmlParaTexto('<p>Oi<br/>tudo bem</p>') === 'Oi\ntudo bem');

// ─── Catálogo de eventos ────────────────────────────────────────────────────
check('eventos de pagamento no catálogo', EVENTOS.length >= 10);
check('carrinho abandonado tem evento de conversão',
  (EVENTOS.find((e) => e.valor === 'checkout_abandonment')?.convertePor ?? []).includes('purchase_approved'));
check('renovação recusada tem evento de conversão',
  (EVENTOS.find((e) => e.valor === 'subscription_renewal_refused')?.convertePor ?? []).length > 0);
check('rótulo de evento em português', rotuloDoEvento('purchase_approved') === 'Compra aprovada');
check('evento desconhecido devolve o próprio valor', rotuloDoEvento('xpto') === 'xpto');
check('atraso conhecido tem rótulo', rotuloDoAtraso(1440) === '1 dia depois');
check('atraso arbitrário também', rotuloDoAtraso(90) === '2 h depois', rotuloDoAtraso(90));
check('variáveis de campanha documentadas', VARIAVEIS.length >= 12);

// ─── Escape das variáveis ──────────────────────────────────────────────
//
// `Nome` vem do formulário de checkout do gateway e `Motivo` é o texto livre
// que o cliente digita ao pedir reembolso: os dois são escritos por ele e caem
// dentro de um HTML que o sistema assina. Sem escapar, um `<a href>` posto no
// nome vira um link legítimo num e-mail nosso — e o destinatário não tem como
// distinguir.
const injecao = '<script>alert(1)</script><a href="http://golpe">clique</a>';
const saida = aplicarVariaveis('<p>Olá, {{Nome}}!</p>', { Nome: injecao });

check('valor com tag NAO vira markup', !saida.includes('<script>') && !saida.includes('<a href'));
check('valor escapado continua legivel', saida.includes('&lt;script&gt;'));
check('o HTML DO TEMPLATE continua intacto', saida.startsWith('<p>') && saida.endsWith('</p>'));

check('& em URL vira &amp; dentro do href',
  aplicarVariaveis('<a href="{{Url}}">ir</a>', { Url: 'https://x.com/?a=1&b=2' }).includes('a=1&amp;b=2'));
check('aspas no valor nao escapam do atributo',
  !aplicarVariaveis('<a href="{{Url}}">ir</a>', { Url: '" onmouseover="x' }).includes('onmouseover="x'));

check('marcador sem valor fica como esta', aplicarVariaveis('a{{Nada}}b', {}) === 'a{{Nada}}b');
check('valor vazio limpa o marcador', aplicarVariaveis('a{{X}}b', { X: '' }) === 'ab');

check('refund_requested esta no catalogo',
  EVENTOS.some((e) => e.valor === 'refund_requested'));
check('refund_requested e DIFERENTE de refund',
  EVENTOS.some((e) => e.valor === 'refund') && rotuloDoEvento('refund_requested') !== rotuloDoEvento('refund'));

// ── CSV da Kiwify e audiências ───────────────────────────────────────────
const csv = [
  'ID da venda,Status,Produto,Cliente,Email,CPF / CNPJ,Celular,Preço base do produto,Pagamento,Data de Criação',
  'a1,paid,"B2B - EXTRACTOR 2025","Silva, João ""Zé""",JOAO@X.COM,123.456.789-00,+5511999990000,47.00,pix,22/10/2026 10:00:00',
  'a2,paid,B2B - EXTRACTOR 2025,João,joao@x.com,,,47.00,pix,01/03/2026 09:00:00',
  'a3,refused,B2B - EXTRACTOR 2025,Maria,maria@x.com,,,47.00,pix,01/03/2026 09:00:00',
  'a4,paid,B2B - EXTRACTOR 2025,Velho,velho@x.com,,,47.00,pix,15/10/2025 09:00:00',
  'a5,paid,Outro,Sem email,nao-e-email,,,47.00,pix,01/03/2026 09:00:00',
].join('\r\n');
const objs = csvParaObjetos(csv);
check('CSV: aspas, vírgula e aspas escapadas no campo', objs[0]?.['Cliente'] === 'Silva, João "Zé"', objs[0]);
check('CSV: reconhecido como exportação da Kiwify', ehExportacaoKiwify(objs));
check('CSV: data BR vira ISO em Brasília', dataKiwify('23/10/2026 08:06:54') === '2026-10-23T08:06:54-03:00');
const { vendas, descartadas } = vendasDaKiwify(objs);
check('CSV: linha sem e-mail válido é descartada', vendas.length === 4 && descartadas === 1, { vendas: vendas.length, descartadas });
const nojanela = filtrarVendas(vendas, { status: ['paid'], desde: '2025-10-23', ate: '2026-10-23' });
check('filtro: status e janela (venda de 15/10/2025 fora)', nojanela.length === 2, nojanela.map((v) => v.idVenda));
const unicos = unicosPorEmail(nojanela);
check('um registro por e-mail, e é a venda mais recente', unicos.length === 1 && unicos[0]?.idVenda === 'a1' && unicos[0]?.email === 'joao@x.com', unicos);
check('documento e telefone saem só com dígitos', unicos[0]?.documento === '12345678900' && unicos[0]?.telefone === '5511999990000', unicos[0]);
const colado = candidatosDeTexto('a@x.com, B@X.com;  a@x.com\nruim\nc@x.com');
check('texto colado: normaliza, deduplica e separa inválidos', colado.lista.length === 3 && colado.invalidos.length === 1, colado);

console.log(falhas === 0 ? '\nTodos passaram.' : `\n${falhas} FALHA(S).`);
process.exit(falhas === 0 ? 0 : 1);
