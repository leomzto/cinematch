'use client';

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Clapperboard,
  Film,
  Home,
  Search,
  Settings,
  Tv,
  User,
} from 'lucide-react';
import type { TVSection } from './tv-types';

interface TVNavigationSidebarProps {
  activeSection: TVSection;
  onSelectSection: (section: TVSection) => void;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  userName?: string | null;
  userAvatarUrl?: string | null;
  watchlistCount?: number;
  isLightTheme?: boolean;
  onReturnFocus?: () => void;
}

const SIDEBAR_ORDER: TVSection[] = [
  'profile',
  'search',
  'home',
  'movies',
  'series',
  'watchlist',
  'settings',
];

const NAV_ITEMS: Array<{ id: TVSection; label: string; icon: typeof Home }> = [
  { id: 'search', label: 'Buscar', icon: Search },
  { id: 'home', label: 'Início', icon: Home },
  { id: 'movies', label: 'Filmes', icon: Film },
  { id: 'series', label: 'Séries', icon: Tv },
  { id: 'watchlist', label: 'Minha Lista', icon: Bookmark },
];

export const TVNavigationSidebar = memo(function TVNavigationSidebar({
  activeSection,
  onSelectSection,
  expanded,
  onExpandedChange,
  userName,
  userAvatarUrl,
  watchlistCount = 0,
  isLightTheme = false,
  onReturnFocus,
}: TVNavigationSidebarProps) {
  const sidebarRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const returnFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoveredSectionRef = useRef<TVSection | null>(null);
  const [focusedIdx, setFocusedIdx] = useState(2);
  const focusedIdxRef = useRef(2);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    window.addEventListener('claquet:network-restored', goOnline);
    window.addEventListener('claquet:network-lost', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('claquet:network-restored', goOnline);
      window.removeEventListener('claquet:network-lost', goOffline);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (returnFocusTimerRef.current) {
        clearTimeout(returnFocusTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!expanded) return;

    const targetSection = hoveredSectionRef.current ?? activeSection;
    const idx = Math.max(0, SIDEBAR_ORDER.indexOf(targetSection));
    focusedIdxRef.current = idx;
    setFocusedIdx(idx);

    const rafId = requestAnimationFrame(() => {
      itemRefs.current[SIDEBAR_ORDER[idx]]?.focus({ preventScroll: true });
    });

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [expanded, activeSection]);

  const handleItemMouseEnter = useCallback((sectionId: TVSection) => {
    hoveredSectionRef.current = sectionId;
    const idx = SIDEBAR_ORDER.indexOf(sectionId);
    if (idx < 0) return;
    focusedIdxRef.current = idx;
    setFocusedIdx(idx);
    itemRefs.current[sectionId]?.focus({ preventScroll: true });
  }, []);

  const selectAndReturnFocus = useCallback(
    (sec: TVSection) => {
      if (returnFocusTimerRef.current) {
        clearTimeout(returnFocusTimerRef.current);
        returnFocusTimerRef.current = null;
      }
      onSelectSection(sec);
      onExpandedChange(false);
    },
    [onSelectSection, onExpandedChange],
  );

  useEffect(() => {
    if (!expanded) return;

    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const code = e.keyCode || e.which;
      const stopEvent = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
      };

      if (e.key === 'ArrowDown' || e.key === 'Down' || code === 40) {
        stopEvent();
        const nextIdx = (focusedIdxRef.current + 1) % SIDEBAR_ORDER.length;
        focusedIdxRef.current = nextIdx;
        setFocusedIdx(nextIdx);
        itemRefs.current[SIDEBAR_ORDER[nextIdx]]?.focus({ preventScroll: true });
      } else if (e.key === 'ArrowUp' || e.key === 'Up' || code === 38) {
        stopEvent();
        const prevIdx = (focusedIdxRef.current - 1 + SIDEBAR_ORDER.length) % SIDEBAR_ORDER.length;
        focusedIdxRef.current = prevIdx;
        setFocusedIdx(prevIdx);
        itemRefs.current[SIDEBAR_ORDER[prevIdx]]?.focus({ preventScroll: true });
      } else if (
        e.key === 'ArrowLeft' ||
        e.key === 'Left' ||
        code === 37 ||
        e.key === 'Tab' ||
        code === 9
      ) {
        stopEvent();
      } else if (
        e.key === 'ArrowRight' ||
        e.key === 'Right' ||
        code === 39 ||
        e.key === 'Escape' ||
        e.key === 'Backspace' ||
        e.key === 'GoBack' ||
        code === 27 ||
        code === 4 ||
        code === 461 ||
        code === 10009
      ) {
        stopEvent();
        onExpandedChange(false);
        onReturnFocus?.();
      } else if (e.key === 'Enter' || e.key === 'DPadCenter' || code === 13 || code === 23) {
        stopEvent();
        selectAndReturnFocus(SIDEBAR_ORDER[focusedIdxRef.current]);
      }
    };

    window.addEventListener('keydown', handleWindowKeyDown, false);
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown, false);
    };
  }, [expanded, onExpandedChange, onReturnFocus, selectAndReturnFocus]);

  const surfaceBg = isLightTheme
    ? expanded
      ? 'bg-gradient-to-r from-white via-white/95 to-white/90 text-slate-900 border-slate-200/80'
      : 'bg-white/92 text-slate-900 border-slate-200/80'
    : expanded
      ? 'bg-[#070B14]/96 text-white border-white/12'
      : 'bg-[#070B14]/92 text-white border-white/10';

  const profileFocused = expanded && focusedIdx === SIDEBAR_ORDER.indexOf('profile');
  const settingsFocused = expanded && focusedIdx === SIDEBAR_ORDER.indexOf('settings');

  return (
    <aside
      ref={sidebarRef}
      data-tv-sidebar="true"
      onMouseEnter={() => onExpandedChange(true)}
      onMouseLeave={() => {
        hoveredSectionRef.current = null;
        onExpandedChange(false);
        if (
          typeof document !== 'undefined' &&
          sidebarRef.current?.contains(document.activeElement)
        ) {
          onReturnFocus?.();
        }
      }}
      style={{ contain: 'layout style paint' }}
      className={`hidden md:flex fixed left-0 top-0 bottom-0 z-40 flex-col justify-between border-r select-none ${surfaceBg} ${
        expanded ? 'w-[260px]' : 'w-[80px]'
      }`}
    >
      {/* Topo: Logo + Perfil */}
      <div className="flex flex-col space-y-3 pt-5 px-3">
        <div className="flex items-center px-2 pb-2">
          <div className="mr-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-none bg-[#0064FF] text-white shadow-md shadow-[#0064FF]/30">
            <Clapperboard className="h-5 w-5" />
          </div>
          {expanded && (
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold tracking-tight">Claquet TV+</p>
              <p className="truncate text-[10px] font-semibold uppercase tracking-[0.16em] opacity-60">
                Streaming
              </p>
            </div>
          )}
        </div>

        <button
          ref={(el) => {
            itemRefs.current['profile'] = el;
          }}
          data-tv-nav="profile"
          tabIndex={expanded ? 0 : -1}
          type="button"
          aria-label={userName || 'Perfil'}
          aria-current={activeSection === 'profile' ? 'page' : undefined}
          onMouseEnter={() => handleItemMouseEnter('profile')}
          onClick={() => selectAndReturnFocus('profile')}
          className={`group relative flex touch-manipulation items-center rounded-xl px-2.5 py-2 text-left transition-transform duration-75 focus:outline-none ${
            profileFocused
              ? 'ring-2 ring-white bg-[#0064FF] text-white'
              : `focus:ring-2 focus:ring-[#0064FF] ${
                  activeSection === 'profile'
                    ? isLightTheme
                      ? 'bg-[#0064FF]/15 text-[#0050cc]'
                      : 'bg-[#0064FF]/20 text-[#3b82f6]'
                    : isLightTheme
                      ? 'hover:bg-slate-200/80'
                      : 'hover:bg-white/10'
                }`
          }`}
        >
          {activeSection === 'profile' && (
            <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#0064FF]" />
          )}
          {userAvatarUrl ? (
            <img
              src={userAvatarUrl}
              alt={userName || 'Perfil'}
              decoding="async"
              className="h-8 w-8 shrink-0 rounded-full object-cover ring-2 ring-white/20"
            />
          ) : (
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                isLightTheme ? 'bg-slate-200 text-slate-700' : 'bg-white/10'
              }`}
            >
              <User className="h-4 w-4" />
            </div>
          )}
          {expanded && (
            <div className="ml-3 min-w-0 flex-1">
              <p className="truncate text-sm font-bold">{userName || 'Perfil'}</p>
              <p className="truncate text-[11px] opacity-60">Conta Claquet</p>
            </div>
          )}
        </button>
      </div>

      {/* Centro: Navegação principal */}
      <nav aria-label="Navegação Claquet TV+" className="flex flex-col space-y-1.5 px-3">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          const isFocused = expanded && focusedIdx === SIDEBAR_ORDER.indexOf(item.id);
          return (
            <button
              key={item.id}
              ref={(el) => {
                itemRefs.current[item.id] = el;
              }}
              data-tv-nav={item.id}
              tabIndex={expanded ? 0 : -1}
              type="button"
              title={item.label}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              onMouseEnter={() => handleItemMouseEnter(item.id)}
              onClick={() => selectAndReturnFocus(item.id)}
              className={`group relative flex touch-manipulation items-center rounded-xl px-3 py-3 text-left transition-transform duration-75 focus:outline-none ${
                isFocused
                  ? 'ring-2 ring-white bg-[#0064FF] text-white'
                  : `focus:ring-2 focus:ring-[#0064FF] ${
                      active
                        ? expanded
                          ? 'bg-[#0064FF] text-white shadow-md shadow-[#0064FF]/30'
                          : isLightTheme
                            ? 'bg-[#0064FF] text-white shadow-sm shadow-[#0064FF]/25'
                            : 'bg-white/15 text-white shadow-sm'
                        : isLightTheme
                          ? 'text-slate-700 hover:bg-slate-200/70'
                          : 'text-slate-400 hover:bg-white/10 hover:text-white'
                    }`
              }`}
            >
              {active && (
                <span className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full bg-[#0064FF]" />
              )}
              <Icon className="h-5 w-5 shrink-0" />
              {expanded && (
                <span className="ml-3.5 flex flex-1 items-center justify-between truncate text-sm font-semibold">
                  <span className="truncate">{item.label}</span>
                  {item.id === 'watchlist' && watchlistCount > 0 && (
                    <span
                      className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        active || isFocused
                          ? 'bg-white/20 text-white'
                          : isLightTheme
                            ? 'bg-slate-200 text-slate-800'
                            : 'bg-white/15 text-white'
                      }`}
                    >
                      {watchlistCount}
                    </span>
                  )}
                </span>
              )}
              {!expanded && active && (
                <span className="ml-1 text-[10px] opacity-60" aria-hidden="true">‹</span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Base: Configurações */}
      <div className="px-3 pb-5">
        {!isOnline && (
          <div
            className={`mb-2 flex items-center justify-center rounded-lg px-2 py-1 text-[10px] font-bold ${
              isLightTheme ? 'bg-rose-100 text-rose-800' : 'bg-rose-500/15 text-rose-300'
            }`}
          >
            <span className={`${expanded ? 'mr-1.5 ' : ''}h-2 w-2 rounded-full bg-rose-500`} />
            {expanded && <span>Sem internet</span>}
          </div>
        )}
        <button
          ref={(el) => {
            itemRefs.current['settings'] = el;
          }}
          data-tv-nav="settings"
          tabIndex={expanded ? 0 : -1}
          type="button"
          title="Configurações"
          aria-label="Configurações"
          aria-current={activeSection === 'settings' ? 'page' : undefined}
          onMouseEnter={() => handleItemMouseEnter('settings')}
          onClick={() => selectAndReturnFocus('settings')}
          className={`group relative flex w-full touch-manipulation items-center rounded-xl px-3 py-3 text-left transition-transform duration-75 focus:outline-none ${
            settingsFocused
              ? 'ring-2 ring-white bg-[#0064FF] text-white'
              : `focus:ring-2 focus:ring-[#0064FF] ${
                  activeSection === 'settings'
                    ? isLightTheme
                      ? 'bg-[#0064FF] text-white'
                      : 'bg-white/15 text-white'
                    : isLightTheme
                      ? 'text-slate-700 hover:bg-slate-200/70'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`
          }`}
        >
          {activeSection === 'settings' && (
            <span className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full bg-[#0064FF]" />
          )}
          <Settings className="h-5 w-5 shrink-0" />
          {expanded && <span className="ml-3.5 truncate text-sm font-semibold">Configurações</span>}
        </button>
      </div>
    </aside>
  );
});
