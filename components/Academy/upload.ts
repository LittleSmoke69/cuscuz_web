/**
 * Upload do navegador direto para o Storage.
 *
 * XMLHttpRequest, e não `fetch`, por um motivo só: `fetch` não reporta
 * progresso de envio. Numa aula de 600 MB isso é a diferença entre uma barra
 * andando e uma tela parada que o operador vai recarregar no meio — perdendo o
 * upload e deixando o arquivo pela metade no bucket.
 */
export function enviarArquivo(params: {
  url: string;
  arquivo: File;
  aoProgredir?: (pct: number) => void;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', params.url, true);
    xhr.setRequestHeader('content-type', params.arquivo.type || 'application/octet-stream');

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && params.aoProgredir) {
        params.aoProgredir(Math.round((e.loaded / e.total) * 100));
      }
    };

    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(mensagemDoErro(xhr.status, xhr.responseText)));

    xhr.onerror = () => reject(new Error('A conexão caiu durante o envio.'));
    xhr.send(params.arquivo);
  });
}

/** Mesmo teto do bucket e da rota de assinatura. */
export const LIMITE_BYTES = 200 * 1024 * 1024;

/**
 * 413 tem causa específica e conserto específico — vale dizer qual.
 *
 * O limite que estoura primeiro não é o do bucket, é o `FILE_SIZE_LIMIT` do
 * storage-api no .env do Supabase. Sem esta mensagem, o operador conclui que o
 * vídeo "não pode ser enviado" e corta a aula em pedaços.
 */
function mensagemDoErro(status: number, corpo: string): string {
  if (status === 413) {
    return 'O Storage recusou por tamanho. O bucket aceita 200 MB; se o arquivo é menor que isso, quem está cortando é o FILE_SIZE_LIMIT do Supabase (50 MB por padrão).';
  }
  if (status === 400 && /mime/i.test(corpo)) {
    return 'Tipo de arquivo não permitido no bucket academy.';
  }
  /*
   * O Storage confere o prazo da URL assinada quando o arquivo TERMINA de
   * chegar. Com o padrão do self-hosted (60 s), vídeo de 18 MB em conexão
   * comum já vencia — e a tela dizia só "respondeu 400".
   */
  if (/exp/i.test(corpo) && /claim|expired/i.test(corpo)) {
    return 'O link de envio venceu antes de o vídeo terminar de subir. Tente de novo; se persistir, confira UPLOAD_SIGNED_URL_EXPIRATION_TIME no Storage do Supabase.';
  }
  return `O Storage respondeu ${status}${corpo ? `: ${corpo.slice(0, 160)}` : ''}.`;
}

/** Tamanho legível — o operador precisa saber se são 8 MB ou 800. */
export function tamanho(bytes: number | null | undefined): string {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
