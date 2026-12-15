'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Delete,
  Filter,
  Keyboard,
  Loader2,
  RotateCcw,
  Search,
  Space,
  X,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import type { CinestreamCatalogItem } from '@/lib/cinestream-api';
import { MediaCard } from './MediaCard';
import type { TVPreferences } from './tv-types';

interface TVSearchViewProps {
  genres: Array<{ id: number; name: string }>;
  watchlistIds: Set<number>;
  initialSuggestions: CinestreamCatalogItem[];
  preferences?: TVPreferences;
  onUpdatePreferences?: (next: TVPreferences) => void;
  isLightTheme?: boolean;
  onSelectItem: (item: CinestreamCatalogItem) => void;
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

const VIRTUAL_KEYS = [
  ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'],
  ['K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T'],
  ['U', 'V', 'W', 'X', 'Y', 'Z', '0', '1', '2', '3'],
  ['4', '5', '6', '7', '8', '9'],
];

const STREAMING_PROVIDERS = [
  { id: 8, name: 'Netflix' },
  { id: 119, name: 'Prime Video' },
  { id: 337, name: 'Disney+' },
  { id: 1899, name: 'HBO Max' },
  { id: 350, name: 'Apple TV+' },
  { id: 531, name: 'Paramount+' },
  { id: 307, name: 'Globoplay' },
  { id: 283, name: 'Crunchyroll' },
];

const YEAR_RANGES = [
  { id: 'all', label: 'Todos os anos', from: undefined, to: undefined },
  { id: '2026', label: '2026', from: 2026, to: 2026 },
  { id: '2025', label: '2025', from: 2025, to: 2025 },
  { id: '2020-2026', label: '2020–2026', from: 2020, to: 2026 },
  { id: '2010-2019', label: '2010–2019', from: 2010, to: 2019 },
  { id: '2000-2009', label: '2000–2009', from: 2000, to: 2009 },
  { id: 'classic', label: 'Clássicos (<2000)', from: 1920, to: 1999 },
] as const;

export function TVSearchView({
  genres,
  watchlistIds,
  initialSuggestions,
  preferences,
  onUpdatePreferences,
  isLightTheme = false,
  onSelectItem,
  onMoveLeftToSidebar,
  registerLoadMore,
}: TVSearchViewProps) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'MOVIE' | 'SERIES'>('ALL');
  const [selectedGenreId, setSelectedGenreId] = useState<number | undefined>(undefined);
  const [audioFilter, setAudioFilter] = useState<'all' | 'pt-BR' | 'en' | 'es' | 'ja' | 'ko'>('all');
  const [subtitleFilter, setSubtitleFilter] = useState<'all' | 'pt-BR' | 'en' | 'off'>('all');
  const [yearRangeId, setYearRangeId] = useState<string>('all');
  const [providerId, setProviderId] = useState<number | undefined>(undefined);
  const [minRating, setMinRating] = useState<number | undefined>(undefined);
  const [maxBrAge, setMaxBrAge] = useState<number | undefined>(undefined);
  const [watchedState, setWatchedState] = useState<'ALL' | 'WATCHED' | 'UNWATCHED'>('ALL');
  const [sortBy, setSortBy] = useState<'relevance' | 'popularity' | 'rating' | 'releaseDate' | 'title'>('popularity');

  const [showFilters, setShowFilters] = useState(true);
  const [showVirtualKeyboard, setShowVirtualKeyboard] = useState(false);

  const [results, setResults] = useState<CinestreamCatalogItem[]>(initialSuggestions);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalResults, setTotalResults] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const requestIdRef = useRef(0);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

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
      if (audioFilter !== 'all' && audioFilter !== 'pt-BR') qs.set('language', audioFilter);
      if (providerId) qs.set('providerIds', String(providerId));
      if (minRating) qs.set('minTmdbRating', String(minRating));
      if (typeof maxBrAge === 'number') qs.set('maxBrAge', String(maxBrAge));
      if (watchedState !== 'ALL') qs.set('watchedState', watchedState);
      qs.set('sort', query.trim() && sortBy === 'popularity' ? 'relevance' : sortBy);
      qs.set('page', String(targetPage));
      qs.set('limit', '28');
      qs.set('saveHistory', query.trim() ? 'true' : 'false');

      try {
        const res = await apiRequest<SearchApiResponse>(`/search?${qs.toString()}`);
        if (reqId !== requestIdRef.current) return;
        const incoming = res.items ?? [];
        const computedTotalPages =
          res.totalPages ?? Math.max(1, Math.ceil((res.total ?? incoming.length) / (res.limit || 28)));
        setPage(res.page ?? targetPage);
        setTotalPages(computedTotalPages);
        setTotalResults(typeof res.total === 'number' ? res.total : incoming.length);
        setResults((prev) => {
          if (!append) return incoming;
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...incoming.filter((x) => !seen.has(x.id))];
        });
      } catch {
        if (reqId === requestIdRef.current && !append) {
          setResults(initialSuggestions);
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
      audioFilter,
      providerId,
      minRating,
      maxBrAge,
      watchedState,
      sortBy,
      initialSuggestions,
    ],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchSearchPage(1, false);
    }, query.trim() ? 220 : 0);
    return () => clearTimeout(timer);
  }, [fetchSearchPage, query]);

  // Sincroniza preferência de áudio/legenda selecionada na busca com o player
  useEffect(() => {
    if (!preferences || !onUpdatePreferences) return;
    const nextAudio = audioFilter === 'en' ? 'en' : audioFilter === 'pt-BR' ? 'pt-BR' : preferences.preferredAudio;
    const nextSub = subtitleFilter !== 'all' ? subtitleFilter : preferences.subtitleLanguage;
    if (nextAudio !== preferences.preferredAudio || nextSub !== preferences.subtitleLanguage) {
      onUpdatePreferences({
        ...preferences,
        preferredAudio: nextAudio,
        subtitleLanguage: nextSub,
      });
    }
  }, [audioFilter, subtitleFilter, preferences, onUpdatePreferences]);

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

  // Scroll Infinito automático ao descer (~420px antes do fim)
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || page >= totalPages || loading || loadingMore) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loading && !loadingMore && page < totalPages) {
          void fetchSearchPage(page + 1, true);
        }
      },
      { rootMargin: '420px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [page, totalPages, loading, loadingMore, fetchSearchPage]);

  const activeFilterCount =
    (typeFilter !== 'ALL' ? 1 : 0) +
    (selectedGenreId ? 1 : 0) +
    (audioFilter !== 'all' ? 1 : 0) +
    (subtitleFilter !== 'all' ? 1 : 0) +
    (yearRangeId !== 'all' ? 1 : 0) +
    (providerId ? 1 : 0) +
    (minRating ? 1 : 0) +
    (typeof maxBrAge === 'number' ? 1 : 0) +
    (watchedState !== 'ALL' ? 1 : 0);

  const resetAllFilters = () => {
    setTypeFilter('ALL');
    setSelectedGenreId(undefined);
    setAudioFilter('all');
    setSubtitleFilter('all');
    setYearRangeId('all');
    setProviderId(undefined);
    setMinRating(undefined);
    setMaxBrAge(undefined);
    setWatchedState('ALL');
    setSortBy('popularity');
  };

  const selectCls = `rounded-xl border px-3 py-2 text-xs font-semibold outline-none focus:ring-2 focus:ring-[#0064FF] ${
    isLightTheme
      ? 'border-slate-300 bg-white text-slate-900'
      : 'border-white/15 bg-[#0d1424] text-white'
  }`;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">Buscar</h1>
          <p className="text-xs sm:text-sm opacity-65">
            Busca instantânea com scroll infinito e filtros por áudio, legenda, ano, gênero e streaming
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              showFilters
                ? 'border-[#0064FF] bg-[#0064FF]/20 text-[#3b82f6]'
                : isLightTheme
                  ? 'border-slate-300 bg-white text-slate-700'
                  : 'border-white/15 bg-white/10 text-white'
            }`}
          >
            <Filter className="h-4 w-4" />
            Filtros {activeFilterCount > 0 ? `(${activeFilterCount})` : ''}
          </button>

          <button
            type="button"
            onClick={() => setShowVirtualKeyboard((v) => !v)}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              showVirtualKeyboard
                ? 'border-[#0064FF] bg-[#0064FF] text-white'
                : isLightTheme
                  ? 'border-slate-300 bg-white text-slate-700'
                  : 'border-white/15 bg-white/10 text-white'
            }`}
          >
            <Keyboard className="h-4 w-4" />
            Teclado TV
          </button>
        </div>
      </div>

      {/* Campo de Busca */}
      <div data-tv-nav-row="search-input" className="relative flex items-center">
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
          placeholder="Digite o nome de um filme, série, diretor ou tema..."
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

      {/* Teclado Virtual D-Pad */}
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

      {/* Esquema Completo de Filtros */}
      {showFilters && (
        <div
          className={`space-y-3 rounded-2xl border p-4 ${
            isLightTheme ? 'border-slate-200 bg-white' : 'border-white/10 bg-white/5'
          }`}
        >
          <div data-tv-nav-row="search-types" className="flex flex-wrap items-center justify-between gap-2">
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

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Limpar filtros
              </button>
            )}
          </div>

          <div data-tv-nav-row="search-filters" data-tv-nav-wrap="true" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-8 gap-2.5">
            <select
              aria-label="Áudio disponível"
              value={audioFilter}
              onChange={(e) => setAudioFilter(e.target.value as typeof audioFilter)}
              className={selectCls}
            >
              <option value="all">Áudio: Qualquer</option>
              <option value="pt-BR">Áudio: PT-BR / Dublado</option>
              <option value="en">Idioma: Inglês (EN)</option>
              <option value="es">Idioma: Espanhol (ES)</option>
              <option value="ja">Idioma: Japonês (JA)</option>
              <option value="ko">Idioma: Coreano (KO)</option>
            </select>

            <select
              aria-label="Legenda"
              value={subtitleFilter}
              onChange={(e) => setSubtitleFilter(e.target.value as typeof subtitleFilter)}
              className={selectCls}
            >
              <option value="all">Legenda: Qualquer</option>
              <option value="pt-BR">Legenda: PT-BR</option>
              <option value="en">Legenda: Inglês</option>
              <option value="off">Sem legenda</option>
            </select>

            <select
              aria-label="Ano ou período"
              value={yearRangeId}
              onChange={(e) => setYearRangeId(e.target.value)}
              className={selectCls}
            >
              {YEAR_RANGES.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Gênero"
              value={selectedGenreId ?? ''}
              onChange={(e) =>
                setSelectedGenreId(e.target.value ? Number(e.target.value) : undefined)
              }
              className={selectCls}
            >
              <option value="">Todos os gêneros</option>
              {genres.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Serviço de Streaming"
              value={providerId ?? ''}
              onChange={(e) =>
                setProviderId(e.target.value ? Number(e.target.value) : undefined)
              }
              className={selectCls}
            >
              <option value="">Streaming: Todos</option>
              {STREAMING_PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Nota mínima"
              value={minRating ?? ''}
              onChange={(e) =>
                setMinRating(e.target.value ? Number(e.target.value) : undefined)
              }
              className={selectCls}
            >
              <option value="">Nota: Qualquer</option>
              <option value="6">Nota 6.0+</option>
              <option value="7">Nota 7.0+</option>
              <option value="8">Nota 8.0+</option>
            </select>

            <select
              aria-label="Classificação indicativa"
              value={maxBrAge ?? ''}
              onChange={(e) =>
                setMaxBrAge(e.target.value !== '' ? Number(e.target.value) : undefined)
              }
              className={selectCls}
            >
              <option value="">Idade: Todas</option>
              <option value="0">Livre</option>
              <option value="10">Até 10 anos</option>
              <option value="12">Até 12 anos</option>
              <option value="14">Até 14 anos</option>
              <option value="16">Até 16 anos</option>
              <option value="18">Até 18 anos</option>
            </select>

            <select
              aria-label="Ordenação"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className={selectCls}
            >
              <option value="popularity">Mais populares</option>
              <option value="relevance">Relevância</option>
              <option value="rating">Melhor nota</option>
              <option value="releaseDate">Mais recentes</option>
              <option value="title">Ordem A–Z</option>
            </select>
          </div>
        </div>
      )}

      {/* Resultados com Scroll Infinito */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wider opacity-70">
            {query.trim()
              ? `Resultados para "${query.trim()}"`
              : 'Explorar Catálogo Completo'}
            {totalResults !== null ? ` (${totalResults})` : ''}
          </h2>
          {loading && <Loader2 className="h-4 w-4 animate-spin text-[#0064FF]" />}
        </div>

        {results.length === 0 && !loading ? (
          <div className="rounded-2xl border border-dashed border-white/15 p-10 text-center text-sm opacity-70">
            Nenhum título encontrado para os filtros selecionados.
          </div>
        ) : (
          <div
            data-tv-nav-row="search-grid"
            data-tv-nav-wrap="true"
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-7 gap-3 sm:gap-4"
          >
            {results.map((item, idx) => (
              <MediaCard
                key={`${item.id}-${idx}`}
                item={item}
                fullWidth
                inWatchlist={watchlistIds.has(item.id)}
                isLightTheme={isLightTheme}
                onSelect={onSelectItem}
              />
            ))}
            {loadingMore &&
              Array.from({ length: 7 }).map((_, skIdx) => (
                <div
                  key={`sk-${skIdx}`}
                  className="aspect-[2/3] w-full animate-pulse rounded-xl bg-white/10"
                />
              ))}
          </div>
        )}

        <div ref={sentinelRef} className="mt-8 flex flex-col items-center gap-3">
          {loadingMore && (
            <div className="flex items-center gap-2 text-xs font-semibold opacity-75">
              <Loader2 className="h-4 w-4 animate-spin text-[#0064FF]" />
              Carregando mais títulos...
            </div>
          )}
          {!loading && !loadingMore && page < totalPages && (
            <button
              type="button"
              onClick={() => void fetchSearchPage(page + 1, true)}
              className="rounded-xl border border-white/20 bg-white/10 px-6 py-2.5 text-xs font-bold hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
            >
              Carregar mais títulos (página {page + 1} de {totalPages})
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
