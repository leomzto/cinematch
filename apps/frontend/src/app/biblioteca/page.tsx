'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownUp,
  CheckCircle2,
  Heart,
  LayoutGrid,
  List as ListIcon,
  Plus,
  Search,
  Star,
  ThumbsDown,
  ThumbsUp,
  Tv,
  X,
} from 'lucide-react';
import { classifyRatingBucket, MAX_RATING_BUCKETS } from '@cinematch/shared';
import { CollectionCoverPreview } from '@/components/collections/CollectionCoverPreview';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { RatingSegments } from '@/components/ui/RatingSegments';
import { MarkWatchedModal } from '@/components/content/MarkWatchedModal';
import { PosterCard, libraryItemToContentCard } from '@/components/content/PosterCard';
import { QuickActionsSheet } from '@/components/content/QuickActionsSheet';
import { RemoveWatchedModal } from '@/components/content/RemoveWatchedModal';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  getCollections,
  getLibrary,
  getTmdbPosterUrl,
  removeWatchedFromLibrary,
  updateLibraryItem,
  updateSettings,
} from '@/lib/api';
import type {
  CollectionSummaryDto,
  ContentCardDto,
  ContentType,
  LibraryItemDto,
  LibrarySortBy,
  LibraryTab,
  SortOrder,
  ViewMode,
} from '@/lib/types';

type TypeFilter = 'ALL' | ContentType;

const TAB_OPTIONS: Array<{ id: LibraryTab; label: string }> = [
  { id: 'watched', label: 'Assistidos' },
  { id: 'favorites', label: 'Favoritos' },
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

export default function BibliotecaPage() {
  const { isAuthenticated, isLoading: authLoading, settings, setSettingsState } = useAuth();

  const [tab, setTab] = useState<LibraryTab>('watched');
  const [likedFilter, setLikedFilter] = useState<LikedFilter>('ALL');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [sortBy, setSortBy] = useState<LibrarySortBy>('addedAt');
  const [order, setOrder] = useState<SortOrder>('desc');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [viewMode, setViewMode] = useState<ViewMode>('GRID');
  const [viewInitialized, setViewInitialized] = useState(false);

  const [items, setItems] = useState<LibraryItemDto[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [allSectionItems, setAllSectionItems] = useState<LibraryItemDto[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // N5 Remove Watched Modal & Mandatory Liked/Disliked Mark Watched Modal
  const [pendingMarkWatched, setPendingMarkWatched] = useState<LibraryItemDto | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<LibraryItemDto | null>(null);
  const [removingWatched, setRemovingWatched] = useState(false);
  const [quickActionItem, setQuickActionItem] = useState<ContentCardDto | null>(null);

  // Collections highlight
  const [collections, setCollections] = useState<CollectionSummaryDto[]>([]);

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

  const loadItems = useCallback(async () => {
    if (!isAuthenticated) return;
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
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar sua biblioteca.',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, tab, typeFilter, sortBy, order, page]);

  useEffect(() => {
    setPage(1);
    if (tab !== 'watched') {
      setLikedFilter('ALL');
    }
  }, [tab, typeFilter, sortBy, order]);

  useEffect(() => {
    if (isAuthenticated) {
      void loadItems();
    }
  }, [isAuthenticated, loadItems]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!isAuthenticated || !q) {
      setAllSectionItems([]);
      setSearchLoading(false);
      return;
    }
    let cancelled = false;
    setSearchLoading(true);
    Promise.all([
      getLibrary({ tab: 'watched', type: typeFilter === 'ALL' ? undefined : typeFilter, sortBy, order, page: 1, limit: 100 }),
      getLibrary({ tab: 'favorites', type: typeFilter === 'ALL' ? undefined : typeFilter, sortBy, order, page: 1, limit: 100 }),
      getLibrary({ tab: 'wishlist', type: typeFilter === 'ALL' ? undefined : typeFilter, sortBy, order, page: 1, limit: 100 }),
    ])
      .then((results) => {
        if (cancelled) return;
        const map = new Map<number, LibraryItemDto>();
        for (const res of results) {
          for (const item of res?.items ?? []) {
            if (!map.has(item.content.id)) {
              map.set(item.content.id, item);
            }
          }
        }
        setAllSectionItems(Array.from(map.values()));
      })
      .catch(() => {
        if (!cancelled) setAllSectionItems([]);
      })
      .finally(() => {
        if (!cancelled) setSearchLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, searchQuery, typeFilter, sortBy, order]);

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

    // N5: Removing a movie from Assistidos requires confirmation modal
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
      await loadItems();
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
      await loadItems();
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
      await loadItems();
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
          Organize seus filmes e séries em Assistidos e Favoritos com avaliações e sessões.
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

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const baseItems = normalizedQuery
    ? (allSectionItems.length > 0 ? allSectionItems : items).filter((item) => {
        const title = item.content.title.toLowerCase();
        const original = (item.content.originalTitle ?? '').toLowerCase();
        return title.includes(normalizedQuery) || original.includes(normalizedQuery);
      })
    : items;

  const visibleItems =
    !normalizedQuery && tab === 'watched' && likedFilter !== 'ALL'
      ? baseItems.filter((item) => (likedFilter === 'LIKED' ? item.liked === true : item.liked === false))
      : baseItems;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="TUDO O QUE FICOU COM VOCÊ"
        title="Minha coleção"
        subtitle="Suas histórias, organizadas do seu jeito."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/series"
              className="inline-flex h-[42px] items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-4 text-[12px] font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/50 hover:bg-[var(--bg-muted)]"
            >
              <Tv className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              <span>Minhas séries</span>
            </Link>
            <Link
              href="/colecoes"
              className="inline-flex h-[42px] items-center gap-2 rounded-[6px] bg-[var(--primary)] px-4 text-[12px] font-bold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Criar lista</span>
            </Link>
          </div>
        }
      />

      {/* Pesquisa em todas as categorias da coleção */}
      <div className="relative max-w-md">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
          aria-hidden="true"
        />
        <input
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
          <div role="tablist" aria-label="Listas da biblioteca" className="flex flex-wrap gap-8">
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
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1.5 text-[11px] font-medium text-[var(--text)] focus:border-[var(--gold)] focus:outline-none"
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
              className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text)] hover:border-[var(--gold)]/45"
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
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-400'
                      : opt.value === 'DISLIKED'
                        ? 'border-[var(--danger-text)]/40 bg-[var(--danger-bg)] text-[var(--danger-text)]'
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
          </div>
        ) : null}
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {loading || searchLoading ? (
        <Card className="py-12 text-center text-[13px] text-[var(--text-muted)]">
          {searchLoading
            ? 'Buscando títulos em toda a sua coleção...'
            : 'Carregando títulos da sua coleção...'}
        </Card>
      ) : visibleItems.length === 0 ? (
        <Card className="space-y-3 py-10 text-center">
          <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
            {items.length === 0
              ? 'Nenhum título nesta lista ainda'
              : 'Nenhum título assistido com esse filtro'}
          </h2>
          <p className="text-[13px] text-[var(--text-muted)]">
            Explore a Descoberta para adicionar filmes e séries a Assistidos ou Favoritos.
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
                    <Link href={`/conteudo/${content.id}`} className="block shrink-0 overflow-hidden rounded-[6px]">
                      <img
                        src={getTmdbPosterUrl(content.posterPath, 'w342')}
                        alt={`Pôster de ${content.title}`}
                        className="h-28 w-20 rounded-[5px] object-cover"
                      />
                    </Link>
                  )}

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge>{content.type === 'MOVIE' ? 'Filme' : 'Série'}</Badge>
                      <BrAgeBadge age={content.effectiveBrAge} />
                      {item.isWatched && item.liked === true ? (
                        <Badge className="inline-flex items-center gap-1 border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
                          <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                          Gostei
                        </Badge>
                      ) : item.isWatched && item.liked === false ? (
                        <Badge className="inline-flex items-center gap-1 border-[var(--danger-text)]/40 bg-[var(--danger-bg)] text-[var(--danger-text)]">
                          <ThumbsDown className="h-3 w-3" aria-hidden="true" />
                          Não gostei
                        </Badge>
                      ) : null}
                      {content.tmdbRating ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--gold)]">
                          <Star className="h-3 w-3 fill-[var(--gold)]" aria-hidden="true" />
                          {content.tmdbRating.toFixed(1)}
                        </span>
                      ) : null}
                    </div>

                    <Link
                      href={`/conteudo/${content.id}`}
                      className="block truncate text-[16px] font-semibold text-[var(--text)] hover:text-[var(--gold)]"
                    >
                      {content.title}
                    </Link>

                    <p className="text-[11px] text-[var(--text-muted)]">
                      {[
                        content.releaseYear ?? null,
                        content.genres?.[0]?.name ?? null,
                        content.runtimeMinutes ? `${content.runtimeMinutes} min` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Detalhes na ficha'}
                    </p>

                    <RatingSegments value={item.rating ?? item.effectiveRating} />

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
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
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
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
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
                              ? 'border-[var(--danger-text)]/40 bg-[var(--danger-bg)] text-[var(--danger-text)]'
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
                          ? 'border-[var(--primary)]/50 bg-[var(--primary-tint)] text-[var(--gold)]'
                          : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Heart className="h-3 w-3" aria-hidden="true" />
                      Favorito
                    </button>
                  </div>

                  <Link
                    href={`/conteudo/${content.id}`}
                    className="text-[11px] font-semibold text-[var(--gold)] hover:underline"
                  >
                    Detalhes →
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Coleções que contam uma história (Figma 04) */}
      {collections.length > 0 ? (
        <section className="space-y-5 pt-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="font-display text-[30px] font-medium text-[var(--text)]">
              Coleções que contam uma história
            </h2>
            <Link
              href="/colecoes"
              className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--gold)]"
            >
              Ver todas as listas →
            </Link>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            {collections.map((col) => (
              <Link
                key={col.id}
                href={`/colecoes/${col.id}`}
                className="group overflow-hidden rounded-[8px] border border-[var(--border)]/70 bg-[var(--bg-elevated)] transition-colors hover:border-[var(--gold)]/45"
              >
                <CollectionCoverPreview
                  name={col.name}
                  coverUrl={col.coverUrl}
                  previewPosters={col.previewPosters}
                  className="h-[154px] w-full"
                />
                <div className="space-y-1 p-4">
                  <h3 className="font-display text-[22px] font-medium text-[var(--text)] group-hover:text-[var(--gold)]">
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

      {/* N5 Confirmation Modal */}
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
        onItemUpdated={() => void loadItems()}
        onHidden={() => void loadItems()}
      />
    </div>
  );
}
