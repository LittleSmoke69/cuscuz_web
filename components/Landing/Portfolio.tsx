'use client';

import { useState } from 'react';
import TituloSecao from './shared/TituloSecao';
import './Portfolio.css';

type Categoria = 'trafego' | 'social' | 'sites' | 'sistemas';

const FILTROS: { id: Categoria | 'todos'; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'trafego', label: 'Tráfego' },
  { id: 'social', label: 'Social Media' },
  { id: 'sites', label: 'Sites' },
  { id: 'sistemas', label: 'Sistemas' },
];

/**
 * Para adicionar um trabalho: acrescente um item aqui. Coloque a imagem em
 * public/landing/portfolio/ e informe `imagem: '/landing/portfolio/nome.jpg'`.
 * Com `emBreve: true` o card aparece com o selo "Em breve".
 */
const TRABALHOS: {
  cat: Categoria;
  rotulo: string;
  ano: string;
  tipo: string;
  titulo: string;
  desc: string;
  imagem?: string;
  emBreve?: boolean;
}[] = [
  { cat: 'trafego', rotulo: 'Tráfego', ano: '2026', tipo: 'Tráfego Pago', titulo: 'Case de tráfego pago', desc: 'Campanhas, estratégia e números de um projeto de performance.', emBreve: true },
  { cat: 'social', rotulo: 'Social', ano: '2026', tipo: 'Social Media', titulo: 'Case de social media', desc: 'Planejamento, conteúdo e crescimento de perfil.', emBreve: true },
  { cat: 'sites', rotulo: 'Sites', ano: '2026', tipo: 'Site / Landing Page', titulo: 'Case de site', desc: 'Design, desenvolvimento e conversão de uma página.', emBreve: true },
  { cat: 'sistemas', rotulo: 'Sistemas', ano: '2026', tipo: 'Sistema sob demanda', titulo: 'Case de sistema', desc: 'Um sistema feito sob medida para a operação de um cliente.', emBreve: true },
];

export default function Portfolio() {
  const [filtro, setFiltro] = useState<Categoria | 'todos'>('todos');

  return (
    <section className="section" id="portfolio">
      <div className="container section__head">
        <span className="eyebrow reveal">Portfólio</span>
        <TituloSecao>Os pratos mais caprichados da casa.</TituloSecao>
        <p className="lead reveal">
          Em breve, aqui vão estar os cases de tráfego, social media, sites e sistemas que
          desenvolvemos. A cozinha está a todo vapor, e os resultados chegam já, já.
        </p>
      </div>

      <div className="container">
        <div className="wfilter reveal" role="tablist" aria-label="Filtrar portfólio">
          {FILTROS.map((f) => (
            <button
              key={f.id}
              className={filtro === f.id ? 'wfilter__btn is-on' : 'wfilter__btn'}
              role="tab"
              aria-selected={filtro === f.id}
              onClick={() => setFiltro(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="works">
          {TRABALHOS.map((w) => (
            // `hidden` (e não uma classe) para não apagar o `is-in` do efeito de reveal
            <article
              key={w.titulo}
              className={w.emBreve ? 'work is-soon reveal' : 'work reveal'}
              data-cat={w.cat}
              hidden={filtro !== 'todos' && filtro !== w.cat}
            >
              <div className="work__media" data-label={w.rotulo}>
                {w.imagem ? <img className="work__img" src={w.imagem} alt={w.titulo} /> : null}
              </div>
              <div className="work__body">
                <div className="case__meta">
                  <span>{w.ano}</span>
                  <span className="dot">•</span>
                  <span>{w.tipo}</span>
                </div>
                <h3 className="work__title">{w.titulo}</h3>
                <p className="work__desc">{w.desc}</p>
                <span className="work__soon">Em breve</span>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
