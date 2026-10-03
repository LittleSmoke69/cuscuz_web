import type { ReactNode } from 'react';
import Link from 'next/link';
import Navbar from './Navbar';
import Footer from './Footer';
import { CONTATO, EMPRESA, ENDERECO_COMPLETO } from './config';
import './PaginaLegal.css';

export type SecaoLegal = { id: string; titulo: string; conteudo: ReactNode };

/** Cartão com a identificação da empresa e o canal de contato. */
export function DadosEmpresa() {
  const itens = [
    ['Razão social', EMPRESA.razaoSocial],
    ['CNPJ', EMPRESA.cnpj],
    ['Endereço', ENDERECO_COMPLETO],
    ['E-mail', CONTATO.email],
  ];
  return (
    <dl className="legal__card">
      {itens.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Molde das páginas legais (Termos de Uso, Política de Privacidade).
 * O texto de cada página fica no próprio page.tsx, como lista de seções.
 */
export default function PaginaLegal({
  eyebrow,
  titulo,
  resumo,
  atualizadoEm,
  secoes,
}: {
  eyebrow: string;
  titulo: string;
  resumo: ReactNode;
  atualizadoEm: string;
  secoes: SecaoLegal[];
}) {
  return (
    <>
      <Navbar />
      <main className="legal" id="top">
        <header className="container legal__head">
          <span className="eyebrow eyebrow--accent">{eyebrow}</span>
          <h1 className="legal__title">{titulo}</h1>
          <div className="legal__resumo">{resumo}</div>
          <p className="legal__date">Última atualização: {atualizadoEm}</p>
        </header>

        <div className="container legal__body">
          <nav className="legal__toc" aria-label="Nesta página">
            <span className="legal__toclbl">Nesta página</span>
            <ol>
              {secoes.map((s, i) => (
                <li key={s.id}>
                  <a href={`#${s.id}`}>
                    <b>{String(i + 1).padStart(2, '0')}</b>
                    {s.titulo}
                  </a>
                </li>
              ))}
            </ol>
            <Link href="/" className="btn btn--pill legal__back">
              ← Voltar para o site
            </Link>
          </nav>

          <article className="legal__content">
            {secoes.map((s, i) => (
              <section key={s.id} id={s.id} className="legal__sec">
                <h2>
                  <span>{String(i + 1).padStart(2, '0')}</span>
                  {s.titulo}
                </h2>
                {s.conteudo}
              </section>
            ))}
          </article>
        </div>
      </main>
      <Footer />
    </>
  );
}
