'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useClerk } from '@clerk/nextjs';
import {
  AlertTriangle,
  Clock,
  Loader2,
  Play,
  QrCode,
  RefreshCw,
  Sparkles,
  Tv,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import {
  apiRequest,
  clearApiResponseCache,
  createCoopRoom,
  getCalendar,
  getCoopRoom,
  getDiscovery,
  getSeriesList,
  getTrends,
  setTvSessionToken,
  startCoopRound,
  updateSettings,
} from '@/lib/api';
import type { CoopRoomDetailDto } from '@/lib/types';
import {
  deleteRemotePlaybackProgress,
  detectPlaybackPlatform,
  fetchRemotePlaybackProgress,
  getCinestreamCatalog,
  getCinestreamTitleDetail,
  loadContinueWatchingList,
  compareContinueWatchingOrder,
  partitionSourcesByPtBr,
  pickBestTrailer,
  listTrailerKeys,
  mergeRemotePlaybackProgress,
  pollTvRemoteCommands,
  removePlaybackProgress,
  savePlaybackProgress,
  syncPlaybackProgressToServer,
  type CinestreamCatalogItem,
  type CinestreamCatalogShelf,
  type CinestreamContinueWatchingEntry,
  type CinestreamSeasonInfo,
  type CinestreamSource,
  type CinestreamTrailerInfo,
} from '@/lib/cinestream-api';
import { getCinestreamAddonStreams } from '@/lib/cinestream-addons-api';
import { isOfflineDownloadSupported } from '@/lib/native-downloads';
import { startQuickMovieDownload } from '@/lib/quick-download';
import {
  clearPrewarmedEpisodes,
  getPrewarmedEpisode,
  prewarmNextEpisode,
  type PrewarmableStream,
} from '@/lib/player-engine';
import { MobileBottomNav, MobileTopBar } from '@/components/tv/MobileBottomNav';
import { MediaCard } from '@/components/tv/MediaCard';
import { MediaRail } from '@/components/tv/MediaRail';
import { TVHeroBanner } from '@/components/tv/TVHeroBanner';
import { TVIntroSplash } from '@/components/tv/TVIntroSplash';
import { TVNavigationSidebar } from '@/components/tv/TVNavigationSidebar';
import { TVPlayerOverlay } from '@/components/tv/TVPlayerOverlay';
import { TVProfileView, type TVProfileSubPage } from '@/components/tv/TVProfileView';
import { TVProfileSelectorModal } from '@/components/tv/TVProfileSelectorModal';
import { TVSearchView } from '@/components/tv/TVSearchView';
import { TVSeriesDownloadModal } from '@/components/tv/TVSeriesDownloadModal';
import { TVSettingsView } from '@/components/tv/TVSettingsView';
import { TVTitleDetailModal } from '@/components/tv/TVTitleDetailModal';
import {
  getActiveHouseholdProfileId,
  listHouseholdProfiles,
  setActiveHouseholdProfileId,
  type HouseholdProfileDto,
} from '@/lib/social-api';
import { TVTrailerModal } from '@/components/tv/TVTrailerModal';
import {
  TVUpdateModal,
  checkAndroidAppUpdate,
  type AppUpdateInfo,
} from '@/components/tv/TVUpdateModal';
import { focusFirstInTVMain, useTVGridNavigation } from '@/components/tv/useTVGridNavigation';
import {
  CLAQUET_APP_VERSION,
  formatTVDurationHms,
  getUpcomingReleaseYear,
  isItemInWatchlist,
  isSameMediaIdentity,
  loadTVPreferences,
  recordTVDiagnosticError,
  resolveUserBadge,
  saveTVPreferences,
  TV_STREAMING_SERVICES,
  type TVCatalogRailItem,
  type TVPreferences,
  type TVSection,
  type TVUserBadgesMap,
  type TVUserTitleBadge,
} from '@/components/tv/tv-types';

interface LibraryBadgeItem {
  contentId: number;
  tmdbId: number | null;
  type: 'MOVIE' | 'SERIES';
  isWatched: boolean;
  inWishlist: boolean;
  liked: boolean | null;
  rating: number | null;
  seriesStatus: 'IN_PROGRESS' | 'COMPLETED' | null;
}

interface LibraryListResponse {
  items?: Array<
    CinestreamCatalogItem & {
      content?: CinestreamCatalogItem;
    }
  >;
}

function findNextEpisodeInSeasons(
  seasons: CinestreamSeasonInfo[],
  seasonNumber?: number,
  episodeNumber?: number,
): { seasonNumber: number; episodeNumber: number } | null {
  if (!seasons.length || typeof seasonNumber !== 'number' || typeof episodeNumber !== 'number') {
    return null;
  }
  const currentSeason = seasons.find((s) => s.seasonNumber === seasonNumber);
  if (currentSeason) {
    const nextInSeason = currentSeason.episodes.find(
      (ep) => ep.episodeNumber > episodeNumber,
    );
    if (nextInSeason) {
      return {
        seasonNumber: currentSeason.seasonNumber,
        episodeNumber: nextInSeason.episodeNumber,
      };
    }
  }
  const nextSeason = seasons.find(
    (s) => s.seasonNumber > seasonNumber && s.episodes.length > 0,
  );
  if (nextSeason) {
    return {
      seasonNumber: nextSeason.seasonNumber,
      episodeNumber: nextSeason.episodes[0].episodeNumber,
    };
  }
  return null;
}

function filterItemsByKidsProfile<T extends { effectiveBrAge?: number | null }>(
  items: T[],
  profile: HouseholdProfileDto | null,
): T[] {
  if (!profile?.isKids) return items;
  const maxAge = typeof profile.maxBrAge === 'number' ? profile.maxBrAge : 12;
  return items.filter((item) => {
    if (typeof item.effectiveBrAge !== 'number') return true;
    return item.effectiveBrAge <= maxAge;
  });
}

export default function ClaquetTvPage() {
  const { user, settings, logout } = useAuth();
  const clerk = useClerk();

  const [section, setSection] = useState<TVSection>('home');
  const [profileSubPage, setProfileSubPage] = useState<TVProfileSubPage>('hub');
  const [householdProfiles, setHouseholdProfiles] = useState<HouseholdProfileDto[]>([]);
  const [activeHouseholdProfileId, setActiveHouseholdProfileIdState] = useState<string | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const profileReturnFocusRef = useRef<HTMLElement | null>(null);

  const activeHouseholdProfile = useMemo(
    () => householdProfiles.find((p) => p.id === activeHouseholdProfileId) ?? null,
    [householdProfiles, activeHouseholdProfileId],
  );

  useEffect(() => {
    if (!user) {
      setHouseholdProfiles([]);
      setActiveHouseholdProfileIdState(null);
      return undefined;
    }
    let active = true;
    void listHouseholdProfiles()
      .then((list) => {
        if (!active) return;
        setHouseholdProfiles(list);
        if (list.length === 0) {
          setActiveHouseholdProfileIdState(null);
          return;
        }
        const savedId = getActiveHouseholdProfileId();
        const chosen =
          (savedId ? list.find((p) => p.id === savedId) : undefined) ??
          list.find((p) => p.isDefault) ??
          list[0];
        setActiveHouseholdProfileIdState(chosen.id);
        setActiveHouseholdProfileId(chosen.id);
      })
      .catch(() => {
        // Silencioso se o endpoint de perfis falhar
      });
    return () => {
      active = false;
    };
  }, [user]);
  const [exitModalOpen, setExitModalOpen] = useState(false);
  const exitCancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const [sofaModalOpen, setSofaModalOpen] = useState(false);
  const [sofaRoom, setSofaRoom] = useState<CoopRoomDetailDto | null>(null);
  const [sofaLoading, setSofaLoading] = useState(false);
  const [sofaError, setSofaError] = useState<string | null>(null);
  const [sofaStartingRound, setSofaStartingRound] = useState(false);
  const sofaReturnFocusRef = useRef<HTMLElement | null>(null);
  const [threeTapsOpen, setThreeTapsOpen] = useState(false);
  const [threeTapsStep, setThreeTapsStep] = useState<0 | 1 | 2 | 3>(0);
  const [threeTapsTime, setThreeTapsTime] = useState<'short' | 'medium' | 'any'>('any');
  const [threeTapsVibe, setThreeTapsVibe] = useState<'laugh' | 'tension' | 'emotion' | 'relax'>('laugh');
  const [threeTapsOrigin, setThreeTapsOrigin] = useState<'watchlist' | 'catalog'>('catalog');
  const threeTapsReturnFocusRef = useRef<HTMLElement | null>(null);
  const [cardActionsState, setCardActionsState] = useState<{
    item: TVCatalogRailItem;
    isContinue: boolean;
    returnFocusEl: HTMLElement | null;
  } | null>(null);
  const [offlineSupported, setOfflineSupported] = useState(false);
  const [seriesDownloadState, setSeriesDownloadState] = useState<{
    item: TVCatalogRailItem;
    returnFocusEl: HTMLElement | null;
  } | null>(null);
  const [quickDownloadStatusById, setQuickDownloadStatusById] = useState<
    Record<number, 'downloading' | 'completed'>
  >({});
  const [quickDownloadToast, setQuickDownloadToast] = useState<string | null>(null);
  const cardActionsDialogRef = useRef<HTMLDivElement | null>(null);
  const cardActionsOpenedAtRef = useRef<number>(0);
  const [cardActionsFocusIdx, setCardActionsFocusIdx] = useState(0);
  const cardActionsFocusIdxRef = useRef(0);
  cardActionsFocusIdxRef.current = cardActionsFocusIdx;
  const navHistoryRef = useRef<TVSection[]>(['home']);
  const [sidebarExpanded, setSidebarExpanded] = useState(false);

  const navigateToSection = useCallback((next: TVSection) => {
    setSection((prev) => {
      if (prev === next) return prev;
      lastFocusedCardRef.current = null;
      if (next !== 'profile') {
        setProfileSubPage('hub');
      }
      const hist = navHistoryRef.current;
      if (hist[hist.length - 1] !== next) {
        hist.push(next);
        if (hist.length > 24) hist.shift();
      }
      if (typeof window !== 'undefined') {
        window.scrollTo(0, 0);
      }
      return next;
    });
  }, []);
  const lastFocusedCardRef = useRef<HTMLButtonElement | null>(null);
  const detailReturnFocusRef = useRef<HTMLElement | null>(null);
  const playerReturnFocusRef = useRef<HTMLElement | null>(null);
  const directPlaySeqRef = useRef(0);
  const catalogReqSeqRef = useRef(0);
  const streamingReqSeqRef = useRef(0);
  const exploreReqSeqRef = useRef(0);
  const handleSelectDetailItem = useCallback((it: TVCatalogRailItem) => {
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      detailReturnFocusRef.current = document.activeElement;
    }
    setDetailItem(it);
  }, []);
  const handleFocusCard = useCallback((el: HTMLButtonElement) => {
    lastFocusedCardRef.current = el;
  }, []);
  const handleOpenSidebar = useCallback(() => setSidebarExpanded(true), []);

  const [preferences, setPreferences] = useState<TVPreferences>(() => loadTVPreferences());
  const [introActive, setIntroActive] = useState(true);
  const isLight = preferences.theme === 'light';

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.tvTheme = preferences.theme;
    try {
      const hc = window.localStorage.getItem('claquet_tv_high_contrast') === 'true';
      document.documentElement.dataset.tvHighContrast = hc ? 'true' : 'false';
    } catch {
      document.documentElement.dataset.tvHighContrast = 'false';
    }
  }, [preferences.theme]);

  const [smartDiscoveryItems, setSmartDiscoveryItems] = useState<CinestreamCatalogItem[]>([]);
  const [trendsItems, setTrendsItems] = useState<CinestreamCatalogItem[]>([]);
  const [calendarItems, setCalendarItems] = useState<CinestreamCatalogItem[]>([]);
  const [mySeriesItems, setMySeriesItems] = useState<CinestreamCatalogItem[]>([]);

  // Dados de catálogo, Watchlist e Continuar Assistindo
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [heroItems, setHeroItems] = useState<TVCatalogRailItem[]>([]);
  const [shelves, setShelves] = useState<CinestreamCatalogShelf[]>([]);
  const [genres, setGenres] = useState<Array<{ id: number; name: string }>>([]);
  const [continueWatching, setContinueWatching] = useState<CinestreamContinueWatchingEntry[]>([]);
  const [watchlistItems, setWatchlistItems] = useState<CinestreamCatalogItem[]>([]);
  const [userBadges, setUserBadges] = useState<TVUserBadgesMap>({});
  const [selectedStreamingId, setSelectedStreamingId] = useState<string>('streaming.nfx');
  const [streamingItems, setStreamingItems] = useState<CinestreamCatalogItem[]>([]);
  const [loadingStreaming, setLoadingStreaming] = useState(false);
  const [streamingError, setStreamingError] = useState<string | null>(null);
  const [catalogPage, setCatalogPage] = useState(1);

  // Explorar Catálogo Infinito Vertical (7 colunas)
  const [exploreItems, setExploreItems] = useState<CinestreamCatalogItem[]>([]);
  const [explorePage, setExplorePage] = useState(1);
  const [exploreTotalPages, setExploreTotalPages] = useState(1);
  const [loadingExploreMore, setLoadingExploreMore] = useState(false);
  const [exploreError, setExploreError] = useState<string | null>(null);
  const exploreSentinelRef = useRef<HTMLDivElement | null>(null);
  const streamingFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (streamingFocusTimerRef.current) {
        clearTimeout(streamingFocusTimerRef.current);
      }
    };
  }, []);
  const searchLoadMoreRef = useRef<(() => void) | null>(null);
  const pendingProgressSyncRef = useRef<Promise<unknown> | null>(null);
  const completedEpisodeKeysRef = useRef<Set<string>>(new Set());
  const [backToTopProgress, setBackToTopProgress] = useState<number | null>(null);

  // Detalhes & Player
  const [detailItem, setDetailItem] = useState<CinestreamCatalogItem | null>(null);
  const [playerState, setPlayerState] = useState<{
    contentId: number;
    type: 'MOVIE' | 'SERIES';
    title: string;
    subtitle?: string;
    posterPath: string | null;
    backdropPath: string | null;
    sources: CinestreamSource[];
    initialSourceIndex: number;
    initialPositionSeconds: number;
    seasons: CinestreamSeasonInfo[];
    seasonNumber?: number;
    episodeNumber?: number;
    cast?: Array<{ id?: number; name: string; character?: string | null; profilePath?: string | null }>;
  } | null>(null);
  const activePlayerContentIdRef = useRef<number | null>(null);
  activePlayerContentIdRef.current = playerState?.contentId ?? null;

  // Confirmação PT-BR -> Inglês quando disparado direto do Hero / Continuar Assistindo
  const [directEnglishModal, setDirectEnglishModal] = useState<{
    open: boolean;
    item: CinestreamCatalogItem | null;
    nonPtSources: CinestreamSource[];
    seasons: CinestreamSeasonInfo[];
    seasonNumber?: number;
    episodeNumber?: number;
    initialPositionSeconds: number;
    cast?: Array<{ id?: number; name: string; character?: string | null; profilePath?: string | null }>;
  }>({ open: false, item: null, nonPtSources: [], seasons: [], initialPositionSeconds: 0 });
  const [loadingDirectPlay, setLoadingDirectPlay] = useState(false);

  // Login QR Code / 6 dígitos e Usuário/Senha
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [pairMode, setPairMode] = useState<'qr' | 'password'>('qr');
  const [pairCode, setPairCode] = useState('');
  const [pairDeviceSecret, setPairDeviceSecret] = useState('');
  const [pairUrl, setPairUrl] = useState('');
  const [pairStatus, setPairStatus] = useState<'idle' | 'loading' | 'waiting' | 'signing_in' | 'error'>('idle');
  const [pairError, setPairError] = useState<string | null>(null);
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Retomada Exata (Continuar Assistindo) & Update Modal Android TV
  const [resumePrompt, setResumePrompt] = useState<{
    item: TVCatalogRailItem;
    seasonNumber?: number;
    episodeNumber?: number;
    positionSeconds: number;
    returnFocusEl?: HTMLElement | null;
  } | null>(null);
  const resumeDialogRef = useRef<HTMLDivElement | null>(null);
  const [resumeFocusIdx, setResumeFocusIdx] = useState(0);
  const resumeFocusIdxRef = useRef(0);
  resumeFocusIdxRef.current = resumeFocusIdx;
  const [updateModalInfo, setUpdateModalInfo] = useState<AppUpdateInfo | null>(null);
  const lastResumeRecoveryRef = useRef<number>(0);

  useEffect(() => {
    const remotePrefs = (
      settings?.recommendationSectionLayout as Record<string, unknown> | null | undefined
    )?.tvPreferences as Partial<TVPreferences> | undefined;
    if (remotePrefs && typeof remotePrefs === 'object') {
      setPreferences((prev) => {
        const merged = { ...prev, ...remotePrefs };
        saveTVPreferences(merged);
        return merged;
      });
    }
  }, [settings]);

  const handleUpdatePreferences = useCallback(
    (next: TVPreferences) => {
      setPreferences(next);
      saveTVPreferences(next);
      if (user) {
        const currentLayout =
          settings?.recommendationSectionLayout &&
          typeof settings.recommendationSectionLayout === 'object'
            ? (settings.recommendationSectionLayout as Record<string, unknown>)
            : {};
        void updateSettings({
          recommendationSectionLayout: {
            ...currentLayout,
            tvPreferences: next,
          },
        }).catch(() => {});
      }
    },
    [settings?.recommendationSectionLayout, user],
  );

  const loadWatchlist = useCallback(async () => {
    if (!user) {
      setWatchlistItems([]);
      return;
    }
    try {
      const collected: CinestreamCatalogItem[] = [];
      for (let p = 1; p <= 5; p += 1) {
        const res = await apiRequest<LibraryListResponse>(
          `/library?tab=WISHLIST&type=ALL&limit=100&page=${p}`,
        );
        const batch = (res.items ?? [])
          .map((row) => (row && typeof row.id === 'number' ? row : row?.content))
          .filter((item): item is CinestreamCatalogItem => Boolean(item && item.id));
        collected.push(...batch);
        if ((res.items ?? []).length < 100) break;
      }
      setWatchlistItems(collected);
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    const mapCard = (c: {
      id: number;
      tmdbId: number;
      type: 'MOVIE' | 'SERIES';
      title: string;
      originalTitle?: string;
      overview?: string | null;
      posterPath: string | null;
      backdropPath: string | null;
      releaseYear?: number | null;
      effectiveBrAge?: number | null;
    }): CinestreamCatalogItem => ({
      id: c.id,
      tmdbId: c.tmdbId,
      type: c.type,
      title: c.title,
      originalTitle: c.originalTitle ?? c.title,
      overview: c.overview ?? null,
      releaseYear: c.releaseYear ?? null,
      releaseDate: null,
      runtimeMinutes: null,
      posterPath: c.posterPath,
      backdropPath: c.backdropPath,
      tmdbRating: null,
      imdbRating: null,
      effectiveBrAge: c.effectiveBrAge ?? null,
      genres: [],
      hasDirectPlayback: false,
      hasPtBrSubtitles: false,
      hasPtBrAudio: false,
      officialLinksCount: 0,
    });

    void getTrends({ type: 'ALL', category: 'TRENDING', limit: 15 })
      .then((res) => {
        if (active) setTrendsItems((res.sections?.trending?.items ?? []).map((it) => mapCard(it)));
      })
      .catch(() => {});

    void getCalendar({ type: 'ALL', period: 'WEEK', limit: 15 })
      .then((res) => {
        if (active) {
          setCalendarItems(
            (res.items ?? []).map((it) =>
              mapCard({
                id: it.contentId,
                tmdbId: it.contentId,
                type: it.type,
                title: it.title,
                posterPath: it.posterPath,
                backdropPath: it.backdropPath,
                effectiveBrAge: it.effectiveBrAge,
              }),
            ),
          );
        }
      })
      .catch(() => {});

    if (user) {
      void getDiscovery({ limit: 15 })
        .then((res) => {
          if (active) setSmartDiscoveryItems((res.items ?? []).map((it) => mapCard(it)));
        })
        .catch(() => {});
      void getSeriesList('ALL')
        .then((res) => {
          if (active) setMySeriesItems((res.items ?? []).map((it) => mapCard(it.content)));
        })
        .catch(() => {});
    } else {
      setSmartDiscoveryItems([]);
      setMySeriesItems([]);
    }

    return () => {
      active = false;
    };
  }, [user]);

  const loadContinueWatching = useCallback(async () => {
    if (!user) {
      setContinueWatching([]);
      return;
    }
    try {
      const res = await fetchRemotePlaybackProgress();
      const rawList = res.continueWatching ?? res.items ?? [];
      const merged = mergeRemotePlaybackProgress(
        user.id,
        rawList,
        res.dismissedContentIds ?? [],
      );
      if (merged.pendingSync && merged.pendingSync.length > 0) {
        merged.pendingSync.forEach((item) => {
          void syncPlaybackProgressToServer(item).catch(() => {});
        });
      }
      const list = merged.continueWatching;
      setContinueWatching(list);
      setUserBadges((prev) => {
        const next: TVUserBadgesMap = { ...prev };
        for (const entry of list) {
          if (entry.type === 'SERIES' && !entry.completed && entry.contentId) {
            const key = String(entry.contentId);
            const existing = next[key] ?? {};
            next[key] = { ...existing, seriesStatus: 'IN_PROGRESS' };
          }
        }
        return next;
      });
    } catch {
      const localList = loadContinueWatchingList(user.id);
      if (localList.length > 0) {
        setContinueWatching(localList);
      }
    }
  }, [user]);

  const upsertLocalContinueWatching = useCallback((entry: CinestreamContinueWatchingEntry) => {
    setContinueWatching((prev) => {
      const filtered = prev.filter((item) => item.contentId !== entry.contentId);
      if (entry.completed) return filtered;
      return [entry, ...filtered].sort(compareContinueWatchingOrder);
    });
    if (entry.type === 'SERIES' && !entry.completed && entry.contentId) {
      setUserBadges((prev) => {
        const key = String(entry.contentId);
        const existing = prev[key] ?? {};
        if (existing.seriesStatus === 'COMPLETED') return prev;
        return { ...prev, [key]: { ...existing, seriesStatus: 'IN_PROGRESS' } };
      });
    }
  }, []);

  const handleRemoveContinueWatching = useCallback(
    async (item: TVCatalogRailItem) => {
      if (pendingProgressSyncRef.current) {
        await pendingProgressSyncRef.current.catch(() => {});
      }
      removePlaybackProgress(item.id, user?.id ?? null);
      setContinueWatching((prev) => prev.filter((cw) => cw.contentId !== item.id));
      setUserBadges((prev) => {
        const next: TVUserBadgesMap = { ...prev };
        let changed = false;
        const keysToCheck = [String(item.id)];
        if (item.tmdbId) keysToCheck.push(`tmdb:${item.type}:${item.tmdbId}`);
        for (const k of keysToCheck) {
          const existing = next[k];
          if (existing && existing.seriesStatus === 'IN_PROGRESS') {
            next[k] = { ...existing, seriesStatus: undefined };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      await deleteRemotePlaybackProgress(item.id);
    },
    [user?.id],
  );

  const loadUserBadges = useCallback(async () => {
    if (!user) {
      setUserBadges({});
      return;
    }
    try {
      const res = await apiRequest<{ items?: LibraryBadgeItem[] }>('/library/badges');
      const next: TVUserBadgesMap = {};
      for (const row of res.items ?? []) {
        const badge: TVUserTitleBadge = {
          isWatched: row.isWatched,
          inWishlist: row.inWishlist,
          liked: row.liked,
          rating: row.rating,
          seriesStatus: row.seriesStatus,
        };
        next[String(row.contentId)] = badge;
        if (row.tmdbId) {
          next[`tmdb:${row.type}:${row.tmdbId}`] = badge;
        }
      }

      setUserBadges((prev) => {
        const merged: TVUserBadgesMap = { ...next };
        for (const k in prev) {
          if (!Object.prototype.hasOwnProperty.call(prev, k)) continue;
          const v = prev[k];
          if (!merged[k]) {
            merged[k] = v;
          } else if (v.seriesStatus === 'IN_PROGRESS' && !merged[k].seriesStatus) {
            merged[k] = { ...merged[k], seriesStatus: 'IN_PROGRESS' };
          }
        }
        return merged;
      });
    } catch {
      // ignore
    }
  }, [user]);

  const handleUserBadgeUpdate = useCallback(
    (contentId: number, patch: Partial<TVUserTitleBadge>) => {
      setUserBadges((prev) => {
        const next: TVUserBadgesMap = { ...prev };
        const key = String(contentId);
        const updated: TVUserTitleBadge = { ...(next[key] ?? {}), ...patch };
        next[key] = updated;
        if (detailItem && detailItem.id === contentId && detailItem.tmdbId) {
          const tKey = `tmdb:${detailItem.type}:${detailItem.tmdbId}`;
          next[tKey] = { ...(next[tKey] ?? {}), ...patch };
        }
        return next;
      });
    },
    [detailItem],
  );

  const loadCatalog = useCallback(
    async (targetSection: TVSection, page = 1, append = false) => {
      const reqSeq = ++catalogReqSeqRef.current;
      if (!append) {
        setLoadingCatalog(true);
        setCatalogError(null);
      }
      const typeParam =
        targetSection === 'movies' ? 'MOVIE' : targetSection === 'series' ? 'SERIES' : 'ALL';
      try {
        const res = await getCinestreamCatalog({
          source: 'tmdb',
          type: typeParam,
          page,
          limit: 14,
        });
        if (catalogReqSeqRef.current !== reqSeq) return;
        setGenres(res.genres ?? []);

        if (!append) {
          const heroPool: TVCatalogRailItem[] = [];
          if (res.hero) heroPool.push(res.hero);
          for (const shelf of res.shelves ?? []) {
            for (const it of shelf.items) {
              if (heroPool.length < 6 && !heroPool.some((h) => h.id === it.id)) {
                heroPool.push(it);
              }
            }
          }
          setHeroItems(heroPool);
          setShelves(res.shelves ?? []);
        } else {
          setShelves((prev) =>
            prev.map((shelf) => {
              const incoming = (res.shelves ?? []).find((s) => s.id === shelf.id);
              if (!incoming) return shelf;
              const existingIds = new Set(shelf.items.map((x) => x.id));
              const extra = incoming.items.filter((x) => !existingIds.has(x.id));
              return extra.length > 0 ? { ...shelf, items: [...shelf.items, ...extra] } : shelf;
            }),
          );
        }
      } catch {
        if (catalogReqSeqRef.current !== reqSeq) return;
        if (!append) {
          setCatalogError('Não foi possível carregar o catálogo. Verifique sua conexão.');
        } else {
          setExploreError('Não foi possível carregar mais títulos. Tente novamente.');
        }
      } finally {
        if (!append && catalogReqSeqRef.current === reqSeq) setLoadingCatalog(false);
      }
    },
    [],
  );

  const loadStreamingShelf = useCallback(async (streamingId: string, targetSection: TVSection) => {
    const reqSeq = ++streamingReqSeqRef.current;
    setLoadingStreaming(true);
    setStreamingError(null);
    const typeParam =
      targetSection === 'movies' ? 'MOVIE' : targetSection === 'series' ? 'SERIES' : 'ALL';
    try {
      const res = await getCinestreamCatalog({
        source: 'tmdb',
        type: typeParam,
        streamingCatalogId: streamingId,
        limit: 14,
      });
      if (streamingReqSeqRef.current !== reqSeq) return;
      const seen = new Set<number>();
      const items: CinestreamCatalogItem[] = [];
      for (const shelf of res.shelves ?? []) {
        for (const it of shelf.items) {
          if (!seen.has(it.id)) {
            seen.add(it.id);
            items.push(it);
          }
        }
      }
      setStreamingItems(items);
    } catch {
      if (streamingReqSeqRef.current !== reqSeq) return;
      setStreamingItems([]);
      setStreamingError('Não foi possível carregar este catálogo de streaming.');
    } finally {
      if (streamingReqSeqRef.current === reqSeq) setLoadingStreaming(false);
    }
  }, []);

  const loadExploreGrid = useCallback(
    async (targetSection: TVSection, targetPage: number, append: boolean) => {
      if (targetSection !== 'home' && targetSection !== 'movies' && targetSection !== 'series') {
        return;
      }
      const reqSeq = ++exploreReqSeqRef.current;
      if (append) setLoadingExploreMore(true);
      setExploreError(null);
      const typeParam =
        targetSection === 'movies' ? 'MOVIE' : targetSection === 'series' ? 'SERIES' : 'ALL';
      try {
        const res = await apiRequest<{
          items: CinestreamCatalogItem[];
          page: number;
          limit: number;
          total: number;
          totalPages?: number;
        }>(`/search?type=${typeParam}&sort=popularity&page=${targetPage}&limit=28&saveHistory=false`);
        if (exploreReqSeqRef.current !== reqSeq) return;
        const incoming = res.items ?? [];
        const calcTotalPages = Math.min(
          8,
          res.totalPages ?? Math.max(1, Math.ceil((res.total ?? incoming.length) / (res.limit || 28))),
        );
        setExplorePage(res.page ?? targetPage);
        setExploreTotalPages(calcTotalPages);
        setExploreItems((prev) => {
          if (!append) return incoming;
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...incoming.filter((x) => !seen.has(x.id))];
        });
      } catch {
        if (exploreReqSeqRef.current !== reqSeq) return;
        if (!append) {
          setCatalogError('Não foi possível carregar o catálogo. Verifique sua conexão.');
        } else {
          setExploreError('Não foi possível carregar mais títulos. Tente novamente.');
        }
      } finally {
        if (append && exploreReqSeqRef.current === reqSeq) setLoadingExploreMore(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (section === 'home' || section === 'movies' || section === 'series') {
      setCatalogPage(1);
      setExplorePage(1);
      void loadCatalog(section, 1, false);
      void loadStreamingShelf(selectedStreamingId, section);
      void loadExploreGrid(section, 1, false);
    }
  }, [section, selectedStreamingId, loadCatalog, loadStreamingShelf, loadExploreGrid]);

  useEffect(() => {
    if (section !== 'home' && section !== 'movies' && section !== 'series') return undefined;
    const el = exploreSentinelRef.current;
    if (!el || explorePage >= exploreTotalPages || loadingExploreMore) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loadingExploreMore && explorePage < exploreTotalPages) {
          void loadExploreGrid(section, explorePage + 1, true);
        }
      },
      { rootMargin: '420px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [section, explorePage, exploreTotalPages, loadingExploreMore, loadExploreGrid]);

  useEffect(() => {
    void loadWatchlist();
    void loadContinueWatching();
    void loadUserBadges();
  }, [loadWatchlist, loadContinueWatching, loadUserBadges]);

  // Trailer overlay disparado pelo Hero Banner
  const [heroTrailer, setHeroTrailer] = useState<{
    videoKey: string;
    fallbackKeys?: string[];
    title: string;
    language?: string | null;
    returnFocusEl: HTMLElement | null;
    item?: CinestreamCatalogItem;
  } | null>(null);
  const [homeGenreFilter, setHomeGenreFilter] = useState<string>('Todos');

  useEffect(() => {
    if (
      introActive ||
      loadingCatalog ||
      sidebarExpanded ||
      detailItem ||
      playerState ||
      pairModalOpen ||
      directEnglishModal.open ||
      heroTrailer ||
      resumePrompt ||
      updateModalInfo ||
      exitModalOpen ||
      cardActionsState ||
      seriesDownloadState ||
      sofaModalOpen ||
      threeTapsOpen ||
      profileModalOpen
    ) {
      return undefined;
    }
    const rafId = requestAnimationFrame(() => {
      const active = document.activeElement as HTMLElement | null;
      const inMain = Boolean(
        active && active !== document.body && active.closest('[data-tv-main="true"]'),
      );
      if (!inMain) {
        focusFirstInTVMain('[data-tv-main="true"]');
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [
    introActive,
    section,
    loadingCatalog,
    sidebarExpanded,
    detailItem,
    playerState,
    pairModalOpen,
    directEnglishModal.open,
    heroTrailer,
    resumePrompt,
    updateModalInfo,
    exitModalOpen,
    cardActionsState,
    seriesDownloadState,
    sofaModalOpen,
    threeTapsOpen,
    profileModalOpen,
  ]);

  // Recuperação pós-suspensão da TV (visibilitychange, focus e Capacitor appStateChange)
  useEffect(() => {
    const hasBlockingOverlay = () =>
      Boolean(
        introActive ||
          sidebarExpanded ||
          detailItem ||
          playerState ||
          pairModalOpen ||
          directEnglishModal.open ||
          heroTrailer ||
          resumePrompt ||
          updateModalInfo ||
          exitModalOpen ||
          cardActionsState ||
          seriesDownloadState ||
          sofaModalOpen ||
          threeTapsOpen,
      );

    const handleResumeRecovery = () => {
      const now = Date.now();
      if (now - lastResumeRecoveryRef.current < 1500) return;
      lastResumeRecoveryRef.current = now;
      if (user) {
        void loadContinueWatching();
        void loadWatchlist();
        void loadUserBadges();
      }
      if (!hasBlockingOverlay()) {
        setTimeout(() => {
          const active = document.activeElement as HTMLElement | null;
          if (!active || active === document.body) {
            if (lastFocusedCardRef.current && document.body.contains(lastFocusedCardRef.current)) {
              lastFocusedCardRef.current.focus();
            } else {
              focusFirstInTVMain('[data-tv-main="true"]');
            }
          }
        }, 120);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleResumeRecovery();
      }
    };
    const onWindowFocus = () => {
      handleResumeRecovery();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onWindowFocus);
    const onTvRelaunch = () => handleResumeRecovery();
    const onWebosCursor = (ev: Event) => {
      const detail = (ev as CustomEvent<{ visible?: boolean }>).detail;
      if (detail && detail.visible === false && !hasBlockingOverlay()) {
        const active = document.activeElement as HTMLElement | null;
        if (!active || active === document.body) {
          if (lastFocusedCardRef.current && document.body.contains(lastFocusedCardRef.current)) {
            lastFocusedCardRef.current.focus({ preventScroll: true });
          } else {
            focusFirstInTVMain('[data-tv-main="true"]');
          }
        }
      }
    };
    window.addEventListener('claquet:tv-relaunch', onTvRelaunch);
    window.addEventListener('claquet:webos-cursor', onWebosCursor);

    const capWin = window as unknown as {
      Capacitor?: {
        Plugins?: {
          App?: {
            addListener?: (
              event: string,
              cb: (state: { isActive: boolean }) => void,
            ) => Promise<{ remove: () => void }> | { remove: () => void };
          };
        };
      };
    };
    let appListenerHandle: { remove: () => void } | null = null;
    const maybePromise = capWin.Capacitor?.Plugins?.App?.addListener?.('appStateChange', (st) => {
      if (st?.isActive) {
        handleResumeRecovery();
      }
    });
    if (maybePromise && typeof (maybePromise as Promise<{ remove: () => void }>).then === 'function') {
      void (maybePromise as Promise<{ remove: () => void }>).then((h) => {
        appListenerHandle = h;
      });
    } else if (maybePromise && typeof (maybePromise as { remove: () => void }).remove === 'function') {
      appListenerHandle = maybePromise as { remove: () => void };
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('claquet:tv-relaunch', onTvRelaunch);
      window.removeEventListener('claquet:webos-cursor', onWebosCursor);
      try {
        appListenerHandle?.remove();
      } catch {
        // ignore
      }
    };
  }, [
    user,
    detailItem,
    playerState,
    pairModalOpen,
    resumePrompt,
    updateModalInfo,
    loadContinueWatching,
    loadWatchlist,
    loadUserBadges,
  ]);

  // Checagem de atualização no Android TV (Capacitor ou JsBridge nativo)
  useEffect(() => {
    if (introActive || typeof window === 'undefined') return;
    const win = window as unknown as {
      Capacitor?: { getPlatform?: () => string };
      ClaquetNativeUpdater?: unknown;
    };
    const isAndroidNative =
      win.Capacitor?.getPlatform?.() === 'android' || Boolean(win.ClaquetNativeUpdater);
    if (!isAndroidNative) return;

    let cancelled = false;
    void checkAndroidAppUpdate('tv', false)
      .then((info) => {
        if (cancelled) return;
        try {
          window.localStorage.setItem('claquet:tv-last-update-check', new Date().toISOString());
        } catch {
          // ignore
        }
        if (info) {
          setUpdateModalInfo(info);
        }
      })
      .catch(() => {
        // ignore silent update check error
      });

    return () => {
      cancelled = true;
    };
  }, [introActive]);

  useEffect(() => {
    if (!pairModalOpen) return undefined;
    const closeTimer = setTimeout(() => {
      const btn = document.getElementById('tv-pair-close-btn');
      btn?.focus();
    }, 60);
    const onKeyDown = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      if (e.key === 'Backspace' && activeTag === 'INPUT') {
        return;
      }
      const code = e.keyCode || e.which;
      if (e.key === 'Escape' || e.key === 'Backspace' || code === 27 || code === 4 || code === 461 || code === 10009) {
        e.preventDefault();
        setPairModalOpen(false);
        setTimeout(() => focusFirstInTVMain('[data-tv-main="true"]'), 40);
        return;
      }
      if (e.key === 'Enter' || code === 23) {
        const active = document.activeElement as HTMLElement | null;
        if (active && active.tagName === 'BUTTON' && active.closest('[data-tv-pair-dialog="true"]')) {
          e.preventDefault();
          e.stopPropagation();
          active.click();
          return;
        }
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown' || code === 37 || code === 38 || code === 39 || code === 40) {
        if (activeTag === 'INPUT' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || code === 37 || code === 39)) {
          return;
        }
        const dialog = document.querySelector('[data-tv-pair-dialog="true"]');
        if (!dialog) return;
        const focusables = Array.from(
          dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)'),
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const idx = focusables.indexOf(document.activeElement as HTMLElement);
        const dir = e.key === 'ArrowLeft' || e.key === 'ArrowUp' || code === 37 || code === 38 ? -1 : 1;
        e.preventDefault();
        e.stopPropagation();
        const nextIdx = idx < 0 ? 0 : (idx + dir + focusables.length) % focusables.length;
        focusables[nextIdx]?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(closeTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pairModalOpen]);

  useEffect(() => {
    const onShortcut = (ev: Event) => {
      // Ignora atalhos globais de cor enquanto player, detalhes ou modais estiverem abertos
      if (
        introActive ||
        playerState ||
        detailItem ||
        pairModalOpen ||
        directEnglishModal.open ||
        heroTrailer ||
        resumePrompt ||
        updateModalInfo ||
        exitModalOpen ||
        cardActionsState ||
        seriesDownloadState ||
        sofaModalOpen ||
        threeTapsOpen
      ) {
        return;
      }
      const color = (ev as CustomEvent<{ color?: string }>).detail?.color;
      // Mapeamento alinhado à legenda de TVSettingsView.tsx
      if (color === 'red') {
        navigateToSection('home');
      } else if (color === 'green') {
        navigateToSection('watchlist');
      } else if (color === 'yellow') {
        navigateToSection('search');
      } else if (color === 'blue') {
        navigateToSection('profile');
      }
    };
    window.addEventListener('claquet:tv-shortcut', onShortcut);
    return () => window.removeEventListener('claquet:tv-shortcut', onShortcut);
  }, [
    introActive,
    playerState,
    detailItem,
    pairModalOpen,
    directEnglishModal.open,
    heroTrailer,
    resumePrompt,
    updateModalInfo,
    exitModalOpen,
    cardActionsState,
    seriesDownloadState,
    sofaModalOpen,
    threeTapsOpen,
    navigateToSection,
  ]);

  useEffect(() => {
    const onDeepLink = (ev: Event) => {
      const detail = (ev as CustomEvent<{ section?: TVSection }>).detail;
      if (detail?.section) {
        navigateToSection(detail.section);
      }
    };
    window.addEventListener('claquet:tv-deep-link', onDeepLink);
    return () => window.removeEventListener('claquet:tv-deep-link', onDeepLink);
  }, [navigateToSection]);

  useEffect(() => {
    if (!directEnglishModal.open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack' || code === 27 || code === 4 || code === 461 || code === 10009) {
        e.preventDefault();
        e.stopPropagation();
        setDirectEnglishModal({
          open: false,
          item: null,
          nonPtSources: [],
          seasons: [],
          initialPositionSeconds: 0,
        });
        setTimeout(() => {
          if (lastFocusedCardRef.current && document.body.contains(lastFocusedCardRef.current)) {
            lastFocusedCardRef.current.focus({ preventScroll: true });
          } else {
            focusFirstInTVMain('[data-tv-main="true"]');
          }
        }, 30);
        return;
      }
      if (e.key === 'Tab' || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown' || code === 37 || code === 38 || code === 39 || code === 40) {
        e.preventDefault();
        e.stopPropagation();
        const btns = Array.from(
          document.querySelectorAll<HTMLButtonElement>('[data-tv-nav-row="direct-english-actions"] button'),
        );
        if (btns.length > 0) {
          const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
          const dir = e.key === 'ArrowLeft' || e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) || code === 37 || code === 38 ? -1 : 1;
          btns[(idx === -1 ? 0 : (idx + dir + btns.length) % btns.length)]?.focus();
        }
        return;
      }
      if (e.key === 'Enter' || code === 23) {
        const active = document.activeElement as HTMLElement | null;
        if (active && active.closest('[data-tv-nav-row="direct-english-actions"]')) {
          e.preventDefault();
          e.stopPropagation();
          active.click();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [directEnglishModal.open]);

  const handleBackAction = useCallback((): 'handled' | 'unhandled' => {
    if (cardActionsState) {
      const ret = cardActionsState.returnFocusEl;
      setCardActionsState(null);
      if (ret && document.body.contains(ret)) {
        ret.focus();
        requestAnimationFrame(() => {
          if (document.body.contains(ret)) ret.focus();
        });
      }
      return 'handled';
    }
    if (introActive) return 'handled';
    if (exitModalOpen) {
      setExitModalOpen(false);
      setTimeout(() => {
        if (lastFocusedCardRef.current && document.body.contains(lastFocusedCardRef.current)) {
          lastFocusedCardRef.current.focus({ preventScroll: true });
        } else {
          focusFirstInTVMain('[data-tv-main="true"]');
        }
      }, 30);
      return 'handled';
    }
    if (heroTrailer) {
      const ret = heroTrailer.returnFocusEl;
      setHeroTrailer(null);
      setTimeout(() => {
        if (ret && document.body.contains(ret)) {
          ret.focus({ preventScroll: true });
        } else if (lastFocusedCardRef.current && document.body.contains(lastFocusedCardRef.current)) {
          lastFocusedCardRef.current.focus({ preventScroll: true });
        } else {
          focusFirstInTVMain('[data-tv-main="true"]');
        }
      }, 30);
      return 'handled';
    }
    if (playerState || detailItem) {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          keyCode: 27,
          which: 27,
          bubbles: true,
          cancelable: true,
        }),
      );
      return 'handled';
    }
    if (directEnglishModal.open) {
      setDirectEnglishModal({
        open: false,
        item: null,
        nonPtSources: [],
        seasons: [],
        initialPositionSeconds: 0,
      });
      return 'handled';
    }
    if (resumePrompt) {
      const ret = resumePrompt.returnFocusEl;
      setResumePrompt(null);
      if (ret && document.body.contains(ret)) {
        setTimeout(() => {
          if (document.body.contains(ret)) ret.focus();
        }, 20);
      }
      return 'handled';
    }
    if (sofaModalOpen) {
      setSofaModalOpen(false);
      const ret = sofaReturnFocusRef.current;
      sofaReturnFocusRef.current = null;
      setTimeout(() => {
        if (ret && document.body.contains(ret)) {
          ret.focus({ preventScroll: true });
        } else if (lastFocusedCardRef.current && document.body.contains(lastFocusedCardRef.current)) {
          lastFocusedCardRef.current.focus({ preventScroll: true });
        } else {
          focusFirstInTVMain('[data-tv-main="true"]');
        }
      }, 30);
      return 'handled';
    }
    if (threeTapsOpen) {
      setThreeTapsOpen(false);
      const ret = threeTapsReturnFocusRef.current;
      threeTapsReturnFocusRef.current = null;
      setTimeout(() => {
        if (ret && document.body.contains(ret)) {
          ret.focus({ preventScroll: true });
        } else if (lastFocusedCardRef.current && document.body.contains(lastFocusedCardRef.current)) {
          lastFocusedCardRef.current.focus({ preventScroll: true });
        } else {
          focusFirstInTVMain('[data-tv-main="true"]');
        }
      }, 30);
      return 'handled';
    }
    if (updateModalInfo) {
      if (updateModalInfo.mandatory) return 'handled';
      setUpdateModalInfo(null);
      setTimeout(() => {
        if (lastFocusedCardRef.current && document.body.contains(lastFocusedCardRef.current)) {
          lastFocusedCardRef.current.focus({ preventScroll: true });
        } else {
          focusFirstInTVMain('[data-tv-main="true"]');
        }
      }, 30);
      return 'handled';
    }
    if (pairModalOpen) {
      setPairModalOpen(false);
      setTimeout(() => {
        if (lastFocusedCardRef.current && document.body.contains(lastFocusedCardRef.current)) {
          lastFocusedCardRef.current.focus({ preventScroll: true });
        } else {
          focusFirstInTVMain('[data-tv-main="true"]');
        }
      }, 30);
      return 'handled';
    }
    if (sidebarExpanded) {
      setSidebarExpanded(false);
      return 'handled';
    }
    if (section === 'profile' && profileSubPage !== 'hub') {
      setProfileSubPage('hub');
      return 'handled';
    }
    if (section !== 'home') {
      const hist = navHistoryRef.current;
      if (hist.length > 1) hist.pop();
      const target = hist[hist.length - 1] ?? 'home';
      setSection(target);
      if (target !== 'profile') setProfileSubPage('hub');
      if (typeof window !== 'undefined') {
        window.scrollTo(0, 0);
      }
      return 'handled';
    }
    setExitModalOpen(true);
    return 'handled';
  }, [
    introActive,
    cardActionsState,
    exitModalOpen,
    heroTrailer,
    playerState,
    detailItem,
    directEnglishModal.open,
    resumePrompt,
    updateModalInfo,
    pairModalOpen,
    sofaModalOpen,
    threeTapsOpen,
    sidebarExpanded,
    section,
    profileSubPage,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const win = window as unknown as { __claquetHandleBack?: () => string };
    win.__claquetHandleBack = () => handleBackAction();

    const onBackKeyDown = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (isTextInput && e.key === 'Backspace') return;
      const isSearchShortcut =
        e.key === 'Search' ||
        e.key === 'BrowserSearch' ||
        e.key === '/' ||
        code === 10225;
      if (
        isSearchShortcut &&
        !isTextInput &&
        !detailItem &&
        !playerState &&
        !heroTrailer &&
        !pairModalOpen &&
        !cardActionsState
      ) {
        e.preventDefault();
        e.stopPropagation();
        navigateToSection('search');
        return;
      }
      const isBackKey =
        e.key === 'Escape' ||
        e.key === 'Backspace' ||
        e.key === 'GoBack' ||
        code === 10009 ||
        code === 461 ||
        code === 4;
      if (!isBackKey) return;
      if (cardActionsState) {
        e.preventDefault();
        e.stopPropagation();
        handleBackAction();
        return;
      }
      if (detailItem || playerState || heroTrailer || pairModalOpen || updateModalInfo) return;
      e.preventDefault();
      e.stopPropagation();
      handleBackAction();
    };
    window.addEventListener('keydown', onBackKeyDown);
    return () => {
      if (win.__claquetHandleBack) delete win.__claquetHandleBack;
      window.removeEventListener('keydown', onBackKeyDown);
    };
  }, [handleBackAction, navigateToSection, cardActionsState, detailItem, playerState, heroTrailer, pairModalOpen, updateModalInfo]);

  // D-Pad trap-free navigation for exitModalOpen (with keyCode 37-40 & 13/23 fallbacks)
  useEffect(() => {
    if (!exitModalOpen) return;
    const rafId = requestAnimationFrame(() => {
      exitCancelBtnRef.current?.focus({ preventScroll: true });
    });
    const onExitKeyDown = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      if (
        e.key === 'Tab' ||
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
        const btns = Array.from(
          document.querySelectorAll<HTMLButtonElement>('[data-tv-nav-row="exit-modal-actions"] button'),
        );
        if (btns.length > 0) {
          const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
          const dir =
            e.key === 'ArrowLeft' ||
            e.key === 'ArrowUp' ||
            (e.key === 'Tab' && e.shiftKey) ||
            code === 37 ||
            code === 38
              ? -1
              : 1;
          btns[(idx === -1 ? 0 : (idx + dir + btns.length) % btns.length)]?.focus();
        }
      } else if (e.key === 'Enter' || e.key === 'DPadCenter' || code === 13 || code === 23) {
        const active = document.activeElement as HTMLElement | null;
        if (active && active.closest('[data-tv-nav-row="exit-modal-actions"]')) {
          e.preventDefault();
          e.stopPropagation();
          active.click();
        }
      }
    };
    window.addEventListener('keydown', onExitKeyDown, true);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onExitKeyDown, true);
    };
  }, [exitModalOpen]);

  // Claquet Sofá (Match Co-op na TV): criação e polling automático da sala
  const openSofaModal = useCallback(async (triggerEl?: HTMLElement | null) => {
    if (triggerEl) sofaReturnFocusRef.current = triggerEl;
    setSofaModalOpen(true);
    setSofaError(null);
    if (!user) {
      setSofaError('Entre na sua conta Claquet para criar uma sala do Claquet Sofá.');
      return;
    }
    setSofaLoading(true);
    try {
      const created = await createCoopRoom();
      setSofaRoom(created);
    } catch (err) {
      setSofaError(err instanceof Error ? err.message : 'Não foi possível criar a sala Co-op.');
    } finally {
      setSofaLoading(false);
    }
  }, [user]);

  const sofaHasMatch = Boolean(
    sofaRoom?.activeRound?.chosenContent ?? sofaRoom?.activeRound?.matches?.[0]?.content,
  );

  useEffect(() => {
    if (!sofaModalOpen || !sofaRoom?.code || sofaHasMatch) return;
    let active = true;
    const poll = async () => {
      try {
        const updated = await getCoopRoom(sofaRoom.code);
        if (active) setSofaRoom(updated);
      } catch {
        // ignore transient poll errors
      }
    };
    const timer = window.setInterval(() => {
      void poll();
    }, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [sofaModalOpen, sofaRoom?.code, sofaHasMatch]);

  // D-Pad navigation inside Claquet Sofá & 3 Toques modals
  useEffect(() => {
    const activeSelector = sofaModalOpen
      ? '[data-tv-sofa-modal="true"]'
      : threeTapsOpen
        ? '[data-tv-three-taps-modal="true"]'
        : null;
    if (!activeSelector) return;
    const rafId = requestAnimationFrame(() => {
      const primaryBtn = document.querySelector<HTMLButtonElement>(
        `${activeSelector} button[data-tv-modal-primary="true"]:not(:disabled)`,
      );
      const firstBtn =
        primaryBtn ??
        document.querySelector<HTMLButtonElement>(`${activeSelector} button:not(:disabled)`);
      firstBtn?.focus({ preventScroll: true });
    });
    const onModalKeyDown = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'Tab' ||
        code === 37 ||
        code === 38 ||
        code === 39 ||
        code === 40
      ) {
        e.preventDefault();
        e.stopPropagation();
        const modalEl = document.querySelector(activeSelector);
        const btns = modalEl
          ? Array.from(modalEl.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
          : [];
        if (btns.length > 0) {
          const cur = btns.indexOf(document.activeElement as HTMLButtonElement);
          const back =
            e.key === 'ArrowLeft' ||
            e.key === 'ArrowUp' ||
            (e.key === 'Tab' && e.shiftKey) ||
            code === 37 ||
            code === 38;
          btns[(cur < 0 ? 0 : (cur + (back ? -1 : 1) + btns.length) % btns.length)]?.focus();
        }
      } else if (e.key === 'Enter' || e.key === 'DPadCenter' || code === 13 || code === 23) {
        const active = document.activeElement as HTMLElement | null;
        if (active && active.closest(activeSelector)) {
          e.preventDefault();
          e.stopPropagation();
          active.click();
        }
      }
    };
    window.addEventListener('keydown', onModalKeyDown, true);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onModalKeyDown, true);
    };
  }, [sofaModalOpen, sofaLoading, sofaHasMatch, threeTapsOpen, threeTapsStep]);

  const threeTapsResults = useMemo(() => {
    const rawPool: TVCatalogRailItem[] =
      threeTapsOrigin === 'watchlist' && watchlistItems.length > 0
        ? watchlistItems
        : [
            ...shelves.reduce<CinestreamCatalogItem[]>((acc, s) => acc.concat(s.items), []),
            ...smartDiscoveryItems,
            ...trendsItems,
            ...exploreItems,
          ];
    const deduped: TVCatalogRailItem[] = [];
    const seen = new Set<string>();
    for (const item of rawPool) {
      const key = `${item.type}:${item.tmdbId ?? item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(item);
    }
    const vibeTokens: Record<'laugh' | 'tension' | 'emotion' | 'relax', string[]> = {
      laugh: ['comédia', 'comedia', 'animação', 'animacao', 'família', 'familia'],
      tension: ['suspense', 'thriller', 'terror', 'crime', 'ação', 'acao', 'mistério', 'misterio'],
      emotion: ['drama', 'romance', 'biografia', 'história', 'historia'],
      relax: ['aventura', 'fantasia', 'documentário', 'documentario', 'ficção', 'ficcao'],
    };
    const tokens = vibeTokens[threeTapsVibe];
    const scored = deduped.map((item) => {
      let score = 0;
      const gNames = (item.genres ?? []).map((g) => g.name.toLowerCase());
      if (gNames.some((n) => tokens.some((t) => n.includes(t)))) score += 4;
      const mins = item.runtimeMinutes ?? (item.type === 'SERIES' ? 40 : 105);
      if (threeTapsTime === 'short') {
        if (mins <= 40 || item.type === 'SERIES') score += 3;
      } else if (threeTapsTime === 'medium') {
        if (mins <= 105) score += 3;
      } else {
        score += 1;
      }
      if (typeof item.tmdbRating === 'number') score += item.tmdbRating / 10;
      return { item, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 3).map((x) => x.item);
  }, [
    threeTapsOrigin,
    threeTapsTime,
    threeTapsVibe,
    watchlistItems,
    shelves,
    smartDiscoveryItems,
    trendsItems,
    exploreItems,
  ]);

  useTVGridNavigation({
    enabled:
      !introActive &&
      !exitModalOpen &&
      !cardActionsState &&
      !detailItem &&
      !playerState &&
      !pairModalOpen &&
      !directEnglishModal.open &&
      !heroTrailer &&
      !resumePrompt &&
      !updateModalInfo &&
      !sofaModalOpen &&
      !threeTapsOpen,
    sidebarExpanded,
    onOpenSidebar: () => setSidebarExpanded(true),
    onCloseSidebar: () => setSidebarExpanded(false),
    onNearBottom: () => {
      if (section === 'search') {
        searchLoadMoreRef.current?.();
      } else if (
        (section === 'home' || section === 'movies' || section === 'series') &&
        !loadingExploreMore &&
        explorePage < exploreTotalPages
      ) {
        void loadExploreGrid(section, explorePage + 1, true);
      }
    },
    onBackToTopProgress: setBackToTopProgress,
  });

  // Login QR Code / 6 dígitos (preservado)
  const startTvPairing = useCallback(async () => {
    setPairStatus('loading');
    setPairError(null);
    const requestPayload = { method: 'POST' as const, body: {}, skipAuth: true, skipRefresh: true };
    try {
      let res: { code: string; deviceSecret?: string; pairUrl?: string; expiresInSeconds: number };
      try {
        res = await apiRequest<{ code: string; deviceSecret?: string; pairUrl?: string; expiresInSeconds: number }>(
          '/auth/tv-pair/start',
          requestPayload,
        );
      } catch {
        const directRes = await fetch('https://cinematch-azure.vercel.app/api/v1/auth/tv-pair/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        if (!directRes.ok) {
          throw new Error(`HTTP ${directRes.status}`);
        }
        res = (await directRes.json()) as { code: string; deviceSecret?: string; pairUrl?: string; expiresInSeconds: number };
      }
      setPairCode(res.code);
      setPairDeviceSecret(res.deviceSecret ?? '');
      setPairUrl(res.pairUrl || `https://cinematch-azure.vercel.app/tv/pair?code=${encodeURIComponent(res.code)}`);
      setPairStatus('waiting');
    } catch {
      setPairStatus('error');
      setPairError('Não foi possível gerar o código agora. Tente novamente.');
    }
  }, []);

  const handlePasswordLogin = useCallback(async () => {
    const identifier = loginIdentifier.trim();
    if (!identifier || !loginPassword) {
      setLoginError('Informe seu usuário ou e-mail e sua senha.');
      return;
    }
    setLoginLoading(true);
    setLoginError(null);
    try {
      const res = await apiRequest<{
        tvSessionToken: string;
        user?: {
          id: string;
          displayName?: string | null;
          email: string;
          avatarUrl?: string | null;
        };
      }>('/auth/tv-pair/password-login', {
        method: 'POST',
        body: { identifier, password: loginPassword },
        skipAuth: true,
        skipRefresh: true,
      });
      if (!res?.tvSessionToken) {
        throw new Error('Sessão não retornada pelo servidor.');
      }
      setTvSessionToken(res.tvSessionToken);
      clearApiResponseCache();
      try {
        window.dispatchEvent(
          new CustomEvent('claquet-tv-auth-changed', {
            detail: { token: res.tvSessionToken, user: res.user ?? null },
          }),
        );
      } catch {
        window.dispatchEvent(new Event('claquet-tv-auth-changed'));
      }
      setLoginPassword('');
      setPairModalOpen(false);
      setTimeout(() => focusFirstInTVMain('[data-tv-main="true"]'), 40);
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : 'Usuário ou senha inválidos.';
      setLoginError(msg);
    } finally {
      setLoginLoading(false);
    }
  }, [loginIdentifier, loginPassword]);

  useEffect(() => {
    if (!pairModalOpen || pairMode !== 'qr' || pairStatus !== 'waiting' || !pairCode) return undefined;
    let cancelled = false;
    let inFlight = false;
    const interval = setInterval(async () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      try {
        const secretQuery = pairDeviceSecret ? `&deviceSecret=${encodeURIComponent(pairDeviceSecret)}` : '';
        const statusPath = `/auth/tv-pair/status?code=${encodeURIComponent(pairCode)}${secretQuery}&_t=${Date.now()}`;
        let res: {
          status: 'pending' | 'approved' | 'expired';
          signInToken?: string;
          tvSessionToken?: string;
          user?: {
            id: string;
            displayName?: string | null;
            email: string;
            avatarUrl?: string | null;
          };
        };
        try {
          res = await apiRequest<{
            status: 'pending' | 'approved' | 'expired';
            signInToken?: string;
            tvSessionToken?: string;
            user?: {
              id: string;
              displayName?: string | null;
              email: string;
              avatarUrl?: string | null;
            };
          }>(statusPath, { skipAuth: true, skipRefresh: true, cache: 'no-store' });
        } catch {
          const directRes = await fetch(`https://cinematch-azure.vercel.app/api/v1${statusPath}`, {
            method: 'GET',
            cache: 'no-store',
          });
          if (!directRes.ok) {
            throw new Error(`HTTP ${directRes.status}`);
          }
          res = (await directRes.json()) as {
            status: 'pending' | 'approved' | 'expired';
            signInToken?: string;
            tvSessionToken?: string;
            user?: {
              id: string;
              displayName?: string | null;
              email: string;
              avatarUrl?: string | null;
            };
          };
        }
        if (cancelled) return;
        if (res.status === 'expired') {
          setPairStatus('error');
          setPairError('Código expirado. Gere um novo código.');
          return;
        }
        if (res.status === 'approved' && (res.signInToken || res.tvSessionToken)) {
          setPairStatus('signing_in');
          clearInterval(interval);
          if (
            res.tvSessionToken &&
            (process.env.NEXT_PUBLIC_TV_PACKAGED === '1' ||
              !clerk.client ||
              window.location.protocol === 'file:' ||
              window.location.hostname === 'localhost')
          ) {
            setTvSessionToken(res.tvSessionToken);
            clearApiResponseCache();
            try {
              window.dispatchEvent(
                new CustomEvent('claquet-tv-auth-changed', {
                  detail: { token: res.tvSessionToken, user: res.user ?? null },
                }),
              );
            } catch {
              window.dispatchEvent(new Event('claquet-tv-auth-changed'));
            }
            setPairModalOpen(false);
            setTimeout(() => focusFirstInTVMain('[data-tv-main="true"]'), 40);
            return;
          }
          try {
            const signInAttempt = await clerk.client?.signIn.create({
              strategy: 'ticket',
              ticket: res.signInToken!,
            });
            if (signInAttempt?.createdSessionId) {
              await clerk.setActive({ session: signInAttempt.createdSessionId });
              setPairModalOpen(false);
              window.location.reload();
            } else {
              setPairStatus('error');
              setPairError('Sessão não pôde ser ativada. Tente novamente.');
            }
          } catch {
            setPairStatus('error');
            setPairError('Erro ao concluir login na TV. Tente novamente.');
          }
        }
      } catch {
        // Ignore transient poll errors
      } finally {
        inFlight = false;
      }
    }, 2500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [pairModalOpen, pairMode, pairStatus, pairCode, pairDeviceSecret, clerk]);

  const watchlistIds = useMemo(
    () => new Set(watchlistItems.map((i) => i.id)),
    [watchlistItems],
  );

  const { releasedWatchlistItems, upcomingWatchlistItems } = useMemo(() => {
    const released: CinestreamCatalogItem[] = [];
    const upcoming: CinestreamCatalogItem[] = [];
    const todayIso = new Date().toISOString().slice(0, 10);
    for (const item of watchlistItems) {
      const isFutureDate = Boolean(item.releaseDate && item.releaseDate.slice(0, 10) > todayIso);
      if (isFutureDate || getUpcomingReleaseYear(item) !== null) {
        upcoming.push(item);
      } else {
        released.push(item);
      }
    }
    return { releasedWatchlistItems: released, upcomingWatchlistItems: upcoming };
  }, [watchlistItems]);

  const handleToggleWatchlist = useCallback(
    async (item: CinestreamCatalogItem) => {
      if (!user) {
        setPairModalOpen(true);
        void startTvPairing();
        return;
      }
      const next = !watchlistIds.has(item.id);
      setWatchlistItems((prev) =>
        next ? [item, ...prev.filter((x) => x.id !== item.id)] : prev.filter((x) => x.id !== item.id),
      );
      try {
        await apiRequest(`/library/${item.id}`, {
          method: 'PUT',
          body: { inWishlist: next },
        });
      } catch {
        void loadWatchlist();
      }
    },
    [user, watchlistIds, startTvPairing, loadWatchlist],
  );

  const handleOpenCardActions = useCallback(
    (item: TVCatalogRailItem, triggerEl?: HTMLElement | null) => {
      const inCw = continueWatching.some((cw) => !cw.completed && cw.contentId === item.id);
      cardActionsOpenedAtRef.current = Date.now();
      setCardActionsState({
        item,
        isContinue: inCw,
        returnFocusEl: triggerEl ?? (document.activeElement as HTMLElement | null),
      });
    },
    [continueWatching],
  );

  useEffect(() => {
    if (!cardActionsState) return undefined;

    setCardActionsFocusIdx(0);
    cardActionsFocusIdxRef.current = 0;

    let timerId: ReturnType<typeof setTimeout> | null = null;
    const rafId = requestAnimationFrame(() => {
      timerId = setTimeout(() => {
        const firstBtn = cardActionsDialogRef.current?.querySelector<HTMLButtonElement>(
          'button:not([disabled])',
        );
        firstBtn?.focus({ preventScroll: true });
      }, 40);
    });

    const handleCardActionsKeyDown = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      const btns = Array.from(
        cardActionsDialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ??
          [],
      );

      if (e.key === 'ArrowDown' || e.key === 'Down' || code === 40) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        if (btns.length > 0) {
          const nextIdx = (cardActionsFocusIdxRef.current + 1) % btns.length;
          cardActionsFocusIdxRef.current = nextIdx;
          setCardActionsFocusIdx(nextIdx);
          btns[nextIdx]?.focus({ preventScroll: true });
        }
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'Up' || code === 38) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        if (btns.length > 0) {
          const prevIdx = (cardActionsFocusIdxRef.current - 1 + btns.length) % btns.length;
          cardActionsFocusIdxRef.current = prevIdx;
          setCardActionsFocusIdx(prevIdx);
          btns[prevIdx]?.focus({ preventScroll: true });
        }
        return;
      }

      if (
        e.key === 'ArrowLeft' ||
        e.key === 'Left' ||
        code === 37 ||
        e.key === 'ArrowRight' ||
        e.key === 'Right' ||
        code === 39 ||
        e.key === 'Tab' ||
        code === 9
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        return;
      }

      if (e.key === 'Enter' || e.key === 'DPadCenter' || code === 13 || code === 23) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        if (e.repeat || Date.now() - cardActionsOpenedAtRef.current < 250) {
          return;
        }
        const targetBtn = btns[cardActionsFocusIdxRef.current] ?? btns[0];
        targetBtn?.click();
        return;
      }

      if (
        e.key === 'Escape' ||
        e.key === 'Backspace' ||
        e.key === 'GoBack' ||
        code === 10009 ||
        code === 461 ||
        code === 27 ||
        code === 4
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        const ret = cardActionsState.returnFocusEl;
        setCardActionsState(null);
        if (ret && document.body.contains(ret)) {
          ret.focus();
          requestAnimationFrame(() => {
            if (document.body.contains(ret)) ret.focus();
          });
        }
      }
    };

    window.addEventListener('keydown', handleCardActionsKeyDown, true);
    return () => {
      cancelAnimationFrame(rafId);
      if (timerId) clearTimeout(timerId);
      window.removeEventListener('keydown', handleCardActionsKeyDown, true);
    };
  }, [cardActionsState]);

  const handleDirectPlay = useCallback(
    async (
      item: TVCatalogRailItem,
      overrideSeason?: number,
      overrideEpisode?: number,
      initialPos = 0,
    ) => {
      const reqSeq = ++directPlaySeqRef.current;
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        playerReturnFocusRef.current = document.activeElement;
      }
      if (activePlayerContentIdRef.current !== null && activePlayerContentIdRef.current !== item.id) {
        clearPrewarmedEpisodes();
      }
      setLoadingDirectPlay(true);
      try {
        let seasons: CinestreamSeasonInfo[] = [];
        let seasonNum = overrideSeason ?? item.seasonNumber;
        let episodeNum = overrideEpisode ?? item.episodeNumber;

        const detail = await getCinestreamTitleDetail(item.id).catch(() => null);
        if (directPlaySeqRef.current !== reqSeq) return;
        if (item.type === 'SERIES') {
          seasons = detail?.seasons ?? [];
          if (!seasonNum) seasonNum = seasons[0]?.seasonNumber ?? 1;
          if (!episodeNum) episodeNum = seasons[0]?.episodes?.[0]?.episodeNumber ?? 1;
        }
        const castList = (detail?.content?.credits ?? [])
          .filter((c) => c.role === 'ACTOR')
          .slice(0, 12)
          .map((c) => ({
            name: c.name,
            character: c.character ?? null,
            profilePath: c.profilePath ?? null,
          }));
        const castPayload = castList.length > 0 ? castList : undefined;

        const prewarmKey =
          item.type === 'SERIES' && seasonNum && episodeNum
            ? `${item.id}:S${seasonNum}:E${episodeNum}`
            : null;
        const prewarmed = prewarmKey ? getPrewarmedEpisode(prewarmKey) : null;
        let sources: CinestreamSource[];
        if (prewarmed && prewarmed.streams.length > 0) {
          sources = prewarmed.streams as unknown as CinestreamSource[];
        } else {
          const streamsRes = await getCinestreamAddonStreams(item.id, {
            season: item.type === 'SERIES' ? seasonNum : undefined,
            episode: item.type === 'SERIES' ? episodeNum : undefined,
          });
          if (directPlaySeqRef.current !== reqSeq) return;
          sources = streamsRes.playableSources;
        }

        if (sources.length === 0) {
          setPlayerState(null);
          setDetailItem(item);
          return;
        }

        const { ptBrSources, nonPtBrSources, hasPtBrAudio } = partitionSourcesByPtBr(sources);
        const preferOriginal =
          preferences.preferredAudioMode === 'legendado' || preferences.preferredAudio === 'en';
        if (!preferOriginal && !hasPtBrAudio && nonPtBrSources.length > 0) {
          setPlayerState(null);
          setDirectEnglishModal({
            open: true,
            item,
            nonPtSources: nonPtBrSources,
            seasons,
            seasonNumber: seasonNum,
            episodeNumber: episodeNum,
            initialPositionSeconds: initialPos,
            cast: castPayload,
          });
          return;
        }

        const orderedSources = preferOriginal
          ? [...nonPtBrSources, ...ptBrSources]
          : [...ptBrSources, ...nonPtBrSources];

        setPlayerState({
          contentId: item.id,
          type: item.type,
          title: item.title,
          subtitle:
            item.type === 'SERIES' && seasonNum && episodeNum
              ? `Temporada ${seasonNum} · Episódio ${episodeNum}`
              : undefined,
          posterPath: item.posterPath,
          backdropPath: item.backdropPath,
          sources: orderedSources,
          initialSourceIndex: 0,
          initialPositionSeconds: initialPos,
          seasons,
          seasonNumber: seasonNum,
          episodeNumber: episodeNum,
          cast: castPayload,
        });
      } catch (err) {
        if (directPlaySeqRef.current !== reqSeq) return;
        recordTVDiagnosticError(
          'direct-play',
          err instanceof Error ? err.message : 'Falha ao iniciar reprodução',
        );
        setPlayerState(null);
        setDetailItem(item);
      } finally {
        if (directPlaySeqRef.current === reqSeq) {
          setLoadingDirectPlay(false);
        }
      }
    },
    [preferences.preferredAudio, preferences.preferredAudioMode],
  );

  useEffect(() => {
    let active = true;
    void isOfflineDownloadSupported()
      .then((supported) => {
        if (active) setOfflineSupported(Boolean(supported));
      })
      .catch(() => {
        if (active) setOfflineSupported(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!quickDownloadToast) return undefined;
    const t = setTimeout(() => setQuickDownloadToast(null), 4000);
    return () => clearTimeout(t);
  }, [quickDownloadToast]);

  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    let inFlight = false;

    const runPoll = async () => {
      if (cancelled || inFlight) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      inFlight = true;
      try {
        const res = await pollTvRemoteCommands();
        if (cancelled || !res) return;
        const commands = Array.isArray(res) ? res : [];
        for (const cmd of commands) {
          const cmdType = String(cmd?.action ?? '').toUpperCase();
          if (cmdType === 'PLAY_TITLE' && typeof cmd?.contentId === 'number') {
            const detail = await getCinestreamTitleDetail(cmd.contentId).catch(() => null);
            if (cancelled) return;
            const c = detail?.content;
            const targetItem: TVCatalogRailItem = {
              id: cmd.contentId,
              tmdbId: c?.tmdbId ?? cmd.contentId,
              type: c?.type === 'SERIES' || cmd.seasonNumber ? 'SERIES' : 'MOVIE',
              title: c?.title ?? `Título #${cmd.contentId}`,
              originalTitle: c?.originalTitle ?? c?.title ?? `Título #${cmd.contentId}`,
              overview: c?.overview ?? null,
              posterPath: c?.posterPath ?? null,
              backdropPath: c?.backdropPath ?? null,
              releaseYear: c?.releaseYear ?? null,
              releaseDate: c?.releaseDate ?? null,
              runtimeMinutes: c?.runtimeMinutes ?? null,
              tmdbRating: c?.tmdbRating ?? null,
              imdbRating: c?.imdbRating ?? null,
              effectiveBrAge: c?.effectiveBrAge ?? null,
              genres: c?.genres ?? [],
              hasDirectPlayback: true,
              hasPtBrAudio: false,
              hasPtBrSubtitles: false,
              officialLinksCount: 0,
              seasonNumber: typeof cmd.seasonNumber === 'number' ? cmd.seasonNumber : undefined,
              episodeNumber: typeof cmd.episodeNumber === 'number' ? cmd.episodeNumber : undefined,
            };
            const pos = typeof cmd.positionSeconds === 'number' ? cmd.positionSeconds : 0;
            void handleDirectPlay(
              targetItem,
              typeof cmd.seasonNumber === 'number' ? cmd.seasonNumber : undefined,
              typeof cmd.episodeNumber === 'number' ? cmd.episodeNumber : undefined,
              pos,
            );
          } else if (
            cmdType === 'PLAY_PAUSE' ||
            cmdType === 'SEEK_DELTA' ||
            cmdType === 'TOGGLE_SUBTITLES' ||
            cmdType === 'NEXT_EPISODE'
          ) {
            window.dispatchEvent(new CustomEvent('claquet:remote-command', { detail: cmd }));
          }
        }
      } catch {
        // Polling silencioso — ignora falhas transitórias de rede
      } finally {
        inFlight = false;
      }
    };

    const intervalId = setInterval(() => {
      void runPoll();
    }, 3500);

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void runPoll();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      cancelled = true;
      clearInterval(intervalId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, [user, handleDirectPlay]);

  const handlePrewarmNextEpisode = useCallback(
    (nextSeason: number, nextEp: number) => {
      const contentId = activePlayerContentIdRef.current;
      if (!contentId) return;
      const key = `${contentId}:S${nextSeason}:E${nextEp}`;
      void prewarmNextEpisode({
        key,
        preferredAudioMode: preferences.preferredAudioMode,
        resolveStreams: async () => {
          const streamsRes = await getCinestreamAddonStreams(contentId, {
            season: nextSeason,
            episode: nextEp,
          });
          return streamsRes.playableSources.map((s) => ({
            ...s,
            isDubbed: s.hasPtBrAudio,
          })) as unknown as PrewarmableStream[];
        },
      });
    },
    [preferences.preferredAudioMode],
  );

  const handleSelectContinueItem = useCallback(
    (item: TVCatalogRailItem) => {
      const pos = item.progressSeconds ?? 0;
      if (pos > 10) {
        setResumePrompt({
          item,
          seasonNumber: item.seasonNumber,
          episodeNumber: item.episodeNumber,
          positionSeconds: pos,
          returnFocusEl:
            typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null,
        });
      } else {
        void handleDirectPlay(item, item.seasonNumber, item.episodeNumber, 0);
      }
    },
    [handleDirectPlay],
  );

  useEffect(() => {
    if (!resumePrompt) return undefined;

    setResumeFocusIdx(0);
    resumeFocusIdxRef.current = 0;

    let timerId: ReturnType<typeof setTimeout> | null = null;
    const rafId = requestAnimationFrame(() => {
      timerId = setTimeout(() => {
        const firstBtn = resumeDialogRef.current?.querySelector<HTMLButtonElement>(
          'button:not([disabled])',
        );
        firstBtn?.focus({ preventScroll: true });
      }, 30);
    });

    const handleResumeKeyDown = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      const btns = Array.from(
        resumeDialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [],
      );

      if (e.key === 'ArrowDown' || e.key === 'Down' || code === 40) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        if (btns.length > 0) {
          const nextIdx = (resumeFocusIdxRef.current + 1) % btns.length;
          resumeFocusIdxRef.current = nextIdx;
          setResumeFocusIdx(nextIdx);
          btns[nextIdx]?.focus({ preventScroll: true });
        }
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'Up' || code === 38) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        if (btns.length > 0) {
          const prevIdx = (resumeFocusIdxRef.current - 1 + btns.length) % btns.length;
          resumeFocusIdxRef.current = prevIdx;
          setResumeFocusIdx(prevIdx);
          btns[prevIdx]?.focus({ preventScroll: true });
        }
        return;
      }

      if (
        e.key === 'ArrowLeft' ||
        e.key === 'Left' ||
        code === 37 ||
        e.key === 'ArrowRight' ||
        e.key === 'Right' ||
        code === 39 ||
        e.key === 'Tab' ||
        code === 9
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        return;
      }

      if (e.key === 'Enter' || e.key === 'DPadCenter' || code === 13 || code === 23) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        const targetBtn = btns[resumeFocusIdxRef.current] ?? btns[0];
        targetBtn?.click();
        return;
      }

      if (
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
        const ret = resumePrompt.returnFocusEl;
        setResumePrompt(null);
        if (ret && document.body.contains(ret)) {
          ret.focus();
          requestAnimationFrame(() => {
            if (document.body.contains(ret)) ret.focus();
          });
        }
      }
    };

    window.addEventListener('keydown', handleResumeKeyDown, true);
    return () => {
      cancelAnimationFrame(rafId);
      if (timerId) clearTimeout(timerId);
      window.removeEventListener('keydown', handleResumeKeyDown, true);
    };
  }, [resumePrompt]);

  const continueRailItems: TVCatalogRailItem[] = useMemo(() => {
    const typeFilter = section === 'movies' ? 'MOVIE' : section === 'series' ? 'SERIES' : null;
    return continueWatching
      .filter((cw) => !cw.completed && (!typeFilter || cw.type === typeFilter))
      .map((cw) => ({
        id: cw.contentId,
        tmdbId: cw.contentId,
        type: cw.type,
        title: cw.title,
        originalTitle: cw.title,
        overview: null,
        releaseYear: null,
        releaseDate: null,
        runtimeMinutes: null,
        posterPath: cw.posterPath,
        backdropPath: cw.backdropPath,
        tmdbRating: null,
        imdbRating: null,
        effectiveBrAge: null,
        genres: [],
        hasDirectPlayback: true,
        hasPtBrSubtitles: false,
        hasPtBrAudio: false,
        officialLinksCount: 0,
        progressSeconds: cw.positionSeconds,
        durationSeconds: cw.durationSeconds,
        seasonNumber: cw.seasonNumber,
        episodeNumber: cw.episodeNumber,
        seriesCompletionPercent: cw.seriesCompletionPercent,
        watchedEpisodesCount: cw.watchedEpisodesCount,
        totalAiredEpisodes: cw.totalAiredEpisodes,
      }));
  }, [continueWatching, section]);

  const suggestionItems = useMemo(() => {
    const seen = new Set<number>();
    const list: CinestreamCatalogItem[] = [];
    for (const s of shelves) {
      for (const it of s.items) {
        if (!seen.has(it.id)) {
          seen.add(it.id);
          list.push(it);
        }
      }
    }
    return list.slice(0, 18);
  }, [shelves]);

  const allBackdrops = useMemo(
    () => suggestionItems.filter((i) => Boolean(i.backdropPath || i.posterPath)),
    [suggestionItems],
  );

  const handleLoadMoreCatalog = useCallback(() => {
    const nextPage = catalogPage + 1;
    if (nextPage <= 5) {
      setCatalogPage(nextPage);
      void loadCatalog(section, nextPage, true);
    }
  }, [catalogPage, section, loadCatalog]);

  return (
    <div
      data-tv-theme={preferences.theme}
      className={`min-h-screen transition-colors ${
        isLight ? 'bg-slate-100 text-slate-900' : 'bg-[#050811] text-white'
      }`}
    >
      <TVIntroSplash
        enabled={preferences.introSplashEnabled}
        onFinish={() => setIntroActive(false)}
      />

      {/* Sidebar Retrátil (TV + Desktop) */}
      <TVNavigationSidebar
        activeSection={section}
        onSelectSection={navigateToSection}
        expanded={sidebarExpanded}
        onExpandedChange={setSidebarExpanded}
        userName={user?.displayName ?? user?.email}
        userAvatarUrl={user?.avatarUrl}
        watchlistCount={watchlistItems.length}
        isLightTheme={isLight}
        onReturnFocus={() => {
          const el = lastFocusedCardRef.current;
          if (el && el.isConnected && el.offsetParent !== null) {
            el.focus();
            return;
          }
          focusFirstInTVMain('[data-tv-main="true"]');
        }}
      />

      {/* Navegação Mobile */}
      <MobileTopBar activeSection={section} onSelectSection={navigateToSection} isLightTheme={isLight} />
      <MobileBottomNav activeSection={section} onSelectSection={navigateToSection} isLightTheme={isLight} />

      {/* Pílula discreta: Segure CIMA para voltar ao topo */}
      {backToTopProgress !== null && (
        <div className="fixed top-5 left-1/2 z-50 -translate-x-1/2 rounded-full border border-white/20 bg-[#0d1424]/95 px-5 py-2.5 text-white shadow-2xl backdrop-blur-xl">
          <p className="text-xs font-bold">Segure CIMA para voltar ao topo...</p>
          <div className="mt-1.5 h-1 w-48 overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full bg-[#0064FF] transition-all duration-75"
              style={{ width: `${Math.round(backToTopProgress * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Conteúdo Principal */}
      <main data-tv-main="true" className="md:pl-[80px] pb-24 md:pb-12">
        <div className="mx-auto max-w-[1760px] px-4 sm:px-6 md:px-16 pt-4 sm:pt-6 space-y-8">
          {/* Banner de Perfil da Casa (Trocar Perfil / Modo Kids) */}
          {user && householdProfiles.length > 0 && (
            <div
              data-tv-nav-row="household-profile-bar"
              className={`flex flex-wrap items-center justify-between rounded-2xl border px-4 py-2.5 ${
                isLight
                  ? 'border-slate-200 bg-white text-slate-900'
                  : 'border-white/10 bg-white/5 text-white'
              }`}
            >
              <div className="mr-3 flex items-center text-xs sm:text-sm font-semibold">
                <span className="mr-2 opacity-70">Perfil:</span>
                <span className="mr-2 font-bold">
                  {activeHouseholdProfile?.name ?? 'Principal'}
                </span>
                {activeHouseholdProfile?.isKids && (
                  <span className="rounded-md bg-amber-400 px-2 py-0.5 text-[10px] font-black tracking-wider text-slate-950">
                    KIDS{typeof activeHouseholdProfile.maxBrAge === 'number' ? ` · Até ${activeHouseholdProfile.maxBrAge} anos` : ''}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={(e) => {
                  profileReturnFocusRef.current = e.currentTarget;
                  setProfileModalOpen(true);
                }}
                className="rounded-xl border border-[#0064FF]/50 bg-[#0064FF]/15 px-4 py-2 text-xs sm:text-sm font-bold text-[#66a3ff] transition focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
              >
                Trocar Perfil
              </button>
            </div>
          )}

          {/* Banner de Login TV se não autenticado */}
          {!user && (
            <div
              data-tv-nav-row="guest-login"
              className="flex flex-wrap items-center justify-between rounded-2xl border border-[#0064FF]/40 bg-[#0064FF]/15 px-4 py-3"
            >
              <div className="mr-3 mb-2 sm:mb-0 flex items-center">
                <Tv className="mr-3 h-5 w-5 shrink-0 text-[#0064FF]" />
                <p className="text-xs sm:text-sm font-semibold">
                  Entre com sua conta Claquet para sincronizar Minha Lista, Continuar Assistindo e
                  Add-ons.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPairModalOpen(true);
                  void startTvPairing();
                }}
                className="inline-flex items-center rounded-xl bg-[#0064FF] px-4 py-2.5 text-sm font-bold text-white transition focus:outline-none focus:ring-2 focus:ring-white"
              >
                <QrCode className="mr-2 h-4 w-4" />
                Entrar com QR Code
              </button>
            </div>
          )}

          {(section === 'home' || section === 'movies' || section === 'series') && (
            <>
              {loadingCatalog ? (
                <div className="flex h-80 items-center justify-center rounded-3xl border border-white/10 bg-white/5">
                  <div className="flex items-center text-sm font-semibold opacity-80">
                    <Loader2 className="mr-3 h-6 w-6 animate-spin text-[#0064FF]" />
                    Carregando catálogo Claquet TV+...
                  </div>
                </div>
              ) : catalogError && heroItems.length === 0 && shelves.length === 0 ? (
                <div className="flex h-80 flex-col items-center justify-center rounded-3xl border border-rose-500/30 bg-rose-500/10 p-6 text-center">
                  <p className={`mb-3 text-sm font-bold ${isLight ? 'text-rose-700' : 'text-rose-200'}`}>
                    {catalogError}
                  </p>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => void loadCatalog(section, 1, false)}
                    className="rounded-xl bg-[#0064FF] px-5 py-2.5 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
                  >
                    Tentar novamente
                  </button>
                </div>
              ) : (
                <>
                  <TVHeroBanner
                    items={filterItemsByKidsProfile(heroItems, activeHouseholdProfile)}
                    watchlistIds={watchlistIds}
                    isLightTheme={isLight}
                    onOpenActions={handleOpenCardActions}
                    onPlay={(item) => void handleDirectPlay(item)}
                    onWatchTrailer={async (item, triggerEl) => {
                      if (item.trailerKey) {
                        setHeroTrailer({
                          videoKey: item.trailerKey,
                          title: item.title,
                          returnFocusEl: triggerEl,
                          item,
                        });
                        return;
                      }
                      try {
                        const d = await getCinestreamTitleDetail(item.id);
                        const best: CinestreamTrailerInfo | null =
                          d.trailer ?? pickBestTrailer(d.content.videos);
                        if (best) {
                          setHeroTrailer({
                            videoKey: best.key,
                            fallbackKeys: listTrailerKeys(d.content.videos),
                            title: item.title,
                            language: best.language,
                            returnFocusEl: triggerEl,
                            item,
                          });
                        }
                      } catch {
                        // ignore
                      }
                    }}
                    onDetails={handleSelectDetailItem}
                    onToggleWatchlist={(item) => void handleToggleWatchlist(item)}
                    onMoveLeftToSidebar={handleOpenSidebar}
                  />

                  {/* Continuar Assistindo */}
                  {filterItemsByKidsProfile(continueRailItems, activeHouseholdProfile).length > 0 && (
                    <MediaRail
                      id="continue-watching"
                      title="Continuar Assistindo"
                      subtitle="Retome exatamente de onde você parou"
                      items={filterItemsByKidsProfile(continueRailItems, activeHouseholdProfile)}
                      variant="continue"
                      watchlistIds={watchlistIds}
                      userBadges={userBadges}
                      compact={preferences.cardDensity === 'compact'}
                      isLightTheme={isLight}
                      onSelectItem={handleSelectContinueItem}
                      onFocusCard={handleFocusCard}
                      onOpenActions={handleOpenCardActions}
                    />
                  )}

                  {/* Minha Lista (Watchlist sincronizada do banco) */}
                  {watchlistItems.length > 0 &&
                    !shelves.some((s) => s.id === 'watchlist') && (
                      <MediaRail
                        id="watchlist-sync"
                        title="Minha Lista"
                        subtitle="Espelho sincronizado da sua Watchlist no Claquet"
                        items={filterItemsByKidsProfile(
                          watchlistItems.filter((w) =>
                            section === 'movies'
                              ? w.type === 'MOVIE'
                              : section === 'series'
                                ? w.type === 'SERIES'
                                : true,
                          ),
                          activeHouseholdProfile,
                        )}
                        watchlistIds={watchlistIds}
                        userBadges={userBadges}
                        compact={preferences.cardDensity === 'compact'}
                        isLightTheme={isLight}
                        onSelectItem={handleSelectDetailItem}
                        onOpenActions={handleOpenCardActions}
                        onFocusCard={handleFocusCard}
                      />
                    )}

                  {/* Porque você assistiu [Título] */}
                  {section === 'home' &&
                    continueRailItems.length > 0 &&
                    (() => {
                      const anchor = continueRailItems[0];
                      const catalogPool = [
                        ...shelves.reduce<CinestreamCatalogItem[]>((acc, s) => acc.concat(s.items), []),
                        ...smartDiscoveryItems,
                        ...trendsItems,
                        ...exploreItems,
                      ];
                      const anchorGenres =
                        anchor.genres && anchor.genres.length > 0
                          ? anchor.genres
                          : (catalogPool.find(
                              (c) =>
                                c.id === anchor.id ||
                                (anchor.tmdbId && c.tmdbId === anchor.tmdbId && c.type === anchor.type),
                            )?.genres ?? []);
                      const genreNames = new Set(anchorGenres.map((g) => g.name.toLowerCase()));
                      if (genreNames.size === 0) return null;
                      const relatedPool = shelves
                        .reduce<CinestreamCatalogItem[]>((acc, s) => acc.concat(s.items), [])
                        .filter(
                          (it, idx, arr) =>
                            it.id !== anchor.id &&
                            arr.findIndex((x) => x.id === it.id) === idx &&
                            (it.genres ?? []).some((g) => genreNames.has(g.name.toLowerCase())),
                        )
                        .slice(0, 14);
                      if (relatedPool.length < 3) return null;
                      return (
                        <MediaRail
                          id="because-you-watched"
                          title={`Porque você assistiu ${anchor.title}`}
                          subtitle="Sugestões no mesmo clima para continuar sua sessão"
                          items={relatedPool}
                          watchlistIds={watchlistIds}
                          userBadges={userBadges}
                          compact={preferences.cardDensity === 'compact'}
                          isLightTheme={isLight}
                          onSelectItem={handleSelectDetailItem}
                          onFocusCard={handleFocusCard}
                          onOpenActions={handleOpenCardActions}
                        />
                      );
                    })()}

                  {/* Trilhos do Catálogo */}
                  {shelves
                    .map((shelf) => {
                      const kidsFiltered = filterItemsByKidsProfile(
                        shelf.items,
                        activeHouseholdProfile,
                      );
                      if (homeGenreFilter === 'Todos') {
                        return kidsFiltered.length > 0 ? { ...shelf, items: kidsFiltered } : null;
                      }
                      const token = homeGenreFilter.toLowerCase();
                      const filtered = kidsFiltered.filter((it) =>
                        (it.genres ?? []).some((g) => g.name.toLowerCase().includes(token)),
                      );
                      return filtered.length > 0 ? { ...shelf, items: filtered } : null;
                    })
                    .filter((s): s is NonNullable<typeof s> => s !== null)
                    .map((shelf) => (
                    <MediaRail
                      key={shelf.id}
                      id={shelf.id}
                      title={shelf.title}
                      subtitle={shelf.subtitle}
                      items={shelf.items}
                      variant={shelf.id === 'top10' ? 'top10' : 'poster'}
                      watchlistIds={watchlistIds}
                      userBadges={userBadges}
                      compact={preferences.cardDensity === 'compact'}
                      isLightTheme={isLight}
                      onSelectItem={handleSelectDetailItem}
                      onLoadMore={handleLoadMoreCatalog}
                      onFocusCard={handleFocusCard}
                      onOpenActions={handleOpenCardActions}
                    />
                  ))}

                  {/* Descoberta SMART, Tendências, Calendário e Minhas Séries (10-foot UI) */}
                  {filterItemsByKidsProfile(smartDiscoveryItems, activeHouseholdProfile).length > 0 && section === 'home' && (
                    <MediaRail
                      id="smart-discovery"
                      title="Descoberta SMART"
                      subtitle="Curadoria personalizada do Claquet para você"
                      items={filterItemsByKidsProfile(smartDiscoveryItems, activeHouseholdProfile)}
                      watchlistIds={watchlistIds}
                      userBadges={userBadges}
                      compact={preferences.cardDensity === 'compact'}
                      isLightTheme={isLight}
                      onSelectItem={handleSelectDetailItem}
                      onFocusCard={handleFocusCard}
                      onOpenActions={handleOpenCardActions}
                    />
                  )}
                  {filterItemsByKidsProfile(trendsItems, activeHouseholdProfile).length > 0 && (
                    <MediaRail
                      id="trends-now"
                      title="Tendências Agora"
                      subtitle="Os títulos mais populares no Claquet"
                      items={filterItemsByKidsProfile(
                        trendsItems.filter((it) =>
                          section === 'movies'
                            ? it.type === 'MOVIE'
                            : section === 'series'
                              ? it.type === 'SERIES'
                              : true,
                        ),
                        activeHouseholdProfile,
                      )}
                      watchlistIds={watchlistIds}
                      userBadges={userBadges}
                      compact={preferences.cardDensity === 'compact'}
                      isLightTheme={isLight}
                      onSelectItem={handleSelectDetailItem}
                      onFocusCard={handleFocusCard}
                      onOpenActions={handleOpenCardActions}
                    />
                  )}
                  {filterItemsByKidsProfile(calendarItems, activeHouseholdProfile).length > 0 && (
                    <MediaRail
                      id="calendar-week"
                      title="Calendário da Semana"
                      subtitle="Novidades e episódios chegando esta semana"
                      items={filterItemsByKidsProfile(
                        calendarItems.filter((it) =>
                          section === 'movies'
                            ? it.type === 'MOVIE'
                            : section === 'series'
                              ? it.type === 'SERIES'
                              : true,
                        ),
                        activeHouseholdProfile,
                      )}
                      watchlistIds={watchlistIds}
                      userBadges={userBadges}
                      compact={preferences.cardDensity === 'compact'}
                      isLightTheme={isLight}
                      onSelectItem={handleSelectDetailItem}
                      onFocusCard={handleFocusCard}
                      onOpenActions={handleOpenCardActions}
                    />
                  )}
                  {mySeriesItems.length > 0 &&
                    (section === 'home' || section === 'series') && (
                      <MediaRail
                        id="my-series"
                        title="Minhas Séries"
                        subtitle="Séries que você acompanha no Claquet"
                        items={mySeriesItems}
                        watchlistIds={watchlistIds}
                        userBadges={userBadges}
                        compact={preferences.cardDensity === 'compact'}
                        isLightTheme={isLight}
                        onSelectItem={handleSelectDetailItem}
                        onFocusCard={handleFocusCard}
                        onOpenActions={handleOpenCardActions}
                      />
                    )}

                  {/* Em Alta nos Streamings */}
                  <section className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="text-base sm:text-lg md:text-xl font-extrabold tracking-tight">
                        Em Alta nos Streamings
                      </h2>
                      <div data-tv-nav-row="streaming-bar" className="flex overflow-x-auto pb-1">
                        {TV_STREAMING_SERVICES.map((svc) => {
                          const active = svc.catalogId === selectedStreamingId;
                          return (
                            <button
                              key={svc.catalogId}
                              type="button"
                              onFocus={() => {
                                if (streamingFocusTimerRef.current) {
                                  clearTimeout(streamingFocusTimerRef.current);
                                }
                                streamingFocusTimerRef.current = setTimeout(() => {
                                  setSelectedStreamingId(svc.catalogId);
                                }, 280);
                              }}
                              onClick={() => {
                                if (streamingFocusTimerRef.current) {
                                  clearTimeout(streamingFocusTimerRef.current);
                                }
                                setSelectedStreamingId(svc.catalogId);
                              }}
                              className={`mr-2 last:mr-0 inline-flex shrink-0 items-center rounded-xl border px-4 py-2 text-sm font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                                active
                                  ? 'border-[#0064FF] bg-[#0064FF] text-white'
                                  : isLight
                                    ? 'border-slate-300 bg-white text-slate-700'
                                    : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                              }`}
                            >
                              <img
                                src={svc.logoUrl}
                                alt={svc.name}
                                className="mr-2 h-4 w-4 rounded object-cover"
                              />
                              {svc.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {loadingStreaming ? (
                      <div className="flex items-center py-6 text-xs opacity-70">
                        <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#0064FF]" /> Carregando
                        catálogo do streaming...
                      </div>
                    ) : streamingError ? (
                      <div
                        data-tv-nav-row="streaming-error"
                        className={`flex items-center justify-between rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs font-semibold ${
                          isLight ? 'text-rose-700' : 'text-rose-200'
                        }`}
                      >
                        <span className="mr-3">{streamingError}</span>
                        <button
                          type="button"
                          onClick={() => void loadStreamingShelf(selectedStreamingId, section)}
                          className="shrink-0 rounded-lg bg-[#0064FF] px-3 py-1.5 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
                        >
                          Tentar novamente
                        </button>
                      </div>
                    ) : (
                      <MediaRail
                        id={`streaming-${selectedStreamingId}`}
                        title={
                          TV_STREAMING_SERVICES.find((s) => s.catalogId === selectedStreamingId)
                            ?.name ?? 'Catálogo do Streaming'
                        }
                        items={streamingItems}
                        watchlistIds={watchlistIds}
                        userBadges={userBadges}
                        compact={preferences.cardDensity === 'compact'}
                        isLightTheme={isLight}
                        onSelectItem={handleSelectDetailItem}
                        onOpenActions={handleOpenCardActions}
                        onFocusCard={handleFocusCard}
                      />
                    )}
                  </section>

                  {/* Explorar Todo o Catálogo (Scroll Infinito Vertical 7 Colunas) */}
                  {exploreItems.length > 0 && (
                    <section className="space-y-4">
                      <h2 className="text-base sm:text-lg md:text-xl font-extrabold tracking-tight">
                        Explorar Todo o Catálogo
                      </h2>
                      <div
                        data-tv-nav-row="explore-grid"
                        data-tv-nav-wrap="true"
                        className="flex flex-wrap"
                      >
                        {exploreItems.map((item, idx) => {
                          const badge = resolveUserBadge(userBadges, item);
                          return (
                            <div key={`explore-${item.id}-${idx}`} className="mr-3 mb-3 sm:mr-4 sm:mb-4">
                              <MediaCard
                                item={item}
                                inWatchlist={watchlistIds.has(item.id) || Boolean(badge?.inWishlist)}
                                userBadge={badge}
                                compact={preferences.cardDensity === 'compact'}
                                isLightTheme={isLight}
                                downloadBadge={quickDownloadStatusById[item.id] ?? null}
                                onSelect={handleSelectDetailItem}
                                onOpenActions={handleOpenCardActions}
                                onFocusCard={handleFocusCard}
                              />
                            </div>
                          );
                        })}
                        {loadingExploreMore &&
                          Array.from({ length: 7 }).map((_, sk) => (
                            <div
                              key={`exp-sk-${sk}`}
                              className="mr-3 mb-3 sm:mr-4 sm:mb-4 w-36 sm:w-44 md:w-48 shrink-0"
                            >
                              <div
                                className={`w-full h-0 animate-pulse rounded-xl ${
                                  isLight ? 'bg-slate-200' : 'bg-white/10'
                                }`}
                                style={{ paddingBottom: '150%' }}
                              />
                            </div>
                          ))}
                      </div>
                      <div ref={exploreSentinelRef} className="flex flex-col items-center py-4">
                        {exploreError && (
                          <div
                            data-tv-nav-row="explore-error"
                            className={`mb-3 flex items-center rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold ${
                              isLight ? 'text-rose-700' : 'text-rose-200'
                            }`}
                          >
                            <span className="mr-3">{exploreError}</span>
                            <button
                              type="button"
                              onClick={() => void loadExploreGrid(section, explorePage + 1, true)}
                              className="rounded-lg bg-[#0064FF] px-3 py-1.5 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
                            >
                              Tentar novamente
                            </button>
                          </div>
                        )}
                        {loadingExploreMore && (
                          <span className="inline-flex items-center text-xs opacity-75">
                            <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#0064FF]" />
                            Carregando mais títulos...
                          </span>
                        )}
                      </div>
                    </section>
                  )}
                </>
              )}
            </>
          )}

          {section === 'watchlist' && (
            <div className="space-y-6">
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight">Minha Lista</h1>
              {watchlistItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/15 p-10 text-center text-sm opacity-70">
                  <p>Sua Watchlist está vazia. Adicione filmes e séries para vê-los aqui e no Claquet.</p>
                  <div data-tv-nav-row="watchlist-empty-cta" className="mt-4 flex justify-center">
                    <button
                      type="button"
                      onClick={() => navigateToSection('home')}
                      className="touch-manipulation rounded-xl bg-[#0064FF] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#1d75ff] focus:outline-none focus:ring-2 focus:ring-white"
                    >
                      Explorar Catálogo
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-8">
                  {releasedWatchlistItems.length > 0 && (
                    <section className="space-y-3" aria-label="Já Lançados">
                      <div className="flex items-center">
                        <h2 className="mr-2.5 text-lg sm:text-xl font-extrabold tracking-tight">
                          Já Lançados
                        </h2>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            isLight ? 'bg-slate-200 text-slate-800' : 'bg-white/10'
                          }`}
                        >
                          {releasedWatchlistItems.length}
                        </span>
                      </div>
                      <div
                        data-tv-nav-row="watchlist-grid"
                        data-tv-nav-wrap="true"
                        className="flex flex-wrap"
                      >
                        {releasedWatchlistItems.map((item, idx) => {
                          const badge = resolveUserBadge(userBadges, item);
                          return (
                            <div key={`wl-${item.id}-${idx}`} className="mr-3 mb-3 sm:mr-4 sm:mb-4">
                              <MediaCard
                                item={item}
                                inWatchlist
                                userBadge={badge}
                                compact={preferences.cardDensity === 'compact'}
                                isLightTheme={isLight}
                                downloadBadge={quickDownloadStatusById[item.id] ?? null}
                                onSelect={handleSelectDetailItem}
                                onOpenActions={handleOpenCardActions}
                                onFocusCard={handleFocusCard}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {upcomingWatchlistItems.length > 0 && (
                    <section
                      className="space-y-3 rounded-2xl border border-indigo-500/35 bg-indigo-950/20 p-4 sm:p-5"
                      aria-label="Em Breve"
                    >
                      <div className="flex items-center">
                        <h2
                          className={`mr-2.5 text-lg sm:text-xl font-extrabold tracking-tight ${
                            isLight ? 'text-indigo-700' : 'text-indigo-300'
                          }`}
                        >
                          Em Breve
                        </h2>
                        <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-bold text-white">
                          {upcomingWatchlistItems.length}
                        </span>
                      </div>
                      <div
                        data-tv-nav-row="watchlist-upcoming-grid"
                        data-tv-nav-wrap="true"
                        className="flex flex-wrap"
                      >
                        {upcomingWatchlistItems.map((item, idx) => {
                          const badge = resolveUserBadge(userBadges, item);
                          return (
                            <div
                              key={`wl-upcoming-${item.id}-${idx}`}
                              className="mr-3 mb-3 sm:mr-4 sm:mb-4"
                            >
                              <MediaCard
                                item={item}
                                inWatchlist
                                userBadge={badge}
                                compact={preferences.cardDensity === 'compact'}
                                isLightTheme={isLight}
                                downloadBadge={quickDownloadStatusById[item.id] ?? null}
                                onSelect={handleSelectDetailItem}
                                onOpenActions={handleOpenCardActions}
                                onFocusCard={handleFocusCard}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          )}

          {section === 'search' && (
            <TVSearchView
              genres={genres}
              watchlistIds={watchlistIds}
              userBadges={userBadges}
              initialSuggestions={filterItemsByKidsProfile(
                suggestionItems,
                activeHouseholdProfile,
              )}
              preferences={preferences}
              onUpdatePreferences={handleUpdatePreferences}
              isLightTheme={isLight}
              onSelectItem={handleSelectDetailItem}
              onOpenActions={handleOpenCardActions}
              onMoveLeftToSidebar={handleOpenSidebar}
              registerLoadMore={(fn) => {
                searchLoadMoreRef.current = fn;
              }}
            />
          )}

          {section === 'profile' && (
            <TVProfileView
              userName={user?.displayName ?? user?.email}
              userEmail={user?.email}
              userAvatarUrl={user?.avatarUrl}
              watchlistItems={watchlistItems}
              continueItems={continueRailItems}
              onRemoveContinueItem={(item) => void handleRemoveContinueWatching(item)}
              onOpenActions={handleOpenCardActions}
              userBadges={userBadges}
              isLightTheme={isLight}
              subPage={profileSubPage}
              onSubPageChange={setProfileSubPage}
              onSelectItem={(item) => setDetailItem(item)}
              onSignOut={() => void logout()}
            />
          )}

          {section === 'settings' && (
            <TVSettingsView
              preferences={preferences}
              onUpdatePreferences={handleUpdatePreferences}
              onClearLocalCache={() => {
                clearApiResponseCache();
                if (typeof window !== 'undefined') {
                  window.localStorage.removeItem('cinematch:cinestream-progress-v1');
                  window.localStorage.removeItem('cinematch:cinestream-removed-progress-v1');
                  window.localStorage.removeItem('cinematch:cinestream-pending-deletes-v1');
                  window.localStorage.removeItem('claquet:tv:recent-searches:v1');
                }
                void loadContinueWatching();
              }}
              onUpdateAvailable={(info) => {
                if (!info.apkUrl || !info.sha256) return;
                setUpdateModalInfo({
                  platform: 'tv',
                  currentVersion: CLAQUET_APP_VERSION,
                  currentVersionCode: 0,
                  version: info.version,
                  versionCode: info.versionCode ?? 0,
                  apkUrl: info.apkUrl,
                  sha256: info.sha256,
                  mandatory: Boolean(info.mandatory),
                  changelog: info.notes ?? '',
                });
              }}
            />
          )}
        </div>
      </main>

      {/* Modal de Seleção de Perfil da Casa */}
      {profileModalOpen && householdProfiles.length > 0 && (
        <TVProfileSelectorModal
          profiles={householdProfiles}
          currentProfileId={activeHouseholdProfileId}
          isLightTheme={isLight}
          returnFocusEl={profileReturnFocusRef.current}
          onSelectProfile={(profile) => {
            setActiveHouseholdProfileIdState(profile.id);
            setActiveHouseholdProfileId(profile.id);
          }}
          onClose={() => setProfileModalOpen(false)}
        />
      )}

      {/* Modal de Detalhes do Título */}
      {detailItem && (
        <TVTitleDetailModal
          item={detailItem}
          inWatchlist={isItemInWatchlist(detailItem, watchlistItems, userBadges)}
          isLightTheme={isLight}
          preferences={preferences}
          savedProgress={
            continueWatching.find((cw) => cw.contentId === detailItem.id) ?? null
          }
          onClose={() => {
            setDetailItem(null);
            const fallbackEl = detailReturnFocusRef.current;
            detailReturnFocusRef.current = null;
            setTimeout(() => {
              if (fallbackEl && document.body.contains(fallbackEl)) {
                fallbackEl.focus({ preventScroll: true });
              } else if (lastFocusedCardRef.current && document.body.contains(lastFocusedCardRef.current)) {
                lastFocusedCardRef.current.focus({ preventScroll: true });
              }
            }, 30);
          }}
          onUserStateChange={handleUserBadgeUpdate}
          onWatchlistChange={(contentId, inList) => {
            if (inList) {
              setWatchlistItems((prev) =>
                prev.some((x) => x.id === contentId || isSameMediaIdentity(x, detailItem))
                  ? prev
                  : [detailItem, ...prev],
              );
            } else {
              setWatchlistItems((prev) =>
                prev.filter((x) => x.id !== contentId && !isSameMediaIdentity(x, detailItem)),
              );
            }
          }}
          onStartPlayback={(payload) => {
            const currentDetail = detailItem;
            if (detailReturnFocusRef.current && document.body.contains(detailReturnFocusRef.current)) {
              playerReturnFocusRef.current = detailReturnFocusRef.current;
            } else if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
              playerReturnFocusRef.current = document.activeElement;
            }
            if (
              activePlayerContentIdRef.current !== null &&
              activePlayerContentIdRef.current !== currentDetail.id
            ) {
              clearPrewarmedEpisodes();
            }
            setDetailItem(null);
            setPlayerState({
              contentId: currentDetail.id,
              type: currentDetail.type,
              title: payload.title,
              subtitle: payload.subtitle,
              posterPath: currentDetail.posterPath,
              backdropPath: currentDetail.backdropPath,
              sources: payload.sources,
              initialSourceIndex: payload.initialSourceIndex,
              initialPositionSeconds: payload.initialPositionSeconds ?? 0,
              seasons: payload.seasons,
              seasonNumber: payload.seasonNumber,
              episodeNumber: payload.episodeNumber,
              cast: payload.cast,
            });
          }}
        />
      )}

      {/* Player 10-Foot UI */}
      {playerState && (
        <TVPlayerOverlay
          key={`${playerState.contentId}-${playerState.seasonNumber ?? 0}-${playerState.episodeNumber ?? 0}`}
          title={playerState.title}
          subtitle={playerState.subtitle}
          sources={playerState.sources}
          initialSourceIndex={playerState.initialSourceIndex}
          initialPositionSeconds={playerState.initialPositionSeconds}
          seasons={playerState.seasons}
          currentSeasonNumber={playerState.seasonNumber}
          currentEpisodeNumber={playerState.episodeNumber}
          cast={playerState.cast}
          preferences={preferences}
          screensaverBackdrops={allBackdrops}
          onPrewarmNextEpisode={handlePrewarmNextEpisode}
          onSelectEpisode={(seasonNum, epNum) => {
            const prewarmKey = `${playerState.contentId}:S${seasonNum}:E${epNum}`;
            const prewarmed = getPrewarmedEpisode(prewarmKey);
            if (prewarmed && prewarmed.streams.length > 0) {
              const prewarmedSources = prewarmed.streams as unknown as CinestreamSource[];
              const { ptBrSources, nonPtBrSources, hasPtBrAudio } =
                partitionSourcesByPtBr(prewarmedSources);
              const preferOriginal =
                preferences.preferredAudioMode === 'legendado' ||
                preferences.preferredAudio === 'en';
              const orderedSources = preferOriginal
                ? [...nonPtBrSources, ...ptBrSources]
                : hasPtBrAudio
                  ? [...ptBrSources, ...nonPtBrSources]
                  : nonPtBrSources;
              if (orderedSources.length > 0) {
                setPlayerState((prev) =>
                  prev
                    ? {
                        ...prev,
                        subtitle: `Temporada ${seasonNum} · Episódio ${epNum}`,
                        sources: orderedSources,
                        initialSourceIndex: 0,
                        initialPositionSeconds: 0,
                        seasonNumber: seasonNum,
                        episodeNumber: epNum,
                      }
                    : null,
                );
                return;
              }
            }
            const targetItem: TVCatalogRailItem = {
              id: playerState.contentId,
              tmdbId: playerState.contentId,
              type: 'SERIES',
              title: playerState.title,
              originalTitle: playerState.title,
              overview: null,
              releaseYear: null,
              releaseDate: null,
              runtimeMinutes: null,
              posterPath: playerState.posterPath,
              backdropPath: playerState.backdropPath,
              tmdbRating: null,
              imdbRating: null,
              effectiveBrAge: null,
              genres: [],
              hasDirectPlayback: true,
              hasPtBrSubtitles: false,
              hasPtBrAudio: false,
              officialLinksCount: 0,
            };
            void handleDirectPlay(targetItem, seasonNum, epNum, 0);
          }}
          onProgress={(pos, dur) => {
            if (!user) return;
            const safeDur = Math.max(0, Math.round(dur));
            const safePos = Math.max(0, Math.round(pos));
            const nowIso = new Date().toISOString();
            const detected = detectPlaybackPlatform();
            const tvPlatform = detected === 'Claquet Web' ? 'Claquet TV+ (Web)' : detected;
            const baseEntry: Omit<CinestreamContinueWatchingEntry, 'completed'> = {
              userId: user.id,
              contentId: playerState.contentId,
              type: playerState.type,
              title: playerState.title,
              posterPath: playerState.posterPath,
              backdropPath: playerState.backdropPath,
              seasonNumber: playerState.seasonNumber ?? 0,
              episodeNumber: playerState.episodeNumber ?? 0,
              positionSeconds: safePos,
              durationSeconds: safeDur,
              updatedAt: nowIso,
              watchedAt: nowIso,
              platform: tvPlatform,
            };

            if (playerState.type === 'SERIES') {
              const epKey = `${user.id}:${playerState.contentId}:${playerState.seasonNumber ?? 0}:${playerState.episodeNumber ?? 0}`;
              const epFullKey = `${epKey}:full`;
              const episodeFinished = safeDur > 0 && safePos / safeDur >= 0.9;
              if (episodeFinished) {
                const nextEp = findNextEpisodeInSeasons(
                  playerState.seasons,
                  playerState.seasonNumber,
                  playerState.episodeNumber,
                );
                const lastEpFullyWatched =
                  !nextEp && safeDur > 0 && (safePos / safeDur >= 0.98 || safePos >= safeDur - 1);

                if (nextEp) {
                  if (completedEpisodeKeysRef.current.has(epKey)) {
                    return;
                  }
                  completedEpisodeKeysRef.current.add(epKey);
                } else if (lastEpFullyWatched) {
                  if (completedEpisodeKeysRef.current.has(epFullKey)) {
                    return;
                  }
                  completedEpisodeKeysRef.current.add(epFullKey);
                  completedEpisodeKeysRef.current.add(epKey);
                } else {
                  if (completedEpisodeKeysRef.current.has(epKey)) {
                    return;
                  }
                  completedEpisodeKeysRef.current.add(epKey);
                }

                const finishedEpisodeEntry: CinestreamContinueWatchingEntry = {
                  ...baseEntry,
                  completed: true,
                };
                savePlaybackProgress(finishedEpisodeEntry);
                const refreshAfterSync = () => {
                  void loadContinueWatching();
                  void loadUserBadges();
                };
                pendingProgressSyncRef.current = syncPlaybackProgressToServer(
                  finishedEpisodeEntry,
                ).then(refreshAfterSync, refreshAfterSync);

                if (nextEp) {
                  upsertLocalContinueWatching({
                    ...baseEntry,
                    seasonNumber: nextEp.seasonNumber,
                    episodeNumber: nextEp.episodeNumber,
                    positionSeconds: 0,
                    durationSeconds: 0,
                    completed: false,
                  });
                  handleUserBadgeUpdate(playerState.contentId, {
                    seriesStatus: 'IN_PROGRESS',
                    isWatched: false,
                  });
                  return;
                }

                if (lastEpFullyWatched) {
                  upsertLocalContinueWatching(finishedEpisodeEntry);
                  handleUserBadgeUpdate(playerState.contentId, {
                    seriesStatus: 'COMPLETED',
                    isWatched: true,
                  });
                } else {
                  upsertLocalContinueWatching({
                    ...baseEntry,
                    completed: false,
                  });
                }
                return;
              }

              if (safePos === 0 || (safeDur > 0 && safePos / safeDur < 0.5)) {
                completedEpisodeKeysRef.current.delete(epKey);
                completedEpisodeKeysRef.current.delete(epFullKey);
              }

              const inProgressEntry: CinestreamContinueWatchingEntry = {
                ...baseEntry,
                completed: false,
              };
              savePlaybackProgress(inProgressEntry);
              upsertLocalContinueWatching(inProgressEntry);
              pendingProgressSyncRef.current =
                syncPlaybackProgressToServer(inProgressEntry);
              return;
            }

            const completed = safeDur > 0 && safePos / safeDur >= 0.92;
            const entry: CinestreamContinueWatchingEntry = {
              ...baseEntry,
              completed,
            };
            savePlaybackProgress(entry);
            upsertLocalContinueWatching(entry);
            pendingProgressSyncRef.current = syncPlaybackProgressToServer(entry);
          }}
          onClose={() => {
            clearPrewarmedEpisodes();
            setPlayerState(null);
            const retPlayerEl = playerReturnFocusRef.current;
            playerReturnFocusRef.current = null;
            setTimeout(() => {
              if (retPlayerEl && document.body.contains(retPlayerEl)) {
                retPlayerEl.focus({ preventScroll: true });
              } else if (lastFocusedCardRef.current && document.body.contains(lastFocusedCardRef.current)) {
                lastFocusedCardRef.current.focus({ preventScroll: true });
              } else {
                focusFirstInTVMain('[data-tv-main="true"]');
              }
            }, 30);
            const pending = pendingProgressSyncRef.current;
            if (pending) {
              const reloadCw = () => {
                void loadContinueWatching();
              };
              void pending.then(reloadCw, reloadCw);
            } else {
              void loadContinueWatching();
            }
          }}
        />
      )}

      {/* Loading overlay ao abrir direto do Hero/Continuar Assistindo */}
      {loadingDirectPlay && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85">
          <div className="flex items-center rounded-2xl bg-[#0d1424] px-6 py-4 text-white shadow-2xl">
            <Loader2 className="mr-3 h-5 w-5 animate-spin text-[#0064FF]" />
            <span className="text-sm font-bold">Buscando fontes nos seus add-ons...</span>
          </div>
        </div>
      )}

      {/* Confirmação PT-BR -> Inglês para Play Direto */}
      {directEnglishModal.open && directEnglishModal.item && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Áudio em Português indisponível"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-amber-400/40 bg-[#0d1424] p-6 text-white shadow-2xl">
            <div className="flex items-center text-amber-400">
              <AlertTriangle className="mr-3 h-6 w-6 shrink-0" />
              <h3 className="text-lg font-extrabold">Áudio em Português (PT-BR) indisponível</h3>
            </div>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              Não foi encontrado áudio em Português (PT-BR) para{' '}
              <strong>{directEnglishModal.item.title}</strong>. Deseja buscar e reproduzir fontes com
              áudio em inglês?
            </p>
            <div data-tv-nav-row="direct-english-actions" className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setDirectEnglishModal({
                    open: false,
                    item: null,
                    nonPtSources: [],
                    seasons: [],
                    initialPositionSeconds: 0,
                  });
                  setTimeout(() => {
                    if (lastFocusedCardRef.current && document.body.contains(lastFocusedCardRef.current)) {
                      lastFocusedCardRef.current.focus({ preventScroll: true });
                    } else {
                      focusFirstInTVMain('[data-tv-main="true"]');
                    }
                  }, 30);
                }}
                className="mr-2.5 rounded-xl border border-white/35 bg-[#111827] px-4 py-3 text-sm sm:text-base font-bold text-white hover:bg-[#1e293b]"
              >
                Cancelar / Voltar
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => {
                  const modal = directEnglishModal;
                  if (!modal.item) return;
                  if (
                    activePlayerContentIdRef.current !== null &&
                    activePlayerContentIdRef.current !== modal.item.id
                  ) {
                    clearPrewarmedEpisodes();
                  }
                  setDirectEnglishModal({
                    open: false,
                    item: null,
                    nonPtSources: [],
                    seasons: [],
                    initialPositionSeconds: 0,
                  });
                  setPlayerState({
                    contentId: modal.item.id,
                    type: modal.item.type,
                    title: modal.item.title,
                    subtitle:
                      modal.item.type === 'SERIES' && modal.seasonNumber && modal.episodeNumber
                        ? `Temporada ${modal.seasonNumber} · Episódio ${modal.episodeNumber}`
                        : undefined,
                    posterPath: modal.item.posterPath,
                    backdropPath: modal.item.backdropPath,
                    sources: modal.nonPtSources,
                    initialSourceIndex: 0,
                    initialPositionSeconds: modal.initialPositionSeconds,
                    seasons: modal.seasons,
                    seasonNumber: modal.seasonNumber,
                    episodeNumber: modal.episodeNumber,
                    cast: modal.cast,
                  });
                }}
                className="rounded-xl bg-[#0064FF] px-4 py-3 text-sm sm:text-base font-bold text-white"
              >
                Buscar áudio em inglês
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Login Simplificado QR Code / 6 dígitos (Preservado) */}
      {pairModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Entrar na TV"
          data-tv-pair-dialog="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
        >
          <div className="relative w-full max-w-md rounded-3xl border border-white/15 bg-[#0d1424] p-6 text-center text-white shadow-2xl">
            <button
              id="tv-pair-close-btn"
              type="button"
              aria-label="Fechar login TV"
              onClick={() => {
                setPairModalOpen(false);
                setTimeout(() => focusFirstInTVMain('[data-tv-main="true"]'), 40);
              }}
              className="absolute right-4 top-4 rounded-full bg-white/10 p-2 focus:outline-none focus:ring-2 focus:ring-white"
            >
              <X className="h-4 w-4" />
            </button>
            <h2 className="text-xl font-black">Entrar na TV</h2>
            <div className="mt-4 flex items-center justify-center rounded-2xl bg-white/5 p-1">
              <button
                type="button"
                onClick={() => setPairMode('qr')}
                className={`mr-2 flex-1 rounded-xl px-3 py-2 text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-white ${
                  pairMode === 'qr' ? 'bg-[#0064FF] text-white' : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                QR Code
              </button>
              <button
                type="button"
                onClick={() => {
                  setPairMode('password');
                  setLoginError(null);
                }}
                className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-white ${
                  pairMode === 'password' ? 'bg-[#0064FF] text-white' : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                Usuário e Senha
              </button>
            </div>

            {pairMode === 'qr' ? (
              <>
                <p className="mt-3 text-xs text-slate-300">
                  Escaneie o QR Code ou acesse /tv/pair no celular e digite o código:
                </p>

                {pairStatus === 'loading' && (
                  <div className="py-10 flex justify-center">
                    <Loader2 className="h-8 w-8 animate-spin text-[#0064FF]" />
                  </div>
                )}

                {(pairStatus === 'waiting' || pairStatus === 'signing_in') && pairCode && (
                  <div className="my-5 space-y-4">
                    {pairUrl && (
                      <img
                        src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                          pairUrl,
                        )}`}
                        alt="QR Code Login TV"
                        referrerPolicy="no-referrer"
                        className="mx-auto h-44 w-44 rounded-2xl bg-white p-2"
                      />
                    )}
                    <div className="rounded-2xl border border-[#0064FF]/40 bg-[#0064FF]/15 py-3 text-3xl font-black tracking-[0.35em]">
                      {pairCode}
                    </div>
                    {pairStatus === 'signing_in' && (
                      <p className="text-xs font-bold text-emerald-400">Conectando sua conta...</p>
                    )}
                  </div>
                )}

                {pairStatus === 'error' && (
                  <div className="my-5 space-y-3">
                    <p className="text-sm text-rose-400">{pairError}</p>
                    <button
                      type="button"
                      onClick={() => void startTvPairing()}
                      className="inline-flex items-center rounded-xl bg-[#0064FF] px-4 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-white"
                    >
                      <RefreshCw className="mr-2 h-4 w-4" />
                      Gerar Novo Código
                    </button>
                  </div>
                )}
              </>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handlePasswordLogin();
                }}
                className="mt-4 space-y-3 text-left"
              >
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-300">
                    Usuário ou e-mail
                  </label>
                  <input
                    type="text"
                    value={loginIdentifier}
                    onChange={(e) => setLoginIdentifier(e.target.value)}
                    placeholder="seu_usuario ou email@exemplo.com"
                    className="w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#0064FF] focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-300">Senha</label>
                  <input
                    type="password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Sua senha"
                    className="w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#0064FF] focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
                  />
                </div>
                {loginError && <p className="text-xs font-semibold text-rose-400">{loginError}</p>}
                <button
                  type="submit"
                  disabled={loginLoading}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0064FF] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#1e75ff] focus:outline-none focus:ring-2 focus:ring-white disabled:opacity-60"
                >
                  {loginLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Entrando...
                    </>
                  ) : (
                    'Entrar'
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
      {heroTrailer && (
        <TVTrailerModal
          videoKey={heroTrailer.videoKey}
          fallbackKeys={heroTrailer.fallbackKeys}
          title={heroTrailer.title}
          language={heroTrailer.language}
          returnFocusEl={heroTrailer.returnFocusEl}
          onPlay={heroTrailer.item ? () => void handleDirectPlay(heroTrailer.item!) : undefined}
          onClose={() => setHeroTrailer(null)}
        />
      )}

      {/* Modal Retomada Exata (Continuar Assistindo) */}
      {resumePrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Continuar assistindo ${resumePrompt.item.title}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
        >
          <div
            ref={resumeDialogRef}
            className="w-full max-w-md rounded-3xl border border-white/15 bg-[#0d1424] p-6 text-white shadow-2xl space-y-4"
          >
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#3b82f6]">
                Continuar Assistindo
              </p>
              <h3 className="mt-1 text-xl font-black">{resumePrompt.item.title}</h3>
              {resumePrompt.item.type === 'SERIES' && resumePrompt.seasonNumber && resumePrompt.episodeNumber && (
                <p className="text-xs text-slate-300 mt-0.5">
                  Temporada {resumePrompt.seasonNumber} · Episódio {resumePrompt.episodeNumber}
                </p>
              )}
            </div>
            <div className="flex flex-col space-y-2.5">
              <button
                type="button"
                autoFocus
                onFocus={() => setResumeFocusIdx(0)}
                onMouseEnter={() => setResumeFocusIdx(0)}
                onClick={() => {
                  const target = resumePrompt;
                  setResumePrompt(null);
                  void handleDirectPlay(
                    target.item,
                    target.seasonNumber,
                    target.episodeNumber,
                    target.positionSeconds,
                  );
                }}
                className={`w-full rounded-xl bg-[#0064FF] px-5 py-3 text-sm sm:text-base font-bold text-white shadow-lg shadow-[#0064FF]/40 transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-white ${
                  resumeFocusIdx === 0 ? 'ring-2 ring-white' : ''
                }`}
              >
                Continuar de {formatTVDurationHms(resumePrompt.positionSeconds)}
              </button>
              <button
                type="button"
                onFocus={() => setResumeFocusIdx(1)}
                onMouseEnter={() => setResumeFocusIdx(1)}
                onClick={() => {
                  const target = resumePrompt;
                  setResumePrompt(null);
                  void handleDirectPlay(
                    target.item,
                    target.seasonNumber,
                    target.episodeNumber,
                    0,
                  );
                }}
                className={`w-full rounded-xl border border-white/35 bg-[#111827] px-5 py-3 text-sm sm:text-base font-bold text-white hover:bg-[#1e293b] transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                  resumeFocusIdx === 1 ? 'ring-2 ring-white bg-[#1e293b]' : ''
                }`}
              >
                Assistir do Início
              </button>
              <button
                type="button"
                onFocus={() => setResumeFocusIdx(2)}
                onMouseEnter={() => setResumeFocusIdx(2)}
                onClick={() => {
                  const target = resumePrompt;
                  setResumePrompt(null);
                  void handleRemoveContinueWatching(target.item);
                  const ret = target.returnFocusEl;
                  if (ret && document.body.contains(ret)) {
                    setTimeout(() => {
                      if (document.body.contains(ret)) ret.focus();
                    }, 20);
                  }
                }}
                className={`w-full rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-sm sm:text-base font-bold text-rose-300 hover:bg-rose-500/25 transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-rose-400 ${
                  resumeFocusIdx === 2 ? 'ring-2 ring-rose-400 bg-rose-500/25 text-white' : ''
                }`}
              >
                Remover de Continuar Assistindo
              </button>
              <button
                type="button"
                onFocus={() => setResumeFocusIdx(3)}
                onMouseEnter={() => setResumeFocusIdx(3)}
                onClick={() => {
                  const ret = resumePrompt.returnFocusEl;
                  setResumePrompt(null);
                  if (ret && document.body.contains(ret)) {
                    setTimeout(() => {
                      if (document.body.contains(ret)) ret.focus();
                    }, 20);
                  }
                }}
                className={`w-full rounded-xl border border-white/35 bg-[#111827] px-4 py-2.5 text-sm sm:text-base font-bold text-white hover:bg-[#1e293b] transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-white ${
                  resumeFocusIdx === 3 ? 'ring-2 ring-white bg-[#1e293b] text-white' : ''
                }`}
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TVUpdateModal (Android TV) */}
      {updateModalInfo && (
        <TVUpdateModal
          updateInfo={updateModalInfo}
          onClose={() => setUpdateModalInfo(null)}
        />
      )}
      {/* Modal de Ações Rápidas do Card (Long-press OK ou 3 pontinhos) */}
      {cardActionsState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Ações para ${cardActionsState.item.title}`}
          onClick={() => {
            const ret = cardActionsState.returnFocusEl;
            setCardActionsState(null);
            if (ret && document.body.contains(ret)) setTimeout(() => ret.focus(), 20);
          }}
          className="fixed inset-0 z-[82] flex items-center justify-center bg-black/80 p-4"
        >
          <div
            ref={cardActionsDialogRef}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#0d1424] p-5 text-white shadow-2xl space-y-2.5"
          >
            <div className="mb-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#3b82f6]">
                Ações Rápidas
              </p>
              <h3 className="truncate text-lg font-extrabold">{cardActionsState.item.title}</h3>
            </div>

            <button
              type="button"
              autoFocus
              onFocus={() => setCardActionsFocusIdx(0)}
              onMouseEnter={() => setCardActionsFocusIdx(0)}
              onClick={() => {
                const it = cardActionsState.item;
                setCardActionsState(null);
                setDetailItem(it);
              }}
              className={`w-full rounded-xl bg-[#0064FF] px-4 py-3 text-left text-sm sm:text-base font-bold text-white transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-white ${
                cardActionsFocusIdx === 0 ? 'ring-2 ring-white' : ''
              }`}
            >
              Assistir / Ver Ficha Completa
            </button>

            <button
              type="button"
              onFocus={() => setCardActionsFocusIdx(1)}
              onMouseEnter={() => setCardActionsFocusIdx(1)}
              onClick={() => {
                const it = cardActionsState.item;
                const ret = cardActionsState.returnFocusEl;
                setCardActionsState(null);
                void handleToggleWatchlist(it);
                if (ret && document.body.contains(ret)) {
                  setTimeout(() => {
                    if (document.body.contains(ret)) ret.focus({ preventScroll: true });
                  }, 20);
                }
              }}
              className={`w-full rounded-xl border border-white/35 bg-[#111827] px-4 py-3 text-left text-sm sm:text-base font-bold text-white hover:bg-[#1e293b] transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-white ${
                cardActionsFocusIdx === 1 ? 'ring-2 ring-white bg-[#1e293b]' : ''
              }`}
            >
              {isItemInWatchlist(cardActionsState.item, watchlistItems, userBadges)
                ? 'Remover da Watchlist'
                : 'Adicionar à Watchlist'}
            </button>

            <button
              type="button"
              onFocus={() => setCardActionsFocusIdx(2)}
              onMouseEnter={() => setCardActionsFocusIdx(2)}
              onClick={() => {
                const it = cardActionsState.item;
                setCardActionsState(null);
                setDetailItem(it);
              }}
              className={`w-full rounded-xl border border-white/35 bg-[#111827] px-4 py-3 text-left text-sm sm:text-base font-bold text-white hover:bg-[#1e293b] transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-white ${
                cardActionsFocusIdx === 2 ? 'ring-2 ring-white bg-[#1e293b]' : ''
              }`}
            >
              Avaliar (Baldes / Gostei / Não Gostei)
            </button>

            {offlineSupported && (
              <button
                type="button"
                onFocus={() => setCardActionsFocusIdx(3)}
                onMouseEnter={() => setCardActionsFocusIdx(3)}
                onClick={() => {
                  const it = cardActionsState.item;
                  const ret = cardActionsState.returnFocusEl;
                  setCardActionsState(null);
                  if (it.type === 'SERIES') {
                    setSeriesDownloadState({ item: it, returnFocusEl: ret });
                    return;
                  }
                  setQuickDownloadStatusById((prev) => ({ ...prev, [it.id]: 'downloading' }));
                  setQuickDownloadToast(`Baixando "${it.title}" em background...`);
                  if (ret && document.body.contains(ret)) {
                    setTimeout(() => {
                      if (document.body.contains(ret)) ret.focus({ preventScroll: true });
                    }, 20);
                  }
                  void startQuickMovieDownload({
                    contentId: it.id,
                    title: it.title,
                    posterPath: it.posterPath ?? null,
                  })
                    .then(() => {
                      setQuickDownloadStatusById((prev) => ({ ...prev, [it.id]: 'completed' }));
                      setQuickDownloadToast(`"${it.title}" adicionado aos downloads offline.`);
                    })
                    .catch(() => {
                      setQuickDownloadStatusById((prev) => {
                        const next = { ...prev };
                        delete next[it.id];
                        return next;
                      });
                      setQuickDownloadToast(`Falha ao iniciar download de "${it.title}".`);
                    });
                }}
                className={`w-full rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-3 text-left text-sm sm:text-base font-bold text-sky-300 hover:bg-sky-500/25 transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-sky-400 ${
                  cardActionsFocusIdx === 3 ? 'ring-2 ring-sky-400 bg-sky-500/30' : ''
                }`}
              >
                Baixar
              </button>
            )}

            {cardActionsState.isContinue && (
              <button
                type="button"
                onFocus={() => setCardActionsFocusIdx(offlineSupported ? 4 : 3)}
                onMouseEnter={() => setCardActionsFocusIdx(offlineSupported ? 4 : 3)}
                onClick={() => {
                  const it = cardActionsState.item;
                  const ret = cardActionsState.returnFocusEl;
                  setCardActionsState(null);
                  void handleRemoveContinueWatching(it);
                  setTimeout(() => {
                    if (ret && document.body.contains(ret)) {
                      ret.focus({ preventScroll: true });
                    } else {
                      focusFirstInTVMain('[data-tv-main="true"]');
                    }
                  }, 40);
                }}
                className={`w-full rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-left text-sm sm:text-base font-bold text-rose-300 hover:bg-rose-500/25 transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-rose-400 ${
                  cardActionsFocusIdx === (offlineSupported ? 4 : 3)
                    ? 'ring-2 ring-rose-400 bg-rose-500/30'
                    : ''
                }`}
              >
                Remover de Continuar Assistindo
              </button>
            )}

            <button
              type="button"
              onFocus={() =>
                setCardActionsFocusIdx(
                  3 + (offlineSupported ? 1 : 0) + (cardActionsState.isContinue ? 1 : 0),
                )
              }
              onMouseEnter={() =>
                setCardActionsFocusIdx(
                  3 + (offlineSupported ? 1 : 0) + (cardActionsState.isContinue ? 1 : 0),
                )
              }
              onClick={() => {
                const ret = cardActionsState.returnFocusEl;
                setCardActionsState(null);
                if (ret && document.body.contains(ret)) {
                  setTimeout(() => {
                    if (document.body.contains(ret)) ret.focus({ preventScroll: true });
                  }, 20);
                }
              }}
              className={`w-full rounded-xl border border-white/35 bg-[#111827] px-4 py-2.5 text-center text-sm sm:text-base font-bold text-white hover:bg-[#1e293b] transition-colors duration-75 focus:outline-none focus:ring-2 focus:ring-white ${
                cardActionsFocusIdx ===
                3 + (offlineSupported ? 1 : 0) + (cardActionsState.isContinue ? 1 : 0)
                  ? 'ring-2 ring-white bg-[#1e293b]'
                  : ''
              }`}
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {seriesDownloadState && (
        <TVSeriesDownloadModal
          item={seriesDownloadState.item}
          isLightTheme={isLight}
          returnFocusEl={seriesDownloadState.returnFocusEl}
          onClose={() => setSeriesDownloadState(null)}
          onDownloadStarted={(msg) => setQuickDownloadToast(msg)}
        />
      )}

      {quickDownloadToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-[95] rounded-xl border border-sky-400/40 bg-[#0d1424]/95 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xl"
        >
          {quickDownloadToast}
        </div>
      )}

      {/* Modal Claquet Sofá — Match Co-op na TV */}
      {sofaModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Claquet Sofá — Match Co-op na TV"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleBackAction();
          }}
          className="fixed inset-0 z-[84] flex items-center justify-center bg-black/85 p-4"
        >
          <div
            data-tv-sofa-modal="true"
            className={`w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl border p-6 shadow-2xl space-y-5 ${
              isLight
                ? 'border-slate-200 bg-white text-slate-900'
                : 'border-white/15 bg-[#0d1424] text-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="mr-3">
                <p className={`text-xs font-extrabold uppercase tracking-wider ${isLight ? 'text-rose-700' : 'text-rose-500'}`}>
                  Claquet Sofá · Match em Grupo
                </p>
                <h3 className="text-2xl font-black">Decidam juntos pelo celular</h3>
              </div>
              <button
                type="button"
                onClick={() => handleBackAction()}
                className={`rounded-xl border px-4 py-2.5 text-sm sm:text-base font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                  isLight
                    ? 'border-slate-300 bg-slate-100 text-slate-800'
                    : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                Fechar
              </button>
            </div>

            {sofaLoading ? (
              <div className="flex items-center justify-center py-10 text-sm font-semibold opacity-80">
                <Loader2 className="mr-3 h-5 w-5 animate-spin text-[#0064FF]" />
                Criando sala do Claquet Sofá...
              </div>
            ) : sofaError ? (
              <div className="space-y-4 py-4 text-center">
                <p className={`text-sm font-semibold ${isLight ? 'text-rose-700' : 'text-rose-400'}`}>{sofaError}</p>
                <button
                  type="button"
                  data-tv-modal-primary="true"
                  onClick={() => void openSofaModal()}
                  className="rounded-xl bg-[#0064FF] px-5 py-2.5 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
                >
                  Tentar novamente
                </button>
              </div>
            ) : sofaRoom ? (
              (() => {
                const matchedContent =
                  sofaRoom.activeRound?.chosenContent ??
                  sofaRoom.activeRound?.matches?.[0]?.content ??
                  null;
                const origin =
                  typeof window !== 'undefined' &&
                  window.location.protocol.startsWith('http') &&
                  !/localhost|127\.0\.0\.1/i.test(window.location.hostname)
                    ? window.location.origin
                    : 'https://cinematch-azure.vercel.app';
                const joinUrl = `${origin}/coop/${encodeURIComponent(sofaRoom.code)}`;
                const activeParticipants = sofaRoom.participants.filter((p) => !p.leftAt);
                return (
                  <div className="space-y-5">
                    {matchedContent ? (
                      <div
                        className={`flex flex-col sm:flex-row items-center rounded-2xl border p-4 ${
                          isLight
                            ? 'border-emerald-500/40 bg-emerald-50'
                            : 'border-emerald-400/40 bg-emerald-500/10'
                        }`}
                      >
                        {matchedContent.posterPath && (
                          <img
                            src={`https://image.tmdb.org/t/p/w342${matchedContent.posterPath}`}
                            alt={matchedContent.title}
                            className="mb-4 sm:mb-0 sm:mr-5 h-36 w-24 shrink-0 rounded-xl object-cover shadow-lg"
                          />
                        )}
                        <div className="flex-1 space-y-2 text-center sm:text-left">
                          <p className={`text-xs font-extrabold uppercase tracking-wider ${isLight ? 'text-emerald-700' : 'text-emerald-500'}`}>
                            Match encontrado no Sofá!
                          </p>
                          <h4 className="text-xl font-black">{matchedContent.title}</h4>
                          <div className="flex flex-wrap justify-center sm:justify-start pt-1">
                            <button
                              type="button"
                              data-tv-modal-primary="true"
                              onClick={() => {
                                const targetItem: TVCatalogRailItem = {
                                  id: matchedContent.id,
                                  tmdbId: matchedContent.tmdbId,
                                  type: matchedContent.type,
                                  title: matchedContent.title,
                                  originalTitle: matchedContent.originalTitle ?? matchedContent.title,
                                  overview: matchedContent.overview ?? null,
                                  releaseYear: matchedContent.releaseYear ?? null,
                                  releaseDate: null,
                                  runtimeMinutes: matchedContent.runtimeMinutes ?? null,
                                  posterPath: matchedContent.posterPath ?? null,
                                  backdropPath: matchedContent.backdropPath ?? null,
                                  tmdbRating: matchedContent.tmdbRating ?? null,
                                  imdbRating: null,
                                  effectiveBrAge: matchedContent.effectiveBrAge ?? null,
                                  genres: [],
                                  hasDirectPlayback: true,
                                  hasPtBrSubtitles: false,
                                  hasPtBrAudio: false,
                                  officialLinksCount: 0,
                                };
                                setSofaModalOpen(false);
                                void handleDirectPlay(targetItem);
                              }}
                              className="mr-2.5 mb-2 inline-flex items-center rounded-xl bg-[#0064FF] px-5 py-2.5 text-sm font-extrabold text-white shadow-lg focus:outline-none focus:ring-2 focus:ring-white"
                            >
                              <Play className="mr-2 h-4 w-4 fill-white" />
                              Assistir agora
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const targetItem: TVCatalogRailItem = {
                                  id: matchedContent.id,
                                  tmdbId: matchedContent.tmdbId,
                                  type: matchedContent.type,
                                  title: matchedContent.title,
                                  originalTitle: matchedContent.originalTitle ?? matchedContent.title,
                                  overview: matchedContent.overview ?? null,
                                  releaseYear: matchedContent.releaseYear ?? null,
                                  releaseDate: null,
                                  runtimeMinutes: matchedContent.runtimeMinutes ?? null,
                                  posterPath: matchedContent.posterPath ?? null,
                                  backdropPath: matchedContent.backdropPath ?? null,
                                  tmdbRating: matchedContent.tmdbRating ?? null,
                                  imdbRating: null,
                                  effectiveBrAge: matchedContent.effectiveBrAge ?? null,
                                  genres: [],
                                  hasDirectPlayback: true,
                                  hasPtBrSubtitles: false,
                                  hasPtBrAudio: false,
                                  officialLinksCount: 0,
                                };
                                setSofaModalOpen(false);
                                handleSelectDetailItem(targetItem);
                              }}
                              className={`mb-2 rounded-xl border px-4 py-2.5 text-sm sm:text-base font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                                isLight
                                  ? 'border-slate-300 bg-white text-slate-800'
                                  : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                              }`}
                            >
                              Ver Ficha
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center -mx-2.5">
                        <div className="w-full sm:w-[calc(50%-20px)] mx-2.5 mb-4 sm:mb-0 flex flex-col items-center space-y-3">
                          <img
                            src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                              joinUrl,
                            )}`}
                            alt={`QR Code Sala ${sofaRoom.code}`}
                            referrerPolicy="no-referrer"
                            className="h-44 w-44 rounded-2xl bg-white p-2 shadow-md"
                          />
                          <div className="w-full rounded-2xl border border-[#0064FF]/40 bg-[#0064FF]/15 py-2.5 text-center text-3xl font-black tracking-[0.35em]">
                            {sofaRoom.code}
                          </div>
                        </div>
                        <div className="w-full sm:w-[calc(50%-20px)] mx-2.5 space-y-3">
                          <p className="text-sm font-semibold opacity-85">
                            1. Escaneie o QR Code no celular ou acesse <strong>/coop</strong> e digite o código.
                          </p>
                          <p className="text-sm opacity-75">
                            2. Participantes no sofá:{' '}
                            <strong>{activeParticipants.length}</strong>{' '}
                            {activeParticipants.length > 0 &&
                              `(${activeParticipants
                                .map((p) => p.alias || p.displayName || 'Convidado')
                                .join(', ')})`}
                          </p>
                          <p className="text-xs opacity-65">
                            Status:{' '}
                            {sofaRoom.activeRound
                              ? `Rodada #${sofaRoom.activeRound.number} em andamento (${sofaRoom.activeRound.matchCount}/${sofaRoom.activeRound.targetMatches} matches)`
                              : 'Aguardando iniciar rodada'}
                          </p>
                          {!sofaRoom.activeRound && (
                            <button
                              type="button"
                              data-tv-modal-primary="true"
                              disabled={sofaStartingRound}
                              onClick={() => {
                                setSofaStartingRound(true);
                                const finishStart = () => setSofaStartingRound(false);
                                void startCoopRound(sofaRoom.code, { targetMatches: 1 })
                                  .then((updated) => setSofaRoom(updated))
                                  .catch(() =>
                                    setSofaError('Aguarde mais participantes ou tente iniciar novamente.'),
                                  )
                                  .then(finishStart, finishStart);
                              }}
                              className="w-full rounded-xl bg-[#0064FF] px-4 py-2.5 text-sm font-extrabold text-white focus:outline-none focus:ring-2 focus:ring-white disabled:opacity-60"
                            >
                              {sofaStartingRound ? 'Iniciando...' : 'Iniciar Rodada no Sofá'}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()
            ) : null}
          </div>
        </div>
      )}

      {/* Modal Escolha em 3 Toques — Humor & Tempo Agora */}
      {threeTapsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="O que ver agora? 3 Toques"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleBackAction();
          }}
          className="fixed inset-0 z-[84] flex items-center justify-center bg-black/85 p-4"
        >
          <div
            data-tv-three-taps-modal="true"
            className={`w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl border p-6 shadow-2xl space-y-5 ${
              isLight
                ? 'border-slate-200 bg-white text-slate-900'
                : 'border-white/15 bg-[#0d1424] text-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="mr-3">
                <p className={`text-xs font-extrabold uppercase tracking-wider ${isLight ? 'text-[#0050cc]' : 'text-[#3b82f6]'}`}>
                  Escolha em 3 Toques {threeTapsStep < 3 ? `· Passo ${threeTapsStep + 1} de 3` : '· Suas 3 Escolhas'}
                </p>
                <h3 className="text-2xl font-black">
                  {threeTapsStep === 0 && 'Quanto tempo você tem agora?'}
                  {threeTapsStep === 1 && 'Qual a vibe do momento?'}
                  {threeTapsStep === 2 && 'De onde escolher?'}
                  {threeTapsStep === 3 && 'Top 3 para assistir agora'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => handleBackAction()}
                className={`rounded-xl border px-4 py-2.5 text-sm sm:text-base font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                  isLight
                    ? 'border-slate-300 bg-slate-100 text-slate-800'
                    : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                Fechar
              </button>
            </div>

            {threeTapsStep === 0 && (
              <div className="flex flex-wrap -mx-1.5">
                {(
                  [
                    { id: 'short', label: '≤ 35 min', desc: 'Episódio rápido ou curta' },
                    { id: 'medium', label: '≤ 100 min', desc: 'Filme direto ao ponto' },
                    { id: 'any', label: 'Sem pressa', desc: 'Épico ou maratona' },
                  ] as const
                ).map((opt, idx) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-tv-modal-primary={idx === 0 ? 'true' : undefined}
                    onClick={() => {
                      setThreeTapsTime(opt.id);
                      setThreeTapsStep(1);
                    }}
                    className={`w-full sm:w-[calc(33.333%-12px)] mx-1.5 mb-3 flex flex-col items-start rounded-2xl border p-4 text-left transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                      isLight
                        ? 'border-slate-300 bg-slate-50 hover:bg-slate-100'
                        : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                    }`}
                  >
                    <Clock className="mb-2 h-5 w-5 text-[#0064FF]" />
                    <span className="text-base font-extrabold">{opt.label}</span>
                    <span className="mt-0.5 text-xs opacity-70">{opt.desc}</span>
                  </button>
                ))}
              </div>
            )}

            {threeTapsStep === 1 && (
              <div className="flex flex-wrap -mx-1.5">
                {(
                  [
                    { id: 'laugh', label: 'Rir leve', desc: 'Comédia & Animação' },
                    { id: 'tension', label: 'Tensão', desc: 'Ação & Suspense' },
                    { id: 'emotion', label: 'Emocionar', desc: 'Drama & Romance' },
                    { id: 'relax', label: 'Relax', desc: 'Aventura & Fantasia' },
                  ] as const
                ).map((opt, idx) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-tv-modal-primary={idx === 0 ? 'true' : undefined}
                    onClick={() => {
                      setThreeTapsVibe(opt.id);
                      setThreeTapsStep(2);
                    }}
                    className={`w-[calc(50%-12px)] sm:w-[calc(25%-12px)] mx-1.5 mb-3 flex flex-col items-start rounded-2xl border p-4 text-left transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                      isLight
                        ? 'border-slate-300 bg-slate-50 hover:bg-slate-100'
                        : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                    }`}
                  >
                    <span className="text-base font-extrabold">{opt.label}</span>
                    <span className="mt-0.5 text-xs opacity-70">{opt.desc}</span>
                  </button>
                ))}
              </div>
            )}

            {threeTapsStep === 2 && (
              <div className="flex flex-wrap -mx-1.5">
                <button
                  type="button"
                  data-tv-modal-primary="true"
                  onClick={() => {
                    setThreeTapsOrigin('watchlist');
                    setThreeTapsStep(3);
                  }}
                  className={`w-full sm:w-[calc(50%-12px)] mx-1.5 mb-3 flex flex-col items-start rounded-2xl border p-5 text-left transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    isLight
                      ? 'border-slate-300 bg-slate-50 hover:bg-slate-100'
                      : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                  }`}
                >
                  <span className="text-lg font-extrabold">Minha Watchlist</span>
                  <span className="mt-1 text-xs opacity-70">
                    {watchlistItems.length > 0
                      ? `${watchlistItems.length} títulos salvos para decidir rápido`
                      : 'Sem itens salvos (usará catálogo como fallback)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setThreeTapsOrigin('catalog');
                    setThreeTapsStep(3);
                  }}
                  className={`w-full sm:w-[calc(50%-12px)] mx-1.5 mb-3 flex flex-col items-start rounded-2xl border p-5 text-left transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    isLight
                      ? 'border-slate-300 bg-slate-50 hover:bg-slate-100'
                      : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                  }`}
                >
                  <span className="text-lg font-extrabold">Catálogo Completo</span>
                  <span className="mt-1 text-xs opacity-70">
                    Destaques, Tendências e Descoberta SMART
                  </span>
                </button>
              </div>
            )}

            {threeTapsStep === 3 && (
              <div className="space-y-4">
                {threeTapsResults.length === 0 ? (
                  <p className="py-4 text-sm opacity-75">
                    Nenhum título carregado ainda. Volte para a Home e tente novamente.
                  </p>
                ) : (
                  <div className="flex flex-wrap -mx-1.5">
                    {threeTapsResults.map((pick, idx) => (
                      <div
                        key={`3t-${pick.type}-${pick.id}`}
                        className={`w-full sm:w-[calc(33.333%-12px)] mx-1.5 mb-3 flex flex-col justify-between rounded-2xl border p-3 space-y-2.5 ${
                          isLight
                            ? 'border-slate-200 bg-slate-50'
                            : 'border-white/15 bg-white/5'
                        }`}
                      >
                        <div>
                          {pick.posterPath && (
                            <img
                              src={`https://image.tmdb.org/t/p/w342${pick.posterPath}`}
                              alt={pick.title}
                              className="mb-2 h-40 w-full rounded-xl object-cover"
                            />
                          )}
                          <p className="line-clamp-2 text-sm font-extrabold">{pick.title}</p>
                          <p className="text-xs opacity-65">
                            {pick.type === 'SERIES' ? 'Série' : 'Filme'}
                            {pick.releaseYear ? ` · ${pick.releaseYear}` : ''}
                          </p>
                        </div>
                        <div className="flex flex-col space-y-1.5">
                          <button
                            type="button"
                            data-tv-modal-primary={idx === 0 ? 'true' : undefined}
                            onClick={() => {
                              setThreeTapsOpen(false);
                              void handleDirectPlay(pick);
                            }}
                            className="w-full rounded-xl bg-[#0064FF] px-4 py-2.5 text-sm sm:text-base font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
                          >
                            Assistir
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setThreeTapsOpen(false);
                              handleSelectDetailItem(pick);
                            }}
                            className={`w-full rounded-xl border px-4 py-2.5 text-sm sm:text-base font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                              isLight
                                ? 'border-slate-300 bg-white text-slate-800'
                                : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                            }`}
                          >
                            Detalhes
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setThreeTapsStep(0)}
                    className={`rounded-xl border px-4 py-2.5 text-sm sm:text-base font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                      isLight
                        ? 'border-slate-300 bg-slate-100 text-slate-800'
                        : 'border-white/35 bg-[#111827] text-white hover:bg-[#1e293b]'
                    }`}
                  >
                    Refazer escolhas
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal de Confirmação ao Sair na Home */}
      {exitModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar saída do aplicativo"
          className="fixed inset-0 z-[85] flex items-center justify-center bg-black/80 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#0d1424] p-6 text-white shadow-2xl space-y-4">
            <h3 className="text-lg font-extrabold">Deseja fechar o Claquet TV+?</h3>
            <p className="text-sm text-slate-300">
              Você está na tela inicial. Confirme se deseja encerrar o aplicativo.
            </p>
            <div
              data-tv-nav-row="exit-modal-actions"
              className="flex justify-end"
            >
              <button
                ref={exitCancelBtnRef}
                type="button"
                autoFocus
                onClick={() => {
                  setExitModalOpen(false);
                  setTimeout(() => {
                    if (lastFocusedCardRef.current && document.body.contains(lastFocusedCardRef.current)) {
                      lastFocusedCardRef.current.focus({ preventScroll: true });
                    } else {
                      focusFirstInTVMain('[data-tv-main="true"]');
                    }
                  }, 30);
                }}
                className="mr-2.5 rounded-xl border border-white/25 bg-[#0064FF] px-5 py-2.5 text-sm sm:text-base font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
              >
                Continuar
              </button>
              <button
                type="button"
                onClick={() => {
                  setExitModalOpen(false);
                  const w = window as unknown as {
                    ClaquetNativeApp?: { exitApp?: () => void };
                    Capacitor?: { Plugins?: { App?: { exitApp?: () => void } } };
                  };
                  if (w.ClaquetNativeApp?.exitApp) {
                    w.ClaquetNativeApp.exitApp();
                  } else if (w.Capacitor?.Plugins?.App?.exitApp) {
                    w.Capacitor.Plugins.App.exitApp();
                  } else {
                    window.close();
                  }
                }}
                className="rounded-xl border border-rose-500/40 bg-rose-600 px-5 py-2.5 text-sm sm:text-base font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
              >
                Fechar App
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
