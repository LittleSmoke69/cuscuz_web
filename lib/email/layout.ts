/**
 * Layout de e-mail dirigido por DADOS.
 *
 * Substitui `wrapEmailLayout` e `wrapGleadsEmailLayout` do ZapTurboMax — duas
 * funções escritas à mão, uma por marca. Era ali que a limitação a dois
 * produtos estava cravada: cada SaaS novo exigia uma função nova e um `if` no
 * remetente.
 *
 * Aqui a marca é uma linha em `email_brands`, então o quarto produto é um
 * INSERT. A estrutura do HTML é a mesma do original — cabeçalho com o logo,
 * corpo, rodapé — porque ela já passou por clientes de e-mail reais, que é
 * onde layout bonito costuma quebrar.
 */

export interface Marca {
  name: string;
  logo_url: string | null;
  logo_width: number;
  logo_height: number;
  site_url: string | null;
  tokens: Record<string, string>;
  from_name: string;
  from_email: string;
  footer_html: string | null;
  support_email: string | null;
}

const PADRAO: Record<string, string> = {
  accent: '#10b981',
  accentDark: '#0f7669',
  headerBg: '#0e161a',
  pageBg: '#f4f7f6',
  cardBorder: '#dfe8e5',
  text: '#0e161a',
  textMuted: '#5c6b70',
};

function cor(marca: Marca, chave: string): string {
  return marca.tokens?.[chave] ?? PADRAO[chave] ?? '#000000';
}

function escaparHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Envolve o corpo no layout da marca.
 *
 * Tudo em estilo embutido e tabela/div simples de propósito: Outlook e Gmail
 * descartam `<style>` no head e muita regra de CSS moderna. O que funciona em
 * e-mail é o que parece antiquado.
 */
export function montarLayout(marca: Marca, corpoHtml: string, opts?: { unsubscribeUrl?: string | null }): string {
  const site = marca.site_url?.replace(/\/+$/, '') ?? '';
  const host = site.replace(/^https?:\/\//, '');

  const logo = marca.logo_url
    ? `<img src="${escaparHtml(marca.logo_url)}" alt="${escaparHtml(marca.name)}" width="${marca.logo_width}" height="${marca.logo_height}" style="max-width:70%;height:auto;border:0;" />`
    : `<span style="font-size:20px;font-weight:bold;color:#ffffff;">${escaparHtml(marca.name)}</span>`;

  const rodape =
    marca.footer_html ??
    `<span style="font-size:11px;color:${cor(marca, 'textMuted')};">© ${escaparHtml(marca.name)} — mensagem automática.</span>${
      site
        ? `<br/><a href="${escaparHtml(site)}" style="font-size:11px;color:${cor(marca, 'accentDark')};text-decoration:none;">${escaparHtml(host)}</a>`
        : ''
    }`;

  const descadastro = opts?.unsubscribeUrl
    ? `<br/><a href="${escaparHtml(opts.unsubscribeUrl)}" style="font-size:11px;color:${cor(marca, 'textMuted')};text-decoration:underline;">Não quero mais receber estes e-mails</a>`
    : '';

  return `
<div style="background-color:${cor(marca, 'pageBg')};padding:32px 16px;font-family:Arial,Helvetica,sans-serif;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid ${cor(marca, 'cardBorder')};overflow:hidden;">
    <div style="background-color:${cor(marca, 'headerBg')};padding:22px;text-align:center;border-bottom:3px solid ${cor(marca, 'accent')};">
      ${logo}
    </div>
    <div style="padding:30px 28px;">
      ${corpoHtml}
    </div>
    <div style="background:${cor(marca, 'pageBg')};border-top:1px solid ${cor(marca, 'cardBorder')};padding:16px;text-align:center;">
      ${rodape}${descadastro}
    </div>
  </div>
</div>`;
}

/**
 * Substitui {{Variavel}}. Mesmo formato do ZapTurboMax, para os textos portarem
 * sem ajuste — com uma diferença: o VALOR é escapado.
 *
 * O template é HTML escrito por quem administra o painel; o valor não é. `Nome`
 * e `Email` vêm do formulário de checkout do gateway, e `Motivo` é o texto
 * livre que o cliente digita ao pedir reembolso. Sem escapar, qualquer um deles
 * injeta markup no corpo: um `<a href>` dentro do e-mail que o próprio sistema
 * assina, ou uma tag que rompe o layout e some com o resto da mensagem.
 *
 * Escapar o valor não limita o template: a marcação dele continua intacta,
 * porque ela não passa por aqui — só os valores passam. E `{{Url}}` dentro de
 * um href continua funcionando, porque `&amp;` é a forma correta de escrever
 * `&` em atributo HTML.
 */
export function aplicarVariaveis(texto: string, vars: Record<string, string>): string {
  let out = texto;
  for (const [nome, valor] of Object.entries(vars)) {
    out = out.split(`{{${nome}}}`).join(escaparHtml(valor ?? ''));
  }
  return out;
}

/** Versão em texto puro, para o cliente que não exibe HTML. */
export function htmlParaTexto(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h1|h2|h3|div)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
