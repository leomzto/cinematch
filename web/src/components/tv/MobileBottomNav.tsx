'use client';

import { Bookmark, Clapperboard, Home, Search, Settings, User } from 'lucide-react';
import type { TVSection } from './tv-types';

interface MobileBottomNavProps {
  activeSection: TVSection;
  onSelectSection: (section: TVSection) => void;
  isLightTheme?: boolean;
}

const MOBILE_TABS: Array<{ id: TVSection; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Início', icon: Home },
  { id: 'search', label: 'Buscar', icon: Search },
  { id: 'watchlist', label: 'Minha Lista', icon: Bookmark },
  { id: 'profile', label: 'Perfil', icon: User },
];

export function MobileTopBar({
  activeSection,
  onSelectSection,
  isLightTheme = false,
}: MobileBottomNavProps) {
  return (
    <header
      className={`md:hidden sticky top-0 z-30 flex items-center justify-between px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-xl border-b ${
        isLightTheme
          ? 'bg-white/85 border-slate-200 text-slate-900'
          : 'bg-[#050811]/85 border-white/10 text-white'
      }`}
    >
      <button
        type="button"
        onClick={() => onSelectSection('home')}
        className="flex touch-manipulation items-center gap-2.5"
      >
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0064FF] text-white shadow-md shadow-[#0064FF]/40">
          <Clapperboard className="h-4 w-4" />
        </div>
        <span className="text-base font-extrabold tracking-tight">Claquet TV+</span>
      </button>

      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-current={activeSection === 'movies' ? 'page' : undefined}
          onClick={() => onSelectSection('movies')}
          className={`touch-manipulation rounded-full px-3 py-1 text-xs font-semibold transition ${
            activeSection === 'movies'
              ? 'bg-[#0064FF] text-white'
              : isLightTheme
                ? 'bg-slate-200/80 text-slate-700'
                : 'bg-white/10 text-slate-300'
          }`}
        >
          Filmes
        </button>
        <button
          type="button"
          aria-current={activeSection === 'series' ? 'page' : undefined}
          onClick={() => onSelectSection('series')}
          className={`touch-manipulation rounded-full px-3 py-1 text-xs font-semibold transition ${
            activeSection === 'series'
              ? 'bg-[#0064FF] text-white'
              : isLightTheme
                ? 'bg-slate-200/80 text-slate-700'
                : 'bg-white/10 text-slate-300'
          }`}
        >
          Séries
        </button>
        <button
          type="button"
          aria-label="Configurações"
          aria-current={activeSection === 'settings' ? 'page' : undefined}
          onClick={() => onSelectSection('settings')}
          className={`flex h-8 w-8 touch-manipulation items-center justify-center rounded-full transition ${
            activeSection === 'settings'
              ? 'bg-[#0064FF] text-white'
              : isLightTheme
                ? 'bg-slate-200/80 text-slate-700'
                : 'bg-white/10 text-slate-200'
          }`}
        >
          <Settings className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}

export function MobileBottomNav({
  activeSection,
  onSelectSection,
  isLightTheme = false,
}: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Navegação Mobile Claquet TV+"
      className={`md:hidden fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around border-t px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-xl ${
        isLightTheme
          ? 'bg-white/90 border-slate-200 text-slate-700'
          : 'bg-[#070b14]/94 border-white/12 text-slate-300'
      }`}
    >
      {MOBILE_TABS.map((tab) => {
        const Icon = tab.icon;
        const active = activeSection === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            aria-current={active ? 'page' : undefined}
            onClick={() => onSelectSection(tab.id)}
            className={`flex touch-manipulation flex-col items-center gap-1 rounded-xl px-3 py-1 text-[11px] font-semibold transition ${
              active
                ? 'text-[#0064FF]'
                : isLightTheme
                  ? 'text-slate-600'
                  : 'text-slate-400'
            }`}
          >
            <Icon className="h-5 w-5" />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
