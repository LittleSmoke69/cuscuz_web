import Link from 'next/link';

const PRODUTOS = [
  {
    nome: 'ZapTurboMax',
    url: 'https://zapturbomaxweb.com.br',
    descricao:
      'Automação de WhatsApp em escala: disparo, maturação de números, CRM e fluxos visuais.',
  },
  {
    nome: 'GLeads',
    url: 'https://gleads.digital',
    descricao:
      'Geração e enriquecimento de leads a partir do Google Maps e de bases públicas de CNPJ.',
  },
  {
    nome: 'ZapFlows',
    url: null,
    descricao:
      'Construtor visual de fluxos e agentes de IA para atendimento no WhatsApp.',
    selo: 'Em desenvolvimento',
  },
];

const SERVICOS = [
  {
    titulo: 'Software sob medida',
    texto:
      'Produtos próprios em produção, não protótipo: três SaaS rodando, com faturamento recorrente e base ativa.',
  },
  {
    titulo: 'Automação de WhatsApp',
    texto:
      'Disparo, atendimento e recuperação de carrinho com a infraestrutura que a gente mesmo opera.',
  },
  {
    titulo: 'Aquisição e dados',
    texto:
      'Extração, enriquecimento e qualificação de base para equipes comerciais que vivem de volume.',
  },
];

export default function Home() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-4 py-20 sm:py-28">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cz-accent-text dark:text-cz-accent">
          Agência de marketing e tecnologia
        </p>
        <h1 className="mt-4 max-w-3xl text-4xl font-bold tracking-tight sm:text-6xl">
          A gente não vende ferramenta.
          <br />
          <span className="text-cz-accent-text dark:text-cz-accent">A gente opera as nossas.</span>
        </h1>
        <p className="mt-6 max-w-2xl text-lg text-muted">
          A Cuscuz Com Marketing constrói e mantém os próprios produtos de automação e aquisição.
          O que a gente recomenda para cliente é o que a gente usa todo dia.
        </p>

        <div className="mt-10 flex flex-wrap gap-3">
          <a
            href="#produtos"
            className="inline-flex items-center justify-center rounded-lg bg-[image:var(--cz-gradient)] px-5 py-3 text-sm font-semibold uppercase tracking-wide text-cz-on-accent shadow-[0_4px_14px_rgba(240,165,0,0.3)] transition hover:opacity-95"
          >
            Ver os produtos
          </a>
          <a
            href="#contato"
            className="inline-flex items-center justify-center rounded-lg border border-[var(--card-border)] px-5 py-3 text-sm font-semibold uppercase tracking-wide text-muted transition hover:bg-surface-hover hover:text-foreground"
          >
            Falar com a gente
          </a>
        </div>
      </section>

      <section id="produtos" className="border-t border-[var(--card-border)] py-20">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Produtos</h2>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {PRODUTOS.map((p) => (
              <article
                key={p.nome}
                className="rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] p-6 transition hover:border-[var(--cz-accent-border)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-lg font-semibold">{p.nome}</h3>
                  {p.selo ? (
                    <span className="shrink-0 rounded-full bg-[var(--cz-accent-bg)] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-cz-accent-text dark:text-cz-accent">
                      {p.selo}
                    </span>
                  ) : null}
                </div>
                <p className="mt-3 text-sm leading-relaxed text-muted">{p.descricao}</p>
                {p.url ? (
                  <a
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-5 inline-block text-sm font-semibold text-cz-accent-text transition hover:underline dark:text-cz-accent"
                  >
                    Acessar →
                  </a>
                ) : null}
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="servicos" className="border-t border-[var(--card-border)] py-20">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Serviços</h2>
          <div className="mt-10 grid gap-10 sm:grid-cols-3">
            {SERVICOS.map((s, i) => (
              <div key={s.titulo}>
                <span className="font-mono text-xs text-cz-accent-text dark:text-cz-accent">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <h3 className="mt-2 text-lg font-semibold">{s.titulo}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{s.texto}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="contato" className="border-t border-[var(--card-border)] py-20">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Contato</h2>
          <p className="mt-4 max-w-xl text-muted">
            Para suporte de um dos produtos, use o canal dentro do próprio sistema — chega mais
            rápido em quem resolve.
          </p>
          <a
            href="mailto:contato@cuscuzcommarketing.com.br"
            className="mt-6 inline-block text-lg font-semibold text-cz-accent-text transition hover:underline dark:text-cz-accent"
          >
            contato@cuscuzcommarketing.com.br
          </a>
          <p className="mt-10 text-sm text-muted-foreground">
            Time da agência?{' '}
            <Link href="/login" className="font-medium underline">
              Entrar no painel
            </Link>
          </p>
        </div>
      </section>
    </>
  );
}
