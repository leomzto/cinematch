'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  Layers,
  LayoutGrid,
  List as ListIcon,
  MoreVertical,
  Search,
  Star,
  Trash2,
  Tv,
  User,
  X,
} from 'lucide-react';
import { BR_AGE_SCALE, formatBrAgeLabel, localizeProductionStatus } from '@claquet/shared';
import { PersonProfileModal } from '@/components/content/PersonProfileModal';
import { PosterCard } from '@/components/content/PosterCard';
import { QuickActionsSheet } from '@/components/content/QuickActionsSheet';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/context/AuthContext';
import { sortStreamingProviders } from '@/lib/streaming-providers';
import {
  ApiError,
  clearSearchHistory,
  createSavedSearch,
  deleteSavedSearch,
  deleteSearchHistoryItem,
  getGenres,
  getProviderLogoUrl,
  getProviders,
  getSavedSearches,
  getSearchFranchise,
  getSearchHistory,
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
  ProviderKind,
  SavedSearchDto,
  SearchFranchiseSummaryDto,
  SearchHistoryItemDto,
  SearchPersonSummaryDto,
  SearchQueryParams,
  SearchSort,
  SearchSuggestionsDto,
  SearchType,
  SearchWatchedStateFilter,
  SeriesTypeFilter,
  SortOrder,
  StreamingProviderDto,
  ViewMode,
} from '@/lib/types';

type ActivePillKey =
  | 'genres'
  | 'studio'
  | 'network'
  | 'seriesStatus'
  | 'seriesType'
  | 'movieStatus'
  | 'providers'
  | 'availability'
  | 'rating'
  | 'release'
  | 'runtime'
  | 'language'
  | 'watched'
  | 'brAge'
  | null;

interface SearchFilterState {
  type: SearchType;
  genreIds: number[];
  studioId: string;
  networkId: string;
  seriesType: SeriesTypeFilter | '';
  status: string;
  providerIds: number[];
  availabilityKinds: ProviderKind[];
  minTmdbRating: string;
  maxTmdbRating: string;
  minImdbRating: string;
  yearFrom: string;
  yearTo: string;
  releaseDateFrom: string;
  releaseDateTo: string;
  minRuntime: string;
  maxRuntime: string;
  language: string;
  country: string;
  watchedState: SearchWatchedStateFilter;
  maxBrAge: string;
  sort: SearchSort;
  sortDir: SortOrder;
}

const DEFAULT_FILTERS: SearchFilterState = {
  type: 'ALL',
  genreIds: [],
  studioId: '',
  networkId: '',
  seriesType: '',
  status: '',
  providerIds: [],
  availabilityKinds: [],
  minTmdbRating: '',
  maxTmdbRating: '',
  minImdbRating: '',
  yearFrom: '',
  yearTo: '',
  releaseDateFrom: '',
  releaseDateTo: '',
  minRuntime: '',
  maxRuntime: '',
  language: '',
  country: '',
  watchedState: 'ALL',
  maxBrAge: '',
  sort: 'relevance',
  sortDir: 'desc',
};

const TYPE_OPTIONS: Array<{ value: SearchType; label: string }> = [
  { value: 'ALL', label: 'Todos' },
  { value: 'MOVIE', label: 'Filmes' },
  { value: 'SERIES', label: 'Séries' },
];

const SORT_OPTIONS: Array<{ value: SearchSort; label: string }> = [
  { value: 'popularity', label: 'Popularidade' },
  { value: 'rating', label: 'Avaliação' },
  { value: 'releaseDate', label: 'Data de lançamento' },
  { value: 'title', label: 'Título' },
  { value: 'relevance', label: 'Relevância' },
];

const CURATED_STUDIOS: Array<{ id: number; name: string }> = [
  { id: 420, name: 'Marvel Studios' },
  { id: 41077, name: 'A24' },
  { id: 3, name: 'Pixar' },
  { id: 174, name: 'Warner Bros.' },
  { id: 33, name: 'Universal' },
  { id: 4, name: 'Paramount' },
  { id: 5, name: 'Sony Pictures' },
  { id: 10342, name: 'Studio Ghibli' },
  { id: 3172, name: 'Blumhouse' },
  { id: 1, name: 'Lucasfilm' },
  { id: 128064, name: 'DC Studios' },
  { id: 1632, name: 'Lionsgate' },
];

const CURATED_NETWORKS: Array<{ id: number; name: string }> = [
  { id: 49, name: 'HBO' },
  { id: 213, name: 'Netflix' },
  { id: 2552, name: 'Apple TV+' },
  { id: 2739, name: 'Disney+' },
  { id: 1024, name: 'Prime Video' },
  { id: 88, name: 'FX' },
  { id: 174, name: 'AMC' },
  { id: 16, name: 'CBS' },
  { id: 4, name: 'BBC One' },
  { id: 453, name: 'Hulu' },
  { id: 67, name: 'Showtime' },
  { id: 4330, name: 'Paramount+' },
  { id: 3290, name: 'Globoplay' },
];

const SERIES_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'RETURNING', label: 'Em exibição' },
  { value: 'ENDED', label: 'Encerrada' },
  { value: 'CANCELED', label: 'Cancelada' },
  { value: 'IN_PRODUCTION', label: 'Em produção' },
  { value: 'PLANNED', label: 'Planejada' },
  { value: 'PILOT', label: 'Piloto' },
];

const MOVIE_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'RELEASED', label: 'Lançado' },
  { value: 'POST_PRODUCTION', label: 'Pós-produção' },
  { value: 'IN_PRODUCTION', label: 'Em produção' },
  { value: 'PLANNED', label: 'Planejado' },
];

// Realities/Talk Shows (TALK_SHOW) permanecem excluídos por diretriz editorial.
const SERIES_TYPE_OPTIONS: Array<{ value: Exclude<SeriesTypeFilter, 'TALK_SHOW'>; label: string }> = [
  { value: 'SCRIPTED', label: 'Roteirizada' },
  { value: 'MINISERIES', label: 'Minissérie' },
  { value: 'DOCUMENTARY', label: 'Documentário' },
  { value: 'NEWS', label: 'Notícias' },
  { value: 'VIDEO', label: 'Vídeo' },
];

const AVAILABILITY_OPTIONS: Array<{ value: ProviderKind; label: string }> = [
  { value: 'SUBSCRIPTION', label: 'Assinatura' },
  { value: 'FREE', label: 'Grátis' },
  { value: 'ADS', label: 'Com anúncios' },
  { value: 'RENT', label: 'Aluguel' },
  { value: 'BUY', label: 'Compra' },
];

const CURATED_LANGUAGES: Array<{ code: string; label: string }> = [
  { code: 'pt', label: 'Português' },
  { code: 'en', label: 'Inglês' },
  { code: 'es', label: 'Espanhol' },
  { code: 'ja', label: 'Japonês' },
  { code: 'ko', label: 'Coreano' },
  { code: 'fr', label: 'Francês' },
  { code: 'de', label: 'Alemão' },
  { code: 'it', label: 'Italiano' },
  { code: 'zh', label: 'Chinês' },
  { code: 'hi', label: 'Hindi' },
];

const WATCHED_STATE_OPTIONS: Array<{ value: SearchWatchedStateFilter; label: string }> = [
  { value: 'ALL', label: 'Todos' },
  { value: 'UNWATCHED', label: 'Não assistidos' },
  { value: 'WATCHED', label: 'Já assistidos' },
];

function formatIsoDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseFiltersFromUrlSearch(params: URLSearchParams | null): SearchFilterState {
  if (!params) return DEFAULT_FILTERS;
  const rawType = (params.get('type') ?? '').toUpperCase();
  const type: SearchType =
    rawType === 'MOVIE' || rawType === 'SERIES' || rawType === 'ALL' ? rawType : 'ALL';

  const genreIds = (params.get('genreIds') ?? '')
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);

  const providerIds = (params.get('providerIds') ?? '')
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);

  const validKinds = new Set<ProviderKind>(['SUBSCRIPTION', 'FREE', 'ADS', 'RENT', 'BUY']);
  const availabilityKinds = (params.get('availabilityKinds') ?? '')
    .split(',')
    .map((x) => x.trim().toUpperCase() as ProviderKind)
    .filter((k) => validKinds.has(k));

  const rawSeriesType = (params.get('seriesType') ?? '').toUpperCase();
  const seriesType: SeriesTypeFilter | '' =
    rawSeriesType === 'SCRIPTED' ||
    rawSeriesType === 'MINISERIES' ||
    rawSeriesType === 'DOCUMENTARY' ||
    rawSeriesType === 'NEWS' ||
    rawSeriesType === 'VIDEO'
      ? rawSeriesType
      : '';

  const rawWatched = (params.get('watchedState') ?? '').toUpperCase();
  const watchedState: SearchWatchedStateFilter =
    rawWatched === 'WATCHED' || rawWatched === 'UNWATCHED' || rawWatched === 'ALL'
      ? rawWatched
      : 'ALL';

  const rawSort = params.get('sort') ?? '';
  const sort: SearchSort =
    rawSort === 'relevance' ||
    rawSort === 'popularity' ||
    rawSort === 'rating' ||
    rawSort === 'releaseDate' ||
    rawSort === 'title'
      ? rawSort
      : 'relevance';

  const rawSortDir = (params.get('sortDir') ?? '').toLowerCase();
  const sortDir: SortOrder =
    rawSortDir === 'asc' || rawSortDir === 'desc'
      ? rawSortDir
      : sort === 'title'
        ? 'asc'
        : 'desc';

  return {
    type,
    genreIds,
    studioId: params.get('studioId') ?? '',
    networkId: type === 'SERIES' ? (params.get('networkId') ?? '') : '',
    seriesType: type === 'SERIES' ? seriesType : '',
    status: params.get('status') ?? '',
    providerIds,
    availabilityKinds,
    minTmdbRating: params.get('minTmdbRating') ?? '',
    maxTmdbRating: params.get('maxTmdbRating') ?? '',
    minImdbRating: params.get('minImdbRating') ?? '',
    yearFrom: params.get('yearFrom') ?? '',
    yearTo: params.get('yearTo') ?? '',
    releaseDateFrom: params.get('releaseDateFrom') ?? '',
    releaseDateTo: params.get('releaseDateTo') ?? '',
    minRuntime: params.get('minRuntime') ?? '',
    maxRuntime: params.get('maxRuntime') ?? '',
    language: params.get('language') ?? '',
    country: params.get('country') ?? '',
    watchedState,
    maxBrAge: params.get('maxBrAge') ?? '',
    sort,
    sortDir,
  };
}

function syncUrlWithFilters(q: string, filters: SearchFilterState, page = 1): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  const qs = new URLSearchParams();
  if (q.trim()) qs.set('q', q.trim());
  if (filters.type !== 'ALL') qs.set('type', filters.type);
  if (filters.genreIds.length > 0) qs.set('genreIds', filters.genreIds.join(','));
  if (filters.studioId) qs.set('studioId', filters.studioId);
  if (filters.type === 'SERIES' && filters.networkId) qs.set('networkId', filters.networkId);
  if (filters.type === 'SERIES' && filters.seriesType) qs.set('seriesType', filters.seriesType);
  if (filters.status) qs.set('status', filters.status);
  if (filters.providerIds.length > 0) qs.set('providerIds', filters.providerIds.join(','));
  if (filters.availabilityKinds.length > 0) {
    qs.set('availabilityKinds', filters.availabilityKinds.join(','));
  }
  if (filters.minTmdbRating) qs.set('minTmdbRating', filters.minTmdbRating);
  if (filters.maxTmdbRating) qs.set('maxTmdbRating', filters.maxTmdbRating);
  if (filters.minImdbRating) qs.set('minImdbRating', filters.minImdbRating);
  if (filters.yearFrom) qs.set('yearFrom', filters.yearFrom);
  if (filters.yearTo) qs.set('yearTo', filters.yearTo);
  if (filters.releaseDateFrom) qs.set('releaseDateFrom', filters.releaseDateFrom);
  if (filters.releaseDateTo) qs.set('releaseDateTo', filters.releaseDateTo);
  if (filters.minRuntime) qs.set('minRuntime', filters.minRuntime);
  if (filters.maxRuntime) qs.set('maxRuntime', filters.maxRuntime);
  if (filters.language) qs.set('language', filters.language);
  if (filters.country) qs.set('country', filters.country);
  if (filters.watchedState !== 'ALL') qs.set('watchedState', filters.watchedState);
  if (filters.maxBrAge !== '') qs.set('maxBrAge', filters.maxBrAge);
  if (filters.sort !== 'relevance') qs.set('sort', filters.sort);
  const defaultDir: SortOrder = filters.sort === 'title' ? 'asc' : 'desc';
  if (filters.sortDir !== defaultDir) qs.set('sortDir', filters.sortDir);
  if (page > 1) qs.set('page', String(page));

  const str = qs.toString();
  window.history.replaceState(null, '', str ? `/busca?${str}` : '/busca');
}

function serializeFiltersForSave(query: string, filters: SearchFilterState): Record<string, unknown> {
  const result: Record<string, unknown> = {
    type: filters.type,
    sort: filters.sort,
    sortDir: filters.sortDir,
  };
  if (query.trim()) result.q = query.trim();
  if (filters.genreIds.length > 0) result.genreIds = filters.genreIds;
  if (filters.studioId) result.studioId = Number(filters.studioId);
  if (filters.type === 'SERIES' && filters.networkId) result.networkId = Number(filters.networkId);
  if (filters.type === 'SERIES' && filters.seriesType) result.seriesType = filters.seriesType;
  if (filters.status) result.status = filters.status;
  if (filters.providerIds.length > 0) result.providerIds = filters.providerIds;
  if (filters.availabilityKinds.length > 0) result.availabilityKinds = filters.availabilityKinds;
  if (filters.minTmdbRating.trim()) result.minTmdbRating = Number(filters.minTmdbRating);
  if (filters.maxTmdbRating.trim()) result.maxTmdbRating = Number(filters.maxTmdbRating);
  if (filters.minImdbRating.trim()) result.minImdbRating = Number(filters.minImdbRating);
  if (filters.yearFrom.trim()) result.yearFrom = Number(filters.yearFrom);
  if (filters.yearTo.trim()) result.yearTo = Number(filters.yearTo);
  if (filters.releaseDateFrom) result.releaseDateFrom = filters.releaseDateFrom;
  if (filters.releaseDateTo) result.releaseDateTo = filters.releaseDateTo;
  if (filters.minRuntime.trim()) result.minRuntime = Number(filters.minRuntime);
  if (filters.maxRuntime.trim()) result.maxRuntime = Number(filters.maxRuntime);
  if (filters.language.trim()) result.language = filters.language.trim().toLowerCase();
  if (filters.country.trim()) result.country = filters.country.trim().toUpperCase();
  if (filters.watchedState !== 'ALL') result.watchedState = filters.watchedState;
  if (filters.maxBrAge !== '') result.maxBrAge = Number(filters.maxBrAge);
  return result;
}

function hydrateFiltersFromSaved(raw: Record<string, unknown> | null | undefined): SearchFilterState {
  if (!raw || typeof raw !== 'object') return DEFAULT_FILTERS;
  const toNumArray = (val: unknown): number[] =>
    Array.isArray(val) ? val.map(Number).filter((n) => Number.isFinite(n)) : [];
  const validKinds = new Set<ProviderKind>(['SUBSCRIPTION', 'FREE', 'ADS', 'RENT', 'BUY']);
  const availabilityKinds = Array.isArray(raw.availabilityKinds)
    ? raw.availabilityKinds
        .map((k) => String(k).toUpperCase() as ProviderKind)
        .filter((k) => validKinds.has(k))
    : [];
  const type: SearchType =
    raw.type === 'MOVIE' || raw.type === 'SERIES' || raw.type === 'ALL' ? raw.type : 'ALL';
  const sort: SearchSort =
    raw.sort === 'relevance' ||
    raw.sort === 'popularity' ||
    raw.sort === 'rating' ||
    raw.sort === 'releaseDate' ||
    raw.sort === 'title'
      ? raw.sort
      : 'relevance';

  return {
    type,
    genreIds: toNumArray(raw.genreIds),
    studioId: raw.studioId !== undefined && raw.studioId !== null ? String(raw.studioId) : '',
    networkId:
      type === 'SERIES' && raw.networkId !== undefined && raw.networkId !== null
        ? String(raw.networkId)
        : '',
    seriesType:
      type === 'SERIES' &&
      (raw.seriesType === 'SCRIPTED' ||
        raw.seriesType === 'MINISERIES' ||
        raw.seriesType === 'DOCUMENTARY' ||
        raw.seriesType === 'NEWS' ||
        raw.seriesType === 'VIDEO')
        ? raw.seriesType
        : '',
    status: typeof raw.status === 'string' ? raw.status : '',
    providerIds: toNumArray(raw.providerIds),
    availabilityKinds,
    minTmdbRating:
      raw.minTmdbRating !== undefined && raw.minTmdbRating !== null ? String(raw.minTmdbRating) : '',
    maxTmdbRating:
      raw.maxTmdbRating !== undefined && raw.maxTmdbRating !== null ? String(raw.maxTmdbRating) : '',
    minImdbRating:
      raw.minImdbRating !== undefined && raw.minImdbRating !== null ? String(raw.minImdbRating) : '',
    yearFrom: raw.yearFrom !== undefined && raw.yearFrom !== null ? String(raw.yearFrom) : '',
    yearTo: raw.yearTo !== undefined && raw.yearTo !== null ? String(raw.yearTo) : '',
    releaseDateFrom: typeof raw.releaseDateFrom === 'string' ? raw.releaseDateFrom : '',
    releaseDateTo: typeof raw.releaseDateTo === 'string' ? raw.releaseDateTo : '',
    minRuntime: raw.minRuntime !== undefined && raw.minRuntime !== null ? String(raw.minRuntime) : '',
    maxRuntime: raw.maxRuntime !== undefined && raw.maxRuntime !== null ? String(raw.maxRuntime) : '',
    language: typeof raw.language === 'string' ? raw.language : '',
    country: typeof raw.country === 'string' ? raw.country : '',
    watchedState:
      raw.watchedState === 'WATCHED' || raw.watchedState === 'UNWATCHED' || raw.watchedState === 'ALL'
        ? raw.watchedState
        : 'ALL',
    maxBrAge: raw.maxBrAge !== undefined && raw.maxBrAge !== null ? String(raw.maxBrAge) : '',
    sort,
    sortDir:
      raw.sortDir === 'asc' || raw.sortDir === 'desc'
        ? raw.sortDir
        : sort === 'title'
          ? 'asc'
          : 'desc',
  };
}

function BuscaPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isAuthenticated, isLoading: authLoading, settings, setSettingsState } = useAuth();

  const effectiveSearchParams = useMemo(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      return new URLSearchParams(window.location.search);
    }
    return searchParams ? new URLSearchParams(searchParams.toString()) : null;
  }, [searchParams]);

  const urlQuery = (
    searchParams?.get('q') ??
    (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('q') : null) ??
    ''
  ).trim();

  const initialParsedFilters = useMemo(
    () => parseFiltersFromUrlSearch(effectiveSearchParams),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [queryText, setQueryText] = useState(urlQuery);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const lastExecutedUrlQueryRef = useRef<string | null>(null);
  const [filters, setFilters] = useState<SearchFilterState>(initialParsedFilters);
  const [activePill, setActivePill] = useState<ActivePillKey>(null);
  const [ratingDraft, setRatingDraft] = useState({
    minTmdbRating: '',
    maxTmdbRating: '',
    minImdbRating: '',
  });
  const [releaseDraft, setReleaseDraft] = useState({
    yearFrom: '',
    yearTo: '',
    releaseDateFrom: '',
    releaseDateTo: '',
  });
  const [runtimeDraft, setRuntimeDraft] = useState({
    minRuntime: '',
    maxRuntime: '',
  });
  const [providerSearchQuery, setProviderSearchQuery] = useState('');
  const [languageSearchQuery, setLanguageSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('GRID');
  const [viewInitialized, setViewInitialized] = useState(false);

  useEffect(() => {
    if (activePill === 'rating') {
      setRatingDraft({
        minTmdbRating: filters.minTmdbRating,
        maxTmdbRating: filters.maxTmdbRating,
        minImdbRating: filters.minImdbRating,
      });
    } else if (activePill === 'release') {
      setReleaseDraft({
        yearFrom: filters.yearFrom,
        yearTo: filters.yearTo,
        releaseDateFrom: filters.releaseDateFrom,
        releaseDateTo: filters.releaseDateTo,
      });
    } else if (activePill === 'runtime') {
      setRuntimeDraft({
        minRuntime: filters.minRuntime,
        maxRuntime: filters.maxRuntime,
      });
    }
  }, [activePill, filters]);

  const filterBarContainerRef = useRef<HTMLDivElement | null>(null);
  const filterPillsScrollRef = useRef<HTMLDivElement | null>(null);

  // Catalog metadata for filter pills
  const [genres, setGenres] = useState<GenreDto[]>([]);
  const [providers, setProviders] = useState<StreamingProviderDto[]>([]);

  // Autocomplete suggestions
  const [suggestions, setSuggestions] = useState<SearchSuggestionsDto | null>(null);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
const searchInputRef = useRef<HTMLInputElement | null>(null);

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
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [savedSearches, setSavedSearches] = useState<SavedSearchDto[]>([]);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [savingSearch, setSavingSearch] = useState(false);

  // Person & Franchise modals
  const [selectedPerson, setSelectedPerson] = useState<{ id: number; name?: string | null } | null>(null);
  const [franchiseModalOpen, setFranchiseModalOpen] = useState(false);
  const [franchiseDetail, setFranchiseDetail] = useState<FranchiseDetailDto | null>(null);
  const [loadingFranchise, setLoadingFranchise] = useState(false);
  const [quickActionItem, setQuickActionItem] = useState<ContentCardDto | null>(null);

  useEffect(() => {
    if (settings && !viewInitialized) {
      setViewMode(settings.searchViewMode ?? 'GRID');
      setViewInitialized(true);
    }
  }, [settings, viewInitialized]);

  // Close suggestions dropdown & active filter pill popover on outside click or Escape
  useEffect(() => {
    function handleMouseDown(event: MouseEvent) {
      const target = event.target as Node;
      if (searchBoxRef.current && !searchBoxRef.current.contains(target)) {
        setSuggestionsOpen(false);
      }
      if (filterBarContainerRef.current && !filterBarContainerRef.current.contains(target)) {
        setActivePill(null);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setSuggestionsOpen(false);
        setActivePill(null);
        return;
      }
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const active = document.activeElement as HTMLElement | null;
        if (
          active &&
          (active.tagName === 'INPUT' ||
            active.tagName === 'TEXTAREA' ||
            active.tagName === 'SELECT' ||
            active.isContentEditable)
        ) {
          return;
        }
        event.preventDefault();
        searchInputRef.current?.focus();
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
        let yearFromNum = activeFilters.yearFrom.trim()
          ? Number(activeFilters.yearFrom)
          : undefined;
        let yearToNum = activeFilters.yearTo.trim() ? Number(activeFilters.yearTo) : undefined;
        if (
          typeof yearFromNum === 'number' &&
          typeof yearToNum === 'number' &&
          Number.isFinite(yearFromNum) &&
          Number.isFinite(yearToNum) &&
          yearFromNum > yearToNum
        ) {
          [yearFromNum, yearToNum] = [yearToNum, yearFromNum];
        }
        let minTmdbNum = activeFilters.minTmdbRating.trim()
          ? Number(activeFilters.minTmdbRating)
          : undefined;
        let maxTmdbNum = activeFilters.maxTmdbRating.trim()
          ? Number(activeFilters.maxTmdbRating)
          : undefined;
        if (
          typeof minTmdbNum === 'number' &&
          typeof maxTmdbNum === 'number' &&
          Number.isFinite(minTmdbNum) &&
          Number.isFinite(maxTmdbNum) &&
          minTmdbNum > maxTmdbNum
        ) {
          [minTmdbNum, maxTmdbNum] = [maxTmdbNum, minTmdbNum];
        }
        const minImdbNum = activeFilters.minImdbRating.trim()
          ? Number(activeFilters.minImdbRating)
          : undefined;
        let minRuntimeNum = activeFilters.minRuntime.trim()
          ? Number(activeFilters.minRuntime)
          : undefined;
        let maxRuntimeNum = activeFilters.maxRuntime.trim()
          ? Number(activeFilters.maxRuntime)
          : undefined;
        if (
          typeof minRuntimeNum === 'number' &&
          typeof maxRuntimeNum === 'number' &&
          Number.isFinite(minRuntimeNum) &&
          Number.isFinite(maxRuntimeNum) &&
          minRuntimeNum > maxRuntimeNum
        ) {
          [minRuntimeNum, maxRuntimeNum] = [maxRuntimeNum, minRuntimeNum];
        }
        const studioIdNum = activeFilters.studioId.trim()
          ? Number(activeFilters.studioId)
          : undefined;
        const networkIdNum =
          activeFilters.type === 'SERIES' && activeFilters.networkId.trim()
            ? Number(activeFilters.networkId)
            : undefined;
        const maxAgeNum =
          activeFilters.maxBrAge !== '' ? Number(activeFilters.maxBrAge) : undefined;

        let releaseDateFrom = activeFilters.releaseDateFrom || undefined;
        let releaseDateTo = activeFilters.releaseDateTo || undefined;
        if (releaseDateFrom && releaseDateTo && releaseDateFrom > releaseDateTo) {
          [releaseDateFrom, releaseDateTo] = [releaseDateTo, releaseDateFrom];
        }

        const params: SearchQueryParams = {
          q: activeQ.trim() || undefined,
          type: activeFilters.type,
          genreIds: activeFilters.genreIds.length > 0 ? activeFilters.genreIds : undefined,
          studioId: Number.isFinite(studioIdNum) ? studioIdNum : undefined,
          networkId: Number.isFinite(networkIdNum) ? networkIdNum : undefined,
          seriesType:
            activeFilters.type === 'SERIES' && activeFilters.seriesType
              ? activeFilters.seriesType
              : undefined,
          status: activeFilters.status || undefined,
          providerIds:
            activeFilters.providerIds.length > 0 ? activeFilters.providerIds : undefined,
          availabilityKinds:
            activeFilters.availabilityKinds.length > 0
              ? activeFilters.availabilityKinds
              : undefined,
          minTmdbRating: Number.isFinite(minTmdbNum) ? minTmdbNum : undefined,
          maxTmdbRating: Number.isFinite(maxTmdbNum) ? maxTmdbNum : undefined,
          minImdbRating: Number.isFinite(minImdbNum) ? minImdbNum : undefined,
          yearFrom: Number.isFinite(yearFromNum) ? yearFromNum : undefined,
          yearTo: Number.isFinite(yearToNum) ? yearToNum : undefined,
          releaseDateFrom,
          releaseDateTo,
          minRuntime: Number.isFinite(minRuntimeNum) ? minRuntimeNum : undefined,
          maxRuntime: Number.isFinite(maxRuntimeNum) ? maxRuntimeNum : undefined,
          country: activeFilters.country.trim() || undefined,
          language: activeFilters.language.trim() || undefined,
          watchedState:
            isAuthenticated && activeFilters.watchedState !== 'ALL'
              ? activeFilters.watchedState
              : undefined,
          maxBrAge: Number.isFinite(maxAgeNum) ? maxAgeNum : undefined,
          sort: activeFilters.sort,
          sortDir: activeFilters.sortDir,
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
        syncUrlWithFilters(activeQ, activeFilters, res.page);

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

  const effectiveQueryString = effectiveSearchParams?.toString() ?? '';
  const lastExecutedQueryStringRef = useRef<string | null>(null);

  // Initial load & URL query/filters auto-execution
  useEffect(() => {
    if (authLoading) return;
    if (lastExecutedQueryStringRef.current === effectiveQueryString) return;
    const isInitial = lastExecutedQueryStringRef.current === null;
    lastExecutedQueryStringRef.current = effectiveQueryString;
    const parsedFromUrl = isInitial ? filters : parseFiltersFromUrlSearch(effectiveSearchParams);
    if (!isInitial) {
      setFilters(parsedFromUrl);
    }
    setQueryText(urlQuery);
    const initialPage = Math.max(1, Number(effectiveSearchParams?.get('page')) || 1);
    void executeSearch({
      q: urlQuery,
      nextFilters: parsedFromUrl,
      nextPage: initialPage,
      saveHistory: Boolean(urlQuery),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, effectiveQueryString]);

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

  const applyFilterUpdate = useCallback(
    (updater: (prev: SearchFilterState) => SearchFilterState, opts?: { runSearch?: boolean }) => {
      const next = updater(filters);
      setFilters(next);
      syncUrlWithFilters(queryText, next);
      if (opts?.runSearch !== false) {
        void executeSearch({ q: queryText, nextFilters: next, nextPage: 1, saveHistory: false });
      }
    },
    [executeSearch, filters, queryText],
  );

  const myProviderIds = useMemo(
    () => (settings?.streamingProviders ?? []).map((sp) => sp.providerId),
    [settings?.streamingProviders],
  );

  const selectedProvidersList = useMemo(() => {
    if (filters.providerIds.length === 0) return [];
    const byId = new Map(providers.map((p) => [p.id, p]));
    return filters.providerIds
      .map((id) => byId.get(id))
      .filter((p): p is StreamingProviderDto => Boolean(p));
  }, [filters.providerIds, providers]);

  const filteredProvidersForPopover = useMemo(() => {
    const q = providerSearchQuery.trim().toLowerCase();
    if (!q) return providers;
    return providers.filter((p) => p.name.toLowerCase().includes(q));
  }, [providers, providerSearchQuery]);

  const filteredLanguagesForPopover = useMemo(() => {
    const q = languageSearchQuery.trim().toLowerCase();
    if (!q) return CURATED_LANGUAGES;
    return CURATED_LANGUAGES.filter(
      (l) => l.label.toLowerCase().includes(q) || l.code.toLowerCase().includes(q),
    );
  }, [languageSearchQuery]);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; onRemove: () => void }> = [];

    if (filters.type !== 'ALL') {
      chips.push({
        key: 'type',
        label: `Tipo: ${filters.type === 'MOVIE' ? 'Filmes' : 'Séries'}`,
        onRemove: () =>
          applyFilterUpdate((prev) => ({
            ...prev,
            type: 'ALL',
            networkId: '',
            seriesType: '',
            status: '',
          })),
      });
    }

    for (const gid of filters.genreIds) {
      const g = genres.find((item) => item.id === gid);
      chips.push({
        key: `genre-${gid}`,
        label: g ? g.name : `Gênero #${gid}`,
        onRemove: () =>
          applyFilterUpdate((prev) => ({
            ...prev,
            genreIds: prev.genreIds.filter((id) => id !== gid),
          })),
      });
    }

    if (filters.studioId) {
      const studio = CURATED_STUDIOS.find((s) => String(s.id) === filters.studioId);
      chips.push({
        key: 'studio',
        label: `Estúdio: ${studio ? studio.name : `#${filters.studioId}`}`,
        onRemove: () => applyFilterUpdate((prev) => ({ ...prev, studioId: '' })),
      });
    }

    if (filters.type === 'SERIES' && filters.networkId) {
      const network = CURATED_NETWORKS.find((n) => String(n.id) === filters.networkId);
      chips.push({
        key: 'network',
        label: `Rede: ${network ? network.name : `#${filters.networkId}`}`,
        onRemove: () => applyFilterUpdate((prev) => ({ ...prev, networkId: '' })),
      });
    }

    if (filters.type === 'SERIES' && filters.seriesType) {
      const opt = SERIES_TYPE_OPTIONS.find((s) => s.value === filters.seriesType);
      chips.push({
        key: 'seriesType',
        label: `Tipo de série: ${opt?.label ?? filters.seriesType}`,
        onRemove: () => applyFilterUpdate((prev) => ({ ...prev, seriesType: '' })),
      });
    }

    if (filters.status) {
      chips.push({
        key: 'status',
        label: `Status: ${localizeProductionStatus(filters.status)}`,
        onRemove: () => applyFilterUpdate((prev) => ({ ...prev, status: '' })),
      });
    }

    for (const pid of filters.providerIds) {
      const p = providers.find((item) => item.id === pid);
      chips.push({
        key: `provider-${pid}`,
        label: p ? p.name : `Streaming #${pid}`,
        onRemove: () =>
          applyFilterUpdate((prev) => ({
            ...prev,
            providerIds: prev.providerIds.filter((id) => id !== pid),
          })),
      });
    }

    for (const kind of filters.availabilityKinds) {
      const opt = AVAILABILITY_OPTIONS.find((a) => a.value === kind);
      chips.push({
        key: `avail-${kind}`,
        label: `Disponibilidade: ${opt?.label ?? kind}`,
        onRemove: () =>
          applyFilterUpdate((prev) => ({
            ...prev,
            availabilityKinds: prev.availabilityKinds.filter((k) => k !== kind),
          })),
      });
    }

    if (filters.minTmdbRating || filters.maxTmdbRating || filters.minImdbRating) {
      const parts: string[] = [];
      if (filters.minTmdbRating || filters.maxTmdbRating) {
        parts.push(
          `TMDB ${filters.minTmdbRating || '0'}–${filters.maxTmdbRating || '10'}`,
        );
      }
      if (filters.minImdbRating) {
        parts.push(`IMDb ${filters.minImdbRating}+`);
      }
      chips.push({
        key: 'rating',
        label: `Avaliação: ${parts.join(' · ')}`,
        onRemove: () =>
          applyFilterUpdate((prev) => ({
            ...prev,
            minTmdbRating: '',
            maxTmdbRating: '',
            minImdbRating: '',
          })),
      });
    }

    if (filters.yearFrom || filters.yearTo || filters.releaseDateFrom || filters.releaseDateTo) {
      const label =
        filters.releaseDateFrom || filters.releaseDateTo
          ? `Lançamento: ${filters.releaseDateFrom || '...'} → ${filters.releaseDateTo || '...'}`
          : `Ano: ${filters.yearFrom || '...'}–${filters.yearTo || '...'}`;
      chips.push({
        key: 'release',
        label,
        onRemove: () =>
          applyFilterUpdate((prev) => ({
            ...prev,
            yearFrom: '',
            yearTo: '',
            releaseDateFrom: '',
            releaseDateTo: '',
          })),
      });
    }

    if (filters.minRuntime || filters.maxRuntime) {
      chips.push({
        key: 'runtime',
        label: `Duração: ${filters.minRuntime || '0'}–${filters.maxRuntime || '∞'} min`,
        onRemove: () =>
          applyFilterUpdate((prev) => ({ ...prev, minRuntime: '', maxRuntime: '' })),
      });
    }

    if (filters.language) {
      const lang = CURATED_LANGUAGES.find((l) => l.code === filters.language.toLowerCase());
      chips.push({
        key: 'language',
        label: `Idioma: ${lang?.label ?? filters.language.toUpperCase()}`,
        onRemove: () => applyFilterUpdate((prev) => ({ ...prev, language: '' })),
      });
    }

    if (isAuthenticated && filters.watchedState !== 'ALL') {
      chips.push({
        key: 'watched',
        label:
          filters.watchedState === 'WATCHED' ? 'Já assistidos' : 'Não assistidos',
        onRemove: () => applyFilterUpdate((prev) => ({ ...prev, watchedState: 'ALL' })),
      });
    }

    if (filters.maxBrAge !== '') {
      chips.push({
        key: 'brAge',
        label: `Até ${formatBrAgeLabel(Number(filters.maxBrAge))}`,
        onRemove: () => applyFilterUpdate((prev) => ({ ...prev, maxBrAge: '' })),
      });
    }

    return chips;
  }, [applyFilterUpdate, filters, genres, isAuthenticated, providers]);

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
    syncUrlWithFilters(trimmed, filters);
    lastExecutedUrlQueryRef.current = trimmed;
    void executeSearch({ q: trimmed, nextFilters: filters, nextPage: 1, saveHistory: true });
  }

  function handleResetFilters(clearQuery: boolean | React.MouseEvent = false) {
    const shouldClearQuery = clearQuery === true;
    setFilters(DEFAULT_FILTERS);
    setActivePill(null);
    const nextQ = shouldClearQuery ? '' : queryText;
    if (shouldClearQuery) {
      setQueryText('');
      lastExecutedUrlQueryRef.current = '';
    }
    syncUrlWithFilters(nextQ, DEFAULT_FILTERS);
    void executeSearch({ q: nextQ, nextFilters: DEFAULT_FILTERS, nextPage: 1, saveHistory: false });
  }

  function handleSelectType(nextType: SearchType) {
    applyFilterUpdate((prev) => {
      const next: SearchFilterState = { ...prev, type: nextType };
      if (nextType !== 'SERIES') {
        next.networkId = '';
        next.seriesType = '';
        if (['RETURNING', 'ENDED', 'CANCELED', 'PILOT'].includes(prev.status)) {
          next.status = '';
        }
      }
      if (nextType !== 'MOVIE') {
        if (['RELEASED', 'POST_PRODUCTION'].includes(prev.status)) {
          next.status = '';
        }
      }
      return next;
    });
    setActivePill(null);
  }

  function handleOpenPerson(personId: number, personName?: string | null) {
    setSuggestionsOpen(false);
    setSelectedPerson({ id: personId, name: personName ?? null });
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

  function applyHistoryOrSaved(
    qVal: string | null | undefined,
    rawFilters: Record<string, unknown> | null | undefined,
  ) {
    const nextQ = qVal ?? '';
    const nextFilters = hydrateFiltersFromSaved(rawFilters);
    setQueryText(nextQ);
    setFilters(nextFilters);
    setActivePill(null);
    syncUrlWithFilters(nextQ, nextFilters);
    void executeSearch({ q: nextQ, nextFilters, nextPage: 1, saveHistory: false });
  }

  const hasSuggestions =
    suggestions &&
    (suggestions.contents.length > 0 ||
      suggestions.people.length > 0 ||
      suggestions.franchises.length > 0);

  const pillClass = (active: boolean, open: boolean) =>
    `inline-flex h-9 shrink-0 touch-manipulation items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors ${
      open
        ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)] ring-1 ring-[var(--primary)]/40'
        : active
          ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--text)]'
          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]'
    }`;

  const currentYear = new Date().getFullYear();

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Catálogo"
        title="Busca Unificada"
        subtitle="Pesquise filmes, séries, elenco, diretores e franquias com filtros contextuais por estúdio, rede e streamings."
        className="border-b border-[var(--border-subtle)] pb-5"
        actions={
          <>
            <div className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] p-1">
              <button
                type="button"
                aria-label="Visualização em grade"
                aria-pressed={viewMode === 'GRID'}
                onClick={() => void handleToggleViewMode('GRID')}
                className={`inline-flex touch-manipulation items-center gap-1 rounded-[5px] px-2.5 py-1.5 text-xs font-medium ${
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
                className={`inline-flex touch-manipulation items-center gap-1 rounded-[5px] px-2.5 py-1.5 text-xs font-medium ${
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
          </>
        }
      />

      {/* Search Bar & Always-visible Contextual Filter Pills */}
      <Card className="space-y-3.5">
        <div ref={searchBoxRef} className="relative">
          <form onSubmit={handleSearchSubmit} className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={Boolean(suggestionsOpen && queryText.trim().length >= 2)}
                aria-controls="busca-suggestions-listbox"
                aria-activedescendant={
                  activeSuggestionIndex >= 0 ? `busca-sug-opt-${activeSuggestionIndex}` : undefined
                }
                aria-label="Buscar títulos, pessoas ou franquias"
                value={queryText}
                onFocus={() => {
                  if (queryText.trim().length >= 2) setSuggestionsOpen(true);
                }}
                onChange={(event) => {
                  setQueryText(event.target.value);
                  setActiveSuggestionIndex(-1);
                  if (event.target.value.trim().length >= 2) {
                    setSuggestionsOpen(true);
                  } else {
                    setSuggestionsOpen(false);
                  }
                }}
                onKeyDown={(event) => {
                  if (!suggestionsOpen || !suggestions) return;
                  const totalSug =
                    suggestions.contents.length +
                    suggestions.people.length +
                    suggestions.franchises.length;
                  if (totalSug === 0) return;
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    setActiveSuggestionIndex((prev) => (prev + 1) % totalSug);
                  } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    setActiveSuggestionIndex((prev) => (prev <= 0 ? totalSug - 1 : prev - 1));
                  } else if (event.key === 'Escape') {
                    setSuggestionsOpen(false);
                    setActiveSuggestionIndex(-1);
                  } else if (event.key === 'Enter' && activeSuggestionIndex >= 0) {
                    event.preventDefault();
                    if (activeSuggestionIndex < suggestions.contents.length) {
                      const c = suggestions.contents[activeSuggestionIndex];
                      if (c) {
                        setSuggestionsOpen(false);
                        router.push(`/conteudo/${c.id}`);
                      }
                    } else if (
                      activeSuggestionIndex <
                      suggestions.contents.length + suggestions.people.length
                    ) {
                      const p =
                        suggestions.people[activeSuggestionIndex - suggestions.contents.length];
                      if (p) void handleOpenPerson(p.id, p.name);
                    } else {
                      const f =
                        suggestions.franchises[
                          activeSuggestionIndex -
                            suggestions.contents.length -
                            suggestions.people.length
                        ];
                      if (f) void handleOpenFranchise(f.id);
                    }
                  }
                }}
                placeholder="Ex.: Interestelar, Christopher Nolan, Matrix..."
                className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] py-2.5 pr-4 pl-10 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]/70 focus:border-[var(--primary)] focus:outline-none"
              />
            </div>

            <Button type="submit" disabled={loading}>
              <Search className="h-4 w-4" aria-hidden="true" />
              Buscar
            </Button>
          </form>

          {/* Autocomplete Dropdown */}
          {suggestionsOpen && queryText.trim().length >= 2 ? (
            <div
              id="busca-suggestions-listbox"
              role="listbox"
              aria-label="Sugestões de busca"
              className="absolute right-0 left-0 z-30 mt-2 max-h-96 overflow-y-auto rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] p-3 shadow-2xl"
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
                        {suggestions.contents.map((c, idx) => {
                          const isActive = activeSuggestionIndex === idx;
                          return (
                          <li key={`sug-c-${c.id}`}>
                            <Link
                              id={`busca-sug-opt-${idx}`}
                              role="option"
                              aria-selected={isActive}
                              href={`/conteudo/${c.id}`}
                              onClick={() => setSuggestionsOpen(false)}
                              className={`flex items-center gap-3 rounded-[6px] px-2 py-1.5 text-sm text-[var(--text)] hover:bg-[var(--bg-muted)] ${isActive ? 'bg-[var(--bg-muted)] ring-1 ring-[var(--primary)]' : ''}`}
                            >
                              <img
                                src={getTmdbPosterUrl(c.posterPath, 'w342')}
                                alt=""
                                loading="lazy"
                                decoding="async"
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
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}

                  {suggestions.people.length > 0 ? (
                    <div className="space-y-1">
                      <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Pessoas
                      </p>
                      <ul className="space-y-1">
                        {suggestions.people.map((person, pIdx) => {
                          const optIdx = suggestions.contents.length + pIdx;
                          const isActive = activeSuggestionIndex === optIdx;
                          return (
                          <li key={`sug-p-${person.id}`}>
                            <button
                              id={`busca-sug-opt-${optIdx}`}
                              role="option"
                              aria-selected={isActive}
                              type="button"
                              onClick={() => void handleOpenPerson(person.id, person.name)}
                              className={`flex w-full items-center gap-3 rounded-[6px] px-2 py-1.5 text-left text-sm text-[var(--text)] hover:bg-[var(--bg-muted)] ${isActive ? 'bg-[var(--bg-muted)] ring-1 ring-[var(--primary)]' : ''}`}
                            >
                              {getTmdbProfileUrl(person.profilePath, 'w185') ? (
                                <img
                                  src={getTmdbProfileUrl(person.profilePath, 'w185') ?? ''}
                                  alt=""
                                  loading="lazy"
                                  decoding="async"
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
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}

                  {suggestions.franchises.length > 0 ? (
                    <div className="space-y-1">
                      <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Franquias e Coleções
                      </p>
                      <ul className="space-y-1">
                        {suggestions.franchises.map((fr, fIdx) => {
                          const optIdx = suggestions.contents.length + suggestions.people.length + fIdx;
                          const isActive = activeSuggestionIndex === optIdx;
                          return (
                          <li key={`sug-f-${fr.id}`}>
                            <button
                              id={`busca-sug-opt-${optIdx}`}
                              role="option"
                              aria-selected={isActive}
                              type="button"
                              onClick={() => void handleOpenFranchise(fr.id)}
                              className={`flex w-full items-center gap-2.5 rounded-[6px] px-2 py-1.5 text-left text-sm text-[var(--text)] hover:bg-[var(--bg-muted)] ${isActive ? 'bg-[var(--bg-muted)] ring-1 ring-[var(--primary)]' : ''}`}
                            >
                              <Layers className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                              <span className="truncate font-medium">{fr.name}</span>
                            </button>
                          </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Presets rápidos de descoberta em 1 clique */}
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Presets rápidos de busca">
          {(settings?.streamingProviders?.length ?? 0) > 0 && (() => {
            const myIds = (settings?.streamingProviders ?? []).map((p) => p.providerId);
            const myProvidersActive =
              myIds.length > 0 &&
              filters.providerIds.length === myIds.length &&
              myIds.every((id) => filters.providerIds.includes(id));
            return (
              <button
                type="button"
                aria-pressed={myProvidersActive}
                onClick={() =>
                  applyFilterUpdate((prev) => ({
                    ...prev,
                    providerIds: myProvidersActive ? [] : myIds,
                  }))
                }
                className={`touch-manipulation rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                  myProvidersActive
                    ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--gold)]'
                    : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]'
                }`}
              >
                Nos meus streamings
              </button>
            );
          })()}
          <button
            type="button"
            aria-pressed={filters.maxRuntime === '100'}
            onClick={() =>
              applyFilterUpdate((prev) => ({
                ...prev,
                type: prev.maxRuntime === '100' ? 'ALL' : 'MOVIE',
                maxRuntime: prev.maxRuntime === '100' ? '' : '100',
              }))
            }
            className={`touch-manipulation rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
              filters.maxRuntime === '100'
                ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--gold)]'
                : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            Sessão rápida (≤ 100 min)
          </button>
          <button
            type="button"
            aria-pressed={filters.seriesType === 'MINISERIES'}
            onClick={() =>
              applyFilterUpdate((prev) => ({
                ...prev,
                type: prev.seriesType === 'MINISERIES' ? 'ALL' : 'SERIES',
                seriesType: prev.seriesType === 'MINISERIES' ? '' : 'MINISERIES',
              }))
            }
            className={`touch-manipulation rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
              filters.seriesType === 'MINISERIES'
                ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--gold)]'
                : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            Minisséries fechadas
          </button>
          <button
            type="button"
            aria-pressed={filters.minTmdbRating === '7.5'}
            onClick={() =>
              applyFilterUpdate((prev) => ({
                ...prev,
                minTmdbRating: prev.minTmdbRating === '7.5' ? '' : '7.5',
              }))
            }
            className={`touch-manipulation rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
              filters.minTmdbRating === '7.5'
                ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--gold)]'
                : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            Aclamados (≥ 7.5)
          </button>
          {isAuthenticated ? (
            <button
              type="button"
              aria-pressed={filters.watchedState === 'UNWATCHED'}
              onClick={() =>
                applyFilterUpdate((prev) => ({
                  ...prev,
                  watchedState: prev.watchedState === 'UNWATCHED' ? 'ALL' : 'UNWATCHED',
                }))
              }
              className={`touch-manipulation rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                filters.watchedState === 'UNWATCHED'
                  ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--gold)]'
                  : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              Não assistidos
            </button>
          ) : null}
        </div>

        {/* Always-visible scrollable filter pill bar */}
        <div ref={filterBarContainerRef} className="relative min-w-0 space-y-2.5">
          <div className="relative flex items-center gap-1">
            <button
              type="button"
              aria-label="Rolar filtros para a esquerda"
              onClick={() => filterPillsScrollRef.current?.scrollBy({ left: -240, behavior: 'smooth' })}
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] shadow-sm transition-colors hover:border-[var(--primary)]/60 hover:text-[var(--text)] sm:inline-flex"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="relative min-w-0 flex-1">
              <div
                ref={filterPillsScrollRef}
                role="toolbar"
                aria-label="Barra de filtros contextuais"
                className="flex w-full items-center gap-2 overflow-x-auto pb-1 pr-6 scrollbar-none"
              >
            {/* 1. Segmented Todos | Filmes | Séries */}
            <div
              role="group"
              aria-label="Filtrar por tipo"
              className="inline-flex h-9 shrink-0 items-center rounded-full border border-[var(--border)] bg-[var(--bg)] p-0.5"
            >
              {TYPE_OPTIONS.map((opt) => {
                const selected = filters.type === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleSelectType(opt.value)}
                    className={`h-full rounded-full px-3 text-xs font-semibold transition-colors ${
                      selected
                        ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* 2. Gêneros */}
            <button
              type="button"
              aria-expanded={activePill === 'genres'}
              onClick={() => setActivePill((p) => (p === 'genres' ? null : 'genres'))}
              className={pillClass(filters.genreIds.length > 0, activePill === 'genres')}
            >
              <span>
                Gêneros{filters.genreIds.length > 0 ? ` (${filters.genreIds.length})` : ''}
              </span>
              <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
            </button>

            {/* 3. Estúdios */}
            <button
              type="button"
              aria-expanded={activePill === 'studio'}
              onClick={() => setActivePill((p) => (p === 'studio' ? null : 'studio'))}
              className={pillClass(Boolean(filters.studioId), activePill === 'studio')}
            >
              <span>
                {filters.studioId
                  ? (CURATED_STUDIOS.find((s) => String(s.id) === filters.studioId)?.name ??
                    'Estúdio')
                  : 'Estúdios'}
              </span>
              <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
            </button>

            {/* 4. Contextuais de Séries */}
            {filters.type === 'SERIES' ? (
              <>
                <button
                  type="button"
                  aria-expanded={activePill === 'network'}
                  onClick={() => setActivePill((p) => (p === 'network' ? null : 'network'))}
                  className={pillClass(Boolean(filters.networkId), activePill === 'network')}
                >
                  <span>
                    {filters.networkId
                      ? (CURATED_NETWORKS.find((n) => String(n.id) === filters.networkId)?.name ??
                        'Rede')
                      : 'Redes'}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  aria-expanded={activePill === 'seriesStatus'}
                  onClick={() =>
                    setActivePill((p) => (p === 'seriesStatus' ? null : 'seriesStatus'))
                  }
                  className={pillClass(Boolean(filters.status), activePill === 'seriesStatus')}
                >
                  <span>
                    {filters.status
                      ? localizeProductionStatus(filters.status)
                      : 'Status da série'}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  aria-expanded={activePill === 'seriesType'}
                  onClick={() => setActivePill((p) => (p === 'seriesType' ? null : 'seriesType'))}
                  className={pillClass(Boolean(filters.seriesType), activePill === 'seriesType')}
                >
                  <span>
                    {filters.seriesType
                      ? (SERIES_TYPE_OPTIONS.find((s) => s.value === filters.seriesType)?.label ??
                        'Tipo de série')
                      : 'Tipo de série'}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                </button>
              </>
            ) : null}

            {/* 5. Contextual de Filmes */}
            {filters.type === 'MOVIE' ? (
              <button
                type="button"
                aria-expanded={activePill === 'movieStatus'}
                onClick={() => setActivePill((p) => (p === 'movieStatus' ? null : 'movieStatus'))}
                className={pillClass(Boolean(filters.status), activePill === 'movieStatus')}
              >
                <span>{filters.status ? localizeProductionStatus(filters.status) : 'Status'}</span>
                <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
              </button>
            ) : null}

            {/* 6. Pílula de Streamings com mini-avatares circulares empilhados */}
            <button
              type="button"
              aria-expanded={activePill === 'providers'}
              onClick={() => setActivePill((p) => (p === 'providers' ? null : 'providers'))}
              className={pillClass(filters.providerIds.length > 0, activePill === 'providers')}
            >
              {selectedProvidersList.length > 0 ? (
                <span className="flex items-center -space-x-1.5">
                  {selectedProvidersList.slice(0, 3).map((prov) => {
                    const logo = getProviderLogoUrl(prov.logoPath);
                    return logo ? (
                      <img
                        key={prov.id}
                        src={logo}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="h-4 w-4 rounded-full border border-[var(--bg-elevated)] object-cover"
                      />
                    ) : (
                      <span
                        key={prov.id}
                        className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-[var(--bg-elevated)] bg-[var(--primary)] text-[9px] font-bold text-[var(--primary-foreground)]"
                      >
                        {prov.name.slice(0, 1)}
                      </span>
                    );
                  })}
                </span>
              ) : (
                <Tv className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
              )}
              <span>
                {selectedProvidersList.length === 0
                  ? 'Streamings'
                  : selectedProvidersList.length === 1
                    ? selectedProvidersList[0].name
                    : selectedProvidersList.length <= 3
                      ? `Streamings (${selectedProvidersList.length})`
                      : `Streamings +${selectedProvidersList.length - 3}`}
              </span>
              <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
            </button>

            {/* 7. Disponibilidade */}
            <button
              type="button"
              aria-expanded={activePill === 'availability'}
              onClick={() => setActivePill((p) => (p === 'availability' ? null : 'availability'))}
              className={pillClass(
                filters.availabilityKinds.length > 0,
                activePill === 'availability',
              )}
            >
              <span>
                Disponibilidade
                {filters.availabilityKinds.length > 0
                  ? ` (${filters.availabilityKinds.length})`
                  : ''}
              </span>
              <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
            </button>

            {/* 8. Avaliação */}
            <button
              type="button"
              aria-expanded={activePill === 'rating'}
              onClick={() => setActivePill((p) => (p === 'rating' ? null : 'rating'))}
              className={pillClass(
                Boolean(filters.minTmdbRating || filters.maxTmdbRating || filters.minImdbRating),
                activePill === 'rating',
              )}
            >
              <span>
                {filters.minTmdbRating
                  ? `Nota ${filters.minTmdbRating}+`
                  : filters.minImdbRating
                    ? `IMDb ${filters.minImdbRating}+`
                    : 'Avaliação'}
              </span>
              <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
            </button>

            {/* 9. Data de lançamento */}
            <button
              type="button"
              aria-expanded={activePill === 'release'}
              onClick={() => setActivePill((p) => (p === 'release' ? null : 'release'))}
              className={pillClass(
                Boolean(
                  filters.yearFrom ||
                    filters.yearTo ||
                    filters.releaseDateFrom ||
                    filters.releaseDateTo,
                ),
                activePill === 'release',
              )}
            >
              <span>Data de lançamento</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
            </button>

            {/* 10. Duração */}
            <button
              type="button"
              aria-expanded={activePill === 'runtime'}
              onClick={() => setActivePill((p) => (p === 'runtime' ? null : 'runtime'))}
              className={pillClass(
                Boolean(filters.minRuntime || filters.maxRuntime),
                activePill === 'runtime',
              )}
            >
              <span>Duração</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
            </button>

            {/* 11. Idioma original */}
            <button
              type="button"
              aria-expanded={activePill === 'language'}
              onClick={() => setActivePill((p) => (p === 'language' ? null : 'language'))}
              className={pillClass(Boolean(filters.language), activePill === 'language')}
            >
              <span>
                {filters.language
                  ? (CURATED_LANGUAGES.find((l) => l.code === filters.language)?.label ??
                    filters.language.toUpperCase())
                  : 'Idioma original'}
              </span>
              <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
            </button>

            {/* 12. Assistidos (autenticado) */}
            {isAuthenticated ? (
              <button
                type="button"
                aria-expanded={activePill === 'watched'}
                onClick={() => setActivePill((p) => (p === 'watched' ? null : 'watched'))}
                className={pillClass(filters.watchedState !== 'ALL', activePill === 'watched')}
              >
                <span>
                  {filters.watchedState === 'WATCHED'
                    ? 'Já assistidos'
                    : filters.watchedState === 'UNWATCHED'
                      ? 'Não assistidos'
                      : 'Assistidos'}
                </span>
                <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
              </button>
            ) : null}

            {/* 13. Classificação BR */}
            <button
              type="button"
              aria-expanded={activePill === 'brAge'}
              onClick={() => setActivePill((p) => (p === 'brAge' ? null : 'brAge'))}
              className={pillClass(filters.maxBrAge !== '', activePill === 'brAge')}
            >
              <span>
                {filters.maxBrAge !== ''
                  ? `Até ${formatBrAgeLabel(Number(filters.maxBrAge))}`
                  : 'Classificação BR'}
              </span>
              <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
            </button>
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[var(--bg)] to-transparent"
              />
            </div>
            <button
              type="button"
              aria-label="Rolar filtros para a direita"
              onClick={() => filterPillsScrollRef.current?.scrollBy({ left: 240, behavior: 'smooth' })}
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] shadow-sm transition-colors hover:border-[var(--primary)]/60 hover:text-[var(--text)] sm:inline-flex"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Contextual Popover / Tray for Active Pill (rendered outside overflow-x-auto to avoid clipping) */}
          {activePill ? (
            <div
              role="region"
              aria-label="Opções do filtro selecionado"
              className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4 shadow-[var(--shadow-card)]"
            >
              <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--text)]">
                  {activePill === 'genres'
                    ? 'Selecionar gêneros'
                    : activePill === 'studio'
                      ? 'Estúdios e produtoras'
                      : activePill === 'network'
                        ? 'Redes e emissoras (Séries)'
                        : activePill === 'seriesStatus'
                          ? 'Status da série'
                          : activePill === 'seriesType'
                            ? 'Tipo de série'
                            : activePill === 'movieStatus'
                              ? 'Status do filme'
                              : activePill === 'providers'
                                ? 'Plataformas de streaming (Brasil)'
                                : activePill === 'availability'
                                  ? 'Tipo de disponibilidade'
                                  : activePill === 'rating'
                                    ? 'Faixa de avaliação (TMDB / IMDb)'
                                    : activePill === 'release'
                                      ? 'Data de lançamento e anos'
                                      : activePill === 'runtime'
                                        ? 'Duração em minutos'
                                        : activePill === 'language'
                                          ? 'Idioma original'
                                          : activePill === 'watched'
                                            ? 'Estado na sua biblioteca'
                                            : 'Classificação indicativa (BR)'}
                </p>
                <button
                  type="button"
                  aria-label="Fechar painel do filtro"
                  onClick={() => setActivePill(null)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              {activePill === 'genres' ? (
                <div className="space-y-3">
                  {genres.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">Nenhum gênero disponível.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {genres.map((genre) => {
                        const selected = filters.genreIds.includes(genre.id);
                        return (
                          <button
                            key={genre.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() =>
                              applyFilterUpdate((prev) => ({
                                ...prev,
                                genreIds: prev.genreIds.includes(genre.id)
                                  ? prev.genreIds.filter((id) => id !== genre.id)
                                  : [...prev.genreIds, genre.id],
                              }))
                            }
                            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                              selected
                                ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            {genre.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : null}

              {activePill === 'studio' ? (
                <div className="flex flex-wrap gap-1.5">
                  {CURATED_STUDIOS.map((studio) => {
                    const selected = filters.studioId === String(studio.id);
                    return (
                      <button
                        key={studio.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          applyFilterUpdate((prev) => ({
                            ...prev,
                            studioId: prev.studioId === String(studio.id) ? '' : String(studio.id),
                          }));
                          setActivePill(null);
                        }}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {studio.name}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {activePill === 'network' ? (
                <div className="flex flex-wrap gap-1.5">
                  {CURATED_NETWORKS.map((net) => {
                    const selected = filters.networkId === String(net.id);
                    return (
                      <button
                        key={net.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          applyFilterUpdate((prev) => ({
                            ...prev,
                            networkId: prev.networkId === String(net.id) ? '' : String(net.id),
                          }));
                          setActivePill(null);
                        }}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {net.name}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {activePill === 'seriesStatus' ? (
                <div className="flex flex-wrap gap-1.5">
                  {SERIES_STATUS_OPTIONS.map((opt) => {
                    const selected = filters.status === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          applyFilterUpdate((prev) => ({
                            ...prev,
                            status: prev.status === opt.value ? '' : opt.value,
                          }));
                          setActivePill(null);
                        }}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {activePill === 'seriesType' ? (
                <div className="flex flex-wrap gap-1.5">
                  {SERIES_TYPE_OPTIONS.map((opt) => {
                    const selected = filters.seriesType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          applyFilterUpdate((prev) => ({
                            ...prev,
                            seriesType: prev.seriesType === opt.value ? '' : opt.value,
                          }));
                          setActivePill(null);
                        }}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {activePill === 'movieStatus' ? (
                <div className="flex flex-wrap gap-1.5">
                  {MOVIE_STATUS_OPTIONS.map((opt) => {
                    const selected = filters.status === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          applyFilterUpdate((prev) => ({
                            ...prev,
                            status: prev.status === opt.value ? '' : opt.value,
                          }));
                          setActivePill(null);
                        }}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {activePill === 'providers' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      type="search"
                      value={providerSearchQuery}
                      onChange={(e) => setProviderSearchQuery(e.target.value)}
                      placeholder="Buscar plataforma de streaming..."
                      aria-label="Buscar plataforma de streaming"
                      className="h-9 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none sm:max-w-xs"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      {myProviderIds.length > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            applyFilterUpdate((prev) => ({
                              ...prev,
                              providerIds: myProviderIds,
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--primary)]/40 bg-[var(--primary-tint)] px-3 py-1 text-[11px] font-semibold text-[var(--primary)]"
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                          Meus streamings ({myProviderIds.length})
                        </button>
                      ) : null}
                      {filters.providerIds.length > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            applyFilterUpdate((prev) => ({ ...prev, providerIds: [] }))
                          }
                          className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                        >
                          Limpar seleção
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex max-h-56 flex-wrap gap-1.5 overflow-y-auto pr-1">
                    {filteredProvidersForPopover.map((provider) => {
                      const selected = filters.providerIds.includes(provider.id);
                      const logoUrl = getProviderLogoUrl(provider.logoPath);
                      return (
                        <button
                          key={provider.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            applyFilterUpdate((prev) => ({
                              ...prev,
                              providerIds: prev.providerIds.includes(provider.id)
                                ? prev.providerIds.filter((id) => id !== provider.id)
                                : [...prev.providerIds, provider.id],
                            }))
                          }
                          className={`inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            selected
                              ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--text)]'
                              : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {logoUrl ? (
                            <img
                              src={logoUrl}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className="h-4 w-4 shrink-0 rounded-full object-cover"
                            />
                          ) : null}
                          <span>{provider.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {activePill === 'availability' ? (
                <div className="flex flex-wrap gap-1.5">
                  {AVAILABILITY_OPTIONS.map((opt) => {
                    const selected = filters.availabilityKinds.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          applyFilterUpdate((prev) => ({
                            ...prev,
                            availabilityKinds: prev.availabilityKinds.includes(opt.value)
                              ? prev.availabilityKinds.filter((k) => k !== opt.value)
                              : [...prev.availabilityKinds, opt.value],
                          }))
                        }
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {activePill === 'rating' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {(['6', '7', '8'] as const).map((preset) => {
                      const active = filters.minTmdbRating === preset && !filters.maxTmdbRating;
                      return (
                        <button
                          key={preset}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            applyFilterUpdate((prev) => ({
                              ...prev,
                              minTmdbRating: active ? '' : preset,
                              maxTmdbRating: '',
                            }))
                          }
                          className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                              : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          TMDB {preset}+
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Input
                      label="TMDB mínimo"
                      name="minTmdbRating"
                      type="number"
                      step="0.5"
                      min="0"
                      max="10"
                      placeholder="0 a 10"
                      value={ratingDraft.minTmdbRating}
                      onChange={(e) =>
                        setRatingDraft((prev) => ({ ...prev, minTmdbRating: e.target.value }))
                      }
                    />
                    <Input
                      label="TMDB máximo"
                      name="maxTmdbRating"
                      type="number"
                      step="0.5"
                      min="0"
                      max="10"
                      placeholder="0 a 10"
                      value={ratingDraft.maxTmdbRating}
                      onChange={(e) =>
                        setRatingDraft((prev) => ({ ...prev, maxTmdbRating: e.target.value }))
                      }
                    />
                    <Input
                      label="IMDb mínimo"
                      name="minImdbRating"
                      type="number"
                      step="0.5"
                      min="0"
                      max="10"
                      placeholder="0 a 10"
                      value={ratingDraft.minImdbRating}
                      onChange={(e) =>
                        setRatingDraft((prev) => ({ ...prev, minImdbRating: e.target.value }))
                      }
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button
                      className="h-8 px-3 text-xs"
                      onClick={() => {
                        applyFilterUpdate((prev) => ({
                          ...prev,
                          minTmdbRating: ratingDraft.minTmdbRating,
                          maxTmdbRating: ratingDraft.maxTmdbRating,
                          minImdbRating: ratingDraft.minImdbRating,
                        }));
                        setActivePill(null);
                      }}
                    >
                      Aplicar faixa
                    </Button>
                  </div>
                </div>
              ) : null}

              {activePill === 'release' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const today = new Date();
                        const ago = new Date();
                        ago.setDate(today.getDate() - 30);
                        applyFilterUpdate((prev) => ({
                          ...prev,
                          yearFrom: '',
                          yearTo: '',
                          releaseDateFrom: formatIsoDateLocal(ago),
                          releaseDateTo: formatIsoDateLocal(today),
                        }));
                        setActivePill(null);
                      }}
                      className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
                    >
                      Últimos 30 dias
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        applyFilterUpdate((prev) => ({
                          ...prev,
                          yearFrom: String(currentYear),
                          yearTo: String(currentYear),
                          releaseDateFrom: '',
                          releaseDateTo: '',
                        }));
                        setActivePill(null);
                      }}
                      className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
                    >
                      Este ano ({currentYear})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        applyFilterUpdate((prev) => ({
                          ...prev,
                          yearFrom: '2020',
                          yearTo: '2029',
                          releaseDateFrom: '',
                          releaseDateTo: '',
                        }));
                        setActivePill(null);
                      }}
                      className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
                    >
                      Anos 2020
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        applyFilterUpdate((prev) => ({
                          ...prev,
                          yearFrom: '2010',
                          yearTo: '2019',
                          releaseDateFrom: '',
                          releaseDateTo: '',
                        }));
                        setActivePill(null);
                      }}
                      className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
                    >
                      Anos 2010
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        applyFilterUpdate((prev) => ({
                          ...prev,
                          yearFrom: '',
                          yearTo: '1999',
                          releaseDateFrom: '',
                          releaseDateTo: '',
                        }));
                        setActivePill(null);
                      }}
                      className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
                    >
                      Clássicos (&lt; 2000)
                    </button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <Input
                      label="Ano inicial"
                      name="yearFrom"
                      type="number"
                      placeholder="Ex.: 1995"
                      value={releaseDraft.yearFrom}
                      onChange={(e) =>
                        setReleaseDraft((prev) => ({ ...prev, yearFrom: e.target.value }))
                      }
                    />
                    <Input
                      label="Ano final"
                      name="yearTo"
                      type="number"
                      placeholder="Ex.: 2026"
                      value={releaseDraft.yearTo}
                      onChange={(e) =>
                        setReleaseDraft((prev) => ({ ...prev, yearTo: e.target.value }))
                      }
                    />
                    <Input
                      label="Data inicial"
                      name="releaseDateFrom"
                      type="date"
                      value={releaseDraft.releaseDateFrom}
                      onChange={(e) =>
                        setReleaseDraft((prev) => ({ ...prev, releaseDateFrom: e.target.value }))
                      }
                    />
                    <Input
                      label="Data final"
                      name="releaseDateTo"
                      type="date"
                      value={releaseDraft.releaseDateTo}
                      onChange={(e) =>
                        setReleaseDraft((prev) => ({ ...prev, releaseDateTo: e.target.value }))
                      }
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button
                      className="h-8 px-3 text-xs"
                      onClick={() => {
                        applyFilterUpdate((prev) => ({
                          ...prev,
                          yearFrom: releaseDraft.yearFrom,
                          yearTo: releaseDraft.yearTo,
                          releaseDateFrom: releaseDraft.releaseDateFrom,
                          releaseDateTo: releaseDraft.releaseDateTo,
                        }));
                        setActivePill(null);
                      }}
                    >
                      Aplicar datas
                    </Button>
                  </div>
                </div>
              ) : null}

              {activePill === 'runtime' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        applyFilterUpdate((prev) => ({
                          ...prev,
                          minRuntime: '',
                          maxRuntime: '89',
                        }));
                        setActivePill(null);
                      }}
                      className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      Curto (&lt; 90m)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        applyFilterUpdate((prev) => ({
                          ...prev,
                          minRuntime: '90',
                          maxRuntime: '120',
                        }));
                        setActivePill(null);
                      }}
                      className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      Médio (90–120m)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        applyFilterUpdate((prev) => ({
                          ...prev,
                          minRuntime: '121',
                          maxRuntime: '',
                        }));
                        setActivePill(null);
                      }}
                      className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      Longo (&gt; 120m)
                    </button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      label="Duração mínima (min)"
                      name="minRuntime"
                      type="number"
                      min="0"
                      max="600"
                      placeholder="Ex.: 90"
                      value={runtimeDraft.minRuntime}
                      onChange={(e) =>
                        setRuntimeDraft((prev) => ({ ...prev, minRuntime: e.target.value }))
                      }
                    />
                    <Input
                      label="Duração máxima (min)"
                      name="maxRuntime"
                      type="number"
                      min="0"
                      max="600"
                      placeholder="Ex.: 150"
                      value={runtimeDraft.maxRuntime}
                      onChange={(e) =>
                        setRuntimeDraft((prev) => ({ ...prev, maxRuntime: e.target.value }))
                      }
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button
                      className="h-8 px-3 text-xs"
                      onClick={() => {
                        applyFilterUpdate((prev) => ({
                          ...prev,
                          minRuntime: runtimeDraft.minRuntime,
                          maxRuntime: runtimeDraft.maxRuntime,
                        }));
                        setActivePill(null);
                      }}
                    >
                      Aplicar duração
                    </Button>
                  </div>
                </div>
              ) : null}

              {activePill === 'language' ? (
                <div className="space-y-3">
                  <input
                    type="search"
                    value={languageSearchQuery}
                    onChange={(e) => setLanguageSearchQuery(e.target.value)}
                    placeholder="Buscar idioma..."
                    aria-label="Buscar idioma original"
                    className="h-9 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none sm:max-w-xs"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {filteredLanguagesForPopover.map((lang) => {
                      const selected = filters.language === lang.code;
                      return (
                        <button
                          key={lang.code}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            applyFilterUpdate((prev) => ({
                              ...prev,
                              language: prev.language === lang.code ? '' : lang.code,
                            }));
                            setActivePill(null);
                          }}
                          className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                            selected
                              ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                              : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {lang.label} ({lang.code})
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {activePill === 'watched' && isAuthenticated ? (
                <div className="flex flex-wrap gap-1.5">
                  {WATCHED_STATE_OPTIONS.map((opt) => {
                    const selected = filters.watchedState === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          applyFilterUpdate((prev) => ({
                            ...prev,
                            watchedState: opt.value,
                          }));
                          setActivePill(null);
                        }}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {activePill === 'brAge' ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-pressed={filters.maxBrAge === ''}
                    onClick={() => {
                      applyFilterUpdate((prev) => ({ ...prev, maxBrAge: '' }));
                      setActivePill(null);
                    }}
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                      filters.maxBrAge === ''
                        ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                        : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    Sem limite
                  </button>
                  {BR_AGE_SCALE.map((age) => {
                    const selected = filters.maxBrAge === String(age);
                    return (
                      <button
                        key={age}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          applyFilterUpdate((prev) => ({
                            ...prev,
                            maxBrAge: prev.maxBrAge === String(age) ? '' : String(age),
                          }));
                          setActivePill(null);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--text)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        <BrAgeBadge age={age} />
                        <span>{age === 0 ? 'Livre' : `Até ${age}`}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Active filter chips + Clear filters */}
          {activeFilterChips.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {activeFilterChips.map((chip) => (
                <span
                  key={chip.key}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--primary)]/35 bg-[var(--primary-tint)] pl-2.5 pr-1.5 py-1 text-[11px] font-medium text-[var(--text)]"
                >
                  <span>{chip.label}</span>
                  <button
                    type="button"
                    aria-label={`Remover filtro ${chip.label}`}
                    onClick={chip.onRemove}
                    className="rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text)]"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={handleResetFilters}
                className="ml-1 text-[11px] font-semibold text-[var(--primary)] hover:underline"
              >
                Limpar filtros
              </button>
            </div>
          ) : null}
        </div>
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
              {(() => {
                const sortedHistory = [...history].sort(
                  (a, b) => new Date(b.searchedAt).getTime() - new Date(a.searchedAt).getTime(),
                );
                const visibleHistory = showAllHistory
                  ? sortedHistory
                  : sortedHistory.slice(0, 3);
                return (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-2">
                      {visibleHistory.map((entry) => (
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
                    {sortedHistory.length > 3 ? (
                      <button
                        type="button"
                        aria-expanded={showAllHistory}
                        onClick={() => setShowAllHistory((prev) => !prev)}
                        className="text-xs font-semibold text-[var(--primary)] hover:underline"
                      >
                        {showAllHistory
                          ? 'Ver menos'
                          : `Ver mais (${sortedHistory.length - 3})`}
                      </button>
                    ) : null}
                  </div>
                );
              })()}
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
                  onClick={() => handleOpenPerson(person.id, person.name)}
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

      {/* Results Header: Count + Sort selector + Direction toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
          <span className="font-medium text-[var(--text)]">
            {loading
              ? 'Buscando títulos...'
              : `${total} ${total === 1 ? 'resultado' : 'resultados'}`}
          </span>
          {total > limit ? (
            <span>
              · Página {page} de {totalPages}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="search-sort" className="text-xs text-[var(--text-muted)]">
            Ordenar por:
          </label>
          <select
            id="search-sort"
            value={filters.sort}
            onChange={(event) => {
              const nextSort = event.target.value as SearchSort;
              const nextDir: SortOrder = nextSort === 'title' ? 'asc' : 'desc';
              applyFilterUpdate((prev) => ({
                ...prev,
                sort: nextSort,
                sortDir: nextDir,
              }));
            }}
            className="h-9 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label={
              filters.sortDir === 'asc'
                ? 'Direção crescente (alternar para decrescente)'
                : 'Direção decrescente (alternar para crescente)'
            }
            title={filters.sortDir === 'asc' ? 'Crescente (↑)' : 'Decrescente (↓)'}
            onClick={() =>
              applyFilterUpdate((prev) => ({
                ...prev,
                sortDir: prev.sortDir === 'asc' ? 'desc' : 'asc',
              }))
            }
            className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/60 hover:text-[var(--primary)]"
          >
            {filters.sortDir === 'asc' ? (
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Results Grid / List */}
      {loading ? (
        <div
          aria-busy="true"
          aria-label="Carregando resultados da busca"
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
        >
          {Array.from({ length: 10 }).map((_, idx) => (
            <div
              key={`search-skel-${idx}`}
              className="aspect-[2/3] animate-pulse rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)]"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card className="space-y-3 py-12 text-center">
          <p className="text-base font-semibold text-[var(--text)]">
            Nenhum título encontrado para os critérios selecionados.
          </p>
          <p className="text-sm text-[var(--text-muted)]">
            Tente simplificar a busca ou remover alguns filtros ativos.
          </p>
          <div>
            <Button variant="secondary" onClick={() => handleResetFilters(true)}>
              Limpar filtros
            </Button>
          </div>
        </Card>
      ) : viewMode === 'GRID' ? (
        <div className="cm-density-grid grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex flex-col overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)] shadow-[var(--shadow-card)]"
            >
              <div className="relative">
                <PosterCard
                  item={item}
                  showSubtitle={false}
                  onQuickActions={setQuickActionItem}
                />
                <div className="pointer-events-none absolute bottom-2 left-2">
                  <Badge className="border-white/15 bg-[#0b101b]/75 text-white">
                    {item.type === 'MOVIE' ? (
                      <Film className="mr-1 h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Tv className="mr-1 h-3 w-3" aria-hidden="true" />
                    )}
                    {item.type === 'MOVIE' ? 'Filme' : 'Série'}
                  </Badge>
                </div>
                {item.effectiveBrAge !== null && item.effectiveBrAge !== undefined ? (
                  <div className="pointer-events-none absolute top-10 right-2">
                    <BrAgeBadge age={item.effectiveBrAge} />
                  </div>
                ) : null}
              </div>

              <div className="flex flex-1 flex-col justify-between gap-2 p-3">
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-1.5">
                    <Link
                      href={`/conteudo/${item.id}`}
                      className="line-clamp-2 text-[13px] font-semibold leading-snug text-[var(--text)] hover:text-[var(--primary)]"
                    >
                      {item.title}
                    </Link>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                    {item.releaseYear ? <span>{item.releaseYear}</span> : null}
                    {item.tmdbRating !== null ? (
                      <span className="inline-flex items-center gap-0.5 text-[var(--primary)]">
                        <Star className="h-3 w-3 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
                        {item.tmdbRating.toFixed(1)}
                      </span>
                    ) : null}
                    {item.imdbRating !== null ? (
                      <span>IMDb {item.imdbRating.toFixed(1)}</span>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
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
                  loading="lazy"
                  decoding="async"
                  className="h-28 w-20 rounded-[6px] border border-[var(--border)] object-cover"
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
                  {item.userState?.isWatched ? (
                    <Badge variant="success">Assistido</Badge>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                  {item.releaseYear ? <span>{item.releaseYear}</span> : null}
                  {item.tmdbRating !== null ? (
                    <span className="inline-flex items-center gap-1 text-[var(--primary)]">
                      <Star className="h-3 w-3 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
                      TMDB {item.tmdbRating.toFixed(1)}
                    </span>
                  ) : null}
                  {item.imdbRating !== null ? <span>IMDb {item.imdbRating.toFixed(1)}</span> : null}
                </div>
                {item.overview ? (
                  <p className="line-clamp-2 text-xs text-[var(--text-muted)]">{item.overview}</p>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  aria-label={`Mais opções para ${item.title}`}
                  onClick={() => setQuickActionItem(item)}
                  className="inline-flex h-9 w-9 touch-manipulation items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:border-[var(--primary)]/60 hover:text-[var(--text)]"
                >
                  <MoreVertical className="h-4 w-4" aria-hidden="true" />
                </button>
                <Link
                  href={`/conteudo/${item.id}`}
                  className="inline-flex items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-xs font-medium text-[var(--text)] hover:border-[var(--primary)]/60"
                >
                  Abrir título
                </Link>
              </div>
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
            onClick={() => {
              window.scrollTo({ top: 0, behavior: 'smooth' });
              void executeSearch({ nextPage: page - 1, saveHistory: false });
            }}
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
            onClick={() => {
              window.scrollTo({ top: 0, behavior: 'smooth' });
              void executeSearch({ nextPage: page + 1, saveHistory: false });
            }}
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
      {selectedPerson ? (
        <PersonProfileModal
          personId={selectedPerson.id}
          initialName={selectedPerson.name}
          onClose={() => setSelectedPerson(null)}
        />
      ) : null}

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
                        className="flex items-center gap-3 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] p-2.5 transition-colors hover:border-[var(--primary)]/60"
                      >
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--bg-muted)] text-xs font-bold text-[var(--primary)]">
                          {releaseOrder ?? index + 1}
                        </span>
                        <img
                          src={getTmdbPosterUrl(card.posterPath, 'w342')}
                          alt=""
                          loading="lazy"
                          decoding="async"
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
                              <span className="inline-flex items-center gap-1 text-[var(--primary)]">
                                <Star className="h-3 w-3 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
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

      <QuickActionsSheet
        open={Boolean(quickActionItem)}
        onClose={() => setQuickActionItem(null)}
        item={quickActionItem}
        isAuthenticated={isAuthenticated}
        onItemUpdated={(updated) => {
          setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
        }}
        onHidden={(hiddenId) => {
          setItems((prev) => prev.filter((it) => it.id !== hiddenId));
        }}
      />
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
