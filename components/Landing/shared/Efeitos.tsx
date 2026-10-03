'use client';

import { useEffect, useRef } from 'react';

/**
 * Efeitos globais da landing:
 * - `.reveal` / `.service` aparecem ao entrar na tela (com cascata entre irmãos);
 * - brilho amarelo seguindo o cursor (só desktop, tema escuro).
 * Fica no fim da página para rodar depois que todas as seções montaram.
 */
export default function Efeitos() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Reveal ao rolar
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>('.lp .reveal, .lp .service');
    if (!('IntersectionObserver' in window)) {
      els.forEach((el) => el.classList.add('is-in'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('is-in');
            io.unobserve(e.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
    );
    els.forEach((el) => {
      const sibs = [...(el.parentElement?.children ?? [])].filter((c) => c.classList.contains('reveal'));
      const i = sibs.indexOf(el);
      if (i > 0) el.style.setProperty('--d', Math.min(i, 5) * 0.07 + 's');
      io.observe(el);
    });
    return () => io.disconnect();
  }, []);

  // Brilho seguindo o cursor
  useEffect(() => {
    const cv = canvasRef.current;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!cv || reduced || !window.matchMedia('(pointer: fine)').matches) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const isLight = () => document.documentElement.getAttribute('data-theme') === 'light';

    let w = 0;
    let h = 0;
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();

    let mx = -999, my = -999, hx = -999, hy = -999, idle = 999, raf = 0;
    const frame = () => {
      ctx.clearRect(0, 0, w, h);
      idle++;
      if (isLight() || idle > 60) {
        raf = 0;
        return;
      }
      hx += (mx - hx) * 0.16;
      hy += (my - hy) * 0.16;
      const a = Math.max(0, 1 - idle / 60);
      const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, 110);
      g.addColorStop(0, `rgba(253, 217, 44, ${0.1 * a})`);
      g.addColorStop(0.5, `rgba(253, 217, 44, ${0.035 * a})`);
      g.addColorStop(1, 'rgba(253, 217, 44, 0)');
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(hx, hy, 110, 0, Math.PI * 2);
      ctx.fill();
      raf = requestAnimationFrame(frame);
    };
    const onMove = (e: MouseEvent) => {
      if (hx < -900) {
        hx = e.clientX;
        hy = e.clientY;
      }
      mx = e.clientX;
      my = e.clientY;
      idle = 0;
      if (!raf) raf = requestAnimationFrame(frame);
    };
    window.addEventListener('resize', fit);
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => {
      window.removeEventListener('resize', fit);
      window.removeEventListener('mousemove', onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  return <canvas ref={canvasRef} className="cursorfx" aria-hidden="true" />;
}
