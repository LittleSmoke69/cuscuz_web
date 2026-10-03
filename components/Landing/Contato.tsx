import type { ReactNode } from 'react';
import ContatoForm from './ContatoForm';
import './Contato.css';

const svg = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

const VANTAGENS = [
  {
    titulo: 'Diagnóstico',
    texto: 'do seu cenário atual',
    icone: svg(<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>),
  },
  {
    titulo: 'Proposta sob medida',
    texto: 'sem pacote engessado',
    icone: svg(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></>),
  },
  {
    titulo: 'Equipe completa',
    texto: 'num só lugar',
    icone: svg(<><circle cx="9" cy="8" r="3.5" /><circle cx="17" cy="9.5" r="2.5" /><path d="M3 19c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5M15 14.6c2.6-.3 4.9.9 5.7 3.4" /></>),
  },
];

export default function Contato() {
  return (
    <section className="section" id="contato">
      <div className="container">
        <div className="cta reveal">
          <div className="rings rings--cta" aria-hidden="true">
            <span /><span /><span />
          </div>

          <div className="cta__text">
            <span className="eyebrow eyebrow--accent">Bora começar?</span>
            <h2 className="cta__title">Seu marketing com mais sustância começa com um oi.</h2>
            <p className="lead">
              Conte um pouco sobre o seu negócio e o que você precisa. A gente responde, agenda o
              diagnóstico e prepara uma proposta feita para você.
            </p>
            <ul className="perks">
              {VANTAGENS.map((v) => (
                <li key={v.titulo}>
                  <span className="perks__ico" aria-hidden="true">{v.icone}</span>
                  <span className="perks__t">
                    <strong>{v.titulo}</strong>
                    {v.texto}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <ContatoForm />
        </div>
      </div>
    </section>
  );
}
