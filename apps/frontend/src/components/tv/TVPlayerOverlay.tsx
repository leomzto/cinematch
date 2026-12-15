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
import {
  AlertTriangle,
  ArrowLeft,
  Captions,
  Check,
  FastForward,
  Layers,
  ListVideo,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  isSourcePtBrAudio,
  type CinestreamSeasonInfo,
  type CinestreamSource,
} from '@/lib/cinestream-api';
import {
  tmdbImageUrl,
  type TVCatalogRailItem,
  type TVPreferences,
} from './tv-types';

interface TVPlayerOverlayProps {
  title: string;
  subtitle?: string;
  sources: CinestreamSource[];
  initialSourceIndex?: number;
  initialPositionSeconds?: number;
  seasons?: CinestreamSeasonInfo[];
  currentSeasonNumber?: number;
  currentEpisodeNumber?: number;
  preferences: TVPreferences;
  screensaverBackdrops: TVCatalogRailItem[];
  onSelectEpisode?: (seasonNumber: number, episodeNumber: number) => void;
  onProgress?: (positionSeconds: number, durationSeconds: number) => void;
  onClose: () => void;
}

type FocusZone = 'seekbar' | 'buttons' | 'drawer';

const SEEK_COALESCE_MS = 150;

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function clampTime(targetSeconds: number, durationSeconds: number): number {
  if (!Number.isFinite(targetSeconds)) return 0;
  const max = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : targetSeconds;
  return Math.max(0, Math.min(max, targetSeconds));
}

export interface TVPlayerSeekBarHandle {
  syncTime: (timeSeconds: number, durationSeconds?: number) => void;
  seekBy: (deltaSeconds: number) => void;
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
        if (video && Number.isFinite(clamped)) {
          video.currentTime = clamped;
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
            currentTimeRef.current = timeSeconds;
            setCurrentTime(timeSeconds);
          }
        },
        seekBy(deltaSeconds: number) {
          const base = pendingTargetRef.current ?? currentTimeRef.current;
          scheduleSeek(base + deltaSeconds, false);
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
      [scheduleSeek],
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
          className={`group relative flex h-7 cursor-pointer touch-none items-center rounded-full px-1 outline-none transition ${
            focused ? 'ring-2 ring-[#0064FF] bg-white/10' : ''
          }`}
        >
          <div className="relative h-2 w-full rounded-full bg-white/25">
            <div
              className="h-full rounded-full bg-[#0064FF]"
              style={{ width: `${progressPct}%` }}
            />
            <div
              className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full bg-white transition-transform ${
                focused
                  ? 'h-6 w-6 border-4 border-[#0064FF] shadow-[0_0_18px_rgba(0,100,255,0.95)]'
                  : 'h-3.5 w-3.5 shadow-lg group-hover:scale-125'
              }`}
              style={{ left: `${progressPct}%` }}
            />
          </div>
        </div>
        <div className="flex items-center justify-start text-sm font-semibold tabular-nums text-white">
          <span>
            {formatTime(displayedTime)} / {formatTime(duration)}
          </span>
        </div>
      </div>
    );
  }),
);

export function TVPlayerOverlay({
  title,
  subtitle,
  sources,
  initialSourceIndex = 0,
  initialPositionSeconds = 0,
  seasons = [],
  currentSeasonNumber,
  currentEpisodeNumber,
  preferences,
  screensaverBackdrops,
  onSelectEpisode,
  onProgress,
  onClose,
}: TVPlayerOverlayProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<HlsType | null>(null);
  const hideHudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seekBarRef = useRef<TVPlayerSeekBarHandle | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lastSavedProgressAtRef = useRef(0);
  const initialPositionRef = useRef(initialPositionSeconds);
  initialPositionRef.current = initialPositionSeconds;

  const [activeSourceIndex, setActiveSourceIndex] = useState(initialSourceIndex);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hudVisible, setHudVisible] = useState(true);
  const [focusZone, setFocusZone] = useState<FocusZone>('buttons');
  const [focusedBtnIndex, setFocusedBtnIndex] = useState(0);
  const [activeDrawer, setActiveDrawer] = useState<'none' | 'sources' | 'episodes'>('none');
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(preferences.subtitleLanguage !== 'off');
  const [nextEpCountdown, setNextEpCountdown] = useState<number | null>(null);
  const nextEpCountdownRef = useRef<number | null>(null);
  nextEpCountdownRef.current = nextEpCountdown;
  const [screensaverActive, setScreensaverActive] = useState(false);
  const [screensaverSlide, setScreensaverSlide] = useState(0);
  const [clockText, setClockText] = useState('');

  const activeSource = sources[activeSourceIndex] ?? null;

  const nextEpisode = useMemo(() => {
    if (!seasons.length || typeof currentSeasonNumber !== 'number' || typeof currentEpisodeNumber !== 'number') {
      return null;
    }
    const seasonObj = seasons.find((s) => s.seasonNumber === currentSeasonNumber);
    if (!seasonObj) return null;
    const nextInSeason = seasonObj.episodes.find((ep) => ep.episodeNumber === currentEpisodeNumber + 1);
    if (nextInSeason) {
      return { seasonNumber: currentSeasonNumber, episodeNumber: nextInSeason.episodeNumber, name: nextInSeason.name };
    }
    const nextSeason = seasons.find((s) => s.seasonNumber === currentSeasonNumber + 1 && s.episodes.length > 0);
    if (nextSeason) {
      const firstEp = nextSeason.episodes[0];
      return { seasonNumber: nextSeason.seasonNumber, episodeNumber: firstEp.episodeNumber, name: firstEp.name };
    }
    return null;
  }, [seasons, currentSeasonNumber, currentEpisodeNumber]);

  const showHudTemporarily = useCallback(() => {
    setScreensaverActive(false);
    setHudVisible(true);
    if (hideHudTimerRef.current) clearTimeout(hideHudTimerRef.current);
    if (activeDrawer === 'none' && playing) {
      hideHudTimerRef.current = setTimeout(() => {
        setHudVisible(false);
      }, 4500);
    }
  }, [activeDrawer, playing]);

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

  // Carrega stream (HLS.js ou nativo)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeSource) return;

    let cancelled = false;
    setErrorMsg(null);
    setBuffering(true);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const setup = async () => {
      const isHls = activeSource.format === 'HLS' || activeSource.url.toLowerCase().includes('.m3u8');
      if (isHls && !video.canPlayType('application/vnd.apple.mpegurl')) {
        try {
          const HlsMod = (await import('hls.js')).default;
          if (cancelled) return;
          if (HlsMod.isSupported()) {
            const hls = new HlsMod({ enableWorker: true });
            hlsRef.current = hls;
            hls.loadSource(activeSource.url);
            hls.attachMedia(video);
            hls.on(HlsMod.Events.MANIFEST_PARSED, () => {
              const startPos = initialPositionRef.current;
              if (startPos > 3) {
                video.currentTime = startPos;
              }
              void video.play().catch(() => {});
            });
            hls.on(HlsMod.Events.ERROR, (_ev, data) => {
              if (data.fatal) {
                setBuffering(false);
                setErrorMsg(`Falha ao carregar fonte (${activeSource.providerName}). Troque de fonte no menu.`);
              }
            });
            return;
          }
        } catch {
          // fallback direto
        }
      }

      video.src = activeSource.url;
      video.load();
      const startPos = initialPositionRef.current;
      if (startPos > 3) {
        const onMeta = () => {
          video.currentTime = startPos;
          video.removeEventListener('loadedmetadata', onMeta);
        };
        video.addEventListener('loadedmetadata', onMeta);
      }
      void video.play().catch(() => {});
    };

    void setup();

    return () => {
      cancelled = true;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [activeSource]);

  const handleSeekCommitted = useCallback(
    (positionSeconds: number, durationSeconds: number) => {
      if (onProgress && durationSeconds > 0) {
        lastSavedProgressAtRef.current = Date.now();
        onProgress(positionSeconds, durationSeconds);
      }
    },
    [onProgress],
  );

  const handleFocusSeekZone = useCallback(() => {
    setFocusZone('seekbar');
  }, []);

  const togglePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
    showHudTemporarily();
  }, [showHudTemporarily]);

  const flushCurrentProgress = useCallback(() => {
    if (!onProgress) return;
    const video = videoRef.current;
    const fallback = seekBarRef.current?.getPosition();
    const pos = Math.max(0, video ? video.currentTime : (fallback?.currentTime ?? 0));
    const dur = Math.max(
      0,
      video && Number.isFinite(video.duration) ? video.duration : (fallback?.duration ?? 0),
    );
    lastSavedProgressAtRef.current = Date.now();
    onProgress(pos, dur);
  }, [onProgress]);

  const handleClose = useCallback(() => {
    flushCurrentProgress();
    onClose();
  }, [flushCurrentProgress, onClose]);

  useEffect(() => {
    if (!nextEpisode || !preferences.autoplayNextEpisode) {
      setNextEpCountdown(null);
    }
  }, [nextEpisode, preferences.autoplayNextEpisode]);

  useEffect(() => {
    if (nextEpCountdown === null || !nextEpisode || !onSelectEpisode) return;
    if (nextEpCountdown <= 0) {
      onSelectEpisode(nextEpisode.seasonNumber, nextEpisode.episodeNumber);
      return;
    }
    const t = setTimeout(() => {
      setNextEpCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => clearTimeout(t);
  }, [nextEpCountdown, nextEpisode, onSelectEpisode]);

  // Foco visual nos botões quando focusZone === 'buttons'
  useEffect(() => {
    if (focusZone === 'buttons' && hudVisible && activeDrawer === 'none') {
      buttonRefs.current[focusedBtnIndex]?.focus();
    } else if (focusZone === 'seekbar' && hudVisible && activeDrawer === 'none') {
      seekBarRef.current?.focus();
    }
  }, [focusZone, focusedBtnIndex, hudVisible, activeDrawer]);

  // Controle de teclado/D-Pad com Foco Estrito na Seekbar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (screensaverActive) {
        e.preventDefault();
        setScreensaverActive(false);
        showHudTemporarily();
        return;
      }

      const key = e.key;
      const keyCode = e.keyCode;

      if (key === 'Escape' || key === 'Backspace' || keyCode === 10009 || keyCode === 461) {
        e.preventDefault();
        if (activeDrawer !== 'none') {
          setActiveDrawer('none');
          setFocusZone('buttons');
        } else if (hudVisible) {
          setHudVisible(false);
        } else {
          handleClose();
        }
        return;
      }

      // Teclas dedicadas de mídia funcionam sempre
      if (key === 'MediaFastForward' || keyCode === 417) {
        e.preventDefault();
        showHudTemporarily();
        seekBarRef.current?.seekBy(15);
        return;
      }
      if (key === 'MediaRewind' || keyCode === 412) {
        e.preventDefault();
        showHudTemporarily();
        seekBarRef.current?.seekBy(-15);
        return;
      }
      if (key === 'MediaPlayPause' || key === ' ' || keyCode === 10252) {
        e.preventDefault();
        togglePlayPause();
        return;
      }
      if (key === 'MediaPlay' || keyCode === 415) {
        e.preventDefault();
        const video = videoRef.current;
        if (video && video.paused) {
          void video.play().catch(() => {});
          setPlaying(true);
        }
        showHudTemporarily();
        return;
      }
      if (key === 'MediaPause' || keyCode === 19) {
        e.preventDefault();
        const video = videoRef.current;
        if (video && !video.paused) {
          video.pause();
          setPlaying(false);
        }
        showHudTemporarily();
        return;
      }
      if (key === 'MediaTrackNext' && nextEpisode && onSelectEpisode) {
        e.preventDefault();
        onSelectEpisode(nextEpisode.seasonNumber, nextEpisode.episodeNumber);
        return;
      }

      if (activeDrawer !== 'none') return;

      showHudTemporarily();

      if (key === 'ArrowUp') {
        e.preventDefault();
        setFocusZone('seekbar');
      } else if (key === 'ArrowDown') {
        e.preventDefault();
        setFocusZone('buttons');
      } else if (key === 'ArrowLeft') {
        e.preventDefault();
        if (focusZone === 'seekbar') {
          seekBarRef.current?.seekBy(-15);
        } else {
          const totalBtns = buttonRefs.current.filter(Boolean).length;
          if (totalBtns > 0) {
            setFocusedBtnIndex((i) => (i - 1 + totalBtns) % totalBtns);
          }
        }
      } else if (key === 'ArrowRight') {
        e.preventDefault();
        if (focusZone === 'seekbar') {
          seekBarRef.current?.seekBy(15);
        } else {
          const totalBtns = buttonRefs.current.filter(Boolean).length;
          if (totalBtns > 0) {
            setFocusedBtnIndex((i) => (i + 1) % totalBtns);
          }
        }
      } else if (key === 'Enter' && focusZone === 'seekbar') {
        e.preventDefault();
        togglePlayPause();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    screensaverActive,
    activeDrawer,
    hudVisible,
    focusZone,
    showHudTemporarily,
    togglePlayPause,
    nextEpisode,
    onSelectEpisode,
    handleClose,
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

  return (
    <div
      className="fixed inset-0 z-50 bg-black text-white select-none overflow-hidden"
      onMouseMove={showHudTemporarily}
      onClick={showHudTemporarily}
    >
      <video
        ref={videoRef}
        className="h-full w-full object-contain bg-black"
        preload="metadata"
        playsInline
        muted={muted}
        onPlay={() => {
          setPlaying(true);
          if (lastSavedProgressAtRef.current === 0) {
            flushCurrentProgress();
          }
        }}
        onPause={() => setPlaying(false)}
        onWaiting={() => setBuffering(true)}
        onCanPlay={() => setBuffering(false)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration || 0;
          seekBarRef.current?.syncTime(e.currentTarget.currentTime, d);
          if (lastSavedProgressAtRef.current === 0) {
            flushCurrentProgress();
          }
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          const d = e.currentTarget.duration || 0;
          seekBarRef.current?.syncTime(t, d);
          const now = Date.now();
          if (onProgress && d > 0 && now - lastSavedProgressAtRef.current >= 5_000) {
            lastSavedProgressAtRef.current = now;
            onProgress(t, d);
          }
          if (nextEpisode && preferences.autoplayNextEpisode && d > 60) {
            const remaining = Math.ceil(d - t);
            if (remaining <= 40 && remaining > 0 && nextEpCountdownRef.current === null) {
              setNextEpCountdown(Math.min(10, remaining));
            } else if (remaining > 42 && nextEpCountdownRef.current !== null) {
              setNextEpCountdown(null);
            }
          }
        }}
        onEnded={(e) => {
          const d = e.currentTarget.duration || 0;
          if (onProgress && d > 0) {
            lastSavedProgressAtRef.current = Date.now();
            onProgress(d, d);
          }
        }}
        onError={() => {
          setBuffering(false);
          setErrorMsg('Erro ao reproduzir este stream. Tente outra fonte em "Fontes".');
        }}
      >
        {subtitlesEnabled &&
          activeSource?.subtitleTracks?.map((sub, i) => (
            <track
              key={`${sub.code}-${i}`}
              kind="subtitles"
              src={sub.url}
              srcLang={sub.code}
              label={sub.label}
              default={i === 0}
            />
          ))}
      </video>

      {/* Buffering / Erro */}
      {buffering && !errorMsg && !screensaverActive && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="flex items-center gap-3 rounded-2xl bg-black/70 px-5 py-3 backdrop-blur">
            <Loader2 className="h-6 w-6 animate-spin text-[#0064FF]" />
            <span className="text-sm font-semibold">Carregando stream...</span>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/80 p-6">
          <div className="max-w-md rounded-2xl border border-rose-500/40 bg-[#0d1424] p-6 text-center shadow-2xl">
            <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-rose-400" />
            <p className="text-base font-bold">{errorMsg}</p>
            <div className="mt-5 flex justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setActiveDrawer('sources');
                  setFocusZone('drawer');
                }}
                className="rounded-xl bg-[#0064FF] px-4 py-2.5 text-sm font-bold text-white"
              >
                Trocar Fonte
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold"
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

      {/* Overlay Próximo Episódio (últimos 40s) */}
      {nextEpCountdown !== null && nextEpisode && onSelectEpisode && !screensaverActive && (
        <div className="absolute bottom-32 right-8 z-30 w-96 rounded-2xl border border-white/20 bg-[#0d1424]/96 p-5 shadow-2xl backdrop-blur-xl">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#3b82f6]">
            Próximo episódio em {nextEpCountdown}s
          </p>
          <p className="mt-1 truncate text-base font-extrabold">
            T{nextEpisode.seasonNumber}:E{nextEpisode.episodeNumber} — {nextEpisode.name}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">Continua em reprodução automática</p>
          <div className="mt-3.5 flex gap-2.5">
            <button
              type="button"
              autoFocus
              onClick={() => onSelectEpisode(nextEpisode.seasonNumber, nextEpisode.episodeNumber)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border-2 border-white bg-[#0064FF] px-3 py-2.5 text-xs font-bold text-white shadow-[0_0_20px_rgba(0,100,255,0.6)] focus:outline-none focus:ring-2 focus:ring-white"
            >
              <SkipForward className="h-4 w-4" />
              Assistir Próximo
            </button>
            <button
              type="button"
              onClick={() => setNextEpCountdown(null)}
              className="rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-semibold"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* HUD Principal */}
      {hudVisible && !screensaverActive && (
        <div className="absolute inset-0 z-20 flex flex-col justify-between bg-gradient-to-b from-black/80 via-transparent to-black/90 p-5 sm:p-8">
          {/* Topo */}
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleClose}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-black/50 text-white backdrop-blur transition hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-white"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <div>
                <h2 className="text-lg sm:text-2xl font-extrabold">{title}</h2>
                {subtitle && <p className="text-xs sm:text-sm text-slate-300">{subtitle}</p>}
              </div>
            </div>

            {activeBadge && (
              <span className="rounded-full border border-white/25 bg-[#0d1424]/90 px-4 py-1.5 text-xs font-bold text-emerald-400 backdrop-blur">
                {activeBadge}
              </span>
            )}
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

            {/* Linha de botões */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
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
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0064FF] px-4 py-2.5 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-white focus:scale-105"
                >
                  {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-white" />}
                  {playing ? 'Pausar' : 'Reproduzir'}
                </button>

                <button
                  ref={(el) => {
                    buttonRefs.current[1] = el;
                  }}
                  type="button"
                  onFocus={() => {
                    setFocusZone('buttons');
                    setFocusedBtnIndex(1);
                  }}
                  onClick={() => seekBarRef.current?.seekBy(-15)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-white"
                >
                  <RotateCcw className="h-4 w-4" />
                  -15s
                </button>

                <button
                  ref={(el) => {
                    buttonRefs.current[2] = el;
                  }}
                  type="button"
                  onFocus={() => {
                    setFocusZone('buttons');
                    setFocusedBtnIndex(2);
                  }}
                  onClick={() => seekBarRef.current?.seekBy(15)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-white"
                >
                  <RotateCw className="h-4 w-4" />
                  +15s
                </button>

                <button
                  ref={(el) => {
                    buttonRefs.current[3] = el;
                  }}
                  type="button"
                  onFocus={() => {
                    setFocusZone('buttons');
                    setFocusedBtnIndex(3);
                  }}
                  onClick={() =>
                    seekBarRef.current?.seekBy(preferences.skipIntroSeconds || 85)
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-white"
                >
                  <FastForward className="h-4 w-4" />
                  Pular Abertura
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
                  onClick={() => setMuted((m) => !m)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-white"
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <button
                  ref={(el) => {
                    buttonRefs.current[5] = el;
                  }}
                  type="button"
                  onFocus={() => {
                    setFocusZone('buttons');
                    setFocusedBtnIndex(5);
                  }}
                  onClick={() => setSubtitlesEnabled((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-white ${
                    subtitlesEnabled
                      ? 'border-[#0064FF] bg-[#0064FF]/25 text-white'
                      : 'border-white/20 bg-white/10 text-slate-300'
                  }`}
                >
                  <Captions className="h-4 w-4" />
                  Legendas
                </button>

                <button
                  ref={(el) => {
                    buttonRefs.current[6] = el;
                  }}
                  type="button"
                  onFocus={() => {
                    setFocusZone('buttons');
                    setFocusedBtnIndex(6);
                  }}
                  onClick={() => {
                    setActiveDrawer((d) => (d === 'sources' ? 'none' : 'sources'));
                    setFocusZone('drawer');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-white"
                >
                  <Layers className="h-4 w-4" />
                  Fontes ({sources.length})
                </button>

                {seasons.length > 0 && onSelectEpisode && (
                  <button
                    ref={(el) => {
                      buttonRefs.current[7] = el;
                    }}
                    type="button"
                    onFocus={() => {
                      setFocusZone('buttons');
                      setFocusedBtnIndex(7);
                    }}
                    onClick={() => {
                      setActiveDrawer((d) => (d === 'episodes' ? 'none' : 'episodes'));
                      setFocusZone('drawer');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-white"
                  >
                    <ListVideo className="h-4 w-4" />
                    Episódios
                  </button>
                )}

                {nextEpisode && onSelectEpisode && (
                  <button
                    ref={(el) => {
                      buttonRefs.current[8] = el;
                    }}
                    type="button"
                    onFocus={() => {
                      setFocusZone('buttons');
                      setFocusedBtnIndex(8);
                    }}
                    onClick={() =>
                      onSelectEpisode(nextEpisode.seasonNumber, nextEpisode.episodeNumber)
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/20 px-3 py-2.5 text-xs font-bold text-emerald-200 focus:outline-none focus:ring-2 focus:ring-white"
                  >
                    <SkipForward className="h-4 w-4" />
                    Próximo Ep.
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Gaveta de Fontes ou Episódios */}
      {activeDrawer !== 'none' && (
        <div className="absolute right-0 top-0 bottom-0 z-30 w-full max-w-md border-l border-white/15 bg-[#070c18]/95 p-6 backdrop-blur-xl overflow-y-auto">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-lg font-extrabold">
              {activeDrawer === 'sources' ? 'Trocar Fonte / Add-on' : 'Temporadas e Episódios'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setActiveDrawer('none');
                setFocusZone('buttons');
              }}
              className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-semibold"
            >
              Fechar
            </button>
          </div>

          {activeDrawer === 'sources' ? (
            <div className="space-y-2">
              {sources.map((src, idx) => {
                const isPt = isSourcePtBrAudio(src);
                const selected = idx === activeSourceIndex;
                return (
                  <button
                    key={`${src.url}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveSourceIndex(idx);
                      setActiveDrawer('none');
                      setFocusZone('buttons');
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                      selected
                        ? 'border-[#0064FF] bg-[#0064FF]/20'
                        : 'border-white/10 bg-white/5 hover:bg-white/10'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold">{src.label ?? src.providerName}</p>
                      <p className="text-xs text-slate-300">
                        {src.quality ?? 'HD'} • {src.format} •{' '}
                        <span className={isPt ? 'text-emerald-400 font-bold' : 'text-amber-300'}>
                          {isPt ? 'PT-BR' : 'EN / Original'}
                        </span>
                      </p>
                    </div>
                    {selected && <Check className="h-4 w-4 shrink-0 text-[#0064FF]" />}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-4">
              {seasons.map((season) => (
                <div key={season.seasonNumber} className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    {season.name ?? `Temporada ${season.seasonNumber}`}
                  </p>
                  <div className="space-y-1.5">
                    {season.episodes.map((ep) => {
                      const isCurrent =
                        season.seasonNumber === currentSeasonNumber &&
                        ep.episodeNumber === currentEpisodeNumber;
                      return (
                        <button
                          key={`${season.seasonNumber}-${ep.episodeNumber}`}
                          type="button"
                          onClick={() => {
                            setActiveDrawer('none');
                            setFocusZone('buttons');
                            onSelectEpisode?.(season.seasonNumber, ep.episodeNumber);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl border p-2.5 text-left text-xs transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                            isCurrent
                              ? 'border-[#0064FF] bg-[#0064FF]/20 font-bold'
                              : 'border-white/10 bg-white/5 hover:bg-white/10'
                          }`}
                        >
                          <span className="truncate">
                            E{ep.episodeNumber} · {ep.name}
                          </span>
                          {ep.runtimeMinutes && (
                            <span className="shrink-0 opacity-60">{ep.runtimeMinutes}m</span>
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
    </div>
  );
}
