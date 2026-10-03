'use client';

import { useEffect, useState } from 'react';
import './Preloader.css';

/** Tempo mínimo (ms) que a marca fica na tela, mesmo se a página carregar antes. */
const TEMPO_MINIMO = 1300;

export default function Preloader() {
  const [saindo, setSaindo] = useState(false);
  const [oculto, setOculto] = useState(false);

  useEffect(() => {
    const inicio = performance.now();
    let feito = false;
    const timers: number[] = [];
    const ir = () => {
      if (feito) return;
      feito = true;
      const espera = Math.max(0, TEMPO_MINIMO - (performance.now() - inicio));
      timers.push(
        window.setTimeout(() => {
          setSaindo(true);
          timers.push(window.setTimeout(() => setOculto(true), 700));
        }, espera),
      );
    };
    if (document.readyState === 'complete') ir();
    else window.addEventListener('load', ir);
    timers.push(window.setTimeout(ir, 6000));
    return () => {
      window.removeEventListener('load', ir);
      timers.forEach(clearTimeout);
    };
  }, []);

  if (oculto) return null;

  return (
    <div className={saindo ? 'preloader is-done' : 'preloader'} aria-hidden="true">
      <div className="preloader__inner">
        <span className="preloader__ring" />
        <img className="preloader__mark" src="/landing/cuscuz-wordmark.png" alt="" width={799} height={184} />
        <span className="preloader__bar">
          <i />
        </span>
      </div>
    </div>
  );
}
