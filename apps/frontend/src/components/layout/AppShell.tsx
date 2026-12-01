'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  BookmarkCheck,
  ChevronDown,
  Compass,
  Dices,
  FolderHeart,
  GitCompare,
  History,
  Home,
  LogOut,
  Menu,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Tv,
  User,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { getUnreadNotificationsCount } from '@/lib/api';

const PUBLIC_NAV_ITEMS = [
  { label: 'Início', href: '/', icon: Home },
  { label: 'Descoberta', href: '/descoberta', icon: Compass },
  { label: 'Busca', href: '/busca', icon: Search },
] as const;

const ACTIVE_NAV_ITEMS = [
  { label: 'Descoberta', href: '/descoberta', icon: Compass },
  { label: 'Busca', href: '/busca', icon: Search },
  { label: 'Minha Biblioteca', href: '/biblioteca', icon: BookmarkCheck },
  { label: 'Séries', href: '/series', icon: Tv },
  { label: 'Coleções', href: '/colecoes', icon: FolderHeart },
  { label: 'Recomendações', href: '/recomendacoes', icon: Sparkles },
  { label: 'Coop', href: '/coop', icon: Users },
  { label: 'Estatísticas', href: '/estatisticas', icon: BarChart3 },
] as const;

const MORE_NAV_ITEMS = [
  { label: 'Retrospectiva', href: '/retrospectiva', icon: Award },
  { label: 'Comparar', href: '/comparar', icon: GitCompare },
  { label: 'Sorteio da Watchlist', href: '/sorteio', icon: Dices },
  { label: 'Histórico', href: '/historico', icon: History },
  { label: 'Notificações', href: '/notificacoes', icon: Bell },
  { label: 'Configurações', href: '/configuracoes', icon: Settings },
] as const;

export const NOTIFICATIONS_UPDATED_EVENT = 'cinematch:notifications-updated';

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  const loadUnreadCount = useCallback(async () => {
    if (!isAuthenticated) {
      setUnreadCount(0);
      return;
    }
    try {
      const res = await getUnreadNotificationsCount();
      setUnreadCount(res.unreadCount ?? 0);
    } catch {
      // Keep previous badge silently on transient error
    }
  }, [isAuthenticated]);

  useEffect(() => {
    setMenuOpen(false);
    setProfileMenuOpen(false);
    setMoreMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isLoading) {
      void loadUnreadCount();
    }
  }, [isLoading, pathname, loadUnreadCount]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const onUpdated = () => {
      void loadUnreadCount();
    };
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, onUpdated);
    const interval = window.setInterval(() => {
      void loadUnreadCount();
    }, 60_000);
    return () => {
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, onUpdated);
      window.clearInterval(interval);
    };
  }, [isAuthenticated, loadUnreadCount]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setProfileMenuOpen(false);
        setMoreMenuOpen(false);
      }
    }
    function handleClickOutside(event: MouseEvent) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
        setMoreMenuOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  async function handleLogout() {
    await logout();
    setProfileMenuOpen(false);
    setMenuOpen(false);
    setUnreadCount(0);
    router.push('/login');
  }

  const displayLabel = user?.displayName?.trim() || user?.email?.split('@')[0] || 'Minha conta';
  const moreActive = MORE_NAV_ITEMS.some(
    ({ href }) => pathname === href || pathname.startsWith(`${href}/`),
  );
  const badgeText = unreadCount > 99 ? '99+' : unreadCount > 0 ? String(unreadCount) : null;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg)]/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
          <Link href="/" className="shrink-0 rounded-lg">
            <BrandLogo />
          </Link>

          <nav aria-label="Navegação principal" className="hidden items-center gap-0.5 lg:gap-1 md:flex">
            {(isAuthenticated ? ACTIVE_NAV_ITEMS : PUBLIC_NAV_ITEMS).map(
              ({ label, href, icon: Icon }) => {
                const active =
                  href === '/'
                    ? pathname === '/'
                    : pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors lg:px-2.5 lg:text-sm ${
                      active
                        ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
                        : 'text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="hidden xl:inline">{label}</span>
                    <span className="xl:hidden">
                      {label === 'Recomendações'
                        ? 'Para você'
                        : label === 'Estatísticas'
                          ? 'Stats'
                          : label}
                    </span>
                  </Link>
                );
              },
            )}

            {isAuthenticated ? (
              <div className="relative" ref={moreMenuRef}>
                <button
                  type="button"
                  aria-expanded={moreMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setMoreMenuOpen((prev) => !prev)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors lg:px-2.5 lg:text-sm ${
                    moreActive
                      ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <span>Mais</span>
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                {moreMenuOpen ? (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-56 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-2 shadow-xl"
                  >
                    {MORE_NAV_ITEMS.map(({ label, href, icon: Icon }) => {
                      const active = pathname === href || pathname.startsWith(`${href}/`);
                      return (
                        <Link
                          key={href}
                          href={href}
                          role="menuitem"
                          className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm transition-colors ${
                            active
                              ? 'bg-[var(--primary)]/15 font-medium text-[var(--primary)]'
                              : 'text-[var(--text)] hover:bg-[var(--bg-muted)]'
                          }`}
                        >
                          <Icon className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                          <span>{label}</span>
                        </Link>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}
          </nav>

          <div className="hidden items-center gap-2 md:flex">
            {isAuthenticated ? (
              <Link
                href="/notificacoes"
                aria-label={
                  unreadCount > 0
                    ? `Notificações (${unreadCount} não lidas)`
                    : 'Notificações'
                }
                className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
                  pathname.startsWith('/notificacoes')
                    ? 'border-[var(--primary)]/60 bg-[var(--primary)]/15 text-[var(--primary)]'
                    : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:border-[var(--primary)]/60 hover:text-[var(--text)]'
                }`}
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {badgeText ? (
                  <span className="absolute -right-1.5 -top-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold leading-4 text-white">
                    {badgeText}
                  </span>
                ) : null}
              </Link>
            ) : null}

            {isLoading ? (
              <span className="h-9 w-28 animate-pulse rounded-xl bg-[var(--bg-muted)]" aria-hidden="true" />
            ) : isAuthenticated && user ? (
              <div className="relative" ref={profileMenuRef}>
                <button
                  type="button"
                  aria-expanded={profileMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setProfileMenuOpen((prev) => !prev)}
                  className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
                >
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--primary)]/20 text-[var(--primary)]">
                    <User className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="max-w-[120px] truncate">{displayLabel}</span>
                  <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                </button>

                {profileMenuOpen ? (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-60 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-2 shadow-xl"
                  >
                    <div className="border-b border-[var(--border)] px-3 py-2">
                      <p className="truncate text-sm font-semibold text-[var(--text)]">{displayLabel}</p>
                      <p className="truncate text-xs text-[var(--text-muted)]">{user.email}</p>
                    </div>
                    <div className="mt-1 flex max-h-[70vh] flex-col gap-0.5 overflow-y-auto">
                      <Link
                        href="/estatisticas"
                        role="menuitem"
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-[var(--text)] hover:bg-[var(--bg-muted)]"
                      >
                        <BarChart3 className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                        Estatísticas & Exportações
                      </Link>
                      <Link
                        href="/retrospectiva"
                        role="menuitem"
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-[var(--text)] hover:bg-[var(--bg-muted)]"
                      >
                        <Award className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                        Retrospectiva
                      </Link>
                      <Link
                        href="/coop"
                        role="menuitem"
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-[var(--text)] hover:bg-[var(--bg-muted)]"
                      >
                        <Users className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                        Modo Coop
                      </Link>
                      <Link
                        href="/notificacoes"
                        role="menuitem"
                        className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm text-[var(--text)] hover:bg-[var(--bg-muted)]"
                      >
                        <span className="flex items-center gap-2">
                          <Bell className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                          Notificações
                        </span>
                        {badgeText ? (
                          <span className="rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-bold text-white">
                            {badgeText}
                          </span>
                        ) : null}
                      </Link>
                      <Link
                        href="/comparar"
                        role="menuitem"
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-[var(--text)] hover:bg-[var(--bg-muted)]"
                      >
                        <GitCompare className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                        Comparar títulos
                      </Link>
                      <Link
                        href="/sorteio"
                        role="menuitem"
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-[var(--text)] hover:bg-[var(--bg-muted)]"
                      >
                        <Dices className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                        Sorteio da Watchlist
                      </Link>
                      <Link
                        href="/perfil/gosto"
                        role="menuitem"
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-[var(--text)] hover:bg-[var(--bg-muted)]"
                      >
                        <SlidersHorizontal className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                        Perfil de Gosto
                      </Link>
                      <Link
                        href="/historico"
                        role="menuitem"
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-[var(--text)] hover:bg-[var(--bg-muted)]"
                      >
                        <History className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                        Histórico
                      </Link>
                      <Link
                        href="/configuracoes"
                        role="menuitem"
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-[var(--text)] hover:bg-[var(--bg-muted)]"
                      >
                        <Settings className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                        Configurações
                      </Link>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleLogout()}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
                      >
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                        Sair
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <>
                <Link
                  href="/login"
                  className="rounded-xl px-3.5 py-2 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-muted)]"
                >
                  Entrar
                </Link>
                <Link
                  href="/cadastro"
                  className="rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
                >
                  Criar conta
                </Link>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 md:hidden">
            {isAuthenticated ? (
              <Link
                href="/notificacoes"
                aria-label={
                  unreadCount > 0
                    ? `Notificações (${unreadCount} não lidas)`
                    : 'Notificações'
                }
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--text)]"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {badgeText ? (
                  <span className="absolute -right-1 -top-1 inline-flex min-w-[18px] items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold leading-4 text-white">
                    {badgeText}
                  </span>
                ) : null}
              </Link>
            ) : null}

            <button
              type="button"
              aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((prev) => !prev)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--text)]"
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {menuOpen ? (
          <div className="border-t border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-4 md:hidden">
            <nav aria-label="Navegação móvel" className="flex flex-col gap-1.5">
              {(isAuthenticated
                ? [...ACTIVE_NAV_ITEMS, ...MORE_NAV_ITEMS]
                : PUBLIC_NAV_ITEMS
              ).map(({ label, href, icon: Icon }) => {
                const active =
                  href === '/'
                    ? pathname === '/'
                    : pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setMenuOpen(false)}
                    className={`flex items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-sm font-medium ${
                      active
                        ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
                        : 'text-[var(--text)] hover:bg-[var(--bg-muted)]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {label}
                    </span>
                    {href === '/notificacoes' && badgeText ? (
                      <span className="rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {badgeText}
                      </span>
                    ) : null}
                  </Link>
                );
              })}

              {isAuthenticated ? (
                <Link
                  href="/perfil/gosto"
                  onClick={() => setMenuOpen(false)}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium ${
                    pathname === '/perfil/gosto' || pathname.startsWith('/perfil/gosto/')
                      ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
                      : 'text-[var(--text)] hover:bg-[var(--bg-muted)]'
                  }`}
                >
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                  Perfil de Gosto
                </Link>
              ) : null}

              <div className="mt-2 flex flex-col gap-2 border-t border-[var(--border)] pt-3">
                {isAuthenticated && user ? (
                  <>
                    <div className="px-2 py-1">
                      <p className="truncate text-sm font-semibold text-[var(--text)]">{displayLabel}</p>
                      <p className="truncate text-xs text-[var(--text-muted)]">{user.email}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleLogout()}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-[var(--danger-bg)] px-4 py-2 text-sm font-medium text-[var(--danger-text)]"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      Sair
                    </button>
                  </>
                ) : (
                  <>
                    <Link
                      href="/login"
                      onClick={() => setMenuOpen(false)}
                      className="rounded-xl border border-[var(--border)] px-4 py-2 text-center text-sm font-medium text-[var(--text)]"
                    >
                      Entrar
                    </Link>
                    <Link
                      href="/cadastro"
                      onClick={() => setMenuOpen(false)}
                      className="rounded-xl bg-[var(--primary)] px-4 py-2 text-center text-sm font-semibold text-[var(--primary-foreground)]"
                    >
                      Criar conta
                    </Link>
                  </>
                )}
              </div>
            </nav>
          </div>
        ) : null}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-10">{children}</main>

      <footer className="border-t border-[var(--border)] py-6 text-center text-xs text-[var(--text-muted)]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          CineMatch — Descoberta interativa, biblioteca pessoal, modo coop em tempo real, estatísticas e alertas.
        </div>
      </footer>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <AppShellInner>{children}</AppShellInner>
    </AuthProvider>
  );
}
