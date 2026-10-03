import { waLink } from './config';
import { MOCKUPS, type TipoMockup } from './ServicosMockups';
import TituloSecao from './shared/TituloSecao';
import './Servicos.css';

const SERVICOS: { id: string; titulo: string; sub: string; itens: string[]; mockup: TipoMockup }[] = [
  {
    id: 'svc-trafego',
    titulo: 'Tráfego Pago',
    sub: 'Anúncios que levam o cliente certo até você.',
    itens: ['Meta Ads (Facebook & Instagram)', 'Google Ads & YouTube', 'TikTok & LinkedIn Ads', 'Otimização contínua e relatórios'],
    mockup: 'trafego',
  },
  {
    id: 'svc-social',
    titulo: 'Social Media',
    sub: 'Presença constante, conteúdo que conversa.',
    itens: ['Planejamento e calendário editorial', 'Posts, carrosséis e stories', 'Roteiros para Reels', 'Gestão de perfis e engajamento'],
    mockup: 'social',
  },
  {
    id: 'svc-sites',
    titulo: 'Sites & Landing Pages',
    sub: 'Páginas rápidas, bonitas e feitas para converter.',
    itens: ['Sites institucionais', 'Landing pages de alta conversão', 'E-commerce', 'Responsivos, rápidos e com SEO'],
    mockup: 'sites',
  },
  {
    id: 'svc-sistemas',
    titulo: 'Sistemas sob demanda',
    sub: 'Tecnologia feita do jeito que o seu negócio funciona.',
    itens: ['Sistemas web e painéis administrativos', 'CRMs e ferramentas internas', 'Integrações e APIs', 'Dashboards de indicadores'],
    mockup: 'sistemas',
  },
  {
    id: 'svc-identidade',
    titulo: 'Identidade Visual & Criativos',
    sub: 'Uma marca com cara, cor e personalidade.',
    itens: ['Logo e identidade visual', 'Criativos para anúncios', 'Apresentações e materiais de venda'],
    mockup: 'identidade',
  },
  {
    id: 'svc-automacao',
    titulo: 'Automação & CRM',
    sub: 'Nenhum lead esquecido, nenhuma venda perdida.',
    itens: ['Funis de venda e captação', 'Automação de WhatsApp e e-mail', 'Implantação de CRM'],
    mockup: 'automacao',
  },
];

export default function Servicos() {
  return (
    <section className="section" id="servicos">
      <div className="container services">
        <aside className="services__aside">
          <span className="eyebrow reveal">O que servimos</span>
          <TituloSecao>Um cardápio digital completo, numa mesa só.</TituloSecao>
          <p className="lead reveal">
            Chega de contratar um gestor de tráfego aqui, um social media ali e uma agência de sites
            acolá. Na Cuscuz, todas as frentes do seu digital conversam entre si e puxam para o
            mesmo lado. Escolha um serviço ou monte o combo ideal para o seu momento.
          </p>
          <a
            href={waLink('Olá, Cuscuz! Quero entender qual serviço faz mais sentido para o meu negócio.')}
            target="_blank"
            rel="noopener"
            className="btn btn--pill reveal"
          >
            Montar meu combo <span className="chevron">→</span>
          </a>
        </aside>

        <div className="services__list">
          {SERVICOS.map((s, i) => {
            const Mockup = MOCKUPS[s.mockup];
            return (
              <article key={s.id} className="service reveal" id={s.id}>
                <span className="service__n">/ {String(i + 1).padStart(2, '0')}</span>
                <div className="service__main">
                  <h3 className="service__title">{s.titulo}</h3>
                  <p className="service__sub">{s.sub}</p>
                  <div className="monolist monolist--rules">
                    {s.itens.map((item) => (
                      <span key={item}>{item}</span>
                    ))}
                  </div>
                </div>
                <div className="service__viz" aria-hidden="true">
                  <div className="vizm">
                    <Mockup />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
