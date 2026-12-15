'use client';

import { useEffect, useState } from 'react';
import { Delete, Keyboard, Loader2, Search, Space, X } from 'lucide-react';
import {
  getCinestreamCatalog,
  type CinestreamCatalogItem,
} from '@/lib/cinestream-api';
import { MediaCard } from './MediaCard';

interface TVSearchViewProps {
  genres: Array<{ id: number; name: string }>;
  watchlistIds: Set<number>;
  initialSuggestions: CinestreamCatalogItem[];
  isLightTheme?: boolean;
  onSelectItem: (item: CinestreamCatalogItem) => void;
  onMoveLeftToSidebar?: () => void;
}

const VIRTUAL_KEYS = [
  ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'],
  ['K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T'],
  ['U', 'V', 'W', 'X', 'Y', 'Z', '0', '1', '2', '3'],
  ['4', '5', '6', '7', '8', '9'],
];

export function TVSearchView({
  genres,
  watchlistIds,
  initialSuggestions,
  isLightTheme = false,
  onSelectItem,
  onMoveLeftToSidebar,
}: TVSearchViewProps) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'MOVIE' | 'SERIES'>('ALL');
  const [selectedGenreId, setSelectedGenreId] = useState<number | undefined>(undefined);
  const [showVirtualKeyboard, setShowVirtualKeyboard] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<CinestreamCatalogItem[]>(initialSuggestions);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed && !selectedGenreId && typeFilter === 'ALL') {
      setResults(initialSuggestions);
      return;
    }

    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      getCinestreamCatalog({
        source: 'tmdb',
        type: typeFilter,
        q: trimmed || undefined,
        genreId: selectedGenreId,
        limit: 24,
      })
        .then((res) => {
          if (!active) return;
          if (trimmed && Array.isArray(res.searchResults)) {
            setResults(res.searchResults);
          } else {
            const seen = new Set<number>();
            const merged: CinestreamCatalogItem[] = [];
            for (const shelf of res.shelves ?? []) {
              for (const it of shelf.items) {
                if (!seen.has(it.id)) {
                  seen.add(it.id);
                  merged.push(it);
                }
              }
            }
            setResults(merged);
          }
        })
        .catch(() => {
          if (active) setResults([]);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, typeFilter, selectedGenreId, initialSuggestions]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">Buscar</h1>
          <p className="text-xs sm:text-sm opacity-65">
            Encontre filmes e séries por título, tipo ou gênero
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowVirtualKeyboard((v) => !v)}
          className={`inline-flex items-center gap-2 self-start rounded-xl border px-3.5 py-2 text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
            showVirtualKeyboard
              ? 'border-[#0064FF] bg-[#0064FF] text-white'
              : isLightTheme
                ? 'border-slate-300 bg-white text-slate-700'
                : 'border-white/15 bg-white/10 text-white'
          }`}
        >
          <Keyboard className="h-4 w-4" />
          {showVirtualKeyboard ? 'Ocultar Teclado TV' : 'Teclado Controle Remoto'}
        </button>
      </div>

      {/* Campo de Busca */}
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-4 h-5 w-5 opacity-50" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' && !query) {
              onMoveLeftToSidebar?.();
            }
          }}
          placeholder="Digite o nome de um filme ou série..."
          className={`w-full rounded-2xl border py-3.5 pl-12 pr-12 text-sm sm:text-base font-medium outline-none transition focus:ring-2 focus:ring-[#0064FF] ${
            isLightTheme
              ? 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
              : 'border-white/15 bg-white/10 text-white placeholder:text-slate-400'
          }`}
        />
        {query && (
          <button
            type="button"
            aria-label="Limpar busca"
            onClick={() => setQuery('')}
            className="absolute right-3 rounded-lg p-1.5 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Teclado Virtual D-Pad para TV */}
      {showVirtualKeyboard && (
        <div
          className={`space-y-2 rounded-2xl border p-4 ${
            isLightTheme ? 'border-slate-200 bg-slate-100' : 'border-white/10 bg-white/5'
          }`}
        >
          {VIRTUAL_KEYS.map((row, rIdx) => (
            <div key={rIdx} className="flex flex-wrap gap-1.5">
              {row.map((char) => (
                <button
                  key={char}
                  type="button"
                  onClick={() => setQuery((q) => q + char)}
                  className={`h-10 min-w-[2.4rem] flex-1 rounded-lg border text-sm font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    isLightTheme
                      ? 'border-slate-300 bg-white text-slate-900 hover:bg-slate-200'
                      : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  {char}
                </button>
              ))}
            </div>
          ))}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => setQuery((q) => q + ' ')}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/10 py-2.5 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
            >
              <Space className="h-4 w-4" />
              Espaço
            </button>
            <button
              type="button"
              onClick={() => setQuery((q) => q.slice(0, -1))}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/10 py-2.5 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
            >
              <Delete className="h-4 w-4" />
              Apagar
            </button>
            <button
              type="button"
              onClick={() => setQuery('')}
              className="inline-flex items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs font-bold text-rose-300 focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
            >
              Limpar
            </button>
          </div>
        </div>
      )}

      {/* Filtros Rápidos */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'ALL', label: 'Todos' },
              { id: 'MOVIE', label: 'Filmes' },
              { id: 'SERIES', label: 'Séries' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTypeFilter(tab.id)}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                typeFilter === tab.id
                  ? 'bg-[#0064FF] text-white'
                  : isLightTheme
                    ? 'bg-slate-200 text-slate-700'
                    : 'bg-white/10 text-slate-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {genres.length > 0 && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedGenreId(undefined)}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${
                selectedGenreId === undefined
                  ? 'border-[#0064FF] bg-[#0064FF]/20 text-[#3b82f6]'
                  : isLightTheme
                    ? 'border-slate-300 bg-white text-slate-600'
                    : 'border-white/15 bg-white/5 text-slate-300'
              }`}
            >
              Todos os gêneros
            </button>
            {genres.slice(0, 16).map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setSelectedGenreId(g.id === selectedGenreId ? undefined : g.id)}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${
                  selectedGenreId === g.id
                    ? 'border-[#0064FF] bg-[#0064FF]/20 text-[#3b82f6]'
                    : isLightTheme
                      ? 'border-slate-300 bg-white text-slate-600'
                      : 'border-white/15 bg-white/5 text-slate-300'
                }`}
              >
                {g.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Resultados */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wider opacity-70">
            {query.trim() ? `Resultados para "${query.trim()}"` : 'Sugestões e Tendências'}
          </h2>
          {loading && <Loader2 className="h-4 w-4 animate-spin text-[#0064FF]" />}
        </div>

        {results.length === 0 && !loading ? (
          <div className="rounded-2xl border border-dashed border-white/15 p-10 text-center text-sm opacity-70">
            Nenhum título encontrado para os filtros selecionados.
          </div>
        ) : (
          <div className="flex flex-wrap gap-3 sm:gap-4">
            {results.map((item, idx) => (
              <MediaCard
                key={`${item.id}-${idx}`}
                item={item}
                inWatchlist={watchlistIds.has(item.id)}
                isLightTheme={isLightTheme}
                onSelect={onSelectItem}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
