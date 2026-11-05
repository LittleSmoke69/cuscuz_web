'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Check,
  FileText,
  Film,
  GraduationCap,
  Link2,
  Paperclip,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  shellInput,
  shellLabel,
  shellPanel,
  shellPrimaryButton,
  shellSecondaryButton,
} from '@/lib/shellStyles';
import { enviarArquivo, LIMITE_BYTES, tamanho } from '@/components/Academy/upload';
import { Aviso, Esqueleto, GradeNumeros, Modal, PageHeader, Pill, Segmentado, Vazio } from '@/components/ui/painel';

/**
 * Gestão do acervo — uma tela só.
 *
 * A Academy do ZapTurboMax tem nove rotas de admin (lista de módulos, novo
 * módulo, editar módulo, lista de aulas, nova aula, editar aula, assets,
 * analytics…). Para quem publica aula, isso é navegar seis vezes para trocar
 * um título. Aqui módulo e aula editam no lugar, e a única pergunta que não
 * existia lá — "em quais SaaS isto aparece" — fica visível em cada linha.
 */

type Kind = 'video_upload' | 'video_url' | 'text';

interface Material {
  id: string;
  title: string;
  file_path: string;
  mime_type: string | null;
  size_bytes: number | null;
}

interface Aula {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  content_kind: Kind;
  video_path: string | null;
  video_url: string | null;
  body_md: string | null;
  thumbnail_path: string | null;
  duration_seconds: number | null;
  is_published: boolean;
  /** `null` = herda o módulo. */
  produtos: string[] | null;
  materiais: Material[];
}

interface Modulo {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  thumbnail_path: string | null;
  is_published: boolean;
  /** true = também aparece na landing do produto, sem conta. */
  is_public: boolean;
  produtos: string[];
  aulas: Aula[];
  materiais: Material[];
}

interface Produto {
  slug: string;
  name: string;
}

const ROTULO_KIND: Record<Kind, string> = {
  video_upload: 'vídeo hospedado',
  video_url: 'vídeo por link',
  text: 'texto',
};

/**
 * Produtos como caixas de marcar, com o check visível.
 *
 * Eram pílulas coloridas que pareciam etiquetas de status — ninguém
 * desconfiava que clicar nelas tirava o módulo do produto.
 */
function EscolhaProdutos({
  produtos,
  marcados,
  onAlternar,
  disabled = false,
  tamanho = 'md',
}: {
  produtos: Produto[];
  marcados: string[];
  onAlternar: (slug: string) => void;
  disabled?: boolean;
  tamanho?: 'sm' | 'md';
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {produtos.map((p) => {
        const on = marcados.includes(p.slug);
        return (
          <button
            key={p.slug}
            type="button"
            role="checkbox"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onAlternar(p.slug)}
            title={on ? `Aparece no ${p.name} — clique para tirar` : `Não aparece no ${p.name} — clique para incluir`}
            className={`inline-flex items-center gap-1.5 rounded-lg border transition disabled:opacity-50 ${
              tamanho === 'sm' ? 'px-2 py-1 text-[12.5px]' : 'px-3 py-1.5 text-[13px]'
            } ${
              on
                ? 'border-cz-accent/60 bg-[var(--cz-accent-bg)] font-medium text-foreground'
                : 'border-dashed border-[var(--input-border)] text-muted hover:text-foreground'
            }`}
          >
            <span
              aria-hidden
              className={`flex h-3.5 w-3.5 items-center justify-center rounded-[4px] border ${
                on ? 'border-cz-accent-dark bg-cz-accent text-[#030d24]' : 'border-[var(--input-border)]'
              }`}
            >
              {on && <Check size={10} strokeWidth={3.5} />}
            </span>
            {p.name}
          </button>
        );
      })}
    </div>
  );
}

export default function AcademyView() {
  const [modulos, setModulos] = useState<Modulo[] | null>(null);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  /** `id` é a ação que falhou: é o que permite mostrar o erro ONDE ele aconteceu. */
  const [erro, setErro] = useState<{ id: string; msg: string } | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [progresso, setProgresso] = useState<{ id: string; pct: number } | null>(null);
  const [novoModulo, setNovoModulo] = useState('');
  const [novoProdutos, setNovoProdutos] = useState<string[]>([]);
  const [criandoModulo, setCriandoModulo] = useState(false);
  /** Módulo cujo campo de título deve receber o cursor ao abrir. */
  const [focarTitulo, setFocarTitulo] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const res = await fetch('/api/admin/academy');
    const json = (await res.json()) as {
      ok: boolean;
      data?: { modulos: Modulo[]; produtos: Produto[] };
      error?: string;
    };
    if (!json.ok || !json.data) {
      setErro({ id: 'acervo', msg: json.error || 'Não foi possível carregar o acervo' });
      return;
    }
    setModulos(json.data.modulos);
    setProdutos(json.data.produtos);
    setErro(null);
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function chamar(url: string, metodo: string, corpo?: unknown): Promise<unknown> {
    const res = await fetch(url, {
      method: metodo,
      credentials: 'include',
      ...(corpo ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) } : {}),
    });

    /*
     * A resposta pode não ser JSON.
     *
     * Sessão vencida, proxy recusando o método, erro de gateway — tudo isso
     * volta como HTML, e `res.json()` estourava com "Unexpected token '<'".
     * O operador lia isso (quando lia) e não tinha como saber que o problema
     * era a sessão. Agora o status entra na mensagem.
     */
    type Envelope = { ok?: boolean; data?: unknown; error?: string };
    const texto = await res.text();
    let json: Envelope | null = null;
    try {
      json = JSON.parse(texto) as Envelope;
    } catch {
      throw new Error(
        res.status === 401
          ? 'Sua sessão expirou. Entre de novo e repita a ação.'
          : `O servidor respondeu ${res.status} sem detalhe.`,
      );
    }

    if (!json?.ok) {
      throw new Error(json?.error || `O servidor respondeu ${res.status}.`);
    }
    return json.data;
  }

  async function agir(id: string, fn: () => Promise<void>) {
    setOcupado(id);
    setErro(null);
    try {
      await fn();
    } catch (e) {
      // Também no console: quando a mensagem na tela não basta, o rastro
      // completo (rota, status, pilha) é o que responde "falhou onde?".
      console.error(`[academy] ação "${id}" falhou:`, e);
      setErro({ id, msg: e instanceof Error ? e.message : 'Falha na operação' });
    } finally {
      /*
       * Recarrega SEMPRE, inclusive depois de falhar.
       *
       * O fluxo tem três passos (cria a aula, sobe o vídeo, liga os dois) e
       * falhar no segundo deixava a aula já criada fora da tela: o módulo
       * continuava dizendo "0 aulas" e a impressão era de que nada acontecera.
       * Mostrar o que de fato entrou é o que permite consertar em vez de
       * repetir tudo.
       */
      await carregar();
      setOcupado(null);
      setProgresso(null);
    }
  }

  /**
   * Sobe um arquivo e devolve o caminho no bucket.
   *
   * Três passos: o servidor assina, o navegador envia direto ao Storage, e só
   * então o caminho é gravado na aula. Gravar antes deixaria aula apontando
   * para arquivo que não chegou.
   */
  async function subir(
    escopo: 'aulas' | 'modulos' | 'materiais',
    dono: string,
    arquivo: File,
    /** Onde a barra de progresso aparece; a aula recém-criada ainda não tem linha na tela. */
    chaveProgresso = dono,
  ): Promise<string> {
    // Recusa local antes de qualquer ida ao servidor: descobrir que não cabia
    // depois de dez minutos de upload é o pior jeito de saber.
    if (arquivo.size > LIMITE_BYTES) {
      throw new Error(
        `"${arquivo.name}" tem ${tamanho(arquivo.size)} e o limite é 200 MB. Comprima o vídeo antes de subir.`,
      );
    }

    const { url, caminho } = (await chamar('/api/admin/academy/upload', 'POST', {
      escopo,
      dono,
      nome: arquivo.name,
      tamanho: arquivo.size,
    })) as { url: string; caminho: string };

    await enviarArquivo({
      url,
      arquivo,
      aoProgredir: (pct) => setProgresso({ id: chaveProgresso, pct }),
    });

    return caminho;
  }

  const cabecalho = (
    <PageHeader
      titulo="Academy"
      descricao="Os cursos e aulas que aparecem dentro dos SaaS. Um acervo só: cada módulo diz em quais produtos é exibido."
      acoes={
        <button type="button" onClick={() => setCriandoModulo(true)} className={shellPrimaryButton}>
          <Plus size={15} aria-hidden /> Novo módulo
        </button>
      }
      ajuda={{
        id: 'academy',
        passos: [
          { titulo: 'Crie um módulo', texto: 'É o capítulo do curso. Ao criar, marque em quais produtos ele aparece.' },
          { titulo: 'Adicione aulas', texto: 'Cada aula é um vídeo enviado, um link (YouTube, Vimeo…) ou um texto. Materiais em anexo são opcionais.' },
          {
            titulo: 'Publique os dois',
            texto: 'Módulo e aula têm publicação separada. O aluno só vê a aula publicada dentro de um módulo publicado.',
          },
          {
            titulo: 'Grátis é vitrine',
            texto: 'Marcar como grátis mostra o módulo também na página pública do produto, para quem ainda não tem conta.',
          },
        ],
      }}
    />
  );

  if (!modulos) {
    return (
      <>
        {cabecalho}
        {erro ? <Aviso tom="danger" titulo="Não foi possível carregar o acervo">{erro.msg}</Aviso> : <Esqueleto linhas={4} />}
      </>
    );
  }

  const publicados = modulos.filter((m) => m.is_published).length;
  const totalAulas = modulos.reduce((a, m) => a + m.aulas.length, 0);
  const aulasNoAr = modulos.reduce((a, m) => a + (m.is_published ? m.aulas.filter((x) => x.is_published).length : 0), 0);
  const invisiveis = modulos.filter((m) => m.produtos.length === 0).length;

  return (
    <>
      {cabecalho}

      <Modal
        aberto={criandoModulo}
        onFechar={() => setCriandoModulo(false)}
        titulo="Novo módulo"
        descricao="Depois de criar, ele abre para você adicionar a primeira aula."
        travado={ocupado === 'novo'}
      >
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!novoModulo.trim()) return;
            if (novoProdutos.length === 0) {
              setErro({ id: 'novo', msg: 'Escolha ao menos um produto — sem isso o módulo não aparece para ninguém.' });
              return;
            }
            void agir('novo', async () => {
              const { id } = (await chamar('/api/admin/academy/modulos', 'POST', {
                title: novoModulo.trim(),
                produtos: novoProdutos,
              })) as { id: string };
              setNovoModulo('');
              setNovoProdutos([]);
              setCriandoModulo(false);
              // Já abre o módulo recém-criado: o passo seguinte é sempre
              // adicionar a primeira aula, e deixá-lo fechado escondia isso.
              setAberto(id);
            });
          }}
        >
          <div>
            <label htmlFor="novo-modulo" className={shellLabel}>Título do módulo</label>
            <input
              id="novo-modulo"
              value={novoModulo}
              onChange={(e) => setNovoModulo(e.target.value)}
              // Sem isto, Criar com o campo vazio não fazia nada e não dizia nada.
              required
              minLength={2}
              placeholder="Ex.: Primeiros passos"
              className={shellInput}
            />
          </div>

          {/*
            O sistema é escolhido ANTES de criar.

            Antes o módulo nascia sem nenhum, invisível em todo lugar, e marcar
            era um segundo passo que ninguém lembrava de fazer — o módulo ficava
            pronto, publicado, e não aparecia em SaaS nenhum.
          */}
          <fieldset>
            <legend className={shellLabel}>Aparece em quais produtos</legend>
            <EscolhaProdutos
              produtos={produtos}
              marcados={novoProdutos}
              onAlternar={(slug) =>
                setNovoProdutos((atuais) => (atuais.includes(slug) ? atuais.filter((x) => x !== slug) : [...atuais, slug]))
              }
            />
          </fieldset>

          {erro?.id === 'novo' && <Aviso tom="danger">{erro.msg}</Aviso>}

          <div className="flex justify-end gap-2 border-t border-[var(--card-border)] pt-4">
            <button type="button" onClick={() => setCriandoModulo(false)} className={shellSecondaryButton}>
              Cancelar
            </button>
            <button type="submit" disabled={ocupado === 'novo'} className={shellPrimaryButton}>
              {ocupado === 'novo' ? 'Criando…' : 'Criar módulo'}
            </button>
          </div>
        </form>
      </Modal>

      <div className="space-y-4">
        {/* Fixo no topo da janela: a tela tem metros de rolagem, e um erro no
            rodapé de um módulo lá embaixo aparecia fora do campo de visão. */}
        {erro && erro.id !== 'novo' && (
          <div className="sticky top-16 z-30">
            <Aviso tom="danger" onFechar={() => setErro(null)} className="shadow-lg">
              {erro.msg}
            </Aviso>
          </div>
        )}

        {modulos.length > 0 && (
          <GradeNumeros
            itens={[
              { rotulo: 'Módulos', valor: modulos.length, detalhe: `${publicados} publicado(s)` },
              { rotulo: 'Aulas', valor: totalAulas, detalhe: `${aulasNoAr} visíveis para alunos` },
              { rotulo: 'Grátis na vitrine', valor: modulos.filter((m) => m.is_public && m.is_published).length, detalhe: 'na página pública' },
              {
                rotulo: 'Sem produto',
                valor: invisiveis,
                tom: invisiveis > 0 ? 'warn' : 'neutro',
                detalhe: invisiveis > 0 ? 'não aparecem para ninguém' : 'todos visíveis',
              },
            ]}
          />
        )}

        {modulos.length === 0 && (
          <div className="rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)]">
            <Vazio
              icone={GraduationCap}
              titulo="Nenhum módulo ainda"
              acao={
                <button type="button" onClick={() => setCriandoModulo(true)} className={shellPrimaryButton}>
                  <Plus size={15} aria-hidden /> Criar o primeiro módulo
                </button>
              }
            >
              O módulo é o capítulo do curso — é nele que as aulas ficam penduradas.
            </Vazio>
          </div>
        )}

        {/* ─── Módulos ─── */}
        {modulos.map((m) => {
          const expandido = aberto === m.id;
          const aulasPublicadas = m.aulas.filter((a) => a.is_published).length;
          return (
            <section
              key={m.id}
              className="overflow-hidden rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <button
                  type="button"
                  onClick={() => setAberto(expandido ? null : m.id)}
                  aria-expanded={expandido}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--card-border)] text-muted">
                    {expandido ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
                  </span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[15.5px] font-medium">{m.title}</span>
                      {m.is_published ? <Pill tom="ok" ponto>Publicado</Pill> : <Pill tom="neutro">Rascunho</Pill>}
                      {m.is_public && <Pill tom="accent">Grátis</Pill>}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {m.aulas.length} aula{m.aulas.length === 1 ? '' : 's'}
                      {m.aulas.length > 0 && ` · ${aulasPublicadas} publicada${aulasPublicadas === 1 ? '' : 's'}`}
                      {!expandido && ' · clique para abrir'}
                    </span>
                  </span>
                </button>

                <div className="flex shrink-0 items-center gap-1.5">
                  {/* O nome se edita no campo lá dentro, e ninguém adivinha isso
                      olhando um título que parece só um rótulo. O lápis abre o
                      módulo já com o campo focado. */}
                  <button
                    type="button"
                    aria-label={`Renomear ${m.title}`}
                    title="Renomear e editar descrição"
                    onClick={() => {
                      setAberto(m.id);
                      setFocarTitulo(m.id);
                    }}
                    className="rounded-lg border border-[var(--card-border)] p-2 text-muted-foreground transition hover:bg-surface-hover hover:text-foreground"
                  >
                    <Pencil size={14} aria-hidden />
                  </button>
                  <button
                    type="button"
                    disabled={ocupado === m.id}
                    onClick={() =>
                      void agir(m.id, () =>
                        chamar(`/api/admin/academy/modulos/${m.id}`, 'PUT', { is_published: !m.is_published }).then(() => {}),
                      )
                    }
                    // Com texto, e não só o olho: o olho do módulo e o da aula eram iguais, e
                    // publicar o módulo achando que publicava a aula deixava a aula em rascunho.
                    className={m.is_published ? shellSecondaryButton : shellPrimaryButton}
                    title={m.is_published ? 'Volta o módulo inteiro para rascunho' : 'Coloca o módulo no ar'}
                  >
                    {m.is_published ? (
                      <>
                        <EyeOff size={14} aria-hidden /> Despublicar módulo
                      </>
                    ) : (
                      <>
                        <Eye size={14} aria-hidden /> Publicar módulo
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={ocupado === m.id}
                    onClick={() => {
                      if (!window.confirm(`Apagar "${m.title}" com ${m.aulas.length} aula(s) e os arquivos? Não tem volta.`)) return;
                      void agir(m.id, () => chamar(`/api/admin/academy/modulos/${m.id}`, 'DELETE').then(() => {}));
                    }}
                    className="rounded-lg border border-[var(--card-border)] p-2 text-muted-foreground transition hover:border-cz-danger/50 hover:text-cz-danger"
                    title="Apagar módulo"
                    aria-label={`Apagar ${m.title}`}
                  >
                    <Trash2 size={14} aria-hidden />
                  </button>
                </div>
              </div>

              {/* Onde aparece e quem vê — a pergunta central desta tela, com rótulo.
                  Antes eram chips soltos que pareciam etiquetas e eram botões. */}
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-[var(--card-border)] bg-[var(--shell-main)]/40 px-5 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12.5px] text-muted">Aparece em</span>
                  <EscolhaProdutos
                    produtos={produtos}
                    marcados={m.produtos}
                    disabled={ocupado === m.id}
                    tamanho="sm"
                    onAlternar={(slug) =>
                      void agir(m.id, async () => {
                        const proximos = m.produtos.includes(slug) ? m.produtos.filter((s) => s !== slug) : [...m.produtos, slug];
                        await chamar(`/api/admin/academy/modulos/${m.id}`, 'PUT', { produtos: proximos });
                      })
                    }
                  />
                </div>
                {/* Grátis é decisão SEPARADA de publicado: um módulo pode
                    estar no ar para os alunos e não na vitrine pública. */}
                <div className="flex items-center gap-2">
                  <span className="text-[12.5px] text-muted">Quem vê</span>
                  <Segmentado
                    rotulo={`Quem vê ${m.title}`}
                    tamanho="sm"
                    valor={m.is_public ? 'publico' : 'alunos'}
                    onChange={(v) => {
                      if ((v === 'publico') === m.is_public) return;
                      void agir(m.id, () =>
                        chamar(`/api/admin/academy/modulos/${m.id}`, 'PUT', { is_public: v === 'publico' }).then(() => {}),
                      );
                    }}
                    opcoes={[
                      { valor: 'alunos', rotulo: 'Só quem tem conta' },
                      { valor: 'publico', rotulo: 'Grátis, na vitrine', title: 'Também aparece na página pública do produto, sem login' },
                    ]}
                  />
                </div>
              </div>

              {m.produtos.length === 0 && (
                <div className="border-t border-[var(--card-border)] px-5 py-2.5 text-xs text-cz-warn">
                  Nenhum produto marcado: este módulo não aparece para nenhum aluno.
                </div>
              )}

              {m.is_public && !m.is_published && (
                <div className="border-t border-[var(--card-border)] px-5 py-2.5 text-xs text-cz-warn">
                  Marcado como grátis, mas ainda em rascunho — a vitrine só mostra módulo publicado.
                </div>
              )}

            {expandido && (
              <div className="space-y-4 border-t border-[var(--card-border)] px-5 py-5">
                {/*
                  O erro repetido aqui dentro não é redundância: o aviso do
                  topo some do campo de visão quando se está trabalhando num
                  módulo no fim de uma lista longa, e foi assim que uma falha
                  ao criar aula passou por "não aconteceu nada".
                */}
                {erro && (erro.id === m.id || erro.id === `nova-${m.id}` || m.aulas.some((a) => a.id === erro.id)) && (
                  <p className="rounded-xl border border-cz-danger/40 bg-cz-danger/10 p-3 text-sm text-cz-danger">
                    {erro.msg}
                  </p>
                )}

                <EditorModulo
                  modulo={m}
                  ocupado={ocupado === m.id}
                  focar={focarTitulo === m.id}
                  aoFocar={() => setFocarTitulo(null)}
                  aoSalvar={(campos) => agir(m.id, () => chamar(`/api/admin/academy/modulos/${m.id}`, 'PUT', campos).then(() => {}))}
                  aoSubirCapa={(arquivo) =>
                    agir(m.id, async () => {
                      const caminho = await subir('modulos', m.id, arquivo);
                      await chamar(`/api/admin/academy/modulos/${m.id}`, 'PUT', { thumbnail_path: caminho });
                    })
                  }
                />

                <div className="space-y-2">
                  {m.aulas.map((a) => (
                    <LinhaAula
                      key={a.id}
                      aula={a}
                      modulo={m}
                      produtos={produtos}
                      editando={editando === a.id}
                      ocupado={ocupado === a.id}
                      progresso={progresso?.id === a.id ? progresso.pct : null}
                      aoAlternarEdicao={() => setEditando(editando === a.id ? null : a.id)}
                      aoSalvar={(campos) =>
                        agir(a.id, () => chamar(`/api/admin/academy/aulas/${a.id}`, 'PUT', campos).then(() => {}))
                      }
                      aoApagar={() => {
                        if (!window.confirm(`Apagar a aula "${a.title}" e o vídeo dela?`)) return;
                        void agir(a.id, () => chamar(`/api/admin/academy/aulas/${a.id}`, 'DELETE').then(() => {}));
                      }}
                      aoSubirVideo={(arquivo) =>
                        agir(a.id, async () => {
                          const caminho = await subir('aulas', a.id, arquivo);
                          await chamar(`/api/admin/academy/aulas/${a.id}`, 'PUT', {
                            content_kind: 'video_upload',
                            video_path: caminho,
                          });
                        })
                      }
                      aoSubirCapa={(arquivo) =>
                        agir(a.id, async () => {
                          const caminho = await subir('aulas', a.id, arquivo);
                          await chamar(`/api/admin/academy/aulas/${a.id}`, 'PUT', { thumbnail_path: caminho });
                        })
                      }
                      aoAnexar={(arquivo) =>
                        agir(a.id, async () => {
                          const caminho = await subir('materiais', a.id, arquivo);
                          await chamar('/api/admin/academy/materiais', 'POST', {
                            lesson_id: a.id,
                            title: arquivo.name,
                            file_path: caminho,
                            mime_type: arquivo.type || null,
                            size_bytes: arquivo.size,
                          });
                        })
                      }
                      aoApagarMaterial={(id) =>
                        agir(a.id, () => chamar(`/api/admin/academy/materiais?id=${id}`, 'DELETE').then(() => {}))
                      }
                    />
                  ))}

                  <NovaAula
                    moduloId={m.id}
                    ocupado={ocupado === `nova-${m.id}`}
                    progresso={progresso?.id === `nova-${m.id}` ? progresso.pct : null}
                    aoCriar={(titulo, kind, extra) =>
                      agir(`nova-${m.id}`, async () => {
                        // O vídeo hospedado precisa do id da aula para ter caminho no bucket:
                        // a aula nasce como rascunho de texto e vira vídeo quando o envio termina.
                        const { id } = (await chamar('/api/admin/academy/aulas', 'POST', {
                          module_id: m.id,
                          title: titulo,
                          content_kind: kind,
                          ...(kind === 'video_url' ? { video_url: extra.link } : {}),
                          ...(kind === 'text' ? { body_md: '' } : {}),
                        })) as { id: string };

                        if (kind === 'video_upload' && extra.arquivo) {
                          try {
                            const caminho = await subir('aulas', id, extra.arquivo, `nova-${m.id}`);
                            await chamar(`/api/admin/academy/aulas/${id}`, 'PUT', {
                              content_kind: 'video_upload',
                              video_path: caminho,
                            });
                          } catch (e) {
                            // Envio falhou: a aula não fica como rascunho de texto vazio, que
                            // publicado aparecia na vitrine sem conteúdo nenhum.
                            await chamar(`/api/admin/academy/aulas/${id}`, 'DELETE').catch(() => {});
                            throw e;
                          }
                        }
                      })
                    }
                  />
                </div>
              </div>
            )}
            </section>
          );
        })}
      </div>
    </>
  );
}

// ─── Edição do módulo ───────────────────────────────────────────────────────

function EditorModulo({
  modulo,
  ocupado,
  focar,
  aoFocar,
  aoSalvar,
  aoSubirCapa,
}: {
  modulo: Modulo;
  ocupado: boolean;
  focar: boolean;
  aoFocar: () => void;
  aoSalvar: (campos: Record<string, unknown>) => Promise<void>;
  aoSubirCapa: (arquivo: File) => Promise<void>;
}) {
  const [title, setTitle] = useState(modulo.title);
  const [description, setDescription] = useState(modulo.description ?? '');
  const [salvo, setSalvo] = useState(false);
  const campoTitulo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!focar) return;
    campoTitulo.current?.focus();
    campoTitulo.current?.select();
    aoFocar();
  }, [focar, aoFocar]);

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <label className={shellLabel} htmlFor={`t-${modulo.id}`}>Título</label>
        <input
          ref={campoTitulo}
          id={`t-${modulo.id}`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={shellInput}
        />
      </div>
      <div>
        <label className={shellLabel} htmlFor={`d-${modulo.id}`}>Descrição</label>
        <input id={`d-${modulo.id}`} value={description} onChange={(e) => setDescription(e.target.value)} className={shellInput} />
      </div>
      <div className="sm:col-span-2">
        <CampoCapa
          id={`c-${modulo.id}`}
          rotulo="Capa do módulo"
          caminho={modulo.thumbnail_path}
          ocupado={ocupado}
          aoEnviar={aoSubirCapa}
          aoRemover={() => void aoSalvar({ thumbnail_path: null })}
        />
      </div>
      <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={ocupado}
          onClick={() =>
            void aoSalvar({ title, description: description || null }).then(() => {
              setSalvo(true);
              window.setTimeout(() => setSalvo(false), 2500);
            })
          }
          className={shellSecondaryButton}
        >
          Salvar módulo
        </button>
        {/*
          Confirmação explícita, porque este botão vive ao lado do formulário
          de nova aula. Sem ela, quem clicava aqui achando que salvava a AULA
          não via nada acontecer e concluía que o sistema não gravou nada —
          quando na verdade gravou o módulo, que é outra coisa.
        */}
        <span className={`text-xs ${salvo ? 'text-cz-ok' : 'text-muted-foreground'}`}>
          {salvo ? 'Módulo salvo — a aula se adiciona no bloco abaixo.' : `/${modulo.slug} — o endereço da aula dentro de cada SaaS`}
        </span>
      </div>
    </div>
  );
}

// ─── Nova aula ──────────────────────────────────────────────────────────────

function NovaAula({
  moduloId,
  ocupado,
  progresso,
  aoCriar,
}: {
  moduloId: string;
  ocupado: boolean;
  progresso: number | null;
  aoCriar: (titulo: string, kind: Kind, extra: { arquivo: File | null; link: string }) => Promise<void>;
}) {
  const [titulo, setTitulo] = useState('');
  const [kind, setKind] = useState<Kind>('video_upload');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [link, setLink] = useState('');
  // Trocar a key zera o <input type="file">, que não aceita value controlado.
  const [versaoArquivo, setVersaoArquivo] = useState(0);

  return (
    <form
      className="space-y-2 rounded-lg border border-dashed border-[var(--card-border)] p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!titulo.trim()) return;
        void aoCriar(titulo.trim(), kind, { arquivo, link: link.trim() }).then(() => {
          setTitulo('');
          setArquivo(null);
          setLink('');
          setVersaoArquivo((v) => v + 1);
        });
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[200px] flex-1">
          <label className={shellLabel} htmlFor={`na-${moduloId}`}>Nova aula</label>
          <input
            id={`na-${moduloId}`}
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            required
            minLength={2}
            placeholder="Título da aula"
            className={shellInput}
          />
        </div>
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as Kind)}
          aria-label="Tipo da aula"
          className={`${shellInput} w-auto`}
        >
          <option value="video_upload">vídeo hospedado</option>
          <option value="video_url">vídeo por link</option>
          <option value="text">texto</option>
        </select>
      </div>

      {kind === 'video_upload' && (
        <div>
          <label className={shellLabel} htmlFor={`nv-${moduloId}`}>Vídeo (MP4, até 200 MB)</label>
          <input
            key={versaoArquivo}
            id={`nv-${moduloId}`}
            type="file"
            accept="video/mp4,.mp4"
            required
            disabled={ocupado}
            onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
            className="text-xs"
          />
          {arquivo && <span className="ml-2 text-xs text-muted-foreground">{tamanho(arquivo.size)}</span>}

        </div>
      )}

      {kind === 'video_url' && (
        <div>
          <label className={shellLabel} htmlFor={`nl-${moduloId}`}>Link do vídeo (embed)</label>
          <input
            id={`nl-${moduloId}`}
            type="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            required
            placeholder="https://…"
            className={shellInput}
          />
        </div>
      )}

      {progresso != null && (
        <div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-hover">
            <div className="h-full bg-[image:var(--cz-gradient)] transition-all" style={{ width: `${progresso}%` }} />
          </div>
          <p className="mt-1 text-[10px] text-muted-foreground">enviando… {progresso}%</p>
        </div>
      )}

      {/*
        O botão fecha o bloco, e não fica no meio dele.
        
        Estava na mesma linha do título, ACIMA do campo de vídeo: quem escolhia
        o arquivo por último procurava o botão de salvar logo adiante, não achava
        nenhum e clicava em "Salvar módulo" — que salva o módulo e devolve a tela
        em silêncio, com a aula nunca criada. O rótulo também diz "aula" de
        propósito: dois botões chamados "salvar" na mesma caixa competem.
      */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="submit" disabled={ocupado} className={shellPrimaryButton}>
          <Plus size={14} aria-hidden /> {ocupado ? 'Criando…' : 'Adicionar aula'}
        </button>
        {kind === 'video_upload' && (
          <span className="text-xs text-muted-foreground">
            {arquivo ? `${arquivo.name} — o envio começa ao adicionar` : 'escolha o MP4 acima'}
          </span>
        )}
      </div>
    </form>
  );
}

// ─── Capa ───────────────────────────────────────────────────────────────────

/** Capa é imagem de vitrine: acima disso é foto da câmera, não capa, e pesa na landing. */
const LIMITE_CAPA = 5 * 1024 * 1024;

function CampoCapa({
  id,
  rotulo,
  caminho,
  ocupado,
  aoEnviar,
  aoRemover,
}: {
  id: string;
  rotulo: string;
  caminho: string | null;
  ocupado: boolean;
  aoEnviar: (arquivo: File) => Promise<void>;
  aoRemover: () => void;
}) {
  const [aviso, setAviso] = useState<string | null>(null);

  return (
    <div>
      <label className={shellLabel} htmlFor={id}>{rotulo} (16:9, JPG/PNG/WebP, até 5 MB)</label>
      <div className="flex flex-wrap items-center gap-3">
        {caminho ? (
          // A rota de mídia redireciona para a URL assinada; a capa nunca é pública no bucket.
          <img
            src={`/api/admin/academy/midia?path=${encodeURIComponent(caminho)}`}
            alt=""
            className="aspect-video w-40 rounded-lg border border-[var(--card-border)] object-cover"
          />
        ) : (
          <div className="flex aspect-video w-40 items-center justify-center rounded-lg border border-dashed border-[var(--card-border)] text-[10px] uppercase tracking-wider text-muted-foreground">
            sem capa
          </div>
        )}
        <div className="flex flex-col items-start gap-2">
          <input
            id={id}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={ocupado}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              if (f.size > LIMITE_CAPA) {
                setAviso('A capa passa de 5 MB. Exporte em 1280×720 e tente de novo.');
                return;
              }
              setAviso(null);
              void aoEnviar(f);
            }}
            className="text-xs"
          />
          {caminho && (
            <button
              type="button"
              disabled={ocupado}
              onClick={aoRemover}
              className="text-xs text-muted-foreground underline transition hover:text-cz-danger"
            >
              Remover capa
            </button>
          )}
          {aviso && <p className="text-xs text-cz-danger">{aviso}</p>}
        </div>
      </div>
    </div>
  );
}

// ─── Linha da aula ──────────────────────────────────────────────────────────

function LinhaAula({
  aula,
  modulo,
  produtos,
  editando,
  ocupado,
  progresso,
  aoAlternarEdicao,
  aoSalvar,
  aoApagar,
  aoSubirVideo,
  aoSubirCapa,
  aoAnexar,
  aoApagarMaterial,
}: {
  aula: Aula;
  modulo: Modulo;
  produtos: Produto[];
  editando: boolean;
  ocupado: boolean;
  progresso: number | null;
  aoAlternarEdicao: () => void;
  aoSalvar: (campos: Record<string, unknown>) => Promise<void>;
  aoApagar: () => void;
  aoSubirVideo: (arquivo: File) => Promise<void>;
  aoSubirCapa: (arquivo: File) => Promise<void>;
  aoAnexar: (arquivo: File) => Promise<void>;
  aoApagarMaterial: (id: string) => Promise<void>;
}) {
  const [title, setTitle] = useState(aula.title);
  const [description, setDescription] = useState(aula.description ?? '');
  const [videoUrl, setVideoUrl] = useState(aula.video_url ?? '');
  const [bodyMd, setBodyMd] = useState(aula.body_md ?? '');

  const Icone = aula.content_kind === 'text' ? FileText : aula.content_kind === 'video_url' ? Link2 : Film;
  const herda = aula.produtos === null;
  const visiveis = herda ? modulo.produtos : aula.produtos ?? [];

  return (
    <div className="rounded-lg border border-[var(--card-border)]">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
        <Icone size={14} className="shrink-0 text-muted-foreground" aria-hidden />
        <button type="button" onClick={aoAlternarEdicao} className="min-w-0 flex-1 truncate text-left text-sm">
          {aula.title}
        </button>

        <span className="shrink-0 text-[10px] uppercase tracking-wider text-muted-foreground">
          {ROTULO_KIND[aula.content_kind]}
        </span>

        {aula.content_kind === 'video_upload' && !aula.video_path && (
          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-cz-warn">
            sem vídeo
          </span>
        )}

        <span className="shrink-0 text-[10px] uppercase tracking-wider text-muted-foreground">
          {visiveis.length === 0 ? 'nenhum SaaS' : visiveis.join(' · ')}
          {herda && <span className="ml-1 opacity-60">(herda)</span>}
        </span>

        <button
          type="button"
          disabled={ocupado}
          onClick={() => void aoSalvar({ is_published: !aula.is_published })}
          className={aula.is_published ? shellSecondaryButton : shellPrimaryButton}
          title={aula.is_published ? 'Clique para voltar a aula a rascunho' : 'A aula está em rascunho e não aparece no SaaS'}
        >
          {aula.is_published ? (
            <>
              <Eye size={14} className="text-cz-ok" aria-hidden /> Publicada
            </>
          ) : (
            <>
              <EyeOff size={14} aria-hidden /> Publicar aula
            </>
          )}
        </button>
        <button
          type="button"
          disabled={ocupado}
          onClick={aoApagar}
          className="rounded-lg border border-[var(--card-border)] p-1.5 text-muted-foreground transition hover:border-cz-danger/50 hover:text-cz-danger"
          title="Apagar aula"
        >
          <Trash2 size={13} aria-hidden />
        </button>
      </div>

      {progresso != null && (
        <div className="px-3 pb-2">
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-hover">
            <div className="h-full bg-[image:var(--cz-gradient)] transition-all" style={{ width: `${progresso}%` }} />
          </div>
          <p className="mt-1 text-[10px] text-muted-foreground">enviando… {progresso}%</p>
        </div>
      )}

      {editando && (
        <div className="space-y-3 border-t border-[var(--card-border)] p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={shellLabel} htmlFor={`at-${aula.id}`}>Título</label>
              <input id={`at-${aula.id}`} value={title} onChange={(e) => setTitle(e.target.value)} className={shellInput} />
            </div>
            <div>
              <label className={shellLabel} htmlFor={`ad-${aula.id}`}>Descrição</label>
              <input id={`ad-${aula.id}`} value={description} onChange={(e) => setDescription(e.target.value)} className={shellInput} />
            </div>
          </div>

          {/* Em qualquer tipo: aula que nasceu rascunho (envio que falhou) ainda recebe o vídeo. */}
          <div>
            <label className={shellLabel} htmlFor={`av-${aula.id}`}>
              {aula.video_path ? 'Trocar o vídeo (MP4)' : 'Enviar o vídeo (MP4)'}
            </label>
            <input
              id={`av-${aula.id}`}
              type="file"
              accept="video/mp4,.mp4"
              disabled={ocupado}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void aoSubirVideo(f);
                e.target.value = '';
              }}
              className="text-xs"
            />
            {aula.video_path && (
              <p className="mt-1 text-xs text-muted-foreground">
                No bucket: <code>{aula.video_path}</code>
                {' · '}
                <a href={`/api/admin/academy/midia?path=${encodeURIComponent(aula.video_path)}`} target="_blank" rel="noopener noreferrer" className="underline">
                  conferir
                </a>
              </p>
            )}
          </div>

          <CampoCapa
            id={`ac-${aula.id}`}
            rotulo="Capa da aula"
            caminho={aula.thumbnail_path}
            ocupado={ocupado}
            aoEnviar={aoSubirCapa}
            aoRemover={() => void aoSalvar({ thumbnail_path: null })}
          />

          {aula.content_kind === 'video_url' && (
            <div>
              <label className={shellLabel} htmlFor={`au-${aula.id}`}>Link do vídeo (embed)</label>
              <input id={`au-${aula.id}`} value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://…" className={shellInput} />
            </div>
          )}

          {aula.content_kind === 'text' && (
            <div>
              <label className={shellLabel} htmlFor={`ab-${aula.id}`}>Conteúdo</label>
              <textarea id={`ab-${aula.id}`} value={bodyMd} onChange={(e) => setBodyMd(e.target.value)} rows={6} className={shellInput} />
            </div>
          )}

          {/* Visibilidade da aula: herdar é o padrão, e a exceção é explícita. */}
          <div>
            <span className={shellLabel}>Aparece em</span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={ocupado}
                onClick={() => void aoSalvar({ produtos: null })}
                className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider transition ${
                  herda ? 'bg-[var(--cz-accent-bg)] text-cz-accent-text dark:text-cz-accent' : 'bg-surface-hover text-muted-foreground'
                }`}
              >
                herdar do módulo
              </button>
              {produtos.map((p) => {
                const marcado = !herda && (aula.produtos ?? []).includes(p.slug);
                return (
                  <button
                    key={p.slug}
                    type="button"
                    disabled={ocupado}
                    onClick={() => {
                      const base = herda ? modulo.produtos : aula.produtos ?? [];
                      const proximos = marcado ? base.filter((s) => s !== p.slug) : [...new Set([...base, p.slug])];
                      void aoSalvar({ produtos: proximos });
                    }}
                    className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider transition ${
                      marcado ? 'bg-[var(--cz-accent-bg)] text-cz-accent-text dark:text-cz-accent' : 'bg-surface-hover text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Material de apoio */}
          <div>
            <span className={shellLabel}>Material de apoio</span>
            <div className="space-y-1">
              {aula.materiais.map((x) => (
                <div key={x.id} className="flex items-center gap-2 text-xs">
                  <Paperclip size={12} className="shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{x.title}</span>
                  <span className="shrink-0 text-muted-foreground">{tamanho(x.size_bytes)}</span>
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => void aoApagarMaterial(x.id)}
                    className="shrink-0 text-muted-foreground transition hover:text-cz-danger"
                    title="Remover"
                  >
                    <Trash2 size={12} aria-hidden />
                  </button>
                </div>
              ))}
              <input
                type="file"
                disabled={ocupado}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void aoAnexar(f);
                  e.target.value = '';
                }}
                className="text-xs"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={ocupado}
            onClick={() =>
              void aoSalvar({
                title,
                description: description || null,
                ...(aula.content_kind === 'video_url' ? { video_url: videoUrl || null } : {}),
                ...(aula.content_kind === 'text' ? { body_md: bodyMd } : {}),
              })
            }
            className={shellSecondaryButton}
          >
            Salvar aula
          </button>
        </div>
      )}
    </div>
  );
}
