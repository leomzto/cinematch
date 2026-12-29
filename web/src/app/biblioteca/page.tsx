'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  BarChart3,
  Bell,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronRight,
  EyeOff,
  Film,
  FolderHeart,
  Heart,
  History,
  LayoutGrid,
  List as ListIcon,
  MoreVertical,
  PauseCircle,
  Plus,
  Search,
  Settings,
  Star,
  ThumbsDown,
  ThumbsUp,
  Tv,
  X,
} from 'lucide-react';
import {
  classifyRatingBucket,
  formatRuntimeHoursMinutes,
  MAX_RATING_BUCKETS,
} from '@claquet/shared';
import { CollectionCoverPreview } from '@/components/collections/CollectionCoverPreview';
import { MarkWatchedModal } from '@/components/content/MarkWatchedModal';
import { PosterCard, libraryItemToContentCard } from '@/components/content/PosterCard';
import { QuickActionsSheet } from '@/components/content/QuickActionsSheet';
import { RemoveWatchedModal } from '@/components/content/RemoveWatchedModal';
import { StreamingFilterBar } from '@/components/content/StreamingFilterBar';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { RatingSegments } from '@/components/ui/RatingSegments';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  getCollections,
  getLibrary,
  getLibrarySummary,
  getProviders,
  getTmdbPosterUrl,
  removeWatchedFromLibrary,
  updateLibraryItem,
  updateSettings,
} from '@/lib/api';
import { extractUiPrefsFromSettings, loadLocalUiPrefs } from '@/lib/preferences';
import type {
  CollectionSummaryDto,
  ContentCardDto,
  ContentType,
  LibraryItemDto,
  LibrarySortBy,
  LibrarySummaryDto,
  LibraryTab,
  SortOrder,
  StreamingProviderDto,
  ViewMode,
} from '@/lib/types';

type TypeFilter = 'ALL' | ContentType;

const TAB_OPTIONS: Array<{ id: LibraryTab; label: string }> = [
  { id: 'watched', label: 'Assistidos' },
  { id: 'wishlist', label: 'Lista de interesse' },
  { id: 'favorites', label: 'Favoritos' },
  { id: 'rated', label: 'Avaliações' },
];

type LikedFilter = 'ALL' | 'LIKED' | 'DISLIKED';

const SORT_OPTIONS: Array<{ value: LibrarySortBy; label: string }> = [
  { value: 'addedAt', label: 'Data de adição' },
  { value: 'title', label: 'Título' },
  { value: 'rating', label: 'Nota' },
  { value: 'popularity', label: 'Popularidade' },
  { value: 'releaseDate', label: 'Data de lançamento' },
  { value: 'runtime', label: 'Duração' },
];

interface CarouselPosterItemProps {
  item: ContentCardDto;
  showRating: boolean;
  showWatchedBadge: boolean;
  onQuickActions: (card: ContentCardDto) => void;
}

function CarouselPosterItem({
  item,
  showRating,
  showWatchedBadge,
  onQuickActions,
}: CarouselPosterItemProps) {
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const longPressRef = useRef(false);
  const userRating = item.userState?.rating ?? item.userState?.effectiveRating ?? null;
  const isWatched = Boolean(item.userState?.isWatched);

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startRef.current = null;
  }

  useEffect(() => {
    return () => clearTimer();
  }, []);

  return (
    <div
      onPointerDown={(event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        longPressRef.current = false;
        startRef.current = { x: event.clientX, y: event.clientY };
        timerRef.current = window.setTimeout(() => {
          longPressRef.current = true;
          onQuickActions(item);
          clearTimer();
        }, 450);
      }}
      onPointerMove={(event) => {
        if (!startRef.current) return;
        if (
          Math.abs(event.clientX - startRef.current.x) > 10 ||
          Math.abs(event.clientY - startRef.current.y) > 10
        ) {
          clearTimer();
        }
      }}
      onPointerUp={clearTimer}
      onPointerCancel={clearTimer}
      onContextMenu={(event) => {
        event.preventDefault();
        clearTimer();
        onQuickActions(item);
      }}
      className="group relative w-[124px] shrink-0 select-none sm:w-[140px]"
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] transition-colors group-hover:border-[var(--primary)]/60">
        <Link
          href={`/conteudo/${item.id}`}
          onClick={(e) => {
            if (longPressRef.current) {
              e.preventDefault();
              longPressRef.current = false;
            }
          }}
          className="block h-full w-full"
        >
          <img
            src={getTmdbPosterUrl(item.posterPath, 'w342')}
            alt={`Pôster de ${item.title}`}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        </Link>

        <button
          type="button"
          aria-label={`Ações rápidas para ${item.title}`}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onQuickActions(item);
          }}
          className="absolute right-1.5 top-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-elevated)]/90 text-[var(--text)] shadow-sm backdrop-blur-sm transition-colors hover:border-[var(--primary)] hover:bg-[var(--primary)] hover:text-[var(--primary-foreground)]"
        >
          <MoreVertical className="h-3.5 w-3.5" aria-hidden="true" />
        </button>

        {showRating && userRating !== null ? (
          <span className="pointer-events-none absolute bottom-1.5 left-1.5 inline-flex items-center gap-0.5 rounded-full bg-[var(--primary)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--primary-foreground)] shadow">
            <Star className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
            {Number.isInteger(userRating) ? userRating : userRating.toFixed(1)}/6
          </span>
        ) : null}

        {showWatchedBadge && isWatched ? (
          <span
            aria-label="Assistido"
            className="pointer-events-none absolute bottom-1.5 right-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--success-text)] text-[var(--primary-foreground)] shadow"
          >
            <Check className="h-3 w-3" aria-hidden="true" />
          </span>
        ) : null}
      </div>

      <Link
        href={`/conteudo/${item.id}`}
        className="mt-1.5 block truncate text-[12px] font-semibold text-[var(--text)] hover:text-[var(--primary)]"
      >
        {item.title}
      </Link>
      {item.releaseYear ? (
        <p className="text-[10px] text-[var(--text-muted)]">{item.releaseYear}</p>
      ) : null}
    </div>
  );
}

export default function BibliotecaPage() {
  const { isAuthenticated, isLoading: authLoading, settings, setSettingsState } = useAuth();

  const [tab, setTab] = useState<LibraryTab>('watched');
  const [likedFilter, setLikedFilter] = useState<LikedFilter>('ALL');
  const [highRatedOnly, setHighRatedOnly] = useState(false);
  const [fiveToSixOnly, setFiveToSixOnly] = useState(false);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [sortBy, setSortBy] = useState<LibrarySortBy>('addedAt');
  const [order, setOrder] = useState<SortOrder>('desc');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [viewMode, setViewMode] = useState<ViewMode>('GRID');
  const [viewInitialized, setViewInitialized] = useState(false);

  const [providers, setProviders] = useState<StreamingProviderDto[]>([]);
  const [selectedProviderIds, setSelectedProviderIds] = useState<number[]>([]);

  const [items, setItems] = useState<LibraryItemDto[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const seqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [pendingMarkWatched, setPendingMarkWatched] = useState<LibraryItemDto | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<LibraryItemDto | null>(null);
  const [removingWatched, setRemovingWatched] = useState(false);
  const [quickActionItem, setQuickActionItem] = useState<ContentCardDto | null>(null);

  const [summary, setSummary] = useState<LibrarySummaryDto | null>(null);
  const [collections, setCollections] = useState<CollectionSummaryDto[]>([]);
  const listingSectionRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const uiPrefs = useMemo(
    () => (settings ? extractUiPrefsFromSettings(settings) : loadLocalUiPrefs()),
    [settings],
  );
  const savedStreamingIds = useMemo(
    () => (settings?.streamingProviders ?? []).map((sp) => sp.providerId),
    [settings],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const urlTab = params.get('tab');
    if (urlTab === 'watched' || urlTab === 'wishlist' || urlTab === 'favorites' || urlTab === 'rated') {
      setTab(urlTab);
    }
    const urlType = params.get('type');
    if (urlType === 'MOVIE' || urlType === 'SERIES' || urlType === 'ALL') {
      setTypeFilter(urlType);
    }
  }, []);

  const loadSummary = useCallback(async () => {
    if (!isAuthenticated || typeof getLibrarySummary !== 'function') return;
    const res = await getLibrarySummary().catch(() => null);
    if (res) {
      setSummary(res);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    void loadSummary();
  }, [isAuthenticated, loadSummary]);

  useEffect(() => {
    if (typeof getProviders !== 'function') return;
    let active = true;
    void getProviders()
      .then((list) => {
        if (active && Array.isArray(list)) {
          setProviders(list);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated || typeof getCollections !== 'function') return;
    let cancelled = false;
    getCollections({ includeDeleted: false })
      .then((res) => {
        if (!cancelled && Array.isArray(res)) {
          setCollections(res.slice(0, 3));
        }
      })
      .catch(() => {
        // Silencioso caso coleções não carreguem
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (settings && !viewInitialized) {
      setViewMode(settings.collectionViewMode ?? settings.listViewMode ?? 'GRID');
      setViewInitialized(true);
    }
  }, [settings, viewInitialized]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    const timer = window.setTimeout(() => {
      setDebouncedSearchQuery(trimmed);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const loadItems = useCallback(async () => {
    if (!isAuthenticated) return;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await getLibrary({
        tab,
        type: typeFilter === 'ALL' ? undefined : typeFilter,
        sortBy,
        order,
        page,
        limit: 24,
        providerIds: selectedProviderIds.length > 0 ? selectedProviderIds : undefined,
        q: debouncedSearchQuery || undefined,
        liked: tab === 'watched' && likedFilter !== 'ALL' ? likedFilter === 'LIKED' : undefined,
        minRating: tab === 'watched' ? (fiveToSixOnly ? 5 : highRatedOnly ? 4 : undefined) : undefined,
        signal: controller.signal,
      });
      if (seq !== seqRef.current || controller.signal.aborted) return;
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      if (seq !== seqRef.current || controller.signal.aborted) return;
      if (err instanceof Error && err.name === 'AbortError') return;
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar sua biblioteca.',
      );
    } finally {
      if (seq === seqRef.current && !controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [
    isAuthenticated,
    tab,
    typeFilter,
    sortBy,
    order,
    page,
    selectedProviderIds,
    debouncedSearchQuery,
    likedFilter,
    highRatedOnly,
    fiveToSixOnly,
  ]);

  useEffect(() => {
    setPage(1);
    if (tab !== 'watched') {
      setLikedFilter('ALL');
      setHighRatedOnly(false);
      setFiveToSixOnly(false);
    }
  }, [tab, typeFilter, sortBy, order, selectedProviderIds, debouncedSearchQuery, likedFilter, highRatedOnly, fiveToSixOnly]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const modalOpen = Boolean(pendingMarkWatched || pendingRemoval || quickActionItem);
      if (modalOpen) return;

      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName;
      const isEditable =
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA' ||
        tagName === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if (event.key === '/' && !isEditable) {
        if (searchInputRef.current) {
          event.preventDefault();
          searchInputRef.current.focus();
        }
        return;
      }

      if (event.key === 'Escape') {
        if (isEditable && target !== searchInputRef.current) return;
        if (target === searchInputRef.current) {
          setSearchQuery('');
          searchInputRef.current?.blur();
          return;
        }
        setSearchQuery('');
        setLikedFilter('ALL');
        setHighRatedOnly(false);
        setFiveToSixOnly(false);
        setTypeFilter('ALL');
        setSelectedProviderIds([]);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pendingMarkWatched, pendingRemoval, quickActionItem]);

  useEffect(() => {
    if (isAuthenticated) {
      void loadItems();
    }
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [isAuthenticated, loadItems]);

  function jumpToTab(nextTab: LibraryTab, nextType: TypeFilter = 'ALL') {
    setTab(nextTab);
    setTypeFilter(nextType);
    if (nextTab === 'rated' && sortBy === 'addedAt') {
      setSortBy('rating');
    }
    listingSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleToggleViewMode(nextMode: ViewMode) {
    setViewMode(nextMode);
    if (settings) {
      try {
        const updated = await updateSettings({
          collectionViewMode: nextMode,
          listViewMode: nextMode,
        });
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
        // Keep local preference even if background save fails
      }
    }
  }

  async function handleRatingChange(item: LibraryItemDto, nextRating: number | null) {
    setBusyId(item.content.id);
    setError(null);
    try {
      await updateLibraryItem(item.content.id, { rating: nextRating });
      setItems((prev) =>
        prev.map((row) =>
          row.content.id === item.content.id
            ? {
                ...row,
                rating: nextRating,
                effectiveRating: nextRating ?? row.sessionAverageRating ?? null,
                isWatched: nextRating !== null ? true : row.isWatched,
                liked: nextRating !== null ? classifyRatingBucket(nextRating) : row.liked,
              }
            : row,
        ),
      );
      setFeedback(
        nextRating
          ? `Nota principal de "${item.content.title}" atualizada para ${nextRating}/${MAX_RATING_BUCKETS} ${nextRating === 1 ? 'balde' : 'baldes'} (${classifyRatingBucket(nextRating) ? 'Gostei' : 'Não gostei'}).`
          : `Nota principal de "${item.content.title}" removida.`,
      );
      void loadSummary();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar avaliação.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleLiked(item: LibraryItemDto, value: boolean) {
    if (item.isWatched && item.liked === value) {
      setFeedback(
        'Títulos assistidos mantêm a tag Gostei ou Não gostei. Alterne entre elas ou remova de Assistidos.',
      );
      return;
    }
    const nextLiked = item.liked === value ? null : value;
    setBusyId(item.content.id);
    setError(null);
    try {
      await updateLibraryItem(
        item.content.id,
        nextLiked === null ? { liked: null } : { isWatched: true, liked: nextLiked },
      );
      setItems((prev) =>
        prev.map((row) =>
          row.content.id === item.content.id
            ? { ...row, liked: nextLiked, isWatched: nextLiked === null ? row.isWatched : true }
            : row,
        ),
      );
      setFeedback(
        nextLiked === true
          ? `"${item.content.title}" marcado como Gostei.`
          : nextLiked === false
            ? `"${item.content.title}" marcado como Não gostei.`
            : `Marcação de Gostei/Não gostei removida de "${item.content.title}".`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível atualizar a preferência.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleListFlag(
    item: LibraryItemDto,
    field: 'isFavorite' | 'isWatched',
  ) {
    const contentId = item.content.id;
    const nextValue = !item[field];

    if (field === 'isWatched' && !item.isWatched) {
      setPendingMarkWatched(item);
      return;
    }

    if (field === 'isWatched' && item.isWatched && item.content.type === 'MOVIE') {
      setPendingRemoval(item);
      return;
    }

    setBusyId(contentId);
    setError(null);
    try {
      if (field === 'isWatched' && item.isWatched) {
        await removeWatchedFromLibrary(contentId);
      } else {
        await updateLibraryItem(contentId, { [field]: nextValue });
      }
      await Promise.all([loadItems(), loadSummary()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível atualizar a lista.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmMarkWatched(liked: boolean) {
    if (!pendingMarkWatched) return;
    const target = pendingMarkWatched;
    setBusyId(target.content.id);
    setError(null);
    try {
      await updateLibraryItem(target.content.id, { isWatched: true, liked });
      setPendingMarkWatched(null);
      setFeedback(
        `"${target.content.title}" marcado como Assistido (${liked ? 'Gostei' : 'Não gostei'}).`,
      );
      await Promise.all([loadItems(), loadSummary()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível marcar como assistido.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmRemoveWatched(removeFromFavorites: boolean) {
    if (!pendingRemoval) return;
    setRemovingWatched(true);
    setError(null);
    try {
      await removeWatchedFromLibrary(pendingRemoval.content.id, { removeFromFavorites });
      setFeedback(
        `"${pendingRemoval.content.title}" removido de Assistidos. Sessões, notas e histórico preservados.`,
      );
      setPendingRemoval(null);
      await Promise.all([loadItems(), loadSummary()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível remover de Assistidos.');
    } finally {
      setRemovingWatched(false);
    }
  }

  if (authLoading) {
    return (
      <div className="mx-auto max-w-2xl py-12 text-center text-sm text-[var(--text-muted)]">
        Carregando sessão...
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <Card className="mx-auto max-w-lg space-y-4 text-center">
        <h1 className="text-2xl font-bold text-[var(--text)]">Entre para acessar sua biblioteca</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Organize seus filmes e séries em Assistidos, Lista de interesse, Favoritos e Avaliações.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link
            href="/login"
            className="rounded-[6px] bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Entrar
          </Link>
          <Link
            href="/cadastro"
            className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-2.5 text-sm font-medium text-[var(--text)]"
          >
            Criar conta
          </Link>
        </div>
      </Card>
    );
  }

  const visibleItems = items.filter((item) => {
    if (tab === 'watched' && likedFilter !== 'ALL') {
      if (likedFilter === 'LIKED' ? item.liked !== true : item.liked !== false) return false;
    }
    const effectiveRating = item.rating ?? item.effectiveRating;
    if (tab === 'watched' && highRatedOnly && (typeof effectiveRating !== 'number' || effectiveRating < 4)) {
      return false;
    }
    if (tab === 'watched' && fiveToSixOnly && (typeof effectiveRating !== 'number' || effectiveRating < 5)) {
      return false;
    }
    return true;
  });

  const counts = summary?.counts;
  const recentSeries = summary?.recentSeries ?? [];
  const recentMovies = summary?.recentMovies ?? [];

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="MEU CINEMA · TUDO O QUE FICOU COM VOCÊ"
        title="Minha coleção"
        subtitle="Suas histórias, avaliações e listas organizadas do seu jeito."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/busca"
              className="inline-flex h-[40px] touch-manipulation items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/50 hover:bg-[var(--bg-hover)]"
            >
              <Search className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
              <span>Busca</span>
            </Link>
            <Link
              href="/estatisticas"
              className="inline-flex h-[40px] touch-manipulation items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/50 hover:bg-[var(--bg-hover)]"
            >
              <BarChart3 className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
              <span>Estatísticas</span>
            </Link>
            <Link
              href="/configuracoes"
              className="inline-flex h-[40px] touch-manipulation items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/50 hover:bg-[var(--bg-hover)]"
            >
              <Settings className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
              <span>Configurações</span>
            </Link>
            <Link
              href="/colecoes"
              className="inline-flex h-[40px] touch-manipulation items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-3.5 text-[12px] font-bold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Criar lista</span>
            </Link>
          </div>
        }
      />

      {/* Hub "Meu Cinema" */}
      <section aria-label="Hub Meu Cinema" className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          {/* Bloco agrupado "Biblioteca" */}
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)] p-2">
            <div className="flex items-center justify-between px-3 pb-2 pt-1.5">
              <h2 className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Biblioteca
              </h2>
              <span className="text-[11px] text-[var(--text-muted)]">Acesso rápido</span>
            </div>
            <div className="divide-y divide-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => jumpToTab('watched')}
                className="flex w-full touch-manipulation items-center justify-between rounded-[8px] px-3 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="flex items-center gap-2.5 text-[13px] font-medium text-[var(--text)]">
                  <CheckCircle2 className="h-4 w-4 text-[var(--success-text)]" aria-hidden="true" />
                  <span>Assistido</span>
                </span>
                <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-muted)]">
                  <span>{counts?.watched ?? 0}</span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => jumpToTab('wishlist')}
                className="flex w-full touch-manipulation items-center justify-between rounded-[8px] px-3 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="flex items-center gap-2.5 text-[13px] font-medium text-[var(--text)]">
                  <Bookmark className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  <span>Lista de interesse</span>
                </span>
                <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-muted)]">
                  <span>{counts?.wishlist ?? 0}</span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </button>

              <Link
                href="/colecoes"
                className="flex w-full items-center justify-between rounded-[8px] px-3 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="flex items-center gap-2.5 text-[13px] font-medium text-[var(--text)]">
                  <FolderHeart className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  <span>Coleções</span>
                </span>
                <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-muted)]">
                  <span>{counts?.collections ?? collections.length}</span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </Link>

              <button
                type="button"
                onClick={() => jumpToTab('favorites')}
                className="flex w-full items-center justify-between rounded-[8px] px-3 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="flex items-center gap-2.5 text-[13px] font-medium text-[var(--text)]">
                  <Heart className="h-4 w-4 text-[var(--danger-text)]" aria-hidden="true" />
                  <span>Favoritos</span>
                </span>
                <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-muted)]">
                  <span>{counts?.favorites ?? 0}</span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => jumpToTab('rated')}
                className="flex w-full items-center justify-between rounded-[8px] px-3 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="flex items-center gap-2.5 text-[13px] font-medium text-[var(--text)]">
                  <Star className="h-4 w-4 text-[var(--star)]" aria-hidden="true" />
                  <span>Avaliações</span>
                </span>
                <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-muted)]">
                  <span>{counts?.rated ?? 0}</span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </button>
            </div>
          </div>

          {/* Carrosséis Minhas séries & Meus filmes */}
          <div className="min-w-0 space-y-5">
            <div className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <Link
                  href="/series"
                  className="inline-flex items-center gap-1.5 text-[14px] font-bold text-[var(--text)] hover:text-[var(--primary)]"
                >
                  <Tv className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  <span>Minhas séries</span>
                  <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                </Link>
                <Link
                  href="/series"
                  className="text-[11px] font-semibold text-[var(--primary)] hover:underline"
                >
                  Abrir acompanhamento
                </Link>
              </div>
              {recentSeries.length > 0 ? (
                <div className="scrollbar-none flex gap-3 overflow-x-auto pb-1">
                  {recentSeries.map((card) => (
                    <CarouselPosterItem
                      key={card.id}
                      item={card}
                      showRating={uiPrefs.posterShowRating}
                      showWatchedBadge={uiPrefs.posterShowWatchedBadge}
                      onQuickActions={setQuickActionItem}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-[12px] text-[var(--text-muted)]">
                  Acompanhe suas séries em progresso ou descubra novas histórias em{' '}
                  <Link href="/series" className="font-semibold text-[var(--primary)] hover:underline">
                    Minhas séries
                  </Link>
                  .
                </p>
              )}
            </div>

            <div className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => jumpToTab('watched', 'MOVIE')}
                  className="inline-flex items-center gap-1.5 text-[14px] font-bold text-[var(--text)] hover:text-[var(--primary)]"
                >
                  <Film className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  <span>Meus filmes</span>
                  <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => jumpToTab('watched', 'MOVIE')}
                  className="text-[11px] font-semibold text-[var(--primary)] hover:underline"
                >
                  Filtrar filmes
                </button>
              </div>
              {recentMovies.length > 0 ? (
                <div className="scrollbar-none flex gap-3 overflow-x-auto pb-1">
                  {recentMovies.map((card) => (
                    <CarouselPosterItem
                      key={card.id}
                      item={card}
                      showRating={uiPrefs.posterShowRating}
                      showWatchedBadge={uiPrefs.posterShowWatchedBadge}
                      onQuickActions={setQuickActionItem}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-[12px] text-[var(--text-muted)]">
                  Os filmes assistidos recentemente aparecem aqui com acesso rápido às ações.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Seção Gerenciar: 2x2 mobile, 4 colunas desktop */}
        <div className="space-y-2.5">
          <h2 className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Gerenciar
          </h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Link
              href="/series?status=ABANDONED"
              className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] p-3.5 transition-colors hover:border-[var(--primary)]/50 hover:bg-[var(--bg-hover)]"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
                  <PauseCircle className="h-3.5 w-3.5 shrink-0 text-[var(--danger-text)]" aria-hidden="true" />
                  <span className="truncate text-[12px] font-semibold text-[var(--text)]">
                    Abandonado
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">Séries pausadas/paradas</p>
              </div>
              <Badge variant="default">{counts?.abandonedSeries ?? 0}</Badge>
            </Link>

            <Link
              href="/watchlist?tab=alerts"
              className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] p-3.5 transition-colors hover:border-[var(--primary)]/50 hover:bg-[var(--bg-hover)]"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
                  <Bell className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                  <span className="truncate text-[12px] font-semibold text-[var(--text)]">
                    Lembretes
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">Alertas de estreia</p>
              </div>
              <Badge variant="primary">{counts?.releaseAlerts ?? 0}</Badge>
            </Link>

            <Link
              href="/configuracoes#cfg-conta"
              className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] p-3.5 transition-colors hover:border-[var(--primary)]/50 hover:bg-[var(--bg-hover)]"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
                  <EyeOff className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                  <span className="truncate text-[12px] font-semibold text-[var(--text)]">
                    Não tenho interesse
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">Títulos bloqueados</p>
              </div>
              <Badge variant="default">{counts?.blocked ?? 0}</Badge>
            </Link>

            <Link
              href="/historico"
              className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] p-3.5 transition-colors hover:border-[var(--primary)]/50 hover:bg-[var(--bg-hover)]"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
                  <History className="h-3.5 w-3.5 shrink-0 text-[var(--success-text)]" aria-hidden="true" />
                  <span className="truncate text-[12px] font-semibold text-[var(--text)]">
                    Assistidos recentemente
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">Histórico &amp; Diário</p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* Pesquisa em todas as categorias da coleção */}
      <div className="relative max-w-md" ref={listingSectionRef} id="biblioteca-listagem">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
          aria-hidden="true"
        />
        <input
          ref={searchInputRef}
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Pesquisar filmes e séries na sua coleção..."
          aria-label="Pesquisar filmes e séries na coleção"
          className="h-10 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] pl-10 pr-9 text-[12px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
        />
        {searchQuery ? (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Limpar pesquisa da coleção"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Abas estilo Figma underline + controles */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 border-b border-[var(--border)] lg:flex-row lg:items-end lg:justify-between">
          <div role="tablist" aria-label="Listas da biblioteca" className="flex flex-wrap gap-6 sm:gap-8">
            {TAB_OPTIONS.map((opt) => {
              const active = tab === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(opt.id)}
                  className={`relative pb-3.5 text-[12px] transition-colors ${
                    active
                      ? 'font-bold text-[var(--text)]'
                      : 'font-normal text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {opt.label}
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--primary)]"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pb-2.5">
            <div className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] p-0.5">
              {(
                [
                  { value: 'ALL', label: 'Todos' },
                  { value: 'MOVIE', label: 'Filmes' },
                  { value: 'SERIES', label: 'Séries' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={typeFilter === opt.value}
                  onClick={() => setTypeFilter(opt.value)}
                  className={`rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    typeFilter === opt.value
                      ? 'bg-[var(--primary-tint)] font-bold text-[var(--text)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <label className="sr-only" htmlFor="library-sort-by">
              Ordenar por
            </label>
            <select
              id="library-sort-by"
              aria-label="Ordenar por"
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value as LibrarySortBy)}
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1.5 text-[11px] font-medium text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  Ordenar: {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
              aria-label={`Direção da ordenação: ${order === 'desc' ? 'Decrescente' : 'Crescente'}`}
              title={order === 'desc' ? 'Decrescente' : 'Crescente'}
              className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text)] hover:border-[var(--primary)]/45"
            >
              <ArrowDownUp className="h-3.5 w-3.5" aria-hidden="true" />
              {order === 'desc' ? 'Desc' : 'Asc'}
            </button>

            <div className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] p-0.5">
              <button
                type="button"
                aria-label="Visualização em grade"
                aria-pressed={viewMode === 'GRID'}
                onClick={() => void handleToggleViewMode('GRID')}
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
                onClick={() => void handleToggleViewMode('LIST')}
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
        </div>

        {providers.length > 0 ? (
          <div className="rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] p-3.5">
            <StreamingFilterBar
              providers={providers}
              selectedProviderIds={selectedProviderIds}
              myProviderIds={savedStreamingIds}
              onChange={setSelectedProviderIds}
              label="Filtrar coleção por streaming (BR)"
              compact
            />
          </div>
        ) : null}

        {tab === 'watched' ? (
          <div
            className="flex flex-wrap items-center gap-2"
            aria-label="Filtrar assistidos por Gostei ou Não gostei"
          >
            <span className="text-[11px] font-medium text-[var(--text-muted)]">Reação:</span>
            {(
              [
                { value: 'ALL', label: 'Todos' },
                { value: 'LIKED', label: 'Gostei' },
                { value: 'DISLIKED', label: 'Não gostei' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={likedFilter === opt.value}
                onClick={() => setLikedFilter(opt.value)}
                className={`inline-flex items-center gap-1 rounded-[5px] border px-3 py-1 text-[11px] font-semibold transition-colors ${
                  likedFilter === opt.value
                    ? opt.value === 'LIKED'
                      ? 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]'
                      : opt.value === 'DISLIKED'
                        ? 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]'
                        : 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--text)]'
                    : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {opt.value === 'LIKED' ? <ThumbsUp className="h-3 w-3" aria-hidden="true" /> : null}
                {opt.value === 'DISLIKED' ? (
                  <ThumbsDown className="h-3 w-3" aria-hidden="true" />
                ) : null}
                {opt.label}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={highRatedOnly}
              onClick={() => {
                setHighRatedOnly((prev) => !prev);
                setFiveToSixOnly(false);
              }}
              className={`inline-flex items-center gap-1 rounded-[5px] border px-3 py-1 text-[11px] font-semibold transition-colors ${
                highRatedOnly
                  ? 'border-[var(--gold)]/60 bg-[var(--gold-tint)] text-[var(--gold)]'
                  : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              Nota ≥ 4/6
            </button>
            <button
              type="button"
              aria-pressed={fiveToSixOnly}
              onClick={() => {
                setFiveToSixOnly((prev) => !prev);
                setHighRatedOnly(false);
              }}
              className={`inline-flex items-center gap-1 rounded-[5px] border px-3 py-1 text-[11px] font-semibold transition-colors ${
                fiveToSixOnly
                  ? 'border-[var(--gold)]/60 bg-[var(--gold-tint)] text-[var(--gold)]'
                  : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              5–6 baldes
            </button>
          </div>
        ) : null}
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {loading ? (
        <Card className="py-12 text-center text-[13px] text-[var(--text-muted)]">
          Carregando títulos da sua coleção...
        </Card>
      ) : visibleItems.length === 0 ? (
        <Card className="space-y-3 py-10 text-center">
          <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
            {items.length === 0
              ? 'Nenhum título nesta lista ainda'
              : 'Nenhum título encontrado com esse filtro'}
          </h2>
          <p className="text-[13px] text-[var(--text-muted)]">
            {tab === 'rated'
              ? 'Avalie seus filmes e séries com baldes de pipoca para reuni-los aqui.'
              : 'Explore a Descoberta para adicionar filmes e séries à sua biblioteca.'}
          </p>
          <div className="pt-2">
            <Link
              href="/descoberta"
              className="inline-flex rounded-[6px] bg-[var(--primary)] px-4 py-2 text-[12px] font-bold text-[var(--primary-foreground)]"
            >
              Ir para Descoberta
            </Link>
          </div>
        </Card>
      ) : (
        <div
          className={
            viewMode === 'GRID'
              ? 'grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
              : 'flex flex-col gap-3'
          }
        >
          {visibleItems.map((item) => {
            const { content } = item;
            const isBusy = busyId === content.id;
            const displayRating = item.rating ?? item.effectiveRating;
            const runtimeLabel = content.runtimeMinutes
              ? formatRuntimeHoursMinutes(content.runtimeMinutes)
              : '';

            return (
              <Card
                key={content.id}
                className={
                  viewMode === 'LIST'
                    ? 'flex flex-col gap-4 p-4 sm:flex-row sm:items-center'
                    : 'flex flex-col justify-between gap-4 p-4'
                }
              >
                <div className={viewMode === 'LIST' ? 'flex flex-1 gap-4' : 'space-y-3'}>
                  {viewMode === 'GRID' ? (
                    <PosterCard
                      item={libraryItemToContentCard(item)}
                      showSubtitle={false}
                      onQuickActions={setQuickActionItem}
                    />
                  ) : (
                    <Link
                      href={`/conteudo/${content.id}`}
                      className="block shrink-0 overflow-hidden rounded-[6px]"
                    >
                      <img
                        src={getTmdbPosterUrl(content.posterPath, 'w342')}
                        alt={`Pôster de ${content.title}`}
                        loading="lazy"
                        decoding="async"
                        className="h-28 w-20 rounded-[5px] object-cover"
                      />
                    </Link>
                  )}

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge>{content.type === 'MOVIE' ? 'Filme' : 'Série'}</Badge>
                        <BrAgeBadge age={content.effectiveBrAge} />
                        {item.isWatched && item.liked === true ? (
                          <Badge variant="success" className="inline-flex items-center gap-1">
                            <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                            Gostei
                          </Badge>
                        ) : item.isWatched && item.liked === false ? (
                          <Badge variant="danger" className="inline-flex items-center gap-1">
                            <ThumbsDown className="h-3 w-3" aria-hidden="true" />
                            Não gostei
                          </Badge>
                        ) : null}
                        {content.tmdbRating ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--star)]">
                            <Star className="h-3 w-3 fill-[var(--star)]" aria-hidden="true" />
                            {content.tmdbRating.toFixed(1)}
                          </span>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        aria-label={`Abrir ações rápidas para ${content.title}`}
                        onClick={() => setQuickActionItem(libraryItemToContentCard(item))}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] transition-colors hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
                      >
                        <MoreVertical className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    <Link
                      href={`/conteudo/${content.id}`}
                      className="block truncate text-[16px] font-semibold text-[var(--text)] hover:text-[var(--primary)]"
                    >
                      {content.title}
                    </Link>

                    <p className="text-[11px] text-[var(--text-muted)]">
                      {[
                        content.releaseYear ?? null,
                        content.genres?.[0]?.name ?? null,
                        runtimeLabel || null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Detalhes na ficha'}
                    </p>

                    {tab === 'rated' && displayRating !== null ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--primary)]/35 bg-[var(--primary-tint)] px-3 py-2">
                        <span className="text-[11px] font-bold text-[var(--primary)]">
                          Nota em baldes: {Number.isInteger(displayRating) ? displayRating : displayRating.toFixed(1)}/{MAX_RATING_BUCKETS}
                        </span>
                        <RatingSegments value={displayRating} showLabel={false} />
                      </div>
                    ) : (
                      <RatingSegments value={displayRating} />
                    )}

                    {/* N2/T3: Nota principal separada da média das sessões */}
                    <div className="space-y-1 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-medium text-[var(--text-muted)]">
                          Sua nota:
                        </span>
                        <PopcornRating
                          size="sm"
                          value={item.rating}
                          disabled={isBusy}
                          label={`Nota principal de ${content.title}`}
                          onChange={(next) => void handleRatingChange(item, next)}
                        />
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Média das sessões:{' '}
                        <strong className="text-[var(--text)]">
                          {item.sessionAverageRating !== null && item.sessionAverageRating !== undefined
                            ? `${item.sessionAverageRating.toFixed(1)}/${MAX_RATING_BUCKETS} baldes`
                            : 'Sem sessões avaliadas'}
                        </strong>
                        {item.rating === null && item.effectiveRating !== null
                          ? ` (Efetiva: ${item.effectiveRating.toFixed(1)})`
                          : ''}
                      </p>
                    </div>
                  </div>
                </div>

                <div
                  className={
                    viewMode === 'LIST'
                      ? 'flex flex-wrap items-center gap-2 sm:justify-end'
                      : 'flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3'
                  }
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-pressed={item.isWatched}
                      onClick={() => void handleToggleListFlag(item, 'isWatched')}
                      className={`inline-flex items-center gap-1 rounded-[5px] border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        item.isWatched
                          ? 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]'
                          : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Assistido
                    </button>
                    {item.isWatched ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-pressed={item.liked === true}
                          onClick={() => void handleToggleLiked(item, true)}
                          className={`inline-flex items-center gap-1 rounded-[5px] border px-2 py-1 text-[11px] font-medium transition-colors ${
                            item.liked === true
                              ? 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]'
                              : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                          Gostei
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-pressed={item.liked === false}
                          onClick={() => void handleToggleLiked(item, false)}
                          className={`inline-flex items-center gap-1 rounded-[5px] border px-2 py-1 text-[11px] font-medium transition-colors ${
                            item.liked === false
                              ? 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]'
                              : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          <ThumbsDown className="h-3 w-3" aria-hidden="true" />
                          Não gostei
                        </button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-pressed={item.isFavorite}
                      onClick={() => void handleToggleListFlag(item, 'isFavorite')}
                      className={`inline-flex items-center gap-1 rounded-[5px] border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        item.isFavorite
                          ? 'border-[var(--primary)]/50 bg-[var(--primary-tint)] text-[var(--primary)]'
                          : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Heart className="h-3 w-3" aria-hidden="true" />
                      Favorito
                    </button>
                  </div>

                  <Link
                    href={`/conteudo/${content.id}`}
                    className="text-[11px] font-semibold text-[var(--primary)] hover:underline"
                  >
                    Detalhes →
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Coleções que contam uma história */}
      {collections.length > 0 ? (
        <section className="space-y-5 pt-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="font-display text-[30px] font-medium text-[var(--text)]">
              Coleções que contam uma história
            </h2>
            <Link
              href="/colecoes"
              className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--primary)]"
            >
              Ver todas as listas →
            </Link>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            {collections.map((col) => (
              <Link
                key={col.id}
                href={`/colecoes/${col.id}`}
                className="group overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] transition-colors hover:border-[var(--primary)]/45"
              >
                <CollectionCoverPreview
                  name={col.name}
                  coverUrl={col.coverUrl}
                  previewPosters={col.previewPosters}
                  className="h-[154px] w-full"
                />
                <div className="space-y-1 p-4">
                  <h3 className="font-display text-[22px] font-medium text-[var(--text)] group-hover:text-[var(--primary)]">
                    {col.name}
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {col.itemCount} {col.itemCount === 1 ? 'título' : 'títulos'} ·{' '}
                    {col.shareToken ? 'Pública' : 'Privada'}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {total > 24 ? (
        <div className="flex items-center justify-between rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-3 text-sm">
          <span className="text-[var(--text-muted)]">
            Mostrando página {page} de {Math.max(1, Math.ceil(total / 24))} ({total} itens)
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              disabled={page <= 1 || loading}
              onClick={() => setPage((prev) => Math.max(1, prev - 1))}
            >
              Anterior
            </Button>
            <Button
              variant="secondary"
              disabled={page >= Math.ceil(total / 24) || loading}
              onClick={() => setPage((prev) => prev + 1)}
            >
              Próxima
            </Button>
          </div>
        </div>
      ) : null}

      <MarkWatchedModal
        open={Boolean(pendingMarkWatched)}
        title={pendingMarkWatched?.content.title ?? ''}
        isSubmitting={Boolean(pendingMarkWatched && busyId === pendingMarkWatched.content.id)}
        onClose={() => setPendingMarkWatched(null)}
        onConfirm={handleConfirmMarkWatched}
      />

      <RemoveWatchedModal
        open={Boolean(pendingRemoval)}
        title={pendingRemoval?.content.title ?? ''}
        isFavorite={Boolean(pendingRemoval?.isFavorite)}
        isSubmitting={removingWatched}
        onClose={() => setPendingRemoval(null)}
        onConfirm={handleConfirmRemoveWatched}
      />

      <QuickActionsSheet
        open={Boolean(quickActionItem)}
        onClose={() => setQuickActionItem(null)}
        item={quickActionItem}
        onItemUpdated={() => {
          void loadItems();
          void loadSummary();
        }}
        onHidden={() => {
          void loadItems();
          void loadSummary();
        }}
      />
    </div>
  );
}
