'use client';

import { useEffect, useState } from 'react';
import { CONTATO, MSG_ORCAMENTO, SERVICOS_MENU, waLink } from './config';
import { IconeEmail, IconeInstagram, IconeWhatsApp } from './shared/icones';
import './Navbar.css';

const LINKS = [
  { href: '/#top', label: 'Home' },
  { href: '/#servicos', label: 'Serviços' },
  { href: '/#maquina', label: 'A máquina' },
  { href: '/#processo', label: 'Como funciona' },
  { href: '/#sobre', label: 'Sobre' },
  { href: '/#lideranca', label: 'Liderança' },
  { href: '/#portfolio', label: 'Portfólio' },
  { href: '/#duvidas', label: 'Dúvidas' },
  { href: '/#contato', label: 'Contato' },
];

function alternarTema() {
  const html = document.documentElement;
  const proximo = html.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
  html.setAttribute('data-theme', proximo);
  // mantém o painel (que usa a classe .dark) no mesmo tema
  html.classList.toggle('dark', proximo === 'dark');
  try {
    localStorage.setItem('cuscuz-theme', proximo);
  } catch {}
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', proximo === 'light' ? '#ffffff' : '#030D24');
}

export default function Navbar() {
  const [rolou, setRolou] = useState(false);
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    const onScroll = () => setRolou(window.scrollY > 30);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setAberto(false);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('keydown', onKey);
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const fechar = () => setAberto(false);
  const classes = ['nav', rolou && 'is-scrolled', aberto && 'is-menu'].filter(Boolean).join(' ');

  return (
    <>
      <div className={aberto ? 'mscrim is-on' : 'mscrim'} aria-hidden="true" onClick={fechar} />

      <header className={classes}>
        <div className="container nav__inner">
          <div className="nav__l">
            <button
              className="mtrig"
              aria-expanded={aberto}
              aria-controls="mpanel"
              onClick={() => setAberto((v) => !v)}
            >
              <span className="mtrig__dots" aria-hidden="true">
                <i /><i /><i /><i />
              </span>
              <span className="mtrig__lbl">Menu</span>
            </button>
            <button className="themebtn" type="button" aria-label="Alternar tema claro e escuro" onClick={alternarTema}>
              <svg className="i-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
              </svg>
              <svg className="i-moon" viewBox="0 0 24 24" fill="currentColor">
                <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
              </svg>
            </button>
          </div>

          <a className="brand" href="/#top" aria-label="Cuscuz com Marketing — início">
            <img className="brand__logo logo--dark" src="/landing/logo-cuscuz-amarelo.png" alt="Cuscuz com Marketing" width={799} height={271} />
            <img className="brand__logo logo--light" src="/landing/logo-cuscuz-azul.png" alt="" width={781} height={264} />
          </a>

          <div className="nav__r">
            <a className="wabtn" href={waLink(MSG_ORCAMENTO)} target="_blank" rel="noopener">
              <span className="wabtn__ico" aria-hidden="true">
                <IconeWhatsApp />
              </span>
              <span className="wabtn__t wabtn__t--full">Solicitar orçamento</span>
              <span className="wabtn__t wabtn__t--short">Orçamento</span>
            </a>
          </div>
        </div>

        {aberto && (
          <div className="mpanel" id="mpanel">
            <div className="mp">
              <div className="mp__l">
                <nav className="mp__links" aria-label="Principal">
                  {LINKS.map((l) => (
                    <a key={l.href} href={l.href} onClick={fechar}>
                      {l.label}
                    </a>
                  ))}
                </nav>
                <div className="mp__card">
                  <div className="mp__idrow">
                    <span className="mp__av">
                      <img src="/landing/cuscuz-c.png" alt="" />
                    </span>
                    <span className="mp__txt">
                      <span className="mp__name">
                        <i aria-hidden="true" />
                        Cuscuz com Marketing
                      </span>
                      <span className="mp__role">Agência de marketing digital</span>
                    </span>
                  </div>
                  <div className="mp__social">
                    <a href={CONTATO.instagram} target="_blank" rel="noopener" aria-label="Instagram">
                      <IconeInstagram />
                    </a>
                    <a href={`mailto:${CONTATO.email}`} aria-label="E-mail">
                      <IconeEmail />
                    </a>
                  </div>
                </div>
              </div>
              <div className="mp__r">
                <span className="mp__label">O que servimos</span>
                {SERVICOS_MENU.map((s, i) => (
                  <a key={s.id} className="mp__svc" href={`/#${s.id}`} onClick={fechar}>
                    <b>{String(i + 1).padStart(2, '0')}</b>
                    {s.nome}
                    <span>→</span>
                  </a>
                ))}
              </div>
            </div>
          </div>
        )}
      </header>
    </>
  );
}
