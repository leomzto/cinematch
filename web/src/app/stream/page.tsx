'use client';

import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Download,
  ExternalLink,
  MoreHorizontal,
  Play,
  Plus,
  Power,
  Puzzle,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Store,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import { classifyRatingBucket, MAX_RATING_BUCKETS } from '@claquet/shared';
import { AddonStoreSection } from '@/components/cinestream/AddonStoreSection';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { Switch } from '@/components/ui/Switch';
import { useAuth } from '@/context/AuthContext';
import {
  createSession,
  getTmdbBackdropUrl,
  getTmdbPosterUrl,
  syncTmdbContent,
  updateLibraryItem,
} from '@/lib/api';
import { isOfflineDownloadSupported } from '@/lib/native-downloads';
import {
  startQuickMovieDownload,
} from '@/lib/quick-download';
import { TVSeriesDownloadModal } from '@/components/tv/TVSeriesDownloadModal';
import { CLAQUET_STREAMING_CATALOG_SERVICES } from '@/lib/streaming-providers';
import {
  getCinestreamAddonCatalog,
  importCinestreamAddon,
  listCinestreamAddons,
  removeCinestreamAddon,
  updateCinestreamAddonPreference,
  type CinestreamAddonCatalogItem,
  type CinestreamAddonCatalogResponse,
  type CinestreamAddonView,
} from '@/lib/cinestream-addons-api';
import {
  deleteRemotePlaybackProgress,
  getCinestreamTitleDetail,
  fetchRemotePlaybackProgress,
  getCinestreamCatalog,
  type CinestreamSeasonInfo,
  loadContinueWatchingList,
  mergeRemotePlaybackProgress,
  removePlaybackProgress,
  syncPlaybackProgressToServer,
  type CinestreamCatalogItem,
  type CinestreamCatalogResponse,
  type CinestreamContinueWatchingEntry,
} from '@/lib/cinestream-api';
import type { ContentType } from '@/lib/types';

type StreamModality = 'catalog' | 'my-addons' | 'store';
type CatalogSourceMode = 'tmdb' | 'addons';
const CATALOG_SOURCE_STORAGE_KEY = 'claquet:tv-catalog-source';

function toAddonCatalogItemFromTmdb(item: CinestreamCatalogItem): CinestreamAddonCatalogItem {
  return {
    addonKey: 'tmdb',
    addonName: 'TMDB',
    externalId: String(item.tmdbId || item.id),
    imdbId: null,
    tmdbId: item.tmdbId,
    type: item.type,
    title: item.title,
    posterUrl: getTmdbPosterUrl(item.posterPath, 'w342'),
    backdropUrl: getTmdbBackdropUrl(item.backdropPath, 'w1280'),
    overview: item.overview,
    releaseYear: item.releaseYear,
    contentId: item.id,
    tmdbRating: item.tmdbRating,
    effectiveBrAge: item.effectiveBrAge,
  };
}

function getAddonStatusBadge(addon: CinestreamAddonView): {
  label: string;
  className: string;
} {
  if (addon.isBlocked || addon.status === 'BLOCKED') {
    return {
      label: 'Bloqueado',
      className: 'border-red-500/40 bg-red-500/15 text-red-200',
    };
  }
  if (addon.status === 'PENDING_CONFIGURATION') {
    return {
      label: 'Aguardando configuração',
      className: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
    };
  }
  if (addon.status === 'UNAVAILABLE') {
    return {
      label: 'Indisponível',
      className: 'border-rose-500/40 bg-rose-500/15 text-rose-200',
    };
  }
  if (!addon.enabledForUser) {
    return {
      label: 'Desativado',
      className: 'border-white/15 bg-white/5 text-slate-300',
    };
  }
  return {
    label: 'Ativo',
    className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
  };
}

function AddonPosterCard({
  item,
  showTypeBadge = false,
  onLongPressActions,
}: {
  item: CinestreamAddonCatalogItem;
  showTypeBadge?: boolean;
  onLongPressActions?: (item: CinestreamAddonCatalogItem) => void;
}) {
  const href = item.contentId
    ? `/stream/${item.contentId}`
    : `/descoberta?q=${encodeURIComponent(item.title)}`;
  const timerRef = useRef<number | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPointRef.current = null;
  };

  useEffect(() => () => clearTimer(), []);

  function handlePointerDown(event: PointerEvent<HTMLAnchorElement>) {
    if (!onLongPressActions) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    longPressTriggeredRef.current = false;
    startPointRef.current = { x: event.clientX, y: event.clientY };
    timerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(12);
      }
      onLongPressActions(item);
      clearTimer();
    }, CONTINUE_LONG_PRESS_MS);
  }

  function handlePointerMove(event: PointerEvent<HTMLAnchorElement>) {
    if (!startPointRef.current) return;
    const dx = Math.abs(event.clientX - startPointRef.current.x);
    const dy = Math.abs(event.clientY - startPointRef.current.y);
    if (dx > CONTINUE_MOVE_THRESHOLD_PX || dy > CONTINUE_MOVE_THRESHOLD_PX) {
      clearTimer();
    }
  }

  function handleContextMenu(event: MouseEvent<HTMLAnchorElement>) {
    if (!onLongPressActions) return;
    event.preventDefault();
    clearTimer();
    onLongPressActions(item);
  }

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    if (longPressTriggeredRef.current) {
      event.preventDefault();
      longPressTriggeredRef.current = false;
    }
  }

  return (
    <Link
      href={href}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={clearTimer}
      onPointerCancel={clearTimer}
      onPointerLeave={clearTimer}
      onContextMenu={handleContextMenu}
      onClick={handleClick}
      className="group relative flex w-[148px] shrink-0 snap-start flex-col sm:w-[184px]"
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-[6px] bg-[#0a1222] transition-all duration-250 group-hover:scale-[1.03] group-hover:ring-2 group-hover:ring-white">
        {item.posterUrl ? (
          <img
            src={item.posterUrl}
            alt={`Pôster de ${item.title}`}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-[#0d1c3c] to-[#050a18] p-3 text-center text-xs font-semibold text-slate-300">
            {item.title}
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/15 opacity-60 transition-opacity group-hover:opacity-85" />

        {showTypeBadge ? (
          <span className="absolute top-2 left-2 rounded-[4px] bg-[#0064FF]/90 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
            {item.type === 'MOVIE' ? 'Filme' : 'Série'}
          </span>
        ) : null}

        {item.tmdbRating ? (
          <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-[4px] bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
            <Star className="h-2.5 w-2.5 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
            {item.tmdbRating.toFixed(1)}
          </span>
        ) : null}
      </div>

      <div className="mt-2 space-y-0.5 px-0.5">
        <p className="line-clamp-1 text-[13px] font-medium text-[var(--text)] transition-colors group-hover:text-white">
          {item.title}
        </p>
        <p className="text-[11px] text-[var(--text-muted)]">
          {item.type === 'MOVIE' ? 'Filme' : 'Série'}
          {item.releaseYear ? ` · ${item.releaseYear}` : ''}
        </p>
      </div>
    </Link>
  );
}

const CONTINUE_LONG_PRESS_MS = 450;
const CONTINUE_MOVE_THRESHOLD_PX = 10;

function ContinueWatchingCard({
  entry,
  onOpenActions,
}: {
  entry: CinestreamContinueWatchingEntry;
  onOpenActions: (entry: CinestreamContinueWatchingEntry) => void;
}) {
  const timerRef = useRef<number | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  const pct =
    entry.durationSeconds > 0
      ? Math.min(100, Math.round((entry.positionSeconds / entry.durationSeconds) * 100))
      : 0;
  const qs = new URLSearchParams();
  if (entry.type === 'SERIES' && entry.seasonNumber && entry.episodeNumber) {
    qs.set('season', String(entry.seasonNumber));
    qs.set('episode', String(entry.episodeNumber));
  }
  const suffix = qs.toString();
  const href = `/stream/${entry.contentId}${suffix ? `?${suffix}` : ''}`;

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPointRef.current = null;
  }

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    longPressTriggeredRef.current = false;
    startPointRef.current = { x: event.clientX, y: event.clientY };
    timerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(12);
      }
      onOpenActions(entry);
      clearTimer();
    }, CONTINUE_LONG_PRESS_MS);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!startPointRef.current) return;
    const dx = Math.abs(event.clientX - startPointRef.current.x);
    const dy = Math.abs(event.clientY - startPointRef.current.y);
    if (dx > CONTINUE_MOVE_THRESHOLD_PX || dy > CONTINUE_MOVE_THRESHOLD_PX) {
      clearTimer();
    }
  }

  function handleContextMenu(event: MouseEvent<HTMLDivElement>) {
    event.preventDefault();
    clearTimer();
    onOpenActions(entry);
  }

  function handleLinkClick(event: MouseEvent<HTMLAnchorElement>) {
    if (longPressTriggeredRef.current) {
      event.preventDefault();
      longPressTriggeredRef.current = false;
    }
  }

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={clearTimer}
      onPointerCancel={clearTimer}
      onContextMenu={handleContextMenu}
      className="group relative w-[240px] shrink-0 snap-start select-none sm:w-[272px]"
    >
      <div className="relative aspect-video overflow-hidden rounded-[8px] bg-[#0a1222] transition-all duration-200 group-hover:scale-[1.02] group-hover:ring-2 group-hover:ring-white">
        <Link
          href={href}
          onClick={handleLinkClick}
          draggable={false}
          className="block h-full w-full"
        >
          <img
            src={
              getTmdbBackdropUrl(entry.backdropPath, 'w780') ??
              getTmdbPosterUrl(entry.posterPath, 'w342')
            }
            alt={entry.title}
            draggable={false}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/15" />
          <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#0064FF] text-white shadow-xl">
              <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
            </span>
          </div>
          {entry.completed ? (
            <span className="absolute top-0 left-0 inline-flex items-center gap-1 rounded-br-[4px] bg-emerald-600 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              {entry.type === 'SERIES' ? 'Concluída' : 'Concluído'}
            </span>
          ) : entry.type === 'SERIES' ? (
            <span className="absolute top-0 left-0 inline-flex items-center gap-1 rounded-br-[4px] bg-[#0064FF] px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white">
              Em progresso
            </span>
          ) : null}
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
            <div className="h-full bg-[#0064FF]" style={{ width: `${pct}%` }} />
          </div>
        </Link>

        <button
          type="button"
          aria-label={`Mais ações para ${entry.title}`}
          onPointerDown={(event) => {
            event.stopPropagation();
            clearTimer();
          }}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            clearTimer();
            onOpenActions(entry);
          }}
          className="absolute top-2 right-2 z-10 inline-flex h-9 w-9 touch-manipulation items-center justify-center rounded-full border border-white/20 bg-black/75 text-white shadow-md backdrop-blur-sm transition-colors hover:border-[#0064FF] hover:bg-[#0064FF]"
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-1.5 px-0.5">
        <Link href={href} onClick={handleLinkClick} draggable={false} className="block">
          <p className="truncate text-[13px] font-medium text-[var(--text)] transition-colors group-hover:text-white">
            {entry.title}
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            {entry.type === 'SERIES' && entry.seasonNumber && entry.episodeNumber
              ? `T${entry.seasonNumber} · E${entry.episodeNumber} · ${pct}%`
              : `${pct}% assistido`}
          </p>
        </Link>
      </div>
    </div>
  );
}

function StreamCarouselRow({
  ariaLabel,
  title,
  subtitle,
  rightSlot,
  children,
}: {
  ariaLabel: string;
  title: string;
  subtitle?: string;
  rightSlot?: ReactNode;
  children: ReactNode;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const scrollRow = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(320, Math.round(el.clientWidth * 0.78));
    el.scrollBy?.({ left: direction * distance, behavior: 'smooth' });
  };

  return (
    <section className="group/row relative space-y-3" aria-label={ariaLabel}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-bold tracking-tight text-[var(--text)] sm:text-lg">
            {title}
          </h2>
          {subtitle ? <p className="text-xs text-[var(--text-muted)]">{subtitle}</p> : null}
        </div>

        <div className="flex items-center gap-2">
          {rightSlot}
          <div className="hidden items-center gap-1.5 sm:inline-flex">
            <button
              type="button"
              onClick={() => scrollRow(-1)}
              aria-label={`Rolar ${title} para a esquerda`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white/80 transition-colors hover:border-white hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => scrollRow(1)}
              aria-label={`Rolar ${title} para a direita`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white/80 transition-colors hover:border-white hover:text-white"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="scrollbar-none flex gap-3.5 overflow-x-auto pb-2 pt-1 snap-x scroll-smooth"
      >
        {children}
      </div>
    </section>
  );
}

const DEFAULT_STREAMING_SERVICES = CLAQUET_STREAMING_CATALOG_SERVICES;

export default function CineStreamHomePage() {
  const { isAuthenticated, isLoading: authLoading, user } = useAuth();

  const [streamMode, setStreamMode] = useState<StreamModality>('catalog');
  const [catalogSource, setCatalogSource] = useState<CatalogSourceMode>('tmdb');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = window.localStorage.getItem(CATALOG_SOURCE_STORAGE_KEY);
    if (saved === 'addons') {
      setCatalogSource('addons');
    }
  }, []);
  const [activeType, setActiveType] = useState<'ALL' | ContentType>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');

  // Estado dos Add-ons e Catálogo (TMDB ou Add-ons)
  const [addonsList, setAddonsList] = useState<CinestreamAddonView[]>([]);
  const [selectedAddonId, setSelectedAddonId] = useState<string | undefined>(undefined);
  const [selectedStreamingCatalogId, setSelectedStreamingCatalogId] = useState<string | undefined>(
    undefined,
  );
  const [addonCatalog, setAddonCatalog] = useState<CinestreamAddonCatalogResponse | null>(null);
  const [tmdbCatalog, setTmdbCatalog] = useState<CinestreamCatalogResponse | null>(null);
  const [addonsLoading, setAddonsLoading] = useState(true);
  const [addonsError, setAddonsError] = useState<string | null>(null);
  const [mutatingAddonId, setMutatingAddonId] = useState<string | null>(null);

  // Modal de importação por URL de manifesto
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [manifestUrlInput, setManifestUrlInput] = useState('');
  const [importSubmitting, setImportSubmitting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const [continueList, setContinueList] = useState<CinestreamContinueWatchingEntry[]>([]);
  const [activeHeroIndex, setActiveHeroIndex] = useState(0);

  // Modal de ações rápidas e avaliação para Continuar assistindo
  const [continueActionTarget, setContinueActionTarget] =
    useState<CinestreamContinueWatchingEntry | null>(null);
  const [continueActionView, setContinueActionView] = useState<'menu' | 'rate'>('menu');
  const [pendingRating, setPendingRating] = useState<number | null>(null);
  const [pendingLiked, setPendingLiked] = useState<boolean | null>(null);
  const [continueActionBusy, setContinueActionBusy] = useState(false);
  const [continueActionError, setContinueActionError] = useState<string | null>(null);
  const [offlineSupported, setOfflineSupported] = useState(false);
  const [quickCardTarget, setQuickCardTarget] = useState<CinestreamAddonCatalogItem | null>(null);
  const [quickDownloadBusy, setQuickDownloadBusy] = useState(false);
  const [seriesDownloadTarget, setSeriesDownloadTarget] = useState<{
    contentId: number;
    title: string;
    posterPath?: string | null;
    seasons: CinestreamSeasonInfo[];
  } | null>(null);
  const heroLongPressTimerRef = useRef<number | null>(null);
  const heroStartPointRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    void isOfflineDownloadSupported()
      .then((ok) => setOfflineSupported(ok))
      .catch(() => setOfflineSupported(false));
  }, []);

  const clearHeroLongPress = () => {
    if (heroLongPressTimerRef.current !== null) {
      window.clearTimeout(heroLongPressTimerRef.current);
      heroLongPressTimerRef.current = null;
    }
    heroStartPointRef.current = null;
  };

  const handleQuickDownloadItem = async (target: {
    contentId?: number | null;
    tmdbId?: number | null;
    type: 'MOVIE' | 'SERIES';
    title: string;
    posterUrl?: string | null;
  }) => {
    if (quickDownloadBusy) return;
    setQuickDownloadBusy(true);
    try {
      let resolvedId = target.contentId ?? 0;
      if (!resolvedId && target.tmdbId && target.tmdbId > 0) {
        const synced = await syncTmdbContent(target.type, target.tmdbId);
        resolvedId = synced.id;
      }
      if (!resolvedId) {
        setActionFeedback('Título indisponível para download rápido.');
        return;
      }

      if (target.type === 'SERIES') {
        const detail = await getCinestreamTitleDetail(resolvedId);
        setQuickCardTarget(null);
        setContinueActionTarget(null);
        setSeriesDownloadTarget({
          contentId: resolvedId,
          title: target.title,
          posterPath: detail.content?.posterPath ?? null,
          seasons: detail.seasons ?? [],
        });
        return;
      }

      const res = await startQuickMovieDownload({
        contentId: resolvedId,
        title: target.title,
        posterUrl: target.posterUrl ?? undefined,
      });
      setQuickCardTarget(null);
      setContinueActionTarget(null);
      setActionFeedback(
        res.ok
          ? `Download iniciado: "${target.title}".`
          : res.error || 'Nenhuma fonte compatível para download.',
      );
    } catch {
      setActionFeedback('Não foi possível iniciar o download agora.');
    } finally {
      setQuickDownloadBusy(false);
    }
  };

  const openContinueActions = (entry: CinestreamContinueWatchingEntry) => {
    setContinueActionTarget(entry);
    setContinueActionView('menu');
    setPendingRating(null);
    setPendingLiked(null);
    setContinueActionError(null);
  };

  const handleRemoveFromContinueWatching = async (entry: CinestreamContinueWatchingEntry) => {
    setContinueActionBusy(true);
    setContinueActionError(null);
    try {
      const nextList = removePlaybackProgress(entry.contentId, user?.id ?? null);
      setContinueList(nextList);
      if (isAuthenticated && user?.id) {
        await deleteRemotePlaybackProgress(entry.contentId);
      }
      setContinueActionTarget(null);
      setActionFeedback(`"${entry.title}" removido de Continuar assistindo.`);
    } catch (err) {
      setContinueActionError(
        err instanceof Error ? err.message : 'Não foi possível remover de Continuar assistindo.',
      );
    } finally {
      setContinueActionBusy(false);
    }
  };

  const handleSaveContinueWatchingRating = async () => {
    if (!continueActionTarget || (pendingRating === null && pendingLiked === null)) return;
    if (!isAuthenticated) {
      setContinueActionError('Entre na sua conta para salvar sua avaliação e sessão.');
      return;
    }

    const entry = continueActionTarget;
    setContinueActionBusy(true);
    setContinueActionError(null);
    try {
      const resolvedLiked =
        pendingLiked !== null
          ? pendingLiked
          : pendingRating !== null
            ? classifyRatingBucket(pendingRating)
            : undefined;

      await createSession(entry.contentId, {
        status: 'FINISHED',
        watchedAt: new Date().toISOString(),
        ...(pendingRating !== null ? { rating: pendingRating } : {}),
        note:
          entry.type === 'SERIES' && entry.seasonNumber && entry.episodeNumber
            ? `Claquet TV+ · T${entry.seasonNumber}E${entry.episodeNumber}`
            : 'Assistido via Claquet TV+',
      });

      await updateLibraryItem(entry.contentId, {
        isWatched: true,
        ...(resolvedLiked !== undefined ? { liked: resolvedLiked } : {}),
        ...(pendingRating !== null ? { rating: pendingRating } : {}),
      });

      const nextList = removePlaybackProgress(entry.contentId, user?.id ?? null);
      setContinueList(nextList);
      if (user?.id) {
        await deleteRemotePlaybackProgress(entry.contentId);
      }

      setContinueActionTarget(null);
      setActionFeedback(
        pendingRating !== null
          ? `Avaliação ${pendingRating}/${MAX_RATING_BUCKETS} e sessão salvas para "${entry.title}".`
          : `Avaliação e sessão salvas para "${entry.title}".`,
      );
    } catch (err) {
      setContinueActionError(
        err instanceof Error ? err.message : 'Não foi possível salvar sua avaliação agora.',
      );
    } finally {
      setContinueActionBusy(false);
    }
  };

  useEffect(() => {
    if (authLoading) return;
    setContinueList(loadContinueWatchingList(user?.id ?? null));
    if (!isAuthenticated || !user?.id) return;

    let cancelled = false;
    const activeUserId = user.id;

    fetchRemotePlaybackProgress()
      .then((res) => {
        if (cancelled) return;
        const merged = mergeRemotePlaybackProgress(
          activeUserId,
          res.continueWatching ?? res.items ?? [],
          res.dismissedContentIds ?? [],
        );
        setContinueList(merged.continueWatching);
        for (const pending of merged.pendingSync) {
          void syncPlaybackProgressToServer(pending);
        }
      })
      .catch(() => {
        // Fallback silencioso para o cache local em localStorage
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, isAuthenticated, user?.id]);

  const refreshInstalledAddons = useCallback(async () => {
    if (authLoading) return;
    try {
      const listRes = await listCinestreamAddons();
      setAddonsList(listRes.items ?? []);
    } catch {
      // Erro principal tratado por fetchAddonsData
    }
  }, [authLoading]);

  const handleCatalogSourceToggle = (useAddonsCatalog: boolean) => {
    const next: CatalogSourceMode = useAddonsCatalog ? 'addons' : 'tmdb';
    setCatalogSource(next);
    if (next === 'tmdb') {
      setSelectedAddonId(undefined);
      setSelectedStreamingCatalogId(undefined);
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(CATALOG_SOURCE_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
    }
  };

  const fetchRequestIdRef = useRef(0);
  const fetchAddonsData = useCallback(async () => {
    if (authLoading) return;
    const reqId = ++fetchRequestIdRef.current;
    setAddonsLoading(true);
    setAddonsError(null);
    try {
      const listPromise = listCinestreamAddons();
      if (streamMode === 'my-addons' || streamMode === 'store') {
        const listRes = await listPromise;
        if (reqId !== fetchRequestIdRef.current) return;
        setAddonsList(listRes.items ?? []);
        return;
      }

      if (catalogSource === 'tmdb') {
        const [listRes, tmdbRes] = await Promise.all([
          listPromise,
          getCinestreamCatalog({
            type: activeType,
            q: appliedQuery || undefined,
            streamingCatalogId: selectedStreamingCatalogId,
            source: 'tmdb',
          }),
        ]);
        if (reqId !== fetchRequestIdRef.current) return;
        setAddonsList(listRes.items ?? []);
        setTmdbCatalog(tmdbRes);
        setAddonCatalog(null);
        setActiveHeroIndex(0);
      } else {
        const [listRes, catalogRes] = await Promise.all([
          listPromise,
          getCinestreamAddonCatalog({
            type: activeType,
            q: appliedQuery || undefined,
            addonId: selectedAddonId,
            catalogId: selectedStreamingCatalogId,
          }),
        ]);
        if (reqId !== fetchRequestIdRef.current) return;
        setAddonsList(listRes.items ?? []);
        setAddonCatalog(catalogRes);
        setTmdbCatalog(null);
        setActiveHeroIndex(0);
      }
    } catch (err) {
      if (reqId !== fetchRequestIdRef.current) return;
      setAddonsError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar o catálogo e os add-ons do Claquet TV+.',
      );
    } finally {
      if (reqId === fetchRequestIdRef.current) {
        setAddonsLoading(false);
      }
    }
  }, [
    authLoading,
    streamMode,
    catalogSource,
    activeType,
    appliedQuery,
    selectedAddonId,
    selectedStreamingCatalogId,
  ]);

  useEffect(() => {
    void fetchAddonsData();
  }, [fetchAddonsData]);

  const handleToggleAddon = async (addon: CinestreamAddonView) => {
    setMutatingAddonId(addon.id);
    setAddonsError(null);
    setActionFeedback(null);
    try {
      await updateCinestreamAddonPreference(addon.id, {
        enabled: !addon.enabledForUser,
      });
      setActionFeedback(
        `${addon.name} ${!addon.enabledForUser ? 'ativado' : 'desativado'} com sucesso.`,
      );
      await fetchAddonsData();
    } catch (err) {
      setAddonsError(
        err instanceof Error ? err.message : `Não foi possível atualizar ${addon.name}.`,
      );
    } finally {
      setMutatingAddonId(null);
    }
  };

  const handleRemoveAddon = async (addon: CinestreamAddonView) => {
    setMutatingAddonId(addon.id);
    setAddonsError(null);
    setActionFeedback(null);
    try {
      await removeCinestreamAddon(addon.id);
      if (selectedAddonId === addon.id) {
        setSelectedAddonId(undefined);
      }
      setActionFeedback(`Add-on "${addon.name}" removido.`);
      await fetchAddonsData();
    } catch (err) {
      setAddonsError(
        err instanceof Error ? err.message : `Não foi possível remover ${addon.name}.`,
      );
    } finally {
      setMutatingAddonId(null);
    }
  };

  const handleImportManifest = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manifestUrlInput.trim();
    if (!trimmed) {
      setImportError('Informe a URL completa do manifesto Stremio (manifest.json).');
      return;
    }

    setImportSubmitting(true);
    setImportError(null);
    setActionFeedback(null);
    try {
      const res = await importCinestreamAddon(trimmed);
      setImportModalOpen(false);
      setManifestUrlInput('');
      setActionFeedback(`Add-on "${res.addon.name}" importado e pronto para uso.`);
      await Promise.all([refreshInstalledAddons(), fetchAddonsData()]);
    } catch (err) {
      setImportError(
        err instanceof Error
          ? err.message
          : 'Não foi possível importar este manifesto Stremio.',
      );
    } finally {
      setImportSubmitting(false);
    }
  };

  const activeCatalogShelves = useMemo(() => {
    if (catalogSource === 'tmdb') {
      return (tmdbCatalog?.shelves ?? []).map((shelf) => ({
        id: shelf.id,
        title: shelf.title,
        subtitle: shelf.subtitle,
        items: shelf.items.map(toAddonCatalogItemFromTmdb),
      }));
    }
    return (addonCatalog?.shelves ?? []).map((shelf) => ({
      id: shelf.id,
      title: shelf.title,
      subtitle: `Via ${shelf.addonName}`,
      items: shelf.items,
    }));
  }, [catalogSource, tmdbCatalog, addonCatalog]);

  const activeSearchResults = useMemo(() => {
    if (catalogSource === 'tmdb') {
      return (tmdbCatalog?.searchResults ?? []).map(toAddonCatalogItemFromTmdb);
    }
    return addonCatalog?.searchResults ?? [];
  }, [catalogSource, tmdbCatalog, addonCatalog]);

  const addonHeroItems = useMemo(() => {
    const seen = new Set<string>();
    const list: CinestreamAddonCatalogItem[] = [];
    if (catalogSource === 'tmdb' && tmdbCatalog?.hero) {
      const heroItem = toAddonCatalogItemFromTmdb(tmdbCatalog.hero);
      seen.add(`${heroItem.type}-${heroItem.externalId}`);
      list.push(heroItem);
    }
    for (const shelf of activeCatalogShelves) {
      for (const item of shelf.items) {
        const key = `${item.type}-${item.externalId}`;
        if (!seen.has(key) && (item.backdropUrl || item.posterUrl)) {
          seen.add(key);
          list.push(item);
        }
        if (list.length >= 6) break;
      }
      if (list.length >= 6) break;
    }
    return list;
  }, [catalogSource, tmdbCatalog, activeCatalogShelves]);

  const activeAddonHero = addonHeroItems[activeHeroIndex] ?? addonHeroItems[0] ?? null;
  const enabledAddonsCount = addonsList.filter(
    (a) => a.enabledForUser && a.status === 'ACTIVE',
  ).length;

  return (
    <div className="space-y-7">
      {/* Top Navigation Bar enxuta */}
      <nav
        aria-label="Navegação do Claquet TV+"
        className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-3.5"
      >
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#0064FF] text-white shadow-[0_0_18px_rgba(0,100,255,0.6)]">
              <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
            </span>
            <h1 className="font-display text-xl font-bold tracking-tight text-[var(--text)] sm:text-2xl">
              Claquet TV+
            </h1>
          </div>

          <div
            role="tablist"
            aria-label="Tipo no Claquet TV+"
            className="flex items-center gap-5"
          >
            {(
              [
                { value: 'ALL', label: 'Tudo' },
                { value: 'MOVIE', label: 'Filmes' },
                { value: 'SERIES', label: 'Séries' },
              ] as const
            ).map(({ value, label }) => {
              const active = activeType === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveType(value)}
                  className={`relative touch-manipulation py-1.5 text-xs font-bold uppercase tracking-[0.1em] transition-colors ${
                    active
                      ? 'text-[var(--text)] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#0064FF]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(searchInput);
            }}
            className="flex items-center gap-1.5"
          >
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Buscar no Claquet TV+..."
                aria-label="Buscar filmes ou séries no Claquet TV+"
                className="h-9 min-w-0 w-full flex-1 rounded-[4px] border border-[var(--border)] bg-[var(--bg-elevated)] pr-3 pl-8 text-xs text-[var(--text)] transition-all placeholder:text-[var(--text-muted)] focus:border-[#0064FF] focus:outline-none sm:w-52"
              />
            </div>
            <button
              type="submit"
              className="h-9 rounded-[4px] bg-[#0064FF] px-3.5 text-xs font-extrabold uppercase tracking-wider text-white transition-colors hover:bg-[#0052d4]"
            >
              Buscar
            </button>
            {(searchInput || appliedQuery) && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setAppliedQuery('');
                }}
                className="h-9 rounded-[4px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
              >
                Limpar
              </button>
            )}
          </form>
        </div>
      </nav>

      {/* Seletor entre Catálogo, Meus Add-ons, Loja de Addons e Switch de origem do catálogo */}
      <section
        aria-label="Seletor de modalidade do Claquet TV+"
        className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-white/10 bg-gradient-to-r from-[#071126] via-[#050c1b] to-[#071126] px-4 py-3"
      >
        <div
          role="tablist"
          aria-label="Modalidade do Claquet TV+"
          className="flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={streamMode === 'catalog'}
            onClick={() => {
              setStreamMode('catalog');
              setActiveHeroIndex(0);
            }}
            className={`inline-flex items-center gap-2 rounded-[6px] border px-4 py-2 text-xs font-extrabold tracking-wide transition-all ${
              streamMode === 'catalog'
                ? 'border-[#0064FF] bg-[#0064FF] text-white shadow-[0_6px_18px_-4px_rgba(0,100,255,0.7)]'
                : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/40 hover:text-white'
            }`}
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Catálogo</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={streamMode === 'my-addons'}
            onClick={() => {
              setStreamMode('my-addons');
              setActiveHeroIndex(0);
            }}
            className={`inline-flex items-center gap-2 rounded-[6px] border px-4 py-2 text-xs font-extrabold tracking-wide transition-all ${
              streamMode === 'my-addons'
                ? 'border-[#0064FF] bg-[#0064FF] text-white shadow-[0_6px_18px_-4px_rgba(0,100,255,0.7)]'
                : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/40 hover:text-white'
            }`}
          >
            <Puzzle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Meus Add-ons ({addonsList.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={streamMode === 'store'}
            onClick={() => {
              setStreamMode('store');
              setActiveHeroIndex(0);
            }}
            className={`inline-flex items-center gap-2 rounded-[6px] border px-4 py-2 text-xs font-extrabold tracking-wide transition-all ${
              streamMode === 'store'
                ? 'border-[#0064FF] bg-[#0064FF] text-white shadow-[0_6px_18px_-4px_rgba(0,100,255,0.7)]'
                : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/40 hover:text-white'
            }`}
          >
            <Store className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Loja de Addons</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5 rounded-[8px] border border-white/10 bg-white/[0.04] px-3 py-1.5">
            <Switch
              checked={catalogSource === 'addons'}
              size="sm"
              ariaLabel="Usar catálogo próprio dos add-ons"
              onChange={handleCatalogSourceToggle}
            />
            <div className="leading-tight">
              <p className="text-xs font-semibold text-white">
                Catálogo próprio dos add-ons
              </p>
              <p className="text-[10px] text-slate-300">
                {catalogSource === 'addons'
                  ? 'Add-ons de catálogo liberados na Loja'
                  : 'Usando catálogo TMDB do Claquet'}
              </p>
            </div>
          </div>

          <p className="hidden text-xs text-slate-300 lg:block">
            {enabledAddonsCount} add-on(s) ativo(s)
          </p>
        </div>
      </section>

      {streamMode === 'store' ? (
        <AddonStoreSection
          installedAddons={addonsList}
          includeCatalogs={catalogSource === 'addons'}
          mutatingAddonId={mutatingAddonId}
          onToggleInstalledAddon={(addon) => void handleToggleAddon(addon)}
          onRefreshInstalled={refreshInstalledAddons}
          onOpenImportUrlModal={() => {
            setImportError(null);
            setImportModalOpen(true);
          }}
          onGoToManageAddons={() => setStreamMode('my-addons')}
        />
      ) : streamMode === 'my-addons' ? (
        <div className="space-y-7">
          {addonsError ? (
            <div className="space-y-2">
              <AlertBanner variant="error" message={addonsError} />
              <Button variant="secondary" onClick={() => void fetchAddonsData()}>
                Tentar novamente
              </Button>
            </div>
          ) : null}
          {actionFeedback ? <AlertBanner variant="success" message={actionFeedback} /> : null}

          {/* Gerenciamento dos Add-ons instalados */}
          <section
            aria-label="Add-ons disponíveis no Claquet TV+"
            className="space-y-4 rounded-[12px] border border-white/10 bg-[#050c1b]/80 p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white sm:text-lg">
                  Seus Add-ons do Claquet TV+
                </h2>
                <p className="text-xs text-slate-300">
                  FenixFlix e The Movie Database Addon vêm sincronizados como add-ons padrão. Ative,
                  desative ou importe outros manifestos Stremio compatíveis.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedAddonId ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setSelectedAddonId(undefined)}
                  >
                    Mostrar todos
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void fetchAddonsData()}
                  disabled={addonsLoading}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Atualizar
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setStreamMode('store')}
                >
                  <Store className="h-3.5 w-3.5" aria-hidden="true" />
                  Explorar loja
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => {
                    setImportError(null);
                    setImportModalOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Adicionar add-on
                </Button>
              </div>
            </div>

            {addonsLoading && addonsList.length === 0 ? (
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 2 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-28 animate-pulse rounded-[10px] border border-white/10 bg-white/5"
                  />
                ))}
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {addonsList.map((addon) => {
                  const statusBadge = getAddonStatusBadge(addon);
                  const isMutating = mutatingAddonId === addon.id;
                  const isFiltered = selectedAddonId === addon.id;

                  return (
                    <div
                      key={addon.id}
                      className={`flex flex-col justify-between gap-3 rounded-[10px] border p-4 transition-colors ${
                        isFiltered
                          ? 'border-[#0064FF] bg-[#071530]'
                          : 'border-white/10 bg-[#081022]/90 hover:border-white/25'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            {addon.logoUrl ? (
                              <img
                                src={addon.logoUrl}
                                alt=""
                                className="h-8 w-8 shrink-0 rounded-[6px] bg-white/10 object-cover"
                              />
                            ) : (
                              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] bg-[#0064FF]/20 text-[#60a5fa]">
                                <Puzzle className="h-4 w-4" aria-hidden="true" />
                              </span>
                            )}
                            <div className="min-w-0">
                              <h3 className="truncate text-sm font-bold text-white">
                                {addon.name}
                              </h3>
                              <p className="truncate text-[11px] text-slate-400">
                                {addon.manifestId} · v{addon.version}
                              </p>
                            </div>
                          </div>

                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${statusBadge.className}`}
                          >
                            {statusBadge.label}
                          </span>
                        </div>

                        {addon.description ? (
                          <p className="line-clamp-2 text-xs text-slate-300">
                            {addon.description}
                          </p>
                        ) : null}

                        {addon.lastError ? (
                          <p className="rounded-[6px] border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                            {addon.lastError}
                          </p>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-300">
                          {addon.isGlobalDefault ? (
                            <span className="rounded bg-[#0064FF]/25 px-1.5 py-0.5 font-bold uppercase tracking-wider text-sky-200">
                              Padrão
                            </span>
                          ) : null}
                          <span className="rounded bg-white/5 px-1.5 py-0.5">
                            {addon.protocol === 'CINESTREAM_NATIVE' ? 'Nativo' : 'Stremio'}
                          </span>
                          {addon.resources.slice(0, 4).map((resName) => (
                            <span
                              key={resName}
                              className="rounded bg-white/5 px-1.5 py-0.5 uppercase"
                            >
                              {resName}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            aria-pressed={addon.enabledForUser}
                            disabled={isMutating || addon.isBlocked || addon.status === 'BLOCKED'}
                            onClick={() => void handleToggleAddon(addon)}
                            className={`inline-flex items-center gap-1.5 rounded-[5px] border px-2.5 py-1 text-xs font-bold transition-colors disabled:opacity-50 ${
                              addon.enabledForUser
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                                : 'border-white/15 bg-white/5 text-slate-200 hover:border-white/40'
                            }`}
                          >
                            <Power className="h-3 w-3" aria-hidden="true" />
                            {addon.enabledForUser ? 'Ativo' : 'Ativar'}
                          </button>

                          {addon.catalogsCount > 0 ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedAddonId((prev) =>
                                  prev === addon.id ? undefined : addon.id,
                                );
                                handleCatalogSourceToggle(true);
                                setStreamMode('catalog');
                              }}
                              className={`rounded-[5px] border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                isFiltered
                                  ? 'border-[#0064FF] bg-[#0064FF]/25 text-white'
                                  : 'border-white/15 bg-white/5 text-slate-300 hover:text-white'
                              }`}
                            >
                              {isFiltered ? 'Filtrando' : 'Ver catálogo'}
                            </button>
                          ) : null}
                        </div>

                        {addon.canUninstall ? (
                          <button
                            type="button"
                            aria-label={`Remover ${addon.name}`}
                            disabled={isMutating}
                            onClick={() => void handleRemoveAddon(addon)}
                            className="inline-flex items-center gap-1 rounded-[5px] border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-xs font-semibold text-red-200 transition-colors hover:bg-red-500/20 disabled:opacity-50"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            Remover
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-7">
          {addonsError ? (
            <div className="space-y-2">
              <AlertBanner variant="error" message={addonsError} />
              <Button variant="secondary" onClick={() => void fetchAddonsData()}>
                Tentar novamente
              </Button>
            </div>
          ) : null}
          {actionFeedback ? <AlertBanner variant="success" message={actionFeedback} /> : null}

          {(addonCatalog?.errors?.length ?? 0) > 0 && catalogSource === 'addons' ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-[10px] border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-bold">Alguns add-ons não responderam nesta consulta:</p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {addonCatalog?.errors.map((err, idx) => (
                    <li key={`${err.addonId}-${idx}`}>
                      <span className="font-semibold">{err.addonName}:</span> {err.message}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}

          {(catalogSource === 'tmdb' || (addonCatalog?.streamingServices?.length ?? 0) > 0) ? (
            <section
              aria-label="Serviços de streaming"
              className="space-y-2.5 rounded-[12px] border border-white/10 bg-[#050c1b]/80 p-3.5 sm:p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-200">
                  Serviços de Streaming
                </p>
                {selectedStreamingCatalogId ? (
                  <button
                    type="button"
                    onClick={() => setSelectedStreamingCatalogId(undefined)}
                    className="text-xs font-semibold text-[#60a5fa] transition-colors hover:text-white"
                  >
                    Ver catálogo geral
                  </button>
                ) : null}
              </div>

              <div className="scrollbar-none flex items-center gap-2.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  aria-pressed={!selectedStreamingCatalogId}
                  onClick={() => setSelectedStreamingCatalogId(undefined)}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-[8px] border px-3 py-2 text-xs font-bold transition-all ${
                    !selectedStreamingCatalogId
                      ? 'border-[#0064FF] bg-[#0064FF] text-white shadow-[0_6px_18px_-4px_rgba(0,100,255,0.65)]'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/30 hover:text-white'
                  }`}
                >
                  Todos
                </button>

                {(catalogSource === 'addons' && (addonCatalog?.streamingServices?.length ?? 0) > 0
                  ? (addonCatalog?.streamingServices ?? DEFAULT_STREAMING_SERVICES)
                  : DEFAULT_STREAMING_SERVICES
                ).map((service) => {
                  const isSelected = selectedStreamingCatalogId === service.catalogId;
                  return (
                    <button
                      key={service.catalogId}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() =>
                        setSelectedStreamingCatalogId((prev) =>
                          prev === service.catalogId ? undefined : service.catalogId,
                        )
                      }
                      className={`inline-flex shrink-0 items-center gap-2.5 rounded-[8px] border px-3 py-1.5 text-xs font-semibold transition-all ${
                        isSelected
                          ? 'border-[#0064FF] bg-[#0064FF]/20 text-white ring-1 ring-[#0064FF] shadow-[0_6px_18px_-4px_rgba(0,100,255,0.45)]'
                          : 'border-white/10 bg-white/5 text-slate-200 hover:border-white/30 hover:bg-white/10'
                      }`}
                    >
                      {service.logoUrl ? (
                        <img
                          src={service.logoUrl}
                          alt={service.name}
                          decoding="async"
                          className="h-7 w-7 shrink-0 rounded-[6px] object-cover"
                        />
                      ) : null}
                      <span className="whitespace-nowrap">{service.name}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          {activeAddonHero ? (
            <section
              aria-label={`Destaque: ${activeAddonHero.title}`}
              onPointerDown={(e) => {
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                clearHeroLongPress();
                heroStartPointRef.current = { x: e.clientX, y: e.clientY };
                heroLongPressTimerRef.current = window.setTimeout(() => {
                  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                    navigator.vibrate(12);
                  }
                  setQuickCardTarget(activeAddonHero);
                  clearHeroLongPress();
                }, CONTINUE_LONG_PRESS_MS);
              }}
              onPointerMove={(e) => {
                if (!heroStartPointRef.current) return;
                if (
                  Math.abs(e.clientX - heroStartPointRef.current.x) > CONTINUE_MOVE_THRESHOLD_PX ||
                  Math.abs(e.clientY - heroStartPointRef.current.y) > CONTINUE_MOVE_THRESHOLD_PX
                ) {
                  clearHeroLongPress();
                }
              }}
              onPointerUp={clearHeroLongPress}
              onPointerCancel={clearHeroLongPress}
              onContextMenu={(e) => {
                e.preventDefault();
                clearHeroLongPress();
                setQuickCardTarget(activeAddonHero);
              }}
              className="relative overflow-hidden rounded-[12px] border border-white/10 bg-[#02060d] text-white shadow-[0_32px_80px_-24px_rgba(0,0,0,0.95)]"
            >
              {activeAddonHero.backdropUrl || activeAddonHero.posterUrl ? (
                <img
                  src={activeAddonHero.backdropUrl ?? activeAddonHero.posterUrl ?? undefined}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 h-full w-full object-cover object-center opacity-70"
                />
              ) : null}
              <div className="absolute inset-0 bg-gradient-to-r from-[#02060d] via-[#02060d]/85 to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#02060d] via-[#02060d]/25 to-black/35" />

              <div className="relative z-10 flex min-h-[380px] flex-col justify-end gap-6 p-6 sm:min-h-[440px] sm:p-10 lg:flex-row lg:items-end lg:justify-between">
                <div className="max-w-xl space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                    {activeAddonHero.effectiveBrAge ? (
                      <BrAgeBadge age={activeAddonHero.effectiveBrAge} />
                    ) : null}
                    <span className="font-semibold uppercase tracking-wider text-slate-200">
                      {activeAddonHero.type === 'MOVIE' ? 'Filme' : 'Série'}
                    </span>
                    {activeAddonHero.releaseYear ? <span>· {activeAddonHero.releaseYear}</span> : null}
                    {activeAddonHero.tmdbRating ? (
                      <span className="inline-flex items-center gap-1 font-bold text-white">
                        ·
                        <Star className="h-3.5 w-3.5 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
                        {activeAddonHero.tmdbRating.toFixed(1)}
                      </span>
                    ) : null}
                  </div>

                  <h2 className="font-display text-3xl font-extrabold uppercase leading-[1.04] tracking-tight text-white sm:text-5xl">
                    {activeAddonHero.title}
                  </h2>

                  {activeAddonHero.overview ? (
                    <p className="line-clamp-3 text-sm leading-relaxed text-slate-200/90">
                      {activeAddonHero.overview}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <Link
                      href={
                        activeAddonHero.contentId
                          ? `/stream/${activeAddonHero.contentId}`
                          : `/descoberta?q=${encodeURIComponent(activeAddonHero.title)}`
                      }
                      className="inline-flex h-11 items-center gap-2 rounded-[4px] bg-[#0064FF] px-7 text-xs font-extrabold uppercase tracking-[0.12em] text-white shadow-[0_10px_28px_-6px_rgba(0,100,255,0.65)] transition-all hover:scale-[1.02] hover:bg-[#0052d4]"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      {activeAddonHero.contentId ? 'Assistir agora' : 'Encontrar no Claquet'}
                    </Link>
                  </div>
                </div>

                {addonHeroItems.length > 1 ? (
                  <div
                    aria-label="Destaques dos add-ons"
                    className="scrollbar-none flex items-end gap-2.5 overflow-x-auto pt-2 pb-1 lg:max-w-[52%] lg:justify-end"
                  >
                    {addonHeroItems.map((item, idx) => {
                      const selected = item.externalId === activeAddonHero.externalId;
                      return (
                        <button
                          key={`${item.addonKey}-${item.externalId}`}
                          type="button"
                          onClick={() => setActiveHeroIndex(idx)}
                          aria-label={`Selecionar destaque ${item.title}`}
                          aria-pressed={selected}
                          className={`relative aspect-[2/3] w-[66px] shrink-0 overflow-hidden rounded-[6px] bg-[#0a1222] transition-all duration-200 sm:w-[82px] ${
                            selected
                              ? 'scale-[1.06] opacity-100 ring-2 ring-white shadow-[0_12px_28px_rgba(0,0,0,0.85)]'
                              : 'opacity-65 hover:opacity-100 hover:ring-1 hover:ring-white/70'
                          }`}
                        >
                          {item.posterUrl ? (
                            <img
                              src={item.posterUrl}
                              alt={item.title}
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          {continueList.length > 0 ? (
            <StreamCarouselRow
              ariaLabel="Continuar assistindo"
              title="Continuar assistindo"
              rightSlot={
                <span className="text-[11px] font-medium text-[var(--text-muted)]">
                  Retome de onde parou
                </span>
              }
            >
              {continueList.map((entry) => (
                <ContinueWatchingCard
                  key={`${entry.contentId}-${entry.seasonNumber ?? 0}-${entry.episodeNumber ?? 0}`}
                  entry={entry}
                  onOpenActions={openContinueActions}
                />
              ))}
            </StreamCarouselRow>
          ) : null}

          {appliedQuery.trim() ? (
            <section
              className="space-y-4"
              aria-label={
                catalogSource === 'tmdb'
                  ? 'Resultados da busca no catálogo TMDB'
                  : 'Resultados da busca nos add-ons'
              }
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[var(--text)] sm:text-lg">
                  {catalogSource === 'tmdb'
                    ? `Resultados no catálogo TMDB para “${appliedQuery}”`
                    : `Resultados nos add-ons para “${appliedQuery}”`}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setAppliedQuery('');
                  }}
                  className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-semibold text-[#0064FF] hover:border-[#0064FF]"
                >
                  Limpar busca
                </button>
              </div>
              {activeSearchResults.length === 0 ? (
                <Card className="p-8 text-center text-sm text-[var(--text-muted)]">
                  Nenhum item encontrado para essa busca. Você também pode abrir qualquer título pelo
                  catálogo do Claquet em{' '}
                  <Link href="/descoberta" className="font-semibold text-[#0064FF] underline">
                    Descoberta
                  </Link>
                  .
                </Card>
              ) : (
                <div className="flex flex-wrap gap-3.5">
                  {activeSearchResults.map((item) => (
                    <AddonPosterCard
                      key={`${item.addonKey}-${item.type}-${item.externalId}`}
                      item={item}
                      onLongPressActions={(selected) => setQuickCardTarget(selected)}
                    />
                  ))}
                </div>
              )}
            </section>
          ) : null}

          {activeCatalogShelves.map((shelf) => (
            <StreamCarouselRow
              key={shelf.id}
              ariaLabel={shelf.title}
              title={shelf.title}
              subtitle={shelf.subtitle}
            >
              {shelf.items.map((item) => (
                <AddonPosterCard
                  key={`${shelf.id}-${item.externalId}`}
                  item={item}
                  showTypeBadge={activeType === 'ALL' && shelf.id === 'watchlist'}
                  onLongPressActions={(selected) => setQuickCardTarget(selected)}
                />
              ))}
            </StreamCarouselRow>
          ))}

          {!addonsLoading &&
          activeCatalogShelves.length === 0 &&
          !appliedQuery.trim() ? (
            <section
              aria-label="Descoberta com add-ons no Claquet TV+"
              className="relative overflow-hidden rounded-[12px] border border-white/10 bg-[#02060d] p-7 text-white sm:p-10"
            >
              <div className="relative z-10 max-w-2xl space-y-3.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.14em] text-[#3b82f6]">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Catálogo integrado Claquet + Add-ons
                </span>
                <h2 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                  Escolha qualquer filme ou série para reproduzir pelos seus add-ons
                </h2>
                <p className="text-sm leading-relaxed text-slate-300">
                  Os add-ons de stream e legendas ativos são consultados automaticamente ao abrir a
                  página de reprodução de qualquer título no Claquet. Para exibir fileiras extras
                  aqui, importe também um add-on Stremio com catálogos públicos ou explore o catálogo
                  oficial.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    href="/descoberta"
                    className="inline-flex h-10 items-center gap-2 rounded-[4px] bg-[#0064FF] px-5 text-xs font-extrabold uppercase tracking-[0.12em] text-white transition-colors hover:bg-[#0052d4]"
                  >
                    <Compass className="h-4 w-4" aria-hidden="true" />
                    Explorar catálogo Claquet
                  </Link>
                  <button
                    type="button"
                    onClick={() => setStreamMode('store')}
                    className="inline-flex h-10 items-center gap-2 rounded-[4px] border border-white/20 bg-white/5 px-5 text-xs font-bold uppercase tracking-[0.1em] text-white transition-colors hover:border-white/50"
                  >
                    Explorar Loja de Addons
                  </button>
                </div>
              </div>
            </section>
          ) : null}
        </div>
      )}

      {/* Modal de importação por URL de manifesto Stremio */}
      <Modal
        open={importModalOpen}
        onClose={() => {
          if (!importSubmitting) {
            setImportModalOpen(false);
          }
        }}
        title="Importar add-on Stremio"
        description="Cole a URL completa do arquivo manifest.json (HTTPS público). O Claquet TV+ valida SSRF, esquema e recursos suportados antes de ativar."
      >
        <form onSubmit={(e) => void handleImportManifest(e)} className="space-y-4">
          {importError ? <AlertBanner variant="error" message={importError} /> : null}

          <div className="space-y-1.5">
            <label
              htmlFor="addon-manifest-url"
              className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]"
            >
              URL do manifesto Stremio
            </label>
            <input
              id="addon-manifest-url"
              type="url"
              required
              value={manifestUrlInput}
              onChange={(e) => setManifestUrlInput(e.target.value)}
              placeholder="https://exemplo.com/manifest.json"
              className="h-10 w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-sm text-[var(--text)] focus:border-[#0064FF] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={importSubmitting}
              onClick={() => setImportModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={importSubmitting}>
              {importSubmitting ? 'Validando manifesto...' : 'Importar add-on'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal de ações rápidas e avaliação para Continuar assistindo */}
      <Modal
        open={Boolean(continueActionTarget)}
        onClose={() => {
          if (!continueActionBusy) {
            setContinueActionTarget(null);
          }
        }}
        title={continueActionTarget?.title ?? 'Ações rápidas'}
        description={
          continueActionTarget?.type === 'SERIES' &&
          continueActionTarget.seasonNumber &&
          continueActionTarget.episodeNumber
            ? `Série · Temporada ${continueActionTarget.seasonNumber}, Episódio ${continueActionTarget.episodeNumber}`
            : continueActionTarget?.type === 'SERIES'
              ? 'Série · Continuar assistindo'
              : 'Filme · Continuar assistindo'
        }
        variant="sheet"
      >
        {continueActionTarget ? (
          <div className="space-y-4">
            {continueActionError ? (
              <AlertBanner variant="error" message={continueActionError} />
            ) : null}

            {continueActionView === 'menu' ? (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!isAuthenticated) {
                      setContinueActionError(
                        'Entre na sua conta para avaliar e registrar uma sessão.',
                      );
                      return;
                    }
                    setContinueActionError(null);
                    setContinueActionView('rate');
                  }}
                  className="flex w-full items-center justify-between rounded-[10px] border border-white/10 bg-white/[0.04] px-4 py-3 text-left text-sm font-semibold text-white transition-colors hover:border-[#0064FF] hover:bg-[#0064FF]/15"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Star className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
                    <span>
                      {continueActionTarget.type === 'SERIES'
                        ? 'Avaliar série (nota e sessão)'
                        : 'Avaliar filme (nota e sessão)'}
                    </span>
                  </span>
                </button>

                <Link
                  href={`/conteudo/${continueActionTarget.contentId}`}
                  onClick={() => setContinueActionTarget(null)}
                  className="flex w-full items-center justify-between rounded-[10px] border border-white/10 bg-white/[0.04] px-4 py-3 text-left text-sm font-semibold text-white transition-colors hover:border-white/30 hover:bg-white/10"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <ExternalLink className="h-4 w-4 text-slate-300" aria-hidden="true" />
                    <span>Ver ficha completa</span>
                  </span>
                </Link>

                {offlineSupported && (
                  <button
                    type="button"
                    disabled={quickDownloadBusy}
                    onClick={() =>
                      void handleQuickDownloadItem({
                        contentId: continueActionTarget.contentId,
                        type: continueActionTarget.type,
                        title: continueActionTarget.title,
                        posterUrl: getTmdbPosterUrl(continueActionTarget.posterPath, 'w342'),
                      })
                    }
                    className="flex w-full items-center justify-between rounded-[10px] border border-white/10 bg-white/[0.04] px-4 py-3 text-left text-sm font-semibold text-white transition-colors hover:border-[#0064FF] hover:bg-[#0064FF]/15 disabled:opacity-50"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Download className="h-4 w-4 text-[#60a5fa]" aria-hidden="true" />
                      <span>
                        {quickDownloadBusy
                          ? 'Preparando download...'
                          : continueActionTarget.type === 'SERIES'
                            ? 'Baixar episódios / temporada'
                            : 'Baixar'}
                      </span>
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={continueActionBusy}
                  onClick={() => void handleRemoveFromContinueWatching(continueActionTarget)}
                  className="flex w-full items-center justify-between rounded-[10px] border border-red-500/25 bg-red-500/10 px-4 py-3 text-left text-sm font-semibold text-red-200 transition-colors hover:border-red-400/50 hover:bg-red-500/20 disabled:opacity-50"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    <span>Remover de Continuar assistindo</span>
                  </span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-[var(--text-muted)]">
                  Escolha sua nota (1 a {MAX_RATING_BUCKETS} baldes) e se gostou. Ao salvar, uma
                  sessão assistida será registrada e o título sairá de Continuar assistindo.
                </p>

                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Nota (baldes de pipoca)
                  </p>
                  <PopcornRating
                    value={pendingRating}
                    onChange={(val) => {
                      setPendingRating(val);
                      if (val !== null) {
                        setPendingLiked(classifyRatingBucket(val));
                      }
                    }}
                    size="md"
                  />
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Avaliação rápida
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      aria-pressed={pendingLiked === true}
                      onClick={() => setPendingLiked((prev) => (prev === true ? null : true))}
                      className={`inline-flex items-center gap-1.5 rounded-[8px] border px-3 py-2 text-xs font-bold transition-colors ${
                        pendingLiked === true
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                          : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/35'
                      }`}
                    >
                      <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                      Gostei
                    </button>
                    <button
                      type="button"
                      aria-pressed={pendingLiked === false}
                      onClick={() => setPendingLiked((prev) => (prev === false ? null : false))}
                      className={`inline-flex items-center gap-1.5 rounded-[8px] border px-3 py-2 text-xs font-bold transition-colors ${
                        pendingLiked === false
                          ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                          : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/35'
                      }`}
                    >
                      <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                      Não gostei
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-2 border-t border-white/10 pt-3">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={continueActionBusy}
                    onClick={() => setContinueActionView('menu')}
                  >
                    Voltar
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={
                      continueActionBusy || (pendingRating === null && pendingLiked === null)
                    }
                    onClick={() => void handleSaveContinueWatchingRating()}
                  >
                    <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    {continueActionBusy ? 'Salvando...' : 'Salvar avaliação'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Modal>
      {/* Modal de ações rápidas por long-press (cards e banner mobile) */}
      <Modal
        open={Boolean(quickCardTarget)}
        onClose={() => {
          if (!quickDownloadBusy) setQuickCardTarget(null);
        }}
        title={quickCardTarget?.title ?? 'Ações rápidas'}
        description={
          quickCardTarget
            ? quickCardTarget.type === 'SERIES'
              ? 'Série · Escolha uma ação rápida'
              : 'Filme · Escolha uma ação rápida'
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        {quickCardTarget ? (
          <div className="space-y-2.5">
            {offlineSupported && (
              <button
                type="button"
                disabled={quickDownloadBusy}
                onClick={() => void handleQuickDownloadItem(quickCardTarget)}
                className="flex w-full items-center justify-between rounded-[10px] border border-[#0064FF]/40 bg-[#0064FF]/15 px-4 py-3 text-left text-sm font-bold text-white transition-colors hover:bg-[#0064FF]/25 disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Download className="h-4 w-4 text-[#60a5fa]" aria-hidden="true" />
                  <span>
                    {quickDownloadBusy
                      ? 'Preparando download...'
                      : quickCardTarget.type === 'SERIES'
                        ? 'Baixar (episódio ou temporada)'
                        : 'Baixar'}
                  </span>
                </span>
              </button>
            )}

            <Link
              href={
                quickCardTarget.contentId
                  ? `/stream/${quickCardTarget.contentId}`
                  : `/descoberta?q=${encodeURIComponent(quickCardTarget.title)}`
              }
              onClick={() => setQuickCardTarget(null)}
              className="flex w-full items-center justify-between rounded-[10px] border border-white/10 bg-white/[0.04] px-4 py-3 text-left text-sm font-semibold text-white transition-colors hover:border-white/30 hover:bg-white/10"
            >
              <span className="inline-flex items-center gap-2.5">
                <Play className="h-4 w-4 text-slate-300" aria-hidden="true" />
                <span>Assistir agora</span>
              </span>
            </Link>

            {quickCardTarget.contentId ? (
              <Link
                href={`/conteudo/${quickCardTarget.contentId}`}
                onClick={() => setQuickCardTarget(null)}
                className="flex w-full items-center justify-between rounded-[10px] border border-white/10 bg-white/[0.04] px-4 py-3 text-left text-sm font-semibold text-white transition-colors hover:border-white/30 hover:bg-white/10"
              >
                <span className="inline-flex items-center gap-2.5">
                  <ExternalLink className="h-4 w-4 text-slate-300" aria-hidden="true" />
                  <span>Ver ficha completa</span>
                </span>
              </Link>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Modal seletor de download de série (por episódio ou temporada completa) */}
      {seriesDownloadTarget ? (
        <TVSeriesDownloadModal
          item={{
            id: seriesDownloadTarget.contentId,
            tmdbId: seriesDownloadTarget.contentId,
            type: 'SERIES',
            title: seriesDownloadTarget.title,
            posterPath: seriesDownloadTarget.posterPath ?? null,
            backdropPath: null,
            releaseYear: null,
            tmdbRating: null,
            effectiveBrAge: null,
          } as unknown as import('@/components/tv/tv-types').TVCatalogRailItem}
          seasons={seriesDownloadTarget.seasons}
          onDownloadStarted={(msg) => setActionFeedback(msg)}
          onClose={() => setSeriesDownloadTarget(null)}
        />
      ) : null}
    </div>
  );
}
