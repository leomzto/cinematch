'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  BellOff,
  BellRing,
  Bookmark,
  Calendar,
  CheckCircle2,
  Dices,
  History,
  LayoutGrid,
  List as ListIcon,
  MoreVertical,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  classifyRatingBucket,
  formatRuntimeHoursMinutes,
  MAX_RATING_BUCKETS,
} from '@claquet/shared';
import { libraryItemToContentCard } from '@/components/content/PosterCard';
import { QuickActionsSheet } from '@/components/content/QuickActionsSheet';
import { StreamingFilterBar } from '@/components/content/StreamingFilterBar';
import { LIBRARY_UPDATED_EVENT } from '@/components/layout/AppShell';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  activateReleaseAlert,
  apiRequest,
  deactivateReleaseAlert,
  getLibrary,
  getProviders,
  getReleaseAlerts,
  getTmdbBackdropUrl,
  getTmdbPosterUrl,
  searchCatalog,
  syncTmdbContent,
  updateLibraryItem,
} from '@/lib/api';
import type {
  ContentCardDto,
  ContentType,
  LibraryItemDto,
  LibrarySortBy,
  ReleaseAlertItemDto,
  SortOrder,
  StreamingProviderDto,
  ViewMode,
} from '@/lib/types';

type WatchlistTypeTab = 'ALL' | ContentType | 'ALERTS';

const UNRELEASED_STATUSES = new Set([
  'RUMORED',
  'PLANNED',
  'IN_PRODUCTION',
  'POST_PRODUCTION',
]);

function isWatchlistItemUnreleased(item: LibraryItemDto): boolean {
  const { releaseDate, status } = item.content;
  if (releaseDate) {
    const todayIso = new Date().toISOString().slice(0, 10);
    return releaseDate.slice(0, 10) > todayIso;
  }
  return Boolean(status && UNRELEASED_STATUSES.has(status));
}

function formatWatchlistReleaseDate(releaseDate?: string | null): string {
  if (!releaseDate) return 'Data a definir';
  const match = releaseDate.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    return `Estreia em ${match[3]}/${match[2]}/${match[1]}`;
  }
  const parsed = new Date(releaseDate);
  if (Number.isNaN(parsed.getTime())) return 'Data a definir';
  const day = String(parsed.getUTCDate()).padStart(2, '0');
  const month = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  const year = parsed.getUTCFullYear();
  return `Estreia em ${day}/${month}/${year}`;
}

export default function WatchlistPage() {
  const { isAuthenticated, isLoading: authLoading, settings } = useAuth();

  const [typeTab, setTypeTab] = useState<WatchlistTypeTab>('ALL');
  const [sortBy, setSortBy] = useState<LibrarySortBy>('addedAt');
  const [order, setOrder] = useState<SortOrder>('desc');
  const [viewMode, setViewMode] = useState<ViewMode>('GRID');
  const [viewInitialized, setViewInitialized] = useState(false);

  const [providers, setProviders] = useState<StreamingProviderDto[]>([]);
  const [selectedProviderIds, setSelectedProviderIds] = useState<number[]>([]);
  const [radarOnly, setRadarOnly] = useState(false);
  const [radarContentIds, setRadarContentIds] = useState<Set<number> | null>(null);
  const [radarLoading, setRadarLoading] = useState(false);
  const [items, setItems] = useState<LibraryItemDto[]>([]);
  const [total, setTotal] = useState(0);
  const [apiCounts, setApiCounts] = useState<{ all: number; movie: number; series: number } | null>(null);
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [releaseAlerts, setReleaseAlerts] = useState<ReleaseAlertItemDto[]>([]);
  const [activeAlertIds, setActiveAlertIds] = useState<Set<number>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [busyAlertId, setBusyAlertId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [lastRemovedItem, setLastRemovedItem] = useState<LibraryItemDto | null>(null);
  const [pendingMarkWatched, setPendingMarkWatched] = useState<LibraryItemDto | null>(null);
  const [selectedBucketRating, setSelectedBucketRating] = useState<number | null>(null);
  const [quickActionItem, setQuickActionItem] = useState<ContentCardDto | null>(null);

  // Pesquisa na Watchlist (server-side + catálogo com Optimistic UI)
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [catalogResults, setCatalogResults] = useState<ContentCardDto[]>([]);
  const [searchingCatalog, setSearchingCatalog] = useState(false);
  const [addingCatalogId, setAddingCatalogId] = useState<number | null>(null);

  // Sorteio integrado na Watchlist
  const [drawOpen, setDrawOpen] = useState(false);
  const [drawType, setDrawType] = useState<'ALL' | ContentType>('ALL');
  const [drawGenreId, setDrawGenreId] = useState<number | 'ALL'>('ALL');
  const [drawMaxCert, setDrawMaxCert] = useState<number | 'ALL'>('ALL');
  const [drawMaxRuntime, setDrawMaxRuntime] = useState<number | 'ALL'>('ALL');
  const [drawnItem, setDrawnItem] = useState<LibraryItemDto | null>(null);

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'alerts') {
      setTypeTab('ALERTS');
    }
  }, []);

  useEffect(() => {
    if (viewInitialized) return;
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('claquet:watchlist:viewMode');
      if (saved === 'GRID' || saved === 'LIST') {
        setViewMode(saved);
        setViewInitialized(true);
        return;
      }
    }
    if (settings) {
      setViewMode(settings.listViewMode ?? 'GRID');
      setViewInitialized(true);
    }
  }, [settings, viewInitialized]);

  useEffect(() => {
    if (viewInitialized && typeof window !== 'undefined') {
      window.localStorage.setItem('claquet:watchlist:viewMode', viewMode);
    }
  }, [viewMode, viewInitialized]);

  function startLongPress(item: LibraryItemDto) {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      setQuickActionItem(libraryItemToContentCard(item));
    }, 450);
  }

  function cancelLongPress() {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }

  const [bracketOpen, setBracketOpen] = useState(false);
  const [bracketRound, setBracketRound] = useState<LibraryItemDto[]>([]);
  const [bracketNextRound, setBracketNextRound] = useState<LibraryItemDto[]>([]);
  const [bracketMatchIndex, setBracketMatchIndex] = useState(0);
  const [bracketChampion, setBracketChampion] = useState<LibraryItemDto | null>(null);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (typeof getProviders !== 'function') return () => { active = false; };
    void getProviders()
      .then((list) => {
        if (active) setProviders(list);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const savedStreamingIds = useMemo(
    () => (settings?.streamingProviders ?? []).map((sp) => sp.providerId),
    [settings],
  );

  const watchlistSeqRef = useRef(0);

  useEffect(() => {
    if (!isAuthenticated || typeof getReleaseAlerts !== 'function') return;
    let active = true;
    void getReleaseAlerts()
      .then((alertsRes) => {
        if (!active) return;
        const loadedAlerts = Array.isArray(alertsRes) ? alertsRes : [];
        setReleaseAlerts(loadedAlerts);
        setActiveAlertIds(new Set(loadedAlerts.map((entry) => entry.contentId)));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const loadWatchlist = useCallback(async () => {
    if (!isAuthenticated) return;
    const seq = ++watchlistSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await getLibrary({
        tab: 'wishlist',
        type: typeTab === 'MOVIE' || typeTab === 'SERIES' ? typeTab : undefined,
        sortBy,
        order,
        page: 1,
        limit: 48,
        providerIds: selectedProviderIds.length > 0 ? selectedProviderIds : undefined,
        q: debouncedSearch || undefined,
      });
      if (seq !== watchlistSeqRef.current) return;
      setItems(res.items ?? []);
      setTotal(res.total ?? res.items.length);
      if (res.counts) setApiCounts(res.counts);
      setPage(1);
    } catch (err) {
      if (seq !== watchlistSeqRef.current) return;
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar sua Watchlist.',
      );
    } finally {
      if (seq === watchlistSeqRef.current) {
        setLoading(false);
      }
    }
  }, [isAuthenticated, typeTab, sortBy, order, selectedProviderIds, debouncedSearch]);

  const loadMoreWatchlist = useCallback(async () => {
    if (!isAuthenticated || loadingMore || items.length >= total) return;
    const nextPage = page + 1;
    setLoadingMore(true);
    try {
      const res = await getLibrary({
        tab: 'wishlist',
        type: typeTab === 'MOVIE' || typeTab === 'SERIES' ? typeTab : undefined,
        sortBy,
        order,
        page: nextPage,
        limit: 48,
        providerIds: selectedProviderIds.length > 0 ? selectedProviderIds : undefined,
        q: debouncedSearch || undefined,
      });
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.content.id));
        const appended = (res.items ?? []).filter((x) => !seen.has(x.content.id));
        return [...prev, ...appended];
      });
      setTotal(res.total ?? total);
      if (res.counts) setApiCounts(res.counts);
      setPage(nextPage);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar mais títulos.',
      );
    } finally {
      setLoadingMore(false);
    }
  }, [isAuthenticated, loadingMore, items.length, total, page, typeTab, sortBy, order, selectedProviderIds, debouncedSearch]);

  useEffect(() => {
    void loadWatchlist();
  }, [loadWatchlist]);

  const counts = useMemo(() => {
    const fallbackMovies = items.filter((item) => item.content.type === 'MOVIE').length;
    const fallbackSeries = items.filter((item) => item.content.type === 'SERIES').length;
    return {
      all: apiCounts?.all ?? (typeTab === 'ALL' ? total : items.length),
      movies: apiCounts?.movie ?? fallbackMovies,
      series: apiCounts?.series ?? fallbackSeries,
      alerts: activeAlertIds.size,
    };
  }, [apiCounts, items, total, typeTab, activeAlertIds]);

  const wishlistIdSet = useMemo(() => new Set(items.map((item) => item.content.id)), [items]);

  async function handleToggleAlert(contentId: number, title: string) {
    setBusyAlertId(contentId);
    setError(null);
    const currentlyActive = activeAlertIds.has(contentId);
    try {
      if (currentlyActive) {
        await deactivateReleaseAlert(contentId);
        setActiveAlertIds((prev) => {
          const next = new Set(prev);
          next.delete(contentId);
          return next;
        });
        setFeedback(`Alerta de lançamento desativado para "${title}".`);
      } else {
        await activateReleaseAlert(contentId);
        setActiveAlertIds((prev) => {
          const next = new Set(prev);
          next.add(contentId);
          return next;
        });
        setFeedback(`Alerta de lançamento ativado para "${title}".`);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível atualizar o alerta de lançamento.',
      );
    } finally {
      setBusyAlertId(null);
    }
  }

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredItems = useMemo(() => {
    if (!radarOnly || !radarContentIds) return items;
    return items.filter((item) => radarContentIds.has(item.content.id));
  }, [items, radarOnly, radarContentIds]);

  async function handleToggleRadar() {
    if (radarOnly) {
      setRadarOnly(false);
      return;
    }
    setRadarOnly(true);
    if (radarContentIds !== null) return;
    setRadarLoading(true);
    try {
      const res = await apiRequest<{ contentIds: number[] }>('/library/watchlist-radar');
      setRadarContentIds(new Set(res.contentIds ?? []));
    } catch {
      setRadarOnly(false);
      setError('Não foi possível consultar o Radar de disponibilidade.');
    } finally {
      setRadarLoading(false);
    }
  }

  useEffect(() => {
    const q = searchQuery.trim();
    if (!isAuthenticated || q.length < 2 || typeof searchCatalog !== 'function') {
      setCatalogResults([]);
      setSearchingCatalog(false);
      return;
    }
    let cancelled = false;
    setSearchingCatalog(true);
    const timer = setTimeout(() => {
      void searchCatalog({
        q,
        type: typeTab === 'MOVIE' || typeTab === 'SERIES' ? typeTab : undefined,
        limit: 8,
      })
        .then((res) => {
          if (!cancelled) {
            setCatalogResults(res?.items ?? []);
          }
        })
        .catch(() => {
          if (!cancelled) setCatalogResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingCatalog(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isAuthenticated, searchQuery, typeTab]);

  const availableDrawGenres = useMemo(() => {
    const map = new Map<number, string>();
    for (const item of items) {
      for (const g of item.content.genres ?? []) {
        if (!map.has(g.id)) map.set(g.id, g.name);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [items]);

  const eligibleDrawItems = useMemo(() => {
    return items.filter((item) => {
      if (drawType !== 'ALL' && item.content.type !== drawType) return false;
      if (
        drawGenreId !== 'ALL' &&
        !(item.content.genres ?? []).some((g) => g.id === drawGenreId)
      ) {
        return false;
      }
      if (
        drawMaxCert !== 'ALL' &&
        typeof item.content.effectiveBrAge === 'number' &&
        item.content.effectiveBrAge > drawMaxCert
      ) {
        return false;
      }
      if (
        drawMaxRuntime !== 'ALL' &&
        typeof item.content.runtimeMinutes === 'number' &&
        item.content.runtimeMinutes > drawMaxRuntime
      ) {
        return false;
      }
      return true;
    });
  }, [items, drawType, drawGenreId, drawMaxCert, drawMaxRuntime]);

  function handleRunDraw() {
    if (eligibleDrawItems.length === 0) {
      setDrawnItem(null);
      return;
    }
    const pool =
      eligibleDrawItems.length > 1 && drawnItem
        ? eligibleDrawItems.filter((it) => it.content.id !== drawnItem.content.id)
        : eligibleDrawItems;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    setDrawnItem(picked);
  }

  async function handleAddCatalogItemOptimistic(card: ContentCardDto) {
    if (wishlistIdSet.has(card.id)) return;
    setAddingCatalogId(card.id);
    setError(null);
    const optimisticItem: LibraryItemDto = {
      content: card,
      isWatched: false,
      inWishlist: true,
      isFavorite: false,
      liked: null,
      rating: null,
      effectiveRating: null,
      sessionAverageRating: null,
      sessionsCount: 0,
      note: null,
      watchedAddedAt: null,
      wishlistAddedAt: new Date().toISOString(),
      favoriteAddedAt: null,
    };
    setItems((prev) => [optimisticItem, ...prev]);
    setTotal((prev) => prev + 1);
    setFeedback(`"${card.title}" adicionado à Watchlist.`);
    try {
      let targetId = card.id;
      if (targetId <= 0 && card.tmdbId > 0) {
        const synced = await syncTmdbContent(card.type, card.tmdbId);
        targetId = synced.id;
        setItems((prev) =>
          prev.map((it) =>
            it.content.id === card.id
              ? { ...it, content: { ...it.content, id: targetId } }
              : it,
          ),
        );
      }
      await updateLibraryItem(targetId, { inWishlist: true });
      window.dispatchEvent(new Event(LIBRARY_UPDATED_EVENT));
    } catch (err) {
      setItems((prev) => prev.filter((it) => it.content.id !== card.id && it.content.tmdbId !== card.tmdbId));
      setTotal((prev) => Math.max(0, prev - 1));
      setError(err instanceof ApiError ? err.message : 'Não foi possível adicionar à Watchlist.');
    } finally {
      setAddingCatalogId(null);
    }
  }

  const releasedItems = useMemo(
    () => filteredItems.filter((item) => !isWatchlistItemUnreleased(item)),
    [filteredItems],
  );
  const unreleasedItems = useMemo(
    () => filteredItems.filter((item) => isWatchlistItemUnreleased(item)),
    [filteredItems],
  );
  const featuredCards = useMemo(() => releasedItems.slice(0, 3), [releasedItems]);
  const savedForLater = useMemo(() => releasedItems.slice(3), [releasedItems]);

  async function handleConfirmWatched(rating: number | null) {
    if (!pendingMarkWatched) return;
    const item = pendingMarkWatched;
    setBusyId(item.content.id);
    setError(null);
    const liked = rating !== null ? classifyRatingBucket(rating) : true;
    try {
      await updateLibraryItem(item.content.id, {
        isWatched: true,
        liked,
        ...(rating !== null ? { rating } : {}),
        inWishlist: false,
      });
      setPendingMarkWatched(null);
      setSelectedBucketRating(null);
      setFeedback(
        rating !== null
          ? `"${item.content.title}" marcado como assistido com ${rating}/${MAX_RATING_BUCKETS} ${rating === 1 ? 'balde' : 'baldes'}.`
          : `"${item.content.title}" marcado como assistido sem avaliação.`,
      );
      window.dispatchEvent(new Event(LIBRARY_UPDATED_EVENT));
      await loadWatchlist();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível atualizar o título.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveFromWatchlist(item: LibraryItemDto) {
    setBusyId(item.content.id);
    setError(null);
    try {
      await updateLibraryItem(item.content.id, { inWishlist: false });
      setLastRemovedItem(item);
      setFeedback(`"${item.content.title}" removido da Watchlist.`);
      window.dispatchEvent(new Event(LIBRARY_UPDATED_EVENT));
      await loadWatchlist();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível remover da Watchlist.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleUndoRemoveFromWatchlist() {
    if (!lastRemovedItem) return;
    const item = lastRemovedItem;
    setBusyId(item.content.id);
    setError(null);
    try {
      await updateLibraryItem(item.content.id, { inWishlist: true });
      setLastRemovedItem(null);
      setFeedback(`"${item.content.title}" restaurado para a Watchlist.`);
      window.dispatchEvent(new Event(LIBRARY_UPDATED_EVENT));
      await loadWatchlist();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível restaurar o título.');
    } finally {
      setBusyId(null);
    }
  }

  if (authLoading) {
    return (
      <div className="space-y-6">
        <div className="h-24 animate-pulse rounded-[8px] bg-[var(--bg-elevated)]" />
        <div className="grid gap-6 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-96 animate-pulse rounded-[8px] bg-[var(--bg-elevated)]" />
          ))}
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="AINDA HÁ TANTO PARA VER"
          title="Watchlist"
          subtitle="Uma boa história guardada para o momento certo."
        />
        <div className="space-y-4 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-6">
          <p className="text-[14px] text-[var(--text-muted)]">
            Entre na sua conta para organizar os filmes e séries que você quer assistir depois.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/login"
              className="touch-manipulation rounded-[6px] bg-[var(--primary)] px-5 py-2.5 text-[13px] font-bold text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]"
            >
              Entrar
            </Link>
            <Link
              href="/cadastro"
              className="touch-manipulation rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-2.5 text-[13px] font-semibold text-[var(--text)]"
            >
              Criar conta
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const displayedCount = filteredItems.length;

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow="AINDA HÁ TANTO PARA VER"
        title="Watchlist"
        subtitle="Uma boa história guardada para o momento certo."
        actions={
          <>
            {filteredItems.length > 0 ? (
              <span className="inline-flex h-[42px] items-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-[12px] font-semibold text-[var(--text-muted)]">
                {filteredItems.length}
                {total > items.length ? ` de ${total}` : ''} itens · ~
                {Math.max(
                  1,
                  Math.round(
                    filteredItems.reduce((sum, it) => sum + (it.content.runtimeMinutes ?? 100), 0) / 60,
                  ),
                )}
                h
              </span>
            ) : null}
            <Link
              href="/historico"
              className="inline-flex h-[42px] touch-manipulation items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3.5 text-[12px] font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/45 hover:bg-[var(--bg-hover)]"
            >
              <History className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              <span>Histórico</span>
            </Link>
            <button
              type="button"
              disabled={filteredItems.length < 2 && items.length < 2}
              onClick={() => {
                const pool = (filteredItems.length >= 2 ? filteredItems : items).slice();
                for (let i = pool.length - 1; i > 0; i -= 1) {
                  const j = Math.floor(Math.random() * (i + 1));
                  [pool[i], pool[j]] = [pool[j], pool[i]];
                }
                const bracketSize = pool.length >= 16 ? 16 : pool.length >= 8 ? 8 : pool.length >= 4 ? 4 : 2;
                setBracketRound(pool.slice(0, bracketSize));
                setBracketNextRound([]);
                setBracketMatchIndex(0);
                setBracketChampion(null);
                setBracketOpen(true);
              }}
              className="inline-flex h-[42px] touch-manipulation items-center gap-2 rounded-[6px] border border-[var(--primary)]/50 bg-[var(--primary-tint)] px-4 text-[12px] font-bold text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/20 disabled:opacity-45"
            >
              <span>Mata-Mata 1×1</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawType(typeTab === 'MOVIE' || typeTab === 'SERIES' ? typeTab : 'ALL');
                setDrawOpen((prev) => !prev);
              }}
              aria-expanded={drawOpen}
              className="inline-flex h-[42px] touch-manipulation items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 text-[12px] font-bold text-[var(--text)] transition-colors hover:border-[var(--primary)]/45"
            >
              <Dices className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              <span>Sortear</span>
            </button>
            <Link
              href="/busca"
              className="inline-flex h-[42px] touch-manipulation items-center gap-2 rounded-[6px] bg-[var(--primary)] px-4 text-[12px] font-bold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Adicionar título</span>
            </Link>
          </>
        }
      />

      {typeTab !== 'ALERTS' ? (
        <div className="flex justify-end">
          <span className="text-[12px] font-semibold text-[var(--text-muted)]">
            {displayedCount} {displayedCount === 1 ? 'título' : 'títulos'}
          </span>
        </div>
      ) : null}

      {/* Pesquisa na Watchlist + Adição rápida do catálogo (Optimistic UI) */}
      {typeTab !== 'ALERTS' ? (
        <div className="space-y-3">
          <div className="relative max-w-lg">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pesquisar filmes e séries na Watchlist ou adicionar novos..."
              aria-label="Pesquisar filmes e séries na Watchlist"
              className="h-10 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] pl-10 pr-9 text-[12px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpar pesquisa da Watchlist"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          {normalizedSearch.length >= 2 && (searchingCatalog || catalogResults.length > 0) ? (
            <div className="space-y-2 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {searchingCatalog ? 'Buscando no catálogo...' : 'Resultados do catálogo'}
              </p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {catalogResults.map((card) => {
                  const alreadyIn = wishlistIdSet.has(card.id);
                  return (
                    <div
                      key={card.id}
                      className="flex items-center justify-between gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] p-2"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <img
                          src={getTmdbPosterUrl(card.posterPath, 'w342')}
                          alt={`Pôster de ${card.title}`}
                          loading="lazy"
                          decoding="async"
                          className="h-11 w-8 shrink-0 rounded-[3px] object-cover"
                        />
                        <div className="min-w-0">
                          <Link
                            href={`/conteudo/${card.id}`}
                            className="block truncate text-[12px] font-semibold text-[var(--text)] hover:text-[var(--primary)]"
                          >
                            {card.title}
                          </Link>
                          <p className="text-[10px] text-[var(--text-muted)]">
                            {card.type === 'SERIES' ? 'Série' : 'Filme'}
                            {card.releaseYear ? ` · ${card.releaseYear}` : ''}
                          </p>
                        </div>
                      </div>
                      {alreadyIn ? (
                        <Badge variant="primary">Na Watchlist</Badge>
                      ) : (
                        <Button
                          variant="primary"
                          disabled={addingCatalogId === card.id}
                          onClick={() => void handleAddCatalogItemOptimistic(card)}
                          className="shrink-0 px-2.5 py-1 text-[11px]"
                        >
                          Adicionar
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Sorteio integrado na Watchlist */}
      {drawOpen ? (
        <section
          aria-label="Sorteio integrado da Watchlist"
          className="space-y-4 rounded-[10px] border border-[var(--primary)]/35 bg-[var(--bg-elevated)] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Dices className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
              <h2 className="text-[16px] font-bold text-[var(--text)]">Sorteio da Watchlist</h2>
              <Badge variant="primary">{eligibleDrawItems.length} elegíveis</Badge>
            </div>
            <button
              type="button"
              onClick={() => setDrawOpen(false)}
              aria-label="Fechar sorteio"
              className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            {(
              [
                { value: 'ALL', label: 'Todos' },
                { value: 'MOVIE', label: 'Filme' },
                { value: 'SERIES', label: 'Série' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={drawType === opt.value}
                onClick={() => {
                  setDrawType(opt.value);
                  setDrawnItem(null);
                }}
                className={`rounded-[6px] border px-3 py-1 text-[11px] font-semibold transition-colors ${
                  drawType === opt.value
                    ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--text)]'
                    : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {opt.label}
              </button>
            ))}

            <select
              aria-label="Filtrar sorteio por gênero"
              value={drawGenreId}
              onChange={(e) => {
                setDrawGenreId(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value));
                setDrawnItem(null);
              }}
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-1 text-[11px] text-[var(--text)]"
            >
              <option value="ALL">Gênero: Todos</option>
              {availableDrawGenres.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar sorteio por classificação"
              value={drawMaxCert}
              onChange={(e) => {
                setDrawMaxCert(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value));
                setDrawnItem(null);
              }}
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-1 text-[11px] text-[var(--text)]"
            >
              <option value="ALL">Classificação: Todas</option>
              <option value="0">Livre</option>
              <option value="10">Até 10 anos</option>
              <option value="12">Até 12 anos</option>
              <option value="14">Até 14 anos</option>
              <option value="16">Até 16 anos</option>
              <option value="18">Até 18 anos</option>
            </select>

            <select
              aria-label="Filtrar sorteio por duração"
              value={drawMaxRuntime}
              onChange={(e) => {
                setDrawMaxRuntime(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value));
                setDrawnItem(null);
              }}
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-1 text-[11px] text-[var(--text)]"
            >
              <option value="ALL">Duração: Qualquer</option>
              <option value="90">Até 90 min</option>
              <option value="120">Até 120 min</option>
              <option value="150">Até 150 min</option>
            </select>

            <Button
              variant="primary"
              disabled={eligibleDrawItems.length === 0}
              onClick={handleRunDraw}
              className="ml-auto px-4 py-1.5 text-[12px]"
            >
              <Dices className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              {drawnItem ? 'Sortear outro' : 'Sortear agora'}
            </Button>
          </div>

          {drawnItem ? (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-[var(--primary)]/40 bg-[var(--bg)] p-4">
              <div className="flex items-center gap-3.5">
                <img
                  src={getTmdbPosterUrl(drawnItem.content.posterPath, 'w342')}
                  alt={`Pôster de ${drawnItem.content.title}`}
                  loading="lazy"
                  decoding="async"
                  className="h-20 w-14 rounded-[4px] object-cover"
                />
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--primary)]">
                    Título sorteado
                  </p>
                  <Link
                    href={`/conteudo/${drawnItem.content.id}`}
                    className="text-[17px] font-bold text-[var(--text)] hover:text-[var(--primary)]"
                  >
                    {drawnItem.content.title}
                  </Link>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    {drawnItem.content.type === 'SERIES' ? 'Série' : 'Filme'}
                    {drawnItem.content.releaseYear ? ` · ${drawnItem.content.releaseYear}` : ''}
                    {drawnItem.content.runtimeMinutes
                      ? ` · ${formatRuntimeHoursMinutes(drawnItem.content.runtimeMinutes)}`
                      : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="primary"
                  onClick={() => {
                    setPendingMarkWatched(drawnItem);
                    setSelectedBucketRating(null);
                  }}
                  className="px-3 py-1.5 text-[11px]"
                >
                  Já assisti
                </Button>
                <Link
                  href={`/conteudo/${drawnItem.content.id}`}
                  className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1.5 text-[11px] font-semibold text-[var(--text)] hover:border-[var(--primary)]/50"
                >
                  Ver detalhes
                </Link>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <AlertBanner variant="success" message={feedback} />
          </div>
          {lastRemovedItem ? (
            <Button
              variant="secondary"
              disabled={busyId !== null}
              onClick={() => void handleUndoRemoveFromWatchlist()}
              className="shrink-0"
            >
              Desfazer
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Abas underline + ordenação, direção e Grade/Lista */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)]">
        <div className="flex flex-wrap items-center gap-6 sm:gap-8" role="tablist" aria-label="Filtrar Watchlist">
          {(
            [
              { id: 'ALL', label: `Todos · ${counts.all}` },
              { id: 'MOVIE', label: `Filmes · ${counts.movies}` },
              { id: 'SERIES', label: `Séries · ${counts.series}` },
            ] as const
          ).map((tab) => {
            const active = typeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTypeTab(tab.id)}
                className={`relative pb-3.5 text-[12px] transition-colors ${
                  active
                    ? 'font-bold text-[var(--text)]'
                    : 'font-normal text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--primary)]"
                  />
                ) : null}
              </button>
            );
          })}
          <button
            type="button"
            role="tab"
            aria-selected={typeTab === 'ALERTS'}
            onClick={() => setTypeTab('ALERTS')}
            className={`relative inline-flex items-center gap-1.5 pb-3.5 text-[12px] transition-colors ${
              typeTab === 'ALERTS'
                ? 'font-bold text-[var(--text)]'
                : 'font-normal text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <Bell className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
            <span>Alertas de lançamento · {counts.alerts}</span>
            {typeTab === 'ALERTS' ? (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--primary)]"
              />
            ) : null}
          </button>
        </div>

        {typeTab !== 'ALERTS' ? (
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
              <span>Ordenar:</span>
              <select
                aria-label="Ordenar Watchlist por"
                value={sortBy}
                onChange={(e) => {
                  const next = e.target.value as LibrarySortBy;
                  setSortBy(next);
                  setOrder(next === 'title' ? 'asc' : 'desc');
                }}
                className="rounded-[5px] border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
              >
                <option value="addedAt">Adicionados recentemente</option>
                <option value="popularity">Mais populares</option>
                <option value="title">Ordem alfabética</option>
                <option value="releaseDate">Lançamento</option>
              </select>
            </label>

            <button
              type="button"
              aria-label={`Direção da ordenação: ${order === 'asc' ? 'Crescente' : 'Decrescente'}`}
              title={order === 'asc' ? 'Crescente (↑)' : 'Decrescente (↓)'}
              onClick={() => setOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
              className="inline-flex h-7 w-7 items-center justify-center rounded-[5px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text)] hover:border-[var(--primary)]/50"
            >
              {order === 'asc' ? (
                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>

            <div className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] p-0.5">
              <button
                type="button"
                aria-label="Visualização em grade"
                aria-pressed={viewMode === 'GRID'}
                onClick={() => setViewMode('GRID')}
                className={`rounded-[5px] p-1.5 ${
                  viewMode === 'GRID'
                    ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Visualização em lista"
                aria-pressed={viewMode === 'LIST'}
                onClick={() => setViewMode('LIST')}
                className={`rounded-[5px] p-1.5 ${
                  viewMode === 'LIST'
                    ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <ListIcon className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {typeTab !== 'ALERTS' && providers.length > 0 ? (
        <div className="space-y-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={radarLoading}
              aria-pressed={radarOnly}
              onClick={() => void handleToggleRadar()}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors ${
                radarOnly
                  ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                  : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <span>{radarLoading ? 'Consultando Radar...' : 'Disponível nos meus streamings (Radar)'}</span>
              {radarOnly && radarContentIds ? (
                <span className="rounded-full bg-[var(--primary)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--primary-foreground)]">
                  {filteredItems.length}
                </span>
              ) : null}
            </button>
          </div>
          <StreamingFilterBar
            providers={providers}
            selectedProviderIds={selectedProviderIds}
            myProviderIds={savedStreamingIds}
            onChange={setSelectedProviderIds}
            label="Filtrar Watchlist por streaming (BR)"
            compact
          />
        </div>
      ) : null}

      {typeTab === 'ALERTS' ? (
        loading && releaseAlerts.length === 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="h-36 animate-pulse rounded-[8px] bg-[var(--bg-elevated)]" />
            ))}
          </div>
        ) : releaseAlerts.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-6 py-14 text-center">
            <Bell className="h-8 w-8 text-[var(--primary)]" aria-hidden="true" />
            <h2 className="mt-3 font-display text-[28px] font-medium text-[var(--text)]">
              Nenhum alerta de lançamento ativo
            </h2>
            <p className="mt-1 max-w-md text-[13px] text-[var(--text-muted)]">
              Ative o sininho nos detalhes de filmes e séries futuros para acompanhar suas datas de estreia por aqui.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/busca?sort=releaseDate"
                className="rounded-[6px] bg-[var(--primary)] px-5 py-2.5 text-[12px] font-bold text-[var(--primary-foreground)]"
              >
                Explorar próximos lançamentos
              </Link>
            </div>
          </div>
        ) : (
          <section className="space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-4">
              <div>
                <h2 className="font-display text-[28px] font-medium leading-tight text-[var(--text)]">
                  Títulos com alerta de lançamento
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Acompanhe a data prevista e ative ou desative notificações de estreia diretamente no card.
                </p>
              </div>
              <Badge variant="primary">{counts.alerts} ativo(s)</Badge>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {releaseAlerts.map((alert) => {
                const isActive = activeAlertIds.has(alert.contentId);
                const isBusy = busyAlertId === alert.contentId;
                const formattedRelease = alert.content.releaseDate
                  ? new Intl.DateTimeFormat('pt-BR', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    }).format(new Date(`${alert.content.releaseDate.slice(0, 10)}T12:00:00Z`))
                  : 'Data a definir';
                return (
                  <article
                    key={alert.contentId}
                    className={`flex items-center justify-between gap-4 rounded-[8px] border p-4 transition-opacity ${
                      isActive
                        ? 'border-[var(--border)] bg-[var(--bg-elevated)]'
                        : 'border-dashed border-[var(--border)] bg-[var(--bg-elevated)]/60 opacity-80'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-4">
                      <Link href={`/conteudo/${alert.contentId}`} className="shrink-0">
                        <img
                          src={getTmdbPosterUrl(alert.content.posterPath, 'w342')}
                          alt={`Pôster de ${alert.content.title}`}
                          loading="lazy"
                          decoding="async"
                          className="h-[94px] w-[64px] rounded-[4px] border border-[var(--border)] object-cover"
                        />
                      </Link>
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge>{alert.content.type === 'SERIES' ? 'Série' : 'Filme'}</Badge>
                          {wishlistIdSet.has(alert.contentId) ? (
                            <Badge variant="primary">Na Watchlist</Badge>
                          ) : null}
                        </div>
                        <Link
                          href={`/conteudo/${alert.contentId}`}
                          className="block truncate text-[16px] font-semibold text-[var(--text)] hover:text-[var(--primary)]"
                        >
                          {alert.content.title}
                        </Link>
                        <p className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                          <Calendar className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                          <span>Estreia prevista: {formattedRelease}</span>
                        </p>
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant={isActive ? 'secondary' : 'ghost'}
                      disabled={isBusy}
                      aria-pressed={isActive}
                      onClick={() => void handleToggleAlert(alert.contentId, alert.content.title)}
                      className="h-9 shrink-0 px-3 text-xs"
                    >
                      {isActive ? (
                        <>
                          <BellRing className="mr-1.5 h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                          Alerta ativo
                        </>
                      ) : (
                        <>
                          <BellOff className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          Reativar
                        </>
                      )}
                    </Button>
                  </article>
                );
              })}
            </div>
          </section>
        )
      ) : loading && items.length === 0 ? (
        <div className="grid gap-6 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-[400px] animate-pulse rounded-[8px] bg-[var(--bg-elevated)]" />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-6 py-14 text-center">
          <Bookmark className="h-8 w-8 text-[var(--primary)]" aria-hidden="true" />
          <h2 className="mt-3 font-display text-[28px] font-medium text-[var(--text)]">
            {selectedProviderIds.length > 0
              ? 'Nenhum título salvo neste streaming'
              : normalizedSearch
                ? 'Nenhum título encontrado na Watchlist'
                : 'Sua Watchlist está livre'}
          </h2>
          <p className="mt-1 max-w-md text-[13px] text-[var(--text-muted)]">
            {selectedProviderIds.length > 0
              ? 'Nenhum título da sua Watchlist está disponível nos streamings selecionados no momento.'
              : 'Guarde filmes e séries interessantes pela Descoberta ou pela Busca para encontrá-los rapidamente aqui.'}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            {selectedProviderIds.length > 0 ? (
              <Button variant="secondary" onClick={() => setSelectedProviderIds([])}>
                Limpar filtro de streaming
              </Button>
            ) : null}
            <Link
              href="/descoberta"
              className="rounded-[6px] bg-[var(--primary)] px-5 py-2.5 text-[12px] font-bold text-[var(--primary-foreground)]"
            >
              Explorar Descoberta
            </Link>
            <Link
              href="/busca"
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-2.5 text-[12px] font-bold text-[var(--text)]"
            >
              Buscar no catálogo
            </Link>
          </div>
        </div>
      ) : viewMode === 'LIST' ? (
        <div className="space-y-8">
          {releasedItems.length > 0 ? (
            <section className="space-y-4">
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="font-display text-[28px] font-medium leading-tight text-[var(--text)]">
                  Lista de interesse
                </h2>
                <Badge>{releasedItems.length} na fila</Badge>
              </div>

              <div className="space-y-3">
                {releasedItems.map((item) => {
                  const isBusy = busyId === item.content.id;
                  const runtimeLabel = item.content.runtimeMinutes
                    ? formatRuntimeHoursMinutes(item.content.runtimeMinutes)
                    : '';
                  const showAlertBtn =
                    activeAlertIds.has(item.content.id) ||
                    ['RUMORED', 'PLANNED', 'IN_PRODUCTION', 'POST_PRODUCTION'].includes(
                      item.content.status,
                    );
                  return (
                    <article
                      key={item.content.id}
                      onPointerDown={() => startLongPress(item)}
                      onPointerUp={cancelLongPress}
                      onPointerLeave={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setQuickActionItem(libraryItemToContentCard(item));
                      }}
                      className="flex flex-col justify-between gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] p-3.5 sm:flex-row sm:items-center"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <Link href={`/conteudo/${item.content.id}`} className="shrink-0">
                          <img
                            src={getTmdbPosterUrl(item.content.posterPath, 'w342')}
                            alt={`Pôster de ${item.content.title}`}
                            loading="lazy"
                            decoding="async"
                            className="h-20 w-14 rounded-[5px] border border-[var(--border)] object-cover"
                          />
                        </Link>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge>{item.content.type === 'SERIES' ? 'Série' : 'Filme'}</Badge>
                            {item.content.releaseYear ? (
                              <span className="text-[11px] text-[var(--text-muted)]">
                                {item.content.releaseYear}
                              </span>
                            ) : null}
                            {runtimeLabel ? (
                              <span className="text-[11px] text-[var(--text-muted)]">
                                · {runtimeLabel}
                              </span>
                            ) : null}
                          </div>
                          <Link
                            href={`/conteudo/${item.content.id}`}
                            className="block truncate text-[15px] font-semibold text-[var(--text)] hover:text-[var(--primary)]"
                          >
                            {item.content.title}
                          </Link>
                          <p className="truncate text-[11px] text-[var(--text-muted)]">
                            {item.content.genres[0]?.name || 'Catálogo Claquet'}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                        {showAlertBtn ? (
                          <button
                            type="button"
                            disabled={busyAlertId === item.content.id}
                            aria-label={
                              activeAlertIds.has(item.content.id)
                                ? `Desativar alerta de ${item.content.title}`
                                : `Ativar alerta de ${item.content.title}`
                            }
                            aria-pressed={activeAlertIds.has(item.content.id)}
                            onClick={() => void handleToggleAlert(item.content.id, item.content.title)}
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                              activeAlertIds.has(item.content.id)
                                ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            {activeAlertIds.has(item.content.id) ? (
                              <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        ) : null}
                        <Button
                          variant="primary"
                          disabled={isBusy}
                          onClick={() => {
                            setSelectedBucketRating(null);
                            setPendingMarkWatched(item);
                          }}
                          className="px-3 py-1.5 text-[11px]"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Já assisti
                        </Button>
                        <Button
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => void handleRemoveFromWatchlist(item)}
                          className="px-3 py-1.5 text-[11px]"
                        >
                          Remover
                        </Button>
                        <button
                          type="button"
                          aria-label={`Ações rápidas para ${item.content.title}`}
                          onClick={() => setQuickActionItem(libraryItemToContentCard(item))}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)] hover:border-[var(--primary)]/50"
                        >
                          <MoreVertical className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {unreleasedItems.length > 0 ? (
            <section
              aria-label="Em Breve — Aguardando lançamento"
              className="space-y-4 rounded-[12px] border border-indigo-500/35 bg-[var(--bg-elevated)] p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Calendar className="h-5 w-5 text-indigo-400" aria-hidden="true" />
                  <h2 className="font-display text-[26px] font-medium leading-tight text-[var(--text)]">
                    Em Breve — Aguardando lançamento
                  </h2>
                </div>
                <Badge variant="primary">
                  {unreleasedItems.length} {unreleasedItems.length === 1 ? 'título' : 'títulos'}
                </Badge>
              </div>

              <div className="space-y-3">
                {unreleasedItems.map((item) => {
                  const isBusy = busyId === item.content.id;
                  const releaseLabel = formatWatchlistReleaseDate(item.content.releaseDate);
                  return (
                    <article
                      key={item.content.id}
                      onPointerDown={() => startLongPress(item)}
                      onPointerUp={cancelLongPress}
                      onPointerLeave={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setQuickActionItem(libraryItemToContentCard(item));
                      }}
                      className="flex flex-col justify-between gap-3 rounded-[10px] border border-indigo-500/25 bg-[var(--bg)] p-3.5 sm:flex-row sm:items-center"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <Link href={`/conteudo/${item.content.id}`} className="shrink-0">
                          <img
                            src={getTmdbPosterUrl(item.content.posterPath, 'w342')}
                            alt={`Pôster de ${item.content.title}`}
                            loading="lazy"
                            decoding="async"
                            className="h-20 w-14 rounded-[5px] border border-[var(--border)] object-cover"
                          />
                        </Link>
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge>{item.content.type === 'SERIES' ? 'Série' : 'Filme'}</Badge>
                            <span className="inline-flex items-center gap-1 rounded-[5px] bg-indigo-600 px-2 py-0.5 text-[11px] font-bold text-white">
                              <Calendar className="h-3 w-3" aria-hidden="true" />
                              {releaseLabel}
                            </span>
                          </div>
                          <Link
                            href={`/conteudo/${item.content.id}`}
                            className="block truncate text-[15px] font-semibold text-[var(--text)] hover:text-[var(--primary)]"
                          >
                            {item.content.title}
                          </Link>
                          <p className="truncate text-[11px] text-[var(--text-muted)]">
                            {item.content.genres[0]?.name || 'Catálogo Claquet'}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={busyAlertId === item.content.id}
                          aria-label={
                            activeAlertIds.has(item.content.id)
                              ? `Desativar alerta de ${item.content.title}`
                              : `Ativar alerta de ${item.content.title}`
                          }
                          aria-pressed={activeAlertIds.has(item.content.id)}
                          onClick={() => void handleToggleAlert(item.content.id, item.content.title)}
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                            activeAlertIds.has(item.content.id)
                              ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                              : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {activeAlertIds.has(item.content.id) ? (
                            <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                        <Button
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => void handleRemoveFromWatchlist(item)}
                          className="px-3 py-1.5 text-[11px]"
                        >
                          Remover
                        </Button>
                        <button
                          type="button"
                          aria-label={`Ações rápidas para ${item.content.title}`}
                          onClick={() => setQuickActionItem(libraryItemToContentCard(item))}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)] hover:border-[var(--primary)]/50"
                        >
                          <MoreVertical className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      ) : (
        <>
          {/* Seção principal: Para a sua próxima sessão */}
          {featuredCards.length > 0 ? (
            <section className="space-y-5">
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="font-display text-[31px] font-medium leading-tight text-[var(--text)]">
                  Para a sua próxima sessão
                </h2>
                <Badge>{releasedItems.length} na fila</Badge>
              </div>

              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {featuredCards.map((item) => {
                  const isBusy = busyId === item.content.id;
                  const heroImg =
                    getTmdbBackdropUrl(item.content.backdropPath, 'w780') ||
                    getTmdbPosterUrl(item.content.posterPath, 'w500');
                  return (
                    <article
                      key={item.content.id}
                      onPointerDown={() => startLongPress(item)}
                      onPointerUp={cancelLongPress}
                      onPointerLeave={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setQuickActionItem(libraryItemToContentCard(item));
                      }}
                      className="relative flex flex-col overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)]"
                    >
                      <div className="relative">
                        <Link href={`/conteudo/${item.content.id}`} className="block overflow-hidden">
                          <img
                            src={heroImg}
                            alt={`Imagem de ${item.content.title}`}
                            loading="lazy"
                            decoding="async"
                            className="h-[225px] w-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                          />
                        </Link>
                        <button
                          type="button"
                          aria-label={`Ações rápidas para ${item.content.title}`}
                          onClick={() => setQuickActionItem(libraryItemToContentCard(item))}
                          className="absolute right-2.5 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-elevated)]/90 text-[var(--text)] shadow-sm backdrop-blur-sm transition-colors hover:border-[var(--primary)] hover:bg-[var(--primary)] hover:text-[var(--primary-foreground)]"
                        >
                          <MoreVertical className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="flex flex-1 flex-col justify-between space-y-4 p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <Link
                              href={`/conteudo/${item.content.id}`}
                              className="font-display line-clamp-1 text-[25px] font-medium leading-snug text-[var(--text)] hover:text-[var(--primary)]"
                            >
                              {item.content.title}
                            </Link>
                            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                              {[
                                item.content.releaseYear ?? '—',
                                item.content.genres[0]?.name ||
                                  (item.content.type === 'SERIES' ? 'Série' : 'Filme'),
                              ].join(' · ')}
                            </p>
                          </div>
                          {(activeAlertIds.has(item.content.id) ||
                            ['RUMORED', 'PLANNED', 'IN_PRODUCTION', 'POST_PRODUCTION'].includes(
                              item.content.status,
                            )) ? (
                            <button
                              type="button"
                              disabled={busyAlertId === item.content.id}
                              aria-label={
                                activeAlertIds.has(item.content.id)
                                  ? `Desativar alerta de ${item.content.title}`
                                  : `Ativar alerta de ${item.content.title}`
                              }
                              aria-pressed={activeAlertIds.has(item.content.id)}
                              onClick={() => void handleToggleAlert(item.content.id, item.content.title)}
                              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors ${
                                activeAlertIds.has(item.content.id)
                                  ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                              }`}
                            >
                              {activeAlertIds.has(item.content.id) ? (
                                <BellRing className="h-4 w-4" aria-hidden="true" />
                              ) : (
                                <Bell className="h-4 w-4" aria-hidden="true" />
                              )}
                            </button>
                          ) : null}
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <Button
                            variant="primary"
                            disabled={isBusy}
                            onClick={() => {
                              setSelectedBucketRating(null);
                              setPendingMarkWatched(item);
                            }}
                            className="h-[42px] text-[12px]"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Já assisti
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={isBusy}
                            onClick={() => void handleRemoveFromWatchlist(item)}
                            className="h-[42px] text-[12px]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Remover
                          </Button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Seção secundária: Guardados para depois */}
          {savedForLater.length > 0 ? (
            <section className="space-y-5">
              <h2 className="font-display text-[28px] font-medium text-[var(--text)]">
                Guardados para depois
              </h2>

              <div className="grid gap-5 md:grid-cols-2">
                {savedForLater.map((item) => {
                  const isBusy = busyId === item.content.id;
                  return (
                    <article
                      key={item.content.id}
                      onPointerDown={() => startLongPress(item)}
                      onPointerUp={cancelLongPress}
                      onPointerLeave={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setQuickActionItem(libraryItemToContentCard(item));
                      }}
                      className="flex items-center justify-between gap-4 rounded-[7px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4"
                    >
                      <div className="flex min-w-0 items-center gap-4">
                        <Link href={`/conteudo/${item.content.id}`} className="shrink-0">
                          <img
                            src={getTmdbPosterUrl(item.content.posterPath, 'w342')}
                            alt={`Pôster de ${item.content.title}`}
                            loading="lazy"
                            decoding="async"
                            className="h-[94px] w-[64px] rounded-[4px] border border-[var(--border)] object-cover"
                          />
                        </Link>
                        <div className="min-w-0 space-y-1">
                          <Link
                            href={`/conteudo/${item.content.id}`}
                            className="block truncate text-[16px] font-semibold text-[var(--text)] hover:text-[var(--primary)]"
                          >
                            {item.content.title}
                          </Link>
                          <p className="truncate text-[11px] text-[var(--text-muted)]">
                            {[
                              item.content.releaseYear ?? '—',
                              item.content.genres[0]?.name || 'Catálogo',
                            ].join(' · ')}
                          </p>
                          <p className="text-[10px] font-medium text-[var(--primary)]">
                            Assistir mais tarde
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                        {(activeAlertIds.has(item.content.id) ||
                          ['RUMORED', 'PLANNED', 'IN_PRODUCTION', 'POST_PRODUCTION'].includes(
                            item.content.status,
                          )) ? (
                          <button
                            type="button"
                            disabled={busyAlertId === item.content.id}
                            aria-label={
                              activeAlertIds.has(item.content.id)
                                ? `Desativar alerta de ${item.content.title}`
                                : `Ativar alerta de ${item.content.title}`
                            }
                            aria-pressed={activeAlertIds.has(item.content.id)}
                            onClick={() => void handleToggleAlert(item.content.id, item.content.title)}
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                              activeAlertIds.has(item.content.id)
                                ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            {activeAlertIds.has(item.content.id) ? (
                              <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        ) : null}
                        <Button
                          variant="primary"
                          disabled={isBusy}
                          onClick={() => {
                            setSelectedBucketRating(null);
                            setPendingMarkWatched(item);
                          }}
                          className="px-3 py-1.5 text-[11px]"
                        >
                          Já assisti
                        </Button>
                        <Button
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => void handleRemoveFromWatchlist(item)}
                          className="px-3 py-1.5 text-[11px]"
                        >
                          Remover
                        </Button>
                        <button
                          type="button"
                          aria-label={`Ações rápidas para ${item.content.title}`}
                          onClick={() => setQuickActionItem(libraryItemToContentCard(item))}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)] hover:border-[var(--primary)]/50"
                        >
                          <MoreVertical className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Subcategoria dedicada: Em Breve — Aguardando lançamento */}
          {unreleasedItems.length > 0 ? (
            <section
              aria-label="Em Breve — Aguardando lançamento"
              className="space-y-5 rounded-[12px] border border-indigo-500/35 bg-[var(--bg-elevated)] p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Calendar className="h-5 w-5 text-indigo-400" aria-hidden="true" />
                  <h2 className="font-display text-[28px] font-medium leading-tight text-[var(--text)]">
                    Em Breve — Aguardando lançamento
                  </h2>
                </div>
                <Badge variant="primary">
                  {unreleasedItems.length} {unreleasedItems.length === 1 ? 'título' : 'títulos'}
                </Badge>
              </div>

              <div className="grid gap-5 md:grid-cols-2">
                {unreleasedItems.map((item) => {
                  const isBusy = busyId === item.content.id;
                  const releaseLabel = formatWatchlistReleaseDate(item.content.releaseDate);
                  return (
                    <article
                      key={item.content.id}
                      onPointerDown={() => startLongPress(item)}
                      onPointerUp={cancelLongPress}
                      onPointerLeave={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setQuickActionItem(libraryItemToContentCard(item));
                      }}
                      className="flex items-center justify-between gap-4 rounded-[8px] border border-indigo-500/25 bg-[var(--bg)] p-4"
                    >
                      <div className="flex min-w-0 items-center gap-4">
                        <Link href={`/conteudo/${item.content.id}`} className="shrink-0">
                          <img
                            src={getTmdbPosterUrl(item.content.posterPath, 'w342')}
                            alt={`Pôster de ${item.content.title}`}
                            loading="lazy"
                            decoding="async"
                            className="h-[94px] w-[64px] rounded-[4px] border border-[var(--border)] object-cover"
                          />
                        </Link>
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge>{item.content.type === 'SERIES' ? 'Série' : 'Filme'}</Badge>
                            <span className="inline-flex items-center gap-1 rounded-[5px] bg-indigo-600 px-2 py-0.5 text-[11px] font-bold text-white">
                              <Calendar className="h-3 w-3" aria-hidden="true" />
                              {releaseLabel}
                            </span>
                          </div>
                          <Link
                            href={`/conteudo/${item.content.id}`}
                            className="block truncate text-[16px] font-semibold text-[var(--text)] hover:text-[var(--primary)]"
                          >
                            {item.content.title}
                          </Link>
                          <p className="truncate text-[11px] text-[var(--text-muted)]">
                            {item.content.genres[0]?.name || 'Catálogo'}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={busyAlertId === item.content.id}
                          aria-label={
                            activeAlertIds.has(item.content.id)
                              ? `Desativar alerta de ${item.content.title}`
                              : `Ativar alerta de ${item.content.title}`
                          }
                          aria-pressed={activeAlertIds.has(item.content.id)}
                          onClick={() => void handleToggleAlert(item.content.id, item.content.title)}
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                            activeAlertIds.has(item.content.id)
                              ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                              : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {activeAlertIds.has(item.content.id) ? (
                            <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                        <Button
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => void handleRemoveFromWatchlist(item)}
                          className="px-3 py-1.5 text-[11px]"
                        >
                          Remover
                        </Button>
                        <button
                          type="button"
                          aria-label={`Ações rápidas para ${item.content.title}`}
                          onClick={() => setQuickActionItem(libraryItemToContentCard(item))}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)] hover:border-[var(--primary)]/50"
                        >
                          <MoreVertical className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}
        </>
      )}

      {typeTab !== 'ALERTS' && items.length < total ? (
        <div className="flex justify-center pt-2">
          <Button
            variant="secondary"
            disabled={loadingMore}
            onClick={() => void loadMoreWatchlist()}
          >
            {loadingMore
              ? 'Carregando mais...'
              : `Carregar mais (${items.length} de ${total})`}
          </Button>
        </div>
      ) : null}

      <Modal
        open={Boolean(pendingMarkWatched)}
        onClose={() => {
          setPendingMarkWatched(null);
          setSelectedBucketRating(null);
        }}
        title={pendingMarkWatched ? `Avaliar "${pendingMarkWatched.content.title}"` : ''}
      >
        {pendingMarkWatched ? (
          <div className="space-y-5">
            <p className="text-[12px] text-[var(--text-muted)]">
              Escolha sua avaliação de 1 a {MAX_RATING_BUCKETS} baldes de pipoca ou selecione &ldquo;Não avaliar&rdquo; para concluir.
            </p>

            <div className="flex flex-col items-center gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] p-4">
              <PopcornRating
                value={selectedBucketRating}
                onChange={(val) => setSelectedBucketRating(val)}
              />
              <div className="flex flex-wrap justify-center gap-1.5">
                {Array.from({ length: MAX_RATING_BUCKETS }, (_, i) => i + 1).map((bucket) => (
                  <button
                    key={bucket}
                    type="button"
                    aria-label={`Avaliar com ${bucket} ${bucket === 1 ? 'balde' : 'baldes'}`}
                    aria-pressed={selectedBucketRating === bucket}
                    onClick={() => setSelectedBucketRating(bucket)}
                    className={`h-8 w-8 rounded-[6px] border text-[12px] font-bold transition-colors ${
                      selectedBucketRating === bucket
                        ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                        : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)] hover:border-[var(--primary)]/60'
                    }`}
                  >
                    {bucket}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                variant="ghost"
                disabled={busyId !== null}
                onClick={() => {
                  setPendingMarkWatched(null);
                  setSelectedBucketRating(null);
                }}
              >
                Cancelar
              </Button>
              <Button
                variant="secondary"
                disabled={busyId !== null}
                onClick={() => void handleConfirmWatched(null)}
              >
                Não avaliar
              </Button>
              <Button
                variant="primary"
                disabled={busyId !== null || selectedBucketRating === null}
                onClick={() => {
                  if (selectedBucketRating !== null) {
                    void handleConfirmWatched(selectedBucketRating);
                  }
                }}
              >
                Confirmar avaliação
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={bracketOpen}
        onClose={() => setBracketOpen(false)}
        title="Mata-Mata da Noite · Torneio 1×1"
        description={
          bracketChampion
            ? 'Temos o campeão da sua sessão!'
            : bracketRound.length === 2
              ? 'Grande Final — escolha o vencedor da noite'
              : bracketRound.length === 4
                ? `Semifinal · Duelo ${bracketMatchIndex + 1} de 2`
                : `Rodada de ${bracketRound.length} · Duelo ${bracketMatchIndex + 1} de ${Math.floor(bracketRound.length / 2)}`
        }
      >
        {bracketChampion ? (
          <div className="space-y-4 text-center">
            <div className="mx-auto w-36 overflow-hidden rounded-[10px] border-2 border-[var(--primary)] shadow-lg">
              <img
                src={getTmdbPosterUrl(bracketChampion.content.posterPath, 'w342')}
                alt={bracketChampion.content.title}
                className="aspect-[2/3] w-full object-cover"
              />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--primary)]">
                Campeão da Noite
              </p>
              <h3 className="text-lg font-bold text-[var(--text)]">
                {bracketChampion.content.title}
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {bracketChampion.content.releaseYear ?? '—'}
                {bracketChampion.content.runtimeMinutes
                  ? ` · ${bracketChampion.content.runtimeMinutes} min`
                  : ''}
                {bracketChampion.content.tmdbRating
                  ? ` · ★ ${bracketChampion.content.tmdbRating.toFixed(1)}`
                  : ''}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <Link
                href={`/conteudo/${bracketChampion.content.id}`}
                onClick={() => setBracketOpen(false)}
                className="inline-flex h-9 items-center rounded-[6px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]"
              >
                Abrir título
              </Link>
              <Button
                variant="secondary"
                onClick={() => {
                  const pool = (filteredItems.length >= 2 ? filteredItems : items).slice();
                  for (let i = pool.length - 1; i > 0; i -= 1) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [pool[i], pool[j]] = [pool[j], pool[i]];
                  }
                  const bracketSize = pool.length >= 16 ? 16 : pool.length >= 8 ? 8 : pool.length >= 4 ? 4 : 2;
                  setBracketRound(pool.slice(0, bracketSize));
                  setBracketNextRound([]);
                  setBracketMatchIndex(0);
                  setBracketChampion(null);
                }}
              >
                Novo torneio
              </Button>
            </div>
          </div>
        ) : (
          (() => {
            const left = bracketRound[bracketMatchIndex * 2];
            const right = bracketRound[bracketMatchIndex * 2 + 1];
            if (!left || !right) return null;

            const pickWinner = (winner: LibraryItemDto) => {
              const updatedNext = [...bracketNextRound, winner];
              const totalMatches = Math.floor(bracketRound.length / 2);
              if (bracketMatchIndex + 1 < totalMatches) {
                setBracketNextRound(updatedNext);
                setBracketMatchIndex(bracketMatchIndex + 1);
              } else if (updatedNext.length === 1) {
                setBracketChampion(updatedNext[0]);
              } else {
                setBracketRound(updatedNext);
                setBracketNextRound([]);
                setBracketMatchIndex(0);
              }
            };

            return (
              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                {[left, right].map((contender) => (
                  <button
                    key={contender.content.id}
                    type="button"
                    onClick={() => pickWinner(contender)}
                    className="group flex flex-col overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--bg)] text-left transition-all hover:border-[var(--primary)] hover:shadow-md"
                  >
                    <img
                      src={getTmdbPosterUrl(contender.content.posterPath, 'w342')}
                      alt={contender.content.title}
                      className="aspect-[2/3] w-full object-cover"
                    />
                    <div className="flex flex-1 flex-col justify-between gap-2 p-3">
                      <div>
                        <p className="line-clamp-2 text-sm font-bold text-[var(--text)] group-hover:text-[var(--primary)]">
                          {contender.content.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                          {contender.content.releaseYear ?? '—'}
                          {contender.content.tmdbRating
                            ? ` · ★ ${contender.content.tmdbRating.toFixed(1)}`
                            : ''}
                        </p>
                      </div>
                      <span className="inline-flex w-full items-center justify-center rounded-[6px] bg-[var(--primary)]/15 py-1.5 text-xs font-bold text-[var(--primary)] group-hover:bg-[var(--primary)] group-hover:text-[var(--primary-foreground)]">
                        Escolher este
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            );
          })()
        )}
      </Modal>

      <QuickActionsSheet
        open={Boolean(quickActionItem)}
        onClose={() => setQuickActionItem(null)}
        item={quickActionItem}
        onItemUpdated={() => void loadWatchlist()}
        onHidden={() => void loadWatchlist()}
      />
    </div>
  );
}
