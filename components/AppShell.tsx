'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BadgeDollarSign,
  Boxes,
  FileClock,
  LayoutDashboard,
  Mail,
  Moon,
  Settings,
  Sun,
  Users,
  Wrench,
} from 'lucide-react';
import type { Capability } from '@/lib/auth/capabilities';

interface Me {
  user: { id: string; email: string; full_name: string | null; role: string };
  capabilities: Capability[];
}

/**
 * Cada item declara a capacidade que o habilita e a fase em que entra.
 *
 * `fase` existe para o painel ser honesto durante a construção: em vez de um
 * link que leva a uma tela vazia, o item aparece apagado com a fase ao lado.
 * O que está pronto se distingue do que está planejado sem ninguém precisar
 * consultar o plano.
 */
const NAV: { href: string; label: string; icon: typeof LayoutDashboard; cap: Capability; fase: number }[] =
  [
    { href: '/painel', label: 'Visão geral', icon: LayoutDashboard, cap: 'dashboard.read', fase: 0 },
    { href: '/painel/produtos', label: 'Produtos', icon: Boxes, cap: 'product.read', fase: 1 },
    { href: '/painel/clientes', label: 'Clientes', icon: Users, cap: 'customer.read', fase: 1 },
    { href: '/painel/billing', label: 'Faturamento', icon: BadgeDollarSign, cap: 'billing.read', fase: 1 },
    { href: '/painel/emails', label: 'E-mails', icon: Mail, cap: 'email.read', fase: 3 },
    { href: '/painel/saude', label: 'Saúde', icon: Activity, cap: 'product.read', fase: 4 },
    { href: '/painel/operacoes', label: 'Operações', icon: Wrench, cap: 'ops.read', fase: 2 },
    { href: '/painel/auditoria', label: 'Auditoria', icon: FileClock, cap: 'audit.read', fase: 0 },
    { href: '/painel/config', label: 'Configurações', icon: Settings, cap: 'users.manage', fase: 0 },
  ];

/** Fases já implementadas. Subir este número libera os itens correspondentes. */
const FASE_ATUAL = 0;

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [dark, setDark] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
  }, []);

  useEffect(() => {
    let cancelado = false;

    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((json: { ok: boolean; data?: Me }) => {
        if (cancelado) return;
        // O middleware só olha se o cookie existe. A verificação de verdade é
        // esta resposta — e é ela que manda de volta ao login quando a sessão
        // foi revogada em outro aparelho.
        if (!json.ok || !json.data) {
          router.replace('/login');
          return;
        }
        setMe(json.data);
      })
      .catch(() => {
        if (!cancelado) router.replace('/login');
      });

    return () => {
      cancelado = true;
    };
  }, [router]);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('cuscuz-theme', next ? 'dark' : 'light');
    } catch {
      // Navegador anônimo com storage bloqueado: o tema só não persiste.
    }
  }

  async function sair() {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    router.replace('/login');
  }

  if (!me) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Carregando…
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-[var(--shell-sidebar-border)] bg-[var(--shell-sidebar)] md:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <span
            aria-hidden
            className="h-8 w-8 rounded-lg bg-[image:var(--cz-gradient)] shadow-[0_4px_14px_rgba(240,165,0,0.3)]"
          />
          <span className="text-sm font-bold uppercase tracking-tight">Cuscuz</span>
        </div>

        <nav className="flex-1 space-y-0.5 px-3 py-2">
          {NAV.filter((item) => me.capabilities.includes(item.cap)).map((item) => {
            const Icon = item.icon;
            const ativo = pathname === item.href;
            const disponivel = item.fase <= FASE_ATUAL;

            if (!disponivel) {
              return (
                <span
                  key={item.href}
                  className="flex cursor-not-allowed items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-muted-foreground/50"
                  title={`Entra na fase ${item.fase}`}
                >
                  <Icon size={16} aria-hidden />
                  <span className="flex-1">{item.label}</span>
                  <span className="text-[10px] font-medium uppercase">F{item.fase}</span>
                </span>
              );
            }

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={ativo ? 'page' : undefined}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition ${
                  ativo
                    ? 'bg-[var(--cz-accent-bg)] font-medium text-cz-accent-text dark:text-cz-accent'
                    : 'text-muted hover:bg-surface-hover hover:text-foreground'
                }`}
              >
                <Icon size={16} aria-hidden />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-[var(--shell-sidebar-border)] px-3 py-3">
          {/* O bloco do usuário é a porta do perfil — é onde se liga ou desliga
              a verificação em duas etapas, que hoje é opcional. */}
          <Link
            href="/painel/perfil"
            aria-current={pathname === '/painel/perfil' ? 'page' : undefined}
            className={`mb-2 block rounded-lg px-2 py-1.5 transition hover:bg-surface-hover ${
              pathname === '/painel/perfil' ? 'bg-[var(--cz-accent-bg)]' : ''
            }`}
          >
            <p className="truncate text-sm font-medium">{me.user.full_name || me.user.email}</p>
            <p className="text-xs uppercase tracking-wider text-muted-foreground">{me.user.role}</p>
          </Link>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? 'Usar tema claro' : 'Usar tema escuro'}
              className="rounded-lg p-2 text-muted transition hover:bg-surface-hover hover:text-foreground"
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button
              type="button"
              onClick={sair}
              className="flex-1 rounded-lg px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted transition hover:bg-surface-hover hover:text-foreground"
            >
              Sair
            </button>
          </div>
        </div>
      </aside>

      <main className="min-w-0 flex-1 bg-[var(--shell-main)]">{children}</main>
    </div>
  );
}
