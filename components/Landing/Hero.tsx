'use client';

import { useEffect, useRef, type CSSProperties } from 'react';
import { MSG_ORCAMENTO, waLink } from './config';
import './Hero.css';

/** Selos flutuantes ao redor do título. x/y = posição; depth = força do parallax. */
const BADGES = [
  { label: 'Tráfego Pago', x: -420, y: -150, depth: 26 },
  { label: 'Social Media', x: 440, y: -160, depth: -30 },
  { label: 'Sites & LPs', x: -450, y: 150, depth: 34 },
  { label: 'Sistemas sob demanda', x: 440, y: 175, depth: -22 },
];

export default function Hero() {
  const heroRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const badgesRef = useRef<HTMLDivElement>(null);

  // Badges: parallax com o mouse
  useEffect(() => {
    const list = [...(badgesRef.current?.querySelectorAll<HTMLElement>('.hbadge') ?? [])];
    if (!list.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let mx = 0, my = 0, raf = 0;
    const apply = () => {
      raf = 0;
      list.forEach((b) => {
        const d = parseFloat(b.dataset.depth ?? '') || 0;
        b.style.setProperty('--px', (mx * d).toFixed(1) + 'px');
        b.style.setProperty('--pym', (my * d).toFixed(1) + 'px');
      });
    };
    const onMove = (e: MouseEvent) => {
      mx = e.clientX / window.innerWidth - 0.5;
      my = e.clientY / window.innerHeight - 0.5;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  // Linhas fluindo que reagem ao mouse
  useEffect(() => {
    const canvas = canvasRef.current;
    const hero = heroRef.current;
    if (!canvas || !hero || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const isLight = () => document.documentElement.getAttribute('data-theme') === 'light';

    type Linha = { baseY: number; phase: number; amp: number; alpha: number };
    let W = 0, H = 0, cols = 0;
    let lines: Linha[] = [];
    const LINE_GAP = 24, STEP = 16;
    const mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999, active: false };

    const build = () => {
      lines = [];
      const n = Math.ceil(H / LINE_GAP) + 2;
      for (let i = 0; i < n; i++) {
        const baseY = i * LINE_GAP;
        const vpos = H ? baseY / H : 0;
        const fade = Math.min(1, Math.max(0, (vpos - 0.5) / 0.36)); // só na metade de baixo
        if (fade <= 0.001) continue;
        lines.push({ baseY, phase: i * 0.5, amp: 6 + vpos * 30, alpha: fade * 0.3 });
      }
    };
    const resize = () => {
      const r = hero.getBoundingClientRect();
      W = r.width;
      H = r.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(W / STEP) + 1;
      build();
    };

    let t = 0, raf = 0, running = false;
    const sigma = 190, sig2 = 2 * sigma * sigma, lift = 92;
    const frame = () => {
      t += 0.006;
      mouse.x += (mouse.tx - mouse.x) * 0.08;
      mouse.y += (mouse.ty - mouse.y) * 0.08;
      ctx.clearRect(0, 0, W, H);
      const light = isLight();
      ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
      const col = light ? '3, 13, 36' : '253, 217, 44';
      const amp = light ? 0.45 : 1;
      ctx.lineWidth = 1.1;
      for (const L of lines) {
        ctx.beginPath();
        let px = 0, py = 0;
        for (let c = 0; c <= cols; c++) {
          const x = c * STEP;
          let y =
            L.baseY +
            L.amp * Math.sin(x * 0.006 + t * 1.2 + L.phase) +
            L.amp * 0.5 * Math.sin(x * 0.013 - t * 0.8 + L.phase * 1.7);
          if (mouse.active) {
            const dx = x - mouse.x, dy = L.baseY - mouse.y;
            y -= lift * Math.exp(-(dx * dx + dy * dy) / sig2);
          }
          if (c === 0) ctx.moveTo(x, y);
          else ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
          px = x;
          py = y;
        }
        let a = L.alpha;
        if (mouse.active) {
          const d = L.baseY - mouse.y;
          a += 0.22 * Math.exp(-(d * d) / sig2);
        }
        ctx.strokeStyle = `rgba(${col}, ${(a * amp).toFixed(3)})`;
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
      raf = requestAnimationFrame(frame);
    };
    const start = () => {
      if (!running) {
        running = true;
        raf = requestAnimationFrame(frame);
      }
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };
    const io = new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? start() : stop())), { threshold: 0 });
    io.observe(hero);
    const onMove = (e: MouseEvent) => {
      const r = hero.getBoundingClientRect();
      mouse.tx = e.clientX - r.left;
      mouse.ty = e.clientY - r.top;
      mouse.active = e.clientY >= r.top && e.clientY <= r.bottom;
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('resize', resize);
    resize();
    return () => {
      stop();
      io.disconnect();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <section className="hero" ref={heroRef}>
      <div className="hero__bg" aria-hidden="true">
        <canvas className="hero__lines" ref={canvasRef} />
      </div>

      <div className="hero__badges" aria-hidden="true" ref={badgesRef}>
        {BADGES.map((b) => (
          <span
            key={b.label}
            className="hbadge"
            style={{ '--x': `${b.x}px`, '--y': `${b.y}px` } as CSSProperties}
            data-depth={b.depth}
          >
            <i />
            {b.label}
          </span>
        ))}
      </div>

      <div className="container hero__inner">
        <span className="statuspill reveal">
          <i />
          Agenda aberta para novos projetos
        </span>
        <h1 className="hero__title reveal">
          Marketing digital
          <br />
          com <span className="serif grad">sustância.</span>
        </h1>
        <p className="hero__text reveal">
          Na Cuscuz, tráfego pago, social media, criação de sites e sistemas sob demanda trabalham
          juntos, numa só equipe, com uma meta só: fazer o seu negócio{' '}
          <span className="serif">vender mais</span>.
        </p>
        <div className="hero__actions reveal">
          <a href={waLink(MSG_ORCAMENTO)} target="_blank" rel="noopener" className="btn btn--primary">
            Solicitar orçamento <span className="chevron">→</span>
          </a>
          <a href="#processo" className="btn btn--ghost">
            Ver como funciona <span className="chevron">→</span>
          </a>
        </div>
      </div>

      <a className="scrollcue" href="#servicos" aria-label="Rolar para ver os serviços">
        <span className="scrollcue__txt">Role para explorar</span>
        <span className="scrollcue__line">
          <i />
        </span>
      </a>
    </section>
  );
}
