import { Fragment } from 'react';
import './Marquee.css';

const LINHA_1 = ['Meta Ads', 'Google Ads', 'TikTok Ads', 'YouTube Ads', 'LinkedIn Ads', 'Instagram', 'Reels', 'Google Meu Negócio'];
const LINHA_2 = ['Landing Pages', 'Sites Institucionais', 'E-commerce', 'Sistemas Web', 'CRM', 'Automações', 'Integrações & APIs', 'Dashboards'];

/** A lista é renderizada duas vezes para o loop da animação não ter emenda. */
function Faixa({ itens, reversa }: { itens: string[]; reversa?: boolean }) {
  return (
    <div className={reversa ? 'marquee marquee--rev reveal' : 'marquee reveal'}>
      <div className="marquee__track">
        {[...itens, ...itens].map((item, i) => (
          <Fragment key={i}>
            <span>{item}</span>
            <b />
          </Fragment>
        ))}
      </div>
    </div>
  );
}

export default function Marquee() {
  return (
    <section className="marqueesec section--tight">
      <p className="eyebrow center reveal">Canais e tecnologias que a gente domina</p>
      <Faixa itens={LINHA_1} />
      <Faixa itens={LINHA_2} reversa />
    </section>
  );
}
