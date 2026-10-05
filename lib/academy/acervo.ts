import { supabaseService } from '@/lib/supabase/service';
import { comCache, invalidar } from '@/lib/cache/memoria';

/**
 * Leitura do acervo — a mesma fonte para o painel e para os produtos.
 *
 * A diferença entre as duas visões é só o filtro: o painel vê tudo, inclusive
 * rascunho; o produto vê o que está publicado E marcado para ele. Separar em
 * dois conjuntos de consultas faria a vitrine e a tela de edição divergirem no
 * primeiro campo novo.
 */

export interface MaterialRow {
  id: string;
  module_id: string | null;
  lesson_id: string | null;
  title: string;
  file_path: string;
  mime_type: string | null;
  size_bytes: number | null;
  order_index: number;
  is_published: boolean;
}

export interface AulaRow {
  id: string;
  module_id: string;
  slug: string;
  title: string;
  description: string | null;
  content_kind: 'video_upload' | 'video_url' | 'text';
  video_path: string | null;
  video_url: string | null;
  body_md: string | null;
  thumbnail_path: string | null;
  duration_seconds: number | null;
  order_index: number;
  is_published: boolean;
}

export interface ModuloRow {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  thumbnail_path: string | null;
  order_index: number;
  is_published: boolean;
  /** true = aparece na landing do produto, sem conta. */
  is_public: boolean;
}

const COLUNAS_MODULO =
  'id, slug, title, description, thumbnail_path, order_index, is_published, is_public';
const COLUNAS_AULA =
  'id, module_id, slug, title, description, content_kind, video_path, video_url, body_md, thumbnail_path, duration_seconds, order_index, is_published';
const COLUNAS_MATERIAL =
  'id, module_id, lesson_id, title, file_path, mime_type, size_bytes, order_index, is_published';

async function ler<T>(tabela: string, colunas: string, ordem: string[]): Promise<T[]> {
  let q = supabaseService.from(tabela).select(colunas);
  for (const coluna of ordem) q = q.order(coluna, { ascending: true });
  const { data, error } = await q;
  if (error) throw new Error(`${tabela}: ${error.message}`);
  return (data ?? []) as unknown as T[];
}

/** Mapa aula → produtos marcados NELA (vazio = herda o módulo). */
async function produtosPorAula(): Promise<Map<string, string[]>> {
  const { data, error } = await supabaseService.from('academy_lesson_products').select('lesson_id, product_id');
  if (error) throw new Error(`academy_lesson_products: ${error.message}`);
  const m = new Map<string, string[]>();
  for (const r of (data ?? []) as { lesson_id: string; product_id: string }[]) {
    m.set(r.lesson_id, [...(m.get(r.lesson_id) ?? []), r.product_id]);
  }
  return m;
}

async function produtosPorModulo(): Promise<Map<string, string[]>> {
  const { data, error } = await supabaseService.from('academy_module_products').select('module_id, product_id');
  if (error) throw new Error(`academy_module_products: ${error.message}`);
  const m = new Map<string, string[]>();
  for (const r of (data ?? []) as { module_id: string; product_id: string }[]) {
    m.set(r.module_id, [...(m.get(r.module_id) ?? []), r.product_id]);
  }
  return m;
}

// ─── Visão do painel ────────────────────────────────────────────────────────

export async function acervoCompleto() {
  const [modulos, aulas, materiais, porModulo, porAula, produtos] = await Promise.all([
    ler<ModuloRow>('academy_modules', COLUNAS_MODULO, ['order_index', 'created_at']),
    ler<AulaRow>('academy_lessons', COLUNAS_AULA, ['module_id', 'order_index']),
    ler<MaterialRow>('academy_materials', COLUNAS_MATERIAL, ['order_index']),
    produtosPorModulo(),
    produtosPorAula(),
    supabaseService.from('products').select('id, slug, name').eq('is_active', true).order('sort_order'),
  ]);

  const listaProdutos = ((produtos.data ?? []) as { id: string; slug: string; name: string }[]);
  const slugPorId = new Map(listaProdutos.map((p) => [p.id, p.slug]));
  const slugs = (ids: string[] | undefined) =>
    (ids ?? []).map((id) => slugPorId.get(id)).filter((s): s is string => Boolean(s));

  return {
    produtos: listaProdutos.map((p) => ({ slug: p.slug, name: p.name })),
    modulos: modulos.map((m) => ({
      ...m,
      produtos: slugs(porModulo.get(m.id)),
      aulas: aulas
        .filter((a) => a.module_id === m.id)
        .map((a) => ({
          ...a,
          /* `null` e `[]` dizem coisas diferentes: null é "herda o módulo",
             lista vazia seria "não aparece em lugar nenhum". A tela precisa
             distinguir os dois para não transformar herança em bloqueio. */
          produtos: porAula.has(a.id) ? slugs(porAula.get(a.id)) : null,
          materiais: materiais.filter((x) => x.lesson_id === a.id),
        })),
      materiais: materiais.filter((x) => x.module_id === m.id && !x.lesson_id),
    })),
  };
}

// ─── Visão do produto ───────────────────────────────────────────────────────

/**
 * O que ESTE produto mostra ao aluno.
 *
 * Filtra em memória depois de três consultas, em vez de montar um filtro
 * aninhado no PostgREST: o acervo tem dezenas de linhas, não milhões, e a
 * regra de herança ("aula sem marcação segue o módulo") não existe em SQL sem
 * um NOT EXISTS que o PostgREST não expressa bem.
 */
/**
 * `interno` = tudo que o produto mostra a quem tem conta.
 * `publico` = só os módulos marcados como grátis, para a landing.
 */
export type Recorte = 'interno' | 'publico';

export async function catalogoDoProduto(productId: string, recorte: Recorte = 'interno') {
  /*
   * Cache curto, e ele existe por causa da rota de mídia.
   *
   * Cada clique em "assistir" chama `/midia`, que confere a visibilidade
   * remontando o catálogo inteiro — cinco consultas por vídeo aberto, por
   * aluno. Trinta segundos tiram isso do caminho sem que despublicar uma aula
   * demore a valer: o aluno que já estava com a página aberta perde o acesso
   * na próxima assinatura, não daqui a horas.
   */
  return comCache(`academy:catalogo:${recorte}:${productId}`, 30, () =>
    montarCatalogo(productId, recorte),
  );
}

/** Invalida o catálogo de todos os produtos. Chamado pela edição no painel. */
export function esquecerCatalogos(): void {
  invalidar('academy:catalogo:');
}

async function montarCatalogo(productId: string, recorte: Recorte) {
  const [modulos, aulas, materiais, porModulo, porAula] = await Promise.all([
    ler<ModuloRow>('academy_modules', COLUNAS_MODULO, ['order_index', 'created_at']),
    ler<AulaRow>('academy_lessons', COLUNAS_AULA, ['module_id', 'order_index']),
    ler<MaterialRow>('academy_materials', COLUNAS_MATERIAL, ['order_index']),
    produtosPorModulo(),
    produtosPorAula(),
  ]);

  const visiveis = modulos.filter(
    (m) =>
      m.is_published &&
      (porModulo.get(m.id) ?? []).includes(productId) &&
      (recorte === 'interno' || m.is_public),
  );

  return visiveis
    .map((m) => ({
      id: m.id,
      slug: m.slug,
      title: m.title,
      description: m.description,
      thumbnail_path: m.thumbnail_path,
      order_index: m.order_index,
      is_public: m.is_public,
      materiais: materiais
        .filter((x) => x.module_id === m.id && !x.lesson_id && x.is_published)
        .map(materialPublico),
      aulas: aulas
        .filter((a) => {
          if (a.module_id !== m.id || !a.is_published) return false;
          const marcadas = porAula.get(a.id);
          return marcadas === undefined ? true : marcadas.includes(productId);
        })
        .map((a) => ({
          id: a.id,
          slug: a.slug,
          title: a.title,
          description: a.description,
          content_kind: a.content_kind,
          /* O caminho viaja; o arquivo não. Para assistir, o produto pede uma
             URL assinada em /midia, que confere de novo se a aula é dele. */
          video_path: a.video_path,
          video_url: a.video_url,
          body_md: a.body_md,
          thumbnail_path: a.thumbnail_path,
          duration_seconds: a.duration_seconds,
          order_index: a.order_index,
          materiais: materiais
            .filter((x) => x.lesson_id === a.id && x.is_published)
            .map(materialPublico),
        })),
    }))
    .filter((m) => m.aulas.length > 0 || m.materiais.length > 0);
}

function materialPublico(x: MaterialRow) {
  return {
    id: x.id,
    title: x.title,
    file_path: x.file_path,
    mime_type: x.mime_type,
    size_bytes: x.size_bytes,
  };
}

/**
 * Este caminho de arquivo pertence a algo que o produto pode ver?
 *
 * É o que impede a rota de mídia de virar leitor universal do bucket: sem
 * esta conferência, um produto com a chave pediria a URL assinada de qualquer
 * arquivo — inclusive da aula marcada só para outro sistema.
 */
export async function caminhoLiberadoPara(
  productId: string,
  caminho: string,
  recorte: Recorte = 'interno',
): Promise<boolean> {
  const catalogo = await catalogoDoProduto(productId, recorte);
  for (const m of catalogo) {
    if (m.thumbnail_path === caminho) return true;
    if (m.materiais.some((x) => x.file_path === caminho)) return true;
    for (const a of m.aulas) {
      if (a.video_path === caminho || a.thumbnail_path === caminho) return true;
      if (a.materiais.some((x) => x.file_path === caminho)) return true;
    }
  }
  return false;
}

/** A aula existe e este produto pode vê-la? Usado pelo registro de progresso. */
export async function aulaVisivelPara(productId: string, lessonSlug: string): Promise<string | null> {
  const catalogo = await catalogoDoProduto(productId, 'interno');
  for (const m of catalogo) {
    const aula = m.aulas.find((a) => a.slug === lessonSlug);
    if (aula) return aula.id;
  }
  return null;
}
