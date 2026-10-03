'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Título de seção (h2) que "acende" palavra por palavra conforme a rolagem.
 * Uso: <TituloSecao>Um cardápio digital completo, numa mesa só.</TituloSecao>
 */
export default function TituloSecao({ children }: { children: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const [ativo, setAtivo] = useState(false);
  const [acesas, setAcesas] = useState(0);
  const palavras = children.split(/\s+/).filter(Boolean);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setAtivo(true);
    let tick = false;
    const update = () => {
      tick = false;
      const el = ref.current;
      if (!el) return;
      const vh = window.innerHeight;
      const r = el.getBoundingClientRect();
      // 0 quando o título entra por baixo, 1 quando chega a ~45% da tela
      const p = Math.min(1, Math.max(0, (vh * 0.92 - r.top) / (vh * 0.47)));
      setAcesas(Math.round(p * palavras.length));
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
  }, [palavras.length]);

  return (
    <h2 ref={ref} className="h2 reveal">
      <span className={ativo ? 'word-reveal' : undefined}>
        {palavras.map((p, i) => (
          <span key={i}>
            <span className={i < acesas ? 'w on' : 'w'}>{p}</span>
            {i < palavras.length - 1 ? ' ' : null}
          </span>
        ))}
      </span>
    </h2>
  );
}
