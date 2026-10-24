/** Tipos e chamadas que a lista, o disparo e a página de audiências dividem. */

export interface Produto { slug: string; name: string }

export interface Audiencia {
  id: string;
  name: string;
  source: string;
  created_at: string;
  membros: number;
  products: Produto | null;
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = (await res.json()) as { ok: boolean; data?: T; error?: string };
  if (!json.ok || json.data === undefined) throw new Error(json.error || 'Falha na requisição');
  return json.data;
}

export const post = <T = Record<string, unknown>>(url: string, corpo: unknown) =>
  api<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });

export const ROTULO_ORIGEM: Record<string, string> = {
  produto: 'Clientes do produto',
  eventos: 'Eventos do sistema',
  contas: 'Contas do produto',
  kiwify_csv: 'CSV da Kiwify',
  csv: 'Arquivo',
  manual: 'E-mails colados',
};

/** AAAA-MM-DD de N dias atrás, no fuso de Brasília. */
export function diasAtras(n: number): string {
  const d = new Date(Date.now() - n * 86_400_000);
  return d.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}

export function dataCurta(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });
}
