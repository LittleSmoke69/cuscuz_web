import type { CSSProperties } from 'react';
import TituloSecao from './shared/TituloSecao';
import './Sobre.css';

const ORBITA = ['Tráfego', 'Social', 'Sites', 'Sistemas'];

const NUMEROS = [
  { valor: '4 em 1', legenda: 'Frentes digitais numa só equipe' },
  { valor: '100%', legenda: 'Estratégias sob medida' },
  { valor: '360°', legenda: 'Visão do seu digital' },
];

export default function Sobre() {
  return (
    <section className="section" id="sobre">
      <div className="container about">
        <div className="about__media reveal" aria-hidden="true">
          <div className="logoorb">
            <svg className="logoorb__arc" viewBox="0 0 300 300">
              <defs>
                <path id="arcp" d="M150,150 m-128,0 a128,128 0 1,1 256,0 a128,128 0 1,1 -256,0" />
              </defs>
              <text>
                <textPath href="#arcp">CUSCUZ COM MARKETING · TRÁFEGO · SOCIAL · SITES · SISTEMAS ·&#160;</textPath>
              </text>
            </svg>
            <span className="logoorb__glow" />
            <span className="logoorb__disc">
              <img src="/landing/cuscuz-c.png" alt="" />
            </span>
            <span className="orbit">
              {ORBITA.map((chip, i) => (
                <span key={chip} className="orbit__chip" style={{ '--a': `${i * 90}deg` } as CSSProperties}>
                  {chip}
                </span>
              ))}
            </span>
          </div>
        </div>

        <div className="about__body">
          <span className="eyebrow reveal">Sobre a Cuscuz</span>
          <TituloSecao>Uma agência completa, com tempero de casa.</TituloSecao>
          <p className="lead reveal">
            A Cuscuz com Marketing nasceu para simplificar a vida de quem empreende. Em vez de juntar
            fornecedores que não se falam, você tem estratégia, anúncios, conteúdo, sites e
            tecnologia na mesma equipe, falando a mesma língua e olhando para o mesmo objetivo.
          </p>
          <p className="lead reveal">
            Igual a um bom cuscuz: simples de servir, cheio de sustância e feito para alimentar o
            crescimento do seu negócio todo dia.
          </p>
          <a href="#processo" className="btn btn--pill reveal">
            Entenda nosso processo <span className="chevron">→</span>
          </a>
        </div>
      </div>

      <div className="container statsbig">
        {NUMEROS.map((n) => (
          <div key={n.valor} className="bignum reveal">
            <span className="stat__num bignum__n">{n.valor}</span>
            <span className="bignum__cap">{n.legenda}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
