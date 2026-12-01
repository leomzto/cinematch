'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  Filter,
  Layers,
  LayoutGrid,
  List as ListIcon,
  Search,
  Star,
  Trash2,
  Tv,
  User,
  X,
} from 'lucide-react';
import { BR_AGE_SCALE, formatBrAgeLabel } from '@cinematch/shared';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/context/AuthContext';
import { sortStreamingProviders } from '@/lib/streaming-providers';
import {
  ApiError,
  clearSearchHistory,
  createSavedSearch,
  deleteSavedSearch,
  deleteSearchHistoryItem,
  getGenres,
  getProviders,
  getSavedSearches,
  getSearchFranchise,
  getSearchHistory,
  getSearchPerson,
  getSearchSuggestions,
  getTmdbPosterUrl,
  getTmdbProfileUrl,
  searchCatalog,
  updateSettings,
} from '@/lib/api';
import type {
  ContentCardDto,
  FranchiseDetailDto,
  GenreDto,
  PersonDetailDto,
  SavedSearchDto,
  SearchFranchiseSummaryDto,
  SearchHistoryItemDto,
  SearchPersonSummaryDto,
  SearchQueryParams,
  SearchSort,
  SearchSuggestionsDto,
  SearchType,
  StreamingProviderDto,
  ViewMode,
} from '@/lib/types';

interface SearchFilterState {
  type: SearchType;
  genreIds: number[];
  yearFrom: string;
  yearTo: string;
  country: string;
  language: string;
  minTmdbRating: string;
  minImdbRating: string;
  maxBrAge: string;
  providerIds: number[];
  status: string;
  sort: SearchSort;
}

const DEFAULT_FILTERS: SearchFilterState = {
  type: 'ALL',
  genreIds: [],
  yearFrom: '',
  yearTo: '',
  country: '',
  language: '',
  minTmdbRating: '',
  minImdbRating: '',
  maxBrAge: '',
  providerIds: [],
  status: '',
  sort: 'relevance',
};

const TYPE_OPTIONS: Array<{ value: SearchType; label: string }> = [
  { value: 'ALL', label: 'Todos' },
  { value: 'MOVIE', label: 'Filmes' },
  { value: 'SERIES', label: 'Séries' },
];

const SORT_OPTIONS: Array<{ value: SearchSort; label: string }> = [
  { value: 'relevance', label: 'Relevância' },
  { value: 'popularity', label: 'Popularidade' },
  { value: 'rating', label: 'Melhor nota' },
  { value: 'releaseDate', label: 'Mais recentes' },
  { value: 'title', label: 'Título (A–Z)' },
];

const STATUS_OPTIONS = [
  { value: '', label: 'Qualquer status' },
  { value: 'RELEASED', label: 'Lançado' },
  { value: 'RETURNING', label: 'Em exibição' },
  { value: 'ENDED', label: 'Finalizada' },
  { value: 'IN_PRODUCTION', label: 'Em produção' },
  { value: 'PLANNED', label: 'Planejado' },
  { value: 'CANCELED', label: 'Cancelada' },
];

function serializeFiltersForSave(query: string, filters: SearchFilterState): Record<string, unknown> {
  const result: Record<string, unknown> = {
    type: filters.type,
    sort: filters.sort,
  };
  if (query.trim()) result.q = query.trim();
  if (filters.genreIds.length > 0) result.genreIds = filters.genreIds;
  if (filters.yearFrom.trim()) result.yearFrom = Number(filters.yearFrom);
  if (filters.yearTo.trim()) result.yearTo = Number(filters.yearTo);
  if (filters.country.trim()) result.country = filters.country.trim().toUpperCase();
  if (filters.language.trim()) result.language = filters.language.trim().toLowerCase();
  if (filters.minTmdbRating.trim()) result.minTmdbRating = Number(filters.minTmdbRating);
  if (filters.minImdbRating.trim()) result.minImdbRating = Number(filters.minImdbRating);
  if (filters.maxBrAge !== '') result.maxBrAge = Number(filters.maxBrAge);
  if (filters.providerIds.length > 0) result.providerIds = filters.providerIds;
  if (filters.status) result.status = filters.status;
  return result;
}

function hydrateFiltersFromSaved(raw: Record<string, unknown> | null | undefined): SearchFilterState {
  if (!raw || typeof raw !== 'object') return DEFAULT_FILTERS;
  const toNumArray = (val: unknown): number[] =>
    Array.isArray(val) ? val.map(Number).filter((n) => Number.isFinite(n)) : [];
  return {
    type: raw.type === 'MOVIE' || raw.type === 'SERIES' || raw.type === 'ALL' ? raw.type : 'ALL',
    genreIds: toNumArray(raw.genreIds),
    yearFrom: raw.yearFrom !== undefined && raw.yearFrom !== null ? String(raw.yearFrom) : '',
    yearTo: raw.yearTo !== undefined && raw.yearTo !== null ? String(raw.yearTo) : '',
    country: typeof raw.country === 'string' ? raw.country : '',
    language: typeof raw.language === 'string' ? raw.language : '',
    minTmdbRating:
      raw.minTmdbRating !== undefined && raw.minTmdbRating !== null ? String(raw.minTmdbRating) : '',
    minImdbRating:
      raw.minImdbRating !== undefined && raw.minImdbRating !== null ? String(raw.minImdbRating) : '',
    maxBrAge: raw.maxBrAge !== undefined && raw.maxBrAge !== null ? String(raw.maxBrAge) : '',
    providerIds: toNumArray(raw.providerIds),
    status: typeof raw.status === 'string' ? raw.status : '',
    sort:
      raw.sort === 'relevance' ||
      raw.sort === 'popularity' ||
      raw.sort === 'rating' ||
      raw.sort === 'releaseDate' ||
      raw.sort === 'title'
        ? raw.sort
        : 'relevance',
  };
}

function BuscaPageContent() {
  const searchParams = useSearchParams();
  const { isAuthenticated, isLoading: authLoading, settings, setSettingsState } = useAuth();

  const urlQuery = (
    searchParams?.get('q') ??
    (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('q') : null) ??
    ''
  ).trim();

  const [queryText, setQueryText] = useState(urlQuery);
  const lastExecutedUrlQueryRef = useRef<string | null>(null);
  const [filters, setFilters] = useState<SearchFilterState>(DEFAULT_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('GRID');
  const [viewInitialized, setViewInitialized] = useState(false);

  // Catalog metadata for filter chips
  const [genres, setGenres] = useState<GenreDto[]>([]);
  const [providers, setProviders] = useState<StreamingProviderDto[]>([]);

  // Autocomplete suggestions
  const [suggestions, setSuggestions] = useState<SearchSuggestionsDto | null>(null);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  // Search results
  const [items, setItems] = useState<ContentCardDto[]>([]);
  const [people, setPeople] = useState<SearchPersonSummaryDto[]>([]);
  const [franchises, setFranchises] = useState<SearchFranchiseSummaryDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const limit = 20;

  const [loading, setLoading] = useState(false);
  const searchSeqRef = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // History & Saved Searches
  const [history, setHistory] = useState<SearchHistoryItemDto[]>([]);
  const [savedSearches, setSavedSearches] = useState<SavedSearchDto[]>([]);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [savingSearch, setSavingSearch] = useState(false);

  // Person & Franchise modals
  const [personModalOpen, setPersonModalOpen] = useState(false);
  const [personDetail, setPersonDetail] = useState<PersonDetailDto | null>(null);
  const [loadingPerson, setLoadingPerson] = useState(false);

  const [franchiseModalOpen, setFranchiseModalOpen] = useState(false);
  const [franchiseDetail, setFranchiseDetail] = useState<FranchiseDetailDto | null>(null);
  const [loadingFranchise, setLoadingFranchise] = useState(false);

  useEffect(() => {
    if (settings && !viewInitialized) {
      setViewMode(settings.searchViewMode ?? 'GRID');
      setViewInitialized(true);
    }
  }, [settings, viewInitialized]);

  // Close suggestions dropdown on outside click or Escape
  useEffect(() => {
    function handleMouseDown(event: MouseEvent) {
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target as Node)) {
        setSuggestionsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setSuggestionsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Load genres and providers metadata
  useEffect(() => {
    let active = true;
    void Promise.all([getGenres().catch(() => []), getProviders().catch(() => [])]).then(
      ([genreList, providerList]) => {
        if (!active) return;
        setGenres(genreList);
        setProviders(sortStreamingProviders(providerList));
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const refreshHistoryAndSaved = useCallback(async () => {
    if (!isAuthenticated) {
      setHistory([]);
      setSavedSearches([]);
      return;
    }
    const [hist, saved] = await Promise.all([
      getSearchHistory().catch(() => []),
      getSavedSearches().catch(() => []),
    ]);
    setHistory(hist);
    setSavedSearches(saved);
  }, [isAuthenticated]);

  useEffect(() => {
    if (!authLoading) {
      void refreshHistoryAndSaved();
    }
  }, [authLoading, refreshHistoryAndSaved]);

  const executeSearch = useCallback(
    async (opts: {
      q?: string;
      nextFilters?: SearchFilterState;
      nextPage?: number;
      saveHistory?: boolean;
    }) => {
      const activeQ = opts.q !== undefined ? opts.q : queryText;
      const activeFilters = opts.nextFilters ?? filters;
      const activePage = opts.nextPage ?? 1;
      const seq = ++searchSeqRef.current;

      setLoading(true);
      setError(null);
      setSuggestionsOpen(false);

      try {
        const yearFromNum = activeFilters.yearFrom.trim()
          ? Number(activeFilters.yearFrom)
          : undefined;
        const yearToNum = activeFilters.yearTo.trim() ? Number(activeFilters.yearTo) : undefined;
        const minTmdbNum = activeFilters.minTmdbRating.trim()
          ? Number(activeFilters.minTmdbRating)
          : undefined;
        const minImdbNum = activeFilters.minImdbRating.trim()
          ? Number(activeFilters.minImdbRating)
          : undefined;
        const maxAgeNum =
          activeFilters.maxBrAge !== '' ? Number(activeFilters.maxBrAge) : undefined;

        const params: SearchQueryParams = {
          q: activeQ.trim() || undefined,
          type: activeFilters.type,
          genreIds: activeFilters.genreIds.length > 0 ? activeFilters.genreIds : undefined,
          yearFrom: Number.isFinite(yearFromNum) ? yearFromNum : undefined,
          yearTo: Number.isFinite(yearToNum) ? yearToNum : undefined,
          country: activeFilters.country.trim() || undefined,
          language: activeFilters.language.trim() || undefined,
          minTmdbRating: Number.isFinite(minTmdbNum) ? minTmdbNum : undefined,
          minImdbRating: Number.isFinite(minImdbNum) ? minImdbNum : undefined,
          maxBrAge: Number.isFinite(maxAgeNum) ? maxAgeNum : undefined,
          providerIds:
            activeFilters.providerIds.length > 0 ? activeFilters.providerIds : undefined,
          status: activeFilters.status || undefined,
          sort: activeFilters.sort,
          page: activePage,
          limit,
          saveHistory: opts.saveHistory ?? false,
        };

        const res = await searchCatalog(params);
        if (seq !== searchSeqRef.current) return;
        setItems(res.items);
        setPeople(res.people);
        setFranchises(res.franchises);
        setTotal(res.total);
        setPage(res.page);

        if (opts.saveHistory && isAuthenticated && activeQ.trim()) {
          void getSearchHistory()
            .then(setHistory)
            .catch(() => undefined);
        }
      } catch (err) {
        if (seq !== searchSeqRef.current) return;
        setError(
          err instanceof ApiError ? err.message : 'Não foi possível executar a busca no momento.',
        );
      } finally {
        if (seq === searchSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [filters, isAuthenticated, queryText],
  );

  // Initial load & URL ?q= auto-execution
  useEffect(() => {
    if (authLoading) return;
    if (lastExecutedUrlQueryRef.current === urlQuery) return;
    lastExecutedUrlQueryRef.current = urlQuery;
    setQueryText(urlQuery);
    void executeSearch({
      q: urlQuery,
      nextPage: 1,
      saveHistory: Boolean(urlQuery),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, urlQuery]);

  // Debounced autocomplete suggestions
  useEffect(() => {
    const trimmed = queryText.trim();
    if (trimmed.length < 2) {
      setSuggestions(null);
      setLoadingSuggestions(false);
      return;
    }

    let cancelled = false;
    setLoadingSuggestions(true);
    const maxAgeNum = filters.maxBrAge !== '' ? Number(filters.maxBrAge) : undefined;
    const timer = window.setTimeout(() => {
      void getSearchSuggestions(trimmed, Number.isFinite(maxAgeNum) ? maxAgeNum : undefined)
        .then((res) => {
          if (!cancelled) {
            setSuggestions(res);
          }
        })
        .catch(() => {
          if (!cancelled) setSuggestions(null);
        })
        .finally(() => {
          if (!cancelled) setLoadingSuggestions(false);
        });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [queryText, filters.maxBrAge]);

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (filters.type !== 'ALL') count += 1;
    if (filters.genreIds.length > 0) count += 1;
    if (filters.yearFrom || filters.yearTo) count += 1;
    if (filters.country || filters.language) count += 1;
    if (filters.minTmdbRating || filters.minImdbRating) count += 1;
    if (filters.maxBrAge !== '') count += 1;
    if (filters.providerIds.length > 0) count += 1;
    if (filters.status) count += 1;
    return count;
  }, [filters]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  async function handleToggleViewMode(nextMode: ViewMode) {
    setViewMode(nextMode);
    if (settings) {
      try {
        const updated = await updateSettings({ searchViewMode: nextMode });
        setSettingsState({
          ...settings,
          ...updated,
          genrePreferences: updated.genrePreferences ?? settings.genrePreferences,
          streamingProviders: updated.streamingProviders ?? settings.streamingProviders,
          notificationPreferences:
            updated.notificationPreferences ?? settings.notificationPreferences,
          blockedEntities: updated.blockedEntities ?? settings.blockedEntities,
        });
      } catch {
        // Keep local toggle
      }
    }
  }

  function handleSearchSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = queryText.trim();
    if (typeof window !== 'undefined' && window.history?.replaceState) {
      const nextUrl = trimmed ? `/busca?q=${encodeURIComponent(trimmed)}` : '/busca';
      window.history.replaceState(null, '', nextUrl);
    }
    lastExecutedUrlQueryRef.current = trimmed;
    void executeSearch({ nextPage: 1, saveHistory: true });
  }

  function handleResetFilters() {
    setFilters(DEFAULT_FILTERS);
    void executeSearch({ nextFilters: DEFAULT_FILTERS, nextPage: 1, saveHistory: false });
  }

  function toggleGenre(genreId: number) {
    setFilters((prev) => ({
      ...prev,
      genreIds: prev.genreIds.includes(genreId)
        ? prev.genreIds.filter((id) => id !== genreId)
        : [...prev.genreIds, genreId],
    }));
  }

  function toggleProvider(providerId: number) {
    setFilters((prev) => ({
      ...prev,
      providerIds: prev.providerIds.includes(providerId)
        ? prev.providerIds.filter((id) => id !== providerId)
        : [...prev.providerIds, providerId],
    }));
  }

  async function handleOpenPerson(personId: number) {
    setSuggestionsOpen(false);
    setPersonModalOpen(true);
    setLoadingPerson(true);
    setPersonDetail(null);
    try {
      const data = await getSearchPerson(personId);
      setPersonDetail(data);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar os créditos da pessoa.',
      );
      setPersonModalOpen(false);
    } finally {
      setLoadingPerson(false);
    }
  }

  async function handleOpenFranchise(franchiseId: number) {
    setSuggestionsOpen(false);
    setFranchiseModalOpen(true);
    setLoadingFranchise(true);
    setFranchiseDetail(null);
    try {
      const data = await getSearchFranchise(franchiseId);
      setFranchiseDetail(data);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar a ordem da franquia.',
      );
      setFranchiseModalOpen(false);
    } finally {
      setLoadingFranchise(false);
    }
  }

  async function handleSaveSearch(event: React.FormEvent) {
    event.preventDefault();
    if (!saveName.trim()) return;
    setSavingSearch(true);
    setError(null);
    try {
      const created = await createSavedSearch({
        name: saveName.trim(),
        query: queryText.trim() || undefined,
        filters: serializeFiltersForSave(queryText, filters),
      });
      setSavedSearches((prev) => [created, ...prev]);
      setSaveName('');
      setSaveModalOpen(false);
      setFeedback(`Busca "${created.name}" salva com sucesso.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar a busca.');
    } finally {
      setSavingSearch(false);
    }
  }

  async function handleDeleteSavedSearch(id: string) {
    try {
      await deleteSavedSearch(id);
      setSavedSearches((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover busca salva.');
    }
  }

  async function handleDeleteHistoryItem(id: string) {
    try {
      await deleteSearchHistoryItem(id);
      setHistory((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover item do histórico.');
    }
  }

  async function handleClearHistory() {
    try {
      await clearSearchHistory();
      setHistory([]);
      setFeedback('Histórico de buscas limpo.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao limpar histórico de buscas.');
    }
  }

  function applyHistoryOrSaved(qVal: string | null | undefined, rawFilters: Record<string, unknown> | null | undefined) {
    const nextQ = qVal ?? '';
    const nextFilters = hydrateFiltersFromSaved(rawFilters);
    setQueryText(nextQ);
    setFilters(nextFilters);
    void executeSearch({ q: nextQ, nextFilters, nextPage: 1, saveHistory: false });
  }

  const hasSuggestions =
    suggestions &&
    (suggestions.contents.length > 0 ||
      suggestions.people.length > 0 ||
      suggestions.franchises.length > 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Catálogo</p>
          <h1 className="font-display mt-1 text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
            Busca Unificada
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Pesquise filmes, séries, elenco, diretores e franquias com filtros por faixa etária BR e plataformas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] p-1">
            <button
              type="button"
              aria-label="Visualização em grade"
              aria-pressed={viewMode === 'GRID'}
              onClick={() => void handleToggleViewMode('GRID')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                viewMode === 'GRID'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              Grade
            </button>
            <button
              type="button"
              aria-label="Visualização em lista"
              aria-pressed={viewMode === 'LIST'}
              onClick={() => void handleToggleViewMode('LIST')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                viewMode === 'LIST'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <ListIcon className="h-3.5 w-3.5" aria-hidden="true" />
              Lista
            </button>
          </div>

          {isAuthenticated ? (
            <Button variant="secondary" onClick={() => setSaveModalOpen(true)}>
              <Bookmark className="h-4 w-4" aria-hidden="true" />
              Salvar busca
            </Button>
          ) : null}
        </div>
      </header>

      {/* Search Bar & Autocomplete */}
      <Card className="space-y-4">
        <div ref={searchBoxRef} className="relative">
          <form onSubmit={handleSearchSubmit} className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Buscar títulos, pessoas ou franquias"
                value={queryText}
                onFocus={() => {
                  if (queryText.trim().length >= 2) setSuggestionsOpen(true);
                }}
                onChange={(event) => {
                  setQueryText(event.target.value);
                  if (event.target.value.trim().length >= 2) {
                    setSuggestionsOpen(true);
                  } else {
                    setSuggestionsOpen(false);
                  }
                }}
                placeholder="Ex.: Interestelar, Christopher Nolan, Matrix..."
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] py-2.5 pr-4 pl-10 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]/70 focus:border-[var(--primary)] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={loading}>
                <Search className="h-4 w-4" aria-hidden="true" />
                Buscar
              </Button>
              <Button
                type="button"
                variant="secondary"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((prev) => !prev)}
              >
                <Filter className="h-4 w-4" aria-hidden="true" />
                Filtros{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ''}
              </Button>
            </div>
          </form>

          {/* Autocomplete Dropdown */}
          {suggestionsOpen && queryText.trim().length >= 2 ? (
            <div
              role="region"
              aria-label="Sugestões de busca"
              className="absolute right-0 left-0 z-30 mt-2 max-h-96 overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-3 shadow-2xl"
            >
              {loadingSuggestions ? (
                <p className="px-2 py-2 text-xs text-[var(--text-muted)]">Buscando sugestões...</p>
              ) : !hasSuggestions ? (
                <p className="px-2 py-2 text-xs text-[var(--text-muted)]">
                  Nenhuma sugestão encontrada para &ldquo;{queryText.trim()}&rdquo;.
                </p>
              ) : (
                <div className="space-y-3">
                  {suggestions.contents.length > 0 ? (
                    <div className="space-y-1">
                      <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Títulos
                      </p>
                      <ul className="space-y-1">
                        {suggestions.contents.map((c) => (
                          <li key={`sug-c-${c.id}`}>
                            <Link
                              href={`/conteudo/${c.id}`}
                              onClick={() => setSuggestionsOpen(false)}
                              className="flex items-center gap-3 rounded-xl px-2 py-1.5 text-sm text-[var(--text)] hover:bg-[var(--bg-muted)]"
                            >
                              <img
                                src={getTmdbPosterUrl(c.posterPath, 'w342')}
                                alt=""
                                className="h-10 w-7 shrink-0 rounded object-cover"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-medium">{c.title}</p>
                                <p className="text-xs text-[var(--text-muted)]">
                                  {c.type === 'MOVIE' ? 'Filme' : 'Série'}
                                  {c.releaseYear ? ` • ${c.releaseYear}` : ''}
                                </p>
                              </div>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {suggestions.people.length > 0 ? (
                    <div className="space-y-1">
                      <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Pessoas
                      </p>
                      <ul className="space-y-1">
                        {suggestions.people.map((person) => (
                          <li key={`sug-p-${person.id}`}>
                            <button
                              type="button"
                              onClick={() => void handleOpenPerson(person.id)}
                              className="flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left text-sm text-[var(--text)] hover:bg-[var(--bg-muted)]"
                            >
                              {getTmdbProfileUrl(person.profilePath, 'w185') ? (
                                <img
                                  src={getTmdbProfileUrl(person.profilePath, 'w185') ?? ''}
                                  alt=""
                                  className="h-8 w-8 shrink-0 rounded-full object-cover"
                                />
                              ) : (
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-muted)] text-[var(--text-muted)]">
                                  <User className="h-4 w-4" aria-hidden="true" />
                                </span>
                              )}
                              <span className="truncate font-medium">{person.name}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {suggestions.franchises.length > 0 ? (
                    <div className="space-y-1">
                      <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Franquias e Coleções
                      </p>
                      <ul className="space-y-1">
                        {suggestions.franchises.map((fr) => (
                          <li key={`sug-f-${fr.id}`}>
                            <button
                              type="button"
                              onClick={() => void handleOpenFranchise(fr.id)}
                              className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-sm text-[var(--text)] hover:bg-[var(--bg-muted)]"
                            >
                              <Layers className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                              <span className="truncate font-medium">{fr.name}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Quick Type & Sort bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por tipo">
            {TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={filters.type === opt.value}
                onClick={() => {
                  const next = { ...filters, type: opt.value };
                  setFilters(next);
                  void executeSearch({ nextFilters: next, nextPage: 1, saveHistory: false });
                }}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
                  filters.type === opt.value
                    ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                    : 'border border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="search-sort" className="text-xs text-[var(--text-muted)]">
              Ordenar por:
            </label>
            <select
              id="search-sort"
              value={filters.sort}
              onChange={(event) => {
                const next = { ...filters, sort: event.target.value as SearchSort };
                setFilters(next);
                void executeSearch({ nextFilters: next, nextPage: 1, saveHistory: false });
              }}
              className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--text)]"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Expandable Filter Drawer */}
        {filtersOpen ? (
          <div className="space-y-4 border-t border-[var(--border)] pt-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Input
                label="Ano inicial"
                name="yearFrom"
                type="number"
                placeholder="Ex.: 1995"
                value={filters.yearFrom}
                onChange={(event) => setFilters((prev) => ({ ...prev, yearFrom: event.target.value }))}
              />
              <Input
                label="Ano final"
                name="yearTo"
                type="number"
                placeholder="Ex.: 2026"
                value={filters.yearTo}
                onChange={(event) => setFilters((prev) => ({ ...prev, yearTo: event.target.value }))}
              />
              <Input
                label="Nota mínima TMDB"
                name="minTmdbRating"
                type="number"
                step="0.5"
                min="0"
                max="10"
                placeholder="0 a 10"
                value={filters.minTmdbRating}
                onChange={(event) =>
                  setFilters((prev) => ({ ...prev, minTmdbRating: event.target.value }))
                }
              />
              <Input
                label="Nota mínima IMDb"
                name="minImdbRating"
                type="number"
                step="0.5"
                min="0"
                max="10"
                placeholder="0 a 10"
                value={filters.minImdbRating}
                onChange={(event) =>
                  setFilters((prev) => ({ ...prev, minImdbRating: event.target.value }))
                }
              />
              <div className="space-y-1.5">
                <label htmlFor="filter-max-br-age" className="block text-sm font-medium text-[var(--text)]">
                  Classificação máxima (BR)
                </label>
                <select
                  id="filter-max-br-age"
                  value={filters.maxBrAge}
                  onChange={(event) =>
                    setFilters((prev) => ({ ...prev, maxBrAge: event.target.value }))
                  }
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
                >
                  <option value="">Sem limite etário</option>
                  {BR_AGE_SCALE.map((age) => (
                    <option key={age} value={String(age)}>
                      Até {formatBrAgeLabel(age)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="filter-status" className="block text-sm font-medium text-[var(--text)]">
                  Status da obra
                </label>
                <select
                  id="filter-status"
                  value={filters.status}
                  onChange={(event) => setFilters((prev) => ({ ...prev, status: event.target.value }))}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <Input
                label="País de origem (ISO)"
                name="country"
                placeholder="Ex.: BR, US, JP"
                value={filters.country}
                onChange={(event) => setFilters((prev) => ({ ...prev, country: event.target.value }))}
              />
              <Input
                label="Idioma original (ISO)"
                name="language"
                placeholder="Ex.: pt, en, es"
                value={filters.language}
                onChange={(event) => setFilters((prev) => ({ ...prev, language: event.target.value }))}
              />
            </div>

            {genres.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Gêneros
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {genres.map((genre) => {
                    const selected = filters.genreIds.includes(genre.id);
                    return (
                      <button
                        key={genre.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleGenre(genre.id)}
                        className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {genre.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {providers.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Plataformas de streaming (BR)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {providers.slice(0, 24).map((provider) => {
                    const selected = filters.providerIds.includes(provider.id);
                    return (
                      <button
                        key={provider.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleProvider(provider.id)}
                        className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {provider.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={handleResetFilters}>
                Limpar filtros
              </Button>
              <Button onClick={() => void executeSearch({ nextPage: 1, saveHistory: true })}>
                Aplicar filtros
              </Button>
            </div>
          </div>
        ) : null}
      </Card>

      {/* Saved Searches & Recent History */}
      {isAuthenticated && (savedSearches.length > 0 || history.length > 0) ? (
        <div className="grid gap-4 md:grid-cols-2">
          {savedSearches.length > 0 ? (
            <Card className="space-y-3 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                <Bookmark className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                Buscas salvas
              </div>
              <div className="flex flex-wrap gap-2">
                {savedSearches.map((saved) => (
                  <div
                    key={saved.id}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg)] pl-3 pr-1.5 py-1 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => applyHistoryOrSaved(saved.query, saved.filters)}
                      className="font-medium text-[var(--text)] hover:text-[var(--primary)]"
                    >
                      {saved.name}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remover busca salva ${saved.name}`}
                      onClick={() => void handleDeleteSavedSearch(saved.id)}
                      className="rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--danger-text)]"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {history.length > 0 ? (
            <Card className="space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <Clock className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                  Buscas recentes
                </span>
                <button
                  type="button"
                  onClick={() => void handleClearHistory()}
                  className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--danger-text)]"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  Limpar histórico
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {history.map((entry) => (
                  <div
                    key={entry.id}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg)] pl-3 pr-1.5 py-1 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => applyHistoryOrSaved(entry.query, entry.filters)}
                      className="text-[var(--text)] hover:text-[var(--primary)]"
                    >
                      {entry.query}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remover ${entry.query} do histórico`}
                      onClick={() => void handleDeleteHistoryItem(entry.id)}
                      className="rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--danger-text)]"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
        </div>
      ) : null}

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* People & Franchises pills from search */}
      {people.length > 0 || franchises.length > 0 ? (
        <div className="space-y-3">
          {people.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Pessoas:
              </span>
              {people.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => void handleOpenPerson(person.id)}
                  className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60 hover:text-[var(--primary)]"
                >
                  <User className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                  {person.name}
                </button>
              ))}
            </div>
          ) : null}

          {franchises.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Franquias:
              </span>
              {franchises.map((fr) => (
                <button
                  key={fr.id}
                  type="button"
                  onClick={() => void handleOpenFranchise(fr.id)}
                  className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60 hover:text-[var(--primary)]"
                >
                  <Layers className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                  {fr.name}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Results Header */}
      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
        <span>
          {loading
            ? 'Buscando títulos...'
            : `${total} ${total === 1 ? 'resultado encontrado' : 'resultados encontrados'}`}
        </span>
        {total > limit ? (
          <span>
            Página {page} de {totalPages}
          </span>
        ) : null}
      </div>

      {/* Results Grid / List */}
      {loading ? (
        <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
          Carregando resultados da busca...
        </Card>
      ) : items.length === 0 ? (
        <Card className="space-y-3 py-12 text-center">
          <p className="text-base font-semibold text-[var(--text)]">
            Nenhum título encontrado para os critérios selecionados.
          </p>
          <p className="text-sm text-[var(--text-muted)]">
            Tente simplificar a busca ou remover alguns filtros de ano, nota ou classificação indicativa.
          </p>
          <div>
            <Button variant="secondary" onClick={handleResetFilters}>
              Limpar filtros
            </Button>
          </div>
        </Card>
      ) : viewMode === 'GRID' ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map((item) => (
            <Card key={item.id} className="flex flex-col overflow-hidden p-0">
              <Link href={`/conteudo/${item.id}`} className="group relative block aspect-[2/3] w-full overflow-hidden bg-[var(--bg-muted)]">
                <img
                  src={getTmdbPosterUrl(item.posterPath, 'w500')}
                  alt={`Pôster de ${item.title}`}
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
                <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
                  <Badge className="bg-black/75 text-white border-white/15">
                    {item.type === 'MOVIE' ? (
                      <Film className="mr-1 h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Tv className="mr-1 h-3 w-3" aria-hidden="true" />
                    )}
                    {item.type === 'MOVIE' ? 'Filme' : 'Série'}
                  </Badge>
                </div>
                <div className="absolute top-2.5 right-2.5">
                  <BrAgeBadge age={item.effectiveBrAge} />
                </div>
              </Link>

              <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                <div className="space-y-1.5">
                  <Link
                    href={`/conteudo/${item.id}`}
                    className="font-display line-clamp-2 text-lg font-semibold text-[var(--text)] hover:text-[var(--gold)]"
                  >
                    {item.title}
                  </Link>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                    {item.releaseYear ? <span>{item.releaseYear}</span> : null}
                    {item.tmdbRating !== null ? (
                      <span className="inline-flex items-center gap-1 text-[var(--gold)]">
                        <Star className="h-3 w-3 fill-[var(--gold)]" aria-hidden="true" />
                        {item.tmdbRating.toFixed(1)}
                      </span>
                    ) : null}
                    {item.imdbRating !== null ? <span>IMDb {item.imdbRating.toFixed(1)}</span> : null}
                  </div>
                  {item.genres?.length > 0 ? (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {item.genres.slice(0, 3).map((g) => (
                        <Badge key={g.id} className="text-[11px]">
                          {g.name}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>

                <Link
                  href={`/conteudo/${item.id}`}
                  className="inline-flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60 hover:text-[var(--primary)]"
                >
                  Ver ficha completa
                </Link>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <Card key={item.id} className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
              <Link href={`/conteudo/${item.id}`} className="shrink-0">
                <img
                  src={getTmdbPosterUrl(item.posterPath, 'w342')}
                  alt={`Pôster de ${item.title}`}
                  className="h-28 w-20 rounded-xl border border-[var(--border)] object-cover"
                />
              </Link>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/conteudo/${item.id}`}
                    className="text-base font-bold text-[var(--text)] hover:text-[var(--primary)]"
                  >
                    {item.title}
                  </Link>
                  <Badge>{item.type === 'MOVIE' ? 'Filme' : 'Série'}</Badge>
                  <BrAgeBadge age={item.effectiveBrAge} />
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                  {item.releaseYear ? <span>{item.releaseYear}</span> : null}
                  {item.tmdbRating !== null ? (
                    <span className="inline-flex items-center gap-1 text-amber-400">
                      <Star className="h-3 w-3 fill-amber-400" aria-hidden="true" />
                      TMDB {item.tmdbRating.toFixed(1)}
                    </span>
                  ) : null}
                  {item.imdbRating !== null ? <span>IMDb {item.imdbRating.toFixed(1)}</span> : null}
                </div>
                {item.overview ? (
                  <p className="line-clamp-2 text-xs text-[var(--text-muted)]">{item.overview}</p>
                ) : null}
              </div>
              <Link
                href={`/conteudo/${item.id}`}
                className="inline-flex shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-xs font-medium text-[var(--text)] hover:border-[var(--primary)]/60"
              >
                Abrir título
              </Link>
            </Card>
          ))}
        </div>
      )}

      {/* Pagination */}
      {total > limit ? (
        <div className="flex items-center justify-center gap-3 pt-2">
          <Button
            variant="secondary"
            disabled={page <= 1 || loading}
            onClick={() => void executeSearch({ nextPage: page - 1, saveHistory: false })}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Anterior
          </Button>
          <span className="text-xs font-medium text-[var(--text-muted)]">
            Página {page} de {totalPages}
          </span>
          <Button
            variant="secondary"
            disabled={page >= totalPages || loading}
            onClick={() => void executeSearch({ nextPage: page + 1, saveHistory: false })}
          >
            Próxima
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      {/* Save Search Modal */}
      <Modal
        open={saveModalOpen}
        onClose={() => setSaveModalOpen(false)}
        title="Salvar busca atual"
        description="Guarde esta combinação de termo e filtros para reaplicá-la com um clique."
      >
        <form onSubmit={(event) => void handleSaveSearch(event)} className="space-y-4">
          <Input
            label="Nome da busca salva"
            name="savedSearchName"
            required
            placeholder="Ex.: Ficção científica até 14 anos"
            value={saveName}
            onChange={(event) => setSaveName(event.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSaveModalOpen(false)} disabled={savingSearch}>
              Cancelar
            </Button>
            <Button type="submit" disabled={savingSearch || !saveName.trim()}>
              {savingSearch ? 'Salvando...' : 'Salvar busca'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Person Credits Modal */}
      <Modal
        open={personModalOpen}
        onClose={() => setPersonModalOpen(false)}
        title={personDetail?.name ?? 'Detalhes da pessoa'}
        maxWidthClass="max-w-2xl"
      >
        {loadingPerson ? (
          <p className="py-8 text-center text-sm text-[var(--text-muted)]">
            Carregando filmografia e créditos...
          </p>
        ) : personDetail ? (() => {
          const personItems = personDetail.credits ?? personDetail.filmography ?? [];
          return (
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                {getTmdbProfileUrl(personDetail.profilePath, 'w185') ? (
                  <img
                    src={getTmdbProfileUrl(personDetail.profilePath, 'w185') ?? ''}
                    alt={personDetail.name}
                    className="h-20 w-20 rounded-2xl border border-[var(--border)] object-cover"
                  />
                ) : (
                  <div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]">
                    <User className="h-8 w-8" aria-hidden="true" />
                  </div>
                )}
                <div>
                  <p className="text-base font-bold text-[var(--text)]">{personDetail.name}</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {personItems.length}{' '}
                    {personItems.length === 1 ? 'crédito no catálogo' : 'créditos no catálogo'}
                  </p>
                </div>
              </div>

              {personItems.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">Nenhum título encontrado no catálogo.</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {personItems.map((credit, idx) => {
                    const role =
                      'role' in credit && typeof credit.role === 'string' ? credit.role : null;
                    const character =
                      'character' in credit && typeof credit.character === 'string'
                        ? credit.character
                        : null;
                    return (
                      <Link
                        key={`${credit.id}-${role ?? ''}-${idx}`}
                        href={`/conteudo/${credit.id}`}
                        onClick={() => setPersonModalOpen(false)}
                        className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5 transition-colors hover:border-[var(--primary)]/60"
                      >
                        <img
                          src={getTmdbPosterUrl(credit.posterPath, 'w342')}
                          alt=""
                          className="h-16 w-11 shrink-0 rounded-lg object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[var(--text)]">
                            {credit.title}
                          </p>
                          <p className="text-xs text-[var(--text-muted)]">
                            {credit.releaseYear ?? '—'}
                            {role ? ` • ${role}` : ''}
                          </p>
                          {character ? (
                            <p className="truncate text-xs text-[var(--primary)]">
                              como {character}
                            </p>
                          ) : null}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })() : null}
      </Modal>

      {/* Franchise Order Modal */}
      <Modal
        open={franchiseModalOpen}
        onClose={() => setFranchiseModalOpen(false)}
        title={franchiseDetail?.name ?? 'Ordem da franquia'}
        maxWidthClass="max-w-2xl"
      >
        {loadingFranchise ? (
          <p className="py-8 text-center text-sm text-[var(--text-muted)]">
            Carregando títulos da franquia...
          </p>
        ) : franchiseDetail ? (
          <div className="space-y-3">
            {franchiseDetail.contents.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">
                Nenhum título encontrado nesta franquia.
              </p>
            ) : (
              <ol className="space-y-2.5">
                {franchiseDetail.contents.map((entry, index) => {
                  const card = 'content' in entry ? entry.content : entry;
                  const releaseOrder = 'content' in entry ? entry.releaseOrder : null;
                  const kind = 'content' in entry ? entry.kind : null;
                  return (
                    <li key={card.id}>
                      <Link
                        href={`/conteudo/${card.id}`}
                        onClick={() => setFranchiseModalOpen(false)}
                        className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5 transition-colors hover:border-[var(--primary)]/60"
                      >
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--bg-muted)] text-xs font-bold text-[var(--primary)]">
                          {releaseOrder ?? index + 1}
                        </span>
                        <img
                          src={getTmdbPosterUrl(card.posterPath, 'w342')}
                          alt=""
                          className="h-16 w-11 shrink-0 rounded-lg object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[var(--text)]">
                            {card.title}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                            {card.releaseYear ? <span>{card.releaseYear}</span> : null}
                            {kind ? <Badge>{kind}</Badge> : null}
                            <BrAgeBadge age={card.effectiveBrAge} />
                            {card.tmdbRating !== null ? (
                              <span className="inline-flex items-center gap-1 text-amber-400">
                                <Star className="h-3 w-3 fill-amber-400" aria-hidden="true" />
                                {card.tmdbRating.toFixed(1)}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

export default function BuscaPage() {
  return (
    <Suspense
      fallback={
        <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
          Carregando busca...
        </Card>
      }
    >
      <BuscaPageContent />
    </Suspense>
  );
}
