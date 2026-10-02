/**
 * Catálogo de eventos que podem disparar e-mail.
 *
 * Portado de zapturnomaxweb/lib/services/email-event-campaigns-meta.ts. Os
 * nomes são os canônicos do pipeline Cakto, que é a forma para onde a Kiwify
 * também é normalizada — então uma campanha escrita uma vez vale para os dois
 * gateways, e para os que vierem.
 */

export interface EventoDisparador {
  valor: string;
  rotulo: string;
  explicacao: string;
  /** Eventos que, se acontecerem depois, cancelam o envio pendente. */
  convertePor?: string[];
}

export const EVENTOS: EventoDisparador[] = [
  { valor: 'purchase_approved', rotulo: 'Compra aprovada', explicacao: 'Pagamento confirmado.' },
  { valor: 'subscription_created', rotulo: 'Assinatura criada', explicacao: 'Primeira cobrança de uma assinatura.' },
  { valor: 'subscription_renewed', rotulo: 'Assinatura renovada', explicacao: 'Cobrança recorrente aprovada.' },
  {
    valor: 'subscription_renewal_refused',
    rotulo: 'Renovação recusada',
    explicacao: 'A cobrança da renovação falhou — é a régua de inadimplência.',
    convertePor: ['subscription_renewed', 'purchase_approved'],
  },
  { valor: 'subscription_canceled', rotulo: 'Assinatura cancelada', explicacao: 'O cliente cancelou.' },
  {
    valor: 'purchase_refused',
    rotulo: 'Compra recusada',
    explicacao: 'O pagamento não passou.',
    convertePor: ['purchase_approved'],
  },
  /*
   * Pedido de reembolso ≠ reembolso. Entre um e outro existe uma janela em que
   * o cliente ainda é cliente e a conta continua ativa — é a única chance de
   * entender o que deu errado antes de o dinheiro voltar. Tratar os dois como o
   * mesmo evento perderia essa janela, e foi o que aconteceu: um pedido chegou
   * e nenhum template o reconhecia.
   */
  {
    valor: 'refund_requested',
    rotulo: 'Reembolso solicitado',
    explicacao: 'O cliente pediu o dinheiro de volta e o valor ainda não foi devolvido.',
    convertePor: ['subscription_renewed', 'purchase_approved'],
  },
  { valor: 'refund', rotulo: 'Reembolso', explicacao: 'O valor foi devolvido — momento de reengajar.' },
  { valor: 'chargeback', rotulo: 'Chargeback', explicacao: 'Contestação no cartão.' },
  {
    valor: 'pix_gerado',
    rotulo: 'Pix gerado',
    explicacao: 'O Pix foi emitido e ainda não foi pago.',
    convertePor: ['purchase_approved', 'subscription_created'],
  },
  {
    valor: 'boleto_gerado',
    rotulo: 'Boleto gerado',
    explicacao: 'O boleto foi emitido e ainda não foi pago.',
    convertePor: ['purchase_approved', 'subscription_created'],
  },
  {
    valor: 'checkout_abandonment',
    rotulo: 'Carrinho abandonado',
    explicacao: 'O cliente chegou ao checkout e não concluiu.',
    convertePor: ['purchase_approved', 'subscription_created'],
  },
];

export function rotuloDoEvento(valor: string): string {
  return EVENTOS.find((e) => e.valor === valor)?.rotulo ?? valor;
}

/** Variáveis disponíveis no assunto e no corpo das campanhas. */
export const VARIAVEIS = [
  { nome: '{{Motivo}}', descricao: 'O que o cliente escreveu ao pedir reembolso. Só existe em "Reembolso solicitado".' },
  { nome: 'Nome', descricao: 'Nome completo do cliente' },
  { nome: 'PrimeiroNome', descricao: 'Primeiro nome do cliente' },
  { nome: 'Email', descricao: 'E-mail do cliente' },
  { nome: 'Telefone', descricao: 'Telefone, só dígitos' },
  { nome: 'Produto', descricao: 'Nome da oferta' },
  { nome: 'Valor', descricao: 'Valor do pedido (ex.: 97,00)' },
  { nome: 'Pedido', descricao: 'Identificador do pedido' },
  { nome: 'FormaPagamento', descricao: 'Pix, cartão, boleto…' },
  { nome: 'LinkCheckout', descricao: 'Link para concluir o pagamento' },
  { nome: 'ProximoPagamento', descricao: 'Data da próxima cobrança' },
  { nome: 'Evento', descricao: 'Nome do evento em português' },
  { nome: 'Url', descricao: 'Endereço do produto' },
  { nome: 'Marca', descricao: 'Nome da marca do produto' },
];

/**
 * Atrasos prontos.
 *
 * "Imediato" dispara junto com o webhook; os demais entram na fila e saem no
 * cron. É o que permite montar régua — avisar na hora, lembrar no dia
 * seguinte, insistir em três dias — sem escrever código.
 */
export const ATRASOS = [
  { rotulo: 'Imediato', minutos: 0 },
  { rotulo: '10 minutos depois', minutos: 10 },
  { rotulo: '30 minutos depois', minutos: 30 },
  { rotulo: '1 hora depois', minutos: 60 },
  { rotulo: '3 horas depois', minutos: 180 },
  { rotulo: '1 dia depois', minutos: 1440 },
  { rotulo: '3 dias depois', minutos: 4320 },
  { rotulo: '7 dias depois', minutos: 10080 },
];

export function rotuloDoAtraso(minutos: number): string {
  const p = ATRASOS.find((a) => a.minutos === minutos);
  if (p) return p.rotulo;
  if (minutos < 60) return `${minutos} min depois`;
  if (minutos < 1440) return `${Math.round(minutos / 60)} h depois`;
  return `${Math.round(minutos / 1440)} dias depois`;
}

export const CORPO_PADRAO = `<h1 style="font-size:20px;margin:0 0 12px;">Olá, {{PrimeiroNome}}!</h1>
<p style="font-size:15px;line-height:1.6;margin:0 0 14px;">
  Escreva aqui a mensagem sobre <strong>{{Produto}}</strong>.
</p>
<p style="font-size:14px;line-height:1.6;margin:0 0 14px;">
  Pedido {{Pedido}} · {{Valor}} · {{FormaPagamento}}
</p>
<p style="margin:22px 0;">
  <a href="{{LinkCheckout}}" style="display:inline-block;padding:12px 22px;border-radius:8px;background:#10b981;color:#ffffff;text-decoration:none;font-weight:bold;">
    Concluir pagamento
  </a>
</p>`;
