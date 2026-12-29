'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Bookmark,
  Calendar,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  FolderPlus,
  Heart,
  Layers,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Share2,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { classifyRatingBucket, formatEpisodeCode } from '@claquet/shared';
import { LIBRARY_UPDATED_EVENT } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/Button';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { ExternalRatingsStrip } from '@/components/content/ExternalRatingsStrip';
import {
  ApiError,
  activateReleaseAlert,
  addCollectionItem,
  createBlock,
  createCollection,
  createSession,
  deactivateReleaseAlert,
  getCollectionDetail,
  getCollections,
  getReleaseAlerts,
  getSeriesProgress,
  getTmdbPosterUrl,
  markAllSeriesWatched,
  removeCollectionItem,
  removeWatchedFromLibrary,
  syncTmdbContent,
  updateEpisodeProgress,
  updateLibraryItem,
} from '@/lib/api';
import { loadLocalUiPrefs } from '@/lib/preferences';
import type {
  CollectionSummaryDto,
  ContentCardDto,
  ContentDetailDto,
  SeriesProgressDto,
} from '@/lib/types';

export interface QuickActionsSheetProps {
  open: boolean;
  onClose: () => void;
  item: ContentCardDto | null;
  isAuthenticated?: boolean;
  mode?: 'default' | 'trends';
  onItemUpdated?: (updated: ContentCardDto) => void;
  onHidden?: (contentId: number) => void;
}

const BUCKET_OPTIONS = [1, 2, 3, 4, 5, 6] as const;
const UNRELEASED_STATUSES = new Set([
  'RUMORED',
  'PLANNED',
  'IN_PRODUCTION',
  'POST_PRODUCTION',
]);

function isItemUnreleased(item: ContentCardDto | null): boolean {
  if (!item) return false;
  if (item.status && UNRELEASED_STATUSES.has(item.status)) {
    return true;
  }
  if (!item.releaseDate) {
    return false;
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  return item.releaseDate.slice(0, 10) > todayIso;
}

function formatActionError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.statusCode === 401) {
      return 'Entre na sua conta para salvar esta ação.';
    }
    return err.message;
  }
  return fallback;
}

export function QuickActionsSheet({
  open,
  onClose,
  item,
  isAuthenticated = true,
  mode = 'default',
  onItemUpdated,
  onHidden,
}: QuickActionsSheetProps) {
  const [localItem, setLocalItem] = useState<ContentCardDto | null>(item);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [releaseAlertActive, setReleaseAlertActive] = useState(false);

  const [showRatingPicker, setShowRatingPicker] = useState(false);
  const [showCollectionsView, setShowCollectionsView] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [watchedDateInput, setWatchedDateInput] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [removeAlsoFavorites, setRemoveAlsoFavorites] = useState(false);
  const [showMoreActions, setShowMoreActions] = useState(false);

  const [seriesProgress, setSeriesProgress] = useState<SeriesProgressDto | null>(null);
  const [collections, setCollections] = useState<CollectionSummaryDto[]>([]);
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [memberCollectionIds, setMemberCollectionIds] = useState<Set<string>>(() => new Set());
  const [newCollectionName, setNewCollectionName] = useState('');
  const [uiPrefs] = useState(() => loadLocalUiPrefs());

  const isUnreleased = isItemUnreleased(localItem);

  useEffect(() => {
    setLocalItem(item);
    setBusyAction(null);
    setStatusMessage(null);
    setErrorMessage(null);
    setShowRatingPicker(false);
    setShowCollectionsView(false);
    setShowDatePicker(false);
    setConfirmRemoveOpen(false);
    setRemoveAlsoFavorites(false);
    setShowMoreActions(false);
    setNewCollectionName('');
    setSeriesProgress(null);
    setWatchedDateInput(new Date().toISOString().slice(0, 10));
  }, [item, open]);

  useEffect(() => {
    if (!open || !localItem || !isUnreleased || !isAuthenticated || !localItem.id || localItem.id <= 0) {
      setReleaseAlertActive(false);
      return;
    }
    if (typeof getReleaseAlerts !== 'function') return;
    let active = true;
    void getReleaseAlerts()
      .then((alerts) => {
        if (!active || !Array.isArray(alerts)) return;
        setReleaseAlertActive(alerts.some((a) => a.contentId === localItem.id));
      })
      .catch(() => {
        // Ignora erro caso visitante não esteja autenticado
      });
    return () => {
      active = false;
    };
  }, [open, localItem, isUnreleased, isAuthenticated]);

  useEffect(() => {
    if (
      !open ||
      !localItem ||
      localItem.type !== 'SERIES' ||
      !isAuthenticated ||
      !localItem.id ||
      localItem.id <= 0 ||
      isUnreleased ||
      mode === 'trends'
    ) {
      return;
    }
    if (typeof getSeriesProgress !== 'function') return;
    let active = true;
    void getSeriesProgress(localItem.id)
      .then((progress) => {
        if (active && progress) {
          setSeriesProgress(progress);
        }
      })
      .catch(() => {
        // Silencioso caso falhe ou mock parcial
      });
    return () => {
      active = false;
    };
  }, [open, localItem, isAuthenticated, isUnreleased, mode]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open || !localItem) return null;

  const currentItem = localItem;
  const userState = currentItem.userState ?? {
    isWatched: false,
    inWishlist: false,
    isFavorite: false,
    liked: null,
    rating: null,
    effectiveRating: null,
  };

  async function ensureContentId(): Promise<number> {
    if (currentItem.id && currentItem.id > 0) {
      return currentItem.id;
    }
    const synced = await syncTmdbContent(currentItem.type, currentItem.tmdbId);
    const merged: ContentCardDto = {
      ...currentItem,
      id: synced.id,
      userState: synced.userState ?? currentItem.userState,
    };
    setLocalItem(merged);
    onItemUpdated?.(merged);
    return synced.id;
  }

  function commitUpdatedState(
    patch: Partial<NonNullable<ContentCardDto['userState']>>,
    resolvedId?: number,
  ) {
    const nextItem: ContentCardDto = {
      ...currentItem,
      id: resolvedId ?? currentItem.id,
      userState: {
        isWatched: userState.isWatched,
        inWishlist: userState.inWishlist,
        isFavorite: userState.isFavorite,
        liked: userState.liked,
        rating: userState.rating,
        effectiveRating: patch.rating ?? userState.effectiveRating ?? null,
        ...patch,
      },
    };
    setLocalItem(nextItem);
    onItemUpdated?.(nextItem);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(LIBRARY_UPDATED_EVENT));
    }
  }

  async function handleToggleWatched() {
    if (!isAuthenticated) {
      setErrorMessage('Entre na sua conta para atualizar sua biblioteca.');
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);

    if (currentItem.id && currentItem.id > 0) {
      const previousItem = currentItem;
      const wasWatched = userState.isWatched;
      commitUpdatedState(
        wasWatched ? { isWatched: false } : { isWatched: true, inWishlist: false },
        currentItem.id,
      );
      setStatusMessage(wasWatched ? 'Removido de assistidos.' : 'Marcado como assistido.');
      try {
        if (wasWatched) {
          await removeWatchedFromLibrary(currentItem.id);
        } else {
          await updateLibraryItem(currentItem.id, { isWatched: true });
        }
      } catch (err) {
        setLocalItem(previousItem);
        onItemUpdated?.(previousItem);
        setStatusMessage(null);
        setErrorMessage(formatActionError(err, 'Não foi possível atualizar.'));
      }
      return;
    }

    setBusyAction('watched');
    try {
      const targetId = await ensureContentId();
      if (userState.isWatched) {
        await removeWatchedFromLibrary(targetId);
        commitUpdatedState({ isWatched: false }, targetId);
        setStatusMessage('Removido de assistidos.');
      } else {
        await updateLibraryItem(targetId, { isWatched: true });
        commitUpdatedState({ isWatched: true, inWishlist: false }, targetId);
        setStatusMessage('Marcado como assistido.');
      }
    } catch (err) {
      setErrorMessage(formatActionError(err, 'Não foi possível atualizar.'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveWatchedDate() {
    if (!isAuthenticated) {
      setErrorMessage('Entre na sua conta para registrar a data.');
      return;
    }
    if (!watchedDateInput) {
      setErrorMessage('Informe uma data válida.');
      return;
    }
    setBusyAction('watched-date');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const targetId = await ensureContentId();
      if (typeof createSession === 'function') {
        await createSession(targetId, {
          status: 'FINISHED',
          watchedAt: new Date(`${watchedDateInput}T12:00:00.000Z`).toISOString(),
          hasTime: false,
        });
      }
      commitUpdatedState({ isWatched: true, inWishlist: false }, targetId);
      setShowDatePicker(false);
      setStatusMessage('Data assistida registrada no histórico.');
    } catch (err) {
      setErrorMessage(formatActionError(err, 'Não foi possível salvar a data assistida.'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRewatch() {
    if (!isAuthenticated) {
      setErrorMessage('Entre na sua conta para registrar nova visualização.');
      return;
    }
    setBusyAction('rewatch');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const targetId = await ensureContentId();
      if (typeof createSession === 'function') {
        await createSession(targetId, {
          status: 'FINISHED',
          watchedAt: new Date().toISOString(),
          hasTime: false,
        });
      }
      commitUpdatedState({ isWatched: true, inWishlist: false }, targetId);
      setStatusMessage('Reassistido! Nova visualização adicionada ao histórico.');
    } catch (err) {
      setErrorMessage(formatActionError(err, 'Não foi possível registrar a revisão.'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmRemoveHistory(removeFromFavorites: boolean) {
    if (!isAuthenticated) {
      setErrorMessage('Entre na sua conta para remover do histórico.');
      return;
    }
    setBusyAction('remove-history');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const targetId = await ensureContentId();
      await removeWatchedFromLibrary(targetId, { removeFromFavorites });
      commitUpdatedState(
        {
          isWatched: false,
          isFavorite: removeFromFavorites ? false : userState.isFavorite,
        },
        targetId,
      );
      setConfirmRemoveOpen(false);
      setStatusMessage('Removido do histórico de assistidos.');
    } catch (err) {
      setErrorMessage(formatActionError(err, 'Não foi possível remover do histórico.'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleMarkNextEpisode() {
    if (!isAuthenticated) {
      setErrorMessage('Entre na sua conta para marcar episódios.');
      return;
    }
    setBusyAction('next-ep');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const targetId = await ensureContentId();
      let activeProgress = seriesProgress;
      if (!activeProgress && typeof getSeriesProgress === 'function') {
        activeProgress = await getSeriesProgress(targetId).catch(() => null);
        if (activeProgress) setSeriesProgress(activeProgress);
      }

      const nextEp =
        activeProgress?.nextEpisode ??
        activeProgress?.seasons
          .flatMap((s) => s.episodes.map((ep) => ({ ...ep, seasonNumber: s.seasonNumber })))
          .find((ep) => ep.isAired && !ep.watched) ??
        null;

      if (nextEp && typeof updateEpisodeProgress === 'function') {
        await updateEpisodeProgress(targetId, nextEp.id, { watched: true });
        if (typeof getSeriesProgress === 'function') {
          const updated = await getSeriesProgress(targetId).catch(() => null);
          if (updated) {
            setSeriesProgress(updated);
            commitUpdatedState({ isWatched: updated.completionPercent >= 100 }, targetId);
          }
        }
        const code = formatEpisodeCode(
          nextEp.seasonNumber,
          nextEp.episodeNumber,
          uiPrefs.episodeNumberFormat,
        );
        setStatusMessage(`${code} marcado como assistido.`);
      } else {
        await updateLibraryItem(targetId, { isWatched: true });
        commitUpdatedState({ isWatched: true, inWishlist: false }, targetId);
        setStatusMessage('Progresso da série atualizado.');
      }
    } catch (err) {
      setErrorMessage(formatActionError(err, 'Não foi possível marcar o próximo episódio.'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleMarkAllSeriesWatched() {
    if (!isAuthenticated) {
      setErrorMessage('Entre na sua conta para atualizar a série.');
      return;
    }
    setBusyAction('mark-all-series');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const targetId = await ensureContentId();
      if (typeof markAllSeriesWatched === 'function') {
        const updated = await markAllSeriesWatched(targetId);
        if (updated) setSeriesProgress(updated);
      } else {
        await updateLibraryItem(targetId, { isWatched: true });
      }
      commitUpdatedState({ isWatched: true, inWishlist: false }, targetId);
      setStatusMessage('Todos os episódios exibidos foram marcados como assistidos.');
    } catch (err) {
      setErrorMessage(formatActionError(err, 'Não foi possível marcar toda a série.'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleWishlist() {
    if (!isAuthenticated) {
      setErrorMessage('Entre na sua conta para editar sua Watchlist.');
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    const next = !userState.inWishlist;
    const msg = next ? 'Adicionado à Lista de interesse.' : 'Removido da Lista de interesse.';

    if (currentItem.id && currentItem.id > 0) {
      const previousItem = currentItem;
      commitUpdatedState({ inWishlist: next }, currentItem.id);
      setStatusMessage(msg);
      try {
        await updateLibraryItem(currentItem.id, { inWishlist: next });
      } catch (err) {
        setLocalItem(previousItem);
        onItemUpdated?.(previousItem);
        setStatusMessage(null);
        setErrorMessage(formatActionError(err, 'Não foi possível atualizar a lista.'));
      }
      return;
    }

    setBusyAction('wishlist');
    try {
      const targetId = await ensureContentId();
      await updateLibraryItem(targetId, { inWishlist: next });
      commitUpdatedState({ inWishlist: next }, targetId);
      setStatusMessage(msg);
    } catch (err) {
      setErrorMessage(formatActionError(err, 'Não foi possível atualizar a lista.'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleFavorite() {
    if (!isAuthenticated) {
      setErrorMessage('Entre na sua conta para gerenciar favoritos.');
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    const next = !userState.isFavorite;
    const msg = next ? 'Adicionado aos favoritos.' : 'Removido dos favoritos.';

    if (currentItem.id && currentItem.id > 0) {
      const previousItem = currentItem;
      commitUpdatedState({ isFavorite: next }, currentItem.id);
      setStatusMessage(msg);
      try {
        await updateLibraryItem(currentItem.id, { isFavorite: next });
      } catch (err) {
        setLocalItem(previousItem);
        onItemUpdated?.(previousItem);
        setStatusMessage(null);
        setErrorMessage(formatActionError(err, 'Não foi possível favoritar.'));
      }
      return;
    }

    setBusyAction('favorite');
    try {
      const targetId = await ensureContentId();
      await updateLibraryItem(targetId, { isFavorite: next });
      commitUpdatedState({ isFavorite: next }, targetId);
      setStatusMessage(msg);
    } catch (err) {
      setErrorMessage(formatActionError(err, 'Não foi possível favoritar.'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleReleaseAlert() {
    if (!isAuthenticated) {
      setErrorMessage('Entre na sua conta para ativar alertas de lançamento.');
      return;
    }
    setBusyAction('release-alert');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const targetId = await ensureContentId();
      if (releaseAlertActive) {
        await deactivateReleaseAlert(targetId);
        setReleaseAlertActive(false);
        setStatusMessage('Alerta de lançamento desativado.');
      } else {
        await activateReleaseAlert(targetId);
        setReleaseAlertActive(true);
        setStatusMessage('Alerta de lançamento ativado.');
      }
    } catch (err) {
      setErrorMessage(
        formatActionError(err, 'Não foi possível atualizar o alerta de lançamento.'),
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleQuickPopcornRating(buckets: number | null) {
    if (!isAuthenticated) {
      setErrorMessage('Entre na sua conta para avaliar em baldes.');
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);

    if (currentItem.id && currentItem.id > 0) {
      const previousItem = currentItem;
      if (buckets === null) {
        commitUpdatedState({ rating: null, effectiveRating: null }, currentItem.id);
        setStatusMessage('Nota removida.');
      } else {
        const liked = classifyRatingBucket(buckets);
        commitUpdatedState(
          { isWatched: true, rating: buckets, effectiveRating: buckets, liked, inWishlist: false },
          currentItem.id,
        );
        setStatusMessage(
          `Marcado como visto · ${buckets} ${buckets === 1 ? 'balde' : 'baldes'} (${liked ? 'Gostei' : 'Não gostei'}).`,
        );
      }
      try {
        if (buckets === null) {
          await updateLibraryItem(currentItem.id, { rating: null });
        } else {
          const liked = classifyRatingBucket(buckets);
          await updateLibraryItem(currentItem.id, { isWatched: true, rating: buckets, liked });
        }
      } catch (err) {
        setLocalItem(previousItem);
        onItemUpdated?.(previousItem);
        setStatusMessage(null);
        setErrorMessage(formatActionError(err, 'Não foi possível salvar a avaliação.'));
      }
      return;
    }

    setBusyAction(`popcorn-${buckets ?? 'clear'}`);
    try {
      const targetId = await ensureContentId();
      if (buckets === null) {
        await updateLibraryItem(targetId, { rating: null });
        commitUpdatedState({ rating: null, effectiveRating: null }, targetId);
        setStatusMessage('Nota removida.');
      } else {
        const liked = classifyRatingBucket(buckets);
        await updateLibraryItem(targetId, { isWatched: true, rating: buckets, liked });
        commitUpdatedState(
          { isWatched: true, rating: buckets, effectiveRating: buckets, liked, inWishlist: false },
          targetId,
        );
        setStatusMessage(
          `Marcado como visto · ${buckets} ${buckets === 1 ? 'balde' : 'baldes'} (${liked ? 'Gostei' : 'Não gostei'}).`,
        );
      }
    } catch (err) {
      setErrorMessage(formatActionError(err, 'Não foi possível salvar a avaliação.'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleQuickLike(liked: boolean) {
    if (!isAuthenticated) {
      setErrorMessage('Entre na sua conta para registrar sua opinião.');
      return;
    }
    setBusyAction(liked ? 'like' : 'dislike');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const targetId = await ensureContentId();
      const nextLiked = userState.liked === liked ? null : liked;
      await updateLibraryItem(targetId, { isWatched: true, liked: nextLiked });
      commitUpdatedState({ isWatched: true, liked: nextLiked, inWishlist: false }, targetId);
      setStatusMessage(
        nextLiked === null
          ? 'Opinião removida.'
          : nextLiked
            ? 'Marcado como visto · Gostei.'
            : 'Marcado como visto · Não gostei.',
      );
    } catch (err) {
      setErrorMessage(formatActionError(err, 'Não foi possível atualizar sua opinião.'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRateBuckets(buckets: number | null) {
    if (!isAuthenticated) {
      setErrorMessage('Entre na sua conta para avaliar em baldes.');
      return;
    }
    setBusyAction(`rate-${buckets ?? 'clear'}`);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const targetId = await ensureContentId();
      if (buckets === null) {
        await updateLibraryItem(targetId, { rating: null });
        commitUpdatedState({ rating: null, effectiveRating: null }, targetId);
        setStatusMessage('Avaliação removida.');
      } else {
        const liked = classifyRatingBucket(buckets);
        await updateLibraryItem(targetId, { isWatched: true, liked, rating: buckets });
        commitUpdatedState({ isWatched: true, liked, rating: buckets, inWishlist: false }, targetId);
        setStatusMessage(
          `Avaliação salva: ${buckets} ${buckets === 1 ? 'balde' : 'baldes'} de pipoca.`,
        );
      }
      setShowRatingPicker(false);
    } catch (err) {
      setErrorMessage(formatActionError(err, 'Não foi possível salvar a nota.'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleOpenCollections() {
    if (!isAuthenticated) {
      setErrorMessage('Entre na sua conta para organizar coleções.');
      return;
    }
    setShowCollectionsView(true);
    setCollectionsLoading(true);
    setErrorMessage(null);
    try {
      const list = await getCollections({ kind: 'MANUAL' });
      setCollections(list);
      const preselected = new Set<string>();
      const hasEmbeddedIds =
        list.length > 0 &&
        list.every((col) => Array.isArray((col as { itemContentIds?: unknown }).itemContentIds));
      if (hasEmbeddedIds && currentItem.id > 0) {
        for (const col of list) {
          const ids = (col as { itemContentIds?: number[] }).itemContentIds;
          if (ids?.includes(currentItem.id)) {
            preselected.add(col.id);
          }
        }
      } else if (typeof getCollectionDetail === 'function' && currentItem.id > 0) {
        const details = await Promise.all(
          list.map((col) => getCollectionDetail(col.id).catch(() => null)),
        );
        for (const det of details) {
          if (det?.items?.some((it) => it.contentId === currentItem.id)) {
            preselected.add(det.id);
          }
        }
      } else if (currentItem.posterPath) {
        for (const col of list) {
          if (col.previewPosters?.some((poster) => poster.includes(currentItem.posterPath!))) {
            preselected.add(col.id);
          }
        }
      }
      setMemberCollectionIds(preselected);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Não foi possível carregar suas coleções.',
      );
    } finally {
      setCollectionsLoading(false);
    }
  }

  async function handleToggleCollectionMembership(collection: CollectionSummaryDto) {
    setBusyAction(`col-${collection.id}`);
    setErrorMessage(null);
    try {
      const targetId = await ensureContentId();
      const isMember = memberCollectionIds.has(collection.id);
      if (isMember) {
        await removeCollectionItem(collection.id, targetId);
        setMemberCollectionIds((prev) => {
          const next = new Set(prev);
          next.delete(collection.id);
          return next;
        });
        setStatusMessage(`Removido de "${collection.name}".`);
      } else {
        await addCollectionItem(collection.id, targetId);
        setMemberCollectionIds((prev) => new Set(prev).add(collection.id));
        setStatusMessage(`Adicionado à coleção "${collection.name}".`);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Não foi possível atualizar a coleção.',
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateAndAddCollection() {
    const trimmed = newCollectionName.trim();
    if (!trimmed) return;
    setBusyAction('create-col');
    setErrorMessage(null);
    try {
      const targetId = await ensureContentId();
      const created = await createCollection({
        name: trimmed,
        kind: 'MANUAL',
        initialContentIds: [targetId],
      });
      setCollections((prev) => [created, ...prev]);
      setMemberCollectionIds((prev) => new Set(prev).add(created.id));
      setNewCollectionName('');
      setStatusMessage(`Coleção "${created.name}" criada com este título.`);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Não foi possível criar a coleção.',
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleShare() {
    setErrorMessage(null);
    let shareId = currentItem.id && currentItem.id > 0 ? currentItem.id : null;
    if (!shareId && isAuthenticated) {
      try {
        shareId = await ensureContentId();
      } catch {
        // fallback abaixo
      }
    }
    const detailPath = `/conteudo/${shareId ?? currentItem.tmdbId}`;
    const fullUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${detailPath}` : detailPath;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `${currentItem.title} — Claquet`,
          text: `Confira ${currentItem.title} no Claquet`,
          url: fullUrl,
        });
        setStatusMessage('Link compartilhado.');
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl);
        setStatusMessage('Link copiado para a área de transferência.');
      }
    } catch {
      // Ignora cancelamento de Web Share
    }
  }

  async function handleHideTitle() {
    if (!isAuthenticated) {
      setErrorMessage('Entre na sua conta para ocultar títulos do catálogo.');
      return;
    }
    setBusyAction('hide');
    setErrorMessage(null);
    try {
      const targetId = await ensureContentId();
      await createBlock({ target: 'CONTENT', contentId: targetId });
      onHidden?.(targetId);
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Não foi possível ocultar este título.',
      );
    } finally {
      setBusyAction(null);
    }
  }

  const detailHref =
    currentItem.id && currentItem.id > 0
      ? `/conteudo/${currentItem.id}`
      : `/busca?q=${encodeURIComponent(currentItem.title)}`;

  const tmdbUrl = `https://www.themoviedb.org/${currentItem.type === 'SERIES' ? 'tv' : 'movie'}/${currentItem.tmdbId}`;
  const imdbId = (currentItem as Partial<ContentDetailDto>).imdbId;
  const imdbUrl = imdbId
    ? `https://www.imdb.com/title/${encodeURIComponent(imdbId)}/`
    : `https://www.imdb.com/find/?q=${encodeURIComponent(currentItem.title)}`;

  const isSeriesCompleted =
    currentItem.type === 'SERIES' &&
    Boolean(
      seriesProgress
        ? seriesProgress.completionPercent >= 100 && !seriesProgress.nextEpisode
        : userState.isWatched,
    );

  const nextEpisodeLabel = seriesProgress?.nextEpisode
    ? `Marcar próximo episódio · ${formatEpisodeCode(
        seriesProgress.nextEpisode.seasonNumber,
        seriesProgress.nextEpisode.episodeNumber,
        uiPrefs.episodeNumberFormat,
      )}`
    : `Começar com ${formatEpisodeCode(1, 1, uiPrefs.episodeNumberFormat)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Ações rápidas para ${currentItem.title}`}
        className="max-h-[92vh] w-full touch-manipulation overflow-y-auto rounded-t-[20px] border border-[var(--border)] bg-[var(--bg)] p-5 shadow-[var(--shadow-sheet)] sm:max-w-[440px] sm:rounded-[16px]"
      >
        <div
          className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--border)] sm:hidden"
          aria-hidden="true"
        />

        {/* Cabeçalho centralizado responsivo */}
        <div className="relative border-b border-[var(--border-subtle)] pb-4">
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar ações rápidas"
            className="absolute right-0 top-0 inline-flex h-8 w-8 touch-manipulation items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] transition-colors hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="flex flex-col items-center px-9 text-center">
            <img
              src={getTmdbPosterUrl(currentItem.posterPath, 'w342')}
              alt={currentItem.title}
              decoding="async"
              className="mb-2.5 h-20 w-14 rounded-[10px] border border-[var(--border)] object-cover shadow-md"
            />
            <h2 className="font-display line-clamp-2 text-xl font-semibold leading-tight text-[var(--text)]">
              {currentItem.title}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {currentItem.type === 'SERIES' ? 'Série' : 'Filme'}
              {currentItem.releaseYear ? ` · ${currentItem.releaseYear}` : ''}
              {userState.rating ? ` · Sua nota: ${userState.rating}/6` : ''}
            </p>
            <div className="mt-2 flex justify-center">
              <ExternalRatingsStrip
                compact
                tmdbRating={currentItem.tmdbRating}
                imdbRating={currentItem.imdbRating}
              />
            </div>
          </div>
        </div>

        {errorMessage ? (
          <div className="mt-3 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]">
            {errorMessage}
          </div>
        ) : null}

        {statusMessage ? (
          <div className="mt-3 rounded-[10px] border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-2 text-xs text-[var(--success-text)]">
            {statusMessage}
          </div>
        ) : null}

        {!isAuthenticated ? (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-[12px] border border-[var(--primary)]/30 bg-[var(--primary-tint)] px-3.5 py-2.5 text-xs text-[var(--text)]">
            <span>Faça login para salvar na biblioteca, avaliar ou ocultar.</span>
            <Link
              href="/login"
              onClick={onClose}
              className="shrink-0 touch-manipulation font-semibold text-[var(--primary)] hover:underline"
            >
              Entrar
            </Link>
          </div>
        ) : null}

        {showCollectionsView ? (
          <div className="mt-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[var(--text)]">Gerenciar coleções</p>
              <button
                type="button"
                onClick={() => setShowCollectionsView(false)}
                className="touch-manipulation text-xs font-semibold text-[var(--primary)] hover:underline"
              >
                Voltar
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newCollectionName}
                onChange={(e) => setNewCollectionName(e.target.value)}
                placeholder="Nome de nova coleção..."
                aria-label="Nome de nova coleção"
                className="h-9 flex-1 rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
              />
              <Button
                variant="primary"
                disabled={!newCollectionName.trim() || busyAction === 'create-col'}
                onClick={() => void handleCreateAndAddCollection()}
                className="h-9 px-3 text-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Criar
              </Button>
            </div>

            {collectionsLoading ? (
              <div className="flex items-center justify-center py-6 text-xs text-[var(--text-muted)]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                Carregando coleções...
              </div>
            ) : collections.length === 0 ? (
              <p className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4 text-center text-xs text-[var(--text-muted)]">
                Nenhuma coleção manual ainda. Crie uma acima!
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)]">
                {collections.map((col) => {
                  const isMember = memberCollectionIds.has(col.id);
                  return (
                    <button
                      key={col.id}
                      type="button"
                      disabled={busyAction === `col-${col.id}`}
                      onClick={() => void handleToggleCollectionMembership(col)}
                      className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <span className="truncate font-medium">{col.name}</span>
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full border ${
                          isMember
                            ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                            : 'border-[var(--border)] bg-[var(--bg-muted)]'
                        }`}
                      >
                        {isMember ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {isUnreleased ? (
              <>
                <div className="rounded-[12px] border border-[var(--primary)]/30 bg-[var(--primary-tint)] px-3.5 py-2.5 text-xs text-[var(--text)]">
                  Título ainda não lançado
                  {currentItem.releaseDate ? ` · Previsão: ${currentItem.releaseDate}` : ''}.
                </div>

                {/* Grupo 1 (Não lançado): Alerta + Watchlist */}
                <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)]">
                  <button
                    type="button"
                    disabled={busyAction === 'release-alert'}
                    onClick={() => void handleToggleReleaseAlert()}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex items-center gap-3">
                      {releaseAlertActive ? (
                        <Bell className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                      ) : (
                        <BellOff className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                      )}
                      <span>
                        {releaseAlertActive
                          ? 'Desativar alerta de lançamento'
                          : 'Ativar alerta de lançamento'}
                      </span>
                    </span>
                    {releaseAlertActive ? (
                      <Check className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                    ) : null}
                  </button>

                  <button
                    type="button"
                    disabled={busyAction === 'wishlist'}
                    onClick={() => void handleToggleWishlist()}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex items-center gap-3">
                      <Bookmark
                        className={`h-4 w-4 ${userState.inWishlist ? 'fill-[var(--primary)] text-[var(--primary)]' : 'text-[var(--text-muted)]'}`}
                        aria-hidden="true"
                      />
                      <span>
                        {userState.inWishlist ? 'Remover da Watchlist' : 'Adicionar à Watchlist'}
                      </span>
                    </span>
                    {userState.inWishlist ? (
                      <Check className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                    ) : null}
                  </button>
                </div>
              </>
            ) : mode === 'trends' ? (
              <>
                {/* Modo Trends: Avaliação rápida em baldes + Visto/Gostei/Não gostei */}
                <div className="space-y-3 rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
                  <p className="text-xs font-semibold text-[var(--text)]">
                    Avaliação rápida em baldes de pipoca
                  </p>
                  <PopcornRating
                    variant="cards"
                    value={userState.rating}
                    disabled={busyAction !== null}
                    onChange={(score) => void handleQuickPopcornRating(score)}
                    label="Avaliação rápida em baldes"
                  />

                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                      type="button"
                      aria-pressed={userState.isWatched}
                      disabled={busyAction === 'watched'}
                      onClick={() => {
                        if (userState.isWatched) {
                          setConfirmRemoveOpen(true);
                        } else {
                          void handleToggleWatched();
                        }
                      }}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-[8px] border px-2.5 py-2 text-xs font-semibold transition-colors ${
                        userState.isWatched
                          ? 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]'
                          : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)] hover:border-[var(--primary)]'
                      }`}
                    >
                      {userState.isWatched ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Visto</span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={userState.liked === true}
                      disabled={busyAction === 'like' || busyAction === 'dislike'}
                      onClick={() => void handleQuickLike(true)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-[8px] border px-2.5 py-2 text-xs font-semibold transition-colors ${
                        userState.liked === true
                          ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                          : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)] hover:border-[var(--primary)]'
                      }`}
                    >
                      <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Gostei</span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={userState.liked === false}
                      disabled={busyAction === 'like' || busyAction === 'dislike'}
                      onClick={() => void handleQuickLike(false)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-[8px] border px-2.5 py-2 text-xs font-semibold transition-colors ${
                        userState.liked === false
                          ? 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]'
                          : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)] hover:border-[var(--danger-border)]'
                      }`}
                    >
                      <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Não gostei</span>
                    </button>
                  </div>

                  {confirmRemoveOpen ? (
                    <div className="space-y-2.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3.5 py-3 text-xs">
                      <p className="text-[var(--text)]">
                        Suas sessões e notas serão preservadas.{' '}
                        {userState.isFavorite
                          ? 'Deseja manter ou remover dos Favoritos?'
                          : 'Confirmar remoção de assistidos?'}
                      </p>
                      {userState.isFavorite ? (
                        <label className="flex cursor-pointer items-center gap-2 text-[var(--text-muted)]">
                          <input
                            type="checkbox"
                            checked={removeAlsoFavorites}
                            onChange={(e) => setRemoveAlsoFavorites(e.target.checked)}
                            className="h-3.5 w-3.5 accent-[var(--primary)]"
                          />
                          Remover também dos Favoritos
                        </label>
                      ) : null}
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          onClick={() => setConfirmRemoveOpen(false)}
                          className="px-2.5 py-1 text-xs"
                        >
                          Cancelar
                        </Button>
                        <Button
                          variant="primary"
                          disabled={busyAction === 'remove-history'}
                          onClick={() => void handleConfirmRemoveHistory(removeAlsoFavorites)}
                          className="px-3 py-1 text-xs"
                        >
                          {busyAction === 'remove-history' ? 'Removendo...' : 'Confirmar'}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Grupo 2 (Trends): Listas & Coleções */}
                <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)]">
                  <button
                    type="button"
                    disabled={busyAction === 'wishlist'}
                    onClick={() => void handleToggleWishlist()}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex items-center gap-3">
                      <Bookmark
                        className={`h-4 w-4 ${userState.inWishlist ? 'fill-[var(--primary)] text-[var(--primary)]' : 'text-[var(--text-muted)]'}`}
                        aria-hidden="true"
                      />
                      <span>
                        {userState.inWishlist ? 'Remover da Watchlist' : 'Adicionar à Watchlist'}
                      </span>
                    </span>
                    {userState.inWishlist ? (
                      <Check className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                    ) : null}
                  </button>

                  <button
                    type="button"
                    disabled={busyAction === 'favorite'}
                    onClick={() => void handleToggleFavorite()}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex items-center gap-3">
                      <Heart
                        className={`h-4 w-4 ${userState.isFavorite ? 'fill-[var(--danger-text)] text-[var(--danger-text)]' : 'text-[var(--text-muted)]'}`}
                        aria-hidden="true"
                      />
                      <span>{userState.isFavorite ? 'Remover dos favoritos' : 'Favoritos'}</span>
                    </span>
                    {userState.isFavorite ? (
                      <Check className="h-4 w-4 text-[var(--danger-text)]" aria-hidden="true" />
                    ) : null}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleOpenCollections()}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex items-center gap-3">
                      <FolderPlus className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                      <span>Gerenciar listas e coleções</span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                  </button>
                </div>
              </>
            ) : (
              <>
                {/* Grupo 1 — Assistido & Histórico (Contextual Filme vs Série) */}
                <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)]">
                  {currentItem.type === 'SERIES' ? (
                    <>
                      {!isSeriesCompleted ? (
                        <>
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void handleMarkNextEpisode()}
                            className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                          >
                            <span className="flex items-center gap-3">
                              <Play className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                              <span>{nextEpisodeLabel}</span>
                            </span>
                            <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                          </button>

                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void handleMarkAllSeriesWatched()}
                            className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                          >
                            <span className="flex items-center gap-3">
                              <CheckCheck className="h-4 w-4 text-[var(--success-text)]" aria-hidden="true" />
                              <span>
                                {busyAction === 'mark-all-series'
                                  ? 'Marcando episódios...'
                                  : 'Marcar tudo como assistido'}
                              </span>
                            </span>
                          </button>
                        </>
                      ) : null}

                      {!userState.isWatched && !isSeriesCompleted ? (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleToggleWatched()}
                          className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                        >
                          <span className="flex items-center gap-3">
                            <Eye className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                            <span>Marcar assistido</span>
                          </span>
                        </button>
                      ) : (
                        <div>
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => setConfirmRemoveOpen((prev) => !prev)}
                            className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-bg)]"
                          >
                            <span className="flex items-center gap-3">
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                              <span>Remover do histórico</span>
                            </span>
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--success-bg)] text-[var(--success-text)]">
                              <Check className="h-3 w-3" aria-hidden="true" />
                            </span>
                          </button>

                          {confirmRemoveOpen ? (
                            <div className="space-y-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-muted)] px-4 py-3 text-xs">
                              <p className="text-[var(--text)]">
                                Deseja remover esta série da lista de assistidos?
                              </p>
                              {userState.isFavorite ? (
                                <label className="flex cursor-pointer items-center gap-2 text-[var(--text-muted)]">
                                  <input
                                    type="checkbox"
                                    checked={removeAlsoFavorites}
                                    onChange={(e) => setRemoveAlsoFavorites(e.target.checked)}
                                    className="h-3.5 w-3.5 accent-[var(--primary)]"
                                  />
                                  Remover também dos Favoritos
                                </label>
                              ) : null}
                              <div className="flex justify-end gap-2">
                                <Button
                                  variant="ghost"
                                  onClick={() => setConfirmRemoveOpen(false)}
                                  className="px-2.5 py-1 text-xs"
                                >
                                  Cancelar
                                </Button>
                                <Button
                                  variant="primary"
                                  disabled={busyAction === 'remove-history'}
                                  onClick={() => void handleConfirmRemoveHistory(removeAlsoFavorites)}
                                  className="px-3 py-1 text-xs"
                                >
                                  {busyAction === 'remove-history' ? 'Removendo...' : 'Confirmar'}
                                </Button>
                              </div>
                            </div>
                          ) : null}
                        </div>
                      )}
                    </>
                  ) : !userState.isWatched ? (
                    <button
                      type="button"
                      disabled={busyAction === 'watched'}
                      onClick={() => {
                        if (userState.isWatched) {
                          setConfirmRemoveOpen(true);
                        } else {
                          void handleToggleWatched();
                        }
                      }}
                      className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <span className="flex items-center gap-3">
                        <Eye className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                        <span>Marcar assistido</span>
                      </span>
                    </button>
                  ) : (
                    <>
                      <div>
                        <button
                          type="button"
                          aria-expanded={showDatePicker}
                          onClick={() => setShowDatePicker((prev) => !prev)}
                          className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                        >
                          <span className="flex items-center gap-3">
                            <Calendar className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                            <span>Data assistida</span>
                          </span>
                          <ChevronRight
                            className={`h-4 w-4 text-[var(--text-muted)] transition-transform ${showDatePicker ? 'rotate-90' : ''}`}
                            aria-hidden="true"
                          />
                        </button>

                        {showDatePicker ? (
                          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-muted)] px-4 py-3">
                            <input
                              type="date"
                              aria-label="Selecionar data assistida"
                              value={watchedDateInput}
                              onChange={(e) => setWatchedDateInput(e.target.value)}
                              className="h-8 flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text)]"
                            />
                            <Button
                              variant="primary"
                              disabled={busyAction === 'watched-date'}
                              onClick={() => void handleSaveWatchedDate()}
                              className="h-8 px-3 text-xs"
                            >
                              {busyAction === 'watched-date' ? 'Salvando...' : 'Salvar data'}
                            </Button>
                          </div>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        disabled={busyAction === 'rewatch'}
                        onClick={() => void handleRewatch()}
                        className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        <span className="flex items-center gap-3">
                          <RotateCcw className="h-4 w-4 text-[var(--success-text)]" aria-hidden="true" />
                          <span>{busyAction === 'rewatch' ? 'Registrando...' : 'Reassistir'}</span>
                        </span>
                      </button>

                      <div>
                        <button
                          type="button"
                          disabled={busyAction === 'remove-history'}
                          onClick={() => setConfirmRemoveOpen((prev) => !prev)}
                          className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-bg)]"
                        >
                          <span className="flex items-center gap-3">
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            <span>Remover do histórico</span>
                          </span>
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--success-bg)] text-[var(--success-text)]">
                            <Check className="h-3 w-3" aria-hidden="true" />
                          </span>
                        </button>

                        {confirmRemoveOpen ? (
                          <div className="space-y-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-muted)] px-4 py-3 text-xs">
                            <p className="text-[var(--text)]">
                              Suas sessões e notas serão preservadas.{' '}
                              {userState.isFavorite
                                ? 'Deseja manter ou remover dos Favoritos?'
                                : 'Confirmar remoção de assistidos?'}
                            </p>
                            {userState.isFavorite ? (
                              <label className="flex cursor-pointer items-center gap-2 text-[var(--text-muted)]">
                                <input
                                  type="checkbox"
                                  checked={removeAlsoFavorites}
                                  onChange={(e) => setRemoveAlsoFavorites(e.target.checked)}
                                  className="h-3.5 w-3.5 accent-[var(--primary)]"
                                />
                                Remover também dos Favoritos
                              </label>
                            ) : null}
                            <div className="flex justify-end gap-2">
                              <Button
                                variant="ghost"
                                onClick={() => setConfirmRemoveOpen(false)}
                                className="px-2.5 py-1 text-xs"
                              >
                                Cancelar
                              </Button>
                              <Button
                                variant="primary"
                                disabled={busyAction === 'remove-history'}
                                onClick={() => void handleConfirmRemoveHistory(removeAlsoFavorites)}
                                className="px-3 py-1 text-xs"
                              >
                                {busyAction === 'remove-history' ? 'Removendo...' : 'Confirmar'}
                              </Button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </>
                  )}
                </div>

                {/* Grupo 2 — Listas & Avaliação */}
                <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)]">
                  <button
                    type="button"
                    disabled={busyAction === 'wishlist'}
                    onClick={() => void handleToggleWishlist()}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex items-center gap-3">
                      <Bookmark
                        className={`h-4 w-4 ${userState.inWishlist ? 'fill-[var(--primary)] text-[var(--primary)]' : 'text-[var(--text-muted)]'}`}
                        aria-hidden="true"
                      />
                      <span>
                        {userState.inWishlist ? 'Na lista de interesse' : 'Lista de interesse'}
                      </span>
                    </span>
                    {userState.inWishlist ? (
                      <Check className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                    ) : null}
                  </button>

                  <button
                    type="button"
                    disabled={busyAction === 'favorite'}
                    onClick={() => void handleToggleFavorite()}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex items-center gap-3">
                      <Heart
                        className={`h-4 w-4 ${userState.isFavorite ? 'fill-[var(--danger-text)] text-[var(--danger-text)]' : 'text-[var(--text-muted)]'}`}
                        aria-hidden="true"
                      />
                      <span>{userState.isFavorite ? 'Remover dos favoritos' : 'Favoritos'}</span>
                    </span>
                    {userState.isFavorite ? (
                      <Check className="h-4 w-4 text-[var(--danger-text)]" aria-hidden="true" />
                    ) : null}
                  </button>

                  <div>
                    <button
                      type="button"
                      aria-expanded={showRatingPicker}
                      onClick={() => setShowRatingPicker((prev) => !prev)}
                      className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <span className="flex items-center gap-3">
                        <Star
                          className={`h-4 w-4 ${userState.rating ? 'fill-[var(--star)] text-[var(--star)]' : 'text-[var(--text-muted)]'}`}
                          aria-hidden="true"
                        />
                        <span>Avaliar</span>
                      </span>
                      <span className="text-xs text-[var(--primary)]">
                        {userState.rating ? `${userState.rating}/6 baldes` : '1–6 baldes'}
                      </span>
                    </button>

                    {showRatingPicker ? (
                      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-muted)] px-4 py-3">
                        <div className="mb-2 flex items-center justify-between">
                          <p className="text-[11px] text-[var(--text-muted)]">
                            Selecione de 1 a 6 baldes de pipoca:
                          </p>
                          {userState.rating ? (
                            <button
                              type="button"
                              disabled={busyAction === 'rate-clear'}
                              onClick={() => void handleRateBuckets(null)}
                              className="text-[11px] font-medium text-[var(--danger-text)] hover:underline"
                            >
                              Limpar nota
                            </button>
                          ) : null}
                        </div>
                        <div className="grid grid-cols-6 gap-1.5">
                          {BUCKET_OPTIONS.map((buckets) => {
                            const active = userState.rating !== null && buckets <= userState.rating;
                            const exact = userState.rating === buckets;
                            return (
                              <button
                                key={buckets}
                                type="button"
                                aria-label={String(buckets)}
                                disabled={busyAction === `rate-${buckets}`}
                                onClick={() => void handleRateBuckets(buckets)}
                                className={`flex h-11 flex-col items-center justify-center gap-0.5 rounded-[8px] border text-xs font-bold transition-colors ${
                                  exact
                                    ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                                    : active
                                      ? 'border-[var(--primary)]/50 bg-[var(--primary-tint)] text-[var(--primary)]'
                                      : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text)] hover:border-[var(--primary)]'
                                }`}
                              >
                                <img
                                  src={active && !exact ? '/icons/popcorn-filled.svg' : exact ? '/icons/popcorn-filled.svg' : '/icons/popcorn-empty.svg'}
                                  alt=""
                                  aria-hidden="true"
                                  className="h-4 w-3.5"
                                />
                                <span>{buckets}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleOpenCollections()}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex items-center gap-3">
                      <FolderPlus className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                      <span>Gerenciar listas e coleções</span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                  </button>
                </div>
              </>
            )}

            {/* Grupo 3 — Compartilhar & Ocultar */}
            <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)]">
              <button
                type="button"
                onClick={() => void handleShare()}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="flex items-center gap-3">
                  <Share2 className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                  <span>Compartilhar título</span>
                </span>
              </button>

              <button
                type="button"
                disabled={busyAction === 'hide'}
                onClick={() => void handleHideTitle()}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-bg)]"
              >
                <span className="flex items-center gap-3">
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                  <span>{busyAction === 'hide' ? 'Ocultando...' : 'Ocultar título'}</span>
                </span>
              </button>
            </div>

            {/* Grupo 4 — Mais ações */}
            <div className="overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)]">
              <button
                type="button"
                aria-expanded={showMoreActions}
                onClick={() => setShowMoreActions((prev) => !prev)}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-semibold text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="flex items-center gap-3">
                  <Layers className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  <span>Mais ações</span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-[var(--text-muted)] transition-transform ${showMoreActions ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {showMoreActions ? (
                <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] bg-[var(--bg-muted)]/40">
                  <Link
                    href={detailHref}
                    onClick={onClose}
                    className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex items-center gap-2.5">
                      <Layers className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                      <span>Ver detalhes completos</span>
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                  </Link>

                  {!isUnreleased ? (
                    <Link
                      href="/coop"
                      onClick={onClose}
                      className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <span className="flex items-center gap-2.5">
                        <Users className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                        <span>Claquet Match</span>
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                    </Link>
                  ) : null}

                  <a
                    href={tmdbUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span>Ver no TMDB</span>
                    <ExternalLink className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                  </a>

                  <a
                    href={imdbUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span>Ver no IMDb</span>
                    <ExternalLink className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                  </a>
                </div>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
