'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type HlsType from 'hls.js';
import type { MediaInfo as DashMediaInfo, MediaPlayerClass } from 'dashjs';
import {
  AlertTriangle,
  Captions,
  Cast,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Gauge,
  Info,
  Languages,
  Loader2,
  Lock,
  Maximize,
  Minimize,
  MonitorPlay,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Scan,
  SkipForward,
  SlidersHorizontal,
  Smartphone,
  Tv,
  Unlock,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import { isPtBrLanguage, normalizeStreamingLanguageCode } from '@claquet/shared';
import {
  cleanupMediaEngines,
  mountDashPlayback,
  mountHlsPlayback,
} from '@/lib/playback-engine';
import { CineStreamDlnaModal } from '@/components/cinestream/CineStreamDlnaModal';
import {
  SubtitleSettingsPanel,
  getSubtitleStyleObject,
} from '@/components/cinestream/SubtitleSettingsPanel';
import { Button } from '@/components/ui/Button';
import { useClaquetCast } from '@/context/ClaquetCastContext';
import { apiRequest, getApiBaseUrl, getTmdbPosterUrl, getTmdbProfileUrl } from '@/lib/api';
import { triggerSmartNextEpisodeDownload } from '@/lib/quick-download';
import {
  detectPlaybackPlatform,
  type CinestreamSource,
} from '@/lib/cinestream-api';
import { getCinePartyState, updateCinePartyState } from '@/lib/social-api';
import type { CastSeasonItem } from '@/lib/claquet-cast/types';
import {
  findNextAvailableSourceIndex,
  getAlternativeAudioSources,
  type InternalAudioTrackOption,
} from '@/lib/cinestream-player-utils';
import {
  DEFAULT_SUBTITLE_SETTINGS,
  getActiveSubtitleCues,
  loadSubtitleSettings,
  probeStreamSource,
  saveSubtitleSettings,
  type SubtitleCue,
  type SubtitleSettings,
} from '@/lib/cinestream-subtitle-settings';
import { loadSubtitleTrack } from '@/lib/subtitle-loader';
import {
  buildExternalWebPlayerUrl,
  clearSharedHlsRollingCache,
  detectPlayerPlatform,
  getEngineDisplayLabel,
  hasAndroidNativePlayerBridge,
  launchAndroidExternalPlayer,
  launchAndroidNativePlayer,
  type PlayerEngineId,
} from '@/lib/player-engine';
import {
  cancelNativePreDownload,
  evictNativePreDownload,
  isNativeDownloadPluginAvailable,
  isOfflineDownloadSupported,
  listOfflineDownloads,
  startNativePreDownload,
  startOfflineDownload,
  subscribeOfflineDownloadProgress,
  type OfflineDownloadItem,
} from '@/lib/native-downloads';

export interface CineStreamPlayerProps {
  title: string;
  subtitle?: string;
  contentId?: string;
  posterUrl?: string;
  mediaType?: 'movie' | 'series';
  seasonNumber?: number;
  episodeNumber?: number;
  sources: CinestreamSource[];
  audioNotice?: string;
  initialPositionSeconds?: number;
  expectedMedia?: {
    tmdbId?: number;
    type?: 'MOVIE' | 'SERIES';
    seasonNumber?: number;
    episodeNumber?: number;
  };
  castMeta?: {
    contentId?: number;
    mediaType?: 'MOVIE' | 'SERIES';
    posterUrl?: string;
    posterPath?: string | null;
    backdropPath?: string | null;
    seasonNumber?: number;
    episodeNumber?: number;
    seasons?: CastSeasonItem[];
  };
  allowIframeAutoComplete?: boolean;
  onProgress?: (
    positionSeconds: number,
    durationSeconds: number,
    meta?: { platform: string; watchedAt: string; force?: boolean },
  ) => void;
  onPlaybackComplete?: (
    durationSeconds: number,
    meta?: { platform: string; watchedAt: string },
  ) => void;
  onNextEpisode?: () => void;
  onPrewarmNextEpisode?: () => void;
  hasNextEpisode?: boolean;
  cast?: Array<{
    id?: number;
    name: string;
    character?: string | null;
    profilePath?: string | null;
  }>;
  onQuickRate?: (rating: number) => void;
  relatedTitles?: Array<{
    id: number;
    title: string;
    posterPath?: string | null;
    type?: string;
  }>;
  onSelectRelatedTitle?: (id: number) => void;
  cinePartyCode?: string | null;
}

type PlayerZoomMode = 'contain' | 'cover' | 'zoom110';
const PLAYER_ZOOM_STORAGE_KEY = 'claquet_player_zoom';
const PLAYER_ZOOM_ORDER: PlayerZoomMode[] = ['contain', 'cover', 'zoom110'];
const PLAYER_ZOOM_LABELS: Record<PlayerZoomMode, string> = {
  contain: 'Original',
  cover: 'Sem Tarjas',
  zoom110: 'Zoom 110%',
};

function isIosSafariLike(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iP(ad|hone|od)/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

interface NativeAudioTrackItem {
  language?: string;
  label?: string;
  enabled: boolean;
}

type VideoWithAudioTracks = HTMLVideoElement & {
  audioTracks?: {
    length: number;
    [index: number]: NativeAudioTrackItem;
  };
};

function formatClock(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function getSubtitleKey(code: string, format: string): string {
  return `${normalizeStreamingLanguageCode(code) || code.toLowerCase()}:${format}`;
}

function buildSubtitleTrackKeys(tracks: CinestreamSource['subtitleTracks']): string[] {
  const seen = new Map<string, number>();
  return tracks.map((sub) => {
    const base = getSubtitleKey(sub.code, sub.format);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}:${count}`;
  });
}

export function CineStreamPlayer({
  title,
  subtitle,
  contentId,
  posterUrl,
  mediaType,
  seasonNumber,
  episodeNumber,
  sources,
  audioNotice,
  initialPositionSeconds = 0,
  expectedMedia,
  castMeta,
  allowIframeAutoComplete = false,
  onProgress,
  onPlaybackComplete,
  onNextEpisode,
  onPrewarmNextEpisode,
  hasNextEpisode = false,
  cast,
  onQuickRate,
  relatedTitles,
  onSelectRelatedTitle,
  cinePartyCode = null,
}: CineStreamPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const hideControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const hlsRef = useRef<HlsType | null>(null);
  const dashRef = useRef<MediaPlayerClass | null>(null);
  const dashTracksRef = useRef<DashMediaInfo[]>([]);
  const failedSourcesRef = useRef<Set<number>>(new Set());
  const completedEmittedRef = useRef(false);
  const resumedOnceRef = useRef(false);
  const pendingResumeTimeRef = useRef<number | null>(null);
  const pendingSeekTargetRef = useRef<number | null>(
    initialPositionSeconds > 3 ? initialPositionSeconds : null,
  );
  const initialPositionRef = useRef(initialPositionSeconds);
  initialPositionRef.current = initialPositionSeconds;
  const pausedAtRef = useRef<number | null>(null);
  const longPauseRecoveryRef = useRef(false);
  const isChangingEpisodeRef = useRef(false);
  const [isChangingEpisode, setIsChangingEpisode] = useState(false);
  const suppressClickUntilRef = useRef<number>(0);
  const reconnectAttemptsRef = useRef<Record<number, number>>({});
  const [sourceReloadNonce, setSourceReloadNonce] = useState(0);
  const [isIosNativeFullscreen, setIsIosNativeFullscreen] = useState(false);

  const [activeSourceIndex, setActiveSourceIndex] = useState(0);
  const [failedSourceCount, setFailedSourceCount] = useState(0);
  const [brokenSourceIndices, setBrokenSourceIndices] = useState<Set<number>>(() => new Set());
  const [probingSources, setProbingSources] = useState(false);
  const [internalAudioTracks, setInternalAudioTracks] = useState<InternalAudioTrackOption[]>([]);
  const [selectedInternalAudioIndex, setSelectedInternalAudioIndex] = useState<number>(0);
  const [selectedDeclaredAudioKey, setSelectedDeclaredAudioKey] = useState<string>('');
  const [selectedSubtitleKey, setSelectedSubtitleKey] = useState<string>('off');
  const [convertedSubtitles, setConvertedSubtitles] = useState<Record<string, string>>({});
  const [parsedSubtitleCues, setParsedSubtitleCues] = useState<Record<string, SubtitleCue[]>>({});
  const [subtitleSettings, setSubtitleSettings] = useState<SubtitleSettings>(
    DEFAULT_SUBTITLE_SETTINGS,
  );
  const [subtitlePanelOpen, setSubtitlePanelOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [whatDidTheySayUntil, setWhatDidTheySayUntil] = useState<number | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [subtitleWarning, setSubtitleWarning] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(initialPositionSeconds);
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const [seekPreviewTime, setSeekPreviewTime] = useState<number | null>(null);
  const seekDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTimeUpdateProgressRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (seekDebounceRef.current) {
        clearTimeout(seekDebounceRef.current);
      }
    };
  }, []);

  const [nextEpCountdown, setNextEpCountdown] = useState<number | null>(null);

  const triggerNextEpisode = useCallback(() => {
    if (!hasNextEpisode || !onNextEpisode || isChangingEpisodeRef.current) return;
    isChangingEpisodeRef.current = true;
    setIsChangingEpisode(true);
    setNextEpCountdown(null);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    completedEmittedRef.current = false;
    pendingResumeTimeRef.current = null;
    pendingSeekTargetRef.current = null;
    resumedOnceRef.current = false;
    pausedAtRef.current = null;
    longPauseRecoveryRef.current = false;
    onNextEpisode();
  }, [hasNextEpisode, onNextEpisode]);

  useEffect(() => {
    if (nextEpCountdown === null || !hasNextEpisode || !onNextEpisode) return;
    if (nextEpCountdown <= 0) {
      triggerNextEpisode();
      return;
    }
    const timer = window.setTimeout(() => {
      setNextEpCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [nextEpCountdown, hasNextEpisode, onNextEpisode, triggerNextEpisode]);
  const [duration, setDuration] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isNativePip, setIsNativePip] = useState(false);
  const [screenLocked, setScreenLocked] = useState(false);
  const [tapSeekBadge, setTapSeekBadge] = useState<string | null>(null);
  const tapSeekTimerRef = useRef<number | null>(null);
  const [brightnessLevel, setBrightnessLevel] = useState(1);
  const lastBrightnessCallRef = useRef<number>(0);
  const [gestureHud, setGestureHud] = useState<string | null>(null);
  const [sleepTimerMode, setSleepTimerMode] = useState<'off' | '15' | '30' | '45' | '60' | 'episode'>('off');
  const [sleepRemainingSeconds, setSleepRemainingSeconds] = useState<number | null>(null);
  const [introDismissed, setIntroDismissed] = useState(false);
  const [introMarker, setIntroMarker] = useState<{ startSec: number; endSec: number } | null>(null);
  const [markingIntroEnd, setMarkingIntroEnd] = useState(false);
  const [sendingToTv, setSendingToTv] = useState(false);
  const smartNextTriggeredForRef = useRef<string | null>(null);
  const [xrayOpen, setXrayOpen] = useState(false);
  const [zoomMode, setZoomMode] = useState<PlayerZoomMode>('contain');
  const [postPlayVisible, setPostPlayVisible] = useState(false);
  const [postPlayRating, setPostPlayRating] = useState<number | null>(null);
  const [networkHealth, setNetworkHealth] = useState<'good' | 'buffering' | 'stalled'>('good');
  const reconnectTimerRef = useRef<number | null>(null);
  const lastTouchTapRef = useRef<{
    time: number;
    side: 'left' | 'right';
    x: number;
    y: number;
  } | null>(null);
  const lastKnownPosRef = useRef(0);
  const touchGestureRef = useRef<{
    startX: number;
    startY: number;
    side: 'left' | 'right' | null;
    startVal: number;
    active: boolean;
  } | null>(null);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      const MediaMeta = (window as unknown as { MediaMetadata?: new (init: MediaMetadataInit) => MediaMetadata }).MediaMetadata;
      if (MediaMeta) {
        navigator.mediaSession.metadata = new MediaMeta({
          title,
          artist: subtitle || 'Claquet',
        });
      }
      navigator.mediaSession.setActionHandler('play', () => void videoRef.current?.play());
      navigator.mediaSession.setActionHandler('pause', () => videoRef.current?.pause());
      navigator.mediaSession.setActionHandler('seekbackward', () => {
        if (videoRef.current) videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10);
      });
      navigator.mediaSession.setActionHandler('seekforward', () => {
        if (videoRef.current) videoRef.current.currentTime = videoRef.current.currentTime + 10;
      });
    } catch {
      // ignore unsupported mediaSession actions
    }
  }, [subtitle, title]);
  const [isLandscapeLocked, setIsLandscapeLocked] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [dlnaModalOpen, setDlnaModalOpen] = useState(false);
  const playerPlatform = useMemo(() => detectPlayerPlatform(), []);
  const isAndroidPlatform =
    playerPlatform === 'android-mobile' || playerPlatform === 'android-tv';
  const hasNativeAndroidBridge = isAndroidPlatform && hasAndroidNativePlayerBridge();
  const [activeEngine, setActiveEngine] = useState<PlayerEngineId>('html5');
  const [playerMenuOpen, setPlayerMenuOpen] = useState(false);
  const [playerToast, setPlayerToast] = useState<string | null>(null);
  const playerToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cinePartySyncingRef = useRef(false);
  const cinePartySyncResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCinePartyReactionRef = useRef<string | null>(null);
  const prewarmTriggeredForRef = useRef<string | null>(null);
  const [offlineSupported, setOfflineSupported] = useState(false);
  const [offlineDownload, setOfflineDownload] = useState<OfflineDownloadItem | null>(null);
  const { session: castSession } = useClaquetCast();

  const showPlayerToast = useCallback((message: string) => {
    setPlayerToast(message);
    if (playerToastTimerRef.current) clearTimeout(playerToastTimerRef.current);
    playerToastTimerRef.current = setTimeout(() => {
      playerToastTimerRef.current = null;
      setPlayerToast(null);
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (playerToastTimerRef.current) clearTimeout(playerToastTimerRef.current);
      if (cinePartySyncResetTimerRef.current) clearTimeout(cinePartySyncResetTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const code = cinePartyCode?.trim();
    if (!code) {
      lastCinePartyReactionRef.current = null;
      return;
    }

    let cancelled = false;

    const syncFromParty = async () => {
      if (cancelled || (typeof document !== 'undefined' && document.hidden)) return;
      try {
        const state = await getCinePartyState(code);
        if (cancelled || !state) return;

        const video = videoRef.current;
        if (video) {
          const needsPlaySync = state.isPlaying !== !video.paused;
          const drift = Math.abs((video.currentTime || 0) - state.positionSeconds);
          const needsSeekSync = Number.isFinite(state.positionSeconds) && drift > 2.5;

          if (needsPlaySync || needsSeekSync) {
            cinePartySyncingRef.current = true;
            if (cinePartySyncResetTimerRef.current) {
              clearTimeout(cinePartySyncResetTimerRef.current);
            }
            if (needsSeekSync) {
              video.currentTime = state.positionSeconds;
            }
            if (needsPlaySync) {
              if (state.isPlaying) {
                void video.play().catch(() => {});
              } else {
                video.pause();
              }
            }
            cinePartySyncResetTimerRef.current = setTimeout(() => {
              cinePartySyncingRef.current = false;
              cinePartySyncResetTimerRef.current = null;
            }, 100);
          }
        }

        if (state.lastReaction) {
          const reactionKey = `${state.lastReaction}|${state.updatedAt}`;
          if (lastCinePartyReactionRef.current !== reactionKey) {
            lastCinePartyReactionRef.current = reactionKey;
            showPlayerToast(`CineParty: ${state.lastReaction}`);
          }
        }
      } catch {
        // Silencioso em falhas transitórias de polling
      }
    };

    const intervalId = window.setInterval(() => {
      void syncFromParty();
    }, 2500);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        void syncFromParty();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [cinePartyCode, showPlayerToast]);

  const handleCopyCineParty = useCallback(async () => {
    const code = cinePartyCode?.trim();
    if (!code) return;
    const textToCopy = typeof window !== 'undefined' ? window.location.href : code;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
        showPlayerToast('Link da CineParty copiado!');
      } else {
        showPlayerToast(`Código CineParty: ${code}`);
      }
    } catch {
      showPlayerToast(`Código CineParty: ${code}`);
    }
  }, [cinePartyCode, showPlayerToast]);

  const handleSendCinePartyReaction = useCallback(
    (emoji: string) => {
      const code = cinePartyCode?.trim();
      if (!code) return;
      void updateCinePartyState(code, { lastReaction: emoji }).catch(() => {});
      showPlayerToast(`Reação enviada: ${emoji}`);
    },
    [cinePartyCode, showPlayerToast],
  );

  const activeSource = sources[activeSourceIndex] ?? null;

  const prewarmEpisodeKey = useMemo(
    () =>
      `${contentId ?? title}:${seasonNumber ?? expectedMedia?.seasonNumber ?? 0}:${episodeNumber ?? expectedMedia?.episodeNumber ?? 0}:${subtitle ?? ''}`,
    [
      contentId,
      title,
      seasonNumber,
      episodeNumber,
      expectedMedia?.seasonNumber,
      expectedMedia?.episodeNumber,
      subtitle,
    ],
  );

  // Check Android Mobile offline download support on mount
  useEffect(() => {
    let cancelled = false;
    void isOfflineDownloadSupported().then((supported) => {
      if (!cancelled) setOfflineSupported(supported);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Subscribe to offline download progress events
  useEffect(() => {
    if (!offlineSupported) return undefined;
    return subscribeOfflineDownloadProgress((item) => {
      setOfflineDownload((prev) => {
        if (
          (prev?.id && item.id === prev.id) ||
          (activeSource?.url && item.url === activeSource.url)
        ) {
          return item;
        }
        return prev;
      });
    });
  }, [offlineSupported, activeSource?.url]);

  // Reset/hydrate tracked offline download status when switching to a different stream URL
  useEffect(() => {
    if (!offlineSupported || !activeSource?.url) {
      setOfflineDownload(null);
      return undefined;
    }
    let cancelled = false;
    void listOfflineDownloads().then((items) => {
      if (cancelled) return;
      const match = items.find((item) => item.url === activeSource.url) ?? null;
      setOfflineDownload(match);
    });
    return () => {
      cancelled = true;
    };
  }, [offlineSupported, activeSource?.url]);

  // Automatic native pre-download for remote HTTP(S) streams on Android APK (Mobile & TV)
  useEffect(() => {
    if (
      !activeSource ||
      activeSource.format === 'IFRAME' ||
      !/^https?:\/\//i.test(activeSource.url) ||
      !isNativeDownloadPluginAvailable()
    ) {
      return undefined;
    }
    const sourceHeaders = (
      activeSource as CinestreamSource & { headers?: Record<string, string> }
    ).headers;
    void startNativePreDownload({
      url: activeSource.url,
      headers: sourceHeaders,
      contentId,
    });
    return undefined;
  }, [activeSource, contentId]);

  // Cancel any active native pre-download on unmount
  useEffect(() => {
    return () => {
      void cancelNativePreDownload();
    };
  }, []);

  const handleStartOfflineDownload = useCallback(async () => {
    if (!activeSource?.url || activeSource.format === 'IFRAME') return;
    const sourceHeaders = (
      activeSource as CinestreamSource & { headers?: Record<string, string> }
    ).headers;
    const item = await startOfflineDownload({
      contentId,
      title,
      subtitle,
      posterUrl,
      mediaType: mediaType === 'series' ? 'tv' : 'movie',
      season: seasonNumber,
      episode: episodeNumber,
      url: activeSource.url,
      headers: sourceHeaders,
      format: activeSource.format,
    });
    setOfflineDownload(item);
    if (item.status === 'failed') {
      showPlayerToast(item.error || 'Falha ao iniciar download offline.');
    } else {
      showPlayerToast('Download offline iniciado!');
    }
  }, [
    activeSource,
    contentId,
    title,
    subtitle,
    posterUrl,
    mediaType,
    seasonNumber,
    episodeNumber,
    showPlayerToast,
  ]);

  // Load persisted subtitle customization & zoom mode on mount
  useEffect(() => {
    setSubtitleSettings(loadSubtitleSettings());
    try {
      const savedZoom = window.localStorage.getItem(PLAYER_ZOOM_STORAGE_KEY);
      if (savedZoom === 'contain' || savedZoom === 'cover' || savedZoom === 'zoom110') {
        setZoomMode(savedZoom);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Notify native Android bridge of active playback for Android 12+ Auto-PiP
  useEffect(() => {
    const bridge = (
      window as unknown as {
        ClaquetNativeApp?: { setPlaybackActive?: (active: boolean) => void };
      }
    ).ClaquetNativeApp;
    bridge?.setPlaybackActive?.(playing);
    return () => {
      bridge?.setPlaybackActive?.(false);
    };
  }, [playing]);

  const handleCycleZoomMode = useCallback(() => {
    setZoomMode((prev) => {
      const nextIdx = (PLAYER_ZOOM_ORDER.indexOf(prev) + 1) % PLAYER_ZOOM_ORDER.length;
      const next = PLAYER_ZOOM_ORDER[nextIdx] ?? 'contain';
      try {
        window.localStorage.setItem(PLAYER_ZOOM_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const handleSubtitleSettingsChange = useCallback((next: SubtitleSettings) => {
    setSubtitleSettings(next);
    saveSubtitleSettings(next);
  }, []);

  const handleCyclePlaybackRate = useCallback(() => {
    const rates = [0.75, 1, 1.25, 1.5, 2];
    const nextIdx = (rates.indexOf(playbackRate) + 1) % rates.length;
    const nextRate = rates[nextIdx] ?? 1;
    setPlaybackRate(nextRate);
    if (videoRef.current) {
      videoRef.current.playbackRate = nextRate;
    }
  }, [playbackRate]);

  // Reset source & failure registry when source list changes (e.g. episode change)
  useEffect(() => {
    failedSourcesRef.current = new Set();
    reconnectAttemptsRef.current = {};
    setFailedSourceCount(0);
    setBrokenSourceIndices(new Set());
    setActiveSourceIndex(0);
    setPlayerError(null);
    setSubtitleWarning(null);
    setInternalAudioTracks([]);
    setSelectedInternalAudioIndex(0);
    setNextEpCountdown(null);
    setIntroDismissed(false);
    setPostPlayVisible(false);
    setPostPlayRating(null);
    setCurrentTime(0);
    setDuration(0);
    completedEmittedRef.current = false;
    resumedOnceRef.current = false;
    pendingResumeTimeRef.current = null;
    pendingSeekTargetRef.current =
      initialPositionRef.current > 3 ? initialPositionRef.current : null;
    pausedAtRef.current = null;
    longPauseRecoveryRef.current = false;
    if (sources.length === 0 || sources[0]?.format === 'IFRAME') {
      isChangingEpisodeRef.current = false;
      setIsChangingEpisode(false);
    }
  }, [sources]);

  // Background probe: starts playback immediately on source 0 and tests remaining sources in background,
  // removing broken ones from the selectable list so the user only switches between working sources.
  useEffect(() => {
    if (sources.length <= 1) {
      setProbingSources(false);
      return undefined;
    }

    const controller = new AbortController();
    let cancelled = false;
    setProbingSources(true);

    const indicesToProbe = sources.map((_, idx) => idx).filter((idx) => idx !== 0);
    const CONCURRENCY = 3;
    let cursor = 0;

    const runWorker = async () => {
      while (!cancelled && cursor < indicesToProbe.length) {
        const idx = indicesToProbe[cursor];
        cursor += 1;
        const src = sources[idx];
        if (!src) continue;
        const status = await probeStreamSource(src, controller.signal);
        if (cancelled) return;
        if (status === 'broken') {
          failedSourcesRef.current.add(idx);
          setBrokenSourceIndices((prev) => {
            if (prev.has(idx)) return prev;
            const next = new Set(prev);
            next.add(idx);
            return next;
          });
        }
      }
    };

    void Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, indicesToProbe.length) }, () => runWorker()),
    ).finally(() => {
      if (!cancelled) {
        setProbingSources(false);
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [sources]);

  // Default declared audio & subtitle metadata per active source
  useEffect(() => {
    setInternalAudioTracks([]);
    setSelectedInternalAudioIndex(0);
    setPlaying(false);

    if (!activeSource) {
      setSelectedDeclaredAudioKey('');
      setSelectedSubtitleKey('off');
      return;
    }

    const ptAudio =
      activeSource.audioTracks.find((a) => isPtBrLanguage(a.code, a.label) && a.isDubbed) ??
      activeSource.audioTracks.find((a) => isPtBrLanguage(a.code, a.label)) ??
      activeSource.audioTracks.find((a) => a.isDefault) ??
      activeSource.audioTracks[0];
    setSelectedDeclaredAudioKey(
      ptAudio
        ? `${normalizeStreamingLanguageCode(ptAudio.code, ptAudio.label) || ptAudio.code}:${ptAudio.isDubbed ? 'dub' : 'orig'}`
        : '',
    );

    const ptSub =
      activeSource.subtitleTracks.find((s) => isPtBrLanguage(s.code, s.label)) ??
      activeSource.subtitleTracks.find((s) => s.isDefault) ??
      activeSource.subtitleTracks[0];
    setSelectedSubtitleKey(ptSub ? getSubtitleKey(ptSub.code, ptSub.format) : 'off');
  }, [activeSource]);

  const selectableSources = useMemo(() => {
    return sources
      .map((src, index) => ({ src, index }))
      .filter(({ index }) => index === activeSourceIndex || !brokenSourceIndices.has(index));
  }, [sources, activeSourceIndex, brokenSourceIndices]);

  const alternativeAudioSources = useMemo(
    () =>
      getAlternativeAudioSources(sources, activeSourceIndex).filter(
        (alt) => !brokenSourceIndices.has(alt.sourceIndex),
      ),
    [sources, activeSourceIndex, brokenSourceIndices],
  );

  const activeDeclaredAudio = useMemo(() => {
    if (!activeSource) return null;
    return (
      activeSource.audioTracks.find(
        (a) =>
          `${normalizeStreamingLanguageCode(a.code, a.label) || a.code}:${a.isDubbed ? 'dub' : 'orig'}` ===
          selectedDeclaredAudioKey,
      ) ?? null
    );
  }, [activeSource, selectedDeclaredAudioKey]);

  const activeInternalAudio = useMemo(
    () => internalAudioTracks.find((t) => t.index === selectedInternalAudioIndex) ?? null,
    [internalAudioTracks, selectedInternalAudioIndex],
  );

  const emitProgressNow = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const pos = video.currentTime;
    const dur = Number.isFinite(video.duration) ? video.duration : 0;
    if (!Number.isFinite(pos) || pos <= 0) return;
    if (pendingSeekTargetRef.current !== null && pos < 3) return;
    lastTimeUpdateProgressRef.current = Date.now();
    onProgress?.(pos, dur, {
      platform: detectPlaybackPlatform(),
      watchedAt: new Date().toISOString(),
      force: true,
    });
  }, [onProgress]);

  useEffect(() => {
    const handleVisibility = () => {
      const video = videoRef.current;
      if (document.visibilityState === 'hidden') {
        if (video && Number.isFinite(video.currentTime) && video.currentTime > 3) {
          lastKnownPosRef.current = video.currentTime;
        }
        emitProgressNow();
      } else if (document.visibilityState === 'visible') {
        if (
          video &&
          Number.isFinite(video.currentTime) &&
          video.currentTime < 3 &&
          lastKnownPosRef.current > 3
        ) {
          try {
            video.currentTime = lastKnownPosRef.current;
          } catch {
            pendingSeekTargetRef.current = lastKnownPosRef.current;
          }
        }
      }
    };
    const handlePageExit = () => {
      emitProgressNow();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageExit);
    window.addEventListener('beforeunload', handlePageExit);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageExit);
      window.removeEventListener('beforeunload', handlePageExit);
    };
  }, [emitProgressNow]);

  const tryFallbackSource = useCallback(
    (reason: string) => {
      if (failedSourcesRef.current.has(activeSourceIndex)) {
        return;
      }
      const video = videoRef.current;
      const rawCur = video && Number.isFinite(video.currentTime) ? video.currentTime : currentTime;
      const cur =
        rawCur > 3
          ? rawCur
          : (pendingSeekTargetRef.current ?? pendingResumeTimeRef.current ?? rawCur);
      if (cur > 3) {
        pendingResumeTimeRef.current = cur;
        pendingSeekTargetRef.current = cur;
        emitProgressNow();
      }
      resumedOnceRef.current = false;

      failedSourcesRef.current.add(activeSourceIndex);
      setFailedSourceCount(failedSourcesRef.current.size);
      setBrokenSourceIndices((prev) => {
        if (prev.has(activeSourceIndex)) return prev;
        const next = new Set(prev);
        next.add(activeSourceIndex);
        return next;
      });

      const nextIdx = findNextAvailableSourceIndex(
        sources.length,
        activeSourceIndex,
        failedSourcesRef.current,
      );
      if (nextIdx !== null) {
        const nextSrc = sources[nextIdx];
        setPlayerError(
          `${reason} Alternando automaticamente para ${nextSrc.providerName} (${nextSrc.format})...`,
        );
        setActiveSourceIndex(nextIdx);
      } else {
        isChangingEpisodeRef.current = false;
        setIsChangingEpisode(false);
        setPlayerError(`${reason} Nenhuma outra fonte direta compatível disponível.`);
      }
    },
    [activeSourceIndex, sources, currentTime, emitProgressNow],
  );

  const handleMediaErrorOrReconnect = useCallback(
    (reason: string) => {
      if (failedSourcesRef.current.has(activeSourceIndex)) {
        return;
      }
      const video = videoRef.current;
      const rawCur = video && Number.isFinite(video.currentTime) ? video.currentTime : currentTime;
      const cur =
        rawCur > 3
          ? rawCur
          : (pendingSeekTargetRef.current ?? pendingResumeTimeRef.current ?? rawCur);
      const wasLongPause =
        longPauseRecoveryRef.current ||
        (pausedAtRef.current !== null && Date.now() - pausedAtRef.current > 60_000);
      if (wasLongPause) {
        pausedAtRef.current = null;
        longPauseRecoveryRef.current = false;
        if (cur > 3) {
          pendingResumeTimeRef.current = cur;
          pendingSeekTargetRef.current = cur;
        }
        resumedOnceRef.current = false;
        reconnectAttemptsRef.current[activeSourceIndex] = 0;
        emitProgressNow();
        setPlayerError('Reconectando transmissão após pausa prolongada...');
        if (reconnectTimerRef.current !== null) {
          window.clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
        setSourceReloadNonce((n) => n + 1);
        return;
      }
      const attempts = reconnectAttemptsRef.current[activeSourceIndex] ?? 0;
      if (attempts < 3 && cur > 5) {
        const nextAttempt = attempts + 1;
        reconnectAttemptsRef.current[activeSourceIndex] = nextAttempt;
        const delayMs = 1000 * Math.pow(2, attempts);
        pendingResumeTimeRef.current = cur;
        pendingSeekTargetRef.current = cur;
        resumedOnceRef.current = false;
        emitProgressNow();
        setPlayerError(
          `Conexão interrompida. Reconectando fonte (tentativa ${nextAttempt}/3)...`,
        );
        if (reconnectTimerRef.current !== null) {
          window.clearTimeout(reconnectTimerRef.current);
        }
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectTimerRef.current = null;
          setSourceReloadNonce((n) => n + 1);
        }, delayMs);
        return;
      }
      tryFallbackSource(reason);
    },
    [activeSourceIndex, currentTime, emitProgressNow, tryFallbackSource],
  );

  const handleMediaErrorOrReconnectRef = useRef(handleMediaErrorOrReconnect);
  handleMediaErrorOrReconnectRef.current = handleMediaErrorOrReconnect;

  const handleSelectSourceIndex = useCallback(
    (nextIdx: number) => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      const video = videoRef.current;
      const rawCur = video && Number.isFinite(video.currentTime) ? video.currentTime : currentTime;
      const cur =
        rawCur > 3
          ? rawCur
          : (pendingSeekTargetRef.current ?? pendingResumeTimeRef.current ?? rawCur);
      if (cur > 3) {
        pendingResumeTimeRef.current = cur;
        pendingSeekTargetRef.current = cur;
        emitProgressNow();
      }
      resumedOnceRef.current = false;
      reconnectAttemptsRef.current[nextIdx] = 0;
      failedSourcesRef.current.delete(nextIdx);
      setFailedSourceCount(failedSourcesRef.current.size);
      setBrokenSourceIndices((prev) => {
        if (!prev.has(nextIdx)) return prev;
        const next = new Set(prev);
        next.delete(nextIdx);
        return next;
      });
      setPlayerError(null);
      if (nextIdx === activeSourceIndex) {
        setSourceReloadNonce((n) => n + 1);
      } else {
        setActiveSourceIndex(nextIdx);
      }
    },
    [activeSourceIndex, currentTime, emitProgressNow],
  );

  // Configure playback engine per active source format (MP4, HLS via hls.js + native fallback, DASH via dash.js)
  useEffect(() => {
    const video = videoRef.current;

    const cleanupEngines = () => {
      cleanupMediaEngines(video, hlsRef, dashRef, dashTracksRef, true);
    };

    if (!activeSource || activeSource.format === 'IFRAME' || !video) {
      cleanupEngines();
      return undefined;
    }

    let cancelled = false;
    cleanupEngines();

    if (activeSource.format === 'MP4') {
      video.src = activeSource.url;
      return () => {
        cleanupEngines();
      };
    }

    const startPositionSeconds =
      pendingResumeTimeRef.current ??
      pendingSeekTargetRef.current ??
      (initialPositionRef.current > 3 ? initialPositionRef.current : undefined);

    if (activeSource.format === 'HLS') {
      void mountHlsPlayback({
        video,
        url: activeSource.url,
        hlsRef,
        isCancelled: () => cancelled,
        startPositionSeconds,
        onAudioTracks: setInternalAudioTracks,
        onSelectedAudioIndex: (idx) => {
          if (typeof idx === 'number') setSelectedInternalAudioIndex(idx);
        },
        onFatalError: (msg) => {
          cleanupEngines();
          handleMediaErrorOrReconnectRef.current(msg);
        },
      });

      return () => {
        cancelled = true;
        cleanupEngines();
      };
    }

    if (activeSource.format === 'DASH') {
      void mountDashPlayback({
        video,
        url: activeSource.url,
        dashRef,
        dashTracksRef,
        isCancelled: () => cancelled,
        startPositionSeconds,
        onAudioTracks: setInternalAudioTracks,
        onSelectedAudioIndex: (idx) => {
          if (typeof idx === 'number') setSelectedInternalAudioIndex(idx);
        },
        onFatalError: (msg) => {
          cleanupEngines();
          handleMediaErrorOrReconnectRef.current(msg);
        },
      });

      return () => {
        cancelled = true;
        cleanupEngines();
      };
    }

    return undefined;
  }, [activeSource, sourceReloadNonce]);

  const subtitleTrackKeys = useMemo(
    () => (activeSource ? buildSubtitleTrackKeys(activeSource.subtitleTracks) : []),
    [activeSource],
  );

  // Fetch & normalize external SRT/VTT subtitles (direct first, proxy fallback for CORS/extensionless URLs) into same-origin WebVTT Blob URLs
  useEffect(() => {
    setSubtitleWarning(null);
    const createdBlobUrls: string[] = [];

    if (!activeSource) {
      setConvertedSubtitles({});
      setParsedSubtitleCues({});
      return undefined;
    }

    const keys = buildSubtitleTrackKeys(activeSource.subtitleTracks);
    const externalSubs = activeSource.subtitleTracks
      .map((sub, idx) => ({ sub, key: keys[idx] }))
      .filter(({ sub }) => (sub.format === 'srt' || sub.format === 'vtt') && Boolean(sub.url));
    if (externalSubs.length === 0) {
      setConvertedSubtitles({});
      setParsedSubtitleCues({});
      return undefined;
    }

    const controller = new AbortController();
    let cancelled = false;

    void (async () => {
      const nextMap: Record<string, string> = {};
      const nextCues: Record<string, SubtitleCue[]> = {};
      let hadError = false;

      const apiBaseUrl = getApiBaseUrl();

      await Promise.all(
        externalSubs.map(async ({ sub, key }) => {
          if (!sub.url) return;
          try {
            const loaded = await loadSubtitleTrack(sub.url, apiBaseUrl, controller.signal, {
              fallbackProxyOnError: true,
            });
            if (cancelled) {
              if (loaded.blobUrl) URL.revokeObjectURL(loaded.blobUrl);
              return;
            }
            if (loaded.blobUrl) {
              createdBlobUrls.push(loaded.blobUrl);
              nextMap[key] = loaded.blobUrl;
            }
            if (loaded.cues.length > 0) {
              nextCues[key] = loaded.cues;
            }
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') return;
            if (sub.format === 'srt' || sub.url.includes('/subtitles/proxy')) {
              hadError = true;
            }
          }
        }),
      );

      if (!cancelled) {
        setConvertedSubtitles(nextMap);
        setParsedSubtitleCues(nextCues);
        if (hadError) {
          setSubtitleWarning(
            'Não foi possível converter uma ou mais legendas SRT externas no momento.',
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      for (const blobUrl of createdBlobUrls) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [activeSource]);

  const resolvedTracks = useMemo(() => {
    if (!activeSource) return [];
    return activeSource.subtitleTracks
      .map((sub, idx) => {
        const key = subtitleTrackKeys[idx] ?? getSubtitleKey(sub.code, sub.format);
        if (convertedSubtitles[key]) {
          return { ...sub, key, resolvedUrl: convertedSubtitles[key] };
        }
        if (sub.format === 'vtt' && sub.url) {
          return { ...sub, key, resolvedUrl: sub.url };
        }
        return null;
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [activeSource, subtitleTrackKeys, convertedSubtitles]);

  const activeParsedCues = useMemo(
    () => (selectedSubtitleKey !== 'off' ? parsedSubtitleCues[selectedSubtitleKey] ?? [] : []),
    [parsedSubtitleCues, selectedSubtitleKey],
  );

  const visibleSubtitleLines = useMemo(
    () => getActiveSubtitleCues(activeParsedCues, currentTime, subtitleSettings.delaySeconds),
    [activeParsedCues, currentTime, subtitleSettings.delaySeconds],
  );

  const hasCustomSubtitleOverlay = selectedSubtitleKey !== 'off' && activeParsedCues.length > 0;

  const subtitleOptions = useMemo(() => {
    if (!activeSource) return [];
    return activeSource.subtitleTracks
      .map((sub, idx) => ({
        key: subtitleTrackKeys[idx] ?? getSubtitleKey(sub.code, sub.format),
        label: sub.label,
        code: sub.code,
        format: sub.format,
      }))
      .filter((item) => item.format === 'vtt' || item.format === 'srt')
      .map(({ key, label, code }) => ({ key, label, code }));
  }, [activeSource, subtitleTrackKeys]);

  const secondarySubtitleKey = useMemo(() => {
    const pref = subtitleSettings.secondarySubtitleLanguage;
    if (!pref || pref === 'off' || pref === selectedSubtitleKey) return 'off';
    if (parsedSubtitleCues[pref]) return pref;
    const match = subtitleOptions.find((o) => o.key === pref || o.code === pref);
    if (match && match.key !== selectedSubtitleKey) return match.key;
    return 'off';
  }, [subtitleSettings.secondarySubtitleLanguage, selectedSubtitleKey, parsedSubtitleCues, subtitleOptions]);

  const secondaryParsedCues = useMemo(
    () => (secondarySubtitleKey !== 'off' ? parsedSubtitleCues[secondarySubtitleKey] ?? [] : []),
    [parsedSubtitleCues, secondarySubtitleKey],
  );

  const visibleSecondarySubtitleLines = useMemo(
    () => getActiveSubtitleCues(secondaryParsedCues, currentTime, subtitleSettings.delaySeconds),
    [secondaryParsedCues, currentTime, subtitleSettings.delaySeconds],
  );

  const hasSecondarySubtitleOverlay =
    secondarySubtitleKey !== 'off' && secondaryParsedCues.length > 0;

  const estimatedEndTime = useMemo(() => {
    if (!Number.isFinite(duration) || duration <= 0) return null;
    const activeTime = seekPreviewTime ?? currentTime;
    const rate = playbackRate > 0 ? playbackRate : 1;
    const remainingSeconds = Math.max(0, duration - activeTime) / rate;
    const endDate = new Date(Date.now() + remainingSeconds * 1000);
    const hh = String(endDate.getHours()).padStart(2, '0');
    const mm = String(endDate.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }, [duration, seekPreviewTime, currentTime, playbackRate]);

  useEffect(() => {
    if (whatDidTheySayUntil === null) return;
    if (currentTime >= whatDidTheySayUntil) {
      setSelectedSubtitleKey('off');
      setWhatDidTheySayUntil(null);
    }
  }, [currentTime, whatDidTheySayUntil]);

  const syncTextTracks = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.textTracks) return;
    const selectedIdx = resolvedTracks.findIndex((t) => t.key === selectedSubtitleKey);

    for (let i = 0; i < video.textTracks.length; i += 1) {
      const track = video.textTracks[i];
      if (selectedSubtitleKey !== 'off' && selectedIdx >= 0 && i === selectedIdx) {
        // Quando o overlay customizado está ativo (suporta atraso, cor, tamanho, fonte), ocultamos o cue nativo para evitar legenda duplicada
        // Em fullscreen nativo do iOS (webkitbeginfullscreen), o overlay HTML não aparece, então forçamos track.mode = 'showing'.
        track.mode = hasCustomSubtitleOverlay && !isIosNativeFullscreen ? 'hidden' : 'showing';
      } else {
        track.mode = 'disabled';
      }
    }
  }, [selectedSubtitleKey, resolvedTracks, hasCustomSubtitleOverlay, isIosNativeFullscreen]);

  const activeSubtitleHttpUrl = useMemo(() => {
    if (!activeSource) return undefined;
    const keys = buildSubtitleTrackKeys(activeSource.subtitleTracks);
    const chosenIdx =
      selectedSubtitleKey !== 'off'
        ? keys.findIndex((k) => k === selectedSubtitleKey)
        : activeSource.subtitleTracks.findIndex((s) => s.isDefault && Boolean(s.url));
    const candidate =
      (chosenIdx >= 0 ? activeSource.subtitleTracks[chosenIdx]?.url : undefined) ??
      activeSource.subtitleTracks.find((s) => Boolean(s.url))?.url;
    if (!candidate || candidate.startsWith('blob:')) return undefined;
    if (/^https?:\/\//i.test(candidate)) return candidate;
    if (typeof window !== 'undefined' && candidate.startsWith('/')) {
      try {
        return new URL(candidate, window.location.origin).toString();
      } catch {
        return undefined;
      }
    }
    return undefined;
  }, [activeSource, selectedSubtitleKey]);

  // Sync WebVTT <track> visibility inside the video element
  useEffect(() => {
    syncTextTracks();
  }, [syncTextTracks, activeSource]);

  // iOS native fullscreen subtitle visibility (webkitbeginfullscreen / webkitendfullscreen)
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;
    const handleBeginFs = () => setIsIosNativeFullscreen(true);
    const handleEndFs = () => setIsIosNativeFullscreen(false);
    video.addEventListener('webkitbeginfullscreen', handleBeginFs);
    video.addEventListener('webkitendfullscreen', handleEndFs);
    return () => {
      video.removeEventListener('webkitbeginfullscreen', handleBeginFs);
      video.removeEventListener('webkitendfullscreen', handleEndFs);
    };
  }, [activeSource]);

  const restorePlaybackPosition = useCallback(
    (video: HTMLVideoElement) => {
      const target =
        pendingSeekTargetRef.current ??
        (pendingResumeTimeRef.current !== null && pendingResumeTimeRef.current > 3
          ? pendingResumeTimeRef.current
          : !resumedOnceRef.current && initialPositionSeconds > 3
            ? initialPositionSeconds
            : null);

      if (target === null || !Number.isFinite(target) || target <= 3) {
        return;
      }

      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      if (dur > 0 && target >= dur - 5) {
        pendingSeekTargetRef.current = null;
        pendingResumeTimeRef.current = null;
        resumedOnceRef.current = true;
        return;
      }

      if (Number.isFinite(video.currentTime) && Math.abs(video.currentTime - target) <= 8) {
        pendingSeekTargetRef.current = null;
        pendingResumeTimeRef.current = null;
        resumedOnceRef.current = true;
        setCurrentTime(video.currentTime);
        return;
      }

      pendingSeekTargetRef.current = target;
      try {
        video.currentTime = target;
      } catch {
        return;
      }

      if (Number.isFinite(video.currentTime) && Math.abs(video.currentTime - target) <= 8) {
        pendingSeekTargetRef.current = null;
        pendingResumeTimeRef.current = null;
        resumedOnceRef.current = true;
        setCurrentTime(video.currentTime);
      }
    },
    [initialPositionSeconds],
  );

  useEffect(() => {
    if (
      initialPositionSeconds > 3 &&
      !resumedOnceRef.current &&
      pendingSeekTargetRef.current === null &&
      pendingResumeTimeRef.current === null
    ) {
      const video = videoRef.current;
      const cur = video?.currentTime ?? 0;
      if (!Number.isFinite(cur) || cur <= 3) {
        pendingSeekTargetRef.current = initialPositionSeconds;
        if (video && video.readyState >= 1) {
          restorePlaybackPosition(video);
        }
      }
    }
  }, [initialPositionSeconds, restorePlaybackPosition]);

  const handleAudioSelectionChange = useCallback(
    (rawValue: string) => {
      if (rawValue.startsWith('internal:')) {
        const idx = Number(rawValue.slice('internal:'.length));
        if (!Number.isFinite(idx)) return;
        const target = internalAudioTracks.find((t) => t.index === idx);
        if (!target) return;

        if (target.engine === 'hls' && hlsRef.current) {
          hlsRef.current.audioTrack = idx;
          setSelectedInternalAudioIndex(idx);
        } else if (target.engine === 'dash' && dashRef.current) {
          const dashTrack = dashTracksRef.current[idx];
          if (dashTrack) {
            dashRef.current.setCurrentTrack?.(dashTrack);
            setSelectedInternalAudioIndex(idx);
          }
        } else if (target.engine === 'native' && videoRef.current) {
          const nativeTracks = (videoRef.current as VideoWithAudioTracks).audioTracks;
          if (nativeTracks) {
            for (let i = 0; i < nativeTracks.length; i += 1) {
              nativeTracks[i].enabled = i === idx;
            }
            setSelectedInternalAudioIndex(idx);
          }
        }
        return;
      }

      if (rawValue.startsWith('source:')) {
        const nextSourceIdx = Number(rawValue.slice('source:'.length));
        if (Number.isFinite(nextSourceIdx) && sources[nextSourceIdx]) {
          handleSelectSourceIndex(nextSourceIdx);
        }
        return;
      }

      setSelectedDeclaredAudioKey(rawValue);
    },
    [internalAudioTracks, sources, handleSelectSourceIndex],
  );

  const audioSelectValue = useMemo(() => {
    if (internalAudioTracks.length > 0) {
      return `internal:${selectedInternalAudioIndex}`;
    }
    if (selectedDeclaredAudioKey) {
      return selectedDeclaredAudioKey;
    }
    return '';
  }, [internalAudioTracks.length, selectedInternalAudioIndex, selectedDeclaredAudioKey]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setPlayerError('Não foi possível iniciar a reprodução nesta fonte.');
      });
    } else {
      video.pause();
    }
  }, []);

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const video = videoRef.current;
      if (!video) return;
      pendingSeekTargetRef.current = null;
      pendingResumeTimeRef.current = null;
      resumedOnceRef.current = true;
      const maxTime = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
      const next = Math.max(0, Math.min(maxTime, video.currentTime + deltaSeconds));
      video.currentTime = next;
      setCurrentTime(next);

      if (
        deltaSeconds <= -10 &&
        subtitleSettings.whatDidTheySayEnabled &&
        selectedSubtitleKey === 'off' &&
        activeSource
      ) {
        const ptIdx = activeSource.subtitleTracks.findIndex(
          (t) =>
            (t.format === 'vtt' || t.format === 'srt') &&
            (isPtBrLanguage(t.code) ||
              isPtBrLanguage(t.label) ||
              normalizeStreamingLanguageCode(t.code) === 'pt'),
        );
        if (ptIdx >= 0) {
          const track = activeSource.subtitleTracks[ptIdx];
          const key = subtitleTrackKeys[ptIdx] ?? getSubtitleKey(track.code, track.format);
          setSelectedSubtitleKey(key);
          setWhatDidTheySayUntil(next + 15);
        }
      }
    },
    [
      subtitleSettings.whatDidTheySayEnabled,
      selectedSubtitleKey,
      activeSource,
      subtitleTrackKeys,
    ],
  );

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const next = !video.muted;
    video.muted = next;
    setMuted(next);
  }, []);

  const handleVolumeChange = useCallback((nextVolume: number) => {
    const video = videoRef.current;
    if (!video) return;
    const clamped = Math.max(0, Math.min(1, nextVolume));
    video.volume = clamped;
    video.muted = clamped === 0;
    setVolume(clamped);
    setMuted(clamped === 0);
  }, []);

  const revealControlsTemporarily = useCallback(() => {
    setControlsVisible(true);
    if (hideControlsTimerRef.current) {
      clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
    if (playing) {
      hideControlsTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, 3000);
    }
  }, [playing]);

  const toggleControlsVisibility = useCallback(() => {
    if (hideControlsTimerRef.current) {
      clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
    setControlsVisible((prev) => {
      const next = !prev;
      if (!next) {
        setSubtitlePanelOpen(false);
      } else if (playing) {
        hideControlsTimerRef.current = setTimeout(() => {
          setControlsVisible(false);
        }, 3000);
      }
      return next;
    });
  }, [playing]);

  useEffect(() => {
    revealControlsTemporarily();
    return () => {
      if (hideControlsTimerRef.current) {
        clearTimeout(hideControlsTimerRef.current);
      }
    };
  }, [isFullscreen, playing, revealControlsTemporarily]);

  useEffect(() => {
    const syncFsState = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const active = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
      setIsFullscreen(active);
      if (!active) {
        setControlsVisible(true);
        setIsLandscapeLocked(false);
        const nativeDlna = (
          window as Window & {
            Capacitor?: {
              Plugins?: {
                ClaquetDlna?: {
                  setOrientation?: (opts: { orientation: 'landscape' | 'portrait' | 'auto' }) => Promise<void>;
                };
              };
            };
          }
        ).Capacitor?.Plugins?.ClaquetDlna;
        void nativeDlna?.setOrientation?.({ orientation: 'auto' }).catch(() => {});
        try {
          (screen.orientation as { unlock?: () => void })?.unlock?.();
        } catch {
          // Ignore browsers that block orientation unlock
        }
      }
    };
    document.addEventListener('fullscreenchange', syncFsState);
    document.addEventListener('webkitfullscreenchange', syncFsState);
    return () => {
      document.removeEventListener('fullscreenchange', syncFsState);
      document.removeEventListener('webkitfullscreenchange', syncFsState);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = viewportRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> })
      | null;
    const video = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void>;
    };
    const isCurrentlyFs = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);

    try {
      if (!isCurrentlyFs) {
        if (el?.requestFullscreen) {
          await el.requestFullscreen();
          setIsFullscreen(true);
        } else if (el?.webkitRequestFullscreen) {
          await el.webkitRequestFullscreen();
          setIsFullscreen(true);
        } else if (video?.webkitEnterFullscreen) {
          video.webkitEnterFullscreen();
          return;
        }
        const nativeDlna = (
          window as Window & {
            Capacitor?: {
              Plugins?: {
                ClaquetDlna?: {
                  setOrientation?: (opts: { orientation: 'landscape' | 'portrait' | 'auto' }) => Promise<void>;
                };
              };
            };
          }
        ).Capacitor?.Plugins?.ClaquetDlna;
        const orientationApi = screen.orientation as
          | { lock?: (orientation: string) => Promise<void> }
          | undefined;
        if (typeof window !== 'undefined') {
          const isMobileLike =
            window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth <= 900;
          if (isMobileLike) {
            setIsLandscapeLocked(true);
            if (nativeDlna?.setOrientation) {
              await nativeDlna.setOrientation({ orientation: 'landscape' }).catch(() => {});
            }
            if (orientationApi?.lock) {
              await orientationApi
                .lock('landscape')
                .catch(() => orientationApi.lock?.('landscape-primary'))
                .catch(() => {});
            }
          }
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
        setIsFullscreen(false);
        try {
          (screen.orientation as { unlock?: () => void })?.unlock?.();
        } catch {
          // Ignore unlock errors
        }
      }
    } catch {
      // Fallback iOS/mobile quando Fullscreen API no container é restrita
      if (video?.webkitEnterFullscreen) {
        try {
          video.webkitEnterFullscreen();
        } catch {
          // Ignore
        }
      }
    }
  }, []);

  const toggleRotateScreen = useCallback(async () => {
    const orientationApi = screen.orientation as
      | { lock?: (orientation: string) => Promise<void>; unlock?: () => void }
      | undefined;
    const nativeDlna = (
      window as Window & {
        Capacitor?: {
          Plugins?: {
            ClaquetDlna?: {
              setOrientation?: (opts: { orientation: 'landscape' | 'portrait' | 'auto' }) => Promise<void>;
            };
          };
        };
      }
    ).Capacitor?.Plugins?.ClaquetDlna;

    if (!isLandscapeLocked) {
      if (!isFullscreen) {
        await toggleFullscreen();
      }
      if (nativeDlna?.setOrientation) {
        await nativeDlna.setOrientation({ orientation: 'landscape' }).catch(() => {});
      }
      if (orientationApi?.lock) {
        await orientationApi
          .lock('landscape')
          .catch(() => orientationApi.lock?.('landscape-primary'))
          .catch(() => {});
      }
      setIsLandscapeLocked(true);
    } else {
      setIsLandscapeLocked(false);
      if (nativeDlna?.setOrientation) {
        await nativeDlna.setOrientation({ orientation: 'auto' }).catch(() => {});
      }
      if (orientationApi?.unlock) {
        try {
          orientationApi.unlock();
        } catch {
          // Ignore
        }
      }
    }
  }, [isFullscreen, isLandscapeLocked, toggleFullscreen]);

  useEffect(() => {
    return () => {
      const win = window as unknown as {
        ClaquetNativeApp?: { setScreenBrightness?: (v: number) => void };
        Capacitor?: {
          Plugins?: {
            ClaquetDlna?: {
              setOrientation?: (opts: { orientation: 'landscape' | 'portrait' | 'auto' }) => Promise<void>;
            };
          };
        };
      };
      win.ClaquetNativeApp?.setScreenBrightness?.(-1);
      win.Capacitor?.Plugins?.ClaquetDlna?.setOrientation?.({ orientation: 'auto' }).catch(() => {});
    };
  }, []);

  const handleMarkComplete = useCallback(() => {
    if (completedEmittedRef.current) return;
    completedEmittedRef.current = true;
    onPlaybackComplete?.(duration || currentTime, {
      platform: detectPlaybackPlatform(),
      watchedAt: new Date().toISOString(),
    });
    if (
      mediaType === 'series' &&
      contentId &&
      typeof seasonNumber === 'number' &&
      typeof episodeNumber === 'number' &&
      smartNextTriggeredForRef.current !== `${contentId}:${seasonNumber}:${episodeNumber}`
    ) {
      smartNextTriggeredForRef.current = `${contentId}:${seasonNumber}:${episodeNumber}`;
      void triggerSmartNextEpisodeDownload({
        contentId,
        title,
        posterUrl,
        seasonNumber,
        episodeNumber,
      });
    }
  }, [onPlaybackComplete, duration, currentTime, mediaType, contentId, seasonNumber, episodeNumber, title, posterUrl]);

  // Carrega marcador inteligente de abertura (GET /cinestream/intro-markers/:contentId)
  useEffect(() => {
    if (!contentId) {
      setIntroMarker(null);
      return;
    }
    let cancelled = false;
    const qs =
      mediaType === 'series' && typeof seasonNumber === 'number' && typeof episodeNumber === 'number'
        ? `?season=${seasonNumber}&episode=${episodeNumber}`
        : '';
    void apiRequest<{
      introStartSec?: number | null;
      introEndSec?: number | null;
      startSec?: number | null;
      endSec?: number | null;
    }>(`/cinestream/intro-markers/${contentId}${qs}`)
      .then((res) => {
        if (cancelled || !res) return;
        const startSec = Number(res.introStartSec ?? res.startSec);
        const endSec = Number(res.introEndSec ?? res.endSec);
        if (Number.isFinite(startSec) && Number.isFinite(endSec) && endSec > startSec) {
          setIntroMarker({ startSec, endSec });
        } else {
          setIntroMarker(null);
        }
      })
      .catch(() => {
        if (!cancelled) setIntroMarker(null);
      });
    return () => {
      cancelled = true;
    };
  }, [contentId, mediaType, seasonNumber, episodeNumber]);

  const handleMarkIntroEnd = useCallback(async () => {
    if (!contentId || markingIntroEnd) return;
    const endSec = Math.max(10, Math.round(currentTime));
    const startSec = Math.max(0, endSec - 85);
    setMarkingIntroEnd(true);
    try {
      await apiRequest(`/cinestream/intro-markers/${contentId}`, {
        method: 'POST',
        body: JSON.stringify({
          seasonNumber,
          episodeNumber,
          introStartSec: startSec,
          introEndSec: endSec,
          startSec,
          endSec,
        }),
      });
      setIntroMarker({ startSec, endSec });
      showPlayerToast('Fim da abertura marcado!');
    } catch {
      showPlayerToast('Não foi possível salvar marcador de abertura.');
    } finally {
      setMarkingIntroEnd(false);
    }
  }, [contentId, markingIntroEnd, currentTime, seasonNumber, episodeNumber, showPlayerToast]);

  const handleContinueOnTv = useCallback(async () => {
    if (!contentId || sendingToTv) return;
    setSendingToTv(true);
    try {
      await apiRequest('/auth/tv-remote/command', {
        method: 'POST',
        body: JSON.stringify({
          command: 'PLAY_TITLE',
          payload: {
            contentId: Number(contentId) || contentId,
            title,
            mediaType: mediaType === 'series' ? 'SERIES' : 'MOVIE',
            seasonNumber,
            episodeNumber,
            currentTime: Math.floor(currentTime),
            positionSeconds: Math.floor(currentTime),
          },
        }),
      });
      showPlayerToast('Enviado para sua Smart TV!');
    } catch {
      showPlayerToast('Nenhuma Smart TV pareada ou disponível no momento.');
    } finally {
      setSendingToTv(false);
    }
  }, [contentId, sendingToTv, title, mediaType, seasonNumber, episodeNumber, currentTime, showPlayerToast]);

  const iframeSrc = useMemo(() => {
    if (!activeSource || activeSource.format !== 'IFRAME') return '';
    return /^https?:\/\//i.test(activeSource.url) ? activeSource.url : '';
  }, [activeSource]);

  // Recebe eventos postMessage verificados por origem e contentWindow em players IFRAME (ex.: Vidora PLAYER_EVENT)
  useEffect(() => {
    if (!activeSource || activeSource.format !== 'IFRAME' || !iframeSrc) return;

    let expectedOrigin = '';
    try {
      const parsed = new URL(iframeSrc);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        expectedOrigin = parsed.origin;
      }
    } catch {
      return;
    }
    if (!expectedOrigin || expectedOrigin === 'null') return;

    const ALLOWED_EVENTS = new Set(['play', 'pause', 'seeked', 'timeupdate', 'ended']);

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== expectedOrigin) return;

      const activeWindow = iframeRef.current?.contentWindow;
      if (!activeWindow || event.source !== activeWindow) return;

      const msg = event.data as Record<string, unknown> | null;
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
      if (msg.type !== 'PLAYER_EVENT') return;

      const payload = msg.data as Record<string, unknown> | null;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;

      const evName = typeof payload.event === 'string' ? payload.event : '';
      if (!ALLOWED_EVENTS.has(evName)) return;

      const pos = payload.currentTime;
      const dur = payload.duration;
      if (
        typeof dur !== 'number' ||
        !Number.isFinite(dur) ||
        dur < 1 ||
        dur > 86400
      ) {
        return;
      }
      if (
        typeof pos !== 'number' ||
        !Number.isFinite(pos) ||
        pos < 0 ||
        pos > dur + 5
      ) {
        return;
      }

      if (expectedMedia) {
        if (
          typeof expectedMedia.tmdbId === 'number' &&
          payload.tmdbId !== undefined &&
          Number(payload.tmdbId) !== expectedMedia.tmdbId
        ) {
          return;
        }
        if (expectedMedia.type === 'SERIES') {
          if (
            typeof expectedMedia.seasonNumber === 'number' &&
            payload.season !== undefined &&
            Number(payload.season) !== expectedMedia.seasonNumber
          ) {
            return;
          }
          if (
            typeof expectedMedia.episodeNumber === 'number' &&
            payload.episode !== undefined &&
            Number(payload.episode) !== expectedMedia.episodeNumber
          ) {
            return;
          }
        }
      }

      const clampedPos = Math.min(pos, dur);
      setDuration(dur);
      setCurrentTime(clampedPos);

      if (
        evName === 'timeupdate' ||
        evName === 'play' ||
        evName === 'pause' ||
        evName === 'seeked'
      ) {
        onProgress?.(clampedPos, dur, {
          platform: detectPlaybackPlatform(),
          watchedAt: new Date().toISOString(),
        });
      }

      // Nunca conclui por progresso isolado (>=90%) nem sem confirmação real de suporte a `ended`.
      if (evName === 'ended' && allowIframeAutoComplete && !completedEmittedRef.current) {
        completedEmittedRef.current = true;
        onPlaybackComplete?.(dur, {
          platform: detectPlaybackPlatform(),
          watchedAt: new Date().toISOString(),
        });
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [activeSource, iframeSrc, expectedMedia, allowIframeAutoComplete, onProgress, onPlaybackComplete]);

  useEffect(() => {
    const onPipChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ active?: boolean }>).detail;
      setIsNativePip(Boolean(detail?.active));
    };
    window.addEventListener('claquet:pip-changed', onPipChanged);
    return () => {
      window.removeEventListener('claquet:pip-changed', onPipChanged);
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (sleepTimerMode === 'off' || sleepTimerMode === 'episode') {
      setSleepRemainingSeconds(null);
      return;
    }
    setSleepRemainingSeconds(Number(sleepTimerMode) * 60);
  }, [sleepTimerMode]);

  const isSleepExpired = sleepRemainingSeconds !== null && sleepRemainingSeconds <= 0;
  const hasSleepCountdown = sleepRemainingSeconds !== null && sleepRemainingSeconds > 0;

  useEffect(() => {
    if (!hasSleepCountdown || !playing) return;
    const interval = window.setInterval(() => {
      setSleepRemainingSeconds((prev) => (prev !== null ? Math.max(0, prev - 1) : null));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [hasSleepCountdown, playing]);

  useEffect(() => {
    if (!isSleepExpired) return;
    videoRef.current?.pause();
    setPlaying(false);
    emitProgressNow();
    setSleepTimerMode('off');
    setSleepRemainingSeconds(null);
  }, [isSleepExpired, emitProgressNow]);

  const handleCopyStreamUrl = useCallback(async () => {
    if (!activeSource?.url) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeSource.url);
      } else if (typeof document !== 'undefined') {
        const ta = document.createElement('textarea');
        ta.value = activeSource.url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showPlayerToast('URL do stream copiada!');
      setPlayerMenuOpen(false);
    } catch {
      showPlayerToast('Não foi possível copiar a URL do stream.');
    }
  }, [activeSource?.url, showPlayerToast]);

  const handleLaunchAndroidEngine = useCallback(
    async (target: 'exoplayer' | 'libvlc' | 'external') => {
      if (!activeSource || activeSource.format === 'IFRAME') return;
      setPlayerMenuOpen(false);
      if (!hasAndroidNativePlayerBridge()) {
        showPlayerToast('Bridge nativa Android indisponível neste dispositivo.');
        return;
      }

      const video = videoRef.current;
      const cur =
        video && Number.isFinite(video.currentTime) && video.currentTime > 3
          ? video.currentTime
          : currentTime;
      if (video && !video.paused) {
        video.pause();
      }
      setPlaying(false);
      setActiveEngine(target);

      const startPositionMs = Math.max(0, Math.floor(cur * 1000));
      const subtitles = activeSource.subtitleTracks
        .filter((s) => Boolean(s.url))
        .map((s) => ({ url: s.url!, label: s.label, language: s.code }));

      try {
        const res =
          target === 'external'
            ? await launchAndroidExternalPlayer({
                url: activeSource.url,
                title,
                subtitle,
                startPositionMs,
                subtitles,
              })
            : await launchAndroidNativePlayer({
                engine: target,
                url: activeSource.url,
                title,
                subtitle,
                format: activeSource.format,
                headers: (
                  activeSource as CinestreamSource & { headers?: Record<string, string> }
                ).headers,
                startPositionMs,
                subtitles,
              });

        const posSec = Math.max(0, (res.positionMs ?? 0) / 1000);
        const durSec = Math.max(0, (res.durationMs ?? 0) / 1000);

        if ((res.returnedProgress || res.completed) && !res.error) {
          if (posSec > 0) {
            setCurrentTime(posSec);
          }
          if (durSec > 0) setDuration(durSec);
          if (video && Number.isFinite(posSec) && posSec > 0) {
            try {
              video.currentTime = posSec;
            } catch {
              pendingResumeTimeRef.current = posSec;
              pendingSeekTargetRef.current = posSec;
            }
          }
          const effectiveDur = durSec || duration;
          if (posSec > 0 || res.completed) {
            onProgress?.(res.completed && effectiveDur > 0 ? effectiveDur : posSec, effectiveDur, {
              platform: detectPlaybackPlatform(),
              watchedAt: new Date().toISOString(),
              force: true,
            });
          }
          if (res.completed && !completedEmittedRef.current) {
            completedEmittedRef.current = true;
            if (activeSource.url) {
              void evictNativePreDownload(activeSource.url);
            }
            void clearSharedHlsRollingCache();
            onPlaybackComplete?.(effectiveDur || posSec, {
              platform: detectPlaybackPlatform(),
              watchedAt: new Date().toISOString(),
            });
          }
        }

        if (target === 'external' && !res.returnedProgress) {
          showPlayerToast('Player externo não retornou o progresso para sincronização.');
        } else if (!res.launched || res.error) {
          showPlayerToast(res.error || 'Player nativo indisponível. Continuando em HTML5.');
        }
      } catch (err) {
        showPlayerToast(
          err instanceof Error
            ? err.message
            : 'Falha ao abrir player nativo. Continuando em HTML5.',
        );
      } finally {
        setActiveEngine('html5');
      }
    },
    [activeSource, currentTime, title, subtitle, onProgress, onPlaybackComplete, showPlayerToast],
  );

  if (!activeSource) {
    return (
      <div className="rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)] p-6 text-center space-y-3">
        <AlertTriangle className="mx-auto h-8 w-8 text-[var(--gold)]" aria-hidden="true" />
        <p className="text-sm font-semibold text-[var(--text)]">
          Nenhuma fonte disponível para reprodução direta neste título
        </p>
        <p className="mx-auto max-w-xl text-xs text-[var(--text-muted)]">
          {audioNotice ?? 'Utilize os links oficiais abaixo para assistir nas plataformas disponíveis.'}
        </p>
      </div>
    );
  }

  const nextManualFallbackIndex = findNextAvailableSourceIndex(
    sources.length,
    activeSourceIndex,
    failedSourcesRef.current,
  );
  const canSwitchAudio =
    internalAudioTracks.length > 1 || alternativeAudioSources.length > 0;

  return (
    <>
    <div
      ref={containerRef}
      className="overflow-hidden rounded-[18px] border border-white/10 bg-[#050810] text-[#f4f6fc] shadow-[0_24px_64px_-20px_rgba(0,0,0,0.8)]"
    >
      {/* Top title & selector bar */}
      {!isNativePip ? (
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#0a101e]/95 px-4 py-3.5 backdrop-blur-md sm:px-5">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-white">{title}</p>
          {subtitle ? <p className="truncate text-xs text-slate-400">{subtitle}</p> : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Seletor de fonte / provedor / qualidade (apenas fontes funcionais) */}
          {selectableSources.length > 0 ? (
            <div className="inline-flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                <span className="sr-only">Fonte de reprodução</span>
                <select
                  aria-label="Selecionar fonte de reprodução"
                  value={activeSourceIndex}
                  onChange={(e) => handleSelectSourceIndex(Number(e.target.value))}
                  className="rounded-lg border border-white/15 bg-[#121928]/95 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:border-white/30 focus:border-[var(--primary)] focus:outline-none"
                >
                  {selectableSources.map(({ src, index: idx }) => (
                    <option key={`${src.providerId}-${src.format}-${idx}`} value={idx}>
                      {src.providerName.replace(/\s*\([^)]*\)\s*/g, ' ').trim() || src.providerName}
                      {src.format !== 'IFRAME' ? ` · ${src.format}` : ''}
                      {src.quality ? ` (${src.quality})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              {sources.length > 1 ? (
                <span
                  className="hidden items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-medium text-slate-300 sm:inline-flex"
                  title={
                    probingSources
                      ? 'Testando outras fontes em segundo plano'
                      : `${selectableSources.length} fonte(s) funcional(is) disponível(is)`
                  }
                >
                  {probingSources ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin text-[var(--primary)]" aria-hidden="true" />
                      Verificando...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                      {selectableSources.length} {selectableSources.length === 1 ? 'fonte' : 'fontes'}
                    </>
                  )}
                </span>
              ) : null}
            </div>
          ) : null}

          {/* Seletor funcional de áudio (faixas internas + fontes alternativas) */}
          {activeSource.format !== 'IFRAME' || alternativeAudioSources.length > 0 ? (
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
            <Languages className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
            <select
              aria-label="Selecionar idioma de áudio"
              value={audioSelectValue}
              disabled={activeSource.format === 'IFRAME' && alternativeAudioSources.length === 0}
              onChange={(e) => handleAudioSelectionChange(e.target.value)}
              className="rounded-[8px] border border-white/15 bg-[#121928]/95 px-3 py-1.5 text-xs font-medium text-white focus:border-[var(--primary)] focus:outline-none disabled:opacity-60"
            >
              {internalAudioTracks.length > 0 ? (
                <optgroup label="Faixas de áudio do player">
                  {internalAudioTracks.map((track) => (
                    <option key={track.id} value={`internal:${track.index}`}>
                      {track.label} ({track.code})
                    </option>
                  ))}
                </optgroup>
              ) : activeSource.audioTracks.length === 0 ? (
                <option value="">Áudio padrão (faixa única)</option>
              ) : (
                <optgroup label="Áudio desta fonte (faixa fixa)">
                  {activeSource.audioTracks.map((audio, idx) => {
                    const normCode =
                      normalizeStreamingLanguageCode(audio.code, audio.label) || audio.code;
                    return (
                      <option
                        key={`${normCode}-${audio.isDubbed ? 'dub' : 'orig'}-${idx}`}
                        value={`${normCode}:${audio.isDubbed ? 'dub' : 'orig'}`}
                      >
                        {audio.label} {audio.isDubbed ? '(Dublado)' : '(Original)'}
                      </option>
                    );
                  })}
                </optgroup>
              )}

              {alternativeAudioSources.length > 0 ? (
                <optgroup label="Trocar para fonte alternativa">
                  {alternativeAudioSources.map((alt) => (
                    <option key={`source-${alt.sourceIndex}`} value={`source:${alt.sourceIndex}`}>
                      {alt.label}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
          </label>
          ) : null}

          {/* Seletor de legendas WebVTT / SRT convertida */}
          {activeSource.format !== 'IFRAME' ? (
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
            <Captions className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
            <select
              aria-label="Selecionar legenda"
              value={selectedSubtitleKey}
              onChange={(e) => {
                setWhatDidTheySayUntil(null);
                setSelectedSubtitleKey(e.target.value);
              }}
              className="rounded-[8px] border border-white/15 bg-[#121928]/95 px-3 py-1.5 text-xs font-medium text-white focus:border-[var(--primary)] focus:outline-none disabled:opacity-60"
            >
              <option value="off">Legendas: Desativadas</option>
              {activeSource.subtitleTracks.map((sub, idx) => {
                const key = subtitleTrackKeys[idx] ?? getSubtitleKey(sub.code, sub.format);
                const unavailableReason =
                  sub.format === 'embedded' && !sub.url
                    ? ' (no player)'
                    : sub.format === 'srt' && sub.url && !convertedSubtitles[key]
                      ? ' (indisponível)'
                      : '';
                return (
                  <option
                    key={`${key}-${idx}`}
                    value={key}
                    disabled={sub.format !== 'vtt' && sub.format !== 'srt'}
                  >
                    Legenda: {sub.label}{unavailableReason}
                  </option>
                );
              })}
            </select>
          </label>
          ) : null}
          {/* Seletor rápido de Player / Engine */}
          {activeSource.format !== 'IFRAME' ? (
            <button
              type="button"
              data-testid="cinestream-player-engine-btn"
              onClick={() => setPlayerMenuOpen((prev) => !prev)}
              aria-label="Selecionar motor de reprodução ou player externo"
              aria-expanded={playerMenuOpen}
              className={`inline-flex items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                playerMenuOpen
                  ? 'border-[var(--primary)] bg-[var(--primary)]/25 text-white'
                  : 'border-white/15 bg-[#121928]/95 text-slate-100 hover:border-white/30'
              }`}
            >
              <MonitorPlay className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
              <span>Player: {getEngineDisplayLabel(activeEngine)}</span>
            </button>
          ) : null}

          {/* Botão Baixar Offline (Android Mobile APK) */}
          {offlineSupported && activeSource.format !== 'IFRAME' && activeSource.url ? (
            <button
              type="button"
              data-testid="cinestream-offline-download-btn"
              disabled={
                offlineDownload?.status === 'downloading' ||
                offlineDownload?.status === 'queued' ||
                offlineDownload?.status === 'completed'
              }
              onClick={() => void handleStartOfflineDownload()}
              aria-label="Baixar para assistir offline"
              className={`inline-flex items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-75 ${
                offlineDownload?.status === 'completed'
                  ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
                  : 'border-white/15 bg-[#121928]/95 text-slate-100 hover:border-[var(--primary)]/60 hover:text-white'
              }`}
            >
              <Download className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
              <span>
                {offlineDownload?.status === 'completed'
                  ? 'Salvo'
                  : offlineDownload?.status === 'downloading' ||
                      offlineDownload?.status === 'queued'
                    ? `Baixando ${Math.round(offlineDownload.progress)}%`
                    : 'Baixar'}
              </span>
            </button>
          ) : null}
        </div>
      </div>
      ) : null}

      {cinePartyCode ? (
        <div
          data-testid="cineparty-bar"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0d1526] px-4 py-2 text-xs text-slate-200 sm:px-5"
        >
          <div className="flex items-center gap-2">
            <Users className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
            <span className="font-semibold text-white">CineParty: {cinePartyCode}</span>
            <button
              type="button"
              data-testid="cineparty-copy-btn"
              onClick={() => void handleCopyCineParty()}
              className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-white/30 hover:text-white"
            >
              <Copy className="h-3 w-3" aria-hidden="true" />
              <span>Copiar</span>
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            {(['🍿', '🔥', '😂'] as const).map((emoji) => (
              <button
                key={emoji}
                type="button"
                data-testid={`cineparty-react-${emoji}`}
                onClick={() => handleSendCinePartyReaction(emoji)}
                aria-label={`Enviar reação ${emoji}`}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-sm transition-colors hover:border-[var(--gold)]/60 hover:bg-white/10"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {playerToast ? (
        <div
          role="status"
          data-testid="cinestream-player-toast"
          className="border-b border-amber-500/35 bg-amber-950/70 px-4 py-1.5 text-xs font-semibold text-amber-200"
        >
          {playerToast}
        </div>
      ) : null}

      {/* Audio confirmation notice (PT-BR) */}
      {audioNotice || activeInternalAudio || activeDeclaredAudio ? (
        <div
          role="status"
          className="border-b border-white/10 bg-[#101726] px-4 py-1.5 text-[11px] text-slate-300 flex flex-wrap items-center justify-between gap-2"
        >
          <span>{audioNotice}</span>
          <span className="font-semibold text-[var(--gold)]">
            {activeInternalAudio
              ? `Áudio ativo no player: ${activeInternalAudio.label} (${activeInternalAudio.code})`
              : activeDeclaredAudio
                ? `Faixa da fonte: ${activeDeclaredAudio.label}${!canSwitchAudio ? ' (faixa única)' : ''}`
                : null}
          </span>
        </div>
      ) : null}

      {subtitleWarning ? (
        <div
          role="status"
          className="border-b border-amber-500/30 bg-amber-950/60 px-4 py-1.5 text-[11px] text-amber-200"
        >
          {subtitleWarning}
        </div>
      ) : null}

      {playerError ? (
        <div
          role="alert"
          className="bg-red-950/70 border-b border-red-500/30 px-4 py-2 text-xs text-red-200 flex items-center justify-between gap-2"
        >
          <span>{playerError}</span>
          {nextManualFallbackIndex !== null ? (
            <Button
              variant="secondary"
              className="px-3 py-1.5 text-xs"
              onClick={() => handleSelectSourceIndex(nextManualFallbackIndex)}
            >
              Próxima fonte ({failedSourceCount}/{sources.length} falhou)
            </Button>
          ) : (
            <Button
              variant="secondary"
              className="px-3 py-1.5 text-xs"
              onClick={() => handleSelectSourceIndex(activeSourceIndex)}
            >
              Tentar novamente
            </Button>
          )}
        </div>
      ) : null}

      {/* Viewport */}
      {activeSource.format === 'IFRAME' ? (
        <div className="space-y-2 bg-black">
          <div className="aspect-video w-full">
            <iframe
              ref={iframeRef}
              src={iframeSrc}
              title={`Player de ${title}`}
              className="h-full w-full border-0"
              allowFullScreen
              allow="autoplay; encrypted-media; picture-in-picture"
              onError={() => tryFallbackSource('Não foi possível carregar este player.')}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#0b101b]/95 px-4 py-3 text-xs text-slate-300">
            <div className="flex items-start gap-2 max-w-2xl">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
              <span>
                Player externo: áudio e legendas são controlados dentro do próprio player; o
                progresso e a conclusão não são detectados automaticamente.
              </span>
            </div>
            <div className="flex items-center gap-2">
              {nextManualFallbackIndex !== null ? (
                <Button
                  variant="secondary"
                  className="px-3 py-1.5 text-xs"
                  onClick={() => handleSelectSourceIndex(nextManualFallbackIndex)}
                >
                  Trocar fonte
                </Button>
              ) : null}
              <Button variant="primary" className="px-3 py-1.5 text-xs" onClick={handleMarkComplete}>
                Marcar como concluído
              </Button>
              {hasNextEpisode && onNextEpisode ? (
                <Button
                  variant="secondary"
                  className="px-3 py-1.5 text-xs"
                  disabled={isChangingEpisode}
                  onClick={triggerNextEpisode}
                >
                  Próximo episódio
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <div
          ref={viewportRef}
          tabIndex={0}
          onKeyDown={(e) => {
            const target = e.target as HTMLElement | null;
            const tag = target?.tagName?.toLowerCase();
            if (tag === 'input' || tag === 'select' || tag === 'textarea' || target?.isContentEditable) {
              return;
            }
            const key = e.key;
            if (key === ' ' || key === 'k' || key === 'K') {
              e.preventDefault();
              togglePlay();
            } else if (key === 'ArrowLeft') {
              e.preventDefault();
              seekBy(-10);
            } else if (key === 'ArrowRight') {
              e.preventDefault();
              seekBy(10);
            } else if (key === 'f' || key === 'F') {
              e.preventDefault();
              void toggleFullscreen();
            } else if (key === 'm' || key === 'M') {
              e.preventDefault();
              toggleMute();
            }
          }}
          onMouseMove={() => {
            if (typeof window !== 'undefined' && !window.matchMedia?.('(pointer: coarse)').matches) {
              revealControlsTemporarily();
            }
          }}
          className={
            isFullscreen
              ? 'relative flex h-full w-full items-center justify-center bg-black'
              : 'relative overflow-hidden bg-black'
          }
        >
          <div
            className={
              isFullscreen
                ? 'relative flex h-full w-full items-center justify-center bg-black'
                : 'relative aspect-video w-full overflow-hidden bg-black'
            }
          >
          <video
            ref={videoRef}
            data-claquet-active-player="true"
            playsInline
            preload="metadata"
            style={{
              filter: brightnessLevel < 0.99 ? `brightness(${brightnessLevel.toFixed(2)})` : undefined,
              touchAction: isFullscreen ? 'none' : 'pan-y',
            }}
            onTouchStart={(e) => {
              if (!isFullscreen || screenLocked || e.touches.length !== 1) return;
              const t = e.touches[0];
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = rect.width > 0 ? (t.clientX - rect.left) / rect.width : 0.5;
              const side = relX < 0.3 ? 'left' : relX > 0.7 ? 'right' : null;
              if (!side) return;
              if (side === 'right' && isIosSafariLike()) return;
              touchGestureRef.current = {
                startX: t.clientX,
                startY: t.clientY,
                side,
                startVal: side === 'left' ? brightnessLevel : (videoRef.current?.volume ?? 1),
                active: false,
              };
            }}
            onTouchMove={(e) => {
              const g = touchGestureRef.current;
              if (!isFullscreen || !g || screenLocked || e.touches.length !== 1) return;
              const t = e.touches[0];
              const dy = g.startY - t.clientY;
              const dx = Math.abs(t.clientX - g.startX);
              if (!g.active && (Math.abs(dy) < 18 || dx > Math.abs(dy))) return;
              g.active = true;
              const delta = dy / 180;
              const nextVal = Math.max(g.side === 'left' ? 0.3 : 0, Math.min(1, g.startVal + delta));
              if (g.side === 'left') {
                setBrightnessLevel(nextVal);
                setGestureHud(`Brilho: ${Math.round(nextVal * 100)}%`);
                const nativeBridge = (
                  window as unknown as {
                    ClaquetNativeApp?: { setScreenBrightness?: (v: number) => void };
                  }
                ).ClaquetNativeApp;
                const now = Date.now();
                if (now - lastBrightnessCallRef.current >= 50) {
                  lastBrightnessCallRef.current = now;
                  nativeBridge?.setScreenBrightness?.(nextVal);
                }
              } else if (videoRef.current && !isIosSafariLike()) {
                videoRef.current.volume = nextVal;
                videoRef.current.muted = nextVal === 0;
                setVolume(nextVal);
                setMuted(nextVal === 0);
                setGestureHud(`Volume: ${Math.round(nextVal * 100)}%`);
              }
            }}
            onTouchEnd={(e) => {
              const wasActive = touchGestureRef.current?.active;
              if (wasActive) {
                suppressClickUntilRef.current = Date.now() + 300;
                window.setTimeout(() => setGestureHud(null), 650);
              } else if (!screenLocked && e.changedTouches.length === 1) {
                const t = e.changedTouches[0];
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = rect.width > 0 ? (t.clientX - rect.left) / rect.width : 0.5;
                if (relX < 0.35 || relX > 0.65) {
                  const side: 'left' | 'right' = relX < 0.35 ? 'left' : 'right';
                  const now = Date.now();
                  if (
                    lastTouchTapRef.current &&
                    lastTouchTapRef.current.side === side &&
                    now - lastTouchTapRef.current.time < 320 &&
                    Math.hypot(t.clientX - lastTouchTapRef.current.x, t.clientY - lastTouchTapRef.current.y) < 15
                  ) {
                    lastTouchTapRef.current = null;
                    suppressClickUntilRef.current = now + 350;
                    seekBy(side === 'left' ? -10 : 10);
                    setTapSeekBadge(side === 'left' ? '-10s' : '+10s');
                    if (tapSeekTimerRef.current) window.clearTimeout(tapSeekTimerRef.current);
                    tapSeekTimerRef.current = window.setTimeout(() => setTapSeekBadge(null), 750);
                  } else {
                    lastTouchTapRef.current = { time: now, side, x: t.clientX, y: t.clientY };
                  }
                }
              }
              touchGestureRef.current = null;
            }}
            onClick={() => {
              if (screenLocked) return;
              if (Date.now() < suppressClickUntilRef.current) return;
              toggleControlsVisibility();
            }}
            onDoubleClick={(e) => {
              if (screenLocked) return;
              if (Date.now() < suppressClickUntilRef.current) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
              if (relX < 0.35) {
                seekBy(-10);
                setTapSeekBadge('-10s');
                if (tapSeekTimerRef.current) window.clearTimeout(tapSeekTimerRef.current);
                tapSeekTimerRef.current = window.setTimeout(() => setTapSeekBadge(null), 750);
              } else if (relX > 0.65) {
                seekBy(10);
                setTapSeekBadge('+10s');
                if (tapSeekTimerRef.current) window.clearTimeout(tapSeekTimerRef.current);
                tapSeekTimerRef.current = window.setTimeout(() => setTapSeekBadge(null), 750);
              } else {
                void toggleFullscreen();
              }
            }}
            className={`h-full w-full bg-black transition-transform duration-200 ${
              zoomMode === 'cover'
                ? 'object-cover'
                : zoomMode === 'zoom110'
                  ? 'scale-110 object-cover'
                  : 'object-contain'
            }`}
            onLoadedMetadata={(e) => {
              const video = e.currentTarget as VideoWithAudioTracks;
              const dur = Number.isFinite(video.duration) ? video.duration : 0;
              setDuration(dur);
              video.playbackRate = playbackRate;

              // Inspect native audioTracks when available on MP4 / native HLS
              if (
                activeSource.format !== 'HLS' &&
                activeSource.format !== 'DASH' &&
                video.audioTracks &&
                video.audioTracks.length > 0
              ) {
                const mapped: InternalAudioTrackOption[] = [];
                for (let i = 0; i < video.audioTracks.length; i += 1) {
                  const t = video.audioTracks[i];
                  const code =
                    normalizeStreamingLanguageCode(t.language, t.label) || t.language || 'und';
                  const label = t.label || code.toUpperCase();
                  mapped.push({
                    id: `native-${i}`,
                    index: i,
                    engine: 'native',
                    code,
                    label,
                    isDubbed: isPtBrLanguage(code, label),
                  });
                }
                setInternalAudioTracks(mapped);
                const enabledIdx = Array.from({ length: video.audioTracks.length }).findIndex(
                  (_, idx) => video.audioTracks?.[idx]?.enabled,
                );
                setSelectedInternalAudioIndex(enabledIdx >= 0 ? enabledIdx : 0);
              }

              isChangingEpisodeRef.current = false;
              setIsChangingEpisode(false);
              restorePlaybackPosition(video);
            }}
            onLoadedData={(e) => {
              restorePlaybackPosition(e.currentTarget);
            }}
            onCanPlay={(e) => {
              setNetworkHealth('good');
              restorePlaybackPosition(e.currentTarget);
            }}
            onWaiting={() => {
              setNetworkHealth('buffering');
            }}
            onStalled={() => {
              setNetworkHealth('stalled');
              if (longPauseRecoveryRef.current) {
                handleMediaErrorOrReconnect(
                  `Transmissão interrompida após pausa longa em ${activeSource.format}.`,
                );
              }
            }}
            onPlay={(e) => {
              const pausedAt = pausedAtRef.current;
              const wasLongPause = pausedAt !== null && Date.now() - pausedAt > 60_000;
              pausedAtRef.current = null;
              if (wasLongPause) {
                longPauseRecoveryRef.current = true;
                const video = e.currentTarget;
                const savedPos =
                  Number.isFinite(video.currentTime) && video.currentTime > 3
                    ? video.currentTime
                    : currentTime;
                if (savedPos > 3) {
                  pendingResumeTimeRef.current = savedPos;
                  pendingSeekTargetRef.current = savedPos;
                  resumedOnceRef.current = false;
                }
              }
              setPlaying(true);
              setPlayerError(null);
              if (cinePartyCode && !cinePartySyncingRef.current) {
                void updateCinePartyState(cinePartyCode, {
                  isPlaying: true,
                  positionSeconds: e.currentTarget.currentTime,
                }).catch(() => {});
              }
            }}
            onPlaying={(e) => {
              longPauseRecoveryRef.current = false;
              setNetworkHealth('good');
              setPlaying(true);
              setPlayerError(null);
              restorePlaybackPosition(e.currentTarget);
            }}
            onPause={(e) => {
              pausedAtRef.current = Date.now();
              setPlaying(false);
              emitProgressNow();
              if (cinePartyCode && !cinePartySyncingRef.current) {
                void updateCinePartyState(cinePartyCode, {
                  isPlaying: false,
                  positionSeconds: e.currentTarget.currentTime,
                }).catch(() => {});
              }
            }}
            onSeeked={(e) => {
              if (cinePartyCode && !cinePartySyncingRef.current) {
                void updateCinePartyState(cinePartyCode, {
                  positionSeconds: e.currentTarget.currentTime,
                }).catch(() => {});
              }
            }}
            onTimeUpdate={(e) => {
              const video = e.currentTarget;
              const pos = video.currentTime;
              const dur = Number.isFinite(video.duration) ? video.duration : 0;
              if (pendingSeekTargetRef.current !== null) {
                if (Math.abs(pos - pendingSeekTargetRef.current) <= 8) {
                  pendingSeekTargetRef.current = null;
                  pendingResumeTimeRef.current = null;
                  resumedOnceRef.current = true;
                } else if (pos < 3) {
                  return;
                }
              }
              setCurrentTime(pos);
              setDuration(dur);
              if (
                hasNextEpisode &&
                onPrewarmNextEpisode &&
                prewarmTriggeredForRef.current !== prewarmEpisodeKey &&
                ((dur > 60 && dur - pos <= 150) || (dur > 0 && pos / dur >= 0.85))
              ) {
                prewarmTriggeredForRef.current = prewarmEpisodeKey;
                onPrewarmNextEpisode();
              }
              if (
                mediaType === 'series' &&
                contentId &&
                typeof seasonNumber === 'number' &&
                typeof episodeNumber === 'number' &&
                dur > 0 &&
                pos / dur >= 0.9 &&
                smartNextTriggeredForRef.current !== `${contentId}:${seasonNumber}:${episodeNumber}`
              ) {
                smartNextTriggeredForRef.current = `${contentId}:${seasonNumber}:${episodeNumber}`;
                void triggerSmartNextEpisodeDownload({
                  contentId,
                  title,
                  posterUrl,
                  seasonNumber,
                  episodeNumber,
                });
              }
              const now = Date.now();
              if (now - lastTimeUpdateProgressRef.current >= 4000) {
                lastTimeUpdateProgressRef.current = now;
                onProgress?.(pos, dur, {
                  platform: detectPlaybackPlatform(),
                  watchedAt: new Date().toISOString(),
                });
              }
            }}
            onEnded={() => {
              if (isChangingEpisodeRef.current) return;
              setPlaying(false);
              if (activeSource?.url) {
                void evictNativePreDownload(activeSource.url);
              }
              void clearSharedHlsRollingCache();
              handleMarkComplete();
              if (sleepTimerMode === 'episode') {
                setSleepTimerMode('off');
                return;
              }
              if (hasNextEpisode && onNextEpisode) {
                setNextEpCountdown(5);
              } else {
                setPostPlayVisible(true);
              }
            }}
            onError={(e) => {
              const code = e.currentTarget.error?.code;
              if (code === 3 || code === 4) {
                const codecHint = isAndroidPlatform
                  ? 'Codec de áudio/vídeo não suportado no WebView. Use o menu Player para abrir no ExoPlayer ou libVLC.'
                  : 'Codec de áudio/vídeo não suportado pelo navegador. Use o menu Player para abrir no VLC/MPV ou copie a URL do stream.';
                handleMediaErrorOrReconnect(codecHint);
                return;
              }
              handleMediaErrorOrReconnect(
                `Não foi possível reproduzir ${activeSource.format} nesta fonte.`,
              );
            }}
          >
            {resolvedTracks.map((sub, idx) => (
              <track
                key={`${sub.key}-${idx}`}
                kind="subtitles"
                srcLang={normalizeStreamingLanguageCode(sub.code, sub.label) || sub.code}
                label={sub.label}
                src={sub.resolvedUrl}
                onLoad={syncTextTracks}
                default={sub.key === selectedSubtitleKey}
              />
            ))}
          </video>

          {/* Compact Network Health & Sleep Timer HUD */}
          {!isNativePip && (
            <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap items-center gap-1.5">
              <span
                role="status"
                aria-label="Status de rede do player"
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-semibold backdrop-blur-md ${
                  networkHealth === 'good'
                    ? 'border-emerald-500/35 bg-black/60 text-emerald-300'
                    : networkHealth === 'buffering'
                      ? 'border-amber-500/40 bg-black/70 text-amber-200'
                      : 'border-red-500/45 bg-black/75 text-red-200'
                }`}
              >
                <Wifi className="h-3 w-3" aria-hidden="true" />
                {networkHealth === 'good'
                  ? 'Rede OK'
                  : networkHealth === 'buffering'
                    ? 'Bufferizando...'
                    : 'Conexão lenta'}
              </span>
              {sleepTimerMode !== 'off' && (
                <span
                  role="status"
                  aria-label="Contagem do timer de sono"
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--primary)]/45 bg-black/70 px-2.5 py-1 font-mono text-[10px] font-semibold text-[#c5d0ff] backdrop-blur-md"
                >
                  <Moon className="h-3 w-3" aria-hidden="true" />
                  {sleepTimerMode === 'episode'
                    ? 'Fim do ep.'
                    : sleepRemainingSeconds !== null
                      ? formatClock(sleepRemainingSeconds)
                      : `${sleepTimerMode}m`}
                </span>
              )}
            </div>
          )}
          {/* Skip Intro button */}
          {!isNativePip &&
            !screenLocked &&
            !introDismissed &&
            currentTime >= (introMarker?.startSec ?? 30) &&
            currentTime <= (introMarker?.endSec ?? 180) &&
            (duration <= 0 ||
              (introMarker ? introMarker.endSec < duration : currentTime + 85 < duration)) && (
              <div className="absolute bottom-20 right-4 z-20 flex flex-wrap items-center justify-end gap-1.5 sm:bottom-24">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (introMarker) {
                      seekBy(Math.max(5, Math.round(introMarker.endSec - currentTime)));
                    } else {
                      seekBy(85);
                    }
                    setIntroDismissed(true);
                  }}
                  aria-label={
                    introMarker
                      ? `Pular abertura até ${Math.round(introMarker.endSec)} segundos`
                      : 'Pular abertura em 85 segundos'
                  }
                  className="inline-flex min-h-[40px] touch-manipulation items-center gap-1.5 rounded-xl border border-white/25 bg-black/80 px-3.5 py-2 text-xs font-bold text-white shadow-xl backdrop-blur-md transition-transform hover:scale-105 hover:bg-[var(--primary)]"
                >
                  <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                  {introMarker ? 'Pular Abertura' : 'Pular Abertura (+85s)'}
                </button>
                {contentId ? (
                  <button
                    type="button"
                    disabled={markingIntroEnd}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleMarkIntroEnd();
                    }}
                    aria-label="Marcar fim da abertura"
                    title="Marcar fim da abertura neste ponto"
                    className="inline-flex min-h-[40px] touch-manipulation items-center rounded-xl border border-white/20 bg-black/70 px-2.5 py-2 text-[11px] font-medium text-white/85 hover:bg-black/90 disabled:opacity-60"
                  >
                    Marcar fim da abertura
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIntroDismissed(true);
                  }}
                  aria-label="Dispensar botão pular abertura"
                  className="inline-flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center rounded-xl border border-white/20 bg-black/70 text-xs text-white/80 hover:bg-black/90"
                >
                  ✕
                </button>
              </div>
            )}
          {/* Claquet X-Ray — Cast Side Drawer */}
          {!isNativePip && xrayOpen && cast && cast.length > 0 ? (
            <aside
              aria-label="Elenco — Claquet X-Ray"
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-y-0 right-0 z-30 flex w-72 max-w-[85%] flex-col border-l border-white/15 bg-black/80 text-white shadow-2xl backdrop-blur-md"
            >
              <div className="flex items-center justify-between border-b border-white/15 px-4 py-3">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  <span className="text-xs font-extrabold uppercase tracking-wider">
                    Claquet X-Ray · Elenco
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setXrayOpen(false)}
                  aria-label="Fechar elenco"
                  className="inline-flex min-h-[36px] min-w-[36px] touch-manipulation items-center justify-center rounded-lg border border-white/15 bg-white/10 text-slate-200 hover:bg-white/20"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto p-3">
                {cast.slice(0, 16).map((member, idx) => {
                  const photoUrl = getTmdbProfileUrl(member.profilePath, 'w185');
                  return (
                    <div
                      key={`${member.id ?? member.name}-${idx}`}
                      className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.06] p-2"
                    >
                      {photoUrl ? (
                        <img
                          src={photoUrl}
                          alt={member.name}
                          loading="lazy"
                          className="h-10 w-10 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--primary)]/30 text-xs font-bold text-white">
                          {member.name.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-white">{member.name}</p>
                        {member.character ? (
                          <p className="truncate text-[11px] text-slate-300">{member.character}</p>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </aside>
          ) : null}
          {/* Post-Play Overlay (1–6 Baldes + Próximo Título) */}
          {!isNativePip && postPlayVisible && !hasNextEpisode ? (
            <div
              role="dialog"
              aria-label="Fim da reprodução"
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 overflow-y-auto bg-black/85 p-4 text-center text-white backdrop-blur-md sm:p-6"
            >
              <div className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--primary)]">
                  Reprodução concluída
                </p>
                <h3 className="text-base font-extrabold text-white sm:text-lg">{title}</h3>
              </div>

              <div className="space-y-2">
                <p className="text-xs text-slate-300">
                  {postPlayRating
                    ? `Sua nota: ${postPlayRating}/6 baldes`
                    : 'Avalie em 1 clique (1 a 6 baldes):'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  {[1, 2, 3, 4, 5, 6].map((bucket) => {
                    const selected = postPlayRating !== null && bucket <= postPlayRating;
                    return (
                      <button
                        key={bucket}
                        type="button"
                        aria-label={`Avaliar com ${bucket} ${bucket === 1 ? 'balde' : 'baldes'}`}
                        aria-pressed={postPlayRating === bucket}
                        onClick={() => {
                          setPostPlayRating(bucket);
                          onQuickRate?.(bucket);
                        }}
                        className={`inline-flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center rounded-xl border px-2.5 text-xs font-extrabold transition-transform hover:scale-105 ${
                          selected
                            ? 'border-[var(--gold)] bg-[var(--gold)]/25 text-[var(--gold)]'
                            : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
                        }`}
                      >
                        🍿 {bucket}
                      </button>
                    );
                  })}
                </div>
              </div>

              {relatedTitles && relatedTitles.length > 0 ? (
                <div className="w-full max-w-lg space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                    Próximo título sugerido
                  </p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {relatedTitles.slice(0, 3).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (onSelectRelatedTitle) {
                            onSelectRelatedTitle(item.id);
                          } else if (typeof window !== 'undefined') {
                            window.location.href = `/stream/${item.id}`;
                          }
                        }}
                        className="group flex touch-manipulation items-center gap-2 rounded-lg border border-white/15 bg-white/10 p-1.5 text-left transition-colors hover:border-[var(--primary)] hover:bg-white/20"
                      >
                        <img
                          src={getTmdbPosterUrl(item.posterPath, 'w342')}
                          alt={item.title}
                          className="h-12 w-8 shrink-0 rounded object-cover"
                        />
                        <span className="line-clamp-2 text-[11px] font-semibold text-white">
                          {item.title}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setPostPlayVisible(false);
                    pendingSeekTargetRef.current = null;
                    pendingResumeTimeRef.current = null;
                    resumedOnceRef.current = true;
                    if (videoRef.current) {
                      videoRef.current.currentTime = 0;
                      void videoRef.current.play().catch(() => {});
                    }
                  }}
                  className="inline-flex min-h-[40px] touch-manipulation items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-bold text-white hover:bg-[var(--primary-hover)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Assistir novamente
                </button>
                <button
                  type="button"
                  onClick={() => setPostPlayVisible(false)}
                  className="inline-flex min-h-[40px] touch-manipulation items-center rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/20"
                >
                  Fechar
                </button>
              </div>
            </div>
          ) : null}
          {/* Custom styled subtitle overlay (always confined inside the video frame) */}
          {(tapSeekBadge || gestureHud) && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <span className="rounded-full bg-black/75 px-4 py-2 text-sm font-bold text-white shadow-lg">
                {gestureHud ?? tapSeekBadge}
              </span>
            </div>
          )}
          {nextEpCountdown !== null && hasNextEpisode && onNextEpisode && (
            <div className="absolute bottom-20 right-4 z-30 flex items-center gap-3 rounded-2xl border border-white/20 bg-black/85 px-4 py-3 text-xs text-white shadow-2xl backdrop-blur-md">
              <span className="font-semibold">Próximo episódio em {nextEpCountdown}s</span>
              <button
                type="button"
                disabled={isChangingEpisode}
                onClick={triggerNextEpisode}
                className="rounded-lg bg-[var(--primary)] px-3 py-1.5 font-bold text-white disabled:opacity-50"
              >
                Assistir Agora
              </button>
              <button
                type="button"
                onClick={() => setNextEpCountdown(null)}
                className="rounded-lg border border-white/20 px-2.5 py-1.5 text-white/80"
              >
                Cancelar
              </button>
            </div>
          )}
          {screenLocked && (
            <div className="absolute right-3 top-3 z-30">
              <button
                type="button"
                onClick={() => setScreenLocked(false)}
                aria-label="Desbloquear tela"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/25 bg-black/70 px-3 text-xs font-bold text-white shadow-lg backdrop-blur-sm"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Desbloquear</span>
              </button>
            </div>
          )}
          {(hasCustomSubtitleOverlay && visibleSubtitleLines.length > 0) ||
          (hasSecondarySubtitleOverlay && visibleSecondarySubtitleLines.length > 0) ? (
            <div
              aria-live="off"
              className={`pointer-events-none absolute inset-x-3 z-10 flex flex-col items-center gap-1 text-center transition-all duration-150 sm:inset-x-10 ${
                subtitleSettings.position === 'top'
                  ? 'top-3 sm:top-6'
                  : subtitleSettings.position === 'lower-mid'
                    ? isFullscreen
                      ? 'bottom-28 sm:bottom-32'
                      : 'bottom-10 sm:bottom-14'
                    : isFullscreen
                      ? controlsVisible || !playing
                        ? 'bottom-24 sm:bottom-28'
                        : 'bottom-6 sm:bottom-8'
                      : 'bottom-2.5 sm:bottom-4'
              }`}
            >
              {hasCustomSubtitleOverlay
                ? visibleSubtitleLines.map((line, lineIdx) => (
                    <span
                      key={`${lineIdx}-${line.slice(0, 24)}`}
                      className="max-w-4xl whitespace-pre-line rounded-md px-2 py-0.5 font-medium tracking-wide sm:px-2.5 sm:py-1"
                      style={getSubtitleStyleObject(subtitleSettings, isFullscreen)}
                    >
                      {line}
                    </span>
                  ))
                : null}
              {hasSecondarySubtitleOverlay
                ? visibleSecondarySubtitleLines.map((line, lineIdx) => (
                    <span
                      key={`sec-${lineIdx}-${line.slice(0, 24)}`}
                      data-testid="secondary-subtitle-line"
                      className="max-w-4xl whitespace-pre-line rounded-md px-2 py-0.5 font-medium tracking-wide opacity-85 sm:px-2.5 sm:py-1"
                      style={{
                        ...getSubtitleStyleObject(subtitleSettings, isFullscreen),
                        fontSize: '0.88em',
                      }}
                    >
                      {line}
                    </span>
                  ))
                : null}
            </div>
          ) : null}

          {/* Center play/pause button overlay (only when paused, or in fullscreen when controls are visible) */}
          {!screenLocked && (!playing || (isFullscreen && controlsVisible)) ? (
            <button
              type="button"
              disabled={screenLocked}
              onClick={(e) => {
                e.stopPropagation();
                if (screenLocked) return;
                togglePlay();
              }}
              aria-label={playing ? 'Pausar vídeo' : 'Reproduzir vídeo'}
              className="absolute left-1/2 top-1/2 z-10 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white shadow-[0_12px_40px_rgba(0,0,0,0.75)] backdrop-blur-md transition-all hover:scale-110 hover:bg-[var(--primary)]/90 sm:h-16 sm:w-16"
            >
              {playing ? (
                <Pause className="h-5 w-5 sm:h-7 sm:w-7" aria-hidden="true" />
              ) : (
                <Play className="ml-0.5 h-5 w-5 fill-current sm:ml-1 sm:h-7 sm:w-7" aria-hidden="true" />
              )}
            </button>
          ) : null}
          </div>

          {/* Subtitle customization popover (inside viewportRef only in fullscreen so it isn't clipped outside fullscreen) */}
          {isFullscreen && subtitlePanelOpen ? (
            <SubtitleSettingsPanel
              settings={subtitleSettings}
              onChange={handleSubtitleSettingsChange}
              onClose={() => setSubtitlePanelOpen(false)}
              availableSubtitles={subtitleOptions}
            />
          ) : null}

          {/* Responsive control bar: below video when not fullscreen (never covers video), floating overlay in fullscreen */}
          {!isNativePip ? (
          <div
            onClick={(e) => e.stopPropagation()}
            className={
              isFullscreen
                ? `absolute inset-x-0 bottom-0 z-20 space-y-1.5 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-3 pb-3 pt-8 transition-opacity duration-300 sm:space-y-2.5 sm:px-6 sm:pb-4 sm:pt-10 ${
                    !screenLocked && (controlsVisible || !playing || subtitlePanelOpen)
                      ? 'opacity-100'
                      : 'pointer-events-none opacity-0'
                  }`
                : `space-y-2 border-t border-white/10 bg-[#0a101e] px-3 py-2.5 sm:px-5 sm:py-3 ${
                    screenLocked ? 'pointer-events-none opacity-40' : ''
                  }`
            }
          >
            <div className="group flex items-center gap-3">
              <span className="w-12 text-right font-mono text-[11px] font-medium text-slate-200 drop-shadow">
                {formatClock(seekPreviewTime ?? currentTime)}
              </span>
              <div className="relative flex flex-1 items-center">
                <input
                  type="range"
                  aria-label="Progresso da reprodução"
                  min={0}
                  max={duration > 0 ? duration : 100}
                  step={1}
                  value={duration > 0 ? Math.min(seekPreviewTime ?? currentTime, duration) : 0}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    pendingSeekTargetRef.current = null;
                    pendingResumeTimeRef.current = null;
                    resumedOnceRef.current = true;
                    setSeekPreviewTime(next);
                    if (seekDebounceRef.current) clearTimeout(seekDebounceRef.current);
                    seekDebounceRef.current = setTimeout(() => {
                      if (videoRef.current) {
                        videoRef.current.currentTime = next;
                      }
                      setCurrentTime(next);
                      setSeekPreviewTime(null);
                    }, 180);
                  }}
                  className="h-1.5 w-full cursor-pointer rounded-full accent-[var(--primary)] transition-all group-hover:h-2 focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
                />
              </div>
              <span className="w-12 font-mono text-[11px] font-medium text-slate-300 drop-shadow">
                {formatClock(duration)}
              </span>
              {estimatedEndTime ? (
                <span
                  aria-label={`Termina às ${estimatedEndTime}`}
                  className="whitespace-nowrap font-mono text-[10px] font-medium text-slate-300/90 drop-shadow sm:text-[11px]"
                >
                  Termina às {estimatedEndTime}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 sm:gap-1.5">
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={playing ? 'Pausar' : 'Reproduzir'}
                  className="inline-flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] shadow-[0_6px_20px_-4px_rgba(104,123,255,0.85)] transition-transform hover:scale-105 hover:bg-[var(--primary-hover)] sm:h-10 sm:w-10"
                >
                  {playing ? (
                    <Pause className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                  ) : (
                    <Play className="ml-0.5 h-3.5 w-3.5 fill-current sm:h-4 sm:w-4" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => seekBy(-10)}
                  aria-label="Retroceder 10 segundos"
                  className="inline-flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center gap-1 rounded-full border border-white/15 bg-black/40 px-2 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/20 sm:h-9 sm:min-h-[36px] sm:min-w-0 sm:px-3"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">-10s</span>
                </button>
                <button
                  type="button"
                  onClick={() => seekBy(10)}
                  aria-label="Avançar 10 segundos"
                  className="inline-flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center gap-1 rounded-full border border-white/15 bg-black/40 px-2 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/20 sm:h-9 sm:min-h-[36px] sm:min-w-0 sm:px-3"
                >
                  <span className="hidden sm:inline">+10s</span>
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? 'Ativar som' : 'Silenciar'}
                  className="inline-flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center rounded-full border border-white/15 bg-black/40 text-white backdrop-blur-sm transition-colors hover:bg-white/20 sm:ml-1 sm:h-9 sm:w-9 sm:min-h-[36px] sm:min-w-[36px]"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  className="hidden w-20 cursor-pointer accent-[var(--gold)] sm:block"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-1 sm:gap-2">
                <button
                  type="button"
                  onClick={() => setSubtitlePanelOpen((prev) => !prev)}
                  aria-label="Personalizar legendas"
                  aria-pressed={subtitlePanelOpen}
                  title="Configurar legenda (atraso, cor, tamanho, fonte)"
                  className={`inline-flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center gap-1 rounded-lg border px-2 text-xs font-medium backdrop-blur-sm transition-colors sm:h-9 sm:min-h-[36px] sm:min-w-0 sm:gap-1.5 sm:px-2.5 ${
                    subtitlePanelOpen || subtitleSettings.delaySeconds !== 0
                      ? 'border-[var(--primary)] bg-[var(--primary)]/20 text-white'
                      : 'border-white/15 bg-black/40 text-slate-100 hover:bg-white/20'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden md:inline">Legenda</span>
                  {subtitleSettings.delaySeconds !== 0 ? (
                    <span className="font-mono text-[10px] text-[var(--gold)]">
                      {subtitleSettings.delaySeconds > 0
                        ? `+${subtitleSettings.delaySeconds}s`
                        : `${subtitleSettings.delaySeconds}s`}
                    </span>
                  ) : null}
                </button>
                {hasNextEpisode && onNextEpisode ? (
                  <Button
                    variant="primary"
                    className="min-h-[40px] touch-manipulation px-2.5 py-1 text-[11px] sm:h-9 sm:min-h-[36px] sm:px-3 sm:py-1.5 sm:text-xs"
                    disabled={isChangingEpisode}
                    onClick={triggerNextEpisode}
                  >
                    <span className="sm:hidden">Próx. ep</span>
                    <span className="hidden sm:inline">Próximo episódio</span>
                  </Button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setDlnaModalOpen(true)}
                  aria-label="Transmitir via DLNA ou TV"
                  title="Transmitir via Claquet Cast (Google Cast e DLNA)"
                  className={`inline-flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center gap-1 rounded-lg border px-2 text-xs font-medium backdrop-blur-sm transition-colors sm:h-9 sm:min-h-[36px] sm:min-w-0 sm:gap-1.5 sm:px-2.5 ${
                    castSession.status === 'connected'
                      ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                      : 'border-white/15 bg-black/40 text-slate-100 hover:bg-white/20'
                  }`}
                >
                  <Cast className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">
                    {castSession.status === 'connected' && castSession.device
                      ? castSession.device.friendlyName
                      : 'Cast / DLNA'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void toggleRotateScreen()}
                  aria-label="Rotacionar tela"
                  aria-pressed={isLandscapeLocked}
                  title={isLandscapeLocked ? 'Voltar para retrato' : 'Rotacionar para paisagem'}
                  className={`inline-flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center rounded-lg border backdrop-blur-sm transition-colors sm:hidden ${
                    isLandscapeLocked
                      ? 'border-[var(--primary)] bg-[var(--primary)]/25 text-white'
                      : 'border-white/15 bg-black/40 text-white hover:bg-white/20'
                  }`}
                >
                  <Smartphone
                    className={`h-3.5 w-3.5 transition-transform ${isLandscapeLocked ? 'rotate-0' : 'rotate-90'}`}
                    aria-hidden="true"
                  />
                </button>
                {((typeof document !== 'undefined' && document.pictureInPictureEnabled) ||
                  (typeof window !== 'undefined' &&
                    typeof (window as unknown as { ClaquetNativeApp?: { enterPip?: () => void } })
                      .ClaquetNativeApp?.enterPip === 'function')) && (
                  <button
                    type="button"
                    onClick={() => {
                      const nativeBridge = (
                        window as unknown as { ClaquetNativeApp?: { enterPip?: () => void } }
                      ).ClaquetNativeApp;
                      const v = videoRef.current as
                        | (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> })
                        | null;
                      if (
                        v &&
                        typeof document !== 'undefined' &&
                        document.pictureInPictureEnabled &&
                        typeof v.requestPictureInPicture === 'function'
                      ) {
                        void v.requestPictureInPicture().catch(() => {
                          nativeBridge?.enterPip?.();
                        });
                      } else {
                        nativeBridge?.enterPip?.();
                      }
                    }}
                    aria-label="Picture-in-Picture"
                    title="Picture-in-Picture (PiP)"
                    className="inline-flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center rounded-lg border border-white/15 bg-black/40 px-2 text-[11px] font-bold text-white backdrop-blur-sm transition-colors hover:bg-white/20 sm:h-9 sm:min-h-[36px] sm:min-w-0"
                  >
                    PiP
                  </button>
                )}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setMoreMenuOpen((prev) => !prev)}
                    aria-label="Mais controles"
                    aria-expanded={moreMenuOpen}
                    title="Mais controles (Velocidade, Zoom, Timer de sono, X-Ray, Bloquear tela)"
                    className={`inline-flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center gap-1 rounded-lg border px-2 text-xs font-medium backdrop-blur-sm transition-colors sm:h-9 sm:min-h-[36px] sm:min-w-0 sm:px-2.5 ${
                      moreMenuOpen
                        ? 'border-[var(--primary)] bg-[var(--primary)]/25 text-white'
                        : 'border-white/15 bg-black/40 text-slate-100 hover:bg-white/20'
                    }`}
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Mais</span>
                  </button>
                  <div
                    className={`absolute bottom-full right-0 z-30 mb-2 flex w-60 flex-col gap-1.5 rounded-xl border border-white/15 bg-[#0b1120]/95 p-2.5 text-xs text-slate-100 shadow-2xl backdrop-blur-xl transition-all ${
                      moreMenuOpen
                        ? 'pointer-events-auto translate-y-0 opacity-100'
                        : 'pointer-events-none translate-y-1 opacity-0'
                    }`}
                  >
                    {cast && cast.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setXrayOpen((prev) => !prev);
                          setMoreMenuOpen(false);
                        }}
                        aria-label="Elenco"
                        aria-pressed={xrayOpen}
                        title="Claquet X-Ray — Ver elenco"
                        className={`inline-flex min-h-[36px] w-full touch-manipulation items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                          xrayOpen
                            ? 'border-[var(--primary)] bg-[var(--primary)]/25 text-white'
                            : 'border-white/10 bg-white/5 text-slate-100 hover:bg-white/15'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Users className="h-3.5 w-3.5" aria-hidden="true" />
                          Elenco
                        </span>
                        <span className="text-[10px] text-slate-400">X-Ray</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={handleCycleZoomMode}
                      aria-label={`Zoom cinematográfico: ${PLAYER_ZOOM_LABELS[zoomMode]}`}
                      title={`Zoom cinematográfico (${PLAYER_ZOOM_LABELS[zoomMode]})`}
                      className={`inline-flex min-h-[36px] w-full touch-manipulation items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        zoomMode !== 'contain'
                          ? 'border-[var(--primary)] bg-[var(--primary)]/25 text-white'
                          : 'border-white/10 bg-white/5 text-slate-100 hover:bg-white/15'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Scan className="h-3.5 w-3.5" aria-hidden="true" />
                        Zoom
                      </span>
                      <span className="text-[11px] text-slate-300">{PLAYER_ZOOM_LABELS[zoomMode]}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCyclePlaybackRate}
                      aria-label="Velocidade de reprodução"
                      title="Alterar velocidade de reprodução"
                      className="inline-flex min-h-[36px] w-full touch-manipulation items-center justify-between rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-100 transition-colors hover:bg-white/15"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Gauge className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                        Velocidade
                      </span>
                      <span className="font-mono text-[11px] text-slate-200">{playbackRate}x</span>
                    </button>
                    <label className="inline-flex min-h-[36px] w-full items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-100">
                      <span className="inline-flex items-center gap-2">
                        <Moon className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                        Sono
                      </span>
                      <select
                        aria-label="Timer de sono"
                        value={sleepTimerMode}
                        onChange={(e) =>
                          setSleepTimerMode(
                            e.target.value as 'off' | '15' | '30' | '45' | '60' | 'episode',
                          )
                        }
                        className="bg-transparent text-right text-xs font-semibold text-slate-100 focus:outline-none"
                      >
                        <option value="off" className="bg-[#0a101e] text-white">
                          Off
                        </option>
                        <option value="15" className="bg-[#0a101e] text-white">
                          15 min
                        </option>
                        <option value="30" className="bg-[#0a101e] text-white">
                          30 min
                        </option>
                        <option value="45" className="bg-[#0a101e] text-white">
                          45 min
                        </option>
                        <option value="60" className="bg-[#0a101e] text-white">
                          60 min
                        </option>
                        <option value="episode" className="bg-[#0a101e] text-white">
                          Fim do ep.
                        </option>
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setControlsVisible(false);
                        setScreenLocked(true);
                      }}
                      aria-label="Bloquear tela contra toques acidentais"
                      title="Bloquear tela"
                      className="inline-flex min-h-[36px] w-full touch-manipulation items-center justify-between rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-100 transition-colors hover:bg-white/15"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                        Bloquear tela
                      </span>
                    </button>
                    {contentId ? (
                      <button
                        type="button"
                        disabled={sendingToTv}
                        onClick={() => {
                          setMoreMenuOpen(false);
                          void handleContinueOnTv();
                        }}
                        aria-label="Continuar na TV"
                        title="Continuar reprodução na Smart TV"
                        className="inline-flex min-h-[36px] w-full touch-manipulation items-center justify-between rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-100 transition-colors hover:bg-white/15 disabled:opacity-60"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Tv className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                          Continuar na TV
                        </span>
                      </button>
                    ) : null}
                    <Button
                      variant="secondary"
                      className="w-full justify-center px-2.5 py-1.5 text-xs"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        handleMarkComplete();
                      }}
                    >
                      Concluir e registrar sessão
                    </Button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
                  className="inline-flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center rounded-lg border border-white/15 bg-black/40 text-white backdrop-blur-sm transition-colors hover:bg-white/20 sm:h-9 sm:w-9 sm:min-h-[36px] sm:min-w-[36px]"
                >
                  {isFullscreen ? (
                    <Minimize className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                  ) : (
                    <Maximize className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </div>
          ) : null}

          <CineStreamDlnaModal
            open={dlnaModalOpen}
            onClose={() => setDlnaModalOpen(false)}
            title={subtitle ? `${title} · ${subtitle}` : title}
            streamUrl={activeSource.url}
            format={activeSource.format}
            subtitleUrl={activeSubtitleHttpUrl}
            posterUrl={posterUrl}
            currentTimeSeconds={currentTime}
            durationSeconds={duration}
            castMeta={castMeta}
            videoElement={videoRef.current}
            onCastStarted={() => {
              videoRef.current?.pause();
              setPlaying(false);
            }}
          />
        </div>
      )}
    </div>
    {!isFullscreen && subtitlePanelOpen ? (
      <div
        className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px]"
        onClick={() => setSubtitlePanelOpen(false)}
      >
        <SubtitleSettingsPanel
          settings={subtitleSettings}
          onChange={handleSubtitleSettingsChange}
          onClose={() => setSubtitlePanelOpen(false)}
          availableSubtitles={subtitleOptions}
        />
      </div>
    ) : null}
    {playerMenuOpen && activeSource.format !== 'IFRAME' ? (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[1px]"
        onClick={() => setPlayerMenuOpen(false)}
      >
        <div
          role="dialog"
          aria-label="Selecionar player"
          data-testid="cinestream-player-engine-menu"
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#0a101e] p-4 text-white shadow-2xl space-y-3"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-2">
              <MonitorPlay className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              <h3 className="text-sm font-bold">Selecionar Player</h3>
            </div>
            <button
              type="button"
              onClick={() => setPlayerMenuOpen(false)}
              aria-label="Fechar menu de player"
              className="rounded-lg border border-white/15 bg-white/5 p-1 text-slate-300 hover:bg-white/15"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <p className="text-[11px] text-slate-400">
            Ativo: <strong className="text-white">{getEngineDisplayLabel(activeEngine)}</strong>
          </p>

          {hasNativeAndroidBridge ? (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setActiveEngine('html5');
                  setPlayerMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold ${
                  activeEngine === 'html5'
                    ? 'border-[var(--primary)] bg-[var(--primary)]/20 text-white'
                    : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                <span>HTML5 (Integrado)</span>
                {activeEngine === 'html5' && (
                  <CheckCircle2 className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleLaunchAndroidEngine('exoplayer')}
                className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-left text-xs font-semibold text-white hover:bg-white/10"
              >
                <span>ExoPlayer (Nativo)</span>
                <ExternalLink className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void handleLaunchAndroidEngine('libvlc')}
                className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-left text-xs font-semibold text-white hover:bg-white/10"
              >
                <span>libVLC (Nativo)</span>
                <ExternalLink className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void handleLaunchAndroidEngine('external')}
                className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-left text-xs font-semibold text-white hover:bg-white/10"
              >
                <span>Player Externo (VLC / MX / MPV)</span>
                <ExternalLink className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  const vlcUrl = buildExternalWebPlayerUrl('vlc', activeSource.url);
                  if (typeof window !== 'undefined') {
                    window.location.href = vlcUrl;
                  }
                  showPlayerToast('Abrindo stream no VLC...');
                  setPlayerMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-left text-xs font-semibold text-white hover:bg-white/10"
              >
                <span>Abrir no VLC</span>
                <ExternalLink className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const mpvUrl = buildExternalWebPlayerUrl('mpv', activeSource.url);
                  if (typeof window !== 'undefined') {
                    window.location.href = mpvUrl;
                  }
                  showPlayerToast('Abrindo stream no MPV...');
                  setPlayerMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-left text-xs font-semibold text-white hover:bg-white/10"
              >
                <span>Abrir no MPV</span>
                <ExternalLink className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void handleCopyStreamUrl()}
                className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-left text-xs font-semibold text-white hover:bg-white/10"
              >
                <span>Copiar URL do Stream</span>
                <Copy className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
    ) : null}
    </>
  );
}
