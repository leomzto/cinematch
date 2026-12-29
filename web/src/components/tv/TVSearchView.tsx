'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Calendar,
  Captions,
  Clock,
  Delete,
  Film,
  Loader2,
  Mic,
  RotateCcw,
  Search,
  ShieldCheck,
  Space,
  Sparkles,
  Star,
  Tv,
  Volume2,
  X,
} from 'lucide-react';
import { apiRequest, getProviders } from '@/lib/api';
import { TMDB_BR_STREAMING_PROVIDERS } from '@/lib/streaming-providers';
import type { CinestreamCatalogItem } from '@/lib/cinestream-api';
import { MediaCard } from './MediaCard';
import { resolveUserBadge, type TVPreferences, type TVUserBadgesMap } from './tv-types';

interface TVSearchViewProps {
  genres: Array<{ id: number; name: string }>;
  watchlistIds: Set<number>;
  userBadges?: TVUserBadgesMap;
  initialSuggestions: CinestreamCatalogItem[];
  preferences?: TVPreferences;
  onUpdatePreferences?: (next: TVPreferences) => void;
  isLightTheme?: boolean;
  onSelectItem: (item: CinestreamCatalogItem) => void;
  onOpenActions?: (item: CinestreamCatalogItem, triggerEl?: HTMLElement | null) => void;
  onMoveLeftToSidebar?: () => void;
  registerLoadMore?: (fn: (() => void) | null) => void;
}

interface SearchApiResponse {
  items: CinestreamCatalogItem[];
  page: number;
  limit: number;
  total: number;
  totalPages?: number;
}

const RECENT_SEARCHES_KEY = 'claquet:tv:recent-searches:v1';

// Grade fixa 6x6 (26 letras + 10 dígitos = 36 teclas)
const KEYBOARD_6X6 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('');
const ACCENTS_KEYBOARD = 'ÁÀÂÃÉÊÍÓÔÕÚÇ'.split('');

const QUICK_SUGGESTIONS = ['Ação', 'Ficção Científica', 'Suspense', 'Animação', 'Comédia', 'Drama'];

const ORIGINAL_LANGUAGE_OPTIONS = [
  { id: 'all', label: 'Qualquer' },
  { id: 'pt', label: 'Português' },
  { id: 'en', label: 'Inglês' },
  { id: 'es', label: 'Espanhol' },
  { id: 'ja', label: 'Japonês' },
  { id: 'ko', label: 'Coreano' },
  { id: 'fr', label: 'Francês' },
] as const;

const YEAR_RANGES = [
  { id: 'all', label: 'Todos', from: undefined, to: undefined },
  { id: '2026', label: '2026', from: 2026, to: 2026 },
  { id: '2025', label: '2025', from: 2025, to: 2025 },
  { id: '2020-2026', label: '2020–2026', from: 2020, to: 2026 },
  { id: '2010-2019', label: '2010–2019', from: 2010, to: 2019 },
  { id: '2000-2009', label: '2000–2009', from: 2000, to: 2009 },
  { id: 'classic', label: 'Clássicos', from: 1920, to: 1999 },
] as const;

const STREAMING_PROVIDERS = [
  { id: 0, name: 'Todos' },
  ...TMDB_BR_STREAMING_PROVIDERS,
];

const RATING_OPTIONS = [
  { id: 0, label: 'Qualquer' },
  { id: 6, label: '6.0+' },
  { id: 7, label: '7.0+' },
  { id: 7.5, label: '7.5+' },
  { id: 8, label: '8.0+' },
] as const;

const AGE_OPTIONS = [
  { id: -1, label: 'Todas' },
  { id: 0, label: 'Livre' },
  { id: 10, label: 'Até 10' },
  { id: 12, label: 'Até 12' },
  { id: 14, label: 'Até 14' },
  { id: 16, label: 'Até 16' },
  { id: 18, label: 'Até 18' },
] as const;

const SORT_OPTIONS = [
  { id: 'popularity', label: 'Populares' },
  { id: 'relevance', label: 'Relevância' },
  { id: 'rating', label: 'Melhor nota' },
  { id: 'releaseDate', label: 'Mais recentes' },
  { id: 'title', label: 'A–Z' },
] as const;

function loadRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}

function saveRecentSearch(term: string): string[] {
  const clean = term.trim();
  if (!clean || typeof window === 'undefined') return loadRecentSearches();
  const next = [clean, ...loadRecentSearches().filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage error
  }
  return next;
}

export function TVSearchView({
  genres,
  watchlistIds,
  userBadges,
  initialSuggestions,
  preferences,
  onUpdatePreferences,
  isLightTheme = false,
  onSelectItem,
  onOpenActions,
  registerLoadMore,
}: TVSearchViewProps) {
  const [query, setQuery] = useState('');
  const [keyboardLayer, setKeyboardLayer] = useState<'default' | 'accents'>('default');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'MOVIE' | 'SERIES'>('ALL');
  const [selectedGenreId, setSelectedGenreId] = useState<number | undefined>(undefined);
  const [languageFilter, setLanguageFilter] = useState<(typeof ORIGINAL_LANGUAGE_OPTIONS)[number]['id']>('all');
  const [genrePickerOpen, setGenrePickerOpen] = useState(false);
  const [providerPickerOpen, setProviderPickerOpen] = useState(false);
  const [providersList, setProvidersList] = useState<Array<{ id: number; name: string }>>(STREAMING_PROVIDERS);
  const [yearRangeId, setYearRangeId] = useState<string>('all');
  const [providerId, setProviderId] = useState<number>(0);
  const [minRating, setMinRating] = useState<number>(0);
  const [maxBrAge, setMaxBrAge] = useState<number>(-1);
  const [sortBy, setSortBy] = useState<(typeof SORT_OPTIONS)[number]['id']>('popularity');

  const [results, setResults] = useState<CinestreamCatalogItem[]>(initialSuggestions);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalResults, setTotalResults] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const requestIdRef = useRef(0);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const rightPaneRef = useRef<HTMLDivElement | null>(null);
  const queryRef = useRef(query);

  useEffect(() => {
    queryRef.current = query;
  }, [query]);

  useEffect(() => {
    setRecentSearches(loadRecentSearches());
    let active = true;
    getProviders()
      .then((list) => {
        if (!active || !Array.isArray(list) || list.length === 0) return;
        const normalized = list
          .filter((p) => typeof p?.id === 'number' && p.id > 0 && typeof p?.name === 'string')
          .map((p) => ({ id: p.id, name: p.name }));
        if (normalized.length > 0) {
          setProvidersList([{ id: 0, name: 'Todos' }, ...normalized]);
        }
      })
      .catch(() => {
        // mantém fallback STREAMING_PROVIDERS (resolvido no backend também por TMDB ID)
      });
    return () => {
      active = false;
    };
  }, []);

  // Suprime teclado virtual nativo (IME) enquanto a busca da TV estiver montada
  useEffect(() => {
    const nativeApp = (
      window as Window & {
        ClaquetNativeApp?: {
          setSoftInputSuppressed?: (suppressed: boolean) => void;
          hideSoftKeyboard?: () => void;
        };
      }
    ).ClaquetNativeApp;
    nativeApp?.setSoftInputSuppressed?.(true);
    nativeApp?.hideSoftKeyboard?.();
    return () => {
      nativeApp?.setSoftInputSuppressed?.(false);
    };
  }, []);

  // Suporte opcional a teclado físico no Desktop sem jamais focar <input> (bloqueia IME em TVs)
  const genrePickerOpenRef = useRef(genrePickerOpen);
  genrePickerOpenRef.current = genrePickerOpen;
  const providerPickerOpenRef = useRef(providerPickerOpen);
  providerPickerOpenRef.current = providerPickerOpen;

  useEffect(() => {
    const onPhysicalKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (document.querySelector('[role="dialog"]')) return;

      const code = e.keyCode || e.which;
      if (e.key === 'GoBack' || e.key === 'Escape' || code === 461 || code === 10009) {
        if (genrePickerOpenRef.current) {
          e.preventDefault();
          e.stopPropagation();
          setGenrePickerOpen(false);
          window.requestAnimationFrame(() =>
            document.getElementById('tv-search-genre-btn')?.focus({ preventScroll: true }),
          );
          return;
        }
        if (providerPickerOpenRef.current) {
          e.preventDefault();
          e.stopPropagation();
          setProviderPickerOpen(false);
          window.requestAnimationFrame(() =>
            document.getElementById('tv-search-provider-btn')?.focus({ preventScroll: true }),
          );
          return;
        }
        return;
      }

      if (e.key === 'Backspace') {
        if (genrePickerOpenRef.current) {
          e.preventDefault();
          e.stopPropagation();
          setGenrePickerOpen(false);
          window.requestAnimationFrame(() =>
            document.getElementById('tv-search-genre-btn')?.focus({ preventScroll: true }),
          );
          return;
        }
        if (providerPickerOpenRef.current) {
          e.preventDefault();
          e.stopPropagation();
          setProviderPickerOpen(false);
          window.requestAnimationFrame(() =>
            document.getElementById('tv-search-provider-btn')?.focus({ preventScroll: true }),
          );
          return;
        }
        const activeEl = document.activeElement as HTMLElement | null;
        const inLeftPane = Boolean(
          target?.closest?.('[data-tv-split-pane="left"]') ||
            activeEl?.closest?.('[data-tv-split-pane="left"]'),
        );
        if ((inLeftPane || activeEl === document.body) && queryRef.current.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          setQuery((q) => q.slice(0, -1));
        }
        return;
      }
      if (e.key.length === 1 && /^[a-zA-Z0-9À-ÿ ]$/.test(e.key)) {
        // Evita capturar espaço quando botão está focado com intenção de ativação
        if (e.key === ' ' && target?.tagName === 'BUTTON') return;
        setQuery((q) => (q + e.key).slice(0, 64));
      }
    };
    window.addEventListener('keydown', onPhysicalKeyDown, true);
    const onVoiceQuery = (ev: Event) => {
      const detail = (ev as CustomEvent<{ query?: string }>).detail;
      const spoken = typeof detail?.query === 'string' ? detail.query.trim() : '';
      if (spoken) {
        setQuery(spoken.slice(0, 64));
      }
    };
    window.addEventListener('claquet:tv-voice-query', onVoiceQuery);
    return () => {
      window.removeEventListener('keydown', onPhysicalKeyDown, true);
      window.removeEventListener('claquet:tv-voice-query', onVoiceQuery);
    };
  }, []);

  const fetchSearchPage = useCallback(
    async (targetPage: number, append: boolean) => {
      const reqId = ++requestIdRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);

      const yr = YEAR_RANGES.find((y) => y.id === yearRangeId);
      const qs = new URLSearchParams();
      if (query.trim()) qs.set('q', query.trim());
      qs.set('type', typeFilter);
      if (selectedGenreId) qs.set('genreIds', String(selectedGenreId));
      if (yr?.from) qs.set('yearFrom', String(yr.from));
      if (yr?.to) qs.set('yearTo', String(yr.to));
      if (languageFilter !== 'all') qs.set('language', languageFilter);
      if (providerId > 0) qs.set('providerIds', String(providerId));
      if (minRating > 0) qs.set('minTmdbRating', String(minRating));
      if (maxBrAge >= 0) qs.set('maxBrAge', String(maxBrAge));
      qs.set('sort', query.trim() && sortBy === 'popularity' ? 'relevance' : sortBy);
      qs.set('page', String(targetPage));
      qs.set('limit', '25');
      qs.set('saveHistory', query.trim() ? 'true' : 'false');

      try {
        setSearchError(null);
        const res = await apiRequest<SearchApiResponse>(`/search?${qs.toString()}`);
        if (reqId !== requestIdRef.current) return;
        const incoming = res.items ?? [];
        const computedTotalPages =
          res.totalPages ?? Math.max(1, Math.ceil((res.total ?? incoming.length) / (res.limit || 25)));
        setPage(res.page ?? targetPage);
        setTotalPages(computedTotalPages);
        setTotalResults(typeof res.total === 'number' ? res.total : incoming.length);
        setResults((prev) => {
          if (!append) return incoming;
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...incoming.filter((x) => !seen.has(x.id))];
        });
      } catch {
        if (reqId === requestIdRef.current) {
          if (!append) {
            setResults([]);
            setSearchError('Não foi possível carregar os resultados da busca. Verifique sua conexão.');
          } else {
            setSearchError('Erro ao carregar mais resultados. Tente novamente.');
          }
        }
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [
      query,
      typeFilter,
      selectedGenreId,
      yearRangeId,
      languageFilter,
      providerId,
      minRating,
      maxBrAge,
      sortBy,
    ],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchSearchPage(1, false);
    }, query.trim() ? 250 : 0);
    return () => clearTimeout(timer);
  }, [fetchSearchPage, query]);

  // Filtros de busca mantêm estado local sem sobrescrever preferências globais do player

  // Registra callback de loadMore para disparo D-Pad nas últimas 2 linhas
  useEffect(() => {
    if (!registerLoadMore) return undefined;
    registerLoadMore(() => {
      if (!loading && !loadingMore && page < totalPages) {
        void fetchSearchPage(page + 1, true);
      }
    });
    return () => registerLoadMore(null);
  }, [registerLoadMore, loading, loadingMore, page, totalPages, fetchSearchPage]);

  // Scroll Infinito automático no container da coluna direita
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const el = sentinelRef.current;
    const rootEl = rightPaneRef.current;
    if (!el || page >= totalPages || loading || loadingMore) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loading && !loadingMore && page < totalPages) {
          void fetchSearchPage(page + 1, true);
        }
      },
      { root: rootEl, rootMargin: '360px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [page, totalPages, loading, loadingMore, fetchSearchPage]);

  const activeFilterCount =
    (typeFilter !== 'ALL' ? 1 : 0) +
    (selectedGenreId ? 1 : 0) +
    (languageFilter !== 'all' ? 1 : 0) +
    (yearRangeId !== 'all' ? 1 : 0) +
    (providerId > 0 ? 1 : 0) +
    (minRating > 0 ? 1 : 0) +
    (maxBrAge >= 0 ? 1 : 0);

  const resetAllFilters = () => {
    setTypeFilter('ALL');
    setSelectedGenreId(undefined);
    setLanguageFilter('all');
    setYearRangeId('all');
    setProviderId(0);
    setProviderPickerOpen(false);
    setMinRating(0);
    setMaxBrAge(-1);
    setSortBy('popularity');
  };

  const handleSelectResult = useCallback(
    (item: CinestreamCatalogItem) => {
      if (queryRef.current.trim()) {
        setRecentSearches(saveRecentSearch(queryRef.current));
      }
      onSelectItem(item);
    },
    [onSelectItem],
  );

  const genreLabel = useMemo(() => {
    if (!selectedGenreId) return 'Todos';
    return genres.find((g) => g.id === selectedGenreId)?.name ?? 'Gênero';
  }, [selectedGenreId, genres]);

  const languageLabel = ORIGINAL_LANGUAGE_OPTIONS.find((o) => o.id === languageFilter)?.label ?? 'Qualquer';
  const yearLabel = YEAR_RANGES.find((y) => y.id === yearRangeId)?.label ?? 'Todos';
  const providerLabel = providersList.find((p) => p.id === providerId)?.name ?? 'Todos';
  const ratingLabel = RATING_OPTIONS.find((r) => r.id === minRating)?.label ?? 'Qualquer';
  const ageLabel = AGE_OPTIONS.find((a) => a.id === maxBrAge)?.label ?? 'Todas';
  const sortLabel = SORT_OPTIONS.find((s) => s.id === sortBy)?.label ?? 'Populares';

  const cycleLanguage = () => {
    const idx = ORIGINAL_LANGUAGE_OPTIONS.findIndex((o) => o.id === languageFilter);
    setLanguageFilter(ORIGINAL_LANGUAGE_OPTIONS[(idx + 1) % ORIGINAL_LANGUAGE_OPTIONS.length].id);
  };
  const cycleYear = () => {
    const idx = YEAR_RANGES.findIndex((o) => o.id === yearRangeId);
    setYearRangeId(YEAR_RANGES[(idx + 1) % YEAR_RANGES.length].id);
  };
  const cycleGenre = () => {
    if (genres.length === 0) return;
    if (!selectedGenreId) {
      setSelectedGenreId(genres[0].id);
      return;
    }
    const idx = genres.findIndex((g) => g.id === selectedGenreId);
    if (idx === -1 || idx + 1 >= genres.length) setSelectedGenreId(undefined);
    else setSelectedGenreId(genres[idx + 1].id);
  };
  const cycleProvider = () => {
    const idx = STREAMING_PROVIDERS.findIndex((p) => p.id === providerId);
    setProviderId(STREAMING_PROVIDERS[(idx + 1) % STREAMING_PROVIDERS.length].id);
  };
  const cycleRating = () => {
    const idx = RATING_OPTIONS.findIndex((r) => r.id === minRating);
    setMinRating(RATING_OPTIONS[(idx + 1) % RATING_OPTIONS.length].id);
  };
  const cycleAge = () => {
    const idx = AGE_OPTIONS.findIndex((a) => a.id === maxBrAge);
    setMaxBrAge(AGE_OPTIONS[(idx + 1) % AGE_OPTIONS.length].id);
  };
  const cycleSort = () => {
    const idx = SORT_OPTIONS.findIndex((s) => s.id === sortBy);
    setSortBy(SORT_OPTIONS[(idx + 1) % SORT_OPTIONS.length].id);
  };

  const filterChipCls = (active: boolean) =>
    `inline-flex touch-manipulation items-center [&>svg]:mr-1.5 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
      active
        ? 'border-[#0064FF] bg-[#0064FF]/25 text-[#93c5fd]'
        : isLightTheme
          ? 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
          : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
    }`;

  const kbdKeyCls = `flex h-9 md:h-10 lg:h-11 touch-manipulation items-center justify-center rounded-lg border text-sm sm:text-base font-bold transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
    isLightTheme
      ? 'border-slate-300 bg-white text-slate-900 hover:bg-slate-200 focus:bg-[#0064FF] focus:text-white'
      : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b] focus:bg-[#0064FF] focus:border-white'
  }`;

  return (
    <div
      data-tv-search-split="true"
      className="flex flex-col md:flex-row md:items-start"
    >
      {/* COLUNA ESQUERDA (~33%): Visor não-editável (zero IME) + Teclado 6x6 + Sugestões */}
      <aside
        data-tv-split-pane="left"
        className={`mb-4 w-full shrink-0 space-y-2 rounded-2xl border p-3 md:mb-0 md:mr-5 md:w-[36%] lg:w-[34%] xl:w-[31%] ${
          isLightTheme ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.03]'
        }`}
      >
        <div className="flex items-center">
          <Search className="mr-2 h-4 w-4 text-[#0064FF]" />
          <h1 className="text-lg font-black tracking-tight">Buscar</h1>
        </div>

        {/* Visor visual não-editável (nunca abre teclado nativo do sistema / IME) */}
        <div
          role="status"
          aria-live="polite"
          aria-label="Texto da busca"
          className={`flex min-h-[40px] items-center justify-between rounded-xl border px-3 py-2 text-sm font-semibold ${
            isLightTheme
              ? 'border-slate-300 bg-white text-slate-900'
              : 'border-white/15 bg-[#0b1222] text-white'
          }`}
        >
          <span className="truncate">
            {query ? (
              <>
                {query}
                <span className="ml-0.5 inline-block h-4 w-0.5 animate-pulse bg-[#0064FF] align-middle" />
              </>
            ) : (
              <span className="font-normal opacity-50">Selecione as letras abaixo...</span>
            )}
          </span>
        </div>

        {/* Limpar + Voz (Android TV) + Autocompletar instantâneo (Smart Typeahead TV) */}
        <div data-tv-nav-row="search-actions" data-tv-nav-wrap="true" className="flex flex-wrap items-center">
          <button
            id="tv-search-clear-btn"
            type="button"
            aria-label="Limpar busca"
            onClick={() => setQuery('')}
            className="mr-1.5 mb-1.5 inline-flex shrink-0 touch-manipulation items-center justify-center rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-300 transition-colors duration-75 hover:bg-rose-500/25 focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
          >
            <X className="mr-1.5 h-3.5 w-3.5" />
            Limpar
          </button>
          {typeof window !== 'undefined' &&
          typeof (window as Window & { ClaquetNativeApp?: { startVoiceSearch?: () => void } }).ClaquetNativeApp?.startVoiceSearch === 'function' ? (
            <button
              type="button"
              onClick={() => {
                (window as Window & { ClaquetNativeApp?: { startVoiceSearch?: () => void } }).ClaquetNativeApp?.startVoiceSearch?.();
              }}
              className="mr-1.5 mb-1.5 inline-flex shrink-0 touch-manipulation items-center justify-center rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-200 transition-colors duration-75 hover:bg-sky-500/25 focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
            >
              <Mic className="mr-1.5 h-3.5 w-3.5" />
              Voz
            </button>
          ) : null}
          {query.trim().length >= 2 &&
            (() => {
              const qLow = query.trim().toLowerCase();
              const candidates: string[] = [];
              const pushUnique = (label: string) => {
                if (
                  label &&
                  label.toLowerCase() !== qLow &&
                  !candidates.some((c) => c.toLowerCase() === label.toLowerCase())
                ) {
                  candidates.push(label);
                }
              };
              for (const r of recentSearches) {
                if (r.toLowerCase().includes(qLow)) pushUnique(r);
              }
              for (const item of results) {
                if (item.title.toLowerCase().includes(qLow)) pushUnique(item.title);
              }
              for (const g of genres) {
                if (g.name.toLowerCase().includes(qLow)) pushUnique(g.name);
              }
              return candidates.slice(0, 3).map((sug) => (
                <button
                  key={`typeahead-${sug}`}
                  type="button"
                  onClick={() => setQuery(sug)}
                  className={`mr-1.5 mb-1.5 truncate max-w-[140px] rounded-xl border px-3 py-2 text-xs sm:text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    isLightTheme
                      ? 'border-slate-300 bg-white text-slate-800'
                      : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                  }`}
                >
                  {sug}
                </button>
              ));
            })()}
        </div>

        {/* Teclado Alfanumérico 6x6 (A-Z, 0-9) / Camada de Acentos */}
        <div
          data-tv-nav-row="search-kbd-grid"
          data-tv-nav-wrap="true"
          className="flex flex-wrap -m-0.5"
        >
          {(keyboardLayer === 'accents' ? ACCENTS_KEYBOARD : KEYBOARD_6X6).map((char) => (
            <button
              key={char}
              type="button"
              onClick={() => setQuery((q) => (q + char).slice(0, 64))}
              style={{ width: 'calc(16.666% - 4px)', margin: '2px' }}
              className={kbdKeyCls}
            >
              {char}
            </button>
          ))}
        </div>

        {/* Barra inferior: Acentos, Espaço e Apagar */}
        <div data-tv-nav-row="search-kbd-bottom" className="flex items-center">
          <button
            type="button"
            data-testid="tv-search-accents-toggle"
            aria-pressed={keyboardLayer === 'accents'}
            onClick={() => setKeyboardLayer((l) => (l === 'default' ? 'accents' : 'default'))}
            className={`mr-2 inline-flex shrink-0 touch-manipulation items-center justify-center rounded-xl border px-3 py-2.5 text-xs sm:text-sm font-bold transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              keyboardLayer === 'accents'
                ? 'border-white bg-[#0064FF] text-white'
                : isLightTheme
                  ? 'border-slate-300 bg-white text-slate-900 hover:bg-slate-200'
                  : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
            }`}
          >
            {keyboardLayer === 'accents' ? 'A–Z / 0–9' : 'Acentos (Á É Ç)'}
          </button>
          <button
            type="button"
            onClick={() => setQuery((q) => (q + ' ').slice(0, 64))}
            className={`mr-2 inline-flex flex-1 touch-manipulation items-center justify-center rounded-xl border py-2.5 text-sm sm:text-base font-bold transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              isLightTheme
                ? 'border-slate-300 bg-white text-slate-900 hover:bg-slate-200'
                : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
            }`}
          >
            <Space className="mr-1.5 h-4 w-4" />
            Espaço
          </button>
          <button
            type="button"
            onClick={() => setQuery((q) => q.slice(0, -1))}
            className={`inline-flex flex-1 touch-manipulation items-center justify-center rounded-xl border py-2.5 text-sm sm:text-base font-bold transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              isLightTheme
                ? 'border-slate-300 bg-white text-slate-900 hover:bg-slate-200'
                : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
            }`}
          >
            <Delete className="mr-1.5 h-4 w-4" />
            Apagar
          </button>
        </div>

        {/* Sugestões rápidas / Buscas recentes quando vazio */}
        {!query.trim() && (
          <div className="space-y-2 pt-1">
            <div
              data-tv-nav-row={recentSearches.length > 0 ? 'search-history-header' : undefined}
              className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider opacity-65"
            >
              {recentSearches.length > 0 ? (
                <>
                  <span className="inline-flex items-center">
                    <Clock className="mr-1.5 h-3.5 w-3.5" />
                    Buscas recentes e sugestões
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setRecentSearches([]);
                      try {
                        window.localStorage.removeItem(RECENT_SEARCHES_KEY);
                      } catch {
                        // ignore
                      }
                      window.requestAnimationFrame(() => {
                        const fallback =
                          document.getElementById('tv-search-clear-btn') ??
                          document.querySelector<HTMLElement>('[data-tv-nav-row="search-kbd-grid"] button');
                        fallback?.focus({ preventScroll: true });
                      });
                    }}
                    className="rounded-lg px-2 py-0.5 text-[10px] font-bold normal-case text-rose-300 hover:bg-rose-500/15 focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
                  >
                    Limpar histórico
                  </button>
                </>
              ) : (
                <span className="inline-flex items-center">
                  <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                  Sugestões rápidas
                </span>
              )}
            </div>
            <div
              data-tv-nav-row="search-suggestions"
              data-tv-nav-wrap="true"
              className="flex flex-wrap"
            >
              {(recentSearches.length > 0 ? recentSearches : QUICK_SUGGESTIONS).map((term) => (
                <div key={term} className="mr-1.5 mb-1.5 inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      setQuery(term);
                      window.requestAnimationFrame(() => {
                        document.getElementById('tv-search-clear-btn')?.focus();
                      });
                    }}
                    className={`touch-manipulation border px-3 py-1.5 text-xs sm:text-sm font-semibold transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                      recentSearches.length > 0 ? 'rounded-l-full' : 'rounded-full'
                    } ${
                      isLightTheme
                        ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-200'
                        : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                    }`}
                  >
                    {term}
                  </button>
                  {recentSearches.length > 0 && (
                    <button
                      type="button"
                      aria-label={`Remover busca recente ${term}`}
                      onClick={() => {
                        const next = recentSearches.filter((t) => t !== term);
                        setRecentSearches(next);
                        try {
                          window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
                        } catch {
                          // ignore
                        }
                      }}
                      className={`touch-manipulation rounded-r-full border border-l-0 px-2.5 py-1.5 text-xs sm:text-sm font-bold transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                        isLightTheme
                          ? 'border-slate-300 bg-slate-100 text-slate-500 hover:text-rose-600'
                          : 'border-white/30 bg-[#111827] text-white hover:text-rose-300'
                      }`}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </aside>

      {/* COLUNA DIREITA (~66%): Filtros idênticos à Web + Grade 4-5 colunas com scroll isolado */}
      <section
        ref={rightPaneRef}
        data-tv-split-pane="right"
        data-tv-scroll-container="true"
        className="min-w-0 flex-1 space-y-4 md:max-h-[calc(100vh-3.5rem)] md:overflow-y-auto md:pr-2"
      >
        {/* Barra de Filtros (Todos/Filmes/Séries + 8 filtros SVG) */}
        <div
          className={`space-y-3 rounded-2xl border p-4 ${
            isLightTheme ? 'border-slate-200 bg-white' : 'border-white/10 bg-[#0d1424]'
          }`}
        >
          <div data-tv-nav-row="search-types" data-tv-nav-wrap="true" className="flex flex-wrap items-center justify-between">
            <div className="mr-2 flex flex-wrap items-center">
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
                  aria-pressed={typeFilter === tab.id}
                  onClick={() => setTypeFilter(tab.id)}
                  className={`mr-2 mb-2 touch-manipulation rounded-full border px-4 py-2 text-sm font-bold transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    typeFilter === tab.id
                      ? 'border-[#0064FF] bg-[#0064FF] text-white'
                      : isLightTheme
                        ? 'border-slate-300 bg-slate-200 text-slate-700'
                        : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center">
              <button
                type="button"
                onClick={() => {
                  const kbBtn = document.querySelector<HTMLElement>(
                    '[data-tv-nav-row="search-actions"] button',
                  );
                  kbBtn?.focus();
                }}
                className={`mr-2 mb-2 rounded-full border px-3.5 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                  isLightTheme
                    ? 'border-slate-300 bg-slate-100 text-slate-700'
                    : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                Voltar ao teclado
              </button>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className={`mb-2 inline-flex touch-manipulation items-center rounded-xl border px-3.5 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    isLightTheme
                      ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                      : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                  }`}
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                Limpar filtros ({activeFilterCount})
              </button>
              )}
            </div>
          </div>

          {/* Atalhos rápidos 1-clique */}
          <div
            data-tv-nav-row="search-presets"
            data-tv-nav-wrap="true"
            className="flex flex-wrap items-center"
          >
            <button
              type="button"
              aria-pressed={languageFilter === 'pt'}
              onClick={() => setLanguageFilter((prev) => (prev === 'pt' ? 'all' : 'pt'))}
              className={`mr-2 mb-2 ${filterChipCls(languageFilter === 'pt')}`}
            >
              Nacionais (PT)
            </button>
            <button
              type="button"
              aria-pressed={minRating === 7.5}
              onClick={() => setMinRating((prev) => (prev === 7.5 ? 0 : 7.5))}
              className={`mr-2 mb-2 ${filterChipCls(minRating === 7.5)}`}
            >
              Nota 7.5+
            </button>
            <button
              type="button"
              aria-pressed={yearRangeId === '2026' && sortBy === 'releaseDate'}
              onClick={() => {
                if (yearRangeId === '2026' && sortBy === 'releaseDate') {
                  setYearRangeId('all');
                  setSortBy('popularity');
                } else {
                  setYearRangeId('2026');
                  setSortBy('releaseDate');
                }
              }}
              className={`mr-2 mb-2 ${filterChipCls(yearRangeId === '2026' && sortBy === 'releaseDate')}`}
            >
              Lançamentos
            </button>
            <button
              type="button"
              aria-pressed={maxBrAge === 10}
              onClick={() => setMaxBrAge((prev) => (prev === 10 ? -1 : 10))}
              className={`mr-2 mb-2 ${filterChipCls(maxBrAge === 10)}`}
            >
              Família
            </button>
          </div>

          <div
            data-tv-nav-row="search-filters"
            data-tv-nav-wrap="true"
            className="flex flex-wrap"
          >
            <button type="button" onClick={cycleLanguage} className={`mr-2 mb-2 ${filterChipCls(languageFilter !== 'all')}`}>
              <Volume2 className="h-3.5 w-3.5" />
              Idioma Original: {languageLabel}
            </button>

            <button type="button" onClick={cycleYear} className={`mr-2 mb-2 ${filterChipCls(yearRangeId !== 'all')}`}>
              <Calendar className="h-3.5 w-3.5" />
              Ano: {yearLabel}
            </button>

            <button
              id="tv-search-genre-btn"
              type="button"
              aria-expanded={genrePickerOpen}
              onClick={() => {
                setProviderPickerOpen(false);
                setGenrePickerOpen((prev) => !prev);
              }}
              className={`mr-2 mb-2 ${filterChipCls(Boolean(selectedGenreId) || genrePickerOpen)}`}
            >
              <Film className="h-3.5 w-3.5" />
              Gênero: {genreLabel}
            </button>

            <button
              id="tv-search-provider-btn"
              type="button"
              aria-expanded={providerPickerOpen}
              onClick={() => {
                setGenrePickerOpen(false);
                setProviderPickerOpen((prev) => !prev);
              }}
              className={`mr-2 mb-2 ${filterChipCls(providerId > 0 || providerPickerOpen)}`}
            >
              <Tv className="h-3.5 w-3.5" />
              Streaming: {providerLabel}
            </button>

            <button type="button" onClick={cycleRating} className={`mr-2 mb-2 ${filterChipCls(minRating > 0)}`}>
              <Star className="h-3.5 w-3.5" />
              Nota: {ratingLabel}
            </button>

            <button type="button" onClick={cycleAge} className={`mr-2 mb-2 ${filterChipCls(maxBrAge >= 0)}`}>
              <ShieldCheck className="h-3.5 w-3.5" />
              Idade: {ageLabel}
            </button>

            <button type="button" onClick={cycleSort} className={`mr-2 mb-2 ${filterChipCls(sortBy !== 'popularity')}`}>
              <ArrowUpDown className="h-3.5 w-3.5" />
              Ordem: {sortLabel}
            </button>
          </div>

          {providerPickerOpen && (
            <div
              data-tv-nav-row="search-provider-grid"
              data-tv-nav-wrap="true"
              className="flex flex-wrap rounded-2xl border border-white/15 bg-[#0a1020] p-3"
            >
              {providersList.slice(0, 18).map((prov) => (
                <button
                  key={prov.id}
                  type="button"
                  onClick={() => {
                    setProviderId(prov.id);
                    setProviderPickerOpen(false);
                    setTimeout(() => {
                      document.getElementById('tv-search-provider-btn')?.focus({ preventScroll: true });
                    }, 20);
                  }}
                  className={`mr-2 mb-2 ${filterChipCls(providerId === prov.id)}`}
                >
                  {prov.name}
                </button>
              ))}
            </div>
          )}

          {genrePickerOpen && (
            <div
              data-tv-nav-row="search-genre-grid"
              data-tv-nav-wrap="true"
              className="flex flex-wrap rounded-2xl border border-white/10 bg-[#0a1020] p-3"
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedGenreId(undefined);
                  setGenrePickerOpen(false);
                  window.requestAnimationFrame(() =>
                    document.getElementById('tv-search-genre-btn')?.focus(),
                  );
                }}
                className={`mr-2 mb-2 rounded-xl border px-3.5 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                  selectedGenreId === undefined
                    ? 'border-[#0064FF] bg-[#0064FF] text-white'
                    : isLightTheme
                      ? 'border-slate-300 bg-slate-100 text-slate-800'
                      : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                Todos os gêneros
              </button>
              {genres.map((g) => (
                <button
                  key={`genre-pick-${g.id}`}
                  type="button"
                  onClick={() => {
                    setSelectedGenreId(g.id);
                    setGenrePickerOpen(false);
                    window.requestAnimationFrame(() =>
                      document.getElementById('tv-search-genre-btn')?.focus(),
                    );
                  }}
                  className={`mr-2 mb-2 rounded-xl border px-3.5 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    selectedGenreId === g.id
                      ? 'border-[#0064FF] bg-[#0064FF] text-white'
                      : isLightTheme
                        ? 'border-slate-300 bg-slate-100 text-slate-800'
                        : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                  }`}
                >
                  {g.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Cabeçalho e Grade de Resultados */}
        <div>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider opacity-70 sm:text-sm">
              {query.trim() ? `Resultados para "${query.trim()}"` : 'Em Alta & Catálogo Completo'}
              {totalResults !== null ? ` (${totalResults})` : ''}
            </h2>
            {loading && <Loader2 className="h-4 w-4 animate-spin text-[#0064FF]" />}
          </div>

          {searchError && (
            <div data-tv-nav-row="search-error" className="mb-4 flex items-center justify-between rounded-2xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-xs font-semibold text-rose-200">
              <span className="mr-3">{searchError}</span>
              <button
                type="button"
                onClick={() => void fetchSearchPage(1, false)}
                className="shrink-0 rounded-lg border border-rose-400/50 bg-rose-500/25 px-3 py-1.5 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
              >
                Tentar novamente
              </button>
            </div>
          )}

          {results.length === 0 && !loading ? (
            <div className="rounded-2xl border border-dashed border-white/15 p-10 text-center text-sm opacity-70">
              <p>Nenhum título encontrado para os filtros selecionados.</p>
              {(query.trim() || activeFilterCount > 0) && (
                <div data-tv-nav-row="search-empty-reset" className="mt-4 flex justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      resetAllFilters();
                    }}
                    className="inline-flex touch-manipulation items-center rounded-xl border border-[#0064FF]/50 bg-[#0064FF]/20 px-4 py-2 text-xs font-bold text-white hover:bg-[#0064FF]/35 focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
                  >
                    <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                    Limpar busca e filtros
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div
              data-tv-nav-row="search-grid"
              data-tv-nav-wrap="true"
              className="flex flex-wrap -mx-1.5 p-1 pb-10"
            >
              {results.map((item, idx) => {
                const badge = resolveUserBadge(userBadges, item);
                return (
                  <div
                    key={`${item.id}-${idx}`}
                    data-tv-search-card="true"
                    className="w-1/2 sm:w-1/3 2xl:w-1/4 px-1.5 mb-3 box-border"
                  >
                    <MediaCard
                      item={item}
                      fullWidth
                      inWatchlist={watchlistIds.has(item.id) || Boolean(badge?.inWishlist)}
                      userBadge={badge}
                      isLightTheme={isLightTheme}
                      onSelect={handleSelectResult}
                      onOpenActions={onOpenActions}
                    />
                  </div>
                );
              })}
              {loadingMore &&
                Array.from({ length: 6 }).map((_, skIdx) => (
                  <div
                    key={`sk-${skIdx}`}
                    data-tv-search-card="true"
                    className="w-1/2 sm:w-1/3 2xl:w-1/4 px-1.5 mb-3 box-border"
                  >
                    <div
                      className="w-full animate-pulse rounded-xl bg-white/10"
                      style={{ paddingBottom: '150%' }}
                    />
                  </div>
                ))}
            </div>
          )}

          <div ref={sentinelRef} className="mt-6 flex flex-col items-center space-y-3 pb-6">
            {loadingMore && (
              <div className="flex items-center text-xs font-semibold opacity-75">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#0064FF]" />
                Carregando mais títulos...
              </div>
            )}
            {!loading && !loadingMore && page < totalPages && (
              <div data-tv-nav-row="search-load-more">
                <button
                  type="button"
                  onClick={() => void fetchSearchPage(page + 1, true)}
                  className={`touch-manipulation rounded-xl border px-6 py-3 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    isLightTheme
                      ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                      : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                  }`}
                >
                  Carregar mais títulos (página {page + 1} de {totalPages})
                </button>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
