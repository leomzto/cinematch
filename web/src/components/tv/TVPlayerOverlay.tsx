'use client';

import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import type HlsType from 'hls.js';
import type { MediaPlayerClass } from 'dashjs';
import {
  cleanupMediaEngines,
  mountDashPlayback,
  mountHlsPlayback,
} from '@/lib/playback-engine';
import {
  AlertTriangle,
  ArrowLeft,
  Captions,
  Check,
  Copy,
  ExternalLink,
  Layers,
  ListVideo,
  Loader2,
  Maximize2,
  MonitorPlay,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipForward,
  Star,
  Timer,
  Users,
} from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api';
import { getCinePartyState, updateCinePartyState } from '@/lib/social-api';
import {
  loadSubtitleSettings,
  saveSubtitleSettings,
} from '@/lib/cinestream-subtitle-settings';
import { isPtBrLanguage, normalizeStreamingLanguageCode } from '@claquet/shared';
import {
  fetchIntroMarkers,
  isSourcePtBrAudio,
  type CinestreamIntroMarker,
  type CinestreamSeasonInfo,
  type CinestreamSource,
  type TvRemoteCommand,
} from '@/lib/cinestream-api';
import { type InternalAudioTrackOption } from '@/lib/cinestream-player-utils';
import {
  getActiveSubtitleCues,
  probeStreamSource,
  type SubtitleCue,
} from '@/lib/cinestream-subtitle-settings';
import { loadSubtitleTrack } from '@/lib/subtitle-loader';
import {
  buildExternalWebPlayerUrl,
  clearSharedHlsRollingCache,
  detectPlayerPlatform,
  getAvailableEnginesForPlatform,
  getEngineDisplayLabel,
  getFallbackEngine,
  hasAndroidNativePlayerBridge,
  hasTizenAvPlay,
  launchAndroidExternalPlayer,
  launchAndroidNativePlayer,
  resolveEffectiveEngine,
  TizenAvPlayAdapter,
  type PlayerEngineId,
} from '@/lib/player-engine';
import {
  cancelNativePreDownload,
  evictNativePreDownload,
  isNativeDownloadPluginAvailable,
  startNativePreDownload,
} from '@/lib/native-downloads';
import {
  tmdbImageUrl,
  type TVCatalogRailItem,
  type TVPreferences,
} from './tv-types';

export interface TVPlayerCastMember {
  id?: number;
  name: string;
  character?: string | null;
  profilePath?: string | null;
}

export interface TVPlayerRelatedTitle {
  id: number;
  title: string;
  posterPath?: string | null;
  type?: string;
}

interface TVPlayerOverlayProps {
  contentId?: number;
  title: string;
  subtitle?: string;
  sources: CinestreamSource[];
  initialSourceIndex?: number;
  initialPositionSeconds?: number;
  seasons?: CinestreamSeasonInfo[];
  currentSeasonNumber?: number;
  currentEpisodeNumber?: number;
  cast?: TVPlayerCastMember[];
  relatedTitles?: TVPlayerRelatedTitle[];
  onQuickRate?: (rating: number) => void;
  onSelectRelatedTitle?: (item: TVPlayerRelatedTitle) => void;
  preferences: TVPreferences;
  screensaverBackdrops: TVCatalogRailItem[];
  onSelectEpisode?: (seasonNumber: number, episodeNumber: number) => void;
  onPrewarmNextEpisode?: (seasonNumber: number, episodeNumber: number) => void;
  onProgress?: (positionSeconds: number, durationSeconds: number) => void;
  cinePartyCode?: string | null;
  onClose: () => void;
}

type FocusZone = 'seekbar' | 'buttons' | 'drawer';
type DrawerType = 'none' | 'subtitles' | 'sources' | 'episodes' | 'cast' | 'player' | 'more';
type SubtitleSize = 'small' | 'medium' | 'large';
type SubtitleColor = 'white' | 'yellow';
type SubtitleBg = 'none' | 'medium' | 'solid';
type SleepTimerOption = 'off' | 15 | 30 | 60 | 'episode';
type VideoZoomMode = 'original' | 'cover' | 'zoom110';

const TV_ZOOM_STORAGE_KEY = 'claquet_tv_player_zoom';
const TV_WHAT_DID_HE_SAY_STORAGE_KEY = 'claquet:tv:what-did-he-say:v1';

const SEEK_COALESCE_MS = 450;
const SEEK_HOLD_INITIAL_DELAY_MS = 260;
const SEEK_HOLD_INTERVAL_MS = 150;
const SUBTITLE_DELAY_MIN = -10;
const SUBTITLE_DELAY_MAX = 10;
const SUBTITLE_DELAY_STEP = 0.5;

function formatSubtitleDelay(delaySeconds: number): string {
  const fixed = delaySeconds.toFixed(1);
  if (delaySeconds > 0) return `+${fixed}s`;
  return `${fixed}s`;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatEndsAtTime(remainingSeconds: number): string {
  const safeRemaining =
    Number.isFinite(remainingSeconds) && remainingSeconds > 0 ? remainingSeconds : 0;
  const endDate = new Date(Date.now() + safeRemaining * 1000);
  const hh = String(endDate.getHours()).padStart(2, '0');
  const mm = String(endDate.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function clampTime(targetSeconds: number, durationSeconds: number): number {
  if (!Number.isFinite(targetSeconds)) return 0;
  const max = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : targetSeconds;
  return Math.max(0, Math.min(max, targetSeconds));
}

export interface TVPlayerSeekBarHandle {
  syncTime: (timeSeconds: number, durationSeconds?: number) => void;
  seekBy: (deltaSeconds: number) => void;
  previewBy: (deltaSeconds: number) => void;
  commitSeek: () => void;
  seekTo: (targetSeconds: number, immediate?: boolean) => void;
  focus: () => void;
  getPosition: () => { currentTime: number; duration: number };
}

interface TVPlayerSeekBarProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  initialTime: number;
  focused: boolean;
  onFocusZone: () => void;
  onSeekCommitted?: (positionSeconds: number, durationSeconds: number) => void;
}

const TVPlayerSeekBar = memo(
  forwardRef<TVPlayerSeekBarHandle, TVPlayerSeekBarProps>(function TVPlayerSeekBar(
    { videoRef, initialTime, focused, onFocusZone, onSeekCommitted },
    ref,
  ) {
    const barRef = useRef<HTMLDivElement | null>(null);
    const currentTimeRef = useRef(initialTime);
    const durationRef = useRef(0);
    const pendingTargetRef = useRef<number | null>(null);
    const seekDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const draggingRef = useRef(false);

    const [currentTime, setCurrentTime] = useState(initialTime);
    const [duration, setDuration] = useState(0);
    const [optimisticTime, setOptimisticTime] = useState<number | null>(null);

    useEffect(() => {
      return () => {
        if (seekDebounceRef.current) clearTimeout(seekDebounceRef.current);
      };
    }, []);

    const applySeekToVideo = useCallback(
      (targetSeconds: number) => {
        const clamped = clampTime(targetSeconds, durationRef.current);
        const video = videoRef.current;
        if (video && Number.isFinite(clamped) && video.readyState > 0) {
          try {
            video.currentTime = clamped;
          } catch {
            // ignore seek error before metadata
          }
        }
        currentTimeRef.current = clamped;
        pendingTargetRef.current = null;
        setCurrentTime(clamped);
        setOptimisticTime(null);
        if (onSeekCommitted && durationRef.current > 0) {
          onSeekCommitted(clamped, durationRef.current);
        }
      },
      [videoRef, onSeekCommitted],
    );

    const scheduleSeek = useCallback(
      (targetSeconds: number, immediate = false) => {
        const clamped = clampTime(targetSeconds, durationRef.current);
        pendingTargetRef.current = clamped;
        setOptimisticTime(clamped);
        if (seekDebounceRef.current) {
          clearTimeout(seekDebounceRef.current);
          seekDebounceRef.current = null;
        }
        if (immediate) {
          applySeekToVideo(clamped);
          return;
        }
        seekDebounceRef.current = setTimeout(() => {
          seekDebounceRef.current = null;
          applySeekToVideo(clamped);
        }, SEEK_COALESCE_MS);
      },
      [applySeekToVideo],
    );

    useImperativeHandle(
      ref,
      () => ({
        syncTime(timeSeconds: number, durationSeconds?: number) {
          if (typeof durationSeconds === 'number' && Number.isFinite(durationSeconds)) {
            durationRef.current = durationSeconds;
            setDuration((prev) => (prev === durationSeconds ? prev : durationSeconds));
          }
          if (!draggingRef.current && pendingTargetRef.current === null) {
            const prevSec = Math.floor(currentTimeRef.current);
            const nextSec = Math.floor(timeSeconds);
            currentTimeRef.current = timeSeconds;
            if (nextSec !== prevSec) {
              setCurrentTime(timeSeconds);
            }
          }
        },
        seekBy(deltaSeconds: number) {
          const base = pendingTargetRef.current ?? currentTimeRef.current;
          scheduleSeek(base + deltaSeconds, false);
        },
        previewBy(deltaSeconds: number) {
          if (seekDebounceRef.current) {
            clearTimeout(seekDebounceRef.current);
            seekDebounceRef.current = null;
          }
          const base = pendingTargetRef.current ?? currentTimeRef.current;
          const clamped = clampTime(base + deltaSeconds, durationRef.current);
          pendingTargetRef.current = clamped;
          setOptimisticTime(clamped);
        },
        commitSeek() {
          if (seekDebounceRef.current) {
            clearTimeout(seekDebounceRef.current);
            seekDebounceRef.current = null;
          }
          if (pendingTargetRef.current !== null) {
            applySeekToVideo(pendingTargetRef.current);
          }
        },
        seekTo(targetSeconds: number, immediate = false) {
          scheduleSeek(targetSeconds, immediate);
        },
        focus() {
          barRef.current?.focus();
        },
        getPosition() {
          return {
            currentTime: pendingTargetRef.current ?? currentTimeRef.current,
            duration: durationRef.current,
          };
        },
      }),
      [applySeekToVideo, scheduleSeek],
    );

    const computeTargetFromClientX = useCallback((clientX: number): number => {
      const el = barRef.current;
      if (!el || durationRef.current <= 0) return 0;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return ratio * durationRef.current;
    }, []);

    const displayedTime = optimisticTime !== null ? optimisticTime : currentTime;
    const progressPct =
      duration > 0 ? Math.min(100, Math.max(0, (displayedTime / duration) * 100)) : 0;

    return (
      <div className="space-y-1.5">
        <div
          ref={barRef}
          tabIndex={0}
          role="slider"
          data-tv-seekbar-focused={focused ? 'true' : undefined}
          aria-label="Barra de progresso do vídeo"
          aria-valuemin={0}
          aria-valuemax={Math.floor(duration)}
          aria-valuenow={Math.floor(displayedTime)}
          onFocus={onFocusZone}
          onPointerDown={(e) => {
            draggingRef.current = true;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore pointer capture errors
            }
            onFocusZone();
            scheduleSeek(computeTargetFromClientX(e.clientX), false);
          }}
          onPointerMove={(e) => {
            if (!draggingRef.current) return;
            scheduleSeek(computeTargetFromClientX(e.clientX), false);
          }}
          onPointerUp={(e) => {
            if (!draggingRef.current) return;
            draggingRef.current = false;
            try {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {
              // ignore
            }
            scheduleSeek(computeTargetFromClientX(e.clientX), true);
          }}
          onPointerCancel={() => {
            if (!draggingRef.current) return;
            draggingRef.current = false;
            if (pendingTargetRef.current !== null) {
              scheduleSeek(pendingTargetRef.current, true);
            }
          }}
          onMouseDown={(e) => {
            if (typeof window !== 'undefined' && 'PointerEvent' in window) return;
            draggingRef.current = true;
            onFocusZone();
            scheduleSeek(computeTargetFromClientX(e.clientX), false);
          }}
          onMouseMove={(e) => {
            if (typeof window !== 'undefined' && 'PointerEvent' in window) return;
            if (!draggingRef.current) return;
            scheduleSeek(computeTargetFromClientX(e.clientX), false);
          }}
          onMouseUp={(e) => {
            if (typeof window !== 'undefined' && 'PointerEvent' in window) return;
            if (!draggingRef.current) return;
            draggingRef.current = false;
            scheduleSeek(computeTargetFromClientX(e.clientX), true);
          }}
          className={`group relative flex h-8 cursor-pointer touch-none items-center rounded-full px-1 outline-none transition ${
            focused ? 'ring-2 ring-[#0064FF] bg-[#0f172a]/90 shadow-[0_0_20px_rgba(0,100,255,0.75)]' : ''
          }`}
        >
          <div className={`relative w-full rounded-full bg-white/30 ${focused ? 'h-3.5' : 'h-2.5'}`}>
            <div
              data-testid="tv-seekbar-fill"
              className="h-full w-full rounded-full bg-[#0064FF]"
              style={{
                transform: `scaleX(${Math.max(0, Math.min(1, progressPct / 100))})`,
                transformOrigin: 'left center',
              }}
            />
            <div
              className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full bg-white transition-transform ${
                focused
                  ? 'h-6 w-6 border-4 border-[#0064FF] shadow-[0_0_18px_rgba(0,100,255,0.95)]'
                  : 'h-4 w-4 shadow-lg group-hover:scale-125'
              }`}
              style={{ left: `${progressPct}%` }}
            />
          </div>
        </div>
        <div className="flex items-center justify-start text-sm sm:text-base font-bold tabular-nums text-white">
          <span className="rounded-lg bg-black/75 px-2.5 py-0.5 shadow-lg">
            {formatTime(displayedTime)} / {formatTime(duration)}
          </span>
          {duration > 0 && (
            <span
              data-testid="tv-ends-at"
              className="ml-2 rounded-lg bg-black/60 px-2.5 py-0.5 text-xs sm:text-sm font-semibold text-slate-300 shadow-lg"
            >
              Termina às {formatEndsAtTime(Math.max(0, duration - displayedTime))}
            </span>
          )}
        </div>
      </div>
    );
  }),
);

export function TVPlayerOverlay({
  contentId,
  title,
  subtitle,
  sources,
  initialSourceIndex = 0,
  initialPositionSeconds = 0,
  seasons = [],
  currentSeasonNumber,
  currentEpisodeNumber,
  cast = [],
  relatedTitles = [],
  onQuickRate,
  onSelectRelatedTitle,
  preferences,
  screensaverBackdrops,
  onSelectEpisode,
  onPrewarmNextEpisode,
  onProgress,
  cinePartyCode,
  onClose,
}: TVPlayerOverlayProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<HlsType | null>(null);
  const dashRef = useRef<MediaPlayerClass | null>(null);
  const hideHudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seekBarRef = useRef<TVPlayerSeekBarHandle | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hudButtonsBarRef = useRef<HTMLDivElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const origCueTimesRef = useRef<WeakMap<TextTrackCue, { start: number; end: number }>>(new WeakMap());
  const seekHoldRef = useRef<{
    direction: -1 | 1;
    startedAt: number;
    delayTimer: ReturnType<typeof setTimeout> | null;
    repeatTimer: ReturnType<typeof setInterval> | null;
  } | null>(null);
  const lastSavedProgressAtRef = useRef(0);
  const initialPositionRef = useRef(initialPositionSeconds);
  initialPositionRef.current = initialPositionSeconds;
  const resumeOverridePositionRef = useRef<number | null>(null);
  const pendingSeekTargetRef = useRef<number | null>(
    initialPositionSeconds > 3 ? initialPositionSeconds : null,
  );
  const sourceLoadedMetaRef = useRef(false);
  const pausedAtRef = useRef<number | null>(null);
  const longPauseRetriesRef = useRef(0);
  const longPauseStallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bufferClearedRef = useRef(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const playbackRateRef = useRef<number>(1);
  playbackRateRef.current = playbackRate;
  const [nightModeAudio, setNightModeAudio] = useState(false);
  const [sleepTimerOption, setSleepTimerOption] = useState<SleepTimerOption>('off');
  const [sleepRemainingSeconds, setSleepRemainingSeconds] = useState<number | null>(null);
  const [videoZoomMode, setVideoZoomMode] = useState<VideoZoomMode>(() => {
    try {
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem(TV_ZOOM_STORAGE_KEY) : null;
      if (saved === 'cover' || saved === 'zoom110' || saved === 'original') return saved;
    } catch {
      // ignore storage errors
    }
    return 'original';
  });
  const [playerToast, setPlayerToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const preNightVolumeRef = useRef<number>(1);
  const nightModeSoftFallbackRef = useRef(false);
  const [postPlayOpen, setPostPlayOpen] = useState(false);
  const [postPlayRating, setPostPlayRating] = useState<number | null>(null);
  const postPlayRef = useRef<HTMLDivElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const compressorRef = useRef<DynamicsCompressorNode | null>(null);
  const mediaSourceRef = useRef<MediaElementAudioSourceNode | null>(null);

  const showPlayerToast = useCallback((message: string) => {
    setPlayerToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      setPlayerToast(null);
    }, 3000);
  }, []);

  const cycleVideoZoom = useCallback(() => {
    const order: VideoZoomMode[] = ['original', 'cover', 'zoom110'];
    setVideoZoomMode((prev) => {
      const next = order[(order.indexOf(prev) + 1) % order.length];
      try {
        window.localStorage.setItem(TV_ZOOM_STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (longPauseStallTimerRef.current) clearTimeout(longPauseStallTimerRef.current);
      if (nightModeSoftFallbackRef.current && videoRef.current) {
        try {
          videoRef.current.volume = preNightVolumeRef.current;
        } catch {
          // ignore
        }
        nightModeSoftFallbackRef.current = false;
      }
      try {
        mediaSourceRef.current?.disconnect();
        compressorRef.current?.disconnect();
        void audioCtxRef.current?.close().catch(() => {});
      } catch {
        // ignore audio context cleanup errors
      }
      mediaSourceRef.current = null;
      compressorRef.current = null;
      audioCtxRef.current = null;
      void cancelNativePreDownload();
      void clearSharedHlsRollingCache();
    };
  }, []);

  const [activeSourceIndex, setActiveSourceIndex] = useState(initialSourceIndex);
  const playerPlatform = useMemo(() => detectPlayerPlatform(), []);
  const availableEngines = useMemo(
    () => getAvailableEnginesForPlatform(playerPlatform),
    [playerPlatform],
  );
  const [activeEngine, setActiveEngine] = useState<PlayerEngineId>(() => {
    if (
      (playerPlatform === 'android-tv' || playerPlatform === 'android-mobile') &&
      preferences.externalPlayerMode === 'always' &&
      hasAndroidNativePlayerBridge()
    ) {
      return 'external';
    }
    return resolveEffectiveEngine(preferences.preferredPlayerEngine, playerPlatform);
  });
  const avplayRef = useRef<TizenAvPlayAdapter | null>(null);
  const nativeLaunchInFlightRef = useRef(false);
  const isAndroidNativeActive =
    (activeEngine === 'exoplayer' || activeEngine === 'libvlc' || activeEngine === 'external') &&
    hasAndroidNativePlayerBridge();
  const isTizenAvPlayActive = activeEngine === 'avplay' && hasTizenAvPlay();
  const [sourceAvailability, setSourceAvailability] = useState<
    Record<number, 'checking' | 'ok' | 'unavailable'>
  >({});
  const sourceAvailabilityRef = useRef<Record<number, 'checking' | 'ok' | 'unavailable'>>({});
  sourceAvailabilityRef.current = sourceAvailability;
  const [internalAudioTracks, setInternalAudioTracks] = useState<InternalAudioTrackOption[]>([]);
  const [selectedInternalAudioIndex, setSelectedInternalAudioIndex] = useState<number | null>(null);
  const [playing, setPlaying] = useState(true);
  const [buffering, setBuffering] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hudVisible, setHudVisible] = useState(true);
  const hudVisibleRef = useRef(true);
  hudVisibleRef.current = hudVisible;
  const [focusZone, setFocusZone] = useState<FocusZone>('buttons');
  const [focusedBtnIndex, setFocusedBtnIndex] = useState(0);
  const [activeDrawer, setActiveDrawer] = useState<DrawerType>('none');
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(preferences.subtitleLanguage !== 'off');
  const [selectedSubtitleIndex, setSelectedSubtitleIndex] = useState(0);
  const [secondarySubtitleIndex, setSecondarySubtitleIndex] = useState<number | null>(null);
  const [activeSecondarySubtitleLines, setActiveSecondarySubtitleLines] = useState<string[]>([]);
  const lastSecondarySubtitleTextRef = useRef<string>('');
  const [subtitleSize, setSubtitleSize] = useState<SubtitleSize>(() => {
    if (typeof window !== 'undefined' && window.localStorage.getItem('claquet:subtitle-settings:v1')) {
      const saved = loadSubtitleSettings();
      if (saved.size === 'sm') return 'small';
      if (saved.size === 'lg' || saved.size === 'xl') return 'large';
      if (saved.size === 'md') return 'medium';
    }
    return preferences.subtitleSize === 'sm' ? 'small' : preferences.subtitleSize === 'lg' ? 'large' : 'medium';
  });
  const [subtitleColor, setSubtitleColor] = useState<SubtitleColor>(() => {
    if (typeof window !== 'undefined' && window.localStorage.getItem('claquet:subtitle-settings:v1')) {
      const saved = loadSubtitleSettings();
      return saved.color.toLowerCase() === '#facc15' ? 'yellow' : 'white';
    }
    return 'white';
  });
  const [subtitleBg, setSubtitleBg] = useState<SubtitleBg>(() => {
    if (typeof window !== 'undefined' && window.localStorage.getItem('claquet:subtitle-settings:v1')) {
      const saved = loadSubtitleSettings();
      if (saved.background === 'none') return 'none';
      if (saved.background === 'solid') return 'solid';
    }
    return 'medium';
  });
  const [whatDidHeSayEnabled, setWhatDidHeSayEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(TV_WHAT_DID_HE_SAY_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [whatDidHeSayTempActive, setWhatDidHeSayTempActive] = useState(false);
  const [whatDidHeSayTrackIndex, setWhatDidHeSayTrackIndex] = useState(0);
  const whatDidHeSayTimerRef = useRef<number | null>(null);
  const [subtitleDelaySeconds, setSubtitleDelaySeconds] = useState<number>(() => {
    if (typeof window !== 'undefined' && window.localStorage.getItem('claquet:subtitle-settings:v1')) {
      const saved = loadSubtitleSettings();
      if (typeof saved.delaySeconds === 'number') return saved.delaySeconds;
    }
    return preferences.subtitleOffsetSec ?? 0;
  });

  useEffect(() => {
    const current = loadSubtitleSettings();
    saveSubtitleSettings({
      ...current,
      size: subtitleSize === 'small' ? 'sm' : subtitleSize === 'large' ? 'lg' : 'md',
      color: subtitleColor === 'yellow' ? '#facc15' : '#ffffff',
      background: subtitleBg === 'none' ? 'none' : subtitleBg === 'solid' ? 'solid' : 'semi',
      delaySeconds: subtitleDelaySeconds,
    });
  }, [subtitleSize, subtitleColor, subtitleBg, subtitleDelaySeconds]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(TV_WHAT_DID_HE_SAY_STORAGE_KEY, whatDidHeSayEnabled ? 'true' : 'false');
    } catch {
      // ignore storage errors
    }
  }, [whatDidHeSayEnabled]);

  useEffect(() => {
    if (subtitlesEnabled && whatDidHeSayTempActive) {
      setWhatDidHeSayTempActive(false);
      if (whatDidHeSayTimerRef.current !== null) {
        window.clearTimeout(whatDidHeSayTimerRef.current);
        whatDidHeSayTimerRef.current = null;
      }
    }
  }, [subtitlesEnabled, whatDidHeSayTempActive]);

  useEffect(() => {
    return () => {
      if (whatDidHeSayTimerRef.current !== null) {
        window.clearTimeout(whatDidHeSayTimerRef.current);
        whatDidHeSayTimerRef.current = null;
      }
    };
  }, []);

  const prevEpisodeKeyRef = useRef(`${currentSeasonNumber ?? 0}-${currentEpisodeNumber ?? 0}`);
  useEffect(() => {
    const epKey = `${currentSeasonNumber ?? 0}-${currentEpisodeNumber ?? 0}`;
    const episodeChanged = prevEpisodeKeyRef.current !== epKey;
    prevEpisodeKeyRef.current = epKey;

    setActiveSourceIndex(initialSourceIndex);
    setErrorMsg(null);
    setNextEpCountdown(null);
    setShowSkipIntro(false);
    setPostPlayOpen(false);
    setPostPlayRating(null);
    retriedAfterPauseRef.current = false;
    isChangingEpisodeRef.current = false;
    if (episodeChanged) {
      lastKnownPositionRef.current = 0;
      resumeOverridePositionRef.current = null;
      lastSavedProgressAtRef.current = 0;
    }
  }, [sources, initialSourceIndex, currentSeasonNumber, currentEpisodeNumber]);

  useEffect(() => {
    if (sources.length <= 1) {
      setSourceAvailability({});
      return;
    }
    let cancelled = false;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const initial: Record<number, 'checking' | 'ok' | 'unavailable'> = {};
    sources.forEach((_, idx) => {
      initial[idx] = idx === activeSourceIndex ? 'ok' : 'checking';
    });
    setSourceAvailability(initial);

    void Promise.all(
      sources.map(async (src, idx) => {
        if (idx === activeSourceIndex || src.format === 'IFRAME') {
          if (!cancelled) {
            setSourceAvailability((prev) => ({ ...prev, [idx]: 'ok' }));
          }
          return;
        }
        const status = await probeStreamSource(src, controller?.signal).catch(() => 'unknown');
        if (!cancelled) {
          setSourceAvailability((prev) => ({
            ...prev,
            [idx]: status === 'broken' ? 'unavailable' : 'ok',
          }));
        }
      }),
    );

    return () => {
      cancelled = true;
      controller?.abort();
    };
  }, [sources, activeSourceIndex]);
  const [parsedSubtitleCues, setParsedSubtitleCues] = useState<Record<number, SubtitleCue[]>>({});
  const [convertedTrackUrls, setConvertedTrackUrls] = useState<Record<number, string>>({});
  const [activeSubtitleLines, setActiveSubtitleLines] = useState<string[]>([]);
  const lastSubtitleTextRef = useRef<string>('');
  const [nextEpCountdown, setNextEpCountdown] = useState<number | null>(null);
  const nextEpCountdownRef = useRef<number | null>(null);
  nextEpCountdownRef.current = nextEpCountdown;
  const [showSkipIntro, setShowSkipIntro] = useState(false);
  const showSkipIntroRef = useRef(false);
  showSkipIntroRef.current = showSkipIntro;
  const [introMarker, setIntroMarker] = useState<CinestreamIntroMarker | null>(null);
  const introMarkerRef = useRef<CinestreamIntroMarker | null>(null);
  introMarkerRef.current = introMarker;
  const [skipWindowKind, setSkipWindowKind] = useState<'intro' | 'recap' | null>(null);
  const autoSkippedIntroKeyRef = useRef<string | null>(null);
  const autoSkipIntroRef = useRef(Boolean(preferences.autoSkipIntro));
  autoSkipIntroRef.current = Boolean(preferences.autoSkipIntro);
  const skipIntroSecondsRef = useRef(Math.max(10, preferences.skipIntroSeconds || 85));
  skipIntroSecondsRef.current = Math.max(10, preferences.skipIntroSeconds || 85);
  const dismissedEpisodeKeyRef = useRef<string | null>(null);
  const isChangingEpisodeRef = useRef(false);
  const lastKnownPositionRef = useRef(0);
  const [reloadNonce, setReloadNonce] = useState(0);
  const retriedAfterPauseRef = useRef(false);
  const currentEpisodeKey =
    typeof currentSeasonNumber === 'number' && typeof currentEpisodeNumber === 'number'
      ? `S${currentSeasonNumber}E${currentEpisodeNumber}`
      : null;
  const [screensaverActive, setScreensaverActive] = useState(false);
  const screensaverActiveRef = useRef(false);
  screensaverActiveRef.current = screensaverActive;
  const [screensaverSlide, setScreensaverSlide] = useState(0);
  const [clockText, setClockText] = useState('');
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [exitConfirmIndex, setExitConfirmIndex] = useState<0 | 1>(0);
  const exitConfirmCancelRef = useRef<HTMLButtonElement>(null);
  const exitConfirmLeaveRef = useRef<HTMLButtonElement>(null);

  const activeSource = sources[activeSourceIndex] ?? null;
  const subtitleTracks = activeSource?.subtitleTracks ?? [];
  const prewarmedNextEpKeyRef = useRef<string | null>(null);

  useEffect(() => {
    prewarmedNextEpKeyRef.current = null;
  }, [currentSeasonNumber, currentEpisodeNumber]);

  useEffect(() => {
    const url = activeSource?.url?.trim();
    if (!url || !/^https?:\/\//i.test(url) || activeSource?.format === 'IFRAME') return;
    if (isNativeDownloadPluginAvailable()) {
      const headers = (activeSource as CinestreamSource & { headers?: Record<string, string> })
        .headers;
      void startNativePreDownload({ url, ...(headers ? { headers } : {}) });
    }
  }, [activeSource]);

  const nextEpisode = useMemo(() => {
    if (!seasons.length || typeof currentSeasonNumber !== 'number' || typeof currentEpisodeNumber !== 'number') {
      return null;
    }
    const seasonObj = seasons.find((s) => s.seasonNumber === currentSeasonNumber);
    if (!seasonObj) return null;
    const sortedEpisodes = [...seasonObj.episodes].sort((a, b) => a.episodeNumber - b.episodeNumber);
    const nextInSeason = sortedEpisodes.find((ep) => ep.episodeNumber > currentEpisodeNumber);
    if (nextInSeason) {
      return { seasonNumber: currentSeasonNumber, episodeNumber: nextInSeason.episodeNumber, name: nextInSeason.name };
    }
    const sortedSeasons = [...seasons].sort((a, b) => a.seasonNumber - b.seasonNumber);
    const nextSeason = sortedSeasons.find((s) => s.seasonNumber > currentSeasonNumber && s.episodes.length > 0);
    if (nextSeason) {
      const firstEp = [...nextSeason.episodes].sort((a, b) => a.episodeNumber - b.episodeNumber)[0];
      return { seasonNumber: nextSeason.seasonNumber, episodeNumber: firstEp.episodeNumber, name: firstEp.name };
    }
    return null;
  }, [seasons, currentSeasonNumber, currentEpisodeNumber]);

  const maybePrewarmNextEpisode = useCallback(
    (currentTime: number, duration: number) => {
      if (!nextEpisode || !onPrewarmNextEpisode) return;
      const shouldPrewarm =
        (duration > 60 && duration - currentTime <= 150) ||
        (duration > 0 && currentTime / duration >= 0.85);
      if (!shouldPrewarm) return;
      const key = `${nextEpisode.seasonNumber}:${nextEpisode.episodeNumber}`;
      if (prewarmedNextEpKeyRef.current !== key) {
        prewarmedNextEpKeyRef.current = key;
        onPrewarmNextEpisode(nextEpisode.seasonNumber, nextEpisode.episodeNumber);
      }
    },
    [nextEpisode, onPrewarmNextEpisode],
  );
  const maybePrewarmNextEpisodeRef = useRef(maybePrewarmNextEpisode);
  maybePrewarmNextEpisodeRef.current = maybePrewarmNextEpisode;

  const showEpisodesButton = seasons.length > 0;
  const showCastButton = cast.length > 0;
  const showNextEpisodeButton = Boolean(nextEpisode && onSelectEpisode);
  const episodesBtnIndex = showEpisodesButton ? 5 : -1;
  const moreBtnIndex = 5 + (showEpisodesButton ? 1 : 0);
  const nextEpisodeBtnIndex = showNextEpisodeButton ? moreBtnIndex + 1 : -1;
  const totalButtons = moreBtnIndex + 1 + (showNextEpisodeButton ? 1 : 0);

  useEffect(() => {
    buttonRefs.current.length = totalButtons;
    setFocusedBtnIndex((idx) => (idx >= totalButtons ? Math.max(0, totalButtons - 1) : idx));
  }, [totalButtons]);

  useEffect(() => {
    setSecondarySubtitleIndex(null);
    lastSecondarySubtitleTextRef.current = '';
    setActiveSecondarySubtitleLines([]);
    const tracks = activeSource?.subtitleTracks ?? [];
    if (tracks.length === 0) {
      setSelectedSubtitleIndex(0);
      return;
    }
    const pref = preferences.subtitleLanguage.toLowerCase();
    const prefIdx =
      pref !== 'off'
        ? tracks.findIndex((t) => {
            const code = t.code.toLowerCase();
            return code === pref || (pref.startsWith('pt') && code.startsWith('pt')) || code.startsWith(pref);
          })
        : -1;
    if (prefIdx >= 0) {
      setSelectedSubtitleIndex(prefIdx);
      return;
    }
    const defaultIdx = tracks.findIndex((t) => t.isDefault);
    setSelectedSubtitleIndex(defaultIdx >= 0 ? defaultIdx : 0);
  }, [activeSource, preferences.subtitleLanguage]);

  useEffect(() => {
    const createdBlobUrls: string[] = [];
    const tracks = activeSource?.subtitleTracks ?? [];
    if (tracks.length === 0) {
      setParsedSubtitleCues({});
      setConvertedTrackUrls({});
      lastSubtitleTextRef.current = '';
      setActiveSubtitleLines([]);
      return undefined;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let cancelled = false;
    const apiBaseUrl = getApiBaseUrl();

    void (async () => {
      const nextCues: Record<number, SubtitleCue[]> = {};
      const nextUrls: Record<number, string> = {};

      await Promise.all(
        tracks.map(async (sub, idx) => {
          if (!sub.url) return;
          try {
            const loaded = await loadSubtitleTrack(
              sub.url,
              apiBaseUrl,
              controller ? controller.signal : undefined,
              { fallbackProxyOnError: true },
            );
            if (cancelled) {
              if (loaded.blobUrl) URL.revokeObjectURL(loaded.blobUrl);
              return;
            }
            if (loaded.cues.length > 0) {
              nextCues[idx] = loaded.cues;
            }
            if (loaded.blobUrl) {
              createdBlobUrls.push(loaded.blobUrl);
              nextUrls[idx] = loaded.blobUrl;
            }
          } catch {
            // Mantém fallback via <track src={sub.url}> caso o fetch falhe
          }
        }),
      );

      if (!cancelled) {
        setParsedSubtitleCues(nextCues);
        setConvertedTrackUrls(nextUrls);
      }
    })();

    return () => {
      cancelled = true;
      controller?.abort();
      for (const blobUrl of createdBlobUrls) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [activeSource, reloadNonce]);

  const triggerWhatDidHeSayIfNeeded = useCallback(() => {
    if (subtitlesEnabled || !whatDidHeSayEnabled) return;
    const tracks = activeSource?.subtitleTracks ?? [];
    if (tracks.length === 0) return;
    const ptIdx = tracks.findIndex(
      (t) => /^(pt|por|pt-br)/i.test(t.code) || /portugu[eê]s|pt-br/i.test(t.label ?? ''),
    );
    setWhatDidHeSayTrackIndex(ptIdx >= 0 ? ptIdx : selectedSubtitleIndex);
    setWhatDidHeSayTempActive(true);
    if (whatDidHeSayTimerRef.current !== null) {
      window.clearTimeout(whatDidHeSayTimerRef.current);
    }
    whatDidHeSayTimerRef.current = window.setTimeout(() => {
      whatDidHeSayTimerRef.current = null;
      setWhatDidHeSayTempActive(false);
    }, 15000);
  }, [subtitlesEnabled, whatDidHeSayEnabled, activeSource, selectedSubtitleIndex]);

  const refreshActiveSubtitleOverlay = useCallback(
    (timeSeconds: number) => {
      const effectiveSubtitlesEnabled = subtitlesEnabled || whatDidHeSayTempActive;
      if (!effectiveSubtitlesEnabled) {
        if (lastSubtitleTextRef.current !== '') {
          lastSubtitleTextRef.current = '';
          setActiveSubtitleLines([]);
        }
        if (lastSecondarySubtitleTextRef.current !== '') {
          lastSecondarySubtitleTextRef.current = '';
          setActiveSecondarySubtitleLines([]);
        }
        return;
      }
      const effectiveTrackIndex = subtitlesEnabled ? selectedSubtitleIndex : whatDidHeSayTrackIndex;
      const cues = parsedSubtitleCues[effectiveTrackIndex] ?? [];
      if (cues.length === 0) {
        if (lastSubtitleTextRef.current !== '') {
          lastSubtitleTextRef.current = '';
          setActiveSubtitleLines([]);
        }
      } else {
        const lines = getActiveSubtitleCues(cues, timeSeconds, subtitleDelaySeconds);
        const joined = lines.join('\n');
        if (joined !== lastSubtitleTextRef.current) {
          lastSubtitleTextRef.current = joined;
          setActiveSubtitleLines(lines);
        }
      }

      if (subtitlesEnabled && secondarySubtitleIndex !== null && secondarySubtitleIndex !== selectedSubtitleIndex) {
        const secCues = parsedSubtitleCues[secondarySubtitleIndex] ?? [];
        const secLines =
          secCues.length > 0 ? getActiveSubtitleCues(secCues, timeSeconds, subtitleDelaySeconds) : [];
        const secJoined = secLines.join('\n');
        if (secJoined !== lastSecondarySubtitleTextRef.current) {
          lastSecondarySubtitleTextRef.current = secJoined;
          setActiveSecondarySubtitleLines(secLines);
        }
      } else if (lastSecondarySubtitleTextRef.current !== '') {
        lastSecondarySubtitleTextRef.current = '';
        setActiveSecondarySubtitleLines([]);
      }
    },
    [
      subtitlesEnabled,
      whatDidHeSayTempActive,
      whatDidHeSayTrackIndex,
      parsedSubtitleCues,
      selectedSubtitleIndex,
      secondarySubtitleIndex,
      subtitleDelaySeconds,
    ],
  );

  useEffect(() => {
    refreshActiveSubtitleOverlay(videoRef.current?.currentTime ?? 0);
  }, [refreshActiveSubtitleOverlay]);

  const syncVideoSubtitles = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.textTracks) return;
    const hasCustomCues =
      subtitlesEnabled && (parsedSubtitleCues[selectedSubtitleIndex]?.length ?? 0) > 0;
    const tracks = video.textTracks;
    for (let i = 0; i < tracks.length; i += 1) {
      const track = tracks[i];
      if (!track) continue;
      const shouldShow = subtitlesEnabled && i === selectedSubtitleIndex;
      // Quando o overlay customizado está ativo (funciona em Android TV/Tizen/webOS sem bloqueio de <track> cross-origin), ocultamos o cue nativo para evitar legenda duplicada
      track.mode = shouldShow ? (hasCustomCues ? 'hidden' : 'showing') : 'disabled';
      if (track.cues) {
        for (let c = 0; c < track.cues.length; c += 1) {
          const cue = track.cues[c];
          if (!cue) continue;
          let orig = origCueTimesRef.current.get(cue);
          if (!orig) {
            orig = { start: cue.startTime, end: cue.endTime };
            origCueTimesRef.current.set(cue, orig);
          }
          const nextStart = Math.max(0, orig.start + subtitleDelaySeconds);
          const nextEnd = Math.max(nextStart + 0.1, orig.end + subtitleDelaySeconds);
          if (Math.abs(cue.startTime - nextStart) > 0.01 || Math.abs(cue.endTime - nextEnd) > 0.01) {
            cue.startTime = nextStart;
            cue.endTime = nextEnd;
          }
        }
      }
    }
  }, [subtitlesEnabled, selectedSubtitleIndex, subtitleDelaySeconds, parsedSubtitleCues]);

  useEffect(() => {
    syncVideoSubtitles();
  }, [syncVideoSubtitles, activeSource]);

  useEffect(() => {
    const video = videoRef.current;
    const textTracks = video?.textTracks;
    if (!textTracks) return;
    const onTrackChange = () => syncVideoSubtitles();
    textTracks.addEventListener?.('addtrack', onTrackChange);
    textTracks.addEventListener?.('change', onTrackChange);
    return () => {
      textTracks.removeEventListener?.('addtrack', onTrackChange);
      textTracks.removeEventListener?.('change', onTrackChange);
    };
  }, [syncVideoSubtitles]);

  const showHudTemporarily = useCallback(() => {
    if (screensaverActiveRef.current) {
      screensaverActiveRef.current = false;
      setScreensaverActive(false);
    }
    if (!hudVisibleRef.current) {
      hudVisibleRef.current = true;
      setHudVisible(true);
    }
    if (hideHudTimerRef.current) clearTimeout(hideHudTimerRef.current);
    if (activeDrawer === 'none' && playing) {
      hideHudTimerRef.current = setTimeout(() => {
        hudVisibleRef.current = false;
        setHudVisible(false);
      }, 3500);
    }
  }, [activeDrawer, playing]);

  // Garante auto-hide mesmo quando HUD já está visível ao iniciar playback, fechar drawer ou focar botões
  useEffect(() => {
    if (hideHudTimerRef.current) {
      clearTimeout(hideHudTimerRef.current);
      hideHudTimerRef.current = null;
    }
    if (!hudVisible || !playing || activeDrawer !== 'none' || screensaverActive || exitConfirmOpen || postPlayOpen) {
      return undefined;
    }
    hideHudTimerRef.current = setTimeout(() => {
      setHudVisible(false);
    }, 3500);
    return () => {
      if (hideHudTimerRef.current) {
        clearTimeout(hideHudTimerRef.current);
        hideHudTimerRef.current = null;
      }
    };
  }, [hudVisible, playing, activeDrawer, screensaverActive, exitConfirmOpen, postPlayOpen]);

  useEffect(() => {
    if (!postPlayOpen) return;
    const rafId = requestAnimationFrame(() => {
      const container = postPlayRef.current;
      if (!container) return;
      const firstBtn = container.querySelector<HTMLButtonElement>('button:not(:disabled)');
      firstBtn?.focus();
    });
    return () => cancelAnimationFrame(rafId);
  }, [postPlayOpen]);

  useEffect(() => {
    if (!exitConfirmOpen) return;
    const target = exitConfirmIndex === 0 ? exitConfirmCancelRef.current : exitConfirmLeaveRef.current;
    target?.focus();
  }, [exitConfirmOpen, exitConfirmIndex]);

  // OLED Anti-Burn-in: após 3 min pausado, ativa screensaver minimalista
  useEffect(() => {
    if (playing) {
      setScreensaverActive(false);
      return;
    }
    const timer = setTimeout(() => {
      setHudVisible(false);
      setScreensaverActive(true);
    }, 180_000);
    return () => clearTimeout(timer);
  }, [playing]);

  useEffect(() => {
    if (!screensaverActive) return;
    const updateClock = () => {
      const d = new Date();
      setClockText(
        `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
      );
    };
    updateClock();
    const slideTimer = setInterval(() => {
      setScreensaverSlide((p) => p + 1);
      updateClock();
    }, 8000);
    return () => clearInterval(slideTimer);
  }, [screensaverActive]);

  const applyPendingSeek = useCallback((video: HTMLVideoElement) => {
    const target = pendingSeekTargetRef.current;
    if (target === null || target <= 3) return;
    if (Math.abs(video.currentTime - target) <= 8) {
      return;
    }
    try {
      const dur = video.duration;
      const clamped =
        Number.isFinite(dur) && dur > 0 ? Math.min(target, Math.max(0, dur - 2)) : target;
      video.currentTime = clamped;
      if (Math.abs(video.currentTime - target) <= 8) {
        pendingSeekTargetRef.current = null;
        resumeOverridePositionRef.current = null;
      }
    } catch {
      // ignore if media is not seekable yet; will retry on loadeddata/canplay/playing
    }
  }, []);

  const clearPendingSeek = useCallback(() => {
    pendingSeekTargetRef.current = null;
    resumeOverridePositionRef.current = null;
  }, []);

  const recoverStreamInPlace = useCallback((savedPos: number): boolean => {
    if (longPauseRetriesRef.current >= 3) return false;
    longPauseRetriesRef.current += 1;
    if (savedPos > 3) {
      resumeOverridePositionRef.current = savedPos;
      pendingSeekTargetRef.current = savedPos;
    }
    setReloadNonce((n) => n + 1);
    return true;
  }, []);

  const handleSourceFailure = useCallback(() => {
    setBuffering(false);
    isChangingEpisodeRef.current = false;
    const video = videoRef.current;
    const savedPos =
      video && video.currentTime > 3 ? video.currentTime : lastKnownPositionRef.current;
    const wasLongPause =
      pausedAtRef.current !== null && Date.now() - pausedAtRef.current > 60_000;
    if (savedPos > 3) {
      resumeOverridePositionRef.current = savedPos;
      pendingSeekTargetRef.current = savedPos;
      if (wasLongPause && longPauseRetriesRef.current < 3) {
        retriedAfterPauseRef.current = true;
        longPauseRetriesRef.current += 1;
        setReloadNonce((n) => n + 1);
        return;
      }
      if (!retriedAfterPauseRef.current) {
        retriedAfterPauseRef.current = true;
        setReloadNonce((n) => n + 1);
        return;
      }
    }
    let nextIdx = activeSourceIndex + 1;
    while (
      nextIdx < sources.length &&
      sourceAvailabilityRef.current[nextIdx] === 'unavailable'
    ) {
      nextIdx += 1;
    }
    if (nextIdx < sources.length) {
      setActiveSourceIndex(nextIdx);
      return;
    }
    const providerLabel = activeSource?.providerName ?? 'atual';
    setErrorMsg(`Falha ao carregar fonte (${providerLabel}). Troque de fonte no menu.`);
  }, [activeSource?.providerName, activeSourceIndex, sources.length]);

  const handleSourceFailureRef = useRef(handleSourceFailure);
  handleSourceFailureRef.current = handleSourceFailure;

  const copyStreamUrl = useCallback(
    async (url: string) => {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url);
        } else if (typeof document !== 'undefined') {
          const ta = document.createElement('textarea');
          ta.value = url;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }
        showPlayerToast('URL do stream copiada!');
      } catch {
        showPlayerToast('Não foi possível copiar a URL do stream.');
      }
    },
    [showPlayerToast],
  );

  const handleSwitchEngine = useCallback(
    (nextEngine: PlayerEngineId) => {
      const video = videoRef.current;
      const savedPos =
        video && Number.isFinite(video.currentTime) && video.currentTime > 3
          ? video.currentTime
          : lastKnownPositionRef.current;
      if (savedPos > 3) {
        resumeOverridePositionRef.current = savedPos;
        pendingSeekTargetRef.current = savedPos;
      }
      if (onProgress && savedPos > 0) {
        const dur =
          video && Number.isFinite(video.duration) && video.duration > 0
            ? video.duration
            : seekBarRef.current?.getPosition().duration ?? 0;
        lastSavedProgressAtRef.current = Date.now();
        onProgress(savedPos, dur);
      }
      if (avplayRef.current) {
        try {
          avplayRef.current.destroy();
        } catch {
          // ignore
        }
        avplayRef.current = null;
      }
      setErrorMsg(null);
      setActiveEngine(nextEngine);
      setActiveDrawer('none');
      setFocusZone('buttons');
      showPlayerToast(`Player: ${getEngineDisplayLabel(nextEngine)}`);
    },
    [onProgress, showPlayerToast],
  );

  // Android Native / External Player launch
  useEffect(() => {
    if (!isAndroidNativeActive || !activeSource || activeSource.format === 'IFRAME') {
      return undefined;
    }
    if (nativeLaunchInFlightRef.current) return undefined;
    nativeLaunchInFlightRef.current = true;
    let cancelled = false;

    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
      } catch {
        // ignore
      }
    }

    const startPos =
      resumeOverridePositionRef.current !== null
        ? resumeOverridePositionRef.current
        : lastKnownPositionRef.current > 3
          ? lastKnownPositionRef.current
          : initialPositionRef.current;
    const startPositionMs = Math.max(0, Math.floor(startPos * 1000));
    const autoFallback = preferences.autoFallbackPlayer !== false;
    const subtitles = activeSource.subtitleTracks
      .filter((s) => Boolean(s.url))
      .map((s) => ({ url: s.url!, label: s.label, language: s.code }));

    setBuffering(true);
    setErrorMsg(null);

    const run = async () => {
      try {
        const res =
          activeEngine === 'external'
            ? await launchAndroidExternalPlayer({
                url: activeSource.url,
                title,
                subtitle,
                startPositionMs,
                subtitles,
              })
            : await launchAndroidNativePlayer({
                engine: activeEngine === 'libvlc' ? 'libvlc' : 'exoplayer',
                url: activeSource.url,
                title,
                subtitle,
                format: activeSource.format,
                startPositionMs,
                subtitles,
              });

        if (cancelled) return;
        setBuffering(false);

        const posSec = Math.max(0, (res.positionMs ?? 0) / 1000);
        const durSec = Math.max(0, (res.durationMs ?? 0) / 1000);

        if (res.returnedProgress || posSec > 0 || durSec > 0) {
          lastKnownPositionRef.current = posSec;
          resumeOverridePositionRef.current = posSec;
          pendingSeekTargetRef.current = posSec;
          seekBarRef.current?.syncTime(posSec, durSec);
          if (onProgress && (durSec > 0 || posSec > 0)) {
            lastSavedProgressAtRef.current = Date.now();
            onProgress(res.completed && durSec > 0 ? durSec : posSec, durSec);
          }
        }

        if (activeEngine === 'external') {
          if (!res.returnedProgress) {
            showPlayerToast('Player externo não retornou o progresso para sincronização.');
          }
          if (!res.launched && autoFallback) {
            setActiveEngine('html5');
            return;
          }
          setActiveEngine('html5');
          setPlaying(false);
          showHudTemporarily();
          return;
        }

        if (!res.launched || res.error) {
          if (autoFallback) {
            const fallback = getFallbackEngine(activeEngine, playerPlatform) ?? 'html5';
            if (startPos > 3) {
              resumeOverridePositionRef.current = startPos;
              pendingSeekTargetRef.current = startPos;
            }
            showPlayerToast(
              `${getEngineDisplayLabel(activeEngine)} indisponível. Alternando para ${getEngineDisplayLabel(fallback)}...`,
            );
            setActiveEngine(fallback);
          } else {
            setErrorMsg(res.error || 'Falha ao abrir o player nativo.');
          }
          return;
        }

        if (res.completed) {
          if (activeSource?.url) {
            void evictNativePreDownload(activeSource.url);
          }
          void clearSharedHlsRollingCache();
        }

        if (res.completed && nextEpisode && preferences.autoplayNextEpisode && onSelectEpisode) {
          onSelectEpisode(nextEpisode.seasonNumber, nextEpisode.episodeNumber);
          return;
        }
        onClose();
      } catch (err) {
        if (cancelled) return;
        setBuffering(false);
        if (autoFallback) {
          const fallback = getFallbackEngine(activeEngine, playerPlatform) ?? 'html5';
          if (startPos > 3) {
            resumeOverridePositionRef.current = startPos;
            pendingSeekTargetRef.current = startPos;
          }
          showPlayerToast(`Alternando automaticamente para ${getEngineDisplayLabel(fallback)}...`);
          setActiveEngine(fallback);
        } else {
          setErrorMsg(err instanceof Error ? err.message : 'Falha ao iniciar player nativo.');
        }
      } finally {
        nativeLaunchInFlightRef.current = false;
      }
    };

    void run();

    return () => {
      cancelled = true;
      nativeLaunchInFlightRef.current = false;
    };
  }, [
    isAndroidNativeActive,
    activeEngine,
    activeSource,
    title,
    subtitle,
    preferences.autoFallbackPlayer,
    preferences.autoplayNextEpisode,
    playerPlatform,
    onProgress,
    onSelectEpisode,
    nextEpisode,
    onClose,
    showPlayerToast,
    showHudTemporarily,
  ]);

  // Samsung Tizen AVPlay
  const avplaySuspendedRef = useRef(false);
  const refreshActiveSubtitleOverlayRef = useRef(refreshActiveSubtitleOverlay);
  refreshActiveSubtitleOverlayRef.current = refreshActiveSubtitleOverlay;
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const onSelectEpisodeRef = useRef(onSelectEpisode);
  onSelectEpisodeRef.current = onSelectEpisode;
  const nextEpisodeRef = useRef(nextEpisode);
  nextEpisodeRef.current = nextEpisode;
  const autoplayNextEpisodeRef = useRef(preferences.autoplayNextEpisode);
  autoplayNextEpisodeRef.current = preferences.autoplayNextEpisode;
  const sleepTimerOptionRef = useRef(sleepTimerOption);
  sleepTimerOptionRef.current = sleepTimerOption;
  const showPlayerToastRef = useRef(showPlayerToast);
  showPlayerToastRef.current = showPlayerToast;
  const autoFallbackPlayerRef = useRef(preferences.autoFallbackPlayer !== false);
  autoFallbackPlayerRef.current = preferences.autoFallbackPlayer !== false;
  const seasonsLengthRef = useRef(seasons.length);
  seasonsLengthRef.current = seasons.length;
  const currentEpisodeKeyRef = useRef(currentEpisodeKey);
  currentEpisodeKeyRef.current = currentEpisodeKey;
  hudVisibleRef.current = hudVisible;
  const errorMsgRef = useRef(errorMsg);
  errorMsgRef.current = errorMsg;
  const isTizenAvPlayActiveRef = useRef(isTizenAvPlayActive);
  isTizenAvPlayActiveRef.current = isTizenAvPlayActive;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const cinePartySyncingRef = useRef(false);
  const lastCinePartyReactionRef = useRef<string | null>(null);
  const currentSeasonNumberRef = useRef(currentSeasonNumber);
  currentSeasonNumberRef.current = currentSeasonNumber;
  const currentEpisodeNumberRef = useRef(currentEpisodeNumber);
  currentEpisodeNumberRef.current = currentEpisodeNumber;

  useEffect(() => {
    lastCinePartyReactionRef.current = null;
    if (!cinePartyCode) return undefined;
    let cancelled = false;

    const pollOnce = async () => {
      if (cancelled || (typeof document !== 'undefined' && document.hidden)) return;
      try {
        const remote = await getCinePartyState(cinePartyCode);
        if (cancelled || !remote) return;

        const video = videoRef.current;
        const useAvPlay = isTizenAvPlayActiveRef.current && Boolean(avplayRef.current);
        const localPos = useAvPlay
          ? lastKnownPositionRef.current
          : (video?.currentTime ?? lastKnownPositionRef.current);

        cinePartySyncingRef.current = true;
        try {
          if (
            typeof remote.positionSeconds === 'number' &&
            Number.isFinite(remote.positionSeconds) &&
            Math.abs(remote.positionSeconds - localPos) > 2.5
          ) {
            if (useAvPlay && avplayRef.current) {
              avplayRef.current.seekTo(Math.max(0, Math.round(remote.positionSeconds * 1000)));
            } else if (video) {
              video.currentTime = remote.positionSeconds;
              seekBarRef.current?.syncTime(remote.positionSeconds);
            }
          }

          if (typeof remote.isPlaying === 'boolean') {
            const localIsPlaying = useAvPlay
              ? playingRef.current
              : video
                ? !video.paused
                : playingRef.current;
            if (remote.isPlaying !== localIsPlaying) {
              if (useAvPlay && avplayRef.current) {
                if (remote.isPlaying) {
                  avplayRef.current.play();
                  setPlaying(true);
                } else {
                  avplayRef.current.pause();
                  setPlaying(false);
                }
              } else if (video) {
                if (remote.isPlaying) {
                  void Promise.resolve(video.play()).catch(() => {});
                } else {
                  video.pause();
                }
              }
            }
          }
        } finally {
          cinePartySyncingRef.current = false;
        }

        if (remote.lastReaction && remote.lastReaction !== lastCinePartyReactionRef.current) {
          lastCinePartyReactionRef.current = remote.lastReaction;
          showPlayerToastRef.current(remote.lastReaction);
        }
      } catch {
        // ignore transient CineParty polling errors
      }
    };

    const intervalId = setInterval(() => {
      void pollOnce();
    }, 2500);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [cinePartyCode]);

  useEffect(() => {
    setIntroMarker(null);
    setSkipWindowKind(null);
    autoSkippedIntroKeyRef.current = null;
    if (typeof contentId !== 'number' || !Number.isFinite(contentId) || contentId <= 0) {
      return undefined;
    }
    let cancelled = false;
    void fetchIntroMarkers(contentId, currentSeasonNumber, currentEpisodeNumber)
      .then((marker) => {
        if (!cancelled && marker) {
          setIntroMarker(marker);
        }
      })
      .catch(() => {
        // Never block playback if intro marker lookup fails
      });
    return () => {
      cancelled = true;
    };
  }, [contentId, currentSeasonNumber, currentEpisodeNumber]);

  const evaluateSkipIntroAtPosition = useCallback(
    (posSec: number) => {
      const marker = introMarkerRef.current;
      let activeWindow: {
        kind: 'intro' | 'recap';
        endSec: number;
        isFallback: boolean;
      } | null = null;

      if (
        marker &&
        marker.recapStartSec != null &&
        marker.recapEndSec != null &&
        marker.recapEndSec > marker.recapStartSec &&
        posSec >= marker.recapStartSec &&
        posSec < marker.recapEndSec
      ) {
        activeWindow = { kind: 'recap', endSec: marker.recapEndSec, isFallback: false };
      } else if (
        marker &&
        marker.introEndSec > marker.introStartSec &&
        posSec >= marker.introStartSec &&
        posSec < marker.introEndSec
      ) {
        activeWindow = { kind: 'intro', endSec: marker.introEndSec, isFallback: false };
      } else if (!marker && seasonsLengthRef.current > 0 && posSec >= 30 && posSec <= 180) {
        activeWindow = {
          kind: 'intro',
          endSec: posSec + skipIntroSecondsRef.current,
          isFallback: true,
        };
      }

      if (activeWindow) {
        const autoKey = `${contentId ?? 'local'}:${currentEpisodeKeyRef.current ?? 'movie'}:${activeWindow.kind}`;
        if (autoSkipIntroRef.current && autoSkippedIntroKeyRef.current !== autoKey) {
          autoSkippedIntroKeyRef.current = autoKey;
          clearPendingSeek();
          const targetSec = activeWindow.isFallback
            ? posSec + skipIntroSecondsRef.current
            : activeWindow.endSec;
          seekBarRef.current?.seekTo(targetSec, true);
          if (showSkipIntroRef.current) {
            setShowSkipIntro(false);
          }
          setSkipWindowKind(null);
          showPlayerToast(
            activeWindow.kind === 'recap'
              ? 'Recap pulado automaticamente'
              : 'Abertura pulada automaticamente',
          );
          return;
        }
        if (!showSkipIntroRef.current) {
          setShowSkipIntro(true);
        }
        setSkipWindowKind((prev) => (prev === activeWindow.kind ? prev : activeWindow.kind));
      } else {
        if (showSkipIntroRef.current) {
          setShowSkipIntro(false);
        }
        setSkipWindowKind((prev) => (prev === null ? prev : null));
      }
    },
    [contentId, clearPendingSeek, showPlayerToast],
  );
  const evaluateSkipIntroAtPositionRef = useRef(evaluateSkipIntroAtPosition);
  evaluateSkipIntroAtPositionRef.current = evaluateSkipIntroAtPosition;

  useEffect(() => {
    if (!isTizenAvPlayActive) return undefined;
    const onAvPlaySubtitle = (ev: Event) => {
      const text = (ev as CustomEvent<{ text?: string }>).detail?.text ?? '';
      const lines = text ? text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
      if (lastSubtitleTextRef.current !== text) {
        lastSubtitleTextRef.current = text;
        setActiveSubtitleLines(lines);
      }
    };
    window.addEventListener('claquet:avplay-subtitle', onAvPlaySubtitle);
    return () => {
      window.removeEventListener('claquet:avplay-subtitle', onAvPlaySubtitle);
    };
  }, [isTizenAvPlayActive]);

  useEffect(() => {
    if (!isTizenAvPlayActive || !activeSource || activeSource.format === 'IFRAME') {
      if (avplayRef.current) {
        try {
          avplayRef.current.destroy();
        } catch {
          // ignore
        }
        avplayRef.current = null;
      }
      return undefined;
    }

    let cancelled = false;
    const autoFallback = autoFallbackPlayerRef.current;
    const startPos =
      resumeOverridePositionRef.current !== null
        ? resumeOverridePositionRef.current
        : lastKnownPositionRef.current > 3
          ? lastKnownPositionRef.current
          : initialPositionRef.current;

    setBuffering(true);
    setErrorMsg(null);

    const adapter = new TizenAvPlayAdapter({
      onBufferingStart: () => {
        if (!cancelled) setBuffering(true);
      },
      onBufferingComplete: () => {
        if (!cancelled) {
          isChangingEpisodeRef.current = false;
          setBuffering(false);
          setPlaying(true);
        }
      },
      onProgress: (currentMs: number, durationMs: number) => {
        if (cancelled) return;
        const posSec = Math.max(0, currentMs / 1000);
        const durSec = Math.max(0, durationMs / 1000);
        lastKnownPositionRef.current = posSec;
        seekBarRef.current?.syncTime(posSec, durSec);
        refreshActiveSubtitleOverlayRef.current(posSec);
        maybePrewarmNextEpisodeRef.current(posSec, durSec);
        evaluateSkipIntroAtPositionRef.current(posSec);
        const now = Date.now();
        if (onProgressRef.current && durSec > 0 && now - lastSavedProgressAtRef.current >= 5_000) {
          lastSavedProgressAtRef.current = now;
          onProgressRef.current(posSec, durSec);
        }
        if (
          nextEpisodeRef.current &&
          autoplayNextEpisodeRef.current &&
          sleepTimerOptionRef.current !== 'episode' &&
          durSec > 60 &&
          !isChangingEpisodeRef.current
        ) {
          const remaining = Math.ceil(durSec - posSec);
          if (
            remaining <= 20 &&
            remaining > 0 &&
            nextEpCountdownRef.current === null &&
            dismissedEpisodeKeyRef.current !== currentEpisodeKeyRef.current
          ) {
            setNextEpCountdown(Math.min(10, remaining));
          } else if (remaining > 22 && nextEpCountdownRef.current !== null) {
            setNextEpCountdown(null);
          }
        }
      },
      onEnded: () => {
        if (cancelled) return;
        if (activeSource?.url) {
          void evictNativePreDownload(activeSource.url);
        }
        void clearSharedHlsRollingCache();
        const dur = seekBarRef.current?.getPosition().duration ?? 0;
        if (onProgressRef.current && dur > 0) {
          lastSavedProgressAtRef.current = Date.now();
          onProgressRef.current(dur, dur);
        }
        if (sleepTimerOptionRef.current === 'episode') {
          try {
            adapter.pause();
          } catch {
            // ignore
          }
          setPlaying(false);
          setNextEpCountdown(null);
          setSleepTimerOption('off');
          setSleepRemainingSeconds(null);
          showHudTemporarily();
        } else if (nextEpisodeRef.current && autoplayNextEpisodeRef.current && onSelectEpisodeRef.current) {
          if (!isChangingEpisodeRef.current) {
            isChangingEpisodeRef.current = true;
            onSelectEpisodeRef.current(
              nextEpisodeRef.current.seasonNumber,
              nextEpisodeRef.current.episodeNumber,
            );
          }
        } else {
          setPlaying(false);
          setHudVisible(false);
          setPostPlayOpen(true);
        }
      },
      onError: (_code: string, errMsg: string) => {
        if (cancelled) return;
        isChangingEpisodeRef.current = false;
        setBuffering(false);
        const savedPos = lastKnownPositionRef.current;
        try {
          adapter.destroy();
        } catch {
          // ignore
        }
        avplayRef.current = null;
        if (autoFallback) {
          if (savedPos > 3) {
            resumeOverridePositionRef.current = savedPos;
            pendingSeekTargetRef.current = savedPos;
          }
          showPlayerToastRef.current('AVPlay falhou. Alternando para HTML5...');
          setActiveEngine('html5');
        } else {
          setErrorMsg(errMsg || 'Erro na reprodução AVPlay.');
        }
      },
    });
    avplayRef.current = adapter;

    void adapter
      .openAndPlay(
        {
          url: activeSource.url,
          format: activeSource.format,
          title,
          subtitle,
          subtitles: activeSource.subtitleTracks
            ?.filter((s): s is typeof s & { url: string } => typeof s.url === 'string' && s.url.length > 0)
            .map((s) => ({
              url: s.url,
              label: s.label,
              code: s.code,
              language: s.code,
              format: s.format,
            })),
        },
        Math.max(0, Math.floor(startPos * 1000)),
      )
      .catch(() => {
      if (cancelled) return;
      if (autoFallback) {
        if (startPos > 3) {
          resumeOverridePositionRef.current = startPos;
          pendingSeekTargetRef.current = startPos;
        }
        showPlayerToastRef.current('AVPlay indisponível. Alternando para HTML5...');
        setActiveEngine('html5');
      } else {
        setErrorMsg('Falha ao iniciar reprodução via AVPlay.');
      }
    });

    return () => {
      cancelled = true;
      try {
        adapter.destroy();
      } catch {
        // ignore
      }
      if (avplayRef.current === adapter) {
        avplayRef.current = null;
      }
    };
  }, [isTizenAvPlayActive, activeSource, reloadNonce]);

  // Carrega stream (HLS.js ou nativo)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeSource) return;
    if (isAndroidNativeActive || isTizenAvPlayActive) {
      cleanupMediaEngines(video, hlsRef, dashRef, undefined, false);
      return;
    }

    let cancelled = false;
    let mp4OnMeta: (() => void) | null = null;
    bufferClearedRef.current = false;
    setErrorMsg(null);
    setBuffering(true);
    setInternalAudioTracks([]);
    setSelectedInternalAudioIndex(null);

    // Reset Night Mode ao trocar fonte para evitar áudio mudo em streams cross-origin sem CORS
    setNightModeAudio(false);
    if (nightModeSoftFallbackRef.current) {
      try {
        video.volume = preNightVolumeRef.current;
      } catch {
        // ignore
      }
      nightModeSoftFallbackRef.current = false;
    }
    try {
      if (mediaSourceRef.current && audioCtxRef.current) {
        mediaSourceRef.current.disconnect();
        compressorRef.current?.disconnect();
        mediaSourceRef.current.connect(audioCtxRef.current.destination);
      }
    } catch {
      // ignore
    }

    cleanupMediaEngines(video, hlsRef, dashRef, undefined, false);

    const onEngineFatalError = () => {
      if (cancelled) return;
      handleSourceFailureRef.current();
    };

    const startPos =
      resumeOverridePositionRef.current !== null
        ? resumeOverridePositionRef.current
        : initialPositionRef.current;
    sourceLoadedMetaRef.current = false;
    if (startPos > 3) {
      pendingSeekTargetRef.current = startPos;
    } else {
      pendingSeekTargetRef.current = null;
    }

    const seekAndPlay = () => {
      sourceLoadedMetaRef.current = true;
      applyPendingSeek(video);
      video.playbackRate = playbackRateRef.current;
      void video.play().catch(() => {});
    };

    const setup = async () => {
      const lowerUrl = activeSource.url.toLowerCase();
      const isDash = activeSource.format === 'DASH' || lowerUrl.includes('.mpd');
      if (isDash) {
        await mountDashPlayback({
          video,
          url: activeSource.url,
          dashRef,
          isCancelled: () => cancelled,
          onAudioTracks: setInternalAudioTracks,
          onSelectedAudioIndex: setSelectedInternalAudioIndex,
          onFatalError: onEngineFatalError,
          onStreamInitialized: seekAndPlay,
          autoSelectPtBr: preferences.preferredAudioMode !== 'legendado',
          startPositionSeconds: startPos > 3 ? startPos : undefined,
        });
        return;
      }

      const isHls = activeSource.format === 'HLS' || lowerUrl.includes('.m3u8');
      if (isHls && !video.canPlayType('application/vnd.apple.mpegurl')) {
        await mountHlsPlayback({
          video,
          url: activeSource.url,
          hlsRef,
          isCancelled: () => cancelled,
          onAudioTracks: setInternalAudioTracks,
          onSelectedAudioIndex: setSelectedInternalAudioIndex,
          onFatalError: onEngineFatalError,
          onManifestParsed: seekAndPlay,
          onNativeFallback: seekAndPlay,
          autoSelectPtBr: preferences.preferredAudioMode !== 'legendado',
          startPositionSeconds: startPos > 3 ? startPos : undefined,
        });
        const isLowSpecTv =
          typeof document !== 'undefined' &&
          document.documentElement.dataset.tvLowSpec === 'true';
        if (isLowSpecTv && hlsRef.current?.config) {
          hlsRef.current.config.maxBufferLength = 15;
          hlsRef.current.config.backBufferLength = 10;
        }
        return;
      }

      video.src = activeSource.url;
      video.load();
      const onMeta = () => {
        sourceLoadedMetaRef.current = true;
        applyPendingSeek(video);
        video.playbackRate = playbackRateRef.current;
        const nativeTracks = (
          video as HTMLVideoElement & {
            audioTracks?: {
              length: number;
              [i: number]: { id?: string; label?: string; language?: string; enabled: boolean };
            };
          }
        ).audioTracks;
        if (nativeTracks && nativeTracks.length > 0) {
          const mapped: InternalAudioTrackOption[] = [];
          let enabledIdx: number | null = null;
          for (let i = 0; i < nativeTracks.length; i += 1) {
            const t = nativeTracks[i];
            if (!t) continue;
            const code = normalizeStreamingLanguageCode(t.language, t.label) || t.language || 'und';
            const label = t.label || code.toUpperCase();
            mapped.push({
              id: `native-${t.id ?? i}`,
              index: i,
              engine: 'native',
              code,
              label,
              isDubbed: isPtBrLanguage(code, label),
            });
            if (t.enabled) enabledIdx = i;
          }
          setInternalAudioTracks(mapped);
          setSelectedInternalAudioIndex(enabledIdx);
        }
        video.removeEventListener('loadedmetadata', onMeta);
        mp4OnMeta = null;
      };
      mp4OnMeta = onMeta;
      video.addEventListener('loadedmetadata', onMeta);
      void video.play().catch(() => {});
    };

    void setup();

    return () => {
      cancelled = true;
      if (mp4OnMeta) {
        video.removeEventListener('loadedmetadata', mp4OnMeta);
        mp4OnMeta = null;
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (dashRef.current) {
        try {
          dashRef.current.reset();
        } catch {
          // ignore
        }
        dashRef.current = null;
      }
    };
  }, [activeSource, reloadNonce, isAndroidNativeActive, isTizenAvPlayActive]);

  const handleSeekCommitted = useCallback(
    (positionSeconds: number, durationSeconds: number) => {
      clearPendingSeek();
      if (isTizenAvPlayActive && avplayRef.current) {
        avplayRef.current.seekTo(Math.max(0, Math.round(positionSeconds * 1000)));
      }
      if (onProgress && durationSeconds > 0) {
        lastSavedProgressAtRef.current = Date.now();
        onProgress(positionSeconds, durationSeconds);
      }
      if (cinePartyCode && !cinePartySyncingRef.current) {
        void updateCinePartyState(cinePartyCode, { positionSeconds }).catch(() => {});
      }
    },
    [onProgress, clearPendingSeek, isTizenAvPlayActive, cinePartyCode],
  );

  const handleFocusSeekZone = useCallback(() => {
    setFocusZone('seekbar');
  }, []);

  const resumePlaybackWithLongPauseGuard = useCallback(
    (video: HTMLVideoElement) => {
      const savedPos =
        video.currentTime > 3 ? video.currentTime : lastKnownPositionRef.current;
      const wasLongPause =
        pausedAtRef.current !== null && Date.now() - pausedAtRef.current > 60_000;
      if (
        bufferClearedRef.current ||
        (!video.currentSrc && !video.getAttribute('src') && activeSource)
      ) {
        bufferClearedRef.current = false;
        if (savedPos > 3) {
          resumeOverridePositionRef.current = savedPos;
          pendingSeekTargetRef.current = savedPos;
        }
        setReloadNonce((n) => n + 1);
        return;
      }
      if (longPauseStallTimerRef.current) {
        clearTimeout(longPauseStallTimerRef.current);
        longPauseStallTimerRef.current = null;
      }
      const startPosBeforePlay = video.currentTime;
      const playPromise = video.play();
      if (wasLongPause) {
        longPauseStallTimerRef.current = setTimeout(() => {
          longPauseStallTimerRef.current = null;
          const v = videoRef.current;
          if (!v) return;
          if (v.paused || (v.readyState < 3 && Math.abs(v.currentTime - startPosBeforePlay) < 0.25)) {
            recoverStreamInPlace(savedPos);
          }
        }, 5000);
      }
      void Promise.resolve(playPromise).catch(() => {
        if (wasLongPause) {
          recoverStreamInPlace(savedPos);
        }
      });
    },
    [activeSource, recoverStreamInPlace],
  );

  const togglePlayPause = useCallback(() => {
    if (isTizenAvPlayActive && avplayRef.current) {
      const nextIsPlaying = !playing;
      if (playing) {
        avplayRef.current.pause();
        setPlaying(false);
      } else {
        avplayRef.current.play();
        setPlaying(true);
      }
      if (cinePartyCode && !cinePartySyncingRef.current) {
        void updateCinePartyState(cinePartyCode, {
          isPlaying: nextIsPlaying,
          positionSeconds: lastKnownPositionRef.current,
        }).catch(() => {});
      }
      showHudTemporarily();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    const nextIsPlaying = video.paused;
    if (video.paused) {
      resumePlaybackWithLongPauseGuard(video);
    } else {
      video.pause();
    }
    if (cinePartyCode && !cinePartySyncingRef.current) {
      void updateCinePartyState(cinePartyCode, {
        isPlaying: nextIsPlaying,
        positionSeconds: video.currentTime || lastKnownPositionRef.current,
      }).catch(() => {});
    }
    showHudTemporarily();
  }, [isTizenAvPlayActive, playing, resumePlaybackWithLongPauseGuard, showHudTemporarily, cinePartyCode]);

  const flushCurrentProgress = useCallback(() => {
    if (!onProgress) return;
    const video = videoRef.current;
    const fallback = seekBarRef.current?.getPosition();
    const useExternalEngine = isTizenAvPlayActive || isAndroidNativeActive;
    const pos = useExternalEngine
      ? Math.max(0, lastKnownPositionRef.current > 0 ? lastKnownPositionRef.current : (fallback?.currentTime ?? 0))
      : Math.max(
          0,
          video && video.currentTime > 0
            ? video.currentTime
            : lastKnownPositionRef.current > 0
              ? lastKnownPositionRef.current
              : (fallback?.currentTime ?? 0),
        );
    // Evita sobrescrever retomada salva com 0–2s antes do seek inicial assentar
    if (pendingSeekTargetRef.current !== null && pos < 3) return;
    const dur = Math.max(
      0,
      !useExternalEngine && video && Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : (fallback?.duration ?? 0),
    );
    lastSavedProgressAtRef.current = Date.now();
    onProgress(pos, dur);
  }, [onProgress, isTizenAvPlayActive, isAndroidNativeActive]);

  const toggleNightMode = useCallback(() => {
    if (isTizenAvPlayActiveRef.current) {
      showPlayerToast('Modo Noturno não suportado no AVPlay');
      return;
    }
    const v = videoRef.current;
    if (!v) return;
    const srcUrl = v.currentSrc || activeSource?.url || '';
    let isSameOrigin = false;
    try {
      isSameOrigin = new URL(srcUrl, window.location.href).origin === window.location.origin;
    } catch {
      isSameOrigin = false;
    }
    // Nunca conectar createMediaElementSource em stream cross-origin sem CORS verificado (silenciaria o áudio).
    // Aplica atenuação suave de volume (0.65) com restauração ao desligar.
    if (!isSameOrigin && v.crossOrigin !== 'anonymous') {
      try {
        if (mediaSourceRef.current && audioCtxRef.current) {
          mediaSourceRef.current.disconnect();
          compressorRef.current?.disconnect();
          mediaSourceRef.current.connect(audioCtxRef.current.destination);
        }
      } catch {
        // ignore
      }
      setNightModeAudio((prev) => {
        const next = !prev;
        if (next) {
          preNightVolumeRef.current = Number.isFinite(v.volume) ? v.volume : 1;
          v.volume = 0.65;
          nightModeSoftFallbackRef.current = true;
          showPlayerToast('Modo Noturno suave ativado');
        } else {
          v.volume = preNightVolumeRef.current;
          nightModeSoftFallbackRef.current = false;
        }
        return next;
      });
      return;
    }
    const AudioCtxCtor =
      typeof AudioContext !== 'undefined'
        ? AudioContext
        : (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    setNightModeAudio((prev) => {
      const next = !prev;
      try {
        if (!audioCtxRef.current && AudioCtxCtor) {
          const ctx = new AudioCtxCtor();
          const srcNode = ctx.createMediaElementSource(v);
          const comp = ctx.createDynamicsCompressor();
          comp.threshold.value = -24;
          comp.knee.value = 30;
          comp.ratio.value = 8;
          comp.attack.value = 0.003;
          comp.release.value = 0.25;
          audioCtxRef.current = ctx;
          mediaSourceRef.current = srcNode;
          compressorRef.current = comp;
        }
        const ctx = audioCtxRef.current;
        const srcNode = mediaSourceRef.current;
        const comp = compressorRef.current;
        if (ctx && srcNode && comp) {
          void ctx.resume().catch(() => {});
          srcNode.disconnect();
          comp.disconnect();
          if (next) {
            srcNode.connect(comp);
            comp.connect(ctx.destination);
          } else {
            srcNode.connect(ctx.destination);
          }
        }
      } catch {
        return false;
      }
      return next;
    });
  }, [activeSource?.url, showPlayerToast]);

  const cycleSleepTimer = useCallback(() => {
    const order: SleepTimerOption[] = ['off', 15, 30, 60, 'episode'];
    setSleepTimerOption((prev) => {
      const next = order[(order.indexOf(prev) + 1) % order.length];
      if (typeof next === 'number') {
        setSleepRemainingSeconds(next * 60);
      } else {
        setSleepRemainingSeconds(null);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof sleepTimerOption !== 'number') return undefined;
    const timer = setInterval(() => {
      setSleepRemainingSeconds((prev) => {
        if (prev === null || prev <= 0) return prev;
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [sleepTimerOption]);

  useEffect(() => {
    if (typeof sleepTimerOption !== 'number' || sleepRemainingSeconds !== 0) return;
    if (isTizenAvPlayActive && avplayRef.current) {
      avplayRef.current.pause();
    } else {
      const video = videoRef.current;
      if (video && !video.paused) {
        video.pause();
      }
    }
    setPlaying(false);
    flushCurrentProgress();
    setSleepRemainingSeconds(null);
    setSleepTimerOption('off');
    showHudTemporarily();
  }, [sleepTimerOption, sleepRemainingSeconds, isTizenAvPlayActive, flushCurrentProgress, showHudTemporarily]);

  const handleClose = useCallback(() => {
    flushCurrentProgress();
    void cancelNativePreDownload();
    void clearSharedHlsRollingCache();
    onClose();
  }, [flushCurrentProgress, onClose]);

  useEffect(() => {
    const onPauseIfPlaying = () => {
      if (isTizenAvPlayActive && avplayRef.current) {
        avplaySuspendedRef.current = true;
        avplayRef.current.pause();
        setPlaying(false);
      } else {
        const video = videoRef.current;
        if (video && !video.paused) {
          video.pause();
        }
      }
      flushCurrentProgress();
    };
    const onToggleCaptions = () => {
      showHudTemporarily();
      setActiveDrawer((d) => {
        const next = d === 'subtitles' ? 'none' : 'subtitles';
        setFocusZone(next === 'none' ? 'buttons' : 'drawer');
        return next;
      });
    };
    const onToggleAudio = () => {
      showHudTemporarily();
      setActiveDrawer((d) => {
        const next = d === 'sources' ? 'none' : 'sources';
        setFocusZone(next === 'none' ? 'buttons' : 'drawer');
        return next;
      });
    };
    const onBufferCleared = () => {
      bufferClearedRef.current = true;
      if (lastKnownPositionRef.current > 3) {
        resumeOverridePositionRef.current = lastKnownPositionRef.current;
        pendingSeekTargetRef.current = lastKnownPositionRef.current;
      }
    };
    const onShortcut = (ev: Event) => {
      const color = (ev as CustomEvent<{ color?: string }>).detail?.color;
      if (!color) return;
      showHudTemporarily();
      if (color === 'red') {
        toggleNightMode();
      } else if (color === 'green') {
        setSubtitlesEnabled((v) => !v);
      } else if (color === 'yellow') {
        if (isTizenAvPlayActive) {
          showPlayerToast('Velocidade não suportada no AVPlay');
          return;
        }
        const speeds = [0.75, 1, 1.25, 1.5];
        setPlaybackRate((prev) => {
          const next = speeds[(speeds.indexOf(prev) + 1) % speeds.length];
          if (videoRef.current) videoRef.current.playbackRate = next;
          return next;
        });
      } else if (color === 'blue') {
        setActiveDrawer((d) => {
          const next = d === 'sources' ? 'none' : 'sources';
          setFocusZone(next === 'none' ? 'buttons' : 'drawer');
          return next;
        });
      }
    };
    const onVisibilityChange = () => {
      const isHidden =
        document.visibilityState === 'hidden' ||
        Boolean((document as Document & { webkitHidden?: boolean }).webkitHidden);
      if (isHidden) {
        flushCurrentProgress();
      }
    };
    window.addEventListener('claquet:tv-pause-if-playing', onPauseIfPlaying);
    window.addEventListener('claquet:tv-flush-progress', flushCurrentProgress);
    window.addEventListener('claquet:tv-toggle-captions', onToggleCaptions);
    window.addEventListener('claquet:tv-toggle-audio', onToggleAudio);
    window.addEventListener('claquet:tv-buffer-cleared', onBufferCleared);
    window.addEventListener('claquet:tv-shortcut', onShortcut);
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('webkitvisibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('claquet:tv-pause-if-playing', onPauseIfPlaying);
      window.removeEventListener('claquet:tv-flush-progress', flushCurrentProgress);
      window.removeEventListener('claquet:tv-toggle-captions', onToggleCaptions);
      window.removeEventListener('claquet:tv-toggle-audio', onToggleAudio);
      window.removeEventListener('claquet:tv-buffer-cleared', onBufferCleared);
      window.removeEventListener('claquet:tv-shortcut', onShortcut);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('webkitvisibilitychange', onVisibilityChange);
    };
  }, [flushCurrentProgress, isTizenAvPlayActive, showHudTemporarily, showPlayerToast, toggleNightMode]);

  useEffect(() => {
    const onRemoteCommand = (ev: Event) => {
      const cmd = (ev as CustomEvent<TvRemoteCommand>).detail;
      if (!cmd || !cmd.action) return;
      showHudTemporarily();
      if (cmd.action === 'PLAY_PAUSE') {
        togglePlayPause();
      } else if (cmd.action === 'SEEK_DELTA') {
        const delta = Number(cmd.deltaSeconds);
        if (Number.isFinite(delta) && delta !== 0) {
          clearPendingSeek();
          const current =
            seekBarRef.current?.getPosition().currentTime ?? lastKnownPositionRef.current;
          seekBarRef.current?.seekTo(Math.max(0, current + delta), true);
        }
      } else if (cmd.action === 'TOGGLE_SUBTITLES') {
        setSubtitlesEnabled((v) => !v);
      } else if (cmd.action === 'NEXT_EPISODE') {
        if (nextEpisode && onSelectEpisode && !isChangingEpisodeRef.current) {
          isChangingEpisodeRef.current = true;
          setNextEpCountdown(null);
          onSelectEpisode(nextEpisode.seasonNumber, nextEpisode.episodeNumber);
        }
      }
    };
    window.addEventListener('claquet:remote-command', onRemoteCommand);
    return () => {
      window.removeEventListener('claquet:remote-command', onRemoteCommand);
    };
  }, [clearPendingSeek, nextEpisode, onSelectEpisode, showHudTemporarily, togglePlayPause]);

  useEffect(() => {
    if (!nextEpisode || !preferences.autoplayNextEpisode || sleepTimerOption === 'episode') {
      setNextEpCountdown(null);
    }
  }, [nextEpisode, preferences.autoplayNextEpisode, sleepTimerOption]);

  useEffect(() => {
    if (nextEpCountdown === null || !nextEpisode || !onSelectEpisode) return;
    if (nextEpCountdown <= 0) {
      if (isChangingEpisodeRef.current) return;
      isChangingEpisodeRef.current = true;
      setNextEpCountdown(null);
      flushCurrentProgress();
      onSelectEpisode(nextEpisode.seasonNumber, nextEpisode.episodeNumber);
      return;
    }
    const t = setTimeout(() => {
      setNextEpCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => clearTimeout(t);
  }, [nextEpCountdown, nextEpisode, onSelectEpisode, flushCurrentProgress]);

  const stopAndCommitSeekHold = useCallback(() => {
    const hold = seekHoldRef.current;
    if (!hold) return;
    if (hold.delayTimer) clearTimeout(hold.delayTimer);
    if (hold.repeatTimer) clearInterval(hold.repeatTimer);
    seekHoldRef.current = null;
    seekBarRef.current?.commitSeek();
  }, []);

  useEffect(() => {
    return () => {
      if (seekHoldRef.current?.delayTimer) clearTimeout(seekHoldRef.current.delayTimer);
      if (seekHoldRef.current?.repeatTimer) clearInterval(seekHoldRef.current.repeatTimer);
      seekHoldRef.current = null;
    };
  }, []);

  // Foco visual nos botões quando focusZone === 'buttons' e na seekbar quando focusZone === 'seekbar'
  useEffect(() => {
    if (exitConfirmOpen || postPlayOpen) return;
    const activeId = document.activeElement?.id;
    if (activeId === 'tv-next-ep-play-btn' || activeId === 'tv-next-ep-cancel-btn') return;
    if (focusZone === 'buttons' && hudVisible && activeDrawer === 'none') {
      const barButtons = hudButtonsBarRef.current
        ? Array.from(hudButtonsBarRef.current.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
        : buttonRefs.current.filter((b): b is HTMLButtonElement => Boolean(b));
      (barButtons[focusedBtnIndex] ?? barButtons[0])?.focus();
    } else if (focusZone === 'seekbar' && hudVisible && activeDrawer === 'none') {
      seekBarRef.current?.focus();
    }
  }, [focusZone, focusedBtnIndex, hudVisible, activeDrawer, exitConfirmOpen, postPlayOpen]);

  // Foco inicial dentro dos drawers ('subtitles', 'sources', 'episodes')
  useEffect(() => {
    if (activeDrawer === 'none') return;
    const rafId = requestAnimationFrame(() => {
      const container = drawerRef.current;
      if (!container) return;
      const buttons = Array.from(container.querySelectorAll<HTMLElement>('button:not([disabled])'));
      if (buttons.length === 0) return;
      const initial =
        container.querySelector<HTMLElement>('[data-drawer-initial="true"]') ??
        buttons.find((b) => !b.dataset.drawerClose) ??
        buttons[0];
      initial?.focus();
      try {
        initial?.scrollIntoView({ block: 'nearest' });
      } catch {
        // ignore in non-DOM-scroll environments
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [activeDrawer]);

  // Controle de teclado/D-Pad com Foco Estrito na Seekbar e navegação completa nos Drawers
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (screensaverActive) {
        e.preventDefault();
        e.stopPropagation();
        setScreensaverActive(false);
        showHudTemporarily();
        return;
      }

      const key = e.key;
      const keyCode = e.keyCode;
      const isBack = key === 'Escape' || key === 'Backspace' || keyCode === 10009 || keyCode === 461;
      const isLeft = key === 'ArrowLeft' || keyCode === 37;
      const isUp = key === 'ArrowUp' || keyCode === 38;
      const isRight = key === 'ArrowRight' || keyCode === 39;
      const isDown = key === 'ArrowDown' || keyCode === 40;
      const isEnter = key === 'Enter' || key === 'DPadCenter' || keyCode === 13 || keyCode === 23;

      if (errorMsgRef.current && activeDrawer === 'none') {
        const errBtns = Array.from(
          document.querySelectorAll<HTMLButtonElement>('[data-tv-player-error-actions] button'),
        );
        if (isLeft || isRight || isUp || isDown) {
          e.preventDefault();
          e.stopPropagation();
          if (errBtns.length > 0) {
            const cur = errBtns.indexOf(document.activeElement as HTMLButtonElement);
            const delta = isLeft || isUp ? -1 : 1;
            const next = cur < 0 ? 0 : (cur + delta + errBtns.length) % errBtns.length;
            errBtns[next]?.focus();
          }
          return;
        }
        if (isEnter) {
          e.preventDefault();
          e.stopPropagation();
          const activeEl =
            document.activeElement instanceof HTMLButtonElement &&
            errBtns.includes(document.activeElement)
              ? document.activeElement
              : errBtns[0];
          activeEl?.click();
          return;
        }
      }

      if (postPlayOpen) {
        const container = postPlayRef.current;
        const btns = container
          ? Array.from(container.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
          : [];
        if (isBack) {
          e.preventDefault();
          e.stopPropagation();
          setPostPlayOpen(false);
          handleClose();
          return;
        }
        if (isLeft || isRight || isUp || isDown) {
          e.preventDefault();
          e.stopPropagation();
          if (btns.length > 0) {
            const cur = btns.indexOf(document.activeElement as HTMLButtonElement);
            const delta = isLeft || isUp ? -1 : 1;
            const next = cur < 0 ? 0 : (cur + delta + btns.length) % btns.length;
            btns[next]?.focus();
          }
          return;
        }
        if (isEnter) {
          e.preventDefault();
          e.stopPropagation();
          const activeEl =
            document.activeElement instanceof HTMLButtonElement &&
            btns.includes(document.activeElement)
              ? document.activeElement
              : btns[0];
          activeEl?.click();
          return;
        }
        return;
      }

      if (exitConfirmOpen) {
        if (isBack) {
          e.preventDefault();
          e.stopPropagation();
          setExitConfirmOpen(false);
          showHudTemporarily();
          return;
        }
        if (isLeft || isRight || isUp || isDown) {
          e.preventDefault();
          e.stopPropagation();
          setExitConfirmIndex((i) => (i === 0 ? 1 : 0));
          return;
        }
        if (isEnter) {
          e.preventDefault();
          e.stopPropagation();
          if (exitConfirmIndex === 1) {
            setExitConfirmOpen(false);
            handleClose();
          } else {
            setExitConfirmOpen(false);
            showHudTemporarily();
          }
          return;
        }
        return;
      }

      if (isBack) {
        e.preventDefault();
        e.stopPropagation();
        stopAndCommitSeekHold();
        if (activeDrawer !== 'none') {
          setActiveDrawer('none');
          setFocusZone('buttons');
        } else {
          setExitConfirmIndex(0);
          setExitConfirmOpen(true);
        }
        return;
      }

      // Teclas dedicadas de mídia funcionam sempre
      if (key === 'MediaFastForward' || key === 'FastForward' || keyCode === 417) {
        e.preventDefault();
        e.stopPropagation();
        clearPendingSeek();
        showHudTemporarily();
        seekBarRef.current?.seekBy(15);
        return;
      }
      if (key === '[') {
        e.preventDefault();
        e.stopPropagation();
        showHudTemporarily();
        setSubtitleDelaySeconds((prev) =>
          Math.max(
            SUBTITLE_DELAY_MIN,
            Math.round((prev - SUBTITLE_DELAY_STEP) * 10) / 10,
          ),
        );
        return;
      }
      if (key === ']') {
        e.preventDefault();
        e.stopPropagation();
        showHudTemporarily();
        setSubtitleDelaySeconds((prev) =>
          Math.min(
            SUBTITLE_DELAY_MAX,
            Math.round((prev + SUBTITLE_DELAY_STEP) * 10) / 10,
          ),
        );
        return;
      }
      if (key === 'MediaStepForward') {
        e.preventDefault();
        e.stopPropagation();
        clearPendingSeek();
        showHudTemporarily();
        seekBarRef.current?.seekBy(10);
        return;
      }
      if (key === 'MediaStepBackward') {
        e.preventDefault();
        e.stopPropagation();
        clearPendingSeek();
        showHudTemporarily();
        triggerWhatDidHeSayIfNeeded();
        seekBarRef.current?.seekBy(-10);
        return;
      }
      if (key === 'Menu' || key === 'Tools' || keyCode === 10135) {
        e.preventDefault();
        e.stopPropagation();
        setHudVisible((v) => !v);
        return;
      }
      if (key === 'MediaRewind' || key === 'Rewind' || keyCode === 412) {
        e.preventDefault();
        e.stopPropagation();
        clearPendingSeek();
        showHudTemporarily();
        triggerWhatDidHeSayIfNeeded();
        seekBarRef.current?.seekBy(-15);
        return;
      }
      if (key === 'MediaPlayPause' || key === 'PlayPause' || key === ' ' || keyCode === 10252) {
        e.preventDefault();
        e.stopPropagation();
        stopAndCommitSeekHold();
        togglePlayPause();
        return;
      }
      if (key === 'MediaPlay' || key === 'Play' || keyCode === 415) {
        e.preventDefault();
        e.stopPropagation();
        if (isTizenAvPlayActiveRef.current && avplayRef.current) {
          avplayRef.current.play();
          setPlaying(true);
        } else {
          const video = videoRef.current;
          if (video && video.paused) {
            resumePlaybackWithLongPauseGuard(video);
          }
        }
        showHudTemporarily();
        return;
      }
      if (key === 'MediaPause' || key === 'Pause' || keyCode === 19) {
        e.preventDefault();
        e.stopPropagation();
        if (isTizenAvPlayActiveRef.current && avplayRef.current) {
          avplayRef.current.pause();
          setPlaying(false);
        } else {
          const video = videoRef.current;
          if (video && !video.paused) {
            video.pause();
            setPlaying(false);
          }
        }
        showHudTemporarily();
        return;
      }
      if (key === 'MediaStop' || key === 'Stop' || keyCode === 413) {
        e.preventDefault();
        e.stopPropagation();
        stopAndCommitSeekHold();
        if (isTizenAvPlayActiveRef.current && avplayRef.current) {
          avplayRef.current.pause();
          setPlaying(false);
        } else {
          const video = videoRef.current;
          if (video && !video.paused) {
            video.pause();
            setPlaying(false);
          }
        }
        showHudTemporarily();
        setExitConfirmIndex(0);
        setExitConfirmOpen(true);
        return;
      }
      if ((key === 'MediaTrackNext' || key === 'MediaNext' || keyCode === 10233) && nextEpisodeRef.current && onSelectEpisodeRef.current) {
        e.preventDefault();
        e.stopPropagation();
        stopAndCommitSeekHold();
        if (!isChangingEpisodeRef.current) {
          isChangingEpisodeRef.current = true;
          setNextEpCountdown(null);
          flushCurrentProgress();
          onSelectEpisodeRef.current(
            nextEpisodeRef.current.seasonNumber,
            nextEpisodeRef.current.episodeNumber,
          );
        }
        return;
      }
      if (
        (key === 'MediaTrackPrevious' || key === 'MediaPrevious' || keyCode === 10232) &&
        onSelectEpisodeRef.current &&
        currentEpisodeNumberRef.current &&
        currentEpisodeNumberRef.current > 1 &&
        currentSeasonNumberRef.current
      ) {
        e.preventDefault();
        e.stopPropagation();
        stopAndCommitSeekHold();
        if (!isChangingEpisodeRef.current) {
          isChangingEpisodeRef.current = true;
          setNextEpCountdown(null);
          flushCurrentProgress();
          onSelectEpisodeRef.current(
            currentSeasonNumberRef.current,
            currentEpisodeNumberRef.current - 1,
          );
        }
        return;
      }
      if (key === 'Info' || key === 'i' || key === 'I' || keyCode === 457) {
        e.preventDefault();
        e.stopPropagation();
        if (hudVisibleRef.current) {
          setHudVisible(false);
        } else {
          showHudTemporarily();
        }
        return;
      }
      if (
        key === 'ClosedCaptionToggle' ||
        key === 'Caption' ||
        key === 'Captions' ||
        key === 'Subtitle' ||
        key === 'c' ||
        key === 'C' ||
        keyCode === 10221 ||
        keyCode === 460
      ) {
        e.preventDefault();
        e.stopPropagation();
        showHudTemporarily();
        setActiveDrawer((prev) => {
          const next = prev === 'subtitles' ? 'none' : 'subtitles';
          setFocusZone(next === 'none' ? 'buttons' : 'drawer');
          return next;
        });
        return;
      }
      if (key === 'm' || key === 'M') {
        e.preventDefault();
        e.stopPropagation();
        const video = videoRef.current;
        if (video) {
          video.muted = !video.muted;
        }
        showHudTemporarily();
        return;
      }
      if (key === 'f' || key === 'F') {
        e.preventDefault();
        e.stopPropagation();
        if (document.fullscreenElement) {
          void document.exitFullscreen?.().catch(() => {});
        } else {
          void document.documentElement.requestFullscreen?.().catch(() => {});
        }
        showHudTemporarily();
        return;
      }

      // Navegação D-Pad completa dentro dos drawers ('subtitles', 'sources', 'episodes')
      if (activeDrawer !== 'none') {
        const container = drawerRef.current;
        if (!container) return;
        const buttons = Array.from(container.querySelectorAll<HTMLElement>('button:not([disabled])'));

        if (isUp || isDown) {
          e.preventDefault();
          e.stopPropagation();
          if (buttons.length === 0) return;
          const activeEl = document.activeElement as HTMLElement | null;
          let currentIdx = activeEl ? buttons.indexOf(activeEl) : -1;
          if (currentIdx === -1) {
            const initial = container.querySelector<HTMLElement>('[data-drawer-initial="true"]');
            currentIdx = initial ? buttons.indexOf(initial) : 0;
          }
          const nextIdx = isDown
            ? (currentIdx + 1) % buttons.length
            : (currentIdx - 1 + buttons.length) % buttons.length;
          const target = buttons[nextIdx];
          target?.focus();
          try {
            target?.scrollIntoView({ block: 'nearest' });
          } catch {
            // ignore
          }
          return;
        }

        if (isLeft || isRight) {
          e.preventDefault();
          e.stopPropagation();
          const activeEl = document.activeElement as HTMLElement | null;
          const groupEl = activeEl?.closest<HTMLElement>('[data-drawer-group]');
          if (groupEl) {
            const groupBtns = Array.from(groupEl.querySelectorAll<HTMLElement>('button:not([disabled])'));
            const gIdx = activeEl ? groupBtns.indexOf(activeEl) : -1;
            if (gIdx !== -1 && groupBtns.length > 1) {
              const nextGIdx = isLeft
                ? (gIdx - 1 + groupBtns.length) % groupBtns.length
                : (gIdx + 1) % groupBtns.length;
              groupBtns[nextGIdx]?.focus();
            }
          }
          return;
        }

        if (isEnter) {
          e.preventDefault();
          e.stopPropagation();
          const activeEl = document.activeElement as HTMLElement | null;
          if (activeEl && container.contains(activeEl)) {
            activeEl.click();
          } else {
            buttons[0]?.click();
          }
        }
        return;
      }

      if (nextEpCountdownRef.current !== null && nextEpisodeRef.current && onSelectEpisodeRef.current) {
        const cancelBtn = document.getElementById('tv-next-ep-cancel-btn');
        const playBtn = document.getElementById('tv-next-ep-play-btn');
        const isOnNextEp =
          document.activeElement === playBtn || document.activeElement === cancelBtn;
        if ((isLeft || isRight) && (isOnNextEp || !hudVisibleRef.current)) {
          e.preventDefault();
          e.stopPropagation();
          if (document.activeElement === playBtn) {
            cancelBtn?.focus();
          } else {
            playBtn?.focus();
          }
          return;
        }
        if (isEnter && (document.activeElement === playBtn || document.activeElement === cancelBtn)) {
          e.preventDefault();
          e.stopPropagation();
          (document.activeElement as HTMLButtonElement).click();
          return;
        }
      }

      if (showSkipIntroRef.current && isEnter && document.activeElement?.getAttribute('data-testid') === 'tv-skip-intro-btn') {
        e.preventDefault();
        e.stopPropagation();
        (document.activeElement as HTMLButtonElement).click();
        return;
      }

      if (nextEpCountdownRef.current === null) {
        showHudTemporarily();
      }

      if (isUp) {
        e.preventDefault();
        e.stopPropagation();
        stopAndCommitSeekHold();
        if (focusZone === 'seekbar' && showSkipIntroRef.current) {
          const skipBtn = document.querySelector<HTMLButtonElement>('[data-testid="tv-skip-intro-btn"]');
          if (skipBtn) {
            skipBtn.focus();
            return;
          }
        }
        setFocusZone('seekbar');
      } else if (isDown) {
        e.preventDefault();
        e.stopPropagation();
        stopAndCommitSeekHold();
        if (document.activeElement?.getAttribute('data-testid') === 'tv-skip-intro-btn') {
          setFocusZone('seekbar');
          seekBarRef.current?.focus();
          return;
        }
        setFocusZone('buttons');
      } else if (isLeft || isRight) {
        e.preventDefault();
        e.stopPropagation();
        const direction: -1 | 1 = isLeft ? -1 : 1;
        if (focusZone === 'seekbar') {
          clearPendingSeek();
          if (seekHoldRef.current) {
            if (seekHoldRef.current.direction === direction) {
              // Mantém sessão de hold contínua sem duplicar passos com e.repeat
              return;
            }
            stopAndCommitSeekHold();
          }
          const startedAt = Date.now();
          if (direction === -1) {
            triggerWhatDidHeSayIfNeeded();
          }
          seekBarRef.current?.previewBy(direction * 10);
          const delayTimer = setTimeout(() => {
            const repeatTimer = setInterval(() => {
              const hold = seekHoldRef.current;
              if (!hold) return;
              const elapsed = Date.now() - hold.startedAt;
              const stepSeconds = elapsed >= 2600 ? 60 : elapsed >= 1200 ? 30 : 10;
              seekBarRef.current?.previewBy(hold.direction * stepSeconds);
              showHudTemporarily();
            }, SEEK_HOLD_INTERVAL_MS);
            if (seekHoldRef.current) {
              seekHoldRef.current.repeatTimer = repeatTimer;
            } else {
              clearInterval(repeatTimer);
            }
          }, SEEK_HOLD_INITIAL_DELAY_MS);
          seekHoldRef.current = {
            direction,
            startedAt,
            delayTimer,
            repeatTimer: null,
          };
        } else {
          const barButtons = hudButtonsBarRef.current
            ? Array.from(hudButtonsBarRef.current.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
            : [];
          const count = barButtons.length || totalButtons;
          if (count > 0) {
            setFocusedBtnIndex((i) => (i + direction + count) % count);
          }
        }
      } else if (isEnter) {
        e.preventDefault();
        e.stopPropagation();
        stopAndCommitSeekHold();
        if (focusZone === 'seekbar') {
          togglePlayPause();
        } else if (focusZone === 'buttons') {
          const barButtons = hudButtonsBarRef.current
            ? Array.from(hudButtonsBarRef.current.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
            : [];
          const activeBarBtn =
            document.activeElement instanceof HTMLButtonElement && barButtons.includes(document.activeElement)
              ? document.activeElement
              : (barButtons[focusedBtnIndex] ?? buttonRefs.current[focusedBtnIndex]);
          activeBarBtn?.click();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key;
      const keyCode = e.keyCode;
      if (key === 'ArrowLeft' || key === 'ArrowRight' || keyCode === 37 || keyCode === 39) {
        stopAndCommitSeekHold();
      }
    };

    const onWindowBlur = () => {
      stopAndCommitSeekHold();
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [
    screensaverActive,
    activeDrawer,
    focusZone,
    focusedBtnIndex,
    totalButtons,
    showHudTemporarily,
    togglePlayPause,
    stopAndCommitSeekHold,
    nextEpisode,
    onSelectEpisode,
    handleClose,
    exitConfirmOpen,
    exitConfirmIndex,
    postPlayOpen,
  ]);

  const screensaverItem = screensaverBackdrops.length
    ? screensaverBackdrops[screensaverSlide % screensaverBackdrops.length]
    : null;
  const screensaverImg = screensaverItem
    ? tmdbImageUrl(screensaverItem.backdropPath ?? screensaverItem.posterPath, 'original')
    : null;

  const activeBadge = activeSource
    ? `${activeSource.quality ?? 'HD'} • ${isSourcePtBrAudio(activeSource) ? 'PT-BR' : 'EN/Original'}`
    : '';
  const zoomLabel =
    videoZoomMode === 'cover'
      ? 'Sem Tarjas'
      : videoZoomMode === 'zoom110'
        ? 'Zoom 110%'
        : 'Original';

  return (
    <div
      className={`fixed inset-0 z-50 ${isTizenAvPlayActive ? 'bg-transparent' : 'bg-black'} text-white select-none overflow-hidden`}
      onMouseMove={showHudTemporarily}
      onClick={showHudTemporarily}
    >
      <style>{`
        .cm-tv-player-video::cue {
          font-size: ${subtitleSize === 'small' ? '1.1rem' : subtitleSize === 'large' ? '2rem' : '1.45rem'};
          color: ${subtitleColor === 'yellow' ? '#facc15' : '#ffffff'};
          background-color: rgba(0, 0, 0, 0.72);
          text-shadow: 0 2px 6px rgba(0, 0, 0, 0.9);
        }
      `}</style>
      <video
        ref={videoRef}
        data-claquet-active-player="true"
        className={`cm-tv-player-video h-full w-full ${
          isTizenAvPlayActive ? 'hidden' : 'bg-black'
        } ${
          videoZoomMode === 'cover' ? 'object-cover' : 'object-contain'
        }`}
        style={videoZoomMode === 'zoom110' ? { transform: 'scale(1.1)' } : undefined}
        preload="metadata"
        playsInline
        onPlay={() => {
          setPlaying(true);
          if (lastSavedProgressAtRef.current === 0) {
            flushCurrentProgress();
          }
        }}
        onPause={() => {
          setPlaying(false);
          pausedAtRef.current = Date.now();
          if (longPauseStallTimerRef.current) {
            clearTimeout(longPauseStallTimerRef.current);
            longPauseStallTimerRef.current = null;
          }
          flushCurrentProgress();
        }}
        onWaiting={() => setBuffering(true)}
        onStalled={(e) => {
          const wasLongPause =
            pausedAtRef.current !== null && Date.now() - pausedAtRef.current > 60_000;
          if (wasLongPause && !e.currentTarget.paused) {
            const savedPos =
              e.currentTarget.currentTime > 3
                ? e.currentTarget.currentTime
                : lastKnownPositionRef.current;
            recoverStreamInPlace(savedPos);
          }
        }}
        onPlaying={(e) => {
          setBuffering(false);
          pausedAtRef.current = null;
          longPauseRetriesRef.current = 0;
          if (longPauseStallTimerRef.current) {
            clearTimeout(longPauseStallTimerRef.current);
            longPauseStallTimerRef.current = null;
          }
          if (sourceLoadedMetaRef.current) {
            applyPendingSeek(e.currentTarget);
          }
        }}
        onLoadedData={(e) => {
          sourceLoadedMetaRef.current = true;
          applyPendingSeek(e.currentTarget);
        }}
        onCanPlay={(e) => {
          setBuffering(false);
          sourceLoadedMetaRef.current = true;
          applyPendingSeek(e.currentTarget);
          syncVideoSubtitles();
        }}
        onLoadedMetadata={(e) => {
          isChangingEpisodeRef.current = false;
          retriedAfterPauseRef.current = false;
          sourceLoadedMetaRef.current = true;
          const v = e.currentTarget;
          applyPendingSeek(v);
          const d = v.duration || 0;
          seekBarRef.current?.syncTime(v.currentTime, d);
          syncVideoSubtitles();
          refreshActiveSubtitleOverlay(v.currentTime);
          if (v.currentTime < 5) {
            setNextEpCountdown(null);
          }
          if (lastSavedProgressAtRef.current === 0) {
            flushCurrentProgress();
          }
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          const d = e.currentTarget.duration || 0;
          lastKnownPositionRef.current = t;
          if (
            sourceLoadedMetaRef.current &&
            pendingSeekTargetRef.current !== null &&
            Math.abs(t - pendingSeekTargetRef.current) <= 8
          ) {
            pendingSeekTargetRef.current = null;
            resumeOverridePositionRef.current = null;
          }
          seekBarRef.current?.syncTime(t, d);
          refreshActiveSubtitleOverlay(t);
          maybePrewarmNextEpisode(t, d);
          evaluateSkipIntroAtPositionRef.current(t);
          const now = Date.now();
          if (onProgress && d > 0 && now - lastSavedProgressAtRef.current >= 5_000) {
            lastSavedProgressAtRef.current = now;
            onProgress(t, d);
          }
          if (
            nextEpisode &&
            preferences.autoplayNextEpisode &&
            sleepTimerOption !== 'episode' &&
            d > 60 &&
            !isChangingEpisodeRef.current
          ) {
            const remaining = Math.ceil(d - t);
            if (
              remaining <= 20 &&
              remaining > 0 &&
              nextEpCountdownRef.current === null &&
              dismissedEpisodeKeyRef.current !== currentEpisodeKey
            ) {
              setNextEpCountdown(Math.min(10, remaining));
            } else if (remaining > 22 && nextEpCountdownRef.current !== null) {
              setNextEpCountdown(null);
            }
          }
        }}
        onEnded={(e) => {
          if (activeSource?.url) {
            void evictNativePreDownload(activeSource.url);
          }
          void clearSharedHlsRollingCache();
          const d = e.currentTarget.duration || 0;
          if (onProgress && d > 0) {
            lastSavedProgressAtRef.current = Date.now();
            onProgress(d, d);
          }
          if (sleepTimerOption === 'episode') {
            e.currentTarget.pause();
            setPlaying(false);
            setNextEpCountdown(null);
            setSleepTimerOption('off');
            setSleepRemainingSeconds(null);
            showHudTemporarily();
          } else if (nextEpisode) {
            setPlaying(false);
            if (!isChangingEpisodeRef.current && nextEpCountdown === null) {
              setNextEpCountdown(5);
            }
          } else {
            setPlaying(false);
            setHudVisible(false);
            setPostPlayOpen(true);
          }
        }}
        onError={handleSourceFailure}
      >
        {subtitlesEnabled &&
          subtitleTracks.map((sub, i) => {
            const trackSrc = convertedTrackUrls[i] ?? (sub.format !== 'srt' ? sub.url : undefined);
            if (!trackSrc) return null;
            return (
              <track
                key={`${sub.code}-${i}`}
                kind="subtitles"
                src={trackSrc}
                srcLang={sub.code}
                label={sub.label}
                default={i === selectedSubtitleIndex}
                onLoad={syncVideoSubtitles}
              />
            );
          })}
      </video>

      {subtitlesEnabled && activeSecondarySubtitleLines.length > 0 && !screensaverActive && (
        <div
          data-tv-subtitle-secondary="true"
          className="pointer-events-none fixed inset-x-0 top-12 z-[25] flex justify-center px-8 transition-none"
        >
          <div
            className={`max-w-[78%] rounded-xl px-4 py-1.5 text-center text-sm font-semibold text-slate-200 ${
              subtitleBg === 'none'
                ? 'bg-transparent'
                : subtitleBg === 'solid'
                  ? 'bg-black/90'
                  : 'bg-black/60'
            }`}
          >
            {activeSecondarySubtitleLines.map((line, idx) => (
              <div key={`sec-${idx}`} className="whitespace-pre-line">
                {line}
              </div>
            ))}
          </div>
        </div>
      )}

      {(subtitlesEnabled || whatDidHeSayTempActive) && activeSubtitleLines.length > 0 && !screensaverActive && (
        <div
          data-tv-subtitle-overlay="true"
          className={`pointer-events-none fixed inset-x-0 z-[25] flex justify-center px-8 transition-none ${
            hudVisible ? 'bottom-32' : 'bottom-12'
          }`}
        >
          <div
            className={`max-w-[82%] rounded-xl px-5 py-2 text-center font-semibold leading-snug ${
              subtitleBg === 'none'
                ? 'bg-transparent'
                : subtitleBg === 'solid'
                  ? 'bg-black/90'
                  : 'bg-black/60'
            }`}
            style={{
              fontSize:
                subtitleSize === 'small' ? '1.15rem' : subtitleSize === 'large' ? '2rem' : '1.5rem',
              color: subtitleColor === 'yellow' ? '#facc15' : '#ffffff',
              textShadow: '0 2px 8px rgba(0,0,0,0.95)',
            }}
          >
            {activeSubtitleLines.map((line, idx) => (
              <div key={idx} className="whitespace-pre-line">
                {line}
              </div>
            ))}
          </div>
        </div>
      )}

      {playerToast && !screensaverActive && (
        <div
          role="status"
          data-testid="tv-player-toast"
          className="pointer-events-none fixed top-8 left-1/2 z-40 -translate-x-1/2 rounded-full border border-amber-400/40 bg-[#0d1424]/95 px-5 py-2 text-xs font-bold text-amber-200 shadow-2xl"
        >
          {playerToast}
        </div>
      )}

      {/* Buffering / Erro */}
      {buffering && !errorMsg && !screensaverActive && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="flex items-center rounded-2xl border border-white/15 bg-[#070c18] px-5 py-3">
            <Loader2 className="mr-3 h-6 w-6 animate-spin text-[#0064FF]" />
            <span className="text-sm font-semibold">Carregando stream...</span>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/80 p-6">
          <div className="max-w-md rounded-2xl border border-rose-500/40 bg-[#0d1424] p-6 text-center shadow-2xl">
            <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-rose-400" />
            <p className="text-base font-bold">{errorMsg}</p>
            <div data-tv-player-error-actions="true" className="mt-5 flex justify-center">
              <button
                type="button"
                autoFocus
                onClick={() => {
                  setActiveDrawer('sources');
                  setFocusZone('drawer');
                }}
                className="mr-3 rounded-xl border-2 border-white bg-[#0064FF] px-4 py-3 text-sm sm:text-base font-bold text-white shadow-lg focus:outline-none focus:ring-2 focus:ring-white"
              >
                Trocar Fonte
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="rounded-xl border border-white/40 bg-[#0f172a]/95 px-4 py-3 text-sm sm:text-base font-bold text-white shadow-lg focus:outline-none focus:ring-2 focus:ring-white"
              >
                Voltar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Screensaver Anti-Burn-in OLED (> 3 min pausado) */}
      {screensaverActive && (
        <div className="absolute inset-0 z-40 flex flex-col justify-between bg-black p-10 transition-opacity duration-700">
          {screensaverImg && (
            <img
              src={screensaverImg}
              alt={screensaverItem?.title ?? 'Claquet'}
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover opacity-40 transition-opacity duration-1000"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-black/70" />
          <div className="relative z-10 flex items-center justify-between">
            <span className="text-sm font-bold uppercase tracking-[0.2em] text-white/70">
              Claquet TV+ • Modo Proteção OLED
            </span>
            <span className="text-3xl font-black tabular-nums text-white/90">{clockText}</span>
          </div>
          <div className="relative z-10">
            <p className="text-xs uppercase tracking-widest text-white/60">Pressione qualquer tecla para retomar</p>
            {screensaverItem && (
              <p className="mt-1 text-2xl font-extrabold text-white/90">{screensaverItem.title}</p>
            )}
          </div>
        </div>
      )}

      {/* Overlay Próximo Episódio (últimos 20s) */}
      {nextEpCountdown !== null && nextEpisode && onSelectEpisode && !screensaverActive && (
        <div className="absolute bottom-32 right-8 z-30 w-96 rounded-2xl border border-white/20 bg-[#0d1424] p-5 shadow-2xl">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#3b82f6]">
            Próximo episódio em {nextEpCountdown}s
          </p>
          <p className="mt-1 truncate text-base font-extrabold">
            T{nextEpisode.seasonNumber}:E{nextEpisode.episodeNumber} — {nextEpisode.name}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">Continua em reprodução automática</p>
          <div className="mt-3.5 flex">
            <button
              id="tv-next-ep-play-btn"
              type="button"
              autoFocus
              onClick={() => {
                if (isChangingEpisodeRef.current) return;
                isChangingEpisodeRef.current = true;
                setNextEpCountdown(null);
                flushCurrentProgress();
                onSelectEpisode(nextEpisode.seasonNumber, nextEpisode.episodeNumber);
              }}
              className="mr-2.5 inline-flex flex-1 touch-manipulation items-center justify-center rounded-xl border-2 border-white bg-[#0064FF] px-4 py-3 text-sm sm:text-base font-bold text-white shadow-[0_0_20px_rgba(0,100,255,0.6)] focus:outline-none focus:ring-2 focus:ring-white"
            >
              <SkipForward className="mr-1.5 h-5 w-5" />
              Assistir Próximo
            </button>
            <button
              id="tv-next-ep-cancel-btn"
              type="button"
              onClick={() => {
                dismissedEpisodeKeyRef.current = currentEpisodeKey;
                setNextEpCountdown(null);
              }}
              className="touch-manipulation rounded-xl border border-white/40 bg-[#0f172a]/95 px-4 py-3 text-sm sm:text-base font-bold text-white shadow-lg focus:outline-none focus:ring-2 focus:ring-white"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* HUD Principal */}
      {hudVisible && !screensaverActive && (
        <div className="absolute inset-0 z-20 flex flex-col justify-between bg-gradient-to-b from-black/95 via-black/25 to-black/95 p-5 sm:p-8">
          {/* Topo */}
          <div className="flex items-start justify-between">
            <div className="mr-4 flex items-center">
              <button
                type="button"
                aria-label="Voltar do player"
                onClick={handleClose}
                className="mr-3 flex h-12 w-12 touch-manipulation items-center justify-center rounded-full border border-white/40 bg-[#0f172a]/95 text-white shadow-lg transition hover:bg-[#1e293b] focus:outline-none focus:ring-2 focus:ring-white"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <div>
                <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white drop-shadow">{title}</h2>
                {subtitle && <p className="mt-0.5 text-base sm:text-lg font-semibold text-slate-100">{subtitle}</p>}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end">
              {showSkipIntro && (() => {
                const skipSecs = Math.max(10, preferences.skipIntroSeconds || 85);
                const isRecap = skipWindowKind === 'recap';
                const hasRealMarker =
                  introMarker &&
                  (isRecap
                    ? introMarker.recapEndSec != null && introMarker.recapEndSec > (introMarker.recapStartSec ?? 0)
                    : introMarker.introEndSec > introMarker.introStartSec);
                const label = isRecap
                  ? 'Pular Recap'
                  : hasRealMarker
                    ? 'Pular Abertura'
                    : `Pular Abertura (+${skipSecs}s)`;
                return (
                  <button
                    type="button"
                    data-testid="tv-skip-intro-btn"
                    onClick={() => {
                      clearPendingSeek();
                      if (hasRealMarker && introMarker) {
                        const target = isRecap
                          ? (introMarker.recapEndSec ?? 0)
                          : introMarker.introEndSec;
                        seekBarRef.current?.seekTo(target, true);
                      } else {
                        seekBarRef.current?.seekBy(skipSecs);
                      }
                    }}
                    className="mr-2.5 inline-flex touch-manipulation items-center rounded-full border-2 border-white bg-[#0064FF] px-4 py-1.5 text-xs sm:text-sm font-extrabold text-white shadow-lg focus:outline-none focus:ring-2 focus:ring-white"
                  >
                    <SkipForward className="mr-1.5 h-4 w-4" />
                    {label}
                  </button>
                );
              })()}
              {cinePartyCode && (
                <span
                  data-testid="tv-cineparty-badge"
                  className="mr-2.5 inline-flex items-center rounded-full border border-emerald-400/50 bg-emerald-500/20 px-3.5 py-1.5 text-xs sm:text-sm font-extrabold text-emerald-300 shadow-lg"
                >
                  <Users className="mr-1.5 h-4 w-4" />
                  CineParty · {cinePartyCode}
                </span>
              )}
              {sleepTimerOption !== 'off' && (
                <span
                  data-testid="tv-sleep-timer-badge"
                  className="mr-2.5 inline-flex items-center rounded-full border border-amber-300 bg-amber-500 px-3.5 py-1.5 text-xs sm:text-sm font-extrabold text-slate-950 tabular-nums shadow-lg"
                >
                  <Timer className="mr-1.5 h-4 w-4" />
                  {sleepTimerOption === 'episode'
                    ? 'Sleep: Fim do ep.'
                    : `Sleep ${formatTime(sleepRemainingSeconds ?? 0)}`}
                </span>
              )}
              {(videoZoomMode !== 'original' || nightModeAudio) && (
                <span
                  data-testid="tv-active-modes-badge"
                  className="mr-2.5 inline-flex items-center rounded-full border border-white/40 bg-[#0f172a]/95 px-3.5 py-1.5 text-xs sm:text-sm font-bold text-amber-300 shadow-lg"
                >
                  {[
                    videoZoomMode !== 'original' ? zoomLabel : null,
                    nightModeAudio ? 'Noturno' : null,
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                </span>
              )}
              {activeBadge && (
                <span className="rounded-full border border-white/40 bg-[#0f172a]/95 px-4 py-1.5 text-xs sm:text-sm font-bold text-emerald-300 shadow-lg">
                  {activeBadge}
                </span>
              )}
            </div>
          </div>

          {/* Base: Barra de Progresso Estrita + Botões */}
          <div className="space-y-4">
            {/* Seekbar isolada via React.memo: ArrowLeft / ArrowRight só alteram tempo quando focusZone === 'seekbar' */}
            <TVPlayerSeekBar
              ref={seekBarRef}
              videoRef={videoRef}
              initialTime={initialPositionSeconds}
              focused={focusZone === 'seekbar'}
              onFocusZone={handleFocusSeekZone}
              onSeekCommitted={handleSeekCommitted}
            />

            {/* Linha única compacta de botões (índices contínuos em buttonRefs, zero wrap em 720p/1080p) */}
            <div ref={hudButtonsBarRef} className="flex flex-nowrap items-center justify-between">
              <div className="flex flex-nowrap items-center shrink-0">
                <button
                  ref={(el) => {
                    buttonRefs.current[0] = el;
                  }}
                  type="button"
                  onFocus={() => {
                    setFocusZone('buttons');
                    setFocusedBtnIndex(0);
                  }}
                  onClick={togglePlayPause}
                  className="mr-2 inline-flex shrink-0 whitespace-nowrap touch-manipulation items-center rounded-xl border-2 border-white bg-[#0064FF] px-3.5 py-2.5 text-sm sm:text-base font-extrabold text-white shadow-lg focus:outline-none focus:ring-2 focus:ring-white"
                >
                  {playing ? <Pause className="mr-1.5 h-5 w-5" /> : <Play className="mr-1.5 h-5 w-5 fill-white" />}
                  {playing ? 'Pausar' : 'Reproduzir'}
                </button>

                <button
                  ref={(el) => {
                    buttonRefs.current[1] = el;
                  }}
                  type="button"
                  aria-label="Voltar 15 segundos"
                  onFocus={() => {
                    setFocusZone('buttons');
                    setFocusedBtnIndex(1);
                  }}
                  onClick={() => {
                    clearPendingSeek();
                    triggerWhatDidHeSayIfNeeded();
                    seekBarRef.current?.seekBy(-15);
                  }}
                  className="mr-2 inline-flex shrink-0 whitespace-nowrap touch-manipulation items-center rounded-xl border border-white/40 bg-[#0f172a]/95 px-3.5 py-2.5 text-sm sm:text-base font-bold text-white shadow-lg focus:outline-none focus:ring-2 focus:ring-white"
                >
                  <RotateCcw className="mr-1.5 h-5 w-5" />
                  -15s
                </button>

                <button
                  ref={(el) => {
                    buttonRefs.current[2] = el;
                  }}
                  type="button"
                  aria-label="Avançar 15 segundos"
                  onFocus={() => {
                    setFocusZone('buttons');
                    setFocusedBtnIndex(2);
                  }}
                  onClick={() => {
                    clearPendingSeek();
                    seekBarRef.current?.seekBy(15);
                  }}
                  className="mr-2 inline-flex shrink-0 whitespace-nowrap touch-manipulation items-center rounded-xl border border-white/40 bg-[#0f172a]/95 px-3.5 py-2.5 text-sm sm:text-base font-bold text-white shadow-lg focus:outline-none focus:ring-2 focus:ring-white"
                >
                  <RotateCw className="mr-1.5 h-5 w-5" />
                  +15s
                </button>
              </div>

              <div className="flex flex-nowrap items-center shrink-0">
                <button
                  ref={(el) => {
                    buttonRefs.current[3] = el;
                  }}
                  type="button"
                  aria-pressed={subtitlesEnabled}
                  onFocus={() => {
                    setFocusZone('buttons');
                    setFocusedBtnIndex(3);
                  }}
                  onClick={() => {
                    setActiveDrawer((d) => (d === 'subtitles' ? 'none' : 'subtitles'));
                    setFocusZone('drawer');
                  }}
                  className={`mr-2 inline-flex shrink-0 whitespace-nowrap touch-manipulation items-center rounded-xl border px-3.5 py-2.5 text-sm sm:text-base shadow-lg focus:outline-none focus:ring-2 focus:ring-white ${
                    subtitlesEnabled
                      ? 'border-white bg-[#0064FF] text-white font-extrabold'
                      : 'border-white/40 bg-[#0f172a]/95 text-white font-bold'
                  }`}
                >
                  <Captions className="mr-1.5 h-5 w-5" />
                  Legendas
                </button>

                <button
                  ref={(el) => {
                    buttonRefs.current[4] = el;
                  }}
                  type="button"
                  onFocus={() => {
                    setFocusZone('buttons');
                    setFocusedBtnIndex(4);
                  }}
                  onClick={() => {
                    setActiveDrawer((d) => (d === 'sources' ? 'none' : 'sources'));
                    setFocusZone('drawer');
                  }}
                  className="mr-2 inline-flex shrink-0 whitespace-nowrap touch-manipulation items-center rounded-xl border border-white/40 bg-[#0f172a]/95 px-3.5 py-2.5 text-sm sm:text-base font-bold text-white shadow-lg focus:outline-none focus:ring-2 focus:ring-white"
                >
                  <Layers className="mr-1.5 h-5 w-5" />
                  Fontes ({sources.length})
                </button>

                {showEpisodesButton && (
                  <button
                    ref={(el) => {
                      if (episodesBtnIndex >= 0) buttonRefs.current[episodesBtnIndex] = el;
                    }}
                    type="button"
                    onFocus={() => {
                      setFocusZone('buttons');
                      setFocusedBtnIndex(episodesBtnIndex);
                    }}
                    onClick={() => {
                      setActiveDrawer((d) => (d === 'episodes' ? 'none' : 'episodes'));
                      setFocusZone('drawer');
                    }}
                    className="mr-2 inline-flex shrink-0 whitespace-nowrap touch-manipulation items-center rounded-xl border border-white/40 bg-[#0f172a]/95 px-3.5 py-2.5 text-sm sm:text-base font-bold text-white shadow-lg focus:outline-none focus:ring-2 focus:ring-white"
                  >
                    <ListVideo className="mr-1.5 h-5 w-5" />
                    Episódios
                  </button>
                )}

                <button
                  ref={(el) => {
                    buttonRefs.current[moreBtnIndex] = el;
                  }}
                  type="button"
                  data-testid="tv-more-options-btn"
                  aria-label="Mais opções"
                  onFocus={() => {
                    setFocusZone('buttons');
                    setFocusedBtnIndex(moreBtnIndex);
                  }}
                  onClick={() => {
                    setActiveDrawer((d) => (d === 'more' ? 'none' : 'more'));
                    setFocusZone('drawer');
                  }}
                  className={`${showNextEpisodeButton ? 'mr-2 ' : ''}inline-flex shrink-0 whitespace-nowrap touch-manipulation items-center rounded-xl border px-3.5 py-2.5 text-sm sm:text-base shadow-lg focus:outline-none focus:ring-2 focus:ring-white ${
                    activeDrawer === 'more' ||
                    activeDrawer === 'cast' ||
                    activeDrawer === 'player'
                      ? 'border-white bg-[#0064FF] text-white font-extrabold'
                      : 'border-white/40 bg-[#0f172a]/95 text-white font-bold'
                  }`}
                >
                  <MoreHorizontal className="mr-1.5 h-5 w-5" />
                  Mais
                </button>

                {showNextEpisodeButton && nextEpisode && onSelectEpisode && (
                  <button
                    ref={(el) => {
                      if (nextEpisodeBtnIndex >= 0) buttonRefs.current[nextEpisodeBtnIndex] = el;
                    }}
                    type="button"
                    aria-label="Próximo Episódio"
                    onFocus={() => {
                      setFocusZone('buttons');
                      setFocusedBtnIndex(nextEpisodeBtnIndex);
                    }}
                    onClick={() => {
                      if (isChangingEpisodeRef.current) return;
                      isChangingEpisodeRef.current = true;
                      setNextEpCountdown(null);
                      flushCurrentProgress();
                      onSelectEpisode(nextEpisode.seasonNumber, nextEpisode.episodeNumber);
                    }}
                    className="inline-flex shrink-0 whitespace-nowrap touch-manipulation items-center rounded-xl border border-emerald-300 bg-emerald-600 px-3.5 py-2.5 text-sm sm:text-base font-extrabold text-white shadow-lg focus:outline-none focus:ring-2 focus:ring-white"
                  >
                    <SkipForward className="mr-1.5 h-5 w-5" />
                    Próx. Ep
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Gaveta de Legendas, Fontes ou Episódios */}
      {activeDrawer !== 'none' && (
        <div
          ref={drawerRef}
          className="absolute right-0 top-0 bottom-0 z-30 w-full max-w-md border-l border-white/15 bg-[#070c18] p-6 overflow-y-auto overscroll-contain"
        >
          <div className="mb-5 flex items-center justify-between">
            <h3 className="text-lg font-extrabold">
              {activeDrawer === 'subtitles'
                ? 'Configurar Legenda'
                : activeDrawer === 'sources'
                  ? 'Trocar Fonte / Add-on'
                  : activeDrawer === 'player'
                    ? 'Selecionar Player'
                    : activeDrawer === 'cast'
                      ? 'Elenco (X-Ray)'
                      : activeDrawer === 'more'
                        ? 'Mais Opções'
                        : 'Temporadas e Episódios'}
            </h3>
            <button
              type="button"
              data-drawer-close="true"
              onClick={() => {
                setActiveDrawer('none');
                setFocusZone('buttons');
              }}
              className="touch-manipulation rounded-xl border border-white/30 bg-[#111827] px-4 py-2.5 text-sm sm:text-base font-bold text-white hover:bg-[#1e293b] focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
            >
              Fechar
            </button>
          </div>

          {activeDrawer === 'subtitles' ? (
            <div className="space-y-5">
              {/* Ativar / Desativar */}
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Estado
                </p>
                <button
                  type="button"
                  data-drawer-initial="true"
                  aria-pressed={subtitlesEnabled}
                  onClick={() => setSubtitlesEnabled((v) => !v)}
                  className={`flex w-full touch-manipulation items-center justify-between rounded-xl border px-4 py-3 text-left text-sm sm:text-base font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    subtitlesEnabled
                      ? 'border-white bg-[#0064FF] text-white'
                      : 'border-white/30 bg-[#111827] text-white'
                  }`}
                >
                  <span>Legendas</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs sm:text-sm font-extrabold ${
                      subtitlesEnabled
                        ? 'bg-white text-[#0064FF]'
                        : 'bg-slate-700 text-white'
                    }`}
                  >
                    {subtitlesEnabled ? 'Ativadas' : 'Desativadas'}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="tv-what-did-he-say-toggle"
                  aria-pressed={whatDidHeSayEnabled}
                  onClick={() => setWhatDidHeSayEnabled((v) => !v)}
                  className={`mt-2 flex w-full touch-manipulation items-center justify-between rounded-xl border px-4 py-3 text-left text-sm sm:text-base font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    whatDidHeSayEnabled
                      ? 'border-white bg-[#0064FF] text-white'
                      : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                  }`}
                >
                  <span>Modo &ldquo;O Que Ele Disse?&rdquo;</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs sm:text-sm font-extrabold ${
                      whatDidHeSayEnabled
                        ? 'bg-white text-[#0064FF]'
                        : 'bg-slate-700 text-white'
                    }`}
                  >
                    {whatDidHeSayEnabled ? 'Ativo' : 'Inativo'}
                  </span>
                </button>
              </div>

              {/* Faixas de Legenda */}
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Faixa de Legenda
                </p>
                {subtitleTracks.length > 0 ? (
                  <div className="space-y-2">
                    {subtitleTracks.map((track, idx) => {
                      const selected = idx === selectedSubtitleIndex;
                      return (
                        <button
                          key={`${track.code}-${idx}`}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            setSelectedSubtitleIndex(idx);
                            if (!subtitlesEnabled) setSubtitlesEnabled(true);
                          }}
                          className={`flex w-full touch-manipulation items-center justify-between rounded-xl border px-4 py-3 text-left text-sm sm:text-base font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                            selected
                              ? 'border-white bg-[#0064FF] text-white'
                              : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                          }`}
                        >
                          <span className="mr-2 truncate">
                            {track.label || track.code.toUpperCase()}
                          </span>
                          {selected && <Check className="h-5 w-5 shrink-0 text-white" />}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="rounded-xl border border-white/20 bg-[#111827] px-4 py-3 text-sm text-slate-300">
                    Nenhuma faixa externa disponível nesta fonte.
                  </p>
                )}
              </div>

              {subtitleTracks.length > 1 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    2ª Legenda Simultânea (Topo)
                  </p>
                  <div data-drawer-group="subtitle-secondary" className="flex flex-wrap">
                    <button
                      type="button"
                      onClick={() => setSecondarySubtitleIndex(null)}
                      className={`mr-2 mb-2 rounded-xl border px-4 py-3 text-sm sm:text-base font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                        secondarySubtitleIndex === null
                          ? 'border-white bg-[#0064FF] text-white'
                          : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                      }`}
                    >
                      Desativada
                    </button>
                    {subtitleTracks.map((track, i) => (
                      <button
                        key={`sec-sub-${track.code}-${i}`}
                        type="button"
                        onClick={() => setSecondarySubtitleIndex(i)}
                        className={`mr-2 mb-2 rounded-xl border px-4 py-3 text-sm sm:text-base font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                          secondarySubtitleIndex === i
                            ? 'border-white bg-[#0064FF] text-white'
                            : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                        }`}
                      >
                        {track.label || track.code.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Tamanho */}
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Tamanho
                </p>
                <div data-drawer-group="subtitle-size" className="flex -mx-1">
                  {(
                    [
                      { value: 'small', label: 'Pequena' },
                      { value: 'medium', label: 'Média' },
                      { value: 'large', label: 'Grande' },
                    ] as const
                  ).map((opt) => {
                    const selected = subtitleSize === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSubtitleSize(opt.value)}
                        className={`flex-1 mx-1 touch-manipulation rounded-xl border px-4 py-3 text-sm sm:text-base font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                          selected
                            ? 'border-white bg-[#0064FF] text-white'
                            : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Cor */}
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Cor
                </p>
                <div data-drawer-group="subtitle-color" className="flex -mx-1">
                  {(
                    [
                      { value: 'white', label: 'Branca', swatch: 'bg-white' },
                      { value: 'yellow', label: 'Amarela', swatch: 'bg-yellow-400' },
                    ] as const
                  ).map((opt) => {
                    const selected = subtitleColor === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSubtitleColor(opt.value)}
                        className={`flex-1 mx-1 flex touch-manipulation items-center justify-center rounded-xl border px-4 py-3 text-sm sm:text-base font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                          selected
                            ? 'border-white bg-[#0064FF] text-white'
                            : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                        }`}
                      >
                        <span className={`mr-2 h-3.5 w-3.5 rounded-full ${opt.swatch}`} />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Fundo / Opacidade */}
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Fundo
                </p>
                <div data-drawer-group="subtitle-bg" className="flex -mx-1">
                  {(
                    [
                      { value: 'none', label: 'Sem fundo' },
                      { value: 'medium', label: 'Médio' },
                      { value: 'solid', label: 'Sólido' },
                    ] as const
                  ).map((opt) => {
                    const selected = subtitleBg === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSubtitleBg(opt.value)}
                        className={`flex-1 mx-1 touch-manipulation rounded-xl border px-3 py-3 text-xs sm:text-sm font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                          selected
                            ? 'border-white bg-[#0064FF] text-white'
                            : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Atraso (-10s a +10s em passos de 0.5s) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Atraso / Sincronia
                  </p>
                  <span className="text-sm font-extrabold tabular-nums text-[#3b82f6]">
                    {formatSubtitleDelay(subtitleDelaySeconds)}
                  </span>
                </div>
                <div data-drawer-group="subtitle-delay" className="flex -mx-1">
                  <button
                    type="button"
                    aria-disabled={subtitleDelaySeconds <= SUBTITLE_DELAY_MIN}
                    onClick={() =>
                      setSubtitleDelaySeconds((prev) =>
                        Math.max(
                          SUBTITLE_DELAY_MIN,
                          Math.round((prev - SUBTITLE_DELAY_STEP) * 10) / 10,
                        ),
                      )
                    }
                    className={`flex-1 mx-1 touch-manipulation rounded-xl border px-4 py-3 text-sm sm:text-base font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                      subtitleDelaySeconds <= SUBTITLE_DELAY_MIN
                        ? 'border-white/15 bg-[#111827]/60 text-slate-400'
                        : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                    }`}
                  >
                    -0.5s
                  </button>
                  <button
                    type="button"
                    aria-disabled={subtitleDelaySeconds >= SUBTITLE_DELAY_MAX}
                    onClick={() =>
                      setSubtitleDelaySeconds((prev) =>
                        Math.min(
                          SUBTITLE_DELAY_MAX,
                          Math.round((prev + SUBTITLE_DELAY_STEP) * 10) / 10,
                        ),
                      )
                    }
                    className={`flex-1 mx-1 touch-manipulation rounded-xl border px-4 py-3 text-sm sm:text-base font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                      subtitleDelaySeconds >= SUBTITLE_DELAY_MAX
                        ? 'border-white/15 bg-[#111827]/60 text-slate-400'
                        : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                    }`}
                  >
                    +0.5s
                  </button>
                </div>
              </div>
            </div>
          ) : activeDrawer === 'sources' ? (
            <div className="space-y-4">
              {internalAudioTracks.length > 1 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Faixas de Áudio
                  </p>
                  <div className="space-y-2">
                    {internalAudioTracks.map((track) => {
                      const active = track.index === selectedInternalAudioIndex;
                      return (
                        <button
                          key={`hls-audio-${track.index}`}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            if (track.engine === 'dash' && dashRef.current) {
                              const dashTracks = dashRef.current.getTracksFor('audio') ?? [];
                              const chosen = dashTracks[track.index];
                              if (chosen) dashRef.current.setCurrentTrack(chosen);
                            } else if (track.engine === 'native' && videoRef.current) {
                              const nativeTracks = (
                                videoRef.current as HTMLVideoElement & {
                                  audioTracks?: { length: number; [i: number]: { enabled: boolean } };
                                }
                              ).audioTracks;
                              if (nativeTracks) {
                                for (let i = 0; i < nativeTracks.length; i += 1) {
                                  if (nativeTracks[i]) nativeTracks[i].enabled = i === track.index;
                                }
                              }
                            } else if (hlsRef.current) {
                              hlsRef.current.audioTrack = track.index;
                            }
                            setSelectedInternalAudioIndex(track.index);
                          }}
                          className={`flex w-full touch-manipulation items-center justify-between rounded-xl border px-4 py-3 text-left text-sm sm:text-base font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                            active
                              ? 'border-white bg-[#0064FF] text-white'
                              : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                          }`}
                        >
                          <span className="truncate">{track.label}</span>
                          {active && <Check className="h-5 w-5 shrink-0 text-white" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="space-y-2">
                {sources.map((src, idx) => {
                const isPt = isSourcePtBrAudio(src);
                const selected = idx === activeSourceIndex;
                return (
                  <button
                    key={`${src.url}-${idx}`}
                    type="button"
                    aria-pressed={selected}
                    data-drawer-initial={selected ? 'true' : undefined}
                    onClick={() => {
                      flushCurrentProgress();
                      const savedPos =
                        videoRef.current && videoRef.current.currentTime > 3
                          ? videoRef.current.currentTime
                          : lastKnownPositionRef.current;
                      if (savedPos > 3) {
                        resumeOverridePositionRef.current = savedPos;
                        pendingSeekTargetRef.current = savedPos;
                      }
                      setActiveSourceIndex(idx);
                      setActiveDrawer('none');
                      setFocusZone('buttons');
                    }}
                    className={`flex w-full touch-manipulation items-center justify-between rounded-xl border px-4 py-3 text-left transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                      selected
                        ? 'border-white bg-[#0064FF] text-white'
                        : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                    }`}
                  >
                    <div className="mr-3 min-w-0">
                      <p className="truncate text-sm sm:text-base font-bold">{src.label ?? src.providerName}</p>
                      <p className={`text-xs sm:text-sm ${selected ? 'text-white/90' : 'text-slate-300'}`}>
                        {src.quality ?? 'HD'} • {src.format} •{' '}
                        <span className={isPt ? (selected ? 'text-emerald-200 font-bold' : 'text-emerald-400 font-bold') : (selected ? 'text-amber-200 font-bold' : 'text-amber-300')}>
                          {isPt ? 'PT-BR' : 'EN / Original'}
                        </span>
                        {sourceAvailability[idx] === 'unavailable' ? (
                          <span className={`ml-1.5 font-semibold ${selected ? 'text-rose-200' : 'text-rose-400'}`}>• Indisponível</span>
                        ) : null}
                      </p>
                    </div>
                    {selected && <Check className="h-5 w-5 shrink-0 text-white" />}
                  </button>
                );
              })}
              </div>
            </div>
          ) : activeDrawer === 'player' ? (
            <div data-testid="tv-player-engine-drawer" className="space-y-5">
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Motor de Reprodução
                </p>
                <div className="space-y-2">
                  {availableEngines.map((engine) => {
                    const selected = engine.id === activeEngine;
                    return (
                      <button
                        key={`engine-${engine.id}`}
                        type="button"
                        aria-pressed={selected}
                        data-drawer-initial={selected ? 'true' : undefined}
                        onClick={() => handleSwitchEngine(engine.id)}
                        className={`flex w-full touch-manipulation items-center justify-between rounded-xl border px-4 py-3 text-left text-sm sm:text-base font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                          selected
                            ? 'border-white bg-[#0064FF] text-white'
                            : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                        }`}
                      >
                        <div className="mr-3 min-w-0">
                          <p className="truncate">{engine.label}</p>
                          <p
                            className={`truncate text-xs font-normal ${
                              selected ? 'text-white/85' : 'text-slate-300'
                            }`}
                          >
                            {engine.description}
                          </p>
                        </div>
                        {selected && <Check className="h-5 w-5 shrink-0 text-white" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeSource && activeSource.format !== 'IFRAME' && (
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Player Externo
                  </p>
                  {playerPlatform === 'web' && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => {
                          const vlcUrl = buildExternalWebPlayerUrl('vlc', activeSource.url);
                          if (typeof window !== 'undefined') {
                            window.location.href = vlcUrl;
                          }
                          showPlayerToast('Abrindo stream no VLC...');
                        }}
                        className="flex w-full touch-manipulation items-center justify-between rounded-xl border border-white/30 bg-[#111827] px-4 py-3 text-left text-sm sm:text-base font-bold text-white transition hover:bg-[#1e293b] focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
                      >
                        <span>Abrir no VLC</span>
                        <ExternalLink className="h-4 w-4 shrink-0 text-slate-300" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const mpvUrl = buildExternalWebPlayerUrl('mpv', activeSource.url);
                          if (typeof window !== 'undefined') {
                            window.location.href = mpvUrl;
                          }
                          showPlayerToast('Abrindo stream no MPV...');
                        }}
                        className="flex w-full touch-manipulation items-center justify-between rounded-xl border border-white/30 bg-[#111827] px-4 py-3 text-left text-sm sm:text-base font-bold text-white transition hover:bg-[#1e293b] focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
                      >
                        <span>Abrir no MPV</span>
                        <ExternalLink className="h-4 w-4 shrink-0 text-slate-300" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyStreamUrl(activeSource.url)}
                        className="flex w-full touch-manipulation items-center justify-between rounded-xl border border-white/30 bg-[#111827] px-4 py-3 text-left text-sm sm:text-base font-bold text-white transition hover:bg-[#1e293b] focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
                      >
                        <span>Copiar URL do Stream</span>
                        <Copy className="h-4 w-4 shrink-0 text-slate-300" />
                      </button>
                    </div>
                  )}

                  {(playerPlatform === 'android-tv' || playerPlatform === 'android-mobile') && (
                    <button
                      type="button"
                      onClick={() => handleSwitchEngine('external')}
                      className="flex w-full touch-manipulation items-center justify-between rounded-xl border border-white/30 bg-[#111827] px-4 py-3 text-left text-sm sm:text-base font-bold text-white transition hover:bg-[#1e293b] focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
                    >
                      <span>Abrir em Player Externo</span>
                      <ExternalLink className="h-4 w-4 shrink-0 text-slate-300" />
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : activeDrawer === 'cast' ? (
            <div data-testid="tv-xray-cast-drawer" className="space-y-2.5">
              {cast.length === 0 ? (
                <p className="rounded-xl border border-white/20 bg-[#111827] px-4 py-3 text-sm text-slate-300">
                  Informações de elenco indisponíveis para este título.
                </p>
              ) : (
                cast.map((member, idx) => {
                  const avatarUrl = member.profilePath ? tmdbImageUrl(member.profilePath, 'w185') : null;
                  return (
                    <button
                      key={`${member.id ?? member.name}-${idx}`}
                      type="button"
                      data-drawer-initial={idx === 0 ? 'true' : undefined}
                      className="flex w-full touch-manipulation items-center rounded-xl border border-white/30 bg-[#111827] px-4 py-3 text-left text-white transition hover:bg-[#1e293b] focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
                    >
                      {avatarUrl ? (
                        <img
                          src={avatarUrl}
                          alt={member.name}
                          decoding="async"
                          className="mr-3 h-12 w-12 shrink-0 rounded-full object-cover bg-slate-800"
                        />
                      ) : (
                        <div className="mr-3 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#0064FF] text-sm font-black text-white">
                          {member.name.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm sm:text-base font-bold text-white">{member.name}</p>
                        {member.character && (
                          <p className="truncate text-xs sm:text-sm text-slate-300">{member.character}</p>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          ) : activeDrawer === 'more' ? (
            <div data-testid="tv-more-options-drawer" className="space-y-2.5">
              {showCastButton && (
                <button
                  type="button"
                  data-testid="tv-xray-btn"
                  data-drawer-initial="true"
                  onClick={() => {
                    setActiveDrawer('cast');
                    setFocusZone('drawer');
                  }}
                  className="flex w-full touch-manipulation items-center justify-between rounded-xl border border-white/30 bg-[#111827] px-4 py-3 text-left text-sm sm:text-base font-bold text-white transition hover:bg-[#1e293b] focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
                >
                  <span className="inline-flex items-center">
                    <Users className="mr-2.5 h-5 w-5 shrink-0" />
                    Elenco (Claquet X-Ray)
                  </span>
                </button>
              )}

              <button
                type="button"
                data-testid="tv-player-engine-btn"
                data-drawer-initial={!showCastButton ? 'true' : undefined}
                onClick={() => {
                  setActiveDrawer('player');
                  setFocusZone('drawer');
                }}
                className="flex w-full touch-manipulation items-center justify-between rounded-xl border border-white/30 bg-[#111827] px-4 py-3 text-left text-sm sm:text-base font-bold text-white transition hover:bg-[#1e293b] focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
              >
                <span className="inline-flex items-center">
                  <MonitorPlay className="mr-2.5 h-5 w-5 shrink-0" />
                  Player: {getEngineDisplayLabel(activeEngine)}
                </span>
              </button>

              {!isTizenAvPlayActive && (
                <button
                  type="button"
                  aria-label="Alternar velocidade de reprodução"
                  onClick={() => {
                    const speeds = [0.75, 1, 1.25, 1.5];
                    const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
                    setPlaybackRate(next);
                    if (videoRef.current) videoRef.current.playbackRate = next;
                  }}
                  className={`flex w-full touch-manipulation items-center justify-between rounded-xl border px-4 py-3 text-left text-sm sm:text-base font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    playbackRate !== 1
                      ? 'border-white bg-[#0064FF] text-white'
                      : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                  }`}
                >
                  <span>Velocidade: {playbackRate}x</span>
                </button>
              )}

              <button
                type="button"
                data-testid="tv-zoom-btn"
                aria-label="Alternar zoom cinematográfico"
                onClick={cycleVideoZoom}
                className={`flex w-full touch-manipulation items-center justify-between rounded-xl border px-4 py-3 text-left text-sm sm:text-base font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                  videoZoomMode !== 'original'
                    ? 'border-white bg-[#0064FF] text-white'
                    : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                <span className="inline-flex items-center">
                  <Maximize2 className="mr-2.5 h-5 w-5 shrink-0" />
                  Zoom: {zoomLabel}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={nightModeAudio}
                onClick={toggleNightMode}
                className={`flex w-full touch-manipulation items-center justify-between rounded-xl border px-4 py-3 text-left text-sm sm:text-base font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                  nightModeAudio
                    ? 'border-amber-300 bg-amber-500 text-slate-950 font-extrabold'
                    : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                <span>Modo Noturno</span>
                <span className="text-xs font-extrabold uppercase">
                  {nightModeAudio ? 'Ativo' : 'Off'}
                </span>
              </button>

              <button
                type="button"
                data-testid="tv-sleep-timer-btn"
                aria-label="Alternar Sleep Timer"
                onClick={cycleSleepTimer}
                className={`flex w-full touch-manipulation items-center justify-between rounded-xl border px-4 py-3 text-left text-sm sm:text-base font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                  sleepTimerOption !== 'off'
                    ? 'border-amber-300 bg-amber-500 text-slate-950 font-extrabold'
                    : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                <span className="inline-flex items-center">
                  <Timer className="mr-2.5 h-5 w-5 shrink-0" />
                  Sleep Timer
                </span>
                <span className="text-xs font-extrabold tabular-nums">
                  {sleepTimerOption === 'off'
                    ? 'Off'
                    : sleepTimerOption === 'episode'
                      ? 'Fim ep.'
                      : formatTime(sleepRemainingSeconds ?? 0)}
                </span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {seasons.map((season) => (
                <div key={season.seasonNumber} className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    {season.name ?? `Temporada ${season.seasonNumber}`}
                  </p>
                  <div className="space-y-2">
                    {season.episodes.map((ep) => {
                      const isCurrent =
                        season.seasonNumber === currentSeasonNumber &&
                        ep.episodeNumber === currentEpisodeNumber;
                      return (
                        <button
                          key={`${season.seasonNumber}-${ep.episodeNumber}`}
                          type="button"
                          aria-current={isCurrent ? 'true' : undefined}
                          data-drawer-initial={isCurrent ? 'true' : undefined}
                          onClick={() => {
                            setActiveDrawer('none');
                            setFocusZone('buttons');
                            onSelectEpisode?.(season.seasonNumber, ep.episodeNumber);
                          }}
                          className={`flex w-full touch-manipulation items-center justify-between rounded-xl border px-4 py-3 text-left text-sm sm:text-base transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                            isCurrent
                              ? 'border-white bg-[#0064FF] text-white font-bold'
                              : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                          }`}
                        >
                          <span className="mr-2 truncate">
                            E{ep.episodeNumber} · {ep.name}
                          </span>
                          {ep.runtimeMinutes && (
                            <span className="shrink-0 opacity-80">{ep.runtimeMinutes}m</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {postPlayOpen && !screensaverActive && (
        <div
          ref={postPlayRef}
          role="dialog"
          aria-modal="true"
          aria-label="Avaliação pós-reprodução"
          data-testid="tv-post-play-overlay"
          className="fixed inset-0 z-[55] flex items-center justify-center bg-black/85 p-6"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-2xl rounded-3xl border border-white/15 bg-[#0d1424] p-7 text-white shadow-2xl">
            <p className="text-xs font-bold uppercase tracking-widest text-[#3b82f6]">
              Você terminou de assistir
            </p>
            <h3 className="mt-1 text-2xl font-black">{title}</h3>

            <div className="mt-5">
              <p className="text-sm sm:text-base font-semibold text-slate-300">
                Quantos baldes de pipoca esse título merece? (1–6)
              </p>
              <div className="mt-3 flex flex-wrap items-center">
                {[1, 2, 3, 4, 5, 6].map((rating) => {
                  const selected = postPlayRating !== null && rating <= postPlayRating;
                  return (
                    <button
                      key={`post-rate-${rating}`}
                      type="button"
                      data-testid={`tv-post-play-rate-${rating}`}
                      aria-label={`Avaliar com ${rating} ${rating === 1 ? 'balde' : 'baldes'}`}
                      aria-pressed={postPlayRating === rating}
                      onClick={() => {
                        setPostPlayRating(rating);
                        onQuickRate?.(rating);
                      }}
                      className={`mr-2 mb-2 inline-flex touch-manipulation items-center rounded-xl border px-4 py-3 text-sm sm:text-base font-extrabold transition focus:outline-none focus:ring-2 focus:ring-white ${
                        selected
                          ? 'border-amber-300 bg-amber-500 text-slate-950'
                          : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                      }`}
                    >
                      <Star className={`mr-1.5 h-5 w-5 ${selected ? 'fill-slate-950 text-slate-950' : ''}`} />
                      {rating}
                    </button>
                  );
                })}
              </div>
              {postPlayRating !== null && (
                <p data-testid="tv-post-play-rated-msg" className="mt-2 text-sm font-bold text-emerald-400">
                  Avaliação registrada: {postPlayRating}/6 baldes!
                </p>
              )}
            </div>

            {relatedTitles.length > 0 && (
              <div className="mt-6">
                <p className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
                  Próximo título sugerido
                </p>
                <div className="flex flex-wrap -mx-1.5">
                  {relatedTitles.slice(0, 4).map((item) => {
                    const poster = item.posterPath ? tmdbImageUrl(item.posterPath, 'w185') : null;
                    return (
                      <div key={`rel-${item.id}`} className="w-1/2 sm:w-1/4 px-1.5 mb-2 box-border">
                        <button
                          type="button"
                          data-testid={`tv-post-play-related-${item.id}`}
                          onClick={() => {
                            setPostPlayOpen(false);
                            if (onSelectRelatedTitle) {
                              onSelectRelatedTitle(item);
                            } else {
                              handleClose();
                            }
                          }}
                          className="w-full touch-manipulation overflow-hidden rounded-xl border border-white/30 bg-[#111827] text-left text-white transition hover:bg-[#1e293b] focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
                        >
                          {poster ? (
                            <img
                              src={poster}
                              alt={item.title}
                              decoding="async"
                              className="h-28 w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-28 w-full items-center justify-center bg-slate-800 text-xs font-bold text-slate-300">
                              Claquet
                            </div>
                          )}
                          <p className="truncate px-2.5 py-2 text-sm font-bold text-white">
                            {item.title}
                          </p>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="mt-6 flex items-center justify-end">
              <button
                type="button"
                onClick={() => {
                  setPostPlayOpen(false);
                  if (isTizenAvPlayActive && avplayRef.current) {
                    avplayRef.current.seekTo(0);
                    avplayRef.current.play();
                    setPlaying(true);
                  } else {
                    const video = videoRef.current;
                    if (video) {
                      video.currentTime = 0;
                      void video.play().catch(() => {});
                    }
                  }
                  showHudTemporarily();
                }}
                className="mr-3 touch-manipulation rounded-2xl border border-white/30 bg-[#111827] px-5 py-3 text-sm sm:text-base font-bold text-white hover:bg-[#1e293b] focus:outline-none focus:ring-2 focus:ring-white"
              >
                Assistir novamente
              </button>
              <button
                type="button"
                onClick={() => {
                  setPostPlayOpen(false);
                  handleClose();
                }}
                className="touch-manipulation rounded-2xl border-2 border-white bg-[#0064FF] px-5 py-3 text-sm sm:text-base font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {exitConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar saída do player"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-6"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-md rounded-3xl border border-white/15 bg-[#0d1424] p-7 text-center text-white shadow-2xl">
            <h3 className="text-xl font-black">Deseja sair do player?</h3>
            <p className="mt-2 text-sm text-slate-300">
              Seu progresso será salvo automaticamente.
            </p>
            <div className="mt-6 flex items-center justify-center">
              <button
                ref={exitConfirmCancelRef}
                type="button"
                onClick={() => {
                  setExitConfirmOpen(false);
                  showHudTemporarily();
                }}
                className={`mr-3 touch-manipulation rounded-2xl border px-5 py-3 text-sm sm:text-base font-bold transition focus:outline-none ${
                  exitConfirmIndex === 0
                    ? 'border-white bg-[#0064FF] text-white ring-2 ring-white'
                    : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                Continuar assistindo
              </button>
              <button
                ref={exitConfirmLeaveRef}
                type="button"
                onClick={() => {
                  setExitConfirmOpen(false);
                  handleClose();
                }}
                className={`touch-manipulation rounded-2xl border px-5 py-3 text-sm sm:text-base font-bold transition focus:outline-none ${
                  exitConfirmIndex === 1
                    ? 'border-white bg-rose-600 text-white ring-2 ring-white'
                    : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                Sair do player
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
