import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'Cuscuz Com Marketing',
    template: '%s · Cuscuz',
  },
  description: 'Agência de marketing e tecnologia.',
  // O painel não deve ser indexado. O site institucional libera o que é dele
  // no layout de (site).
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={inter.variable} suppressHydrationWarning>
      <head>
        {/*
          Tema aplicado antes da primeira pintura. Sem isto o painel pisca
          branco antes de virar escuro a cada navegação — o mesmo problema que
          os outros três resolvem assim. O `data-theme` é o que a landing (/) lê.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('cuscuz-theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark')}if(t==='light'||t==='dark'){document.documentElement.setAttribute('data-theme',t)}}catch(e){}})();`,
          }}
        />
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased">{children}</body>
    </html>
  );
}
