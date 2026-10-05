import type { Metadata, Viewport } from 'next';
import '@/components/Landing/base.css';

/**
 * Layout do site institucional.
 *
 * Separado do painel por route group: nada aqui importa `lib/vault/**` nem
 * `lib/connector/**`. É a fronteira que mantém a parte pública do app longe do
 * código que decifra credencial — as duas coisas moram no mesmo processo, mas
 * não se encostam.
 *
 * Todo o CSS da landing é escopado em `.lp`, então não vaza para o painel.
 */

const TITULO = 'Cuscuz com Marketing — Agência de Marketing Digital';
const DESCRICAO =
  'Tráfego pago, social media, criação de sites e sistemas sob demanda em uma só agência. A Cuscuz com Marketing coloca mais sustância no digital do seu negócio.';

export const metadata: Metadata = {
  title: { absolute: TITULO },
  description: DESCRICAO,
  robots: { index: true, follow: true },
  icons: { icon: '/landing/favicon.png', apple: '/landing/favicon.png' },
  openGraph: {
    title: TITULO,
    description: 'Tráfego pago, social media, sites e sistemas sob demanda. Marketing digital com sustância.',
    images: ['/landing/logo-cuscuz-amarelo.png'],
    type: 'website',
  },
};

export const viewport: Viewport = {
  themeColor: '#030D24',
};

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  // As variáveis de fonte vêm do layout raiz: o painel usa as mesmas, e
  // declarar de novo aqui carregaria uma segunda cópia dos mesmos arquivos.
  return <div className="lp">{children}</div>;
}
