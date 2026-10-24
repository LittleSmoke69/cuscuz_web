/**
 * CSV genérico + leitura da exportação de vendas da Kiwify.
 *
 * Sem dependência e sem `server-only` de propósito: roda no navegador (a tela
 * de audiências lê o arquivo ali e só manda ao servidor as linhas que sobraram
 * dos filtros — um CSV de 5 mil vendas passa fácil do limite de corpo do proxy)
 * e no script de importação.
 */

/** RFC 4180: aspas duplas escapam aspas, vírgula e quebra de linha dentro de campo. */
export function lerCsv(texto: string): string[][] {
  const linhas: string[][] = [];
  let campo = '';
  let linha: string[] = [];
  let entreAspas = false;

  const src = texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto;

  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (entreAspas) {
      if (c === '"') {
        if (src[i + 1] === '"') { campo += '"'; i++; }
        else entreAspas = false;
      } else {
        campo += c;
      }
      continue;
    }
    if (c === '"') entreAspas = true;
    else if (c === ',') { linha.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      linha.push(campo); campo = '';
      if (linha.some((x) => x !== '')) linhas.push(linha);
      linha = [];
    } else campo += c;
  }
  linha.push(campo);
  if (linha.some((x) => x !== '')) linhas.push(linha);
  return linhas;
}

/** Primeira linha vira cabeçalho. Linhas curtas são completadas com ''. */
export function csvParaObjetos(texto: string): Record<string, string>[] {
  const [cab, ...resto] = lerCsv(texto);
  if (!cab) return [];
  const nomes = cab.map((h) => h.trim());
  return resto.map((l) => {
    const o: Record<string, string> = {};
    nomes.forEach((n, i) => { o[n] = (l[i] ?? '').trim(); });
    return o;
  });
}

export type StatusKiwify = 'paid' | 'refused' | 'waiting_payment' | 'refunded' | 'chargedback' | string;

export interface VendaKiwify {
  idVenda: string;
  status: StatusKiwify;
  produto: string;
  nome: string;
  email: string;
  documento: string;
  telefone: string;
  /** ISO 8601, em horário de Brasília (-03:00): a Kiwify exporta sem fuso. */
  criadaEm: string;
  valorCents: number | null;
  pagamento: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function emailOk(v: string): boolean {
  return EMAIL.test(v);
}

/** "23/10/2026 08:06:54" → ISO. Retorna null se não for essa forma. */
export function dataKiwify(bruta: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(bruta.trim());
  if (!m) return null;
  const [, d, mo, a, h = '00', mi = '00', s = '00'] = m;
  return `${a}-${mo}-${d}T${h}:${mi}:${s}-03:00`;
}

function centavos(bruto: string): number | null {
  const n = Number.parseFloat((bruto ?? '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** Reconhece o arquivo pelas colunas que só a exportação da Kiwify tem. */
export function ehExportacaoKiwify(linhas: Record<string, string>[]): boolean {
  const h = linhas[0];
  return Boolean(h && 'ID da venda' in h && 'Email' in h && 'Data de Criação' in h);
}

export function vendasDaKiwify(linhas: Record<string, string>[]): { vendas: VendaKiwify[]; descartadas: number } {
  const vendas: VendaKiwify[] = [];
  let descartadas = 0;
  for (const l of linhas) {
    const email = (l['Email'] ?? '').trim().toLowerCase();
    const criadaEm = dataKiwify(l['Data de Criação'] ?? '');
    if (!emailOk(email) || !criadaEm) { descartadas++; continue; }
    vendas.push({
      idVenda: l['ID da venda'] ?? '',
      status: (l['Status'] ?? '').trim(),
      produto: (l['Produto'] ?? '').trim(),
      nome: (l['Cliente'] ?? '').trim(),
      email,
      documento: (l['CPF / CNPJ'] ?? '').replace(/\D/g, ''),
      telefone: (l['Celular'] ?? '').replace(/\D/g, ''),
      criadaEm,
      valorCents: centavos(l['Preço base do produto'] ?? ''),
      pagamento: (l['Pagamento'] ?? '').trim(),
    });
  }
  return { vendas, descartadas };
}

export interface FiltroVendas {
  status?: string[];
  produtos?: string[];
  /** AAAA-MM-DD, inclusivo, no fuso de Brasília. */
  desde?: string;
  ate?: string;
}

export function filtrarVendas(vendas: VendaKiwify[], f: FiltroVendas): VendaKiwify[] {
  const ini = f.desde ? Date.parse(`${f.desde}T00:00:00-03:00`) : -Infinity;
  const fim = f.ate ? Date.parse(`${f.ate}T23:59:59.999-03:00`) : Infinity;
  return vendas.filter((v) => {
    if (f.status?.length && !f.status.includes(v.status)) return false;
    if (f.produtos?.length && !f.produtos.includes(v.produto)) return false;
    const t = Date.parse(v.criadaEm);
    return t >= ini && t <= fim;
  });
}

/** Uma linha por e-mail, com a venda mais recente como referência. */
export function unicosPorEmail(vendas: VendaKiwify[]): VendaKiwify[] {
  const por = new Map<string, VendaKiwify>();
  for (const v of vendas) {
    const atual = por.get(v.email);
    if (!atual || Date.parse(v.criadaEm) > Date.parse(atual.criadaEm)) por.set(v.email, v);
  }
  return [...por.values()];
}
