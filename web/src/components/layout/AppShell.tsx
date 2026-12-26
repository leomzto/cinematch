'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type FormEvent } from 'react';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Bookmark,
  CalendarDays,
  ChevronDown,
  Clock,
  Compass,
  Dices,
  Download,
  Flame,
  FolderHeart,
  Home,
  Library,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Tv,
  User,
  Users,
  X,
} from 'lucide-react';
import { ClaquetCastMiniController } from '@/components/cinestream/ClaquetCastMiniController';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ClaquetCastProvider } from '@/context/ClaquetCastContext';
import { getLibrary, getUnreadNotificationsCount } from '@/lib/api';
import { resolveAvatarUrl } from '@/lib/native-avatars';
import {
  applyPureBlackToDom,
  DEFAULT_MOBILE_DOCK_ROUTES,
  extractUiPrefsFromSettings,
  loadLocalUiPrefs,
  sanitizeMobileDockRoutes,
  UI_PREFS_UPDATED_EVENT,
  type ClaquetUiPrefs,
  type MobileDockRoute,
} from '@/lib/preferences';
import type { ThemeMode } from '@/lib/types';

function resolveLocalEffectiveTheme(theme?: ThemeMode): 'dark' | 'light' {
  if (theme === 'LIGHT') return 'light';
  if (theme === 'DARK') return 'dark';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

const PUBLIC_NAV_ITEMS = [
  { label: 'Início', href: '/', icon: Home },
  { label: 'Claquet TV+', href: '/stream', icon: Tv },
  { label: 'Descoberta', href: '/descoberta', icon: Compass },
  { label: 'Tendências', href: '/tendencias', icon: Flame },
  { label: 'Lançamentos', href: '/calendario', icon: CalendarDays },
  { label: 'Claquet Match', href: '/coop', icon: Users },
  { label: 'Busca', href: '/busca', icon: Search },
] as const;

const SPACE_NAV_ITEMS = [
  { label: 'Meu cinema', href: '/', icon: Home },
  { label: 'Claquet TV+', href: '/stream', icon: Tv },
  { label: 'Downloads', href: '/downloads', icon: Download },
  { label: 'Descoberta', href: '/descoberta', icon: Compass },
  { label: 'Minha coleção', href: '/biblioteca', icon: Library },
  { label: 'Watchlist', href: '/watchlist', icon: Bookmark },
] as const;

const EXPLORE_NAV_ITEMS = [
  { label: 'Tendências', href: '/tendencias', icon: Flame },
  { label: 'Lançamentos', href: '/calendario', icon: CalendarDays },
  { label: 'Recomendações', href: '/recomendacoes', icon: Sparkles },
  { label: 'Histórico', href: '/historico', icon: Clock },
  { label: 'Séries', href: '/series', icon: Tv },
  { label: 'Claquet Match', href: '/coop', icon: Users },
  { label: 'Perfil de Gosto', href: '/perfil/gosto', icon: SlidersHorizontal },
] as const;

const MORE_NAV_ITEMS = [
  { label: 'Coleções', href: '/colecoes', icon: FolderHeart },
  { label: 'Sorteio Watchlist', href: '/sorteio', icon: Dices },
  { label: 'Estatísticas', href: '/estatisticas', icon: BarChart3 },
] as const;

const MOBILE_DOCK_ITEM_MAP: Record<
  MobileDockRoute,
  { label: string; href: MobileDockRoute; icon: ComponentType<{ className?: string }> }
> = {
  '/': { label: 'Início', href: '/', icon: Home },
  '/descoberta': { label: 'Descobrir', href: '/descoberta', icon: Compass },
  '/biblioteca': { label: 'Coleção', href: '/biblioteca', icon: Library },
  '/watchlist': { label: 'Watchlist', href: '/watchlist', icon: Bookmark },
  '/recomendacoes': { label: 'Recomendações', href: '/recomendacoes', icon: Sparkles },
  '/coop': { label: 'Match', href: '/coop', icon: Users },
  '/stream': { label: 'Claquet TV+', href: '/stream', icon: Tv },
  '/series': { label: 'Séries', href: '/series', icon: Tv },
  '/busca': { label: 'Busca', href: '/busca', icon: Search },
  '/tendencias': { label: 'Em alta', href: '/tendencias', icon: Flame },
  '/calendario': { label: 'Estreias', href: '/calendario', icon: CalendarDays },
  '/colecoes': { label: 'Listas', href: '/colecoes', icon: FolderHeart },
  '/historico': { label: 'Histórico', href: '/historico', icon: Clock },
  '/sorteio': { label: 'Sorteio', href: '/sorteio', icon: Dices },
  '/perfil': { label: 'Perfil', href: '/perfil', icon: User },
};

const BREADCRUMB_MAP: Array<{ match: (path: string) => boolean; group: string; label: string }> = [
  { match: (p) => p === '/', group: 'Seu espaço', label: 'Meu cinema' },
  { match: (p) => p.startsWith('/stream'), group: 'Claquet TV+', label: 'Claquet TV+' },
  { match: (p) => p.startsWith('/downloads'), group: 'Claquet TV+', label: 'Downloads' },
  { match: (p) => p.startsWith('/descoberta'), group: 'Seu espaço', label: 'Descoberta' },
  { match: (p) => p.startsWith('/biblioteca'), group: 'Seu espaço', label: 'Minha coleção' },
  { match: (p) => p.startsWith('/watchlist'), group: 'Seu espaço', label: 'Watchlist' },
  { match: (p) => p.startsWith('/historico'), group: 'Explore mais', label: 'Histórico' },
  { match: (p) => p.startsWith('/tendencias'), group: 'Explore mais', label: 'Tendências' },
  { match: (p) => p.startsWith('/calendario'), group: 'Explore mais', label: 'Lançamentos' },
  { match: (p) => p.startsWith('/recomendacoes'), group: 'Explore mais', label: 'Recomendações' },
  { match: (p) => p.startsWith('/coop'), group: 'Explore mais', label: 'Claquet Match' },
  { match: (p) => p.startsWith('/perfil/gosto'), group: 'Sua conta', label: 'Perfil de gosto' },
  { match: (p) => p.startsWith('/perfil'), group: 'Sua conta', label: 'Perfil' },
  { match: (p) => p.startsWith('/configuracoes'), group: 'Sua conta', label: 'Configurações' },
  { match: (p) => p.startsWith('/series'), group: 'Explore mais', label: 'Séries' },
  { match: (p) => p.startsWith('/colecoes'), group: 'Explore mais', label: 'Coleções' },
  { match: (p) => p.startsWith('/estatisticas'), group: 'Explore mais', label: 'Estatísticas' },
  { match: (p) => p.startsWith('/sorteio'), group: 'Explore mais', label: 'Sorteio' },
  { match: (p) => p.startsWith('/notificacoes'), group: 'Sua conta', label: 'Notificações' },
  { match: (p) => p.startsWith('/busca'), group: 'Catálogo', label: 'Busca' },
  { match: (p) => p.startsWith('/conteudo'), group: 'Catálogo', label: 'Detalhes do título' },
  { match: (p) => p.startsWith('/onboarding'), group: 'Seu espaço', label: 'Personalização inicial' },
];

export const NOTIFICATIONS_UPDATED_EVENT = 'cinematch:notifications-updated';
export const LIBRARY_UPDATED_EVENT = 'cinematch:library-updated';

function isRouteActive(pathname: string, href: string): boolean {
  if (href.startsWith('/#')) return false;
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? '/';
  const router = useRouter();
  const {
    user,
    settings,
    isAuthenticated,
    isLoading,
    authError,
    theme,
    resolvedTheme,
    applyTheme,
    toggleTheme,
    refreshSession,
    logout,
  } = useAuth();

  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [sidebarAccountMenuOpen, setSidebarAccountMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [watchlistCount, setWatchlistCount] = useState<number | null>(null);
  const [quickSearch, setQuickSearch] = useState('');
  const [mobileDockRoutes, setMobileDockRoutes] = useState<MobileDockRoute[]>(
    DEFAULT_MOBILE_DOCK_ROUTES,
  );

  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const sidebarAccountRef = useRef<HTMLDivElement | null>(null);
  const desktopSearchInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveTheme = resolvedTheme ?? resolveLocalEffectiveTheme(theme);

  function handleQuickThemeToggle() {
    if (toggleTheme) {
      void toggleTheme();
      return;
    }
    const next: ThemeMode = effectiveTheme === 'dark' ? 'LIGHT' : 'DARK';
    if (applyTheme) {
      applyTheme(next);
    } else if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', next.toLowerCase());
    }
  }

  const moreRouteActive = useMemo(
    () => MORE_NAV_ITEMS.some(({ href }) => isRouteActive(pathname, href)),
    [pathname],
  );

  const loadUnreadCount = useCallback(async () => {
    if (!isAuthenticated) {
      setUnreadCount(0);
      return;
    }
    try {
      const res = await getUnreadNotificationsCount();
      setUnreadCount(res.unreadCount ?? 0);
    } catch {
      // Silencioso em falhas transitórias
    }
  }, [isAuthenticated]);

  const loadWatchlistCount = useCallback(async () => {
    if (!isAuthenticated || typeof getLibrary !== 'function') {
      setWatchlistCount(null);
      return;
    }
    try {
      const res = await getLibrary({ tab: 'wishlist', page: 1, limit: 1 });
      if (typeof res?.total === 'number') {
        setWatchlistCount(res.total);
      }
    } catch {
      // Silencioso em mocks ou falhas transitórias
    }
  }, [isAuthenticated]);

  useEffect(() => {
    const prefs = loadLocalUiPrefs();
    applyPureBlackToDom(Boolean(prefs.pureBlack));
    setMobileDockRoutes(prefs.mobileDockRoutes);

    const onUiPrefsUpdated = (event: Event) => {
      const custom = event as CustomEvent<ClaquetUiPrefs | undefined>;
      const nextRoutes = custom.detail?.mobileDockRoutes ?? loadLocalUiPrefs().mobileDockRoutes;
      setMobileDockRoutes(sanitizeMobileDockRoutes(nextRoutes));
    };
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === 'cinematch:ui-prefs') {
        setMobileDockRoutes(loadLocalUiPrefs().mobileDockRoutes);
      }
    };
    window.addEventListener(UI_PREFS_UPDATED_EVENT, onUiPrefsUpdated);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(UI_PREFS_UPDATED_EVENT, onUiPrefsUpdated);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    if (!settings) return;
    const extracted = extractUiPrefsFromSettings(settings);
    setMobileDockRoutes(extracted.mobileDockRoutes);
  }, [settings]);

  useEffect(() => {
    setMenuOpen(false);
    setMobileSearchOpen(false);
    setProfileMenuOpen(false);
    setSidebarAccountMenuOpen(false);
    if (moreRouteActive) {
      setMoreMenuOpen(true);
    }
    if (typeof window !== 'undefined' && pathname === '/busca') {
      const q = new URLSearchParams(window.location.search).get('q') ?? '';
      setQuickSearch(q);
    }
  }, [pathname, moreRouteActive]);

  useEffect(() => {
    if (!isLoading) {
      void loadUnreadCount();
      void loadWatchlistCount();
    }
  }, [isLoading, loadUnreadCount, loadWatchlistCount]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const onNotificationsUpdated = () => {
      void loadUnreadCount();
    };
    const onLibraryUpdated = () => {
      void loadWatchlistCount();
    };
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, onNotificationsUpdated);
    window.addEventListener(LIBRARY_UPDATED_EVENT, onLibraryUpdated);
    const interval = window.setInterval(() => {
      void loadUnreadCount();
    }, 60_000);
    return () => {
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, onNotificationsUpdated);
      window.removeEventListener(LIBRARY_UPDATED_EVENT, onLibraryUpdated);
      window.clearInterval(interval);
    };
  }, [isAuthenticated, loadUnreadCount, loadWatchlistCount]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (desktopSearchInputRef.current) {
          desktopSearchInputRef.current.focus();
          desktopSearchInputRef.current.select();
        } else {
          router.push('/busca');
        }
        return;
      }
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setProfileMenuOpen(false);
        setSidebarAccountMenuOpen(false);
      }
    }
    function handleClickOutside(event: MouseEvent) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
      if (sidebarAccountRef.current && !sidebarAccountRef.current.contains(event.target as Node)) {
        setSidebarAccountMenuOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [router]);

  async function handleLogout() {
    setProfileMenuOpen(false);
    setSidebarAccountMenuOpen(false);
    setMenuOpen(false);
    setUnreadCount(0);
    setWatchlistCount(null);
    await logout();
  }

  function handleQuickSearchSubmit(event: FormEvent) {
    event.preventDefault();
    const q = quickSearch.trim();
    if (!q) {
      router.push('/busca');
      return;
    }
    router.push(`/busca?q=${encodeURIComponent(q)}`);
  }

  const displayLabel = user?.displayName?.trim() || user?.email?.split('@')[0] || 'Minha conta';
  const resolvedAvatarUrl = resolveAvatarUrl(user?.avatarUrl);
  const initials = getInitials(displayLabel);
  const badgeText = unreadCount > 99 ? '99+' : unreadCount > 0 ? String(unreadCount) : null;
  const breadcrumb = BREADCRUMB_MAP.find((entry) => entry.match(pathname)) ?? {
    group: 'Seu espaço',
    label: 'Claquet',
  };
  const isHomePage = pathname === '/';

  // Modo dedicado Smart TV (Samsung Tizen, LG webOS, Android TV) — sem sidebar/dock mobile
  if (pathname?.startsWith('/tv')) {
    return <>{children}</>;
  }

  // ------------------------------------------------------------------
  // MODO VISITANTE / PÚBLICO (Figma 01 · Home pública & 11 · Home mobile)
  // ------------------------------------------------------------------
  if (!isAuthenticated) {
    return (
      <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
        <header className="sticky top-0 z-30 h-[80px] border-b border-[var(--border)]/60 bg-[var(--bg)]/95 backdrop-blur md:h-[88px]">
          <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4 px-5 sm:px-10 lg:px-16">
            <Link href="/" className="shrink-0 rounded-[6px]">
              <BrandLogo size="lg" />
            </Link>

            <nav aria-label="Navegação principal" className="hidden items-center gap-7 md:flex">
              {PUBLIC_NAV_ITEMS.map(({ label, href }) => {
                const active = isRouteActive(pathname, href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    className={`text-[13px] transition-colors ${
                      active
                        ? 'font-semibold text-[var(--text)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {label}
                  </Link>
                );
              })}
            </nav>

            <div className="hidden items-center gap-4 md:flex">
              <button
                type="button"
                onClick={handleQuickThemeToggle}
                aria-label={effectiveTheme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
                title={effectiveTheme === 'dark' ? 'Tema claro' : 'Tema escuro'}
                className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] transition-colors hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
              >
                {effectiveTheme === 'dark' ? (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              {isLoading ? (
                <span className="h-[46px] w-36 animate-pulse rounded-[10px] bg-[var(--bg-muted)]" />
              ) : (
                <>
                  <Link
                    href="/login"
                    className="text-[13px] font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                  >
                    Entrar
                  </Link>
                  <Link
                    href="/cadastro"
                    className="inline-flex h-[44px] items-center gap-2 rounded-[10px] bg-[var(--primary)] px-5 text-[13px] font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
                  >
                    <span>Criar conta</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </>
              )}
            </div>

            <div className="flex items-center gap-2.5 md:hidden">
              <button
                type="button"
                onClick={handleQuickThemeToggle}
                aria-label={effectiveTheme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)]"
              >
                {effectiveTheme === 'dark' ? (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              <Link
                href="/login"
                className="text-[12px] font-semibold text-[var(--text)] hover:text-[var(--primary)]"
              >
                Entrar
              </Link>
              <button
                type="button"
                aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((prev) => !prev)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text)]"
              >
                {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
          </div>

          {menuOpen ? (
            <div className="border-t border-[var(--border)] bg-[var(--bg-elevated)] px-5 py-5 md:hidden">
              <nav aria-label="Navegação móvel" className="flex flex-col gap-2">
                {PUBLIC_NAV_ITEMS.map(({ label, href, icon: Icon }) => {
                  const active = isRouteActive(pathname, href);
                  return (
                    <Link
                      key={href}
                      href={href}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => setMenuOpen(false)}
                      className={`flex touch-manipulation items-center gap-2.5 rounded-[6px] px-3 py-2.5 text-[13px] font-medium ${
                        active
                          ? 'bg-[var(--primary-tint)] text-[var(--text)]'
                          : 'text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Icon className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
                      {label}
                    </Link>
                  );
                })}
                <div className="mt-3 flex flex-col gap-2.5 border-t border-[var(--border)] pt-4">
                  <Link
                    href="/login"
                    onClick={() => setMenuOpen(false)}
                    className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-2.5 text-center text-[13px] font-semibold text-[var(--text)]"
                  >
                    Entrar
                  </Link>
                  <Link
                    href="/cadastro"
                    onClick={() => setMenuOpen(false)}
                    className="inline-flex items-center justify-center gap-2 rounded-[6px] bg-[var(--primary)] px-4 py-2.5 text-[13px] font-bold text-[var(--primary-foreground)]"
                  >
                    <span>Criar conta</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </nav>
            </div>
          ) : null}
        </header>

        <main
          className={
            isHomePage
              ? 'w-full flex-1'
              : 'mx-auto w-full max-w-[1280px] flex-1 px-4 py-8 sm:px-8 sm:py-10'
          }
        >
          {authError ? (
            <div className="mx-auto mb-5 max-w-[1280px] px-4 pt-4 sm:px-8">
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--gold)]/35 bg-[var(--primary-tint)] px-4 py-3 text-xs text-[var(--text)]"
              >
                <div className="flex items-center gap-2.5">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
                  <span>{authError}</span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void refreshSession()}
                    className="font-semibold text-[var(--gold)] hover:underline"
                  >
                    Tentar novamente
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="text-[var(--text-muted)] hover:underline"
                  >
                    Sair
                  </button>
                </div>
              </div>
            </div>
          ) : null}
          {children}
        </main>

        <footer className="border-t border-[var(--border)] bg-[var(--bg)] py-8">
          <div className="mx-auto flex max-w-[1280px] flex-col items-start justify-between gap-4 px-5 sm:flex-row sm:items-center sm:px-10">
            <div className="flex flex-wrap items-center gap-4">
              <span className="font-bold tracking-[-0.02em] text-[var(--text)] text-[18px]">
                claquet
              </span>
              <span className="text-[12px] text-[var(--text-muted)]">
                O cinema continua com você.
              </span>
            </div>
            <div className="flex items-center gap-6 text-[12px] text-[var(--text-muted)]">
              <Link href="/descoberta" className="hover:text-[var(--text)]">
                Descoberta
              </Link>
              <Link href="/tendencias" className="hover:text-[var(--text)]">
                Tendências
              </Link>
              <Link href="/calendario" className="hover:text-[var(--text)]">
                Calendário
              </Link>
              <Link href="/busca" className="hover:text-[var(--text)]">
                Busca
              </Link>
              <Link href="/coop" className="hover:text-[var(--text)]">
                Claquet Match
              </Link>
            </div>
          </div>
          <p className="mx-auto mt-4 max-w-[1280px] px-5 text-[11px] text-[var(--text-muted)] sm:px-10">
            Dados de catálogo por TMDB · Tendências por Trakt · Streaming por Watchmode. Este produto usa a API do TMDB mas não é endossado nem certificado pelo TMDB.
          </p>
        </footer>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // MODO AUTENTICADO (Figma 02..10 Desktop Sidebar + 12..13 Mobile Tab Bar)
  // ------------------------------------------------------------------
  return (
    <div className="flex min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {/* Sidebar esquerda fixa em Desktop / Tablet (Figma Dark & Light) */}
      <aside className="hidden border-r border-[var(--border)] bg-[var(--bg-elevated)] md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:h-screen md:w-[236px] md:flex-col">
        <div className="flex-1 space-y-6 overflow-y-auto px-4 pt-6 pb-4">
          <div className="px-2">
            <Link href="/" className="inline-flex rounded-[10px]">
              <BrandLogo size="md" showSubtitle />
            </Link>
          </div>

          <nav aria-label="Navegação principal" className="space-y-6">
            <div className="space-y-1">
              <p className="px-3 text-[9px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                SEU ESPAÇO
              </p>
              {SPACE_NAV_ITEMS.map(({ label, href, icon: Icon }) => {
                const active = isRouteActive(pathname, href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    className={`relative flex h-[40px] items-center justify-between rounded-[10px] px-3 text-[12px] transition-colors ${
                      active
                        ? 'bg-[var(--bg-muted)] font-semibold text-[var(--text)]'
                        : 'font-medium text-[var(--text-muted)] hover:bg-[var(--bg-muted)]/60 hover:text-[var(--text)]'
                    }`}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 h-[20px] w-[3px] -translate-y-1/2 rounded-full bg-[var(--primary)]"
                      />
                    ) : null}
                    <span className="flex items-center gap-3">
                      <Icon
                        className={`h-[17px] w-[17px] shrink-0 ${
                          active ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{label}</span>
                    </span>
                    {href === '/watchlist' && watchlistCount !== null ? (
                      <span className="rounded-full bg-[var(--bg)]/60 px-2 py-0.5 text-[10px] font-semibold text-[var(--text-muted)]">
                        {watchlistCount}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </div>

            <div className="space-y-1">
              <p className="px-3 text-[9px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                EXPLORE MAIS
              </p>
              {EXPLORE_NAV_ITEMS.map(({ label, href, icon: Icon }) => {
                const active = isRouteActive(pathname, href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    className={`relative flex h-[40px] items-center gap-3 rounded-[10px] px-3 text-[12px] transition-colors ${
                      active
                        ? 'bg-[var(--bg-muted)] font-semibold text-[var(--text)]'
                        : 'font-medium text-[var(--text-muted)] hover:bg-[var(--bg-muted)]/60 hover:text-[var(--text)]'
                    }`}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 h-[20px] w-[3px] -translate-y-1/2 rounded-full bg-[var(--primary)]"
                      />
                    ) : null}
                    <Icon
                      className={`h-[17px] w-[17px] shrink-0 ${
                        active ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{label}</span>
                  </Link>
                );
              })}

              <button
                type="button"
                aria-expanded={moreMenuOpen}
                onClick={() => setMoreMenuOpen((prev) => !prev)}
                className={`flex h-[38px] w-full items-center justify-between rounded-[10px] px-3 text-[12px] transition-colors ${
                  moreRouteActive
                    ? 'font-semibold text-[var(--primary)]'
                    : 'font-medium text-[var(--text-muted)] hover:bg-[var(--bg-muted)]/60 hover:text-[var(--text)]'
                }`}
              >
                <span>Mais recursos</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${moreMenuOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {moreMenuOpen ? (
                <div className="space-y-0.5 pl-2">
                  {MORE_NAV_ITEMS.map(({ label, href, icon: Icon }) => {
                    const active = isRouteActive(pathname, href);
                    return (
                      <Link
                        key={href}
                        href={href}
                        aria-current={active ? 'page' : undefined}
                        className={`flex touch-manipulation items-center justify-between rounded-[8px] px-3 py-2 text-[11px] transition-colors ${
                          active
                            ? 'bg-[var(--bg-muted)] font-semibold text-[var(--text)]'
                            : 'text-[var(--text-muted)] hover:bg-[var(--bg-muted)]/60 hover:text-[var(--text)]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon
                            className={`h-3.5 w-3.5 ${
                              active ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'
                            }`}
                            aria-hidden="true"
                          />
                          <span>{label}</span>
                        </span>
                        {(href as string) === '/notificacoes' && badgeText ? (
                          <span className="rounded-full bg-[var(--primary)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--primary-foreground)]">
                            {badgeText}
                          </span>
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </nav>

          {/* Card editorial do Modo Coop (Figma Sidebar Promo) */}
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)] p-3.5">
            <p className="text-[11px] font-semibold leading-snug text-[var(--text)]">
              Uma boa história. Uma ótima companhia.
            </p>
            <Link
              href="/coop"
              className="mt-2 inline-flex touch-manipulation items-center gap-1.5 text-[11px] font-semibold text-[var(--primary)] hover:underline"
            >
              <span>Criar sessão</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* Rodapé fixo da barra lateral: Perfil, Configurações & Card da conta */}
        <div className="shrink-0 space-y-2 border-t border-[var(--border)] bg-[var(--bg-elevated)] px-4 pb-5 pt-4">
          <Link
            href="/perfil"
            aria-current={pathname === '/perfil' ? 'page' : undefined}
            className={`relative flex h-[40px] touch-manipulation items-center gap-3 rounded-[6px] px-3 text-[12px] transition-colors ${
              pathname === '/perfil'
                ? 'bg-[var(--primary-tint)] font-bold text-[var(--text)]'
                : 'font-medium text-[var(--text-muted)] hover:bg-[var(--bg-muted)]/60 hover:text-[var(--text)]'
            }`}
          >
            {pathname === '/perfil' ? (
              <span
                aria-hidden="true"
                className="absolute left-0 top-1/2 h-[22px] w-[3px] -translate-y-1/2 rounded-[1px] bg-[var(--primary)]"
              />
            ) : null}
            <User className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            <span>Perfil</span>
          </Link>

          <Link
            href="/configuracoes"
            aria-current={isRouteActive(pathname, '/configuracoes') ? 'page' : undefined}
            className={`relative flex h-[40px] touch-manipulation items-center gap-3 rounded-[6px] px-3 text-[12px] transition-colors ${
              isRouteActive(pathname, '/configuracoes')
                ? 'bg-[var(--primary-tint)] font-bold text-[var(--text)]'
                : 'font-medium text-[var(--text-muted)] hover:bg-[var(--bg-muted)]/60 hover:text-[var(--text)]'
            }`}
          >
            {isRouteActive(pathname, '/configuracoes') ? (
              <span
                aria-hidden="true"
                className="absolute left-0 top-1/2 h-[22px] w-[3px] -translate-y-1/2 rounded-[1px] bg-[var(--primary)]"
              />
            ) : null}
            <Settings className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            <span>Configurações</span>
          </Link>

          <div className="my-2 h-px bg-[var(--border)]" />

          <div className="relative" ref={sidebarAccountRef}>
            <button
              type="button"
              onClick={() => setSidebarAccountMenuOpen((prev) => !prev)}
              aria-expanded={sidebarAccountMenuOpen}
              className="flex w-full touch-manipulation items-center gap-2.5 rounded-[6px] p-1.5 text-left transition-colors hover:bg-[var(--bg-muted)]/60"
            >
              <span className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--primary-tint)] text-[11px] font-bold text-[var(--gold)] ring-1 ring-[var(--border)]">
                {resolvedAvatarUrl ? (
                  <img src={resolvedAvatarUrl} alt={displayLabel} className="h-full w-full object-cover" />
                ) : (
                  initials
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-bold text-[var(--text)]">
                  {displayLabel}
                </span>
                <span className="block truncate text-[9px] text-[var(--text-muted)]">
                  {user?.username ? `@${user.username}` : 'Seu cinema, sempre.'}
                </span>
              </span>
            </button>

            {sidebarAccountMenuOpen ? (
              <div
                role="menu"
                className="absolute bottom-full left-0 z-40 mb-2 w-52 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-1.5 shadow-2xl"
              >
                <Link
                  href="/perfil"
                  role="menuitem"
                  className="flex touch-manipulation items-center gap-2 rounded-[5px] px-3 py-2 text-[12px] text-[var(--text)] hover:bg-[var(--bg-muted)]"
                >
                  <User className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                  Meu perfil
                </Link>
                <Link
                  href="/perfil/gosto"
                  role="menuitem"
                  className="flex touch-manipulation items-center gap-2 rounded-[5px] px-3 py-2 text-[12px] text-[var(--text)] hover:bg-[var(--bg-muted)]"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                  Perfil de gosto
                </Link>
                <Link
                  href="/configuracoes"
                  role="menuitem"
                  className="flex touch-manipulation items-center gap-2 rounded-[5px] px-3 py-2 text-[12px] text-[var(--text)] hover:bg-[var(--bg-muted)]"
                >
                  <Settings className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                  Configurações
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleLogout()}
                  className="mt-1 flex w-full touch-manipulation items-center gap-2 rounded-[5px] px-3 py-2 text-left text-[12px] text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sair
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </aside>

      {/* Coluna principal */}
      <div className="flex min-w-0 flex-1 flex-col md:pl-[236px]">
        {/* Topbar Desktop (Figma) */}
        <header className="sticky top-0 z-40 hidden h-[78px] items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--bg)]/95 px-6 backdrop-blur md:flex lg:px-10">
          <p className="min-w-0 shrink-0 whitespace-nowrap text-[11px] text-[var(--text-muted)]">
            <span>{breadcrumb.group}</span>
            <span className="mx-2">/</span>
            <span className="font-medium text-[var(--text)]">{breadcrumb.label}</span>
          </p>

          <div className="flex shrink-0 items-center gap-3 lg:gap-4">
            <form onSubmit={handleQuickSearchSubmit} className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                ref={desktopSearchInputRef}
                type="search"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Busque um filme, uma série, uma nova obsessão"
                aria-label="Buscar filmes, séries ou listas"
                className="h-[40px] w-[230px] rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] pl-10 pr-12 text-[12px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none lg:w-[370px]"
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-muted)] lg:inline-block">
                ⌘K
              </kbd>
            </form>

            <button
              type="button"
              onClick={handleQuickThemeToggle}
              aria-label={effectiveTheme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
              title={effectiveTheme === 'dark' ? 'Tema claro' : 'Tema escuro'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] transition-colors hover:border-[var(--primary)]/50 hover:bg-[var(--bg-muted)] hover:text-[var(--text)]"
            >
              {effectiveTheme === 'dark' ? (
                <Sun className="h-[17px] w-[17px]" aria-hidden="true" />
              ) : (
                <Moon className="h-[17px] w-[17px]" aria-hidden="true" />
              )}
            </button>

            <Link
              href="/notificacoes"
              aria-label={
                unreadCount > 0
                  ? `Notificações (${unreadCount} não lidas)`
                  : 'Notificações'
              }
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-[6px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-muted)] hover:text-[var(--text)]"
            >
              <Bell className="h-[19px] w-[19px]" aria-hidden="true" />
              {badgeText ? (
                <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-[17px] items-center justify-center rounded-full bg-[var(--primary)] px-1 text-[9px] font-bold leading-4 text-[var(--primary-foreground)]">
                  {badgeText}
                </span>
              ) : null}
            </Link>

            <div className="relative" ref={profileMenuRef}>
              <button
                type="button"
                aria-label={`Conta de ${displayLabel}`}
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                className="inline-flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-[var(--primary-tint)] text-[11px] font-bold text-[var(--gold)] ring-1 ring-[var(--border)] transition-colors hover:ring-[var(--gold)]/60"
              >
                {resolvedAvatarUrl ? (
                  <img src={resolvedAvatarUrl} alt={displayLabel} className="h-full w-full object-cover" />
                ) : (
                  initials
                )}
              </button>

              {profileMenuOpen ? (
                <div
                  role="menu"
                  className="absolute right-0 z-30 mt-2 w-60 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-2 shadow-2xl"
                >
                  <div className="border-b border-[var(--border)] px-3 py-2">
                    <p className="truncate text-[13px] font-semibold text-[var(--text)]">
                      {displayLabel}
                    </p>
                    <p className="truncate text-[11px] text-[var(--text-muted)]">{user?.email}</p>
                  </div>
                  <div className="mt-1 flex max-h-[70vh] flex-col gap-0.5 overflow-y-auto">
                    <Link
                      href="/perfil"
                      role="menuitem"
                      className="flex touch-manipulation items-center gap-2 rounded-[5px] px-3 py-2 text-[12px] text-[var(--text)] hover:bg-[var(--bg-muted)]"
                    >
                      <User className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
                      Meu perfil
                    </Link>
                    <Link
                      href="/perfil/gosto"
                      role="menuitem"
                      className="flex touch-manipulation items-center gap-2 rounded-[5px] px-3 py-2 text-[12px] text-[var(--text)] hover:bg-[var(--bg-muted)]"
                    >
                      <SlidersHorizontal className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
                      Perfil de Gosto
                    </Link>
                    <Link
                      href="/configuracoes"
                      role="menuitem"
                      className="flex touch-manipulation items-center gap-2 rounded-[5px] px-3 py-2 text-[12px] text-[var(--text)] hover:bg-[var(--bg-muted)]"
                    >
                      <Settings className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
                      Configurações
                    </Link>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleLogout()}
                      className="flex w-full items-center gap-2 rounded-[5px] px-3 py-2 text-left text-[12px] text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      Sair
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        {/* Topbar Mobile Autenticado (Figma 12 & 13) */}
        <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur md:hidden">
          <div className="flex h-[76px] items-center justify-between px-5">
            <Link href="/" className="shrink-0 rounded-[6px]">
              <BrandLogo size="sm" />
            </Link>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleQuickThemeToggle}
                aria-label={effectiveTheme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
                className="inline-flex h-9 w-9 touch-manipulation items-center justify-center rounded-[10px] text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]"
              >
                {effectiveTheme === 'dark' ? (
                  <Sun className="h-[18px] w-[18px]" aria-hidden="true" />
                ) : (
                  <Moon className="h-[18px] w-[18px]" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                aria-label="Buscar"
                aria-expanded={mobileSearchOpen}
                onClick={() => setMobileSearchOpen((prev) => !prev)}
                className="inline-flex h-9 w-9 touch-manipulation items-center justify-center rounded-[10px] text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]"
              >
                <Search className="h-5 w-5" aria-hidden="true" />
              </button>
              <Link
                href="/notificacoes"
                aria-label={
                  unreadCount > 0
                    ? `Notificações (${unreadCount} não lidas)`
                    : 'Notificações'
                }
                className="relative inline-flex h-9 w-9 touch-manipulation items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]"
              >
                <Bell className="h-5 w-5" aria-hidden="true" />
                {badgeText ? (
                  <span className="absolute right-0.5 top-0.5 inline-flex min-w-[16px] items-center justify-center rounded-full bg-[var(--primary)] px-1 text-[9px] font-bold leading-4 text-[var(--primary-foreground)]">
                    {badgeText}
                  </span>
                ) : null}
              </Link>
              <Link
                href="/configuracoes"
                aria-label="Configurações"
                className="inline-flex h-9 w-9 touch-manipulation items-center justify-center rounded-[10px] text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]"
              >
                <Settings className="h-[18px] w-[18px]" aria-hidden="true" />
              </Link>
              <button
                type="button"
                aria-label={menuOpen ? 'Fechar menu do perfil' : 'Abrir menu do perfil'}
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((prev) => !prev)}
                className="inline-flex h-[34px] w-[34px] touch-manipulation items-center justify-center overflow-hidden rounded-full bg-[var(--primary-tint)] text-[11px] font-bold text-[var(--gold)] ring-1 ring-[var(--border)]"
              >
                {menuOpen ? (
                  <X className="h-4 w-4 text-[var(--text)]" />
                ) : resolvedAvatarUrl ? (
                  <img src={resolvedAvatarUrl} alt={displayLabel} className="h-full w-full object-cover" />
                ) : (
                  initials
                )}
              </button>
            </div>
          </div>

          {mobileSearchOpen ? (
            <form
              onSubmit={(event) => {
                handleQuickSearchSubmit(event);
                setMobileSearchOpen(false);
              }}
              className="border-t border-[var(--border)] bg-[var(--bg-elevated)] px-5 py-3"
            >
              <div className="relative flex items-center gap-2">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  autoFocus
                  value={quickSearch}
                  onChange={(e) => setQuickSearch(e.target.value)}
                  placeholder="Buscar filmes, séries ou listas"
                  aria-label="Busca rápida mobile"
                  className="h-10 flex-1 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] pl-9 pr-3 text-xs text-[var(--text)] focus:border-[var(--gold)] focus:outline-none"
                />
                <button
                  type="submit"
                  className="h-10 touch-manipulation rounded-[6px] bg-[var(--primary)] px-3.5 text-xs font-bold text-[var(--primary-foreground)]"
                >
                  Buscar
                </button>
              </div>
            </form>
          ) : null}

          {menuOpen ? (
            <div className="border-t border-[var(--border)] bg-[var(--bg-elevated)] px-5 py-4">
              <nav aria-label="Navegação móvel" className="grid grid-cols-2 gap-1.5">
                {[...SPACE_NAV_ITEMS, ...EXPLORE_NAV_ITEMS, ...MORE_NAV_ITEMS, { label: 'Configurações', href: '/configuracoes', icon: Settings }].map(
                  ({ label, href, icon: Icon }) => {
                    const active = isRouteActive(pathname, href);
                    return (
                      <Link
                        key={href}
                        href={href}
                        aria-current={active ? 'page' : undefined}
                        onClick={() => setMenuOpen(false)}
                        className={`flex touch-manipulation items-center gap-2 rounded-[6px] px-3 py-2 text-[12px] font-medium ${
                          active
                            ? 'bg-[var(--primary-tint)] text-[var(--text)]'
                            : 'text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--gold)]" aria-hidden="true" />
                        <span className="truncate">{label}</span>
                      </Link>
                    );
                  },
                )}
              </nav>
              <div className="mt-3 flex items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
                <Link
                  href="/perfil"
                  onClick={() => setMenuOpen(false)}
                  className="flex min-w-0 flex-1 touch-manipulation items-center gap-2.5 rounded-[6px] p-1 transition-colors hover:bg-[var(--bg-muted)]"
                >
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--primary-tint)] text-[11px] font-bold text-[var(--gold)] ring-1 ring-[var(--border)]">
                    {resolvedAvatarUrl ? (
                      <img src={resolvedAvatarUrl} alt={displayLabel} className="h-full w-full object-cover" />
                    ) : (
                      initials
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[12px] font-semibold text-[var(--text)]">
                      {displayLabel}
                    </span>
                    <span className="block truncate text-[10px] text-[var(--text-muted)]">
                      {user?.email}
                    </span>
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex touch-manipulation items-center gap-1.5 rounded-[6px] bg-[var(--danger-bg)] px-3 py-1.5 text-[12px] font-medium text-[var(--danger-text)]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sair
                </button>
              </div>
            </div>
          ) : null}
        </header>

        {/* Área de conteúdo principal */}
        <main className="mx-auto w-full max-w-[1920px] flex-1 px-5 py-7 pb-32 sm:px-8 md:px-6 lg:px-12 lg:py-9 md:pb-12">
          {user && user.emailVerified === false && pathname !== '/verificar-conta' ? (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--gold)]/35 bg-[var(--primary-tint)] px-4 py-3 text-xs text-[var(--text)]">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
                <span>
                  Confirme seu e-mail ({user.email}) com o código de verificação para proteger sua
                  conta.
                </span>
              </div>
              <Link
                href="/verificar-conta"
                className="inline-flex items-center gap-1 font-semibold text-[var(--gold)] hover:underline"
              >
                <span>Verificar por código</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          ) : null}
          {children}
          <footer className="mt-10 border-t border-[var(--border)] pt-5 text-[11px] text-[var(--text-muted)]">
            Dados de catálogo por TMDB · Tendências por Trakt · Disponibilidade e links de streaming por Watchmode. Este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB.
          </footer>
        </main>

        {/* Dock inferior flutuante Mobile */}
        <nav
          aria-label="Navegação rápida móvel"
          className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 mx-auto flex h-[64px] max-w-md items-center justify-around gap-1 rounded-[22px] border border-[var(--border)]/80 bg-[var(--bg-elevated)]/90 px-2 shadow-[0_12px_36px_rgba(0,0,0,0.42)] backdrop-blur-xl md:hidden"
        >
          {mobileDockRoutes
            .map((href) => MOBILE_DOCK_ITEM_MAP[href])
            .filter(Boolean)
            .map(({ label, href, icon: Icon }) => {
              const active = isRouteActive(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex min-w-0 flex-1 touch-manipulation flex-col items-center justify-center gap-1 rounded-[16px] px-1 py-1.5 text-[10px] transition-colors ${
                    active
                      ? 'bg-[var(--primary)]/15 font-semibold text-[var(--primary)]'
                      : 'font-normal text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon
                    className={`h-5 w-5 ${active ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'}`}
                    aria-hidden="true"
                  />
                  <span className="max-w-full truncate">{label}</span>
                </Link>
              );
            })}
        </nav>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <ClaquetCastProvider>
        <AppShellInner>{children}</AppShellInner>
        <ClaquetCastMiniController />
      </ClaquetCastProvider>
    </AuthProvider>
  );
}
