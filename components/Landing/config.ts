/**
 * Dados de contato da landing — troque aqui e vale para a página inteira.
 * whatsapp: só números, com DDI 55 + DDD (ex.: 5583999999999)
 */
export const CONTATO = {
  whatsapp: '5500000000000',
  instagram: 'https://www.instagram.com/cuscuzcommarketing/',
  email: 'contato@cuscuzcommarketing.com.br',
};

/**
 * Dados legais da empresa — usados no rodapé, na Política de Privacidade e
 * nos Termos de Uso. Fonte: cartão CNPJ (Receita Federal).
 */
export const EMPRESA = {
  razaoSocial: 'Cuscuz Com Marketing LTDA',
  nomeFantasia: 'Cuscuz Com Marketing',
  cnpj: '31.022.413/0001-09',
  naturezaJuridica: 'Sociedade Empresária Limitada',
  porte: 'Microempresa (ME)',
  regimeTributario: 'Optante pelo Simples Nacional',
  capitalSocial: 'R$ 25.000,00',
  tipo: 'Matriz',
  fundacao: '25/07/2018',
  cnae: '73.19-0-02 — Promoção de vendas e publicidade',
  endereco: {
    logradouro: 'Rua Propria, 413',
    bairro: 'Centro',
    cidade: 'Aracaju',
    uf: 'SE',
    cep: '49010-020',
  },
};

export const ENDERECO_COMPLETO = `${EMPRESA.endereco.logradouro}, ${EMPRESA.endereco.bairro}, ${EMPRESA.endereco.cidade}/${EMPRESA.endereco.uf}, CEP ${EMPRESA.endereco.cep.replace('-', '‑')}`; // espaço e hífen inquebráveis: o CEP não quebra de linha

/**
 * Telefone do rodapé no formato +55 (79) 99999-9999, a partir de CONTATO.whatsapp.
 * Fica oculto enquanto o número for o provisório (só zeros).
 */
export const telefoneFormatado = (() => {
  const m = CONTATO.whatsapp.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  if (!m || /^0+$/.test(CONTATO.whatsapp.slice(2))) return null;
  return `+55 (${m[1]}) ${m[2]}-${m[3]}`;
})();

/** Mensagem padrão dos botões "Solicitar orçamento". */
export const MSG_ORCAMENTO = 'Olá, Cuscuz! Vim pelo site e quero solicitar um orçamento.';

export const waLink = (msg?: string) =>
  `https://wa.me/${CONTATO.whatsapp}${msg ? `?text=${encodeURIComponent(msg)}` : ''}`;

/** Serviços — usados no menu, na seção de serviços e no formulário. */
export const SERVICOS_MENU = [
  { id: 'svc-trafego', nome: 'Tráfego Pago' },
  { id: 'svc-social', nome: 'Social Media' },
  { id: 'svc-sites', nome: 'Sites & Landing Pages' },
  { id: 'svc-sistemas', nome: 'Sistemas sob demanda' },
  { id: 'svc-identidade', nome: 'Identidade & Criativos' },
  { id: 'svc-automacao', nome: 'Automação & CRM' },
];
