'use client';

import { useEffect, useRef, useState } from 'react';
import { waLink } from './config';
import TituloSecao from './shared/TituloSecao';
import type { CenaApi, EstacaoId } from './maquina/cena';
import './Maquina.css';

/**
 * As cinco estações da máquina, na ordem do fluxo (post → venda).
 * `saida` é o que a estação entrega para a próxima (aparece na etiqueta 3D).
 */
const ESTACOES: { id: EstacaoId; nome: string; saida: string; desc: string }[] = [
  { id: 'social', nome: 'Social Media', saida: 'post', desc: 'Conteúdo que gera atenção e confiança na sua marca.' },
  { id: 'trafego', nome: 'Tráfego Pago', saida: 'anúncio', desc: 'Anúncios que levam o cliente certo até você.' },
  { id: 'site', nome: 'Site & Landing Page', saida: 'lead', desc: 'A página que transforma visita em contato.' },
  { id: 'automacao', nome: 'Automação & CRM', saida: 'conversa', desc: 'WhatsApp e CRM respondem e acompanham cada lead.' },
  { id: 'vendas', nome: 'Vendas & Sistemas', saida: 'venda', desc: 'Venda fechada e os números no seu painel.' },
];

type Estado = 'aguardando' | 'carregando' | 'pronta' | 'erro';

export default function Maquina() {
  const palcoRef = useRef<HTMLDivElement>(null);
  const cenaRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<CenaApi | null>(null);
  const [estado, setEstado] = useState<Estado>('aguardando');
  const [selecionada, setSelecionada] = useState<EstacaoId | null>(null);
  const [hover, setHover] = useState<EstacaoId | null>(null);

  // Só baixa o three.js quando a seção está chegando perto da tela.
  useEffect(() => {
    const palco = palcoRef.current;
    const host = cenaRef.current;
    const labels = labelsRef.current;
    if (!palco || !host || !labels) return;
    let cancelado = false;

    const io = new IntersectionObserver(
      async ([entrada]) => {
        if (!entrada?.isIntersecting) return;
        io.disconnect();
        setEstado('carregando');
        try {
          const [{ iniciarCena }] = await Promise.all([import('./maquina/cena'), document.fonts.ready]);
          if (cancelado) return;
          apiRef.current = iniciarCena(
            host,
            labels,
            ESTACOES.map(({ id, nome, saida }) => ({ id, nome, saida })),
            {
              fonte: getComputedStyle(palco).fontFamily,
              onHover: setHover,
              onSelect: (id) => setSelecionada((atual) => (atual === id ? null : id)),
              onReady: () => setEstado('pronta'),
              onErro: () => setEstado('erro'),
            },
          );
        } catch {
          if (!cancelado) setEstado('erro');
        }
      },
      { rootMargin: '400px 0px' },
    );
    io.observe(palco);
    return () => {
      cancelado = true;
      io.disconnect();
      apiRef.current?.destruir();
      apiRef.current = null;
    };
  }, []);

  useEffect(() => {
    apiRef.current?.focar(selecionada);
  }, [selecionada]);

  useEffect(() => {
    apiRef.current?.destacar(hover);
  }, [hover]);

  return (
    <section className="section" id="maquina">
      <div className="container maq">
        <div className="maq__info">
          <span className="eyebrow reveal">Como tudo se conecta</span>
          <TituloSecao>Uma máquina de vendas, montada peça por peça.</TituloSecao>
          <p className="lead reveal">
            Cada serviço da Cuscuz é uma estação. Juntas, elas transformam atenção em venda: o post
            vira anúncio, o anúncio vira lead, o lead vira conversa e a conversa vira dinheiro no
            caixa. Clique numa estação para ver de perto.
          </p>

          <ol className="maq__lista reveal">
            {ESTACOES.map((e, i) => {
              const ativa = selecionada === e.id || hover === e.id;
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    className={ativa ? 'maq__passo is-on' : 'maq__passo'}
                    aria-pressed={selecionada === e.id}
                    onClick={() => setSelecionada((atual) => (atual === e.id ? null : e.id))}
                    onMouseEnter={() => setHover(e.id)}
                    onMouseLeave={() => setHover(null)}
                  >
                    <span className="maq__num">{String(i + 1).padStart(2, '0')}</span>
                    <span className="maq__txt">
                      <strong>{e.nome}</strong>
                      <small>{e.desc}</small>
                    </span>
                    <span className="maq__out">{e.saida}</span>
                  </button>
                </li>
              );
            })}
          </ol>

          <a
            href={waLink('Olá, Cuscuz! Quero montar a minha máquina de vendas.')}
            target="_blank"
            rel="noopener"
            className="btn btn--primary reveal"
          >
            Montar a minha máquina <span className="chevron">→</span>
          </a>
        </div>

        <div className="maq__palco reveal" ref={palcoRef}>
          <div className="maq__cena" ref={cenaRef} role="img" aria-label="Máquina 3D com cinco estações: Social Media, Tráfego Pago, Site e Landing Page, Automação e CRM, e Vendas. Cards percorrem a esteira de uma estação à outra." />
          <div className="maq__labels" ref={labelsRef} />

          <div className={`maq__estado maq__estado--${estado}`} aria-hidden={estado === 'pronta'}>
            {estado === 'erro' ? (
              <p>Não foi possível exibir a animação 3D neste navegador.</p>
            ) : (
              <>
                <i />
                <span>Montando a máquina…</span>
              </>
            )}
          </div>

          <div className="maq__dica" aria-hidden="true">
            {selecionada ? (
              <button type="button" onClick={() => setSelecionada(null)}>
                ← Vista geral
              </button>
            ) : (
              <>
                <span className="maq__dica-mouse">Arraste para girar · clique numa estação</span>
                <span className="maq__dica-toque">Toque numa estação para ver de perto</span>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
