import type { CSSProperties } from 'react';

/**
 * Mini-ilustrações animadas de cada serviço (decorativas).
 * Cada uma é escolhida pelo campo `mockup` em Servicos.tsx.
 */

const h = (v: string) => ({ '--h': v }) as CSSProperties;

function Trafego() {
  return (
    <div className="mkads">
      <div className="mkads__head">
        <span className="mklive"><i />campanha ativa</span>
        <span className="pill pill--soft">últimos 30 dias</span>
      </div>
      <div className="mkads__chart">
        {['28%', '36%', '33%', '48%', '55%', '52%', '68%', '76%', '88%'].map((v, i) => (
          <i key={i} style={h(v)} />
        ))}
        <svg className="mkads__line" viewBox="0 0 100 40" preserveAspectRatio="none">
          <path d="M0 34 L12 30 L25 31 L37 24 L50 20 L62 21 L75 13 L87 9 L100 3" />
        </svg>
      </div>
      <div className="mkads__row">
        <span className="pill pill--accent">ROAS ↑</span>
        <span className="pill pill--soft">CPA ↓</span>
        <span className="pill pill--ghost">+ escala</span>
      </div>
    </div>
  );
}

function Social() {
  return (
    <div className="mksocial">
      <div className="mksocial__prof">
        <span className="mksocial__av" />
        <div>
          <span className="bar" style={{ width: 84 }} />
          <span className="bar" style={{ width: 52, opacity: 0.5 }} />
        </div>
        <span className="pill pill--accent" style={{ marginLeft: 'auto' }}>seguir</span>
      </div>
      <div className="mksocial__grid">
        <i /><i /><i /><i /><i /><i />
      </div>
      <span className="mksocial__heart">♥</span>
    </div>
  );
}

function Sites() {
  return (
    <div className="mkweb">
      <span className="mkweb__cursor" />
      <div className="mkweb__bar">
        <span className="mkweb__tl"><i /><i /><i /></span>
        <span className="mkweb__url">seusite.com.br</span>
      </div>
      <div className="mkweb__body">
        <span className="bar" style={{ width: '46%', height: 9 }} />
        <span className="bar" style={{ width: '70%', opacity: 0.5 }} />
        <span className="bar" style={{ width: '58%', opacity: 0.5 }} />
        <div className="mkweb__row">
          <span className="pill pill--accent mkweb__cta">quero comprar</span>
          <span className="pill pill--soft">saiba mais</span>
        </div>
        <div className="mkweb__cards"><i /><i /><i /></div>
      </div>
    </div>
  );
}

function Sistemas() {
  return (
    <div className="mkcode">
      <div className="mktabs">
        <span className="tab tab--on">app.js</span>
        <span className="tab">api</span>
        <span className="tab">painel</span>
      </div>
      <div className="mkcode__lines">
        <span><b>const</b> pedido = <em>await</em> api.criar()</span>
        <span><b>if</b> (pedido.ok) crm.atualizar()</span>
        <span>notificar(<em>&apos;whatsapp&apos;</em>)</span>
        <span className="mkcode__caret">deploy concluído ✓</span>
      </div>
    </div>
  );
}

function Identidade() {
  return (
    <div className="mkbrand">
      <div className="mkbrand__head">
        <span className="mkbrand__mark" />
        <div className="mkbrand__nm">
          <span className="bar" style={{ width: 98 }} />
          <span className="bar" style={{ width: 62, opacity: 0.5 }} />
        </div>
        <span className="pill pill--soft" style={{ marginLeft: 'auto' }}>Aa</span>
      </div>
      <div className="mkbrand__pal">
        <span className="swq s1" /><span className="swq s2" /><span className="swq s3" /><span className="swq s4" />
        <span className="pill pill--ghost">+ cor</span>
      </div>
    </div>
  );
}

function Automacao() {
  return (
    <div className="mkflow">
      <span className="mkflow__node">lead</span>
      <span className="mkflow__link"><i /></span>
      <span className="mkflow__node">whatsapp</span>
      <span className="mkflow__link"><i /></span>
      <span className="mkflow__node mkflow__node--on">venda ✓</span>
    </div>
  );
}

export const MOCKUPS = {
  trafego: Trafego,
  social: Social,
  sites: Sites,
  sistemas: Sistemas,
  identidade: Identidade,
  automacao: Automacao,
};

export type TipoMockup = keyof typeof MOCKUPS;
