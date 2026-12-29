'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Check,
  Download,
  Film,
  FolderPlus,
  Loader2,
  Play,
  Star,
  X,
} from 'lucide-react';
import { addCollectionItem, apiRequest, getCollections } from '@/lib/api';
import {
  getCinestreamTitleDetail,
  getSavedPlaybackProgress,
  partitionSourcesByPtBr,
  pickBestTrailer,
  listTrailerKeys,
  type CinestreamCatalogItem,
  type CinestreamSeasonInfo,
  type CinestreamSource,
  type CinestreamTrailerInfo,
} from '@/lib/cinestream-api';
import { getCinestreamAddonStreams } from '@/lib/cinestream-addons-api';
import { getTitleReviews } from '@/lib/social-api';
import { isOfflineDownloadSupported } from '@/lib/native-downloads';
import { startQuickMovieDownload } from '@/lib/quick-download';
import type { CollectionSummaryDto, ContentDetailDto } from '@/lib/types';
import { RatingPopcornSelector } from './RatingPopcornSelector';
import { TVSeriesDownloadModal } from './TVSeriesDownloadModal';
import { TVTrailerModal } from './TVTrailerModal';
import { useTVGridNavigation } from './useTVGridNavigation';
import {
  DEFAULT_TV_PREFERENCES,
  formatTVDurationHms,
  loadTVPreferences,
  recordTVDiagnosticError,
  saveTVPreferences,
  tmdbImageUrl,
  type TVPreferences,
  type TVUserTitleBadge,
} from './tv-types';

const STREAM_CACHE_TTL_MS = 5 * 60_000;
const STREAM_CACHE_MAX_ENTRIES = 30;
const streamPrefetchCache = new Map<string, { sources: CinestreamSource[]; cachedAt: number }>();

function getCachedStreams(key: string): CinestreamSource[] | null {
  const entry = streamPrefetchCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > STREAM_CACHE_TTL_MS) {
    streamPrefetchCache.delete(key);
    return null;
  }
  return entry.sources;
}

function setCachedStreams(key: string, sources: CinestreamSource[]) {
  if (streamPrefetchCache.has(key)) streamPrefetchCache.delete(key);
  while (streamPrefetchCache.size >= STREAM_CACHE_MAX_ENTRIES) {
    const oldest = streamPrefetchCache.keys().next().value;
    if (oldest === undefined) break;
    streamPrefetchCache.delete(oldest);
  }
  streamPrefetchCache.set(key, { sources, cachedAt: Date.now() });
}

function getQualityScore(source: CinestreamSource, preferredQuality?: TVPreferences['defaultQuality']): number {
  const label = `${source.quality ?? ''} ${source.label ?? ''} ${source.providerId ?? ''}`.toLowerCase();
  const is4k = label.includes('2160') || label.includes('4k') || label.includes('uhd');
  const is1080 = label.includes('1080') || label.includes('fhd');
  const is720 = label.includes('720') || label.includes('hd');
  if (preferredQuality === '4K') return is4k ? 3 : is1080 ? 2 : is720 ? 1 : 0;
  if (preferredQuality === '720p') return is720 ? 3 : is1080 ? 2 : is4k ? 1 : 0;
  return is1080 ? 3 : is4k ? 2 : is720 ? 1 : 0;
}

function orderSourcesByPreferences(
  sources: CinestreamSource[],
  prefs?: TVPreferences,
): CinestreamSource[] {
  const { ptBrSources, nonPtBrSources } = partitionSourcesByPtBr(sources);
  const preferOriginal =
    prefs?.preferredAudioMode === 'legendado' || prefs?.preferredAudio === 'en';
  const sortGroup = (group: CinestreamSource[]) =>
    [...group].sort(
      (a, b) => getQualityScore(b, prefs?.defaultQuality) - getQualityScore(a, prefs?.defaultQuality),
    );
  return preferOriginal
    ? [...sortGroup(nonPtBrSources), ...sortGroup(ptBrSources)]
    : [...sortGroup(ptBrSources), ...sortGroup(nonPtBrSources)];
}

interface StreailerEntry {
  kind?: 'stream' | 'youtube';
  url?: string;
  key?: string;
  title?: string;
  language?: string | null;
}

interface TVTitleDetailModalProps {
  item: CinestreamCatalogItem;
  inWatchlist: boolean;
  isLightTheme?: boolean;
  preferences?: TVPreferences;
  savedProgress?: {
    positionSeconds: number;
    durationSeconds: number;
    seasonNumber?: number;
    episodeNumber?: number;
    completed?: boolean;
  } | null;
  onClose: () => void;
  onWatchlistChange: (contentId: number, inWishlist: boolean) => void;
  onUserStateChange?: (contentId: number, patch: Partial<TVUserTitleBadge>) => void;
  onStartPlayback: (payload: {
    title: string;
    subtitle?: string;
    sources: CinestreamSource[];
    initialSourceIndex: number;
    initialPositionSeconds?: number;
    seasons: CinestreamSeasonInfo[];
    seasonNumber?: number;
    episodeNumber?: number;
    cast?: Array<{ name: string; character?: string | null; profilePath?: string | null }>;
  }) => void;
}

export function TVTitleDetailModal({
  item,
  inWatchlist,
  isLightTheme = false,
  preferences,
  savedProgress,
  onClose,
  onWatchlistChange,
  onUserStateChange,
  onStartPlayback,
}: TVTitleDetailModalProps) {
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<ContentDetailDto | null>(null);
  const [seasons, setSeasons] = useState<CinestreamSeasonInfo[]>([]);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEpisode, setSelectedEpisode] = useState<number>(1);
  const [sources, setSources] = useState<CinestreamSource[]>([]);
  const [loadingStreams, setLoadingStreams] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [englishConfirmModal, setEnglishConfirmModal] = useState<{
    open: boolean;
    nonPtSources: CinestreamSource[];
    seasonNumber?: number;
    episodeNumber?: number;
    initialPositionSeconds?: number;
  }>({ open: false, nonPtSources: [] });
  const [rating, setRating] = useState<number | null>(null);
  const [liked, setLiked] = useState<boolean | null>(null);
  const [savingLibrary, setSavingLibrary] = useState(false);
  const [localWatchlist, setLocalWatchlist] = useState(inWatchlist);
  const [apiTrailer, setApiTrailer] = useState<CinestreamTrailerInfo | null>(null);
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [streamTrailerUrl, setStreamTrailerUrl] = useState<string | null>(null);
  const [loadingTrailer, setLoadingTrailer] = useState(false);
  const [trailerReturnEl, setTrailerReturnEl] = useState<HTMLElement | null>(null);
  const [collectionsOpen, setCollectionsOpen] = useState(false);
  const [offlineSupported, setOfflineSupported] = useState(false);
  const [seriesDownloadOpen, setSeriesDownloadOpen] = useState(false);
  const [seriesDownloadReturnEl, setSeriesDownloadReturnEl] = useState<HTMLElement | null>(null);
  const [quickDownloadStatus, setQuickDownloadStatus] = useState<'idle' | 'starting' | 'started'>('idle');
  const [quickDownloadFeedback, setQuickDownloadFeedback] = useState<string | null>(null);
  const [preferPtBrAudio, setPreferPtBrAudio] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = loadTVPreferences();
      if (saved.preferredAudioMode === 'legendado' || saved.preferredAudio === 'en') {
        return false;
      }
      if (saved.preferredAudioMode === 'dublado') {
        return true;
      }
    }
    if (preferences?.preferredAudioMode === 'legendado' || preferences?.preferredAudio === 'en') {
      return false;
    }
    return true;
  });
  const [manualCollections, setManualCollections] = useState<CollectionSummaryDto[]>([]);
  const [reviewsSummary, setReviewsSummary] = useState<{
    count: number;
    averageRating: number | null;
  } | null>(null);
  const [loadingCollections, setLoadingCollections] = useState(false);
  const [addedCollectionIds, setAddedCollectionIds] = useState<Set<string>>(() => new Set());
  const [collectionFeedback, setCollectionFeedback] = useState<string | null>(null);
  const playButtonRef = useRef<HTMLButtonElement | null>(null);
  const sourcesKeyRef = useRef<string>('');
  const streamReqIdRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    sourcesKeyRef.current = '';
    setSources([]);
  }, [item.id]);

  const rawReleaseDate = detail?.releaseDate ?? item.releaseDate ?? null;
  const isComingSoon = useMemo(() => {
    if (!rawReleaseDate) return false;
    const dateStr = rawReleaseDate.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = now.getMonth() + 1;
    const dd = now.getDate();
    const todayStr = `${yyyy}-${mm < 10 ? `0${mm}` : mm}-${dd < 10 ? `0${dd}` : dd}`;
    return dateStr > todayStr;
  }, [rawReleaseDate]);

  const closeEnglishConfirmModal = useCallback(() => {
    setEnglishConfirmModal({ open: false, nonPtSources: [] });
    setTimeout(() => {
      if (playButtonRef.current && document.body.contains(playButtonRef.current)) {
        playButtonRef.current.focus({ preventScroll: true });
      }
    }, 20);
  }, []);

  const resolvedTrailer = apiTrailer ?? pickBestTrailer(detail?.videos);
  const isTrailerModalActive = trailerOpen && Boolean(resolvedTrailer);

  useTVGridNavigation({
    enabled: !isTrailerModalActive && !streamTrailerUrl && !englishConfirmModal.open,
    sidebarExpanded: false,
    onOpenSidebar: () => {},
    onCloseSidebar: () => {},
    containerSelector: '[data-tv-detail-modal="true"]',
  });

  useEffect(() => {
    const t = setTimeout(() => {
      const actionBtn = document.querySelector<HTMLElement>(
        '[data-tv-detail-modal="true"] [data-tv-nav-row="detail-actions"] button:not([disabled])',
      );
      actionBtn?.focus();
    }, 30);
    return () => clearTimeout(t);
  }, [item.id]);

  useEffect(() => {
    let active = true;
    void isOfflineDownloadSupported()
      .then((ok) => {
        if (active) setOfflineSupported(Boolean(ok));
      })
      .catch(() => {
        if (active) setOfflineSupported(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      const isBack =
        e.key === 'Escape' ||
        e.key === 'Backspace' ||
        e.key === 'GoBack' ||
        code === 27 ||
        code === 4 ||
        code === 461 ||
        code === 10009;
      if (!isBack) return;

      if (isTrailerModalActive || seriesDownloadOpen) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();

      if (streamTrailerUrl) {
        setStreamTrailerUrl(null);
        if (trailerReturnEl && document.body.contains(trailerReturnEl)) {
          setTimeout(() => trailerReturnEl.focus(), 30);
        }
        return;
      }
      if (englishConfirmModal.open) {
        closeEnglishConfirmModal();
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isTrailerModalActive, seriesDownloadOpen, streamTrailerUrl, englishConfirmModal.open, trailerReturnEl, onClose, closeEnglishConfirmModal]);

  useEffect(() => {
    if (!englishConfirmModal.open) return;
    const onEnglishModalKeyDown = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'Left' ||
        code === 37 ||
        e.key === 'ArrowRight' ||
        e.key === 'Right' ||
        code === 39 ||
        e.key === 'ArrowUp' ||
        e.key === 'Up' ||
        code === 38 ||
        e.key === 'ArrowDown' ||
        e.key === 'Down' ||
        code === 40
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        const btns = Array.from(
          document.querySelectorAll<HTMLButtonElement>(
            '[data-tv-nav-row="english-confirm-actions"] button:not([disabled])',
          ),
        );
        if (btns.length >= 2) {
          const activeIdx = btns.indexOf(document.activeElement as HTMLButtonElement);
          const nextIdx = activeIdx <= 0 ? 1 : 0;
          btns[nextIdx]?.focus({ preventScroll: true });
        } else {
          btns[0]?.focus({ preventScroll: true });
        }
      } else if (e.key === 'Enter' || e.key === 'DPadCenter' || code === 13 || code === 23) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        const activeEl = document.activeElement as HTMLElement | null;
        const container = document.querySelector('[data-tv-nav-row="english-confirm-actions"]');
        if (activeEl && container?.contains(activeEl) && activeEl instanceof HTMLButtonElement) {
          activeEl.click();
        } else {
          container?.querySelector<HTMLButtonElement>('button[data-tv-confirm-primary="true"]')?.click();
        }
      } else if (
        e.key === 'Escape' ||
        e.key === 'Backspace' ||
        e.key === 'GoBack' ||
        code === 27 ||
        code === 4 ||
        code === 461 ||
        code === 10009
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        closeEnglishConfirmModal();
      }
    };
    window.addEventListener('keydown', onEnglishModalKeyDown, true);
    return () => window.removeEventListener('keydown', onEnglishModalKeyDown, true);
  }, [englishConfirmModal.open, closeEnglishConfirmModal]);

  useEffect(() => {
    setLocalWatchlist(inWatchlist);
  }, [inWatchlist]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    getCinestreamTitleDetail(item.id)
      .then((res) => {
        if (!active) return;
        setDetail(res.content);
        setSeasons(res.seasons ?? []);
        const prefSeason =
          savedProgress?.seasonNumber &&
          (res.seasons ?? []).some((s) => s.seasonNumber === savedProgress.seasonNumber)
            ? savedProgress.seasonNumber
            : (res.seasons?.[0]?.seasonNumber ?? 1);
        setSelectedSeason(prefSeason);
        const seasonObj = (res.seasons ?? []).find((s) => s.seasonNumber === prefSeason);
        const prefEp =
          savedProgress?.episodeNumber &&
          seasonObj?.episodes.some((ep) => ep.episodeNumber === savedProgress.episodeNumber)
            ? savedProgress.episodeNumber
            : (seasonObj?.episodes?.[0]?.episodeNumber ?? 1);
        setSelectedEpisode(prefEp);
        setRating(res.content.userState?.rating ?? null);
        setLiked(res.content.userState?.liked ?? null);
        if (res.content.userState?.inWishlist === true) {
          setLocalWatchlist(true);
          onWatchlistChange(item.id, true);
          onUserStateChange?.(item.id, { inWishlist: true });
        }
        setApiTrailer(res.trailer ?? pickBestTrailer(res.content.videos));
      })
      .catch(() => {
        if (active) {
          setStreamError('Não foi possível carregar todos os detalhes deste título.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    setReviewsSummary(null);
    void getTitleReviews(item.id)
      .then((res) => {
        if (!active) return;
        if (res?.summary && res.summary.count > 0) {
          setReviewsSummary({
            count: res.summary.count,
            averageRating: res.summary.averageRating ?? null,
          });
        }
      })
      .catch(() => {
        // Silencioso se o endpoint social falhar
      });
    return () => {
      active = false;
    };
  }, [item.id]);

  const prefetchStreams = useCallback(
    (seasonNum?: number, episodeNum?: number) => {
      const cacheKey = `${item.id}:${seasonNum ?? 0}:${episodeNum ?? 0}`;
      if (getCachedStreams(cacheKey)) return;
      void getCinestreamAddonStreams(item.id, {
        season: item.type === 'SERIES' ? seasonNum : undefined,
        episode: item.type === 'SERIES' ? episodeNum : undefined,
      })
        .then((res) => {
          if (res.playableSources.length > 0) {
            setCachedStreams(cacheKey, res.playableSources);
          }
        })
        .catch(() => {
          // silent background prefetch
        });
    },
    [item.id, item.type],
  );

  const fetchStreams = useCallback(
    async (seasonNum?: number, episodeNum?: number) => {
      const cacheKey = `${item.id}:${seasonNum ?? 0}:${episodeNum ?? 0}`;
      const reqId = ++streamReqIdRef.current;
      const cached = getCachedStreams(cacheKey);
      if (cached && cached.length > 0) {
        if (!mountedRef.current || streamReqIdRef.current !== reqId) return cached;
        sourcesKeyRef.current = cacheKey;
        setSources(cached);
        setStreamError(null);
        return cached;
      }
      setLoadingStreams(true);
      setStreamError(null);
      try {
        const res = await getCinestreamAddonStreams(item.id, {
          season: item.type === 'SERIES' ? seasonNum : undefined,
          episode: item.type === 'SERIES' ? episodeNum : undefined,
        });
        if (res.playableSources.length > 0) {
          setCachedStreams(cacheKey, res.playableSources);
        }
        if (!mountedRef.current || streamReqIdRef.current !== reqId) {
          return [];
        }
        sourcesKeyRef.current = cacheKey;
        setSources(res.playableSources);
        return res.playableSources;
      } catch (err) {
        if (!mountedRef.current || streamReqIdRef.current !== reqId) {
          return [];
        }
        recordTVDiagnosticError(
          'streams',
          err instanceof Error ? err.message : 'Falha ao consultar add-ons',
        );
        setStreamError('Não foi possível consultar os add-ons instalados.');
        return [];
      } finally {
        if (mountedRef.current && streamReqIdRef.current === reqId) {
          setLoadingStreams(false);
        }
      }
    },
    [item.id, item.type],
  );

  useEffect(() => {
    if (isComingSoon) return;
    if (item.type === 'MOVIE') {
      void fetchStreams();
    } else if (seasons.length > 0) {
      void fetchStreams(selectedSeason, selectedEpisode);
    }
  }, [isComingSoon, item.type, seasons.length, selectedSeason, selectedEpisode, fetchStreams]);

  useEffect(() => {
    if (loadingStreams || isComingSoon || isTrailerModalActive || streamTrailerUrl || englishConfirmModal.open) {
      return;
    }
    const modal = document.querySelector('[data-tv-detail-modal="true"]');
    const active = document.activeElement;
    if (!active || active === document.body || !modal?.contains(active)) {
      playButtonRef.current?.focus({ preventScroll: true });
    }
  }, [loadingStreams, isComingSoon, isTrailerModalActive, streamTrailerUrl, englishConfirmModal.open]);

  const localSaved = getSavedPlaybackProgress(
    item.id,
    item.type === 'SERIES' ? selectedSeason : 0,
    item.type === 'SERIES' ? selectedEpisode : 0,
  );
  const matchesSavedEpisode =
    item.type !== 'SERIES' ||
    (savedProgress?.seasonNumber === selectedSeason &&
      savedProgress?.episodeNumber === selectedEpisode);
  const effectiveProgress =
    savedProgress &&
    !savedProgress.completed &&
    savedProgress.positionSeconds > 10 &&
    matchesSavedEpisode
      ? savedProgress
      : localSaved && !localSaved.completed && localSaved.positionSeconds > 10
        ? localSaved
        : null;
  const resumeSeconds = effectiveProgress?.positionSeconds ?? 0;

  const handlePlayAttempt = async (
    seasonNum?: number,
    episodeNum?: number,
    startPositionSeconds = 0,
  ) => {
    if (isComingSoon) {
      setStreamError('Este título ainda não foi lançado.');
      return;
    }
    if (loadingStreams) return;
    const requestedKey = `${item.id}:${seasonNum ?? 0}:${episodeNum ?? 0}`;
    const list =
      sources.length > 0 && sourcesKeyRef.current === requestedKey
        ? sources
        : await fetchStreams(seasonNum, episodeNum);
    if (list.length === 0) {
      setStreamError('Nenhuma fonte de reprodução encontrada nos add-ons ativos.');
      return;
    }

    const effectivePreferences: TVPreferences = {
      ...DEFAULT_TV_PREFERENCES,
      theme: isLightTheme ? 'light' : 'dark',
      ...preferences,
      preferredAudioMode: preferPtBrAudio ? 'dublado' : 'legendado',
      preferredAudio: preferPtBrAudio ? 'pt-BR' : 'en',
    };
    const preferOriginal = !preferPtBrAudio;
    const { nonPtBrSources, hasPtBrAudio } = partitionSourcesByPtBr(list);
    if (!preferOriginal && !hasPtBrAudio && nonPtBrSources.length > 0) {
      const enPreferences: TVPreferences = {
        ...effectivePreferences,
        preferredAudioMode: 'legendado',
        preferredAudio: 'en',
      };
      setEnglishConfirmModal({
        open: true,
        nonPtSources: orderSourcesByPreferences(nonPtBrSources, enPreferences),
        seasonNumber: seasonNum,
        episodeNumber: episodeNum,
        initialPositionSeconds: startPositionSeconds,
      });
      return;
    }

    const ordered = orderSourcesByPreferences(list, effectivePreferences);
    const castPayload = (detail?.credits ?? [])
      .filter((c) => c.role === 'ACTOR')
      .slice(0, 12)
      .map((c) => ({
        name: c.name,
        character: c.character ?? null,
        profilePath: c.profilePath ?? null,
      }));
    onStartPlayback({
      title: detail?.title ?? item.title,
      subtitle:
        item.type === 'SERIES' && seasonNum && episodeNum
          ? `Temporada ${seasonNum} · Episódio ${episodeNum}`
          : undefined,
      sources: ordered,
      initialSourceIndex: 0,
      initialPositionSeconds: startPositionSeconds,
      seasons,
      seasonNumber: seasonNum,
      episodeNumber: episodeNum,
      cast: castPayload.length > 0 ? castPayload : undefined,
    });
  };

  const handleOpenTrailer = async (triggerEl: HTMLElement) => {
    setTrailerReturnEl(triggerEl);
    setLoadingTrailer(true);
    setStreamError(null);
    let nextTrailer: CinestreamTrailerInfo | null = resolvedTrailer ?? null;
    try {
      const res = await apiRequest<{ trailers?: StreailerEntry[] }>(
        `/cinestream/titles/${item.id}/trailers`,
      );
      const list = res.trailers ?? [];
      const streamEntry = list.find((t) => t.kind === 'stream' && t.url);
      if (streamEntry?.url) {
        setStreamTrailerUrl(streamEntry.url);
        return;
      }
      const ytEntry = list.find((t) => t.kind === 'youtube' && t.key);
      if (ytEntry?.key) {
        nextTrailer = {
          key: ytEntry.key,
          name: ytEntry.title ?? detail?.title ?? item.title,
          language: ytEntry.language ?? null,
          kind: 'Trailer',
        };
        setApiTrailer(nextTrailer);
      }
    } catch {
      // Fallback para trailer TMDB já carregado
    } finally {
      setLoadingTrailer(false);
    }
    if (nextTrailer) {
      setTrailerOpen(true);
    } else {
      setStreamError('Trailer indisponível para este título.');
      if (triggerEl && document.body.contains(triggerEl)) {
        setTimeout(() => triggerEl.focus({ preventScroll: true }), 20);
      }
    }
  };

  const handleToggleWatchlist = async () => {
    const next = !localWatchlist;
    setLocalWatchlist(next);
    onWatchlistChange(item.id, next);
    onUserStateChange?.(item.id, { inWishlist: next });
    setSavingLibrary(true);
    try {
      await apiRequest(`/library/${item.id}`, {
        method: 'PUT',
        body: { inWishlist: next },
      });
    } catch {
      setLocalWatchlist(!next);
      onWatchlistChange(item.id, !next);
      onUserStateChange?.(item.id, { inWishlist: !next });
      setStreamError('Não foi possível atualizar sua lista no momento.');
    } finally {
      setSavingLibrary(false);
    }
  };

  const handleRate = async (nextRating: number) => {
    const prevRating = rating;
    const prevLiked = liked;
    const prevWatchlist = localWatchlist;
    const nextLiked = liked !== null ? liked : nextRating >= 4;

    setRating(nextRating);
    setLiked(nextLiked);
    setLocalWatchlist(false);
    onWatchlistChange(item.id, false);
    onUserStateChange?.(item.id, {
      rating: nextRating,
      liked: nextLiked,
      isWatched: true,
      inWishlist: false,
    });
    setSavingLibrary(true);
    try {
      await apiRequest(`/library/${item.id}`, {
        method: 'PUT',
        body: { isWatched: true, rating: nextRating, liked: nextLiked, inWishlist: false },
      });
    } catch (err) {
      setRating(prevRating);
      setLiked(prevLiked);
      setLocalWatchlist(prevWatchlist);
      onWatchlistChange(item.id, prevWatchlist);
      onUserStateChange?.(item.id, {
        rating: prevRating,
        liked: prevLiked,
        inWishlist: prevWatchlist,
      });
      setStreamError(
        err instanceof Error ? err.message : 'Faça login para avaliar este título.',
      );
    } finally {
      setSavingLibrary(false);
    }
  };

  const handleToggleLike = async (nextLiked: boolean) => {
    const prevLiked = liked;
    const prevWatchlist = localWatchlist;

    setLiked(nextLiked);
    setLocalWatchlist(false);
    onWatchlistChange(item.id, false);
    onUserStateChange?.(item.id, {
      liked: nextLiked,
      isWatched: true,
      inWishlist: false,
    });
    setSavingLibrary(true);
    try {
      await apiRequest(`/library/${item.id}`, {
        method: 'PUT',
        body: { isWatched: true, liked: nextLiked, inWishlist: false },
      });
    } catch (err) {
      setLiked(prevLiked);
      setLocalWatchlist(prevWatchlist);
      onWatchlistChange(item.id, prevWatchlist);
      onUserStateChange?.(item.id, {
        liked: prevLiked,
        inWishlist: prevWatchlist,
      });
      setStreamError(
        err instanceof Error ? err.message : 'Faça login para salvar sua reação.',
      );
    } finally {
      setSavingLibrary(false);
    }
  };

  const backdrop = tmdbImageUrl(detail?.backdropPath ?? item.backdropPath ?? item.posterPath, 'w1280');
  const activeSeasonObj = seasons.find((s) => s.seasonNumber === selectedSeason) ?? seasons[0];
  const castList = (detail?.credits ?? []).filter((c) => c.role === 'ACTOR');

  return (
    <div
      data-tv-detail-modal="true"
      role="dialog"
      aria-modal="true"
      aria-label={`Detalhes de ${detail?.title ?? item.title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/85 p-0 md:p-6"
    >
      <div
        data-tv-scroll-container="true"
        className={`relative w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-t-3xl md:rounded-3xl border shadow-2xl ${
          isLightTheme
            ? 'border-slate-200 bg-white text-slate-900'
            : 'border-white/15 bg-[#0a101d] text-white'
        }`}
      >
        <div data-tv-nav-row="detail-close" className="absolute right-4 top-4 z-20">
          <button
            type="button"
            aria-label="Fechar detalhes"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-black/70 text-white transition-colors duration-75 hover:bg-black/90 focus:outline-none focus:ring-2 focus:ring-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Backdrop Header */}
        <div className="relative h-56 sm:h-72 w-full overflow-hidden bg-slate-900">
          {backdrop && (
            <img src={backdrop} alt={item.title} decoding="async" className="h-full w-full object-cover" />
          )}
          <div
            className={`absolute inset-0 bg-gradient-to-t ${
              isLightTheme ? 'from-white via-white/30' : 'from-[#0a101d] via-[#0a101d]/40'
            } to-transparent`}
          />
        </div>

        <div className="relative -mt-16 px-5 pb-8 sm:px-8 space-y-6">
          <div>
            <div className="flex flex-wrap items-center text-xs font-semibold opacity-75">
              <span className="mr-2 mb-1">{item.type === 'SERIES' ? 'Série' : 'Filme'}</span>
              {(detail?.releaseYear ?? item.releaseYear) && (
                <span className="mr-2 mb-1">• {detail?.releaseYear ?? item.releaseYear}</span>
              )}
              {item.type === 'MOVIE' && (detail?.runtimeMinutes ?? item.runtimeMinutes) && (() => {
                const mins = detail?.runtimeMinutes ?? item.runtimeMinutes ?? 0;
                return (
                  <span className="mr-2 mb-1">
                    • {mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`}
                  </span>
                );
              })()}
              {typeof (detail?.effectiveBrAge ?? item.effectiveBrAge) === 'number' && (
                <span className="mr-2 mb-1 rounded border border-current/30 px-1.5 py-0.5 text-[11px] font-bold">
                  {(detail?.effectiveBrAge ?? item.effectiveBrAge) === 0
                    ? 'L'
                    : `${detail?.effectiveBrAge ?? item.effectiveBrAge}+`}
                </span>
              )}
              {(detail?.tmdbRating ?? item.tmdbRating) && (
                <span className="mr-2 mb-1 inline-flex items-center text-amber-400">
                  • <Star className="mx-1 h-3.5 w-3.5 fill-amber-400" />
                  {(detail?.tmdbRating ?? item.tmdbRating)?.toFixed(1)}
                </span>
              )}
              {reviewsSummary && reviewsSummary.count > 0 && (
                <span className="mr-2 mb-1 inline-flex items-center rounded-md border border-[#0064FF]/40 bg-[#0064FF]/15 px-2 py-0.5 text-[11px] font-bold text-[#66a3ff]">
                  {reviewsSummary.count} amigo(s)/avaliação(ões)
                  {reviewsSummary.averageRating != null
                    ? ` · Média ${reviewsSummary.averageRating.toFixed(1)}`
                    : ''}
                </span>
              )}
            </div>
            <h2 className="mt-1 text-2xl sm:text-4xl font-black tracking-tight">
              {detail?.title ?? item.title}
            </h2>
            {(detail?.overview ?? item.overview) && (
              <p className="mt-3 text-sm sm:text-base leading-relaxed opacity-85">
                {detail?.overview ?? item.overview}
              </p>
            )}
          </div>

          {/* Ações Principais */}
          <div data-tv-nav-row="detail-actions" data-tv-nav-wrap="true" className="flex flex-wrap items-center">
            {resumeSeconds > 10 ? (
              <>
                <button
                  ref={playButtonRef}
                  type="button"
                  disabled={isComingSoon}
                  aria-disabled={loadingStreams || isComingSoon}
                  onClick={() =>
                    void handlePlayAttempt(
                      item.type === 'SERIES' ? selectedSeason : undefined,
                      item.type === 'SERIES' ? selectedEpisode : undefined,
                      resumeSeconds,
                    )
                  }
                  className="mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl bg-[#0064FF] px-6 py-3 text-sm sm:text-base font-bold text-white shadow-lg shadow-[#0064FF]/40 transition-colors duration-75 hover:bg-[#1d75ff] focus:outline-none focus:ring-2 focus:ring-white disabled:opacity-60"
                >
                  {loadingStreams ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="mr-2 h-4 w-4 fill-white" />
                  )}
                  {isComingSoon ? 'Em Breve' : `Continuar de ${formatTVDurationHms(resumeSeconds)}`}
                </button>
                <button
                  type="button"
                  disabled={isComingSoon}
                  aria-disabled={loadingStreams || isComingSoon}
                  onClick={() =>
                    void handlePlayAttempt(
                      item.type === 'SERIES' ? selectedSeason : undefined,
                      item.type === 'SERIES' ? selectedEpisode : undefined,
                      0,
                    )
                  }
                  className={`mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border px-4 py-3 text-sm sm:text-base font-bold transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] disabled:opacity-60 ${
                    isLightTheme
                      ? 'border-slate-300 bg-slate-100 text-slate-800'
                      : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                  }`}
                >
                  Assistir do Início
                </button>
              </>
            ) : (
              <button
                ref={playButtonRef}
                type="button"
                disabled={isComingSoon}
                aria-disabled={loadingStreams || isComingSoon}
                onClick={() =>
                  void handlePlayAttempt(
                    item.type === 'SERIES' ? selectedSeason : undefined,
                    item.type === 'SERIES' ? selectedEpisode : undefined,
                    0,
                  )
                }
                className="mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl bg-[#0064FF] px-6 py-3 text-sm sm:text-base font-bold text-white shadow-lg shadow-[#0064FF]/40 transition-colors duration-75 hover:bg-[#1d75ff] focus:outline-none focus:ring-2 focus:ring-white disabled:opacity-60"
              >
              {loadingStreams ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Play className="mr-2 h-4 w-4 fill-white" />
              )}
              {isComingSoon
                ? 'Em Breve'
                : item.type === 'SERIES'
                  ? `Assistir T${selectedSeason} · E${selectedEpisode}`
                  : 'Assistir Agora'}
            </button>
            )}

            <button
              type="button"
              onClick={() => {
                const next = !preferPtBrAudio;
                setPreferPtBrAudio(next);
                const current = loadTVPreferences();
                saveTVPreferences({
                  ...current,
                  preferredAudioMode: next ? 'dublado' : 'legendado',
                  preferredAudio: next ? 'pt-BR' : 'en',
                });
              }}
              className={`mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border px-4 py-3 text-sm sm:text-base font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                isLightTheme
                  ? 'border-slate-300 bg-slate-100 text-slate-800'
                  : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
              }`}
            >
              Áudio: {preferPtBrAudio ? 'PT-BR / Dublado' : 'Original / Leg.'}
            </button>

            <button
              type="button"
              disabled={savingLibrary}
              aria-pressed={localWatchlist}
              onClick={() => void handleToggleWatchlist()}
              className={`mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border px-4 py-3 text-sm sm:text-base font-bold transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                localWatchlist
                  ? isLightTheme
                    ? 'border-emerald-600/60 bg-emerald-500/15 text-emerald-800'
                    : 'border-emerald-400/60 bg-emerald-500/20 text-emerald-400'
                  : isLightTheme
                    ? 'border-slate-300 bg-slate-100 text-slate-800'
                    : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
              }`}
            >
              {localWatchlist ? (
                <BookmarkCheck className="mr-2 h-4 w-4" />
              ) : (
                <Bookmark className="mr-2 h-4 w-4" />
              )}
              {localWatchlist ? 'Na Watchlist — Remover' : 'Adicionar à Watchlist'}
            </button>

            <button
              type="button"
              disabled={loadingTrailer}
              onClick={(e) => void handleOpenTrailer(e.currentTarget)}
              className={`mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border px-4 py-3 text-sm sm:text-base font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] disabled:opacity-60 ${
                isLightTheme
                  ? 'border-slate-300 bg-slate-100 text-slate-800'
                  : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
              }`}
            >
              {loadingTrailer ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Film className="mr-2 h-4 w-4" />
              )}
              Ver Trailer
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !collectionsOpen;
                setCollectionsOpen(next);
                setCollectionFeedback(null);
                if (next && manualCollections.length === 0) {
                  setLoadingCollections(true);
                  void getCollections({ kind: 'MANUAL' })
                    .then((cols) => setManualCollections(cols))
                    .catch(() => setStreamError('Não foi possível carregar suas coleções.'))
                    .finally(() => setLoadingCollections(false));
                }
              }}
              aria-expanded={collectionsOpen}
              className={`mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border px-4 py-3 text-sm sm:text-base font-bold last:mr-0 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                isLightTheme
                  ? 'border-slate-300 bg-slate-100 text-slate-800'
                  : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
              }`}
            >
              <FolderPlus className="mr-2 h-4 w-4" />
              Coleções
            </button>

            {offlineSupported && !isComingSoon && (
              <button
                type="button"
                disabled={quickDownloadStatus === 'starting'}
                onClick={(e) => {
                  if (item.type === 'SERIES') {
                    setSeriesDownloadReturnEl(e.currentTarget);
                    setSeriesDownloadOpen(true);
                    return;
                  }
                  setQuickDownloadStatus('starting');
                  setQuickDownloadFeedback(null);
                  void startQuickMovieDownload({
                    contentId: item.id,
                    title: detail?.title ?? item.title,
                    posterPath: item.posterPath ?? null,
                  })
                    .then(() => {
                      setQuickDownloadStatus('started');
                      setQuickDownloadFeedback('Download iniciado em background.');
                    })
                    .catch((err) => {
                      setQuickDownloadStatus('idle');
                      setStreamError(
                        err instanceof Error ? err.message : 'Não foi possível iniciar o download.',
                      );
                    });
                }}
                className={`mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border px-4 py-3 text-sm sm:text-base font-bold last:mr-0 focus:outline-none focus:ring-2 focus:ring-[#0064FF] disabled:opacity-60 ${
                  isLightTheme
                    ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                    : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                {quickDownloadStatus === 'starting' ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-2 h-4 w-4" />
                )}
                {quickDownloadStatus === 'started' ? 'Baixando...' : 'Baixar'}
              </button>
            )}
          </div>

          {quickDownloadFeedback && (
            <p className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-300">
              {quickDownloadFeedback}
            </p>
          )}

          {collectionsOpen && (
            <div
              className={`rounded-2xl border p-4 space-y-3 ${
                isLightTheme
                  ? 'border-slate-300 bg-slate-100 text-slate-900'
                  : 'border-white/15 bg-white/5'
              }`}
            >
              <p
                className={`text-xs font-bold uppercase tracking-wider ${
                  isLightTheme ? 'text-slate-700' : 'text-slate-300'
                }`}
              >
                Adicionar a uma coleção manual
              </p>
              {loadingCollections ? (
                <p className={`text-xs ${isLightTheme ? 'text-slate-600' : 'text-slate-400'}`}>
                  Carregando coleções...
                </p>
              ) : manualCollections.length === 0 ? (
                <p className={`text-xs ${isLightTheme ? 'text-slate-600' : 'text-slate-400'}`}>
                  Nenhuma coleção manual encontrada. Crie uma na aba Perfil → Coleções.
                </p>
              ) : (
                <div
                  data-tv-nav-row="detail-collections"
                  data-tv-nav-wrap="true"
                  className="flex flex-wrap"
                >
                  {manualCollections.map((col) => {
                    const added = addedCollectionIds.has(col.id);
                    return (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => {
                          void addCollectionItem(col.id, item.id)
                            .then(() => {
                              setAddedCollectionIds((prev) => new Set(prev).add(col.id));
                              setCollectionFeedback(`Adicionado à coleção "${col.name}".`);
                            })
                            .catch(() => setStreamError(`Erro ao adicionar em "${col.name}".`));
                        }}
                        className={`mr-2 mb-2 inline-flex items-center rounded-xl border px-3.5 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                          added
                            ? isLightTheme
                              ? 'border-emerald-600/60 bg-emerald-500/15 text-emerald-800'
                              : 'border-emerald-400/60 bg-emerald-500/20 text-emerald-300'
                            : isLightTheme
                              ? 'border-slate-300 bg-white text-slate-800 hover:bg-slate-200'
                              : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                        }`}
                      >
                        {added && <Check className="mr-1.5 h-3.5 w-3.5" />}
                        <span>{col.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {collectionFeedback && (
                <p
                  className={`text-xs font-semibold ${
                    isLightTheme ? 'text-emerald-700' : 'text-emerald-400'
                  }`}
                >
                  {collectionFeedback}
                </p>
              )}
            </div>
          )}

          {streamError && (
            <div
              className={`rounded-xl border p-3 text-xs font-semibold ${
                isLightTheme
                  ? 'border-amber-600/40 bg-amber-500/15 text-amber-900'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
              }`}
            >
              {streamError}
            </div>
          )}

          {!loadingStreams &&
            sources.length > 0 &&
            !partitionSourcesByPtBr(sources).hasPtBrAudio && (
              <div
                className={`flex flex-wrap items-center justify-between rounded-2xl border p-4 ${
                  isLightTheme
                    ? 'border-amber-600/50 bg-amber-50'
                    : 'border-amber-500/55 bg-amber-500/12'
                }`}
              >
                <div className="mb-3 mr-4 space-y-1 sm:mb-0">
                  <p
                    className={`flex items-center text-sm font-extrabold ${
                      isLightTheme ? 'text-amber-800' : 'text-amber-400'
                    }`}
                  >
                    <AlertTriangle className="mr-2 h-4 w-4 shrink-0" />
                    Áudio PT-BR indisponível. Buscar em inglês?
                  </p>
                  <p className={`text-xs ${isLightTheme ? 'text-slate-700' : 'text-slate-300'}`}>
                    Nenhuma fonte dublada em português foi encontrada nos seus add-ons ativos para
                    este título/episódio.
                  </p>
                </div>
                <div data-tv-nav-row="detail-english-banner" className="flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      const { nonPtBrSources } = partitionSourcesByPtBr(sources);
                      if (nonPtBrSources.length === 0) return;
                      onStartPlayback({
                        title: detail?.title ?? item.title,
                        subtitle:
                          item.type === 'SERIES'
                            ? `Temporada ${selectedSeason} · Episódio ${selectedEpisode}`
                            : undefined,
                        sources: nonPtBrSources,
                        initialSourceIndex: 0,
                        initialPositionSeconds: resumeSeconds > 0 ? resumeSeconds : undefined,
                        seasons,
                        seasonNumber: item.type === 'SERIES' ? selectedSeason : undefined,
                        episodeNumber: item.type === 'SERIES' ? selectedEpisode : undefined,
                        cast:
                          castList.length > 0
                            ? castList.slice(0, 12).map((c) => ({
                                name: c.name,
                                character: c.character ?? null,
                                profilePath: c.profilePath ?? null,
                              }))
                            : undefined,
                      });
                    }}
                    className="mr-2.5 touch-manipulation rounded-xl border-2 border-white bg-[#0064FF] px-4 py-2.5 text-sm font-bold text-white shadow-[0_0_20px_rgba(0,100,255,0.6)]"
                  >
                    Buscar em inglês
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className={`touch-manipulation rounded-xl border px-4 py-2.5 text-sm font-bold ${
                      isLightTheme
                        ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                        : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                    }`}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

          {/* Avaliação Baldes de Pipoca + Gostei/Não Gostei */}
          <RatingPopcornSelector
            rating={rating}
            liked={liked}
            saving={savingLibrary}
            isLightTheme={isLightTheme}
            onRate={(r) => void handleRate(r)}
            onToggleLike={(l) => void handleToggleLike(l)}
          />

          {/* Elenco */}
          {castList.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider opacity-70">Elenco</h3>
              <div className="flex overflow-x-auto pb-1">
                {castList.slice(0, 8).map((person) => (
                  <div
                    key={`${person.personId}-${person.name}`}
                    className={`mr-2 last:mr-0 shrink-0 rounded-xl border px-3 py-2 text-xs ${
                      isLightTheme ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/5'
                    }`}
                  >
                    <p className="font-bold">{person.name}</p>
                    {person.character && <p className="opacity-65">{person.character}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Temporadas e Episódios */}
          {loading ? (
            <div className="flex items-center text-sm opacity-70">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando detalhes completos...
            </div>
          ) : (
            item.type === 'SERIES' &&
            seasons.length > 0 && (
              <div className="space-y-3">
                <div data-tv-nav-row="detail-seasons" data-tv-nav-wrap="true" className="flex flex-wrap">
                  {seasons.map((s) => (
                    <button
                      key={s.seasonNumber}
                      type="button"
                      onClick={() => {
                        setSelectedSeason(s.seasonNumber);
                        setSelectedEpisode(s.episodes[0]?.episodeNumber ?? 1);
                      }}
                      className={`mr-2 mb-2 touch-manipulation rounded-xl border px-4 py-2.5 text-sm font-bold transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                        selectedSeason === s.seasonNumber
                          ? 'border-[#0064FF] bg-[#0064FF] text-white'
                          : isLightTheme
                            ? 'border-slate-300 bg-slate-200 text-slate-700'
                            : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                      }`}
                    >
                      {s.name ?? `Temporada ${s.seasonNumber}`}
                    </button>
                  ))}
                </div>

                {activeSeasonObj && (
                  <div data-tv-nav-row="detail-episodes" data-tv-nav-wrap="true" className="flex flex-wrap -mx-1">
                    {activeSeasonObj.episodes.map((ep) => {
                      const active = ep.episodeNumber === selectedEpisode;
                      return (
                        <button
                          key={ep.episodeNumber}
                          type="button"
                          onFocus={() =>
                            prefetchStreams(activeSeasonObj.seasonNumber, ep.episodeNumber)
                          }
                          onClick={() => {
                            setSelectedEpisode(ep.episodeNumber);
                            void handlePlayAttempt(activeSeasonObj.seasonNumber, ep.episodeNumber);
                          }}
                          className={`w-full sm:w-[calc(50%-8px)] mx-1 mb-2 touch-manipulation flex items-center justify-between rounded-xl border p-3 text-left transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                            active
                              ? 'border-[#0064FF] bg-[#0064FF]/20'
                              : isLightTheme
                                ? 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                                : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                          }`}
                        >
                          <div className="mr-3 min-w-0">
                            <p className="truncate text-sm font-bold">
                              E{ep.episodeNumber} · {ep.name}
                            </p>
                            {ep.overview && (
                              <p className="mt-0.5 line-clamp-1 text-[11px] opacity-65">
                                {ep.overview}
                              </p>
                            )}
                          </div>
                          <Play className="h-4 w-4 shrink-0 text-[#0064FF]" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )
          )}
        </div>
      </div>

      {/* Confirmação obrigatória antes de usar fontes em Inglês */}
      {englishConfirmModal.open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Áudio em Português indisponível"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              closeEnglishConfirmModal();
            }
          }}
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 p-4"
        >
          <div
            className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${
              isLightTheme
                ? 'border-amber-500/50 bg-white text-slate-900'
                : 'border-amber-400/40 bg-[#0d1424] text-white'
            }`}
          >
            <div
              className={`flex items-center ${
                isLightTheme ? 'text-amber-700' : 'text-amber-400'
              }`}
            >
              <AlertTriangle className="mr-3 h-6 w-6 shrink-0" />
              <h3 className="text-lg font-extrabold">Áudio em Português (PT-BR) indisponível</h3>
            </div>
            <p
              className={`mt-3 text-sm leading-relaxed ${
                isLightTheme ? 'text-slate-700' : 'text-slate-300'
              }`}
            >
              Não foi encontrado áudio em Português (PT-BR) para este título/episódio nos seus
              add-ons ativos no momento. Deseja exibir/reproduzir fontes com áudio em inglês?
            </p>
            <div data-tv-nav-row="english-confirm-actions" data-tv-nav-wrap="true" className="mt-5 flex flex-wrap justify-end">
              <button
                type="button"
                onClick={closeEnglishConfirmModal}
                className={`mr-2.5 touch-manipulation rounded-xl border px-4 py-3 text-sm sm:text-base font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                  isLightTheme
                    ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                    : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                Cancelar / Voltar
              </button>
              <button
                type="button"
                autoFocus
                data-tv-confirm-primary="true"
                onClick={() => {
                  const payload = englishConfirmModal;
                  setEnglishConfirmModal({ open: false, nonPtSources: [] });
                  onStartPlayback({
                    title: detail?.title ?? item.title,
                    subtitle:
                      item.type === 'SERIES' && payload.seasonNumber && payload.episodeNumber
                        ? `Temporada ${payload.seasonNumber} · Episódio ${payload.episodeNumber}`
                        : undefined,
                    sources: payload.nonPtSources,
                    initialSourceIndex: 0,
                    initialPositionSeconds:
                      payload.initialPositionSeconds && payload.initialPositionSeconds > 0
                        ? payload.initialPositionSeconds
                        : resumeSeconds > 0
                          ? resumeSeconds
                          : undefined,
                    seasons,
                    seasonNumber: payload.seasonNumber,
                    episodeNumber: payload.episodeNumber,
                    cast:
                      castList.length > 0
                        ? castList.slice(0, 12).map((c) => ({
                            name: c.name,
                            character: c.character ?? null,
                            profilePath: c.profilePath ?? null,
                          }))
                        : undefined,
                  });
                }}
                className="rounded-xl bg-[#0064FF] px-4 py-2.5 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
              >
                Buscar áudio em inglês
              </button>
            </div>
          </div>
        </div>
      )}
      {streamTrailerUrl && (
        <div className="fixed inset-0 z-[70] flex flex-col bg-black/95 text-white">
          <div className="flex items-center justify-between px-6 py-4 bg-black/70">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#3b82f6]">
                Trailer Oficial (Streailer)
              </p>
              <h3 className="text-lg font-extrabold">{detail?.title ?? item.title}</h3>
            </div>
            <button
              type="button"
              autoFocus
              onClick={() => {
                setStreamTrailerUrl(null);
                if (trailerReturnEl && document.body.contains(trailerReturnEl)) {
                  setTimeout(() => trailerReturnEl.focus(), 30);
                }
              }}
              className="rounded-xl border border-white/35 bg-[#111827] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#1e293b]"
            >
              Fechar Trailer
            </button>
          </div>
          <video
            src={streamTrailerUrl}
            controls
            autoPlay
            playsInline
            className="flex-1 w-full bg-black object-contain"
            onError={() => {
              recordTVDiagnosticError('trailer', 'Falha no stream de trailer; usando fallback TMDB.');
              setStreamTrailerUrl(null);
              if (resolvedTrailer) {
                setTrailerOpen(true);
              } else {
                setStreamError('Trailer indisponível para este título.');
                if (trailerReturnEl && document.body.contains(trailerReturnEl)) {
                  setTimeout(() => trailerReturnEl.focus({ preventScroll: true }), 20);
                }
              }
            }}
          />
        </div>
      )}
      {isTrailerModalActive && resolvedTrailer && (
        <TVTrailerModal
          videoKey={resolvedTrailer.key}
          fallbackKeys={listTrailerKeys(detail?.videos)}
          title={detail?.title ?? item.title}
          language={resolvedTrailer.language}
          returnFocusEl={trailerReturnEl}
          onClose={() => setTrailerOpen(false)}
        />
      )}
      {seriesDownloadOpen && (
        <TVSeriesDownloadModal
          item={item}
          seasons={seasons}
          isLightTheme={isLightTheme}
          returnFocusEl={seriesDownloadReturnEl}
          onClose={() => setSeriesDownloadOpen(false)}
          onDownloadStarted={(msg) => setQuickDownloadFeedback(msg)}
        />
      )}
    </div>
  );
}
