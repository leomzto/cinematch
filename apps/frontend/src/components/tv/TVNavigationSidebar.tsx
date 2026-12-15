'use client';

import { memo, useCallback, useEffect, useRef } from 'react';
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
  isLightTheme?: boolean;
  onReturnFocus?: () => void;
}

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
  isLightTheme = false,
  onReturnFocus,
}: TVNavigationSidebarProps) {
  const sidebarRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const returnFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (returnFocusTimerRef.current) {
        clearTimeout(returnFocusTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (expanded) {
      const activeBtn = itemRefs.current[activeSection] ?? itemRefs.current['home'];
      activeBtn?.focus();
    }
  }, [expanded, activeSection]);

  const selectAndReturnFocus = useCallback(
    (sec: TVSection) => {
      onSelectSection(sec);
      onExpandedChange(false);
      if (returnFocusTimerRef.current) {
        clearTimeout(returnFocusTimerRef.current);
      }
      if (onReturnFocus) {
        returnFocusTimerRef.current = setTimeout(() => {
          returnFocusTimerRef.current = null;
          onReturnFocus();
        }, 60);
      }
    },
    [onSelectSection, onExpandedChange, onReturnFocus],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      const order: TVSection[] = ['profile', 'search', 'home', 'movies', 'series', 'watchlist', 'settings'];
      const currentElement = document.activeElement as HTMLButtonElement | null;
      const currentId = currentElement?.dataset?.tvNav as TVSection | undefined;
      const idx = currentId ? order.indexOf(currentId) : -1;
      const code = e.keyCode || e.which;

      if (e.key === 'ArrowDown' || code === 40) {
        e.preventDefault();
        const next = order[(idx + 1 + order.length) % order.length];
        itemRefs.current[next]?.focus();
      } else if (e.key === 'ArrowUp' || code === 38) {
        e.preventDefault();
        const prev = order[(idx - 1 + order.length) % order.length];
        itemRefs.current[prev]?.focus();
      } else if (
        e.key === 'ArrowRight' ||
        e.key === 'Escape' ||
        e.key === 'Backspace' ||
        e.key === 'GoBack' ||
        code === 39 ||
        code === 27 ||
        code === 4 ||
        code === 461 ||
        code === 10009
      ) {
        e.preventDefault();
        onExpandedChange(false);
        onReturnFocus?.();
      } else if ((e.key === 'Enter' || e.key === 'DPadCenter' || code === 13 || code === 23) && currentId) {
        e.preventDefault();
        selectAndReturnFocus(currentId);
      }
    },
    [onExpandedChange, onReturnFocus, selectAndReturnFocus],
  );

  const surfaceBg = isLightTheme
    ? expanded
      ? 'bg-gradient-to-r from-white via-white/95 to-white/90 text-slate-900 border-slate-200/80'
      : 'bg-white/92 text-slate-900 border-slate-200/80'
    : expanded
      ? 'bg-[#070B14]/96 text-white border-white/12'
      : 'bg-[#070B14]/92 text-white border-white/10';

  return (
    <aside
      ref={sidebarRef}
      data-tv-sidebar="true"
      onMouseEnter={() => onExpandedChange(true)}
      onMouseLeave={() => onExpandedChange(false)}
      onKeyDown={handleKeyDown}
      className={`hidden md:flex fixed left-0 top-0 bottom-0 z-40 flex-col justify-between border-r transition-transform duration-75 select-none ${surfaceBg} ${
        expanded ? 'w-[260px] shadow-lg shadow-black/50' : 'w-[80px]'
      }`}
    >
      {/* Topo: Logo + Perfil */}
      <div className="flex flex-col gap-3 pt-5 px-3">
        <div className="flex items-center gap-3 px-2 pb-2">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-none bg-[#0064FF] text-white shadow-md shadow-[#0064FF]/30">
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
          onClick={() => selectAndReturnFocus('profile')}
          className={`group relative flex items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-transform duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
            activeSection === 'profile'
              ? 'bg-[#0064FF]/20 text-[#3b82f6]'
              : 'hover:bg-white/10'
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
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10">
              <User className="h-4 w-4" />
            </div>
          )}
          {expanded && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold">{userName || 'Perfil'}</p>
              <p className="truncate text-[11px] opacity-60">Conta Claquet</p>
            </div>
          )}
        </button>
      </div>

      {/* Centro: Navegação principal */}
      <nav aria-label="Navegação Claquet TV+" className="flex flex-col gap-1.5 px-3">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              ref={(el) => {
                itemRefs.current[item.id] = el;
              }}
              data-tv-nav={item.id}
              tabIndex={expanded ? 0 : -1}
              type="button"
              onClick={() => selectAndReturnFocus(item.id)}
              className={`group relative flex items-center gap-3.5 rounded-xl px-3 py-3 text-left transition-transform duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                active
                  ? expanded
                    ? 'bg-[#0064FF] text-white shadow-md shadow-[#0064FF]/30'
                    : isLightTheme
                      ? 'bg-[#0064FF] text-white shadow-sm shadow-[#0064FF]/25'
                      : 'bg-white/15 text-white shadow-sm'
                  : isLightTheme
                    ? 'text-slate-700 hover:bg-slate-200/70'
                    : 'text-slate-400 hover:bg-white/10 hover:text-white'
              }`}
            >
              {active && (
                <span className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full bg-[#0064FF]" />
              )}
              <Icon className="h-5 w-5 shrink-0" />
              {expanded && <span className="truncate text-sm font-semibold">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      {/* Base: Configurações */}
      <div className="px-3 pb-5">
        <button
          ref={(el) => {
            itemRefs.current['settings'] = el;
          }}
          data-tv-nav="settings"
          tabIndex={expanded ? 0 : -1}
          type="button"
          onClick={() => selectAndReturnFocus('settings')}
          className={`group relative flex w-full items-center gap-3.5 rounded-xl px-3 py-3 text-left transition-transform duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
            activeSection === 'settings'
              ? isLightTheme
                ? 'bg-[#0064FF] text-white'
                : 'bg-white/15 text-white'
              : isLightTheme
                ? 'text-slate-700 hover:bg-slate-200/70'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
          }`}
        >
          {activeSection === 'settings' && (
            <span className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full bg-[#0064FF]" />
          )}
          <Settings className="h-5 w-5 shrink-0" />
          {expanded && <span className="truncate text-sm font-semibold">Configurações</span>}
        </button>
      </div>
    </aside>
  );
});
