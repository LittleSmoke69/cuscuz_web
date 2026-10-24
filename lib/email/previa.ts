import { aplicarVariaveis, htmlParaTexto, montarLayout } from '@/lib/email/layout';
import { resolverTemplate } from '@/lib/email/templates';
import { TEMPLATES_PADRAO } from '@/lib/email/templates-padrao';
import type { Marca } from '@/lib/email/layout';

/**
 * Valores de exemplo para a prévia. Servem a qualquer texto: os de evento
 * (Pedido, Valor…) e os de lista (Nome, Email…). O que o template declarar em
 * `sample_vars` sobrescreve estes.
 */
const EXEMPLO: Record<string, string> = {
  Nome: 'Maria Souza',
  PrimeiroNome: 'Maria',
  Email: 'maria@exemplo.com',
  Telefone: '11999990000',
  Produto: 'Plano Pro',
  Valor: '97,00',
  Pedido: 'PED-1042',
  FormaPagamento: 'Pix',
  LinkCheckout: '#',
  ProximoPagamento: '10/12/2026',
  Evento: 'Pix gerado',
  Motivo: 'Não gostei do produto',
};

export interface EntradaPrevia {
  marca: Marca;
  /** Texto ainda não salvo (assunto + corpo) — tem prioridade sobre `templateKey`. */
  subject?: string;
  bodyHtml?: string;
  useBrandLayout?: boolean;
  /** Template salvo, usado quando não há texto avulso. */
  templateKey?: string;
  productId: string | null;
  /** Marketing mostra o link de descadastro, como no envio real. */
  marketing?: boolean;
}

export interface SaidaPrevia {
  subject: string;
  html: string;
  text: string;
  /** O que a pessoa digitou menciona variáveis sem valor de exemplo. */
  semExemplo: string[];
}

/**
 * Renderiza a prévia pelo MESMO caminho do envio real (`aplicarVariaveis` +
 * `montarLayout`), só que com valores de exemplo e sobre texto que pode ainda
 * não estar salvo. Reimplementar isso no navegador daria uma prévia que
 * concorda consigo mesma e discorda do que o cliente recebe.
 */
export async function renderizarPrevia(e: EntradaPrevia): Promise<SaidaPrevia | null> {
  let subject = e.subject;
  let bodyHtml = e.bodyHtml;
  let layout = e.useBrandLayout ?? true;
  let amostra: Record<string, string> = {};

  if (e.templateKey) {
    const t = await resolverTemplate(e.templateKey, e.productId);
    if (!t && bodyHtml === undefined) return null;
    if (t) {
      subject ??= t.subject;
      bodyHtml ??= t.bodyHtml;
      if (e.useBrandLayout === undefined) layout = t.useBrandLayout;
      amostra = { ...t.sampleVars, ...(TEMPLATES_PADRAO[e.templateKey]?.sample ?? {}) };
    }
  }

  if (subject === undefined || bodyHtml === undefined) return null;

  const vars: Record<string, string> = {
    ...EXEMPLO,
    Url: e.marca.site_url ?? '',
    Marca: e.marca.name,
    Suporte: e.marca.support_email ?? '',
    ...amostra,
  };

  const corpo = aplicarVariaveis(bodyHtml, vars);
  const html = layout
    ? montarLayout(e.marca, corpo, { unsubscribeUrl: e.marketing ? '#' : null })
    : corpo;

  const usadas = new Set(
    [...`${subject}${bodyHtml}`.matchAll(/\{\{\s*([\p{L}\p{N}_]+)\s*\}\}/gu)].map((m) => m[1]!),
  );

  return {
    subject: aplicarVariaveis(subject, vars),
    html,
    text: htmlParaTexto(corpo),
    semExemplo: [...usadas].filter((n) => !(n in vars)),
  };
}
