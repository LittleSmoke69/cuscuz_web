import { supabaseService } from '@/lib/supabase/service';
import { getOptionalSecret } from '@/lib/config/secrets';

/**
 * Arquivos da Academy no Storage do Cuscuz.
 *
 * O bucket é privado e nada aqui devolve URL pública. O acesso sai sempre por
 * URL assinada de vida curta, emitida depois de alguém conferir que aquele
 * aluno, naquele produto, pode ver aquela aula — uma aula é conteúdo de quem
 * comprou, e um link eterno vazado num grupo de WhatsApp entrega o curso
 * inteiro.
 *
 * O upload NÃO passa pelo servidor do Cuscuz. O painel pede uma URL de upload
 * assinada e o navegador manda o arquivo direto para o Storage. Um vídeo de
 * 800 MB atravessando uma rota do Next significaria segurar o arquivo em
 * memória do container e ainda esbarrar no limite de corpo do proxy — que
 * devolve 413 antes de a aplicação ver a requisição.
 */

export const BUCKET = 'academy';

/**
 * Teto por arquivo: 200 MB.
 *
 * O bucket já recusa acima disso, mas a recusa do Storage chega como 413
 * DEPOIS de o navegador mandar o arquivo inteiro — dez minutos de upload para
 * descobrir que não cabia. Conferir aqui, antes de assinar, é o que transforma
 * isso numa mensagem imediata.
 */
export const LIMITE_BYTES = 200 * 1024 * 1024;

/**
 * Troca a origem da URL assinada por um domínio da casa, quando houver.
 *
 * A URL assinada carrega o endereço do Supabase e aparece no devtools de quem
 * assiste. Isso NÃO é vazamento de credencial — o token vale um arquivo só e
 * expira —, mas é a infraestrutura à mostra. Com `ACADEMY_MEDIA_BASE`
 * apontando para um vhost que faz proxy do storage, o aluno só vê o domínio da
 * agência. Sem a chave, nada muda.
 *
 * O caminho e a querystring são preservados inteiros: o token viaja na query e
 * reescrever o host não invalida a assinatura, que é do OBJETO, não da URL.
 */
function comDominioProprio(url: string): string {
  const base = getOptionalSecret('ACADEMY_MEDIA_BASE')?.trim().replace(/\/+$/, '');
  if (!base) return url;
  try {
    const original = new URL(url);
    return `${base}${original.pathname}${original.search}`;
  } catch {
    return url;
  }
}

/**
 * Expiração das URLs de leitura: 2 horas.
 *
 * A URL assinada é copiável do devtools — é assim que todo player funciona, e
 * nenhum teto de tempo muda isso. O que o prazo decide é por quanto tempo o
 * link copiado continua valendo em outra máquina. Duas horas cobrem qualquer
 * aula com folga e deixam o link vazado morto no mesmo turno.
 *
 * O player repede a URL quando o vídeo falha, então uma pausa longa não
 * quebra a sessão de quem está assistindo de verdade.
 */
export const SEGUNDOS_DE_LEITURA = 2 * 60 * 60;

/**
 * Nome de arquivo seguro para compor o caminho.
 *
 * O Storage aceita quase tudo no path, e é justamente isso que transforma
 * "Aula 01 – Introdução (final).mp4" num caminho que o navegador reescreve e
 * a URL assinada deixa de casar. Acento, espaço e barra saem aqui.
 */
export function nomeSeguro(nome: string): string {
  const semAcento = nome.normalize('NFD').replace(/[̀-ͯ]/g, '');
  const base = semAcento.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '');
  return base.slice(0, 120) || 'arquivo';
}

/** `aulas/<id>/<carimbo>-<nome>` — o id na frente mantém tudo de uma aula junto. */
export function caminhoDe(pasta: 'aulas' | 'modulos' | 'materiais', dono: string, nome: string): string {
  return `${pasta}/${dono}/${Date.now()}-${nomeSeguro(nome)}`;
}

export async function urlDeUpload(caminho: string): Promise<{ url: string; caminho: string }> {
  const { data, error } = await supabaseService.storage
    .from(BUCKET)
    .createSignedUploadUrl(caminho, { upsert: true });

  if (error || !data) throw new Error(`Falha ao abrir o upload: ${error?.message ?? 'sem retorno'}`);
  return { url: comDominioProprio(data.signedUrl), caminho: data.path };
}

export async function urlDeLeitura(
  caminho: string,
  segundos = SEGUNDOS_DE_LEITURA,
): Promise<string> {
  const { data, error } = await supabaseService.storage
    .from(BUCKET)
    .createSignedUrl(caminho, segundos);

  if (error || !data) throw new Error(`Falha ao assinar o arquivo: ${error?.message ?? 'sem retorno'}`);
  return comDominioProprio(data.signedUrl);
}

/**
 * Apaga o arquivo e NÃO estoura se ele não existir.
 *
 * Quem chama está apagando a aula; falhar aqui deixaria a linha no banco e o
 * operador sem entender por quê. Arquivo órfão custa disco, linha órfã custa
 * confiança na tela.
 */
export async function apagarArquivo(caminho: string | null | undefined): Promise<void> {
  if (!caminho) return;
  const { error } = await supabaseService.storage.from(BUCKET).remove([caminho]);
  if (error) console.error(`[academy] falha ao apagar ${caminho}: ${error.message}`);
}
