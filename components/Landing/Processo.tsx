'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { waLink } from './config';
import TituloSecao from './shared/TituloSecao';
import './Processo.css';

const svg = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

const ETAPAS = [
  {
    titulo: 'Primeiro contato',
    desc: 'Você chama a gente no WhatsApp ou preenche o formulário do site. Numa conversa rápida, entendemos seu momento, seu objetivo e o que você está buscando.',
    recebe: ['Retorno ágil', 'Reunião agendada'],
    icone: svg(<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />),
  },
  {
    titulo: 'Reunião de diagnóstico',
    desc: 'Uma call para mergulhar no seu negócio: público, concorrência, metas, canais atuais e gargalos. Aqui a gente escuta mais do que fala, para indicar o caminho certo.',
    recebe: ['Leitura do cenário', 'Oportunidades mapeadas'],
    icone: svg(<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>),
  },
  {
    titulo: 'Proposta sob medida',
    desc: 'Montamos um plano feito para você, com escopo, entregáveis, prazos e investimento. Nada de pacote engessado: tudo explicado com clareza para você decidir com segurança.',
    recebe: ['Proposta detalhada', 'Cronograma', 'Investimento claro'],
    icone: svg(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></>),
  },
  {
    titulo: 'Onboarding & kickoff',
    desc: 'Proposta aprovada e contrato assinado, organizamos acessos, briefing completo e um canal direto com o time. Na reunião de kickoff, alinhamos metas, expectativas e o cronograma.',
    recebe: ['Briefing completo', 'Canal direto com a equipe'],
    icone: svg(<path d="M20 6 9 17l-5-5" />),
  },
  {
    titulo: 'Planejamento & execução',
    desc: 'Estratégia definida, mão na massa: campanhas no ar, conteúdos produzidos, site ou sistema em desenvolvimento. Cada entrega passa pela sua aprovação antes de ir ao ar.',
    recebe: ['Entregas por etapa', 'Aprovações claras'],
    icone: svg(<><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" /></>),
  },
  {
    titulo: 'Acompanhamento & otimização',
    desc: 'Acompanhamos os números de perto, enviamos relatórios periódicos e fazemos reuniões de resultado para otimizar o que pode melhorar e escalar o que já funciona.',
    recebe: ['Relatórios de resultado', 'Reuniões de alinhamento'],
    icone: svg(<path d="M4 18V9M10 18V5M16 18v-6M22 18H2" />),
  },
];

export default function Processo() {
  const timelineRef = useRef<HTMLDivElement>(null);

  // Trilho que enche e etapas que acendem conforme a rolagem
  useEffect(() => {
    const tl = timelineRef.current;
    if (!tl) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fill = tl.querySelector<HTMLElement>('.timeline__fill');
    const steps = [...tl.querySelectorAll<HTMLElement>('.tstep')];
    let tick = false;
    const update = () => {
      tick = false;
      const mark = window.innerHeight * 0.6; // linha de leitura: 60% da altura da tela
      const r = tl.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (mark - r.top) / r.height));
      fill?.style.setProperty('--fill', (p * 100).toFixed(2) + '%');
      steps.forEach((s) => {
        const node = s.querySelector('.tstep__node')!.getBoundingClientRect();
        s.classList.toggle('is-active', node.top + node.height / 2 < mark || reduced);
      });
    };
    const onScroll = () => {
      if (!tick) {
        tick = true;
        requestAnimationFrame(update);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', update);
    update();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', update);
    };
  }, []);

  return (
    <section className="section" id="processo">
      <div className="container section__head">
        <span className="eyebrow reveal">Como funciona</span>
        <TituloSecao>Do primeiro &quot;oi&quot; ao resultado, sem mistério.</TituloSecao>
        <p className="lead reveal">
          Nosso processo comercial é transparente do começo ao fim. Você sabe exatamente o que
          acontece em cada etapa, o que recebe e quais são os próximos passos.
        </p>
      </div>

      <div className="container timeline" ref={timelineRef}>
        <span className="timeline__rail" aria-hidden="true">
          <i className="timeline__fill" />
        </span>

        {ETAPAS.map((e, i) => {
          const n = String(i + 1).padStart(2, '0');
          return (
            <article key={e.titulo} className="tstep">
              <span className="tstep__node" aria-hidden="true">{n}</span>
              <div className="tstep__card">
                <div className="tstep__top">
                  <span className="bt__icon">{e.icone}</span>
                  <span className="bt__num">Etapa {n}</span>
                </div>
                <h3 className="tstep__title">{e.titulo}</h3>
                <p className="tstep__desc">{e.desc}</p>
                <div className="tstep__out">
                  <span className="tstep__lbl">Você recebe</span>
                  <div className="bt__chips">
                    {e.recebe.map((r) => (
                      <span key={r}>{r}</span>
                    ))}
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <div className="container">
        <div className="bt bt--cta reveal">
          <div className="bt__ctatext">
            <h3>Pronto para dar o primeiro passo?</h3>
            <p>A etapa 01 leva só uma mensagem. O resto, a gente conduz com você.</p>
          </div>
          <a
            href={waLink('Olá, Cuscuz! Quero começar pela etapa 01 e agendar meu diagnóstico.')}
            target="_blank"
            rel="noopener"
            className="btn btn--primary"
          >
            Começar agora <span className="chevron">→</span>
          </a>
        </div>
      </div>
    </section>
  );
}
