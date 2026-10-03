import Link from 'next/link';
import { CONTATO, EMPRESA, ENDERECO_COMPLETO, MSG_ORCAMENTO, telefoneFormatado, waLink } from './config';
import './Footer.css';

const PAGINAS = [
  { href: '/#servicos', label: 'Serviços' },
  { href: '/#processo', label: 'Como funciona' },
  { href: '/#portfolio', label: 'Portfólio' },
  { href: '/#duvidas', label: 'Dúvidas' },
];

export default function Footer() {
  return (
    <footer className="footer">
      <div className="container footer__inner">
        <div className="footer__brand">
          <img className="footer__logo logo--dark" src="/landing/logo-cuscuz-amarelo.png" alt="Cuscuz com Marketing" width={799} height={271} />
          <img className="footer__logo logo--light" src="/landing/logo-cuscuz-azul.png" alt="" width={781} height={264} />
          <p>Agência de marketing digital: tráfego pago, social media, sites e sistemas sob demanda.</p>
        </div>
        <div className="footer__col">
          <span className="footer__label">Páginas</span>
          {PAGINAS.map((p) => (
            <a key={p.href} href={p.href}>
              {p.label}
            </a>
          ))}
        </div>
        <div className="footer__col">
          <span className="footer__label">Redes Sociais</span>
          <a href={CONTATO.instagram} target="_blank" rel="noopener">
            Instagram
          </a>
        </div>
        <div className="footer__col">
          <span className="footer__label">Contato</span>
          <a href={waLink(MSG_ORCAMENTO)} target="_blank" rel="noopener">
            Solicitar orçamento
          </a>
          <a href={`mailto:${CONTATO.email}`}>{CONTATO.email}</a>
        </div>
      </div>
      <div className="container footer__bottom">
        {/* Identificação da empresa no padrão de verificação de negócio (Meta, Google):
            razão social, CNPJ, endereço, telefone e e-mail iguais aos do cartão CNPJ. */}
        <address className="footer__id">
          <span>
            © {new Date().getFullYear()} <strong>{EMPRESA.razaoSocial}</strong> · CNPJ {EMPRESA.cnpj}
          </span>
          <span>
            {ENDERECO_COMPLETO}
            {telefoneFormatado ? <> · Tel.: <a href={`tel:+${CONTATO.whatsapp}`}>{telefoneFormatado}</a></> : null}
            {" · "}
            <a href={`mailto:${CONTATO.email}`}>{CONTATO.email}</a>
          </span>
        </address>
        <span className="footer__legal">
          <Link href="/termos">Termos de Uso</Link>
          <Link href="/privacidade">Política de Privacidade</Link>
        </span>
      </div>
    </footer>
  );
}
