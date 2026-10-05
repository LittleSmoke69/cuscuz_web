'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Marca from '@/components/Marca';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BadgeDollarSign,
  Boxes,
  FileClock,
  GraduationCap,
  Grid3x3,
  LayoutDashboard,
  Mail,
  Moon,
  Settings,
  Sun,
  Menu,
  Users,
  Webhook,
  Wrench,
  X,
} from 'lucide-react';
import type { Capability } from '@/lib/auth/capabilities';

interface Me {
  user: { id: string; email: string; full_name: string | null; role: string };
  capabilities: Capability[];
}

/**
 * Cada item declara a capacidade que o habilita e se a tela JÁ EXISTE.
 *
 * `pronto` é explícito, e não derivado de um número de fase, porque a versão
 * anterior disso deixava itens de "fase 0" clicáveis antes de a página
 * existir — o link levava a um 404. Aqui a única forma de um item virar link é
 * alguém marcar `pronto: true` ao criar a tela.
 */
const NAV: {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  cap: Capability;
  pronto: boolean;
  fase: number;
}[] = [
  { href: '/painel', label: 'Visão geral', icon: LayoutDashboard, cap: 'dashboard.read', pronto: true, fase: 0 },
  { href: '/painel/produtos', label: 'Produtos', icon: Boxes, cap: 'product.read', pronto: true, fase: 1 },
  { href: '/painel/matriz', label: 'Matriz de SaaS', icon: Grid3x3, cap: 'product.read', pronto: true, fase: 1 },
  { href: '/painel/integracao', label: 'Integração', icon: Webhook, cap: 'billing.read', pronto: true, fase: 2 },
  { href: '/painel/clientes', label: 'Clientes', icon: Users, cap: 'customer.read', pronto: true, fase: 1 },
  { href: '/painel/faturamento', label: 'Faturamento', icon: BadgeDollarSign, cap: 'billing.read', pronto: true, fase: 1 },
  { href: '/painel/emails', label: 'E-mails', icon: Mail, cap: 'email.read', pronto: true, fase: 3 },
  { href: '/painel/academy', label: 'Academy', icon: GraduationCap, cap: 'academy.read', pronto: true, fase: 3 },
  { href: '/painel/saude', label: 'Saúde', icon: Activity, cap: 'product.read', pronto: false, fase: 4 },
  { href: '/painel/operacoes', label: 'Operações', icon: Wrench, cap: 'ops.read', pronto: false, fase: 2 },
  { href: '/painel/auditoria', label: 'Auditoria', icon: FileClock, cap: 'audit.read', pronto: false, fase: 0 },
  { href: '/painel/config', label: 'Configurações', icon: Settings, cap: 'users.manage', pronto: false, fase: 0 },
];
export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [menuAberto, setMenuAberto] = useState(false);
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [dark, setDark] = useState(false);
  const [falhaDeRede, setFalhaDeRede] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
  }, []);

  useEffect(() => {
    let cancelado = false;

    /**
     * Sessão que o servidor recusou: limpa o cookie ANTES de sair.
     *
     * Sem isso o cookie ruim sobrevive, a próxima visita ao painel toma outro
     * 401 e a pessoa fica rodando entre /painel e /login sem nunca alcançar o
     * formulário. O motivo viaja na URL para a tela de login poder dizer o que
     * aconteceu em vez de só reaparecer em branco.
     */
    async function encerrarSessaoRecusada(motivo: string) {
      await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
      if (cancelado) return;
      router.replace(`/login?motivo=${encodeURIComponent(motivo)}`);
    }

    (async () => {
      try {
        const res = await fetch('/api/auth/me');
        const json = (await res.json()) as { ok: boolean; data?: Me; error?: string };
        if (cancelado) return;

        // O middleware só olha se o cookie existe. A verificação de verdade é
        // esta resposta — e é ela que manda de volta ao login quando a sessão
        // foi revogada em outro aparelho.
        if (!json.ok || !json.data) {
          await encerrarSessaoRecusada(json.error || 'Sua sessão expirou');
          return;
        }
        setMe(json.data);
      } catch {
        // Falha de rede é diferente de sessão recusada: aqui o servidor não
        // respondeu, então derrubar a sessão por causa de uma oscilação seria
        // deslogar quem não fez nada de errado. Mostra o erro e oferece tentar
        // de novo.
        if (!cancelado) setFalhaDeRede(true);
      }
    })();

    return () => {
      cancelado = true;
    };
  }, [router, tentativa]);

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

  if (falhaDeRede) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="max-w-sm rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] p-6 text-center">
          <p className="text-sm font-semibold">Não foi possível falar com o servidor</p>
          <p className="mt-2 text-sm text-muted">
            A sessão não foi encerrada. Pode ser instabilidade de rede ou o banco fora do ar.
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setFalhaDeRede(false);
                setTentativa((n) => n + 1);
              }}
              className="rounded-lg bg-[image:var(--cz-gradient)] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-cz-on-accent"
            >
              Tentar de novo
            </button>
            <button type="button" onClick={sair} className="rounded-lg border border-[var(--card-border)] px-4 py-2 text-xs font-medium uppercase tracking-wide text-muted">
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Carregando…
      </div>
    );
  }

  /*
   * O conteúdo da barra lateral vive numa função porque ele aparece em DOIS
   * lugares: fixo no desktop e numa gaveta no celular. Duplicar o JSX faria o
   * item de menu novo nascer só num dos dois — foi assim que a Academy quase
   * ficou de fora do telefone.
   */
  const conteudoDaBarra = (
    <>
      <Link
        href="/painel"
        onClick={() => setMenuAberto(false)}
        className="flex items-center px-5 py-5"
        aria-label="Cuscuz com Marketing"
      >
        <Marca className="h-7" />
      </Link>

      <nav className="flex-1 space-y-0.5 px-3 py-2">
        {NAV.filter((item) => me.capabilities.includes(item.cap)).map((item) => {
          const Icon = item.icon;
          const ativo = pathname === item.href;

          if (!item.pronto) {
            return (
              <span
                key={item.href}
                className="flex cursor-not-allowed items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-muted-foreground/50"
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
              onClick={() => setMenuAberto(false)}
              aria-current={ativo ? 'page' : undefined}
              className={`relative flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition ${
                ativo
                  ? 'bg-[var(--cz-accent-bg)] font-medium text-cz-accent-text dark:text-cz-accent'
                  : 'text-muted hover:bg-surface-hover hover:text-foreground'
              }`}
            >
              {/* Risco amarelo na borda: diz onde se está mesmo para quem não
                  distingue o preenchimento suave do fundo. */}
              {ativo && (
                <span
                  aria-hidden
                  className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-cz-accent"
                />
              )}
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
          onClick={() => setMenuAberto(false)}
          aria-current={pathname === '/painel/perfil' ? 'page' : undefined}
          className={`mb-2 block rounded-xl px-2 py-1.5 transition hover:bg-surface-hover ${
            pathname === '/painel/perfil' ? 'bg-[var(--cz-accent-bg)]' : ''
          }`}
        >
          <p className="truncate text-sm font-medium">{me.user.full_name || me.user.email}</p>
          <p className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">{me.user.role}</p>
        </Link>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={dark ? 'Usar tema claro' : 'Usar tema escuro'}
            className="rounded-xl p-2 text-muted transition hover:bg-surface-hover hover:text-foreground"
          >
            {dark ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button
            type="button"
            onClick={sair}
            className="flex-1 rounded-xl px-3 py-2 text-left text-[11px] font-medium uppercase tracking-[0.14em] text-muted transition hover:bg-surface-hover hover:text-foreground"
          >
            Sair
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-[var(--shell-sidebar-border)] bg-[var(--shell-sidebar)] md:flex">
        {conteudoDaBarra}
      </aside>

      {/* ─── Celular: barra fixa e gaveta ───────────────────────────────────
          A barra lateral era `hidden md:flex` e NADA ocupava o lugar dela: no
          telefone o painel abria sem nenhum caminho entre as telas. */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-[var(--shell-sidebar-border)] bg-[var(--shell-sidebar)]/85 px-4 py-3 backdrop-blur-md md:hidden">
          <button
            type="button"
            onClick={() => setMenuAberto(true)}
            aria-label="Abrir menu"
            className="rounded-xl border border-[var(--card-border)] p-2 text-muted transition hover:text-foreground"
          >
            <Menu size={18} />
          </button>
          <Link href="/painel" aria-label="Cuscuz com Marketing">
            <Marca className="h-6" />
          </Link>
        </header>

        {menuAberto && (
          <div className="fixed inset-0 z-50 md:hidden">
            <button
              type="button"
              aria-label="Fechar menu"
              onClick={() => setMenuAberto(false)}
              className="absolute inset-0 bg-[#030d24]/70 backdrop-blur-sm"
            />
            <aside className="absolute inset-y-0 left-0 flex w-64 flex-col border-r border-[var(--shell-sidebar-border)] bg-[var(--shell-sidebar)]">
              <button
                type="button"
                onClick={() => setMenuAberto(false)}
                aria-label="Fechar menu"
                className="absolute right-3 top-4 rounded-xl p-2 text-muted transition hover:text-foreground"
              >
                <X size={18} />
              </button>
              {conteudoDaBarra}
            </aside>
          </div>
        )}

        <main className="min-w-0 flex-1 bg-[var(--shell-main)]">{children}</main>
      </div>
    </div>
  );
}
