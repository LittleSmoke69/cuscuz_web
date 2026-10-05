import { supabaseService } from '@/lib/supabase/service';
import { apagarArquivo } from '@/lib/academy/storage';
import { esquecerCatalogos } from '@/lib/academy/acervo';

/**
 * Escrita do acervo.
 *
 * Duas regras moram aqui, e não nas rotas, porque as duas precisam valer em
 * todo caminho de edição:
 *
 *  - **slug é gerado, não digitado.** É ele que vira URL dentro de cada SaaS;
 *    deixar o operador escrever produziria `Aula 1 (final)` na barra de
 *    endereço de três sistemas ao mesmo tempo.
 *  - **arquivo sai junto com a linha.** Apagar aula sem apagar o vídeo enche o
 *    disco da VPS com conteúdo que ninguém mais consegue nem listar.
 */

function aSlug(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

async function slugLivre(tabela: 'academy_modules' | 'academy_lessons', base: string): Promise<string> {
  const raiz = aSlug(base) || 'aula';
  for (let i = 0; i < 50; i++) {
    const tentativa = i === 0 ? raiz : `${raiz}-${i + 1}`;
    const { data } = await supabaseService.from(tabela).select('id').eq('slug', tentativa).maybeSingle();
    if (!data) return tentativa;
  }
  return `${raiz}-${Date.now()}`;
}

/** Resolve slugs de produto em ids, recusando o que não existe. */
async function idsDosProdutos(slugs: string[]): Promise<string[]> {
  if (slugs.length === 0) return [];
  const { data, error } = await supabaseService.from('products').select('id, slug').in('slug', slugs);
  if (error) throw new Error(`products: ${error.message}`);
  const achados = (data ?? []) as { id: string; slug: string }[];
  const faltando = slugs.filter((s) => !achados.some((p) => p.slug === s));
  if (faltando.length > 0) throw new Error(`Produto desconhecido: ${faltando.join(', ')}`);
  return achados.map((p) => p.id);
}

async function trocarVisibilidade(
  tabela: 'academy_module_products' | 'academy_lesson_products',
  coluna: 'module_id' | 'lesson_id',
  id: string,
  slugs: string[],
) {
  const ids = await idsDosProdutos(slugs);

  // Apaga e regrava: a lista da tela é a verdade inteira, e um diff aqui só
  // adicionaria um caminho a mais para ela sair errada.
  const { error: erroApagar } = await supabaseService.from(tabela).delete().eq(coluna, id);
  if (erroApagar) throw new Error(`${tabela}: ${erroApagar.message}`);

  if (ids.length === 0) return;
  const { error } = await supabaseService
    .from(tabela)
    .insert(ids.map((product_id) => ({ [coluna]: id, product_id })));
  if (error) throw new Error(`${tabela}: ${error.message}`);
}

// ─── Módulos ────────────────────────────────────────────────────────────────

export async function criarModulo(params: {
  title: string;
  description?: string | null;
  /** Slugs dos SaaS onde ele aparece. O módulo nasce já marcado. */
  produtos?: string[];
}) {
  const slug = await slugLivre('academy_modules', params.title);

  /*
   * Os produtos são resolvidos ANTES do insert.
   *
   * Um slug errado aqui falha sem ter criado nada; na ordem inversa, o módulo
   * ficaria no banco sem sistema nenhum — invisível em todo lugar — e o
   * operador teria que descobrir sozinho que precisa marcar de novo.
   */
  const produtoIds = params.produtos?.length ? await idsDosProdutos(params.produtos) : [];

  const { data, error } = await supabaseService
    .from('academy_modules')
    .insert({ title: params.title.trim(), slug, description: params.description ?? null })
    .select('id, slug')
    .single();

  if (error || !data) throw new Error(`Falha ao criar o módulo: ${error?.message ?? 'sem retorno'}`);
  const criado = data as { id: string; slug: string };

  if (produtoIds.length > 0) {
    const { error: erroVisibilidade } = await supabaseService
      .from('academy_module_products')
      .insert(produtoIds.map((product_id) => ({ module_id: criado.id, product_id })));
    if (erroVisibilidade) throw new Error(`academy_module_products: ${erroVisibilidade.message}`);
  }

  esquecerCatalogos();
  return criado;
}

export interface CamposModulo {
  title?: string;
  description?: string | null;
  thumbnail_path?: string | null;
  is_published?: boolean;
  /** true = o módulo aparece na landing do produto, sem conta. */
  is_public?: boolean;
  produtos?: string[];
}

export async function atualizarModulo(id: string, campos: CamposModulo) {
  const { produtos, ...colunas } = campos;

  if (colunas.thumbnail_path !== undefined) {
    // Capa trocada ou removida: a antiga sai do disco, como o vídeo da aula.
    const { data } = await supabaseService.from('academy_modules').select('thumbnail_path').eq('id', id).maybeSingle();
    const anterior = (data as { thumbnail_path: string | null } | null)?.thumbnail_path;
    if (anterior && anterior !== colunas.thumbnail_path) await apagarArquivo(anterior);
  }

  if (Object.keys(colunas).length > 0) {
    const { error } = await supabaseService
      .from('academy_modules')
      .update({ ...colunas, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(`Falha ao salvar o módulo: ${error.message}`);
  }

  if (produtos) await trocarVisibilidade('academy_module_products', 'module_id', id, produtos);
  esquecerCatalogos();
  return { id };
}

export async function apagarModulo(id: string) {
  // Os arquivos primeiro: depois do DELETE, o CASCADE já levou as linhas que
  // diziam quais eram.
  const [{ data: modulo }, { data: aulas }, { data: materiais }] = await Promise.all([
    supabaseService.from('academy_modules').select('thumbnail_path').eq('id', id).maybeSingle(),
    supabaseService.from('academy_lessons').select('video_path, thumbnail_path').eq('module_id', id),
    supabaseService.from('academy_materials').select('file_path, lesson_id, module_id').eq('module_id', id),
  ]);

  const caminhos = [
    (modulo as { thumbnail_path: string | null } | null)?.thumbnail_path,
    ...((aulas ?? []) as { video_path: string | null; thumbnail_path: string | null }[]).flatMap((a) => [
      a.video_path,
      a.thumbnail_path,
    ]),
    ...((materiais ?? []) as { file_path: string }[]).map((m) => m.file_path),
  ];

  for (const c of caminhos) await apagarArquivo(c);

  const { error } = await supabaseService.from('academy_modules').delete().eq('id', id);
  if (error) throw new Error(`Falha ao apagar o módulo: ${error.message}`);
  esquecerCatalogos();
}

// ─── Aulas ──────────────────────────────────────────────────────────────────

export async function criarAula(params: {
  module_id: string;
  title: string;
  content_kind?: 'video_upload' | 'video_url' | 'text';
  video_path?: string | null;
  video_url?: string | null;
  body_md?: string | null;
}) {
  const slug = await slugLivre('academy_lessons', params.title);
  const kind = params.content_kind ?? 'text';

  /*
   * Aula nasce com conteúdo, nem que seja um rascunho de texto.
   *
   * O CHECK da tabela exige coerência entre `content_kind` e a coluna
   * preenchida, e criar "vídeo sem vídeo" estouraria com erro de constraint na
   * cara do operador. Nasce como texto e vira vídeo quando o upload termina.
   */
  const conteudo =
    kind === 'video_upload' && params.video_path
      ? { content_kind: kind, video_path: params.video_path }
      : kind === 'video_url' && params.video_url
        ? { content_kind: kind, video_url: params.video_url }
        : { content_kind: 'text' as const, body_md: params.body_md ?? '' };

  const { data, error } = await supabaseService
    .from('academy_lessons')
    .insert({ module_id: params.module_id, title: params.title.trim(), slug, ...conteudo })
    .select('id, slug')
    .single();

  if (error || !data) throw new Error(`Falha ao criar a aula: ${error?.message ?? 'sem retorno'}`);
  esquecerCatalogos();
  return data as { id: string; slug: string };
}

export interface CamposAula {
  title?: string;
  description?: string | null;
  content_kind?: 'video_upload' | 'video_url' | 'text';
  video_path?: string | null;
  video_url?: string | null;
  body_md?: string | null;
  thumbnail_path?: string | null;
  duration_seconds?: number | null;
  is_published?: boolean;
  /** `null` devolve a aula à herança do módulo; lista vazia a esconde de todos. */
  produtos?: string[] | null;
}

export async function atualizarAula(id: string, campos: CamposAula) {
  const { produtos, ...colunas } = campos;

  if (colunas.video_path !== undefined) {
    // Troca de vídeo: o antigo sai do disco, senão cada regravação de aula
    // deixa um arquivo de centenas de MB que nada referencia.
    const { data } = await supabaseService.from('academy_lessons').select('video_path').eq('id', id).maybeSingle();
    const anterior = (data as { video_path: string | null } | null)?.video_path;
    if (anterior && anterior !== colunas.video_path) await apagarArquivo(anterior);
  }

  if (colunas.thumbnail_path !== undefined) {
    const { data } = await supabaseService.from('academy_lessons').select('thumbnail_path').eq('id', id).maybeSingle();
    const anterior = (data as { thumbnail_path: string | null } | null)?.thumbnail_path;
    if (anterior && anterior !== colunas.thumbnail_path) await apagarArquivo(anterior);
  }

  if (Object.keys(colunas).length > 0) {
    const { error } = await supabaseService
      .from('academy_lessons')
      .update({ ...colunas, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(`Falha ao salvar a aula: ${error.message}`);
  }

  if (produtos === null) {
    const { error } = await supabaseService.from('academy_lesson_products').delete().eq('lesson_id', id);
    if (error) throw new Error(`academy_lesson_products: ${error.message}`);
  } else if (produtos) {
    await trocarVisibilidade('academy_lesson_products', 'lesson_id', id, produtos);
  }

  esquecerCatalogos();
  return { id };
}

export async function apagarAula(id: string) {
  const [{ data: aula }, { data: materiais }] = await Promise.all([
    supabaseService.from('academy_lessons').select('video_path, thumbnail_path').eq('id', id).maybeSingle(),
    supabaseService.from('academy_materials').select('file_path').eq('lesson_id', id),
  ]);

  const a = aula as { video_path: string | null; thumbnail_path: string | null } | null;
  for (const c of [a?.video_path, a?.thumbnail_path, ...((materiais ?? []) as { file_path: string }[]).map((m) => m.file_path)]) {
    await apagarArquivo(c);
  }

  const { error } = await supabaseService.from('academy_lessons').delete().eq('id', id);
  if (error) throw new Error(`Falha ao apagar a aula: ${error.message}`);
  esquecerCatalogos();
}

// ─── Ordem ──────────────────────────────────────────────────────────────────

export async function reordenar(tabela: 'academy_modules' | 'academy_lessons', ids: string[]) {
  for (let i = 0; i < ids.length; i++) {
    const { error } = await supabaseService.from(tabela).update({ order_index: i }).eq('id', ids[i]!);
    if (error) throw new Error(`Falha ao reordenar: ${error.message}`);
  }
  esquecerCatalogos();
}

// ─── Material de apoio ──────────────────────────────────────────────────────

export async function adicionarMaterial(params: {
  module_id?: string | null;
  lesson_id?: string | null;
  title: string;
  file_path: string;
  mime_type?: string | null;
  size_bytes?: number | null;
}) {
  const { data, error } = await supabaseService
    .from('academy_materials')
    .insert({
      module_id: params.module_id ?? null,
      lesson_id: params.lesson_id ?? null,
      title: params.title.trim(),
      file_path: params.file_path,
      mime_type: params.mime_type ?? null,
      size_bytes: params.size_bytes ?? null,
    })
    .select('id')
    .single();

  if (error || !data) throw new Error(`Falha ao anexar: ${error?.message ?? 'sem retorno'}`);
  esquecerCatalogos();
  return data as { id: string };
}

export async function apagarMaterial(id: string) {
  const { data } = await supabaseService.from('academy_materials').select('file_path').eq('id', id).maybeSingle();
  await apagarArquivo((data as { file_path: string } | null)?.file_path);

  const { error } = await supabaseService.from('academy_materials').delete().eq('id', id);
  if (error) throw new Error(`Falha ao apagar o material: ${error.message}`);
  esquecerCatalogos();
}
