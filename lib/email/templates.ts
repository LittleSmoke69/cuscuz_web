import { supabaseService } from '@/lib/supabase/service';
import { TEMPLATES_PADRAO, type TemplatePadrao } from '@/lib/email/templates-padrao';
import { aplicarVariaveis, htmlParaTexto, montarLayout, type Marca } from '@/lib/email/layout';

/**
 * Resolução de template, com herança.
 *
 * Cada SaaS tem o conjunto COMPLETO de templates, independente (0012). Os
 * textos falam de marcas diferentes, com tom e assinatura diferentes, então
 * herdar do ZapTurboMax e sobrescrever um a um seria trabalho repetido — e
 * esconderia qual produto está com qual texto.
 *
 * A busca ainda tem dois degraus, e o segundo importa:
 *
 *   1. linha do produto     — o normal
 *   2. constante no código  — reserva em TEMPO DE RENDERIZAÇÃO
 *
 * O passo 2 impede um estrago comum: se alguém salvar um corpo vazio no painel
 * ou a linha sumir, o envio degrada para o texto padrão em vez de quebrar. Sem
 * ele, um salvar em branco derrubaria a recuperação de senha de um produto
 * inteiro e a única saída seria SQL.
 */

export interface TemplateResolvido {
  key: string;
  name: string;
  subject: string;
  bodyHtml: string;
  variables: string[];
  useBrandLayout: boolean;
  enabled: boolean;
  toggleable: boolean;
  origem: 'produto' | 'padrao' | 'codigo';
  sampleVars: Record<string, string>;
}

interface LinhaTemplate {
  id: string;
  product_id: string | null;
  key: string;
  name: string;
  variables: string[] | null;
  subject: string;
  body_html: string;
  use_brand_layout: boolean;
  enabled: boolean;
  toggleable: boolean;
  sample_vars: Record<string, string> | null;
  /*
   * Gatilho e eventos vêm da LINHA, não só do catálogo do código. Template
   * criado por migration (`refund_requested`) não existe no catálogo, e sem
   * estas duas colunas a tela não teria como dizer quando ele dispara.
   */
  trigger_desc: string | null;
  events: string[] | null;
}

const COLUNAS =
  'id, product_id, key, name, variables, subject, body_html, use_brand_layout, enabled, toggleable, sample_vars, trigger_desc, events';

function doCodigo(key: string): TemplateResolvido | null {
  const d: TemplatePadrao | undefined = TEMPLATES_PADRAO[key];
  if (!d) return null;
  return {
    key: d.key,
    name: d.name,
    subject: d.subject,
    bodyHtml: d.body,
    variables: d.variables,
    useBrandLayout: true,
    enabled: true,
    toggleable: d.toggleable,
    origem: 'codigo',
    sampleVars: d.sample,
  };
}

/** Corpo vazio é tratado como ausente: salvar em branco não pode virar e-mail em branco. */
function utilizavel(l: LinhaTemplate): boolean {
  return Boolean(l.subject?.trim() && l.body_html?.trim());
}

export async function resolverTemplate(
  key: string,
  productId: string | null,
): Promise<TemplateResolvido | null> {
  const { data } = await supabaseService
    .from('email_templates')
    .select(COLUNAS)
    .eq('key', key)
    .or(productId ? `product_id.eq.${productId},product_id.is.null` : 'product_id.is.null');

  const linhas = (data ?? []) as unknown as LinhaTemplate[];
  const doProduto = linhas.find((l) => l.product_id === productId && utilizavel(l));
  const padrao = linhas.find((l) => l.product_id === null && utilizavel(l));
  const escolhida = doProduto ?? padrao;

  if (!escolhida) return doCodigo(key);

  return {
    key: escolhida.key,
    name: escolhida.name,
    subject: escolhida.subject,
    bodyHtml: escolhida.body_html,
    variables: escolhida.variables ?? [],
    useBrandLayout: escolhida.use_brand_layout,
    // `password_reset` ignora `enabled`: desligá-lo trancaria o cliente fora
    // da conta sem nenhum outro caminho de recuperação.
    enabled: escolhida.toggleable ? escolhida.enabled : true,
    toggleable: escolhida.toggleable,
    origem: doProduto ? 'produto' : 'padrao',
    sampleVars: escolhida.sample_vars ?? {},
  };
}

export interface EmailRenderizado {
  subject: string;
  html: string;
  text: string;
  enabled: boolean;
  origem: TemplateResolvido['origem'];
}

export async function renderizarTemplate(params: {
  key: string;
  productId: string | null;
  marca: Marca;
  vars: Record<string, string>;
  unsubscribeUrl?: string | null;
}): Promise<EmailRenderizado | null> {
  const t = await resolverTemplate(params.key, params.productId);
  if (!t) return null;

  // Variáveis da marca ficam sempre disponíveis, sem o chamador precisar
  // passá-las — é o que permite o mesmo texto servir a produtos diferentes.
  const vars: Record<string, string> = {
    Url: params.marca.site_url ?? '',
    Marca: params.marca.name,
    Suporte: params.marca.support_email ?? '',
    ...params.vars,
  };

  const corpo = aplicarVariaveis(t.bodyHtml, vars);
  const html = t.useBrandLayout
    ? montarLayout(params.marca, corpo, { unsubscribeUrl: params.unsubscribeUrl ?? null })
    : corpo;

  return {
    subject: aplicarVariaveis(t.subject, vars),
    html,
    text: htmlParaTexto(corpo),
    enabled: t.enabled,
    origem: t.origem,
  };
}

/** Catálogo para a tela: o que existe, de onde vem e o que ainda não foi personalizado. */
export async function listarTemplates(productId: string | null) {
  const { data } = await supabaseService
    .from('email_templates')
    .select(COLUNAS)
    .or(productId ? `product_id.eq.${productId},product_id.is.null` : 'product_id.is.null')
    .order('key');

  const linhas = (data ?? []) as unknown as LinhaTemplate[];
  const chaves = new Set([...Object.keys(TEMPLATES_PADRAO), ...linhas.map((l) => l.key)]);

  return [...chaves].sort().map((key) => {
    // Filtra por CHAVE também. Sem isso `doProduto` era a primeira linha
    // qualquer do produto, e a coluna "origem" dizia "padrão" para templates
    // que o produto tem próprios — a tela afirmava que editar ali não mudaria
    // nada, justamente onde mudaria.
    const doProduto = linhas.find((l) => l.product_id === productId && l.key === key);
    const padrao = linhas.find((l) => l.product_id === null && l.key === key);
    const escolhida = doProduto ?? padrao;
    const def = TEMPLATES_PADRAO[key];

    return {
      key,
      id: escolhida?.id ?? null,
      name: escolhida?.name ?? def?.name ?? key,
      subject: escolhida?.subject ?? def?.subject ?? '',
      enabled: escolhida ? escolhida.enabled : true,
      toggleable: escolhida?.toggleable ?? def?.toggleable ?? true,
      variables: escolhida?.variables ?? def?.variables ?? [],
      // A linha vem primeiro: template criado por migration não existe no
      // catálogo do código, e sem isto ficaria sem explicação de gatilho na
      // tela — que é justamente a coluna que diz quando ele dispara.
      trigger: escolhida?.trigger_desc ?? def?.trigger ?? null,
      events: escolhida?.events ?? def?.events ?? [],
      origem: doProduto ? 'produto' : escolhida ? 'padrao' : 'codigo',
      personalizavel: true,
    };
  });
}
