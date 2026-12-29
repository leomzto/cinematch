'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, BarChart3, Bookmark, Calendar, ChevronRight, Clock, Dices, Film, FolderHeart, History, LogOut, Popcorn, ThumbsDown, ThumbsUp, Tv, User, Users } from 'lucide-react';
import {
  apiRequest,
  createCoopRoom,
  getCollectionDetail,
  getCollections,
  getCoopRoom,
  getCoopRooms,
  getLibrary,
  getStatsOverview,
  getUpcomingSeriesEpisodes,
  joinCoopRoom,
  startCoopRound,
  voteCoopRound,
} from '@/lib/api';
import type { CinestreamCatalogItem } from '@/lib/cinestream-api';
import type { CollectionDetailDto, CollectionSummaryDto, CoopRoomDetailDto, CoopRoomSummaryDto, StatsOverviewDto, UpcomingEpisodeDto } from '@/lib/types';
import { MediaCard } from './MediaCard';
import {
  isItemInWatchlist,
  resolveUserBadge,
  tmdbImageUrl,
  type TVCatalogRailItem,
  type TVUserBadgesMap,
} from './tv-types';

export type TVProfileSubPage =
  | 'hub'
  | 'watchlist'
  | 'continue'
  | 'library'
  | 'collections'
  | 'history'
  | 'coop'
  | 'stats';

interface TVProfileViewProps {
  userName?: string | null;
  userEmail?: string | null;
  userAvatarUrl?: string | null;
  watchlistItems: CinestreamCatalogItem[];
  continueItems?: TVCatalogRailItem[];
  onRemoveContinueItem?: (item: TVCatalogRailItem) => void;
  onOpenActions?: (item: TVCatalogRailItem, triggerEl?: HTMLElement | null) => void;
  userBadges?: TVUserBadgesMap;
  isLightTheme?: boolean;
  subPage?: TVProfileSubPage;
  onSubPageChange?: (next: TVProfileSubPage) => void;
  onSelectItem: (item: CinestreamCatalogItem) => void;
  onSignOut: () => void;
}

interface LibrarySummaryResponse {
  counts?: {
    watched?: number;
    wishlist?: number;
    favorites?: number;
    rated?: number;
  };
  watchedCount?: number;
  wishlistCount?: number;
  ratedCount?: number;
  favoritesCount?: number;
  recentMovies?: CinestreamCatalogItem[];
  recentSeries?: CinestreamCatalogItem[];
}

interface LibraryListResponse {
  items?: Array<unknown>;
}

function toCatalogItems(res: LibraryListResponse): CinestreamCatalogItem[] {
  return (res.items ?? [])
    .map((row) => {
      const r = row as { id?: unknown; content?: CinestreamCatalogItem } | null;
      return typeof r?.id === 'number' ? (row as CinestreamCatalogItem) : r?.content;
    })
    .filter((x): x is CinestreamCatalogItem => Boolean(x && x.id));
}

function cardDtoToCatalogItem(c: {
  id: number;
  tmdbId: number;
  type: 'MOVIE' | 'SERIES';
  title: string;
  originalTitle: string;
  overview?: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  releaseYear: number | null;
  tmdbRating?: number | null;
  imdbRating?: number | null;
  effectiveBrAge?: number | null;
}): CinestreamCatalogItem {
  return {
    id: c.id,
    tmdbId: c.tmdbId,
    type: c.type,
    title: c.title,
    originalTitle: c.originalTitle,
    overview: c.overview ?? null,
    releaseYear: c.releaseYear,
    releaseDate: null,
    runtimeMinutes: null,
    posterPath: c.posterPath,
    backdropPath: c.backdropPath,
    tmdbRating: c.tmdbRating ?? null,
    imdbRating: c.imdbRating ?? null,
    effectiveBrAge: c.effectiveBrAge ?? null,
    genres: [],
    hasDirectPlayback: false,
    hasPtBrSubtitles: false,
    hasPtBrAudio: false,
    officialLinksCount: 0,
  };
}

export function TVProfileView({
  userName,
  userEmail,
  userAvatarUrl,
  watchlistItems,
  continueItems = [],
  onRemoveContinueItem,
  onOpenActions,
  userBadges,
  isLightTheme = false,
  subPage: controlledSubPage,
  onSubPageChange,
  onSelectItem,
  onSignOut,
}: TVProfileViewProps) {
  const [internalSubPage, setInternalSubPage] = useState<TVProfileSubPage>('hub');
  const activeSubPage = controlledSubPage ?? internalSubPage;

  const setSubPage = (next: TVProfileSubPage) => {
    setInternalSubPage(next);
    onSubPageChange?.(next);
  };

  const [summary, setSummary] = useState<LibrarySummaryResponse | null>(null);
  const [library, setLibrary] = useState<CinestreamCatalogItem[] | null>(null);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [collections, setCollections] = useState<CollectionSummaryDto[] | null>(null);
  const [loadingCollections, setLoadingCollections] = useState(false);
  const [collectionsError, setCollectionsError] = useState<string | null>(null);
  const [selectedCollection, setSelectedCollection] = useState<CollectionDetailDto | null>(null);
  const [loadingCollectionDetail, setLoadingCollectionDetail] = useState(false);
  const [watchlistTab, setWatchlistTab] = useState<'ALL' | 'MOVIE' | 'SERIES'>('ALL');
  const [drawModalOpen, setDrawModalOpen] = useState(false);
  const [drawTypeFilter, setDrawTypeFilter] = useState<'ALL' | 'MOVIE' | 'SERIES'>('ALL');
  const [drawMaxBrAge, setDrawMaxBrAge] = useState<'ALL' | '12' | '16'>('ALL');
  const [drawFeedback, setDrawFeedback] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<CinestreamCatalogItem[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [coopRooms, setCoopRooms] = useState<CoopRoomSummaryDto[]>([]);
  const [coopCodeInput, setCoopCodeInput] = useState('');
  const [coopImeUnlocked, setCoopImeUnlocked] = useState(false);
  const [activeCoopRoom, setActiveCoopRoom] = useState<CoopRoomDetailDto | null>(null);
  const [coopLoading, setCoopLoading] = useState(false);
  const [coopError, setCoopError] = useState<string | null>(null);
  const [coopNotice, setCoopNotice] = useState<string | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [statsOverview, setStatsOverview] = useState<StatsOverviewDto | null>(null);
  const [upcomingEpisodes, setUpcomingEpisodes] = useState<UpcomingEpisodeDto[]>([]);
  const [loadingStats, setLoadingStats] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const statsFetchedRef = useRef(false);
  const libraryFetchedRef = useRef(false);
  const historyFetchedRef = useRef(false);
  const logoutTriggerRef = useRef<HTMLElement | null>(null);
  const drawTriggerRef = useRef<HTMLElement | null>(null);
  const lastCollectionBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastHubShortcutRef = useRef<HTMLButtonElement | null>(null);
  const prevSubPageRef = useRef<TVProfileSubPage>(activeSubPage);

  const loadSummary = useCallback(() => {
    setProfileError(null);
    apiRequest<LibrarySummaryResponse>('/library/summary')
      .then((res) => setSummary(res))
      .catch(() => setProfileError('Não foi possível carregar o resumo do perfil.'));
  }, []);

  // Carrega apenas o resumo leve ao entrar no Meu Perfil (sem empilhar listas pesadas)
  useEffect(() => {
    loadSummary();
  }, [loadSummary, userEmail, userName]);

  useEffect(() => {
    libraryFetchedRef.current = false;
    historyFetchedRef.current = false;
    setCollections(null);
    setLibrary(null);
    setSelectedCollection(null);
    setCollectionsError(null);
    setHistoryItems([]);
    setHistoryPage(1);
    setHistoryTotal(0);
    setActiveCoopRoom(null);
    setCoopRooms([]);
    setCoopError(null);
  }, [userEmail, userName]);

  useEffect(() => {
    const wasSubPage = prevSubPageRef.current !== 'hub';
    prevSubPageRef.current = activeSubPage;
    if (activeSubPage === 'hub' && wasSubPage) {
      const t = setTimeout(() => {
        if (lastHubShortcutRef.current && document.body.contains(lastHubShortcutRef.current)) {
          lastHubShortcutRef.current.focus({ preventScroll: true });
        }
      }, 30);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [activeSubPage]);

  const loadCollections = useCallback(() => {
    setLoadingCollections(true);
    setCollectionsError(null);
    getCollections({ includeDeleted: false })
      .then((res) => setCollections(Array.isArray(res) ? res : []))
      .catch(() => setCollectionsError('Não foi possível carregar suas coleções.'))
      .finally(() => setLoadingCollections(false));
  }, []);

  useEffect(() => {
    if (activeSubPage !== 'collections' || collections !== null) return;
    loadCollections();
  }, [activeSubPage, collections, loadCollections]);

  // Carrega a Biblioteca apenas sob demanda ao abrir a página dedicada (com paginação >100)
  useEffect(() => {
    if (activeSubPage !== 'library' || libraryFetchedRef.current) return;
    libraryFetchedRef.current = true;
    setLoadingLibrary(true);
    const fetchAllTab = async (tab: 'WATCHED' | 'RATED') => {
      const items: CinestreamCatalogItem[] = [];
      for (let p = 1; p <= 5; p += 1) {
        const res = await apiRequest<LibraryListResponse>(`/library?tab=${tab}&type=ALL&limit=100&page=${p}`);
        const mapped = toCatalogItems(res);
        items.push(...mapped);
        if (mapped.length < 100) break;
      }
      return items;
    };
    Promise.allSettled([fetchAllTab('WATCHED'), fetchAllTab('RATED')])
      .then((results) => {
        const merged: CinestreamCatalogItem[] = [];
        const seen = new Set<number>();
        let anySucceeded = false;
        for (const r of results) {
          if (r.status !== 'fulfilled') continue;
          anySucceeded = true;
          for (const it of r.value) {
            if (seen.has(it.id)) continue;
            seen.add(it.id);
            merged.push(it);
          }
        }
        if (!anySucceeded) {
          setProfileError('Não foi possível carregar sua biblioteca.');
        }
        setLibrary(merged);
      })
      .finally(() => setLoadingLibrary(false));
  }, [activeSubPage]);

  const loadHistoryPage = useCallback(async (pageNum: number, append: boolean) => {
    setLoadingHistory(true);
    try {
      const res = await getLibrary({ tab: 'watched', page: pageNum, limit: 30 });
      const mapped = (res.items ?? []).map((row) => cardDtoToCatalogItem(row.content));
      setHistoryTotal(res.total ?? mapped.length);
      setHistoryPage(pageNum);
      setHistoryItems((prev) => (append ? [...prev, ...mapped] : mapped));
    } catch {
      setProfileError('Não foi possível carregar seu histórico.');
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (activeSubPage === 'history' && !historyFetchedRef.current && !loadingHistory) {
      historyFetchedRef.current = true;
      void loadHistoryPage(1, false);
    }
  }, [activeSubPage, loadHistoryPage, loadingHistory]);

  useEffect(() => {
    if (activeSubPage !== 'coop') return;
    setCoopError(null);
    void getCoopRooms()
      .then((rooms) => setCoopRooms(Array.isArray(rooms) ? rooms : []))
      .catch(() => setCoopRooms([]));
  }, [activeSubPage]);

  useEffect(() => {
    if (activeSubPage !== 'coop' || !activeCoopRoom?.code) return undefined;
    const roomCode = activeCoopRoom.code;
    let inFlight = false;
    const interval = window.setInterval(() => {
      if ((typeof document !== 'undefined' && document.hidden) || inFlight) return;
      inFlight = true;
      void getCoopRoom(roomCode)
        .then((fresh) => setActiveCoopRoom(fresh))
        .catch(() => {})
        .then(() => {
          inFlight = false;
        });
    }, 4000);
    return () => window.clearInterval(interval);
  }, [activeSubPage, activeCoopRoom?.code]);

  useEffect(() => {
    if (!drawModalOpen) {
      if (drawTriggerRef.current && document.body.contains(drawTriggerRef.current)) {
        drawTriggerRef.current.focus();
        drawTriggerRef.current = null;
      }
      return undefined;
    }
    const onKey = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      if (
        e.key === 'Escape' ||
        e.key === 'Backspace' ||
        e.key === 'GoBack' ||
        code === 4 ||
        code === 10009 ||
        code === 461
      ) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setDrawModalOpen(false);
        return;
      }
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        code === 37 ||
        code === 38 ||
        code === 39 ||
        code === 40
      ) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const modalEl = document.querySelector('[data-tv-draw-modal="true"]');
        const btns = modalEl
          ? Array.from(modalEl.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
          : [];
        if (btns.length > 0) {
          const cur = btns.indexOf(document.activeElement as HTMLButtonElement);
          const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp' || code === 37 || code === 38;
          const next = cur < 0 ? 0 : (cur + (back ? -1 : 1) + btns.length) % btns.length;
          btns[next]?.focus();
        }
        return;
      }
      if (e.key === 'Enter' || e.key === 'DPadCenter' || code === 13 || code === 23) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const modalEl = document.querySelector('[data-tv-draw-modal="true"]');
        const btns = modalEl
          ? Array.from(modalEl.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
          : [];
        const activeBtn =
          document.activeElement instanceof HTMLButtonElement && btns.includes(document.activeElement)
            ? document.activeElement
            : btns[0];
        activeBtn?.click();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [drawModalOpen]);

  useEffect(() => {
    if (!selectedCollection) return undefined;
    const onBackFromCol = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack' || code === 4 || code === 10009 || code === 461) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setSelectedCollection(null);
        setTimeout(() => {
          if (lastCollectionBtnRef.current && document.body.contains(lastCollectionBtnRef.current)) {
            lastCollectionBtnRef.current.focus();
          }
        }, 30);
      }
    };
    window.addEventListener('keydown', onBackFromCol, true);
    return () => window.removeEventListener('keydown', onBackFromCol, true);
  }, [selectedCollection]);

  useEffect(() => {
    if (!confirmLogout) {
      if (logoutTriggerRef.current && document.body.contains(logoutTriggerRef.current)) {
        logoutTriggerRef.current.focus();
        logoutTriggerRef.current = null;
      }
      return undefined;
    }
    const onKey = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      if (
        e.key === 'Escape' ||
        e.key === 'Backspace' ||
        e.key === 'GoBack' ||
        code === 4 ||
        code === 10009 ||
        code === 461
      ) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setConfirmLogout(false);
        return;
      }
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'DPadCenter' || code === 13 || code === 23) {
        const active = document.activeElement as HTMLElement | null;
        if (active && active.closest('[data-tv-nav-row="profile-logout-actions"]')) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          active.click();
          return;
        }
      }
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        code === 37 ||
        code === 38 ||
        code === 39 ||
        code === 40
      ) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const btns = Array.from(
          document.querySelectorAll<HTMLButtonElement>('[data-tv-nav-row="profile-logout-actions"] button'),
        );
        if (btns.length > 0) {
          const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
          const delta =
            e.key === 'ArrowLeft' || e.key === 'ArrowUp' || code === 37 || code === 38 ? -1 : 1;
          const next = idx === -1 ? 0 : (idx + delta + btns.length) % btns.length;
          btns[next]?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [confirmLogout]);

  const watchedCount = summary?.counts?.watched ?? summary?.watchedCount;
  const wishlistCount = summary?.counts?.wishlist ?? summary?.wishlistCount ?? watchlistItems.length;
  const ratedCount = summary?.counts?.rated ?? summary?.ratedCount;
  const favoritesCount = summary?.counts?.favorites ?? summary?.favoritesCount;

  const libraryItems: CinestreamCatalogItem[] =
    library && library.length > 0
      ? library
      : [...(summary?.recentMovies ?? []), ...(summary?.recentSeries ?? [])].slice(0, 24);

  const filteredWatchlist = watchlistItems.filter((item) => {
    if (watchlistTab === 'ALL') return true;
    return item.type === watchlistTab;
  });

  const cardSurface = isLightTheme
    ? 'border-slate-200 bg-white text-slate-900'
    : 'border-white/10 bg-white/5 text-white';

  // Subpáginas dedicadas (Watchlist | Continuar Assistindo | Biblioteca)
  if (activeSubPage !== 'hub') {
    const titleMap: Record<Exclude<TVProfileSubPage, 'hub'>, string> = {
      watchlist: 'Watchlist',
      continue: 'Continuar Assistindo',
      library: 'Biblioteca',
      collections: 'Minhas Coleções',
      history: 'Histórico de Assistidos',
      coop: 'Claquet Match (Coop)',
      stats: 'Estatísticas & Próximos Episódios',
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between">
          <div data-tv-nav-row="profile-sub-back" className="mb-3 flex items-center sm:mb-0">
            <button
              type="button"
              autoFocus
              onClick={() => setSubPage('hub')}
              className={`mr-3 inline-flex touch-manipulation items-center rounded-xl border px-4 py-2.5 text-sm font-bold transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                isLightTheme
                  ? 'border-slate-300 bg-white text-slate-900'
                  : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
              }`}
            >
              <ArrowLeft className="mr-2 h-4 w-4" />
              Voltar ao Perfil
            </button>
            <h1 className="text-xl sm:text-2xl font-black">{titleMap[activeSubPage]}</h1>
          </div>

          {activeSubPage === 'watchlist' && (
            <div data-tv-nav-row="profile-wl-tabs" data-tv-nav-wrap="true" role="tablist" aria-label="Filtrar watchlist" className="flex flex-wrap items-center">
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
                  aria-pressed={watchlistTab === tab.id}
                  onClick={() => setWatchlistTab(tab.id)}
                  className={`mr-2 last:mr-0 touch-manipulation rounded-full border px-4 py-2 text-sm font-bold transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    watchlistTab === tab.id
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
          )}
        </div>

        {activeSubPage === 'watchlist' &&
          (filteredWatchlist.length === 0 ? (
            <div className={`rounded-2xl border border-dashed p-8 text-center text-sm opacity-70 ${cardSurface}`}>
              Nenhum título na sua Watchlist para este filtro.
            </div>
          ) : (
            <div data-tv-nav-row="profile-wl-grid" data-tv-nav-wrap="true" className="flex flex-wrap">
              {filteredWatchlist.map((item) => (
                <div key={item.id} className="mr-3 mb-3 sm:mr-4 sm:mb-4">
                  <MediaCard
                    item={item}
                    inWatchlist
                    userBadge={resolveUserBadge(userBadges, item)}
                    isLightTheme={isLightTheme}
                    onSelect={onSelectItem}
                    onOpenActions={onOpenActions}
                  />
                </div>
              ))}
            </div>
          ))}

        {activeSubPage === 'continue' &&
          (continueItems.length === 0 ? (
            <div className={`rounded-2xl border border-dashed p-8 text-center text-sm opacity-70 ${cardSurface}`}>
              Nenhum título em andamento no momento.
            </div>
          ) : (
            <div data-tv-nav-row="profile-cw-grid" data-tv-nav-wrap="true" className="flex flex-wrap">
              {continueItems.map((item) => (
                <div key={`cw-${item.id}`} className="mr-3 mb-3 sm:mr-4 sm:mb-4">
                  <MediaCard
                    item={item}
                    variant="continue"
                    inWatchlist={isItemInWatchlist(item, watchlistItems, userBadges)}
                    userBadge={resolveUserBadge(userBadges, item)}
                    isLightTheme={isLightTheme}
                    onSelect={onSelectItem}
                    onOpenActions={onOpenActions}
                  />
                </div>
              ))}
            </div>
          ))}

        {activeSubPage === 'library' &&
          (loadingLibrary && libraryItems.length === 0 ? (
            <div className={`rounded-2xl border p-8 text-center text-sm opacity-75 ${cardSurface}`}>
              Carregando sua Biblioteca...
            </div>
          ) : libraryItems.length === 0 ? (
            <div className={`rounded-2xl border border-dashed p-8 text-center text-sm opacity-70 ${cardSurface}`}>
              Você ainda não assistiu ou avaliou títulos.
            </div>
          ) : (
            <div data-tv-nav-row="profile-library-grid" data-tv-nav-wrap="true" className="flex flex-wrap">
              {libraryItems.map((item) => {
                const badge = resolveUserBadge(userBadges, item);
                return (
                  <div key={`lib-${item.id}`} className="mr-3 mb-3 sm:mr-4 sm:mb-4">
                    <MediaCard
                      item={item}
                      inWatchlist={isItemInWatchlist(item, watchlistItems, userBadges)}
                      userBadge={badge}
                      isLightTheme={isLightTheme}
                      onSelect={onSelectItem}
                      onOpenActions={onOpenActions}
                    />
                  </div>
                );
              })}
            </div>
          ))}

        {activeSubPage === 'collections' &&
          (selectedCollection ? (
            <div className="space-y-4">
              <div data-tv-nav-row="profile-col-detail-back" className="flex items-center">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setSelectedCollection(null)}
                  className={`mr-3 inline-flex touch-manipulation items-center rounded-xl border px-4 py-2.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    isLightTheme
                      ? 'border-slate-300 bg-white text-slate-900'
                      : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                  }`}
                >
                  <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                  Voltar às Coleções
                </button>
                <span className="text-base font-extrabold">{selectedCollection.name}</span>
              </div>
              {selectedCollection.items.length === 0 ? (
                <div className={`rounded-2xl border border-dashed p-8 text-center text-sm opacity-70 ${cardSurface}`}>
                  Esta coleção ainda não possui títulos.
                </div>
              ) : (
                <div data-tv-nav-row="profile-col-items-grid" data-tv-nav-wrap="true" className="flex flex-wrap">
                  {selectedCollection.items.map((entry) => {
                    const catalogItem: CinestreamCatalogItem = {
                      id: entry.content.id,
                      tmdbId: entry.content.tmdbId,
                      type: entry.content.type === 'SERIES' ? 'SERIES' : 'MOVIE',
                      title: entry.content.title,
                      originalTitle: entry.content.originalTitle ?? entry.content.title,
                      overview: entry.content.overview ?? null,
                      releaseYear: entry.content.releaseYear ?? null,
                      releaseDate: entry.content.releaseDate ?? null,
                      runtimeMinutes: entry.content.runtimeMinutes ?? null,
                      posterPath: entry.content.posterPath ?? null,
                      backdropPath: entry.content.backdropPath ?? null,
                      tmdbRating: entry.content.tmdbRating ?? null,
                      imdbRating: entry.content.imdbRating ?? null,
                      effectiveBrAge: entry.content.effectiveBrAge ?? null,
                      genres: entry.content.genres ?? [],
                      hasDirectPlayback: false,
                      hasPtBrAudio: false,
                      hasPtBrSubtitles: false,
                      officialLinksCount: 0,
                    };
                    const badge = resolveUserBadge(userBadges, catalogItem);
                    return (
                      <div key={`col-item-${catalogItem.id}`} className="mr-3 mb-3 sm:mr-4 sm:mb-4">
                        <MediaCard
                          item={catalogItem}
                          inWatchlist={isItemInWatchlist(catalogItem, watchlistItems, userBadges)}
                          userBadge={badge}
                          isLightTheme={isLightTheme}
                          onSelect={onSelectItem}
                          onOpenActions={onOpenActions}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : loadingCollections || loadingCollectionDetail ? (
            <div className="py-12 text-center text-sm opacity-70">Carregando coleções...</div>
          ) : collectionsError ? (
            <div
              data-tv-nav-row="profile-col-error"
              className={`flex items-center justify-between rounded-2xl border border-rose-500/40 px-4 py-3 text-xs font-semibold ${
                isLightTheme ? 'bg-rose-500/10 text-rose-800' : 'bg-rose-500/15 text-rose-200'
              }`}
            >
              <span className="mr-3">{collectionsError}</span>
              <button
                type="button"
                onClick={loadCollections}
                className="shrink-0 rounded-lg bg-[#0064FF] px-3 py-1.5 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
              >
                Tentar novamente
              </button>
            </div>
          ) : !collections || collections.length === 0 ? (
            <div className={`rounded-2xl border border-dashed p-8 text-center text-sm opacity-70 ${cardSurface}`}>
              Você ainda não possui coleções criadas.
            </div>
          ) : (
            <div data-tv-nav-row="profile-collections-grid" data-tv-nav-wrap="true" className="flex flex-wrap -mx-1.5">
              {collections.map((col) => (
                <div
                  key={col.id}
                  className="w-full sm:w-1/2 lg:w-1/3 px-1.5 mb-3 box-border"
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      lastCollectionBtnRef.current = e.currentTarget;
                      setLoadingCollectionDetail(true);
                      getCollectionDetail(col.id)
                        .then((detail) => setSelectedCollection(detail))
                        .catch(() => setCollectionsError('Não foi possível abrir a coleção.'))
                        .finally(() => setLoadingCollectionDetail(false));
                    }}
                    className={`w-full text-left rounded-2xl border p-4 h-full flex flex-col justify-between transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${cardSurface}`}
                  >
                    <div className="w-full">
                      <div className="flex items-center justify-between">
                        <span className="mr-2 text-sm font-extrabold truncate">{col.name}</span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            isLightTheme ? 'bg-[#0064FF]/15 text-[#0050cc]' : 'bg-[#0064FF]/20 text-[#3b82f6]'
                          }`}
                        >
                          {col.kind === 'SMART' ? 'SMART' : 'Manual'}
                        </span>
                      </div>
                      {col.description && (
                        <p className="mt-1.5 line-clamp-2 text-xs opacity-65">{col.description}</p>
                      )}
                    </div>
                    <p className="mt-3 text-xs font-semibold opacity-75">
                      {col.itemCount} {col.itemCount === 1 ? 'título' : 'títulos'}
                    </p>
                  </button>
                </div>
              ))}
            </div>
          ))}

        {activeSubPage === 'history' && (
          <div className="space-y-4">
            {loadingHistory && historyItems.length === 0 ? (
              <div className={`rounded-2xl border p-8 text-center text-sm opacity-70 ${cardSurface}`}>
                Carregando histórico de assistidos...
              </div>
            ) : historyItems.length === 0 ? (
              <div className={`rounded-2xl border border-dashed p-8 text-center text-sm opacity-70 ${cardSurface}`}>
                Nenhum título assistido registrado ainda.
              </div>
            ) : (
              <>
                <div data-tv-nav-row="profile-history-grid" data-tv-nav-wrap="true" className="flex flex-wrap">
                  {historyItems.map((item) => (
                    <div key={`hist-${item.id}`} className="mr-3 mb-3 sm:mr-4 sm:mb-4">
                      <MediaCard
                        item={item}
                        inWatchlist={isItemInWatchlist(item, watchlistItems, userBadges)}
                        userBadge={resolveUserBadge(userBadges, item)}
                        isLightTheme={isLightTheme}
                        onSelect={onSelectItem}
                        onOpenActions={onOpenActions}
                      />
                    </div>
                  ))}
                </div>
                {historyItems.length < historyTotal && (
                  <div data-tv-nav-row="profile-history-more" className="flex justify-center pt-2">
                    <button
                      type="button"
                      disabled={loadingHistory}
                      onClick={() => void loadHistoryPage(historyPage + 1, true)}
                      className="rounded-xl bg-[#0064FF] px-5 py-2.5 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-white disabled:opacity-60"
                    >
                      {loadingHistory ? 'Carregando...' : 'Carregar mais'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {activeSubPage === 'coop' && (
          <div className="space-y-5">
            {coopError && (
              <div
                className={`rounded-xl border border-rose-500/40 px-4 py-2.5 text-xs font-semibold ${
                  isLightTheme ? 'bg-rose-500/10 text-rose-800' : 'bg-rose-500/15 text-rose-200'
                }`}
              >
                {coopError}
              </div>
            )}
            {coopNotice && (
              <div
                className={`rounded-xl border px-4 py-2.5 text-xs font-semibold ${
                  isLightTheme
                    ? 'border-emerald-600/40 bg-emerald-500/10 text-emerald-800'
                    : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                }`}
              >
                {coopNotice}
              </div>
            )}
            {!activeCoopRoom ? (
              <div className="space-y-4">
                <div data-tv-nav-row="coop-join-row" className={`flex flex-wrap items-center rounded-2xl border p-4 ${cardSurface}`}>
                  <input
                    type="text"
                    readOnly={!coopImeUnlocked}
                    value={coopCodeInput}
                    onChange={(e) => setCoopCodeInput(e.target.value.toUpperCase().slice(0, 8))}
                    onClick={() => setCoopImeUnlocked(true)}
                    onKeyDown={(e) => {
                      const code = e.keyCode || e.which;
                      if ((e.key === 'Enter' || code === 13 || code === 23) && !coopImeUnlocked) {
                        e.preventDefault();
                        setCoopImeUnlocked(true);
                      }
                    }}
                    onBlur={() => setCoopImeUnlocked(false)}
                    placeholder="Código da sala (OK para editar)"
                    className={`mr-3 mb-2 min-w-[200px] flex-1 rounded-xl border px-4 py-2.5 text-sm font-bold focus:border-[#0064FF] focus:outline-none ${
                      isLightTheme
                        ? 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-500'
                        : 'border-white/15 bg-black/30 text-white placeholder:text-slate-400'
                    }`}
                  />
                  <button
                    type="button"
                    disabled={coopLoading || coopCodeInput.trim().length < 4}
                    onClick={async () => {
                      setCoopLoading(true);
                      setCoopError(null);
                      try {
                        const room = await joinCoopRoom({ code: coopCodeInput.trim() });
                        setActiveCoopRoom(room);
                      } catch {
                        setCoopError('Não foi possível entrar na sala. Confira o código.');
                      } finally {
                        setCoopLoading(false);
                      }
                    }}
                    className="mr-3 mb-2 rounded-xl bg-[#0064FF] px-5 py-2.5 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-white disabled:opacity-50"
                  >
                    Entrar na Sala
                  </button>
                  <button
                    type="button"
                    disabled={coopLoading}
                    onClick={async () => {
                      setCoopLoading(true);
                      setCoopError(null);
                      try {
                        const room = await createCoopRoom();
                        setActiveCoopRoom(room);
                      } catch {
                        setCoopError('Não foi possível criar uma sala Coop.');
                      } finally {
                        setCoopLoading(false);
                      }
                    }}
                    className={`mb-2 rounded-xl border px-5 py-2.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] disabled:opacity-50 ${
                      isLightTheme
                        ? 'border-slate-300 bg-slate-100 text-slate-800'
                        : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                    }`}
                  >
                    Criar Nova Sala
                  </button>
                </div>

                {coopRooms.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wider opacity-70">Salas Recentes</p>
                    <div data-tv-nav-row="coop-recent-rooms" data-tv-nav-wrap="true" className="flex flex-wrap">
                      {coopRooms.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={async () => {
                            setCoopLoading(true);
                            setCoopError(null);
                            try {
                              const room = await getCoopRoom(r.code);
                              setActiveCoopRoom(room);
                            } catch {
                              setCoopError('Não foi possível abrir a sala.');
                            } finally {
                              setCoopLoading(false);
                            }
                          }}
                          className={`mr-3 mb-3 rounded-2xl border px-4 py-3 text-left focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${cardSurface}`}
                        >
                          <p className="text-sm font-extrabold">Sala #{r.code}</p>
                          <p className="text-xs opacity-65">{r.participantCount} participantes</p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div data-tv-nav-row="coop-room-header" className={`flex flex-wrap items-center justify-between rounded-2xl border p-4 ${cardSurface}`}>
                  <div className="mr-3 mb-2 flex items-center">
                    <img
                      src={`https://api.qrserver.com/v1/create-qr-code/?size=80x80&data=${encodeURIComponent(`https://cinematch-azure.vercel.app/coop/${activeCoopRoom.code}`)}`}
                      alt={`QR Code da sala ${activeCoopRoom.code}`}
                      width={64}
                      height={64}
                      className="mr-3 h-16 w-16 shrink-0 rounded-xl bg-white p-1"
                    />
                    <div>
                      <p className="text-sm font-extrabold">Sala #{activeCoopRoom.code}</p>
                      <p className="text-xs opacity-70">
                        {activeCoopRoom.participants.length} participantes ·{' '}
                        {activeCoopRoom.activeRound
                          ? `${activeCoopRoom.activeRound.matchCount} match(es)`
                          : 'Aguardando rodada'}
                      </p>
                      <p
                        className={`mt-1 text-[11px] font-mono ${
                          isLightTheme ? 'text-sky-700' : 'text-sky-300'
                        }`}
                      >
                        Escaneie para votar pelo celular: /coop/{activeCoopRoom.code}
                      </p>
                    </div>
                  </div>
                  <div className="mb-2 flex flex-wrap items-center">
                    <button
                      type="button"
                      onClick={() => {
                        const url = `https://cinematch-azure.vercel.app/coop/${activeCoopRoom.code}`;
                        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                          void navigator.clipboard
                            .writeText(url)
                            .then(() => {
                              setCoopNotice(`Link copiado: /coop/${activeCoopRoom.code}`);
                            })
                            .catch(() => {
                              setCoopNotice(`Compartilhe o código #${activeCoopRoom.code} (/coop/${activeCoopRoom.code})`);
                            });
                        } else {
                          setCoopNotice(`Compartilhe o código #${activeCoopRoom.code} (/coop/${activeCoopRoom.code})`);
                        }
                      }}
                      className={`mr-2 mb-2 rounded-xl border px-4 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                        isLightTheme
                          ? 'border-emerald-600/40 bg-emerald-500/15 text-emerald-800'
                          : 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                      }`}
                    >
                      Copiar Link
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void getCoopRoom(activeCoopRoom.code)
                          .then((fresh) => {
                            setActiveCoopRoom(fresh);
                            setCoopNotice('Sala atualizada.');
                          })
                          .catch(() => {});
                      }}
                      className={`mr-2 mb-2 rounded-xl border px-4 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                        isLightTheme
                          ? 'border-sky-600/40 bg-sky-500/15 text-sky-800'
                          : 'border-sky-400/35 bg-sky-500/15 text-sky-200'
                      }`}
                    >
                      Atualizar Sala
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveCoopRoom(null);
                        setCoopNotice(null);
                      }}
                      className={`mb-2 rounded-xl border px-4 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                        isLightTheme
                          ? 'border-slate-300 bg-slate-100 text-slate-800'
                          : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                      }`}
                    >
                      Trocar Sala
                    </button>
                  </div>
                </div>

                {activeCoopRoom.activeRound && (activeCoopRoom.activeRound.deck?.length ?? 0) > 0 ? (
                  (() => {
                    const round = activeCoopRoom.activeRound!;
                    const nextCard = round.deck![0];
                    return (
                      <div className={`rounded-3xl border p-5 space-y-4 ${cardSurface}`}>
                        <div className="flex flex-wrap items-center">
                          {nextCard.content.posterPath && (
                            <img
                              src={tmdbImageUrl(nextCard.content.posterPath, 'w342') ?? ''}
                              alt={nextCard.content.title}
                              decoding="async"
                              className="mr-4 mb-2 h-32 w-22 shrink-0 rounded-xl object-cover border border-white/15"
                            />
                          )}
                          <div className="flex-1 min-w-[220px] space-y-1">
                            <p className="text-xs font-bold uppercase tracking-wider text-[#3b82f6]">
                              Rodada #{round.number}
                            </p>
                            <h3 className="text-lg font-black">{nextCard.content.title}</h3>
                            <p className="text-xs opacity-75">
                              {nextCard.content.type === 'SERIES' ? 'Série' : 'Filme'}
                              {nextCard.content.releaseYear ? ` · ${nextCard.content.releaseYear}` : ''}
                              {typeof nextCard.content.tmdbRating === 'number' && nextCard.content.tmdbRating > 0
                                ? ` · ★ ${nextCard.content.tmdbRating.toFixed(1)}`
                                : ''}
                            </p>
                            {nextCard.content.overview && (
                              <p className="mt-2 line-clamp-3 text-xs opacity-80">{nextCard.content.overview}</p>
                            )}
                          </div>
                        </div>
                        <div data-tv-nav-row="coop-vote-actions" data-tv-nav-wrap="true" className="flex flex-wrap">
                          <button
                            type="button"
                            disabled={coopLoading}
                            onClick={async () => {
                              setCoopLoading(true);
                              try {
                                const res = await voteCoopRound(activeCoopRoom.code, round.id, {
                                  contentId: nextCard.content.id,
                                  liked: false,
                                });
                                setCoopNotice(res.matchCreated ? 'Novo Match na sala!' : 'Voto registrado.');
                                const refreshed = await getCoopRoom(activeCoopRoom.code);
                                setActiveCoopRoom(refreshed);
                              } catch {
                                setCoopError('Erro ao registrar voto.');
                              } finally {
                                setCoopLoading(false);
                              }
                            }}
                            className={`mr-3 mb-2 inline-flex items-center rounded-xl border border-rose-500/40 bg-rose-500/15 px-5 py-2.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-rose-400 ${
                              isLightTheme ? 'text-rose-800' : 'text-rose-300'
                            }`}
                          >
                            <ThumbsDown className="mr-2 h-4 w-4" />
                            Pular
                          </button>
                          <button
                            type="button"
                            autoFocus
                            disabled={coopLoading}
                            onClick={async () => {
                              setCoopLoading(true);
                              try {
                                const res = await voteCoopRound(activeCoopRoom.code, round.id, {
                                  contentId: nextCard.content.id,
                                  liked: true,
                                });
                                setCoopNotice(res.matchCreated ? 'Deu Match! Título salvo na rodada.' : 'Curtida registrada!');
                                const refreshed = await getCoopRoom(activeCoopRoom.code);
                                setActiveCoopRoom(refreshed);
                              } catch {
                                setCoopError('Erro ao registrar voto.');
                              } finally {
                                setCoopLoading(false);
                              }
                            }}
                            className="mb-2 inline-flex items-center rounded-xl bg-[#0064FF] px-5 py-2.5 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
                          >
                            <ThumbsUp className="mr-2 h-4 w-4" />
                            Quero Assistir
                          </button>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className={`rounded-2xl border border-dashed p-6 text-center text-xs space-y-3 ${cardSurface}`}>
                    <p className="opacity-75">
                      {activeCoopRoom.activeRound
                        ? 'Nenhum cartão pendente nesta rodada.'
                        : 'Nenhuma rodada ativa nesta sala ainda.'}
                    </p>
                    {(!activeCoopRoom.activeRound || activeCoopRoom.activeRound.status !== 'ACTIVE') && (
                      <div data-tv-nav-row="coop-start-round" className="flex justify-center">
                        <button
                          type="button"
                          disabled={coopLoading}
                          onClick={async () => {
                            setCoopLoading(true);
                            setCoopError(null);
                            try {
                              await startCoopRound(activeCoopRoom.code, {
                                filters: { type: 'ALL', limit: 30, excludeWatched: true },
                              });
                              const refreshed = await getCoopRoom(activeCoopRoom.code);
                              setActiveCoopRoom(refreshed);
                              setCoopNotice('Nova rodada iniciada!');
                            } catch {
                              setCoopError('Apenas o anfitrião pode iniciar uma nova rodada ou a sala já possui rodada ativa.');
                            } finally {
                              setCoopLoading(false);
                            }
                          }}
                          className="rounded-xl bg-[#0064FF] px-5 py-2.5 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-white disabled:opacity-50"
                        >
                          Iniciar Rodada
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {(activeCoopRoom.activeRound?.matches.length ?? 0) > 0 && (
                  <div className="space-y-2">
                    <p
                      className={`text-xs font-bold uppercase tracking-wider ${
                        isLightTheme ? 'text-emerald-700' : 'text-emerald-400'
                      }`}
                    >
                      Matches da Sala
                    </p>
                    <div data-tv-nav-row="coop-matches-grid" data-tv-nav-wrap="true" className="flex flex-wrap">
                      {activeCoopRoom.activeRound!.matches.map((m) => {
                        const matchItem = cardDtoToCatalogItem(m.content);
                        return (
                          <div key={`match-${m.contentId}`} className="mr-3 mb-3">
                            <MediaCard
                              item={matchItem}
                              inWatchlist={isItemInWatchlist(matchItem, watchlistItems, userBadges)}
                              userBadge={resolveUserBadge(userBadges, matchItem)}
                              isLightTheme={isLightTheme}
                              onSelect={onSelectItem}
                              onOpenActions={onOpenActions}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeSubPage === 'stats' && (
          <div data-testid="tv-profile-stats-view" className="space-y-5">
            {loadingStats ? (
              <div className={`rounded-2xl border p-8 text-center text-sm opacity-75 ${cardSurface}`}>
                Carregando estatísticas e próximos episódios...
              </div>
            ) : statsError ? (
              <div className={`rounded-2xl border p-6 text-sm text-rose-400 ${cardSurface}`}>
                {statsError}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap -mx-2">
                  <div className={`flex-1 min-w-[200px] mx-2 mb-3 rounded-2xl border p-5 ${cardSurface}`}>
                    <p className="text-xs font-bold uppercase tracking-wider opacity-65">
                      Horas Assistidas
                    </p>
                    <p className="mt-2 text-3xl font-black text-[#3b82f6]">
                      {Math.round((statsOverview?.totals?.totalWatchMinutes ?? 0) / 60)}h
                    </p>
                  </div>
                  <div className={`flex-1 min-w-[200px] mx-2 mb-3 rounded-2xl border p-5 ${cardSurface}`}>
                    <p className="text-xs font-bold uppercase tracking-wider opacity-65">
                      Títulos Vistos
                    </p>
                    <p className="mt-2 text-3xl font-black text-emerald-400">
                      {(statsOverview?.totals?.watchedMovies ?? 0) +
                        (statsOverview?.totals?.watchedSeries ?? 0)}
                    </p>
                  </div>
                  <div className={`flex-1 min-w-[200px] mx-2 mb-3 rounded-2xl border p-5 ${cardSurface}`}>
                    <p className="text-xs font-bold uppercase tracking-wider opacity-65">
                      Média de Baldes
                    </p>
                    <p className="mt-2 text-3xl font-black text-amber-400">
                      {statsOverview?.ratings?.averageEffectiveRating != null
                        ? `${statsOverview.ratings.averageEffectiveRating.toFixed(1)} 🍿`
                        : '—'}
                    </p>
                  </div>
                </div>

                <div className={`rounded-2xl border p-5 space-y-3 ${cardSurface}`}>
                  <div className="flex items-center">
                    <Calendar className="mr-2 h-5 w-5 text-sky-400" />
                    <h2 className="text-base font-extrabold">Próximos Episódios da Semana</h2>
                  </div>
                  {upcomingEpisodes.length === 0 ? (
                    <p className="text-sm opacity-70">
                      Nenhum episódio inédito previsto para os próximos 7 dias.
                    </p>
                  ) : (
                    <div className="flex flex-wrap -mx-2">
                      {upcomingEpisodes.map((ep) => (
                        <div
                          key={ep.episodeId}
                          className={`w-full sm:w-[calc(50%-16px)] mx-2 mb-3 rounded-xl border p-3.5 ${
                            isLightTheme ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-black/25'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <p className="text-sm font-extrabold truncate mr-2">
                              {ep.seriesTitle}
                            </p>
                            <span className="text-xs font-bold text-sky-400 shrink-0">
                              S{String(ep.seasonNumber).padStart(2, '0')}E
                              {String(ep.episodeNumber).padStart(2, '0')}
                            </span>
                          </div>
                          {ep.episodeName && (
                            <p className="mt-1 text-xs opacity-75 truncate">{ep.episodeName}</p>
                          )}
                          <p className="mt-1 text-[11px] opacity-60">
                            {ep.daysUntil === 0
                              ? 'Hoje'
                              : ep.daysUntil === 1
                                ? 'Amanhã'
                                : `Em ${ep.daysUntil} dias`}{' '}
                            ({ep.airDate})
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho Perfil */}
      <div
        data-tv-nav-row="profile-header"
        className={`flex flex-wrap items-center justify-between rounded-3xl border p-6 ${cardSurface}`}
      >
        <div className="mb-3 flex items-center sm:mb-0">
          {userAvatarUrl ? (
            <img
              src={userAvatarUrl}
              alt={userName || 'Usuário'}
              decoding="async"
              className="mr-4 h-16 w-16 rounded-full object-cover ring-2 ring-[#0064FF]"
            />
          ) : (
            <div className="mr-4 flex h-16 w-16 items-center justify-center rounded-full bg-[#0064FF]/20 text-[#0064FF]">
              <User className="h-8 w-8" />
            </div>
          )}
          <div>
            <h1 className="text-xl sm:text-2xl font-black">{userName || 'Conta Claquet'}</h1>
            {userEmail && <p className="text-xs sm:text-sm opacity-65">{userEmail}</p>}
            <p className="mt-1 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              Sincronizado com o Claquet
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => {
            logoutTriggerRef.current = e.currentTarget;
            setConfirmLogout(true);
          }}
          className="inline-flex touch-manipulation items-center rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs sm:text-sm font-bold text-rose-400 transition-colors duration-75 hover:bg-rose-500/25 focus:outline-none focus:ring-2 focus:ring-rose-400"
        >
          <LogOut className="mr-2 h-4 w-4" />
          Trocar conta / Sair
        </button>
      </div>

      {/* Estatísticas Reais */}
      {drawFeedback && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            isLightTheme
              ? 'border-amber-500/40 bg-amber-50 text-amber-900'
              : 'border-amber-400/40 bg-amber-500/15 text-amber-200'
          }`}
        >
          {drawFeedback}
        </div>
      )}
      {profileError && (
        <div
          data-tv-nav-row="profile-error"
          className={`flex items-center justify-between rounded-2xl border border-rose-500/40 px-4 py-3 text-xs font-semibold ${
            isLightTheme ? 'bg-rose-500/10 text-rose-800' : 'bg-rose-500/15 text-rose-200'
          }`}
        >
          <span className="mr-3">{profileError}</span>
          <button
            type="button"
            onClick={() => loadSummary()}
            className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-white ${
              isLightTheme ? 'border-rose-600/50 bg-rose-600' : 'border-rose-400/50 bg-rose-500/25'
            }`}
          >
            Tentar novamente
          </button>
        </div>
      )}
      <div className="flex flex-wrap -mx-1.5">
        <div className={`flex-1 min-w-[140px] mx-1.5 mb-3 rounded-2xl border p-4 ${cardSurface}`}>
          <div className="flex items-center text-xs font-semibold opacity-70">
            <Film className="mr-2 h-4 w-4 text-[#0064FF]" />
            Assistidos
          </div>
          <p className="mt-2 text-2xl font-black">{watchedCount ?? '—'}</p>
        </div>
        <div className={`flex-1 min-w-[140px] mx-1.5 mb-3 rounded-2xl border p-4 ${cardSurface}`}>
          <div className="flex items-center text-xs font-semibold opacity-70">
            <Bookmark className="mr-2 h-4 w-4 text-emerald-400" />
            Minha Lista
          </div>
          <p className="mt-2 text-2xl font-black">{wishlistCount}</p>
        </div>
        <div className={`flex-1 min-w-[140px] mx-1.5 mb-3 rounded-2xl border p-4 ${cardSurface}`}>
          <div className="flex items-center text-xs font-semibold opacity-70">
            <Popcorn className="mr-2 h-4 w-4 text-amber-400" />
            Avaliações
          </div>
          <p className="mt-2 text-2xl font-black">{ratedCount ?? '—'}</p>
        </div>
        <div className={`flex-1 min-w-[140px] mx-1.5 mb-3 rounded-2xl border p-4 ${cardSurface}`}>
          <div className="flex items-center text-xs font-semibold opacity-70">
            <Tv className="mr-2 h-4 w-4 text-purple-400" />
            Favoritos
          </div>
          <p className="mt-2 text-2xl font-black">{favoritesCount ?? '—'}</p>
        </div>
      </div>

      {/* 3 Ícones -> 3 Páginas Dedicadas (sem carregar listas pesadas juntas) */}
      <div className="space-y-3">
        <h2 className="text-base sm:text-lg font-extrabold opacity-85">Sua Coleção</h2>
        <div
          data-tv-nav-row="profile-shortcuts"
          data-tv-nav-wrap="true"
          onFocusCapture={(e) => {
            if (e.target instanceof HTMLButtonElement) {
              lastHubShortcutRef.current = e.target;
            }
          }}
          className="flex flex-wrap -mx-2"
        >
          <button
            type="button"
            aria-label={`Abrir Watchlist (${wishlistCount} títulos salvos)`}
            onClick={() => setSubPage('watchlist')}
            className={`group flex flex-1 min-w-[220px] mx-2 mb-3 touch-manipulation items-center justify-between rounded-2xl border p-5 text-left transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${cardSurface}`}
          >
            <div className="flex items-center">
              <div className="mr-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                <Bookmark className="h-6 w-6" />
              </div>
              <div>
                <p className="text-base font-extrabold">Watchlist</p>
                <p className="text-xs opacity-65">{wishlistCount} títulos salvos</p>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 opacity-50 group-focus:opacity-100" />
          </button>

          <button
            type="button"
            aria-label={`Abrir Continuar Assistindo (${continueItems.length} em andamento)`}
            onClick={() => setSubPage('continue')}
            className={`group flex flex-1 min-w-[220px] mx-2 mb-3 touch-manipulation items-center justify-between rounded-2xl border p-5 text-left transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${cardSurface}`}
          >
            <div className="flex items-center">
              <div className="mr-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0064FF]/15 text-[#3b82f6]">
                <Clock className="h-6 w-6" />
              </div>
              <div>
                <p className="text-base font-extrabold">Continuar Assistindo</p>
                <p className="text-xs opacity-65">{continueItems.length} em andamento</p>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 opacity-50 group-focus:opacity-100" />
          </button>

          <button
            type="button"
            aria-label={`Abrir Biblioteca (${watchedCount !== undefined ? `${watchedCount} assistidos` : 'Assistidos e avaliados'})`}
            onClick={() => setSubPage('library')}
            className={`group flex flex-1 min-w-[220px] mx-2 mb-3 touch-manipulation items-center justify-between rounded-2xl border p-5 text-left transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${cardSurface}`}
          >
            <div className="flex items-center">
              <div className="mr-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
                <Film className="h-6 w-6" />
              </div>
              <div>
                <p className="text-base font-extrabold">Biblioteca</p>
                <p className="text-xs opacity-65">
                  {watchedCount !== undefined ? `${watchedCount} assistidos` : 'Assistidos e avaliados'}
                </p>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 opacity-50 group-focus:opacity-100" />
          </button>

          <button
            type="button"
            data-testid="tv-profile-stats-shortcut"
            aria-label="Abrir Estatísticas e Próximos Episódios"
            onClick={() => {
              setSubPage('stats');
              if (!statsFetchedRef.current) {
                statsFetchedRef.current = true;
                setLoadingStats(true);
                setStatsError(null);
                Promise.all([getStatsOverview(), getUpcomingSeriesEpisodes(7)])
                  .then(([stats, upcoming]) => {
                    setStatsOverview(stats);
                    setUpcomingEpisodes(upcoming.items);
                  })
                  .catch(() => {
                    setStatsError('Não foi possível carregar estatísticas e próximos episódios.');
                  })
                  .finally(() => setLoadingStats(false));
              }
            }}
            className={`group flex flex-1 min-w-[220px] mx-2 mb-3 touch-manipulation items-center justify-between rounded-2xl border p-5 text-left transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${cardSurface}`}
          >
            <div className="flex items-center">
              <div className="mr-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-400">
                <BarChart3 className="h-6 w-6" />
              </div>
              <div>
                <p className="text-base font-extrabold">Estatísticas &amp; Próximos Episódios</p>
                <p className="text-xs opacity-65">Horas, baldes e agenda da semana</p>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 opacity-50 group-focus:opacity-100" />
          </button>

          <button
            type="button"
            aria-label="Abrir Minhas Coleções"
            onClick={() => setSubPage('collections')}
            className={`group flex flex-1 min-w-[220px] mx-2 mb-3 touch-manipulation items-center justify-between rounded-2xl border p-5 text-left transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${cardSurface}`}
          >
            <div className="flex items-center">
              <div className="mr-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-400">
                <FolderHeart className="h-6 w-6" />
              </div>
              <div>
                <p className="text-base font-extrabold">Minhas Coleções</p>
                <p className="text-xs opacity-65">Manuais e SMART</p>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 opacity-50 group-focus:opacity-100" />
          </button>

          <button
            type="button"
            aria-label="Abrir Histórico de Assistidos"
            onClick={() => setSubPage('history')}
            className={`group flex flex-1 min-w-[220px] mx-2 mb-3 touch-manipulation items-center justify-between rounded-2xl border p-5 text-left transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${cardSurface}`}
          >
            <div className="flex items-center">
              <div className="mr-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-500/15 text-cyan-400">
                <History className="h-6 w-6" />
              </div>
              <div>
                <p className="text-base font-extrabold">Histórico</p>
                <p className="text-xs opacity-65">Títulos assistidos recentemente</p>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 opacity-50 group-focus:opacity-100" />
          </button>

          <button
            type="button"
            aria-label="Abrir Claquet Match Coop"
            onClick={() => setSubPage('coop')}
            className={`group flex flex-1 min-w-[220px] mx-2 mb-3 touch-manipulation items-center justify-between rounded-2xl border p-5 text-left transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${cardSurface}`}
          >
            <div className="flex items-center">
              <div className="mr-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400">
                <Users className="h-6 w-6" />
              </div>
              <div>
                <p className="text-base font-extrabold">Claquet Match (Coop)</p>
                <p className="text-xs opacity-65">Votar em grupo na TV</p>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 opacity-50 group-focus:opacity-100" />
          </button>

          {watchlistItems.length > 0 && (
            <button
              type="button"
              aria-label="Sortear título da Minha Lista com filtros"
              onClick={(e) => {
                drawTriggerRef.current = e.currentTarget;
                setDrawFeedback(null);
                setDrawModalOpen(true);
              }}
              className={`group flex flex-1 min-w-[220px] mx-2 mb-3 touch-manipulation items-center justify-between rounded-2xl border p-5 text-left transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${cardSurface}`}
            >
              <div className="flex items-center">
                <div className="mr-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-pink-500/15 text-pink-400">
                  <Dices className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-base font-extrabold">Sortear Título</p>
                  <p className="text-xs opacity-65">Escolha aleatória com filtros</p>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 opacity-50 group-focus:opacity-100" />
            </button>
          )}
        </div>
      </div>

      {/* Sorteio TV+ com filtros */}
      {drawModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sortear título da Watchlist"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-black/80 p-4"
        >
          <div
            data-tv-draw-modal="true"
            className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-4 ${
              isLightTheme
                ? 'border-slate-200 bg-white text-slate-900'
                : 'border-white/15 bg-[#0d1424] text-white'
            }`}
          >
            <h3 className="text-lg font-extrabold">Sortear Título (Watchlist)</h3>
            <div className="space-y-2">
              <p
                className={`text-xs font-bold uppercase tracking-wider ${
                  isLightTheme ? 'text-slate-600' : 'text-slate-400'
                }`}
              >
                Formato
              </p>
              <div data-tv-nav-row="draw-type" className="flex flex-wrap">
                {(['ALL', 'MOVIE', 'SERIES'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={drawTypeFilter === t}
                    onClick={() => setDrawTypeFilter(t)}
                    className={`mr-2 last:mr-0 rounded-xl border px-3.5 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                      drawTypeFilter === t
                        ? 'border-[#0064FF] bg-[#0064FF] text-white'
                        : isLightTheme
                          ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                          : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                    }`}
                  >
                    {t === 'ALL' ? 'Todos' : t === 'MOVIE' ? 'Filmes' : 'Séries'}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <p
                className={`text-xs font-bold uppercase tracking-wider ${
                  isLightTheme ? 'text-slate-600' : 'text-slate-400'
                }`}
              >
                Classificação
              </p>
              <div data-tv-nav-row="draw-age" className="flex flex-wrap">
                {(['ALL', '12', '16'] as const).map((age) => (
                  <button
                    key={age}
                    type="button"
                    aria-pressed={drawMaxBrAge === age}
                    onClick={() => setDrawMaxBrAge(age)}
                    className={`mr-2 last:mr-0 rounded-xl border px-3.5 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                      drawMaxBrAge === age
                        ? 'border-[#0064FF] bg-[#0064FF] text-white'
                        : isLightTheme
                          ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                          : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                    }`}
                  >
                    {age === 'ALL' ? 'Qualquer' : `Até ${age}+`}
                  </button>
                ))}
              </div>
            </div>
            <div data-tv-nav-row="draw-actions" data-tv-nav-wrap="true" className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setDrawModalOpen(false)}
                className={`mr-2 rounded-xl border px-4 py-2.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                  isLightTheme
                    ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                    : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                Cancelar
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => {
                  const pool = watchlistItems.filter((it) => {
                    if (drawTypeFilter !== 'ALL' && it.type !== drawTypeFilter) return false;
                    if (drawMaxBrAge !== 'ALL' && typeof it.effectiveBrAge === 'number') {
                      if (it.effectiveBrAge > Number(drawMaxBrAge)) return false;
                    }
                    return true;
                  });
                  if (watchlistItems.length === 0) {
                    setDrawFeedback('Sua Watchlist está vazia.');
                    setDrawModalOpen(false);
                    return;
                  }
                  if (pool.length === 0) {
                    setDrawFeedback('Nenhum título da Watchlist corresponde aos filtros; exibindo sugestão geral.');
                  } else {
                    setDrawFeedback(null);
                  }
                  const finalPool = pool.length > 0 ? pool : watchlistItems;
                  const picked = finalPool[Math.floor(Math.random() * finalPool.length)];
                  setDrawModalOpen(false);
                  if (picked) onSelectItem(picked);
                }}
                className="rounded-xl bg-[#0064FF] px-4 py-2 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
              >
                Sortear Agora
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmação de Logout */}
      {confirmLogout && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar saída da conta"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setConfirmLogout(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-black/80 p-4"
        >
          <div
            className={`w-full max-w-sm rounded-2xl border p-6 shadow-2xl ${
              isLightTheme
                ? 'border-slate-200 bg-white text-slate-900'
                : 'border-white/15 bg-[#0d1424] text-white'
            }`}
          >
            <h3 className="text-lg font-extrabold">Deseja sair da conta?</h3>
            <p
              className={`mt-2 text-sm ${
                isLightTheme ? 'text-slate-600' : 'text-slate-300'
              }`}
            >
              Você precisará escanear o QR Code ou entrar novamente para acessar sua lista e addons.
            </p>
            <div data-tv-nav-row="profile-logout-actions" className="mt-5 flex justify-end">
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmLogout(false)}
                className={`mr-2.5 touch-manipulation rounded-xl border px-4 py-2.5 text-sm font-bold focus:outline-none focus:ring-2 ${
                  isLightTheme
                    ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 focus:ring-[#0064FF]'
                    : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b] focus:ring-white'
                }`}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmLogout(false);
                  onSignOut();
                }}
                className="touch-manipulation rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
              >
                Sair da conta
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
