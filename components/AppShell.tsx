'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Marca from '@/components/Marca';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BadgeDollarSign,
  Boxes,
  ChevronRight,
  FileClock,
  GraduationCap,
  Grid3x3,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Moon,
  PanelLeft,
  Settings,
  Sun,
  UserRound,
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

interface ItemNav {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  cap: Capability;
  pronto: boolean;
  fase: number;
}

/**
 * Cada item declara a capacidade que o habilita e se a tela JÁ EXISTE.
 *
 * `pronto` é explícito, e não derivado de um número de fase, porque a versão
 * anterior disso deixava itens de "fase 0" clicáveis antes de a página
 * existir — o link levava a um 404. Aqui a única forma de um item virar link é
 * alguém marcar `pronto: true` ao criar a tela.
 *
 * Os grupos seguem a pergunta que a pessoa traz ao abrir o painel: "como está
 * o caixa" (Operação), "como estão os produtos" (Produtos), "o que estamos
 * falando com o cliente" (Relacionamento). O que ainda não existe fica junto,
 * em Administração, em vez de espalhado entre telas prontas.
 */
const GRUPOS: { titulo: string; itens: ItemNav[] }[] = [
  {
    titulo: 'Operação',
    itens: [
      { href: '/painel', label: 'Visão geral', icon: LayoutDashboard, cap: 'dashboard.read', pronto: true, fase: 0 },
      { href: '/painel/clientes', label: 'Clientes', icon: Users, cap: 'customer.read', pronto: true, fase: 1 },
      { href: '/painel/faturamento', label: 'Faturamento', icon: BadgeDollarSign, cap: 'billing.read', pronto: true, fase: 1 },
    ],
  },
  {
    titulo: 'Produtos',
    itens: [
      { href: '/painel/produtos', label: 'Produtos', icon: Boxes, cap: 'product.read', pronto: true, fase: 1 },
      { href: '/painel/matriz', label: 'Matriz de SaaS', icon: Grid3x3, cap: 'product.read', pronto: true, fase: 1 },
      { href: '/painel/integracao', label: 'Integração', icon: Webhook, cap: 'billing.read', pronto: true, fase: 2 },
    ],
  },
  {
    titulo: 'Relacionamento',
    itens: [
      { href: '/painel/emails', label: 'E-mails', icon: Mail, cap: 'email.read', pronto: true, fase: 3 },
      { href: '/painel/academy', label: 'Academy', icon: GraduationCap, cap: 'academy.read', pronto: true, fase: 3 },
    ],
  },
  {
    titulo: 'Administração',
    itens: [
      { href: '/painel/saude', label: 'Saúde', icon: Activity, cap: 'product.read', pronto: false, fase: 4 },
      { href: '/painel/operacoes', label: 'Operações', icon: Wrench, cap: 'ops.read', pronto: false, fase: 2 },
      { href: '/painel/auditoria', label: 'Auditoria', icon: FileClock, cap: 'audit.read', pronto: false, fase: 0 },
      { href: '/painel/config', label: 'Configurações', icon: Settings, cap: 'users.manage', pronto: false, fase: 0 },
    ],
  },
];

const CHAVE_BARRA = 'cuscuz-sidebar';

/** Onde se está, para o breadcrumb da barra superior. */
function localAtual(pathname: string): { grupo: string | null; label: string; icon: typeof LayoutDashboard } {
  if (pathname.startsWith('/painel/perfil')) return { grupo: null, label: 'Perfil', icon: UserRound };
  let melhor: { grupo: string; item: ItemNav } | null = null;
  for (const g of GRUPOS) {
    for (const item of g.itens) {
      const casa = pathname === item.href || pathname.startsWith(`${item.href}/`);
      if (casa && (!melhor || item.href.length > melhor.item.href.length)) melhor = { grupo: g.titulo, item };
    }
  }
  return melhor
    ? { grupo: melhor.grupo, label: melhor.item.label, icon: melhor.item.icon }
    : { grupo: null, label: 'Painel', icon: LayoutDashboard };
}

function iniciais(nome: string): string {
  const partes = nome.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase() || '?';
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [menuAberto, setMenuAberto] = useState(false);
  const [recolhida, setRecolhida] = useState(false);
  const [contaAberta, setContaAberta] = useState(false);
  const contaRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [dark, setDark] = useState(false);
  const [falhaDeRede, setFalhaDeRede] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
    try {
      setRecolhida(localStorage.getItem(CHAVE_BARRA) === 'recolhida');
    } catch {
      // Storage bloqueado: a barra só abre expandida.
    }
  }, []);

  // Menu da conta: fecha no clique fora e no Esc, como qualquer menu.
  useEffect(() => {
    if (!contaAberta) return;
    function fora(e: MouseEvent) {
      if (contaRef.current && !contaRef.current.contains(e.target as Node)) setContaAberta(false);
    }
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') setContaAberta(false);
    }
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', esc);
    };
  }, [contaAberta]);

  // Trocar de tela fecha gaveta e menu — senão eles ficam abertos por cima da
  // página nova.
  useEffect(() => {
    setMenuAberto(false);
    setContaAberta(false);
  }, [pathname]);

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

  function alternarBarra() {
    const next = !recolhida;
    setRecolhida(next);
    try {
      localStorage.setItem(CHAVE_BARRA, next ? 'recolhida' : 'aberta');
    } catch {
      // Sem storage, a preferência vale só nesta aba.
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

  const nomeExibido = me.user.full_name || me.user.email;
  const local = localAtual(pathname);
  const IconeLocal = local.icon;

  /*
   * O conteúdo da barra lateral vive numa função porque ele aparece em DOIS
   * lugares: fixo no desktop e numa gaveta no celular. Duplicar o JSX faria o
   * item de menu novo nascer só num dos dois — foi assim que a Academy quase
   * ficou de fora do telefone. `compacta` só vale no desktop: a gaveta sempre
   * abre com rótulos.
   */
  const barra = (compacta: boolean) => (
    <>
      <Link
        href="/painel"
        className={`flex h-14 shrink-0 items-center border-b border-[var(--shell-sidebar-border)] ${compacta ? 'justify-center px-0' : 'px-5'}`}
        aria-label="Cuscuz com Marketing"
      >
        {compacta ? (
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#030d24] ring-1 ring-white/10">
            <img src="/landing/cuscuz-c.png" alt="" aria-hidden width={128} height={150} className="h-[18px] w-auto" />
          </span>
        ) : (
          <Marca className="h-6" />
        )}
      </Link>

      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {GRUPOS.map((g) => {
          const itens = g.itens.filter((item) => me.capabilities.includes(item.cap));
          if (itens.length === 0) return null;
          return (
            <div key={g.titulo} className="mb-5 last:mb-0">
              {compacta ? (
                <div aria-hidden className="mx-auto mb-2 h-px w-6 bg-[var(--shell-sidebar-border)]" />
              ) : (
                <p className="mb-1.5 px-3 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                  {g.titulo}
                </p>
              )}
              <div className="space-y-0.5">
                {itens.map((item) => {
                  const Icon = item.icon;
                  const ativo = pathname === item.href;
                  const forma = compacta ? 'justify-center px-0 py-2' : 'gap-2.5 px-3 py-2';

                  if (!item.pronto) {
                    return (
                      <span
                        key={item.href}
                        className={`flex cursor-not-allowed items-center rounded-xl text-sm text-muted-foreground/50 ${forma}`}
                        title={`${item.label} — entra na fase ${item.fase}`}
                      >
                        <Icon size={16} aria-hidden />
                        {!compacta && (
                          <>
                            <span className="flex-1">{item.label}</span>
                            <span className="rounded-md border border-current/30 px-1.5 text-[10px] font-medium uppercase">F{item.fase}</span>
                          </>
                        )}
                      </span>
                    );
                  }

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={ativo ? 'page' : undefined}
                      title={compacta ? item.label : undefined}
                      aria-label={compacta ? item.label : undefined}
                      className={`relative flex items-center rounded-xl text-sm transition ${forma} ${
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
                      {!compacta && item.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="shrink-0 border-t border-[var(--shell-sidebar-border)] px-3 py-3">
        {/* O perfil é onde se liga ou desliga a verificação em duas etapas, que
            hoje é opcional — por isso o atalho fica fixo no rodapé. */}
        <Link
          href="/painel/perfil"
          aria-current={pathname === '/painel/perfil' ? 'page' : undefined}
          title={compacta ? 'Perfil e segurança' : undefined}
          aria-label={compacta ? 'Perfil e segurança' : undefined}
          className={`flex items-center rounded-xl text-sm transition hover:bg-surface-hover hover:text-foreground ${
            compacta ? 'justify-center py-2' : 'gap-2.5 px-3 py-2'
          } ${pathname === '/painel/perfil' ? 'bg-[var(--cz-accent-bg)] text-foreground' : 'text-muted'}`}
        >
          <UserRound size={16} aria-hidden />
          {!compacta && 'Perfil e segurança'}
        </Link>
        {!compacta && (
          <p className="mt-2 px-3 text-[11px] text-muted-foreground">
            © {new Date().getFullYear()} Cuscuz com Marketing
          </p>
        )}
      </div>
    </>
  );

  const botaoIcone =
    'inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--card-border)] text-muted transition hover:bg-surface-hover hover:text-foreground';

  return (
    <div className="flex min-h-screen">
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[var(--shell-sidebar-border)] bg-[var(--shell-sidebar)] transition-[width] duration-200 md:flex ${
          recolhida ? 'w-[68px]' : 'w-60'
        }`}
      >
        {barra(recolhida)}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* ─── Barra superior ─────────────────────────────────────────────────
            Uma só para celular e desktop: no telefone o botão abre a gaveta, no
            desktop ele recolhe a barra lateral. A barra lateral era `hidden
            md:flex` e, antes de existir esta barra, NADA ocupava o lugar dela
            no telefone. */}
        <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center gap-3 border-b border-[var(--shell-sidebar-border)] bg-[var(--shell-sidebar)]/85 px-3 backdrop-blur-md md:px-5">
          <button
            type="button"
            onClick={() => setMenuAberto(true)}
            aria-label="Abrir menu"
            className={`${botaoIcone} md:hidden`}
          >
            <Menu size={17} />
          </button>
          <button
            type="button"
            onClick={alternarBarra}
            aria-label={recolhida ? 'Expandir barra lateral' : 'Recolher barra lateral'}
            aria-pressed={recolhida}
            className="hidden h-9 w-9 items-center justify-center rounded-xl text-muted transition hover:bg-surface-hover hover:text-foreground md:inline-flex"
          >
            <PanelLeft size={17} />
          </button>
          <span aria-hidden className="hidden h-5 w-px bg-[var(--shell-sidebar-border)] md:block" />

          <nav aria-label="Você está em" className="flex min-w-0 items-center gap-1.5 text-sm">
            {local.grupo && (
              <>
                <span className="hidden text-muted-foreground sm:inline">{local.grupo}</span>
                <ChevronRight size={14} aria-hidden className="hidden text-muted-foreground sm:block" />
              </>
            )}
            <span className="flex min-w-0 items-center gap-2 font-medium">
              <IconeLocal size={15} aria-hidden className="shrink-0 text-muted" />
              <span className="truncate">{local.label}</span>
            </span>
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? 'Usar tema claro' : 'Usar tema escuro'}
              title={dark ? 'Tema claro' : 'Tema escuro'}
              className={botaoIcone}
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <div ref={contaRef} className="relative">
              <button
                type="button"
                onClick={() => setContaAberta((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={contaAberta}
                aria-label={`Conta de ${nomeExibido}`}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[image:var(--cz-gradient)] text-[12px] font-semibold text-cz-on-accent ring-2 ring-transparent transition hover:ring-[var(--cz-accent-border)]"
              >
                {iniciais(nomeExibido)}
              </button>

              {contaAberta && (
                <div
                  role="menu"
                  className="absolute right-0 top-11 w-64 overflow-hidden rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] shadow-[0_24px_60px_-20px_rgba(3,13,36,0.55)]"
                >
                  <div className="border-b border-[var(--card-border)] px-4 py-3">
                    <p className="truncate text-sm font-medium">{nomeExibido}</p>
                    {me.user.full_name && <p className="truncate text-xs text-muted-foreground">{me.user.email}</p>}
                    <p className="mt-1.5 text-[10.5px] font-medium uppercase tracking-[0.14em] text-cz-accent-text">
                      {me.user.role}
                    </p>
                  </div>
                  <div className="p-1.5">
                    <Link
                      href="/painel/perfil"
                      role="menuitem"
                      className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-muted transition hover:bg-surface-hover hover:text-foreground"
                    >
                      <UserRound size={15} aria-hidden />
                      Perfil e segurança
                    </Link>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={sair}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-muted transition hover:bg-surface-hover hover:text-foreground"
                    >
                      <LogOut size={15} aria-hidden />
                      Sair
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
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
                className="absolute right-3 top-2.5 z-10 rounded-xl p-2 text-muted transition hover:text-foreground"
              >
                <X size={18} />
              </button>
              {barra(false)}
            </aside>
          </div>
        )}

        <main className="min-w-0 flex-1 bg-[var(--shell-main)]">{children}</main>
      </div>
    </div>
  );
}
