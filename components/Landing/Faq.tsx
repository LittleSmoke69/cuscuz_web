import TituloSecao from './shared/TituloSecao';
import './Faq.css';

const PERGUNTAS = [
  {
    p: 'Preciso contratar todos os serviços juntos?',
    r: 'Não. Você pode contratar um serviço específico, como só tráfego pago ou só um site, ou combinar várias frentes. Na reunião de diagnóstico indicamos o que faz mais sentido para o seu momento.',
  },
  {
    p: 'A verba dos anúncios está inclusa no valor?',
    r: 'O investimento em mídia é pago diretamente às plataformas (Meta, Google, TikTok etc.) e é definido junto com você, de acordo com seus objetivos. O valor da Cuscuz corresponde à gestão, estratégia e otimização das campanhas.',
  },
  {
    p: 'Em quanto tempo eu começo a ver resultados?',
    r: 'Depende do serviço, do mercado e do ponto de partida. Campanhas de tráfego costumam gerar dados nas primeiras semanas, enquanto conteúdo e SEO constroem resultado de forma mais gradual. Tudo isso fica claro na proposta.',
  },
  {
    p: 'Quanto tempo leva para criar um site ou sistema?',
    r: 'Cada projeto tem um escopo diferente. Depois do diagnóstico, definimos um cronograma com etapas e datas de entrega, e você acompanha cada fase até o lançamento.',
  },
  {
    p: 'Como eu acompanho o que está sendo feito?',
    r: 'Você tem um canal direto com a equipe, aprova as entregas antes de irem ao ar e recebe relatórios periódicos, além de reuniões de alinhamento para analisar os resultados juntos.',
  },
  {
    p: 'Como faço para contratar a Cuscuz?',
    r: 'É só clicar em "Solicitar orçamento" ou preencher o formulário abaixo. A gente conversa, agenda o diagnóstico e monta uma proposta sob medida para você.',
  },
];

export default function Faq() {
  return (
    <section className="section" id="duvidas">
      <div className="container faqwrap">
        <div className="faqwrap__head">
          <span className="eyebrow reveal">Dúvidas</span>
          <TituloSecao>Tem dúvida? Aqui estão as respostas.</TituloSecao>
          <p className="lead reveal">
            Se ainda ficou alguma pergunta sobre como trabalhamos, é só chamar. Mas talvez ela já
            esteja respondida aqui.
          </p>
        </div>
        <div className="faq reveal">
          {PERGUNTAS.map((item) => (
            <details key={item.p} className="faq__item">
              <summary>{item.p}</summary>
              <p>{item.r}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
