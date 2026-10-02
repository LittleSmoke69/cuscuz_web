/**
 * Normalização de e-mail para identidade entre produtos.
 *
 * NFKC + trim + lower, e PARA POR AÍ.
 *
 * A tentação é "normalizar melhor": tirar o ponto do Gmail, dobrar +alias.
 * Não faça. Os três produtos indexam a string literal (`profiles.email` é
 * UNIQUE, o GLeads indexa `lower(email)`), então joao.silva@gmail.com e
 * joaosilva@gmail.com são DUAS contas reais, com assinaturas e pagamentos
 * separados. Juntá-las aqui faria "desativar conta" ou "trocar plano" acertar
 * a conta errada — um erro silencioso e caro.
 *
 * Plus-address é uma boa SUGESTÃO de mesclagem para um humano confirmar.
 * Nunca uma regra automática.
 */
export function normalizarEmail(bruto: string): string {
  return bruto.normalize('NFKC').trim().toLowerCase();
}

export function emailValido(valor: string | null | undefined): valor is string {
  if (!valor) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valor.trim());
}
