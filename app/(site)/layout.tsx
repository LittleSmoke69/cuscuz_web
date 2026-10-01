import type { Metadata } from 'next';
import Link from 'next/link';

/**
 * Layout do site institucional.
 *
 * Separado do painel por route group: nada aqui importa `lib/vault/**` nem
 * `lib/connector/**`. É a fronteira que mantém a parte pública do app longe do
 * código que decifra credencial — as duas coisas moram no mesmo processo, mas
 * não se encostam.
 */

export const metadata: Metadata = {
  title: 'Cuscuz Com Marketing',
  description:
    'Agência de marketing e tecnologia: software próprio, automação de WhatsApp e geração de leads.',
  robots: { index: true, follow: true },
};

const NAV = [
  { href: '#produtos', label: 'Produtos' },
  { href: '#servicos', label: 'Serviços' },
  { href: '#contato', label: 'Contato' },
];

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-50 border-b border-[var(--card-border)] bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4">
          <Link href="/" className="flex items-center gap-2.5">
            <span
              aria-hidden
              className="h-8 w-8 rounded-lg bg-[image:var(--cz-gradient)] shadow-[0_4px_14px_rgba(240,165,0,0.3)]"
            />
            <span className="text-base font-bold uppercase tracking-tight">Cuscuz</span>
          </Link>

          <nav className="hidden items-center gap-6 sm:flex">
            {NAV.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="text-sm font-medium text-muted transition hover:text-foreground"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <Link
            href="/login"
            className="rounded-lg border border-[var(--card-border)] px-3.5 py-2 text-xs font-semibold uppercase tracking-wide text-muted transition hover:bg-surface-hover hover:text-foreground"
          >
            Entrar
          </Link>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-[var(--card-border)] py-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Cuscuz Com Marketing</p>
          <p>Feito no Brasil</p>
        </div>
      </footer>
    </div>
  );
}
