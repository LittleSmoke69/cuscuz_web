'use client';

import { useState } from 'react';
import TituloSecao from './shared/TituloSecao';
import './Lideranca.css';

/**
 * A liderança da Cuscuz (o primeiro da lista abre por padrão).
 * Para colocar a foto: salve em public/landing/ceos/
 * (ex.: carlos.jpg, de preferência vertical, 800×1000 ou maior) e preencha
 * `foto: '/landing/ceos/carlos.jpg'`. Sem foto, aparece a inicial do nome.
 * `foco` é o ponto da foto que fica visível com o painel fechado (onde está o
 * rosto), no formato "x% y%". `bio` e `instagram` são opcionais.
 */
const LIDERES: {
  nome: string;
  cargo: string;
  foto?: string;
  foco?: string;
  bio?: string;
  instagram?: string;
}[] = [
  {
    nome: 'Franklin',
    cargo: 'Sócio-fundador',
    foto: '/landing/ceos/franklin.jpg',
    foco: '47% 22%',
    instagram: 'https://www.instagram.com/franklingestor1/',
  },
  {
    nome: 'Carlos',
    cargo: 'CTO · Diretor de Tecnologia',
    foto: '/landing/ceos/carlos.jpg',
    foco: '40% 20%',
    instagram: 'https://www.instagram.com/carloss.ia/',
  },
  {
    nome: 'Pedro',
    cargo: 'CGO · Diretor de Crescimento',
    foto: '/landing/ceos/pedro-2.jpg',
    foco: '50% 30%',
    instagram: 'https://www.instagram.com/pedrosantos.ia/',
  },
];

/** "https://www.instagram.com/carloss.ia/" → "@carloss.ia" */
const arroba = (url: string) => '@' + url.replace(/\/+$/, '').split('/').pop();

export default function Lideranca() {
  const [ativo, setAtivo] = useState(0);

  return (
    <section className="section" id="lideranca">
      <div className="container section__head">
        <span className="eyebrow reveal">Quem está na cozinha</span>
        <TituloSecao>Quem comanda a cozinha.</TituloSecao>
        <p className="lead reveal">
          Por trás de cada campanha, site e sistema da Cuscuz estão Franklin, Carlos e Pedro:
          estratégia, tecnologia e crescimento acompanhando os projetos de perto, do diagnóstico
          ao resultado.
        </p>
      </div>

      <div className="container">
        <div className="lideres reveal">
          {LIDERES.map((l, i) => {
            const on = i === ativo;
            return (
              <article
                key={l.nome}
                className={on ? 'lider is-on' : 'lider'}
                tabIndex={0}
                aria-label={`${l.nome}, ${l.cargo}`}
                onMouseEnter={() => setAtivo(i)}
                onFocus={() => setAtivo(i)}
                onClick={() => setAtivo(i)}
              >
                <div className="lider__media" aria-hidden="true">
                  {l.foto ? (
                    <img src={l.foto} alt="" style={{ objectPosition: l.foco }} loading="lazy" />
                  ) : (
                    <span className="lider__mono">{l.nome.charAt(0)}</span>
                  )}
                </div>
                <div className="lider__shade" aria-hidden="true" />

                <span className="lider__vert" aria-hidden="true">
                  <b>{String(i + 1).padStart(2, '0')}</b>
                  {l.nome}
                </span>

                <div className="lider__info">
                  <span className="lider__num">{String(i + 1).padStart(2, '0')}</span>
                  <h3 className="lider__nome">{l.nome}</h3>
                  <p className="lider__cargo">{l.cargo}</p>
                  {l.bio ? <p className="lider__bio">{l.bio}</p> : null}
                  {l.instagram ? (
                    <a className="lider__link" href={l.instagram} target="_blank" rel="noopener">
                      {arroba(l.instagram)} ↗
                    </a>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
