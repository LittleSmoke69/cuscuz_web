import type { Metadata } from 'next';
import Link from 'next/link';
import PaginaLegal, { DadosEmpresa, type SecaoLegal } from '@/components/Landing/PaginaLegal';
import { CONTATO, EMPRESA } from '@/components/Landing/config';

export const metadata: Metadata = {
  title: { absolute: 'Política de Privacidade — Cuscuz com Marketing' },
  description:
    'Como a Cuscuz Com Marketing coleta, usa, armazena e protege dados pessoais, em conformidade com a Lei Geral de Proteção de Dados (LGPD).',
  alternates: { canonical: '/privacidade' },
};

const ATUALIZADO_EM = '2 de outubro de 2026';
const email = <a href={`mailto:${CONTATO.email}`}>{CONTATO.email}</a>;

const SECOES: SecaoLegal[] = [
  {
    id: 'quem-somos',
    titulo: 'Quem somos',
    conteudo: (
      <>
        <p>
          Esta Política de Privacidade explica como a <strong>{EMPRESA.razaoSocial}</strong>{' '}
          (&quot;Cuscuz&quot;, &quot;nós&quot;) trata os dados pessoais de quem visita o nosso site, entra em
          contato com a gente ou contrata os nossos serviços. Para os fins da Lei nº 13.709/2018
          (Lei Geral de Proteção de Dados Pessoais — LGPD), a Cuscuz é a <strong>controladora</strong>{' '}
          dos dados descritos aqui, salvo nos casos da seção &quot;Dados que tratamos em nome dos
          nossos clientes&quot;.
        </p>
        <DadosEmpresa />
      </>
    ),
  },
  {
    id: 'dados-coletados',
    titulo: 'Quais dados coletamos',
    conteudo: (
      <>
        <h3>Dados que você nos envia</h3>
        <ul>
          <li>
            <strong>Formulário de orçamento:</strong> nome, empresa, serviços de interesse e a
            mensagem que você escrever. O formulário <strong>não grava esses dados no nosso site</strong>:
            ele apenas monta uma mensagem e abre o WhatsApp. Só recebemos as informações se você
            decidir enviar a mensagem.
          </li>
          <li>
            <strong>Conversas por WhatsApp, e-mail ou redes sociais:</strong> número de telefone,
            nome de perfil, endereço de e-mail e o conteúdo das mensagens trocadas.
          </li>
          <li>
            <strong>Contratação de serviços:</strong> dados cadastrais e de contato do responsável,
            dados da empresa contratante, informações de faturamento e cobrança e o que for
            necessário para executar o projeto, como acessos a contas de anúncio, redes sociais,
            domínios e hospedagem.
          </li>
        </ul>
        <h3>Dados coletados automaticamente</h3>
        <ul>
          <li>
            <strong>Registros de acesso:</strong> endereço IP, data e hora do acesso, páginas
            requisitadas e informações técnicas do navegador, gerados pelo servidor que hospeda o
            site.
          </li>
          <li>
            <strong>Preferência de tema:</strong> guardamos no seu próprio navegador (armazenamento
            local) se você prefere o tema claro ou escuro. Essa informação não é enviada para nós.
          </li>
        </ul>
        <p>
          Atualmente, o site <strong>não utiliza cookies de publicidade, pixels de rastreamento nem
          ferramentas de análise de terceiros</strong>. Se passarmos a utilizá-los, esta política será
          atualizada antes.
        </p>
      </>
    ),
  },
  {
    id: 'finalidades',
    titulo: 'Para que usamos os dados e com qual base legal',
    conteudo: (
      <ul>
        <li>
          <strong>Responder ao seu contato, fazer diagnóstico e enviar proposta</strong>: execução
          de procedimentos preliminares a um contrato, a pedido do titular (art. 7º, V, da LGPD).
        </li>
        <li>
          <strong>Prestar os serviços contratados</strong> (tráfego pago, social media, sites,
          sistemas, identidade visual, automação e CRM): execução de contrato (art. 7º, V).
        </li>
        <li>
          <strong>Emitir notas fiscais, cobrar e cumprir obrigações contábeis e fiscais</strong>:
          cumprimento de obrigação legal ou regulatória (art. 7º, II).
        </li>
        <li>
          <strong>Manter registros de acesso ao site e garantir a segurança</strong>: cumprimento de
          obrigação legal (art. 15 da Lei nº 12.965/2014, o Marco Civil da Internet) e legítimo
          interesse (art. 7º, IX).
        </li>
        <li>
          <strong>Defender nossos direitos</strong> em processos judiciais, administrativos ou
          arbitrais: exercício regular de direitos (art. 7º, VI).
        </li>
        <li>
          <strong>Enviar novidades, conteúdos e ofertas</strong>: somente com o seu consentimento
          (art. 7º, I), que pode ser retirado a qualquer momento.
        </li>
      </ul>
    ),
  },
  {
    id: 'compartilhamento',
    titulo: 'Com quem compartilhamos',
    conteudo: (
      <>
        <p>
          <strong>Não vendemos nem alugamos dados pessoais.</strong> Compartilhamos dados apenas
          quando necessário para as finalidades acima, com:
        </p>
        <ul>
          <li>
            <strong>Fornecedores que nos ajudam a operar</strong>, como hospedagem e infraestrutura
            do site, serviços de e-mail, ferramentas de gestão e o WhatsApp (Meta), que agem como
            operadores e seguem as nossas instruções;
          </li>
          <li>
            <strong>Plataformas de anúncio e redes sociais</strong> (como Meta, Google, TikTok e
            LinkedIn), quando isso fizer parte do serviço contratado;
          </li>
          <li>
            <strong>Contabilidade e instituições de pagamento</strong>, para faturamento e
            obrigações fiscais;
          </li>
          <li>
            <strong>Autoridades públicas</strong>, quando houver obrigação legal ou ordem judicial.
          </li>
        </ul>
        <p>
          Ao usar o WhatsApp, o Instagram ou outro serviço de terceiros para falar com a gente, o
          tratamento feito por essas plataformas segue as políticas de privacidade delas.
        </p>
      </>
    ),
  },
  {
    id: 'transferencia-internacional',
    titulo: 'Transferência internacional',
    conteudo: (
      <p>
        Alguns fornecedores (por exemplo, plataformas de anúncio, de mensagens e de hospedagem)
        podem armazenar ou processar dados em servidores fora do Brasil. Nesses casos, a
        transferência acontece conforme o art. 33 da LGPD, com fornecedores que oferecem garantias
        adequadas de proteção, como cláusulas contratuais e certificações de segurança.
      </p>
    ),
  },
  {
    id: 'dados-de-clientes',
    titulo: 'Dados que tratamos em nome dos nossos clientes',
    conteudo: (
      <p>
        Em alguns projetos, como campanhas de captação de leads, automação de WhatsApp e e-mail ou
        implantação de CRM, tratamos dados pessoais dos clientes dos nossos clientes. Nesses casos,
        a empresa contratante é a <strong>controladora</strong> desses dados e a Cuscuz atua como{' '}
        <strong>operadora</strong>, tratando-os apenas conforme as instruções dela e o contrato
        firmado. Pedidos de titulares sobre esses dados devem ser feitos diretamente à empresa
        contratante; quando recebermos algum, vamos repassá-lo a ela.
      </p>
    ),
  },
  {
    id: 'retencao',
    titulo: 'Por quanto tempo guardamos',
    conteudo: (
      <ul>
        <li>
          <strong>Contatos e propostas que não viraram contrato:</strong> até 2 (dois) anos após a
          última interação, para dar continuidade à conversa, salvo se você pedir a exclusão antes.
        </li>
        <li>
          <strong>Dados de clientes:</strong> durante a vigência do contrato e, depois, pelo prazo
          necessário para cumprir obrigações legais e fiscais (em regra, 5 anos) e para o exercício
          regular de direitos.
        </li>
        <li>
          <strong>Registros de acesso ao site:</strong> por 6 (seis) meses, conforme o art. 15 do
          Marco Civil da Internet.
        </li>
      </ul>
    ),
  },
  {
    id: 'seguranca',
    titulo: 'Como protegemos os dados',
    conteudo: (
      <p>
        Adotamos medidas técnicas e administrativas para proteger os dados contra acesso não
        autorizado, perda, alteração ou divulgação indevida, como conexão criptografada (HTTPS),
        controle de acesso por necessidade, autenticação reforçada nos sistemas internos e guarda
        de credenciais de clientes em cofre criptografado. Nenhum sistema é totalmente imune a
        incidentes; se algum incidente puder causar risco ou dano relevante, comunicaremos os
        titulares afetados e a ANPD, conforme o art. 48 da LGPD.
      </p>
    ),
  },
  {
    id: 'direitos',
    titulo: 'Seus direitos',
    conteudo: (
      <>
        <p>Conforme o art. 18 da LGPD, você pode solicitar a qualquer momento:</p>
        <ul>
          <li>a confirmação de que tratamos seus dados e o acesso a eles;</li>
          <li>a correção de dados incompletos, inexatos ou desatualizados;</li>
          <li>a anonimização, o bloqueio ou a eliminação de dados desnecessários, excessivos ou tratados em desconformidade com a lei;</li>
          <li>a portabilidade dos dados a outro fornecedor;</li>
          <li>a eliminação dos dados tratados com base no seu consentimento;</li>
          <li>informações sobre com quem compartilhamos os seus dados;</li>
          <li>informações sobre a possibilidade de não dar consentimento e as consequências da negativa;</li>
          <li>a revogação do consentimento;</li>
          <li>a revisão de decisões tomadas unicamente com base em tratamento automatizado.</li>
        </ul>
        <p>
          Alguns dados podem precisar ser mantidos mesmo após um pedido de exclusão, quando a lei
          exigir (por exemplo, dados fiscais). Nesses casos, explicaremos o motivo.
        </p>
      </>
    ),
  },
  {
    id: 'como-exercer',
    titulo: 'Como exercer seus direitos',
    conteudo: (
      <p>
        Envie o seu pedido para {email}, com o assunto &quot;Privacidade / LGPD&quot;. Para proteger os
        seus dados, poderemos pedir informações que confirmem a sua identidade. Respondemos em até
        15 (quinze) dias. Se considerar que a sua solicitação não foi atendida, você também pode
        procurar a Autoridade Nacional de Proteção de Dados (ANPD), em{' '}
        <a href="https://www.gov.br/anpd" target="_blank" rel="noopener">gov.br/anpd</a>.
      </p>
    ),
  },
  {
    id: 'menores',
    titulo: 'Crianças e adolescentes',
    conteudo: (
      <p>
        Nosso site e nossos serviços são voltados a empresas e profissionais e não se destinam a
        menores de 18 anos. Não coletamos intencionalmente dados de crianças e adolescentes. Se
        isso acontecer por engano, os dados serão eliminados assim que identificados.
      </p>
    ),
  },
  {
    id: 'alteracoes',
    titulo: 'Alterações nesta política',
    conteudo: (
      <p>
        Podemos atualizar esta política para refletir mudanças no site, nos serviços ou na
        legislação. A data da última atualização fica sempre no topo desta página. Mudanças
        relevantes serão destacadas no site. Leia também os nossos{' '}
        <Link href="/termos">Termos de Uso</Link>.
      </p>
    ),
  },
  {
    id: 'contato',
    titulo: 'Encarregado e contato',
    conteudo: (
      <>
        <p>
          Dúvidas, pedidos e comunicações sobre privacidade e proteção de dados podem ser enviados
          ao nosso canal do encarregado (art. 41 da LGPD) pelo e-mail {email} ou por
          correspondência para o endereço abaixo.
        </p>
        <DadosEmpresa />
      </>
    ),
  },
];

export default function PrivacidadePage() {
  return (
    <PaginaLegal
      eyebrow="Privacidade & LGPD"
      titulo="Política de Privacidade"
      resumo={
        <p>
          Seus dados servem para a gente responder você, montar a sua proposta e entregar o que foi
          contratado. Não vendemos dados, não usamos rastreadores de publicidade no site e você
          pode pedir acesso, correção ou exclusão a qualquer momento.
        </p>
      }
      atualizadoEm={ATUALIZADO_EM}
      secoes={SECOES}
    />
  );
}
