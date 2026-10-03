import type { Metadata } from 'next';
import Link from 'next/link';
import PaginaLegal, { DadosEmpresa, type SecaoLegal } from '@/components/Landing/PaginaLegal';
import { CONTATO, EMPRESA } from '@/components/Landing/config';

export const metadata: Metadata = {
  title: { absolute: 'Termos de Uso — Cuscuz com Marketing' },
  description:
    'Condições de uso do site da Cuscuz Com Marketing: regras de navegação, orçamentos, propriedade intelectual e responsabilidades.',
  alternates: { canonical: '/termos' },
};

const ATUALIZADO_EM = '2 de outubro de 2026';
const email = <a href={`mailto:${CONTATO.email}`}>{CONTATO.email}</a>;

const SECOES: SecaoLegal[] = [
  {
    id: 'aceitacao',
    titulo: 'Aceitação dos termos',
    conteudo: (
      <p>
        Estes Termos de Uso regem o acesso e o uso do site da Cuscuz Com Marketing. Ao navegar pelo
        site, você declara que leu e concorda com estes termos e com a nossa{' '}
        <Link href="/privacidade">Política de Privacidade</Link>. Se não concordar, recomendamos
        que não utilize o site.
      </p>
    ),
  },
  {
    id: 'quem-somos',
    titulo: 'Quem somos',
    conteudo: (
      <>
        <p>
          O site é mantido pela <strong>{EMPRESA.razaoSocial}</strong>, {EMPRESA.naturezaJuridica.toLowerCase()},
          inscrita no CNPJ sob o nº {EMPRESA.cnpj}, agência de marketing digital que presta serviços
          de tráfego pago, social media, criação de sites e landing pages, sistemas sob demanda,
          identidade visual e automação.
        </p>
        <DadosEmpresa />
      </>
    ),
  },
  {
    id: 'uso-do-site',
    titulo: 'Uso do site',
    conteudo: (
      <>
        <p>
          O site serve para apresentar a Cuscuz, os nossos serviços e o nosso portfólio, e para
          facilitar o seu contato com a gente. Ao usá-lo, você se compromete a não:
        </p>
        <ul>
          <li>usar o site para fins ilegais, fraudulentos ou que violem direitos de terceiros;</li>
          <li>enviar informações falsas ou se passar por outra pessoa ou empresa;</li>
          <li>tentar acessar áreas restritas, sistemas internos ou dados sem autorização;</li>
          <li>
            interferir no funcionamento do site, inclusive com vírus, robôs, sobrecarga proposital
            ou coleta automatizada de conteúdo;
          </li>
          <li>copiar, reproduzir ou explorar comercialmente o conteúdo do site sem autorização.</li>
        </ul>
        <p>
          A área restrita do site é de uso exclusivo da equipe da Cuscuz. Tentativas de acesso
          indevido podem ser registradas e comunicadas às autoridades.
        </p>
      </>
    ),
  },
  {
    id: 'orcamentos',
    titulo: 'Orçamentos, propostas e contratação',
    conteudo: (
      <>
        <p>
          As descrições de serviços, etapas e entregáveis apresentadas no site têm caráter{' '}
          <strong>informativo</strong>. Escopo, prazos, valores e condições de cada projeto são
          definidos em <strong>proposta comercial e contrato próprios</strong>, que prevalecem sobre
          o conteúdo do site.
        </p>
        <p>
          O formulário de orçamento não cria nenhum vínculo: ele apenas prepara uma mensagem para
          você enviar pelo WhatsApp. O início de uma conversa ou o envio de uma proposta não obriga
          você nem a Cuscuz a contratar.
        </p>
      </>
    ),
  },
  {
    id: 'resultados',
    titulo: 'Resultados e investimento em mídia',
    conteudo: (
      <>
        <p>
          Marketing digital envolve fatores que não estão sob o nosso controle, como as regras e os
          algoritmos das plataformas, a concorrência, o mercado, a sazonalidade e as decisões do
          próprio cliente. Por isso, <strong>não garantimos resultados específicos</strong> de
          vendas, faturamento, alcance, seguidores ou posição em buscadores. Nosso compromisso é com
          a estratégia, a execução e a otimização contínua, com relatórios transparentes.
        </p>
        <p>
          O investimento em mídia (verba dos anúncios) é pago diretamente às plataformas, como
          Meta, Google e TikTok, e <strong>não está incluído</strong> nos honorários da Cuscuz,
          salvo se a proposta disser o contrário.
        </p>
      </>
    ),
  },
  {
    id: 'propriedade-intelectual',
    titulo: 'Propriedade intelectual',
    conteudo: (
      <>
        <p>
          A marca, o nome, os logotipos, a identidade visual, os textos, as ilustrações, o layout e
          o código deste site pertencem à Cuscuz Com Marketing ou são usados com autorização, e são
          protegidos pela Lei nº 9.279/1996 (Propriedade Industrial) e pela Lei nº 9.610/1998
          (Direitos Autorais). É proibido usá-los sem autorização prévia e por escrito.
        </p>
        <p>
          Marcas, logotipos e trabalhos de clientes exibidos no portfólio pertencem aos seus
          respectivos titulares e aparecem aqui apenas para ilustrar projetos que realizamos. A
          titularidade das entregas feitas para cada cliente é definida no contrato de cada projeto.
        </p>
      </>
    ),
  },
  {
    id: 'links-externos',
    titulo: 'Links e serviços de terceiros',
    conteudo: (
      <p>
        O site tem links para serviços de terceiros, como WhatsApp, Instagram e plataformas de
        clientes. Não temos controle sobre esses serviços e não respondemos pelo conteúdo, pela
        disponibilidade ou pelas práticas de privacidade deles. O uso desses serviços segue os
        termos e as políticas de cada um.
      </p>
    ),
  },
  {
    id: 'responsabilidade',
    titulo: 'Disponibilidade e responsabilidade',
    conteudo: (
      <>
        <p>
          Trabalhamos para manter o site no ar e com informações corretas e atualizadas, mas ele
          pode ficar temporariamente indisponível por manutenção, falhas técnicas ou motivos alheios
          à nossa vontade. Também podemos alterar, suspender ou remover conteúdos a qualquer momento.
        </p>
        <p>
          Na medida permitida pela lei, a Cuscuz não se responsabiliza por danos decorrentes de
          indisponibilidade do site, de uso indevido por terceiros ou de decisões tomadas apenas com
          base no conteúdo informativo das páginas. Nada nestes termos afasta direitos garantidos ao
          consumidor pelo Código de Defesa do Consumidor (Lei nº 8.078/1990).
        </p>
      </>
    ),
  },
  {
    id: 'privacidade',
    titulo: 'Privacidade',
    conteudo: (
      <p>
        O tratamento de dados pessoais feito por meio do site e dos nossos canais de atendimento
        está descrito na nossa <Link href="/privacidade">Política de Privacidade</Link>, que faz
        parte destes termos.
      </p>
    ),
  },
  {
    id: 'alteracoes',
    titulo: 'Alterações destes termos',
    conteudo: (
      <p>
        Podemos atualizar estes termos a qualquer momento. A versão em vigor é sempre a publicada
        nesta página, com a data da última atualização no topo. Continuar usando o site depois de
        uma atualização significa concordar com a nova versão.
      </p>
    ),
  },
  {
    id: 'lei-e-foro',
    titulo: 'Lei aplicável e foro',
    conteudo: (
      <p>
        Estes termos são regidos pelas leis da República Federativa do Brasil. Fica eleito o foro
        da Comarca de {EMPRESA.endereco.cidade}/{EMPRESA.endereco.uf} para resolver eventuais
        conflitos, ressalvado o direito do consumidor de propor ação no foro do próprio domicílio.
      </p>
    ),
  },
  {
    id: 'contato',
    titulo: 'Contato',
    conteudo: (
      <>
        <p>Dúvidas sobre estes termos podem ser enviadas para {email} ou por correspondência.</p>
        <DadosEmpresa />
      </>
    ),
  },
];

export default function TermosPage() {
  return (
    <PaginaLegal
      eyebrow="Informações legais"
      titulo="Termos de Uso"
      resumo={
        <p>
          As regras para usar o nosso site: o que você pode fazer por aqui, como funcionam
          orçamentos e propostas, a quem pertence o conteúdo e quais são as responsabilidades de
          cada lado.
        </p>
      }
      atualizadoEm={ATUALIZADO_EM}
      secoes={SECOES}
    />
  );
}
