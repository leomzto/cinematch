'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type HlsType from 'hls.js';
import type { MediaInfo as DashMediaInfo, MediaPlayerClass } from 'dashjs';
import {
  AlertTriangle,
  Captions,
  Cast,
  CheckCircle2,
  Gauge,
  Info,
  Languages,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Smartphone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { isPtBrLanguage, normalizeStreamingLanguageCode } from '@claquet/shared';
import { CineStreamDlnaModal } from '@/components/cinestream/CineStreamDlnaModal';
import {
  SubtitleSettingsPanel,
  getSubtitleStyleObject,
} from '@/components/cinestream/SubtitleSettingsPanel';
import { Button } from '@/components/ui/Button';
import { useClaquetCast } from '@/context/ClaquetCastContext';
import { getApiBaseUrl } from '@/lib/api';
import type { CinestreamSource } from '@/lib/cinestream-api';
import type { CastSeasonItem } from '@/lib/claquet-cast/types';
import {
  convertSrtToVtt,
  findNextAvailableSourceIndex,
  getAlternativeAudioSources,
  type InternalAudioTrackOption,
} from '@/lib/cinestream-player-utils';
import {
  buildSubtitleProxyFallbackUrl,
  DEFAULT_SUBTITLE_SETTINGS,
  getActiveSubtitleCues,
  loadSubtitleSettings,
  parseVttCues,
  probeStreamSource,
  resolveSubtitleFetchUrl,
  saveSubtitleSettings,
  type SubtitleCue,
  type SubtitleSettings,
} from '@/lib/cinestream-subtitle-settings';

export interface CineStreamPlayerProps {
  title: string;
  subtitle?: string;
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
  onProgress?: (positionSeconds: number, durationSeconds: number) => void;
  onPlaybackComplete?: (durationSeconds: number) => void;
  onNextEpisode?: () => void;
  hasNextEpisode?: boolean;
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
  sources,
  audioNotice,
  initialPositionSeconds = 0,
  expectedMedia,
  castMeta,
  allowIframeAutoComplete = false,
  onProgress,
  onPlaybackComplete,
  onNextEpisode,
  hasNextEpisode = false,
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
  const [playbackRate, setPlaybackRate] = useState(1);
  const [subtitleWarning, setSubtitleWarning] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(initialPositionSeconds);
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
  const [duration, setDuration] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isLandscapeLocked, setIsLandscapeLocked] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [dlnaModalOpen, setDlnaModalOpen] = useState(false);
  const { session: castSession } = useClaquetCast();

  const activeSource = sources[activeSourceIndex] ?? null;

  // Load persisted subtitle customization on mount
  useEffect(() => {
    setSubtitleSettings(loadSubtitleSettings());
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
    setFailedSourceCount(0);
    setBrokenSourceIndices(new Set());
    setActiveSourceIndex(0);
    setPlayerError(null);
    setSubtitleWarning(null);
    setInternalAudioTracks([]);
    setSelectedInternalAudioIndex(0);
    completedEmittedRef.current = false;
    resumedOnceRef.current = false;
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

  const tryFallbackSource = useCallback(
    (reason: string) => {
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
        setPlayerError(`${reason} Nenhuma outra fonte direta compatível disponível.`);
      }
    },
    [activeSourceIndex, sources],
  );

  const handleSelectSourceIndex = useCallback((nextIdx: number) => {
    failedSourcesRef.current.delete(nextIdx);
    setFailedSourceCount(failedSourcesRef.current.size);
    setPlayerError(null);
    setActiveSourceIndex(nextIdx);
  }, []);

  // Configure playback engine per active source format (MP4, HLS via hls.js + native fallback, DASH via dash.js)
  useEffect(() => {
    const video = videoRef.current;

    const cleanupEngines = () => {
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
        } catch {
          // Ignore teardown errors
        }
        hlsRef.current = null;
      }
      if (dashRef.current) {
        try {
          if (typeof dashRef.current.destroy === 'function') {
            dashRef.current.destroy();
          } else {
            dashRef.current.reset?.();
          }
        } catch {
          // Ignore teardown errors
        }
        dashRef.current = null;
      }
      dashTracksRef.current = [];
      if (video) {
        video.removeAttribute('src');
        if (typeof video.load === 'function') {
          video.load();
        }
      }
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

    if (activeSource.format === 'HLS') {
      void (async () => {
        try {
          const hlsModule = await import('hls.js');
          if (cancelled) return;
          const Hls = hlsModule.default;

          if (Hls && typeof Hls.isSupported === 'function' && Hls.isSupported()) {
            const isFileProtocol = typeof window !== 'undefined' && window.location.protocol === 'file:';
            const hls = new Hls({ enableWorker: !isFileProtocol });
            hlsRef.current = hls;
            let recoveredMediaOnce = false;
            let nativeFallbackTried = false;
            let preferredApplied = false;

            const syncHlsAudioTracks = () => {
              if (cancelled) return;
              const rawTracks = Array.isArray(hls.audioTracks) ? hls.audioTracks : [];
              const mapped: InternalAudioTrackOption[] = rawTracks.map((track, idx) => {
                const code =
                  normalizeStreamingLanguageCode(track.lang, track.name) || track.lang || 'und';
                const label = track.name || code.toUpperCase();
                const ptBr = isPtBrLanguage(code, label);
                return {
                  id: `hls-${track.id ?? idx}`,
                  index: idx,
                  engine: 'hls',
                  code,
                  label,
                  isDubbed: ptBr,
                };
              });
              setInternalAudioTracks(mapped);

              if (!preferredApplied && mapped.length > 0) {
                preferredApplied = true;
                const ptTrack = mapped.find((t) => isPtBrLanguage(t.code, t.label));
                if (ptTrack && hls.audioTrack !== ptTrack.index) {
                  hls.audioTrack = ptTrack.index;
                  setSelectedInternalAudioIndex(ptTrack.index);
                } else {
                  setSelectedInternalAudioIndex(hls.audioTrack >= 0 ? hls.audioTrack : 0);
                }
              }
            };

            hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, syncHlsAudioTracks);
            hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_evt, data) => {
              if (!cancelled && typeof data?.id === 'number') {
                setSelectedInternalAudioIndex(data.id);
              }
            });
            hls.on(Hls.Events.ERROR, (_evt, data) => {
              if (cancelled || !data?.fatal) return;
              const detailStr = typeof data.details === 'string' ? data.details : '';
              if (detailStr === 'manifestParsingError' && !nativeFallbackTried) {
                nativeFallbackTried = true;
                cleanupEngines();
                video.src = activeSource.url;
                return;
              }
              if (
                data.type === Hls.ErrorTypes.MEDIA_ERROR &&
                !recoveredMediaOnce &&
                typeof hls.recoverMediaError === 'function'
              ) {
                recoveredMediaOnce = true;
                hls.recoverMediaError();
                return;
              }
              cleanupEngines();
              tryFallbackSource('Falha na reprodução HLS.');
            });

            hls.loadSource(activeSource.url);
            hls.attachMedia(video);
            return;
          }

          if (
            typeof video.canPlayType === 'function' &&
            video.canPlayType('application/vnd.apple.mpegurl')
          ) {
            video.src = activeSource.url;
            return;
          }

          tryFallbackSource('Seu navegador não oferece suporte para reproduzir este formato de vídeo.');
        } catch {
          if (!cancelled) {
            tryFallbackSource('Não foi possível iniciar o reprodutor para esta fonte.');
          }
        }
      })();

      return () => {
        cancelled = true;
        cleanupEngines();
      };
    }

    if (activeSource.format === 'DASH') {
      const hasMse =
        typeof MediaSource !== 'undefined' ||
        typeof (window as unknown as { ManagedMediaSource?: unknown }).ManagedMediaSource !==
          'undefined';

      if (!hasMse) {
        tryFallbackSource('Seu navegador não oferece suporte para reproduzir este formato de vídeo.');
        return () => {
          cleanupEngines();
        };
      }

      void (async () => {
        try {
          const dashModule = (await import('dashjs')) as {
            MediaPlayer?: () => { create: () => MediaPlayerClass };
            default?: { MediaPlayer?: () => { create: () => MediaPlayerClass } };
          };
          if (cancelled) return;

          const mediaPlayerFactory =
            dashModule.MediaPlayer ?? dashModule.default?.MediaPlayer;
          if (!mediaPlayerFactory) {
            tryFallbackSource('Reprodutor indisponível para esta fonte.');
            return;
          }

          const player = mediaPlayerFactory().create();
          dashRef.current = player;
          let preferredApplied = false;

          const syncDashAudioTracks = () => {
            if (cancelled) return;
            const tracks = player.getTracksFor?.('audio') ?? [];
            dashTracksRef.current = tracks;
            const mapped: InternalAudioTrackOption[] = tracks.map((track, idx) => {
              const rawLabel = track.labels?.[0]?.text ?? '';
              const code =
                normalizeStreamingLanguageCode(track.lang, rawLabel) || track.lang || 'und';
              const label = rawLabel || code.toUpperCase();
              return {
                id: `dash-${track.id ?? idx}`,
                index: idx,
                engine: 'dash',
                code,
                label,
                isDubbed: isPtBrLanguage(code, label),
              };
            });
            setInternalAudioTracks(mapped);

            if (!preferredApplied && tracks.length > 0) {
              preferredApplied = true;
              const ptIndex = mapped.findIndex((t) => isPtBrLanguage(t.code, t.label));
              const currentTrack = player.getCurrentTrackFor?.('audio') ?? null;
              if (ptIndex >= 0) {
                if (tracks[ptIndex] !== currentTrack) {
                  player.setCurrentTrack?.(tracks[ptIndex]);
                }
                setSelectedInternalAudioIndex(ptIndex);
              } else {
                const activeIdx = currentTrack ? tracks.indexOf(currentTrack) : 0;
                setSelectedInternalAudioIndex(activeIdx >= 0 ? activeIdx : 0);
              }
            }
          };

          player.on('streamInitialized', syncDashAudioTracks);
          player.on('trackChangeRendered', (evt: { mediaType?: string }) => {
            if (cancelled || evt?.mediaType !== 'audio') return;
            const tracks = dashTracksRef.current;
            const cur = player.getCurrentTrackFor?.('audio');
            const idx = cur ? tracks.indexOf(cur) : -1;
            if (idx >= 0) {
              setSelectedInternalAudioIndex(idx);
            }
          });
          player.on('error', () => {
            if (cancelled) return;
            cleanupEngines();
            tryFallbackSource('Falha na reprodução DASH.');
          });

          player.initialize(video, activeSource.url, false);
        } catch {
          if (!cancelled) {
            tryFallbackSource('Não foi possível iniciar o reprodutor para esta fonte.');
          }
        }
      })();

      return () => {
        cancelled = true;
        cleanupEngines();
      };
    }

    return undefined;
  }, [activeSource, tryFallbackSource]);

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
          const primaryUrl = resolveSubtitleFetchUrl(sub.url, apiBaseUrl);
          if (!primaryUrl) return;
          try {
            let res = await fetch(primaryUrl, { signal: controller.signal });
            if (!res.ok) {
              const proxyUrl = buildSubtitleProxyFallbackUrl(primaryUrl, apiBaseUrl);
              if (proxyUrl) {
                res = await fetch(proxyUrl, { signal: controller.signal });
              }
            }
            if (!res.ok) {
              if (sub.format === 'srt' || sub.url.includes('/subtitles/proxy')) {
                hadError = true;
              }
              return;
            }
            const rawText = await res.text();
            if (cancelled) return;
            const clean = rawText.replace(/^\uFEFF/, '').trim();
            const vttText = /^WEBVTT\b/i.test(clean) ? `${clean}\n` : convertSrtToVtt(rawText);
            const blob = new Blob([vttText], { type: 'text/vtt;charset=utf-8' });
            const blobUrl = URL.createObjectURL(blob);
            createdBlobUrls.push(blobUrl);
            nextMap[key] = blobUrl;
            const cues = parseVttCues(vttText);
            if (cues.length > 0) {
              nextCues[key] = cues;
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

  const syncTextTracks = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.textTracks) return;
    const selectedIdx = resolvedTracks.findIndex((t) => t.key === selectedSubtitleKey);

    for (let i = 0; i < video.textTracks.length; i += 1) {
      const track = video.textTracks[i];
      if (selectedSubtitleKey !== 'off' && selectedIdx >= 0 && i === selectedIdx) {
        // Quando o overlay customizado está ativo (suporta atraso, cor, tamanho, fonte), ocultamos o cue nativo para evitar legenda duplicada
        track.mode = hasCustomSubtitleOverlay ? 'hidden' : 'showing';
      } else {
        track.mode = 'disabled';
      }
    }
  }, [selectedSubtitleKey, resolvedTracks, hasCustomSubtitleOverlay]);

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

  const seekBy = useCallback((deltaSeconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    const maxTime = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
    const next = Math.max(0, Math.min(maxTime, video.currentTime + deltaSeconds));
    video.currentTime = next;
    setCurrentTime(next);
  }, []);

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
        await nativeDlna.setOrientation({ orientation: 'portrait' }).catch(() => {});
      }
      if (orientationApi?.lock) {
        await orientationApi
          .lock('portrait')
          .catch(() => orientationApi.unlock?.());
      } else {
        try {
          orientationApi?.unlock?.();
        } catch {
          // Ignore
        }
      }
    }
  }, [isFullscreen, isLandscapeLocked, toggleFullscreen]);

  const handleMarkComplete = useCallback(() => {
    if (completedEmittedRef.current) return;
    completedEmittedRef.current = true;
    onPlaybackComplete?.(duration || currentTime);
  }, [onPlaybackComplete, duration, currentTime]);

  const iframeSrc = useMemo(() => {
    if (!activeSource || activeSource.format !== 'IFRAME') return '';
    return activeSource.url;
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
        onProgress?.(clampedPos, dur);
      }

      // Nunca conclui por progresso isolado (>=90%) nem sem confirmação real de suporte a `ended`.
      if (evName === 'ended' && allowIframeAutoComplete && !completedEmittedRef.current) {
        completedEmittedRef.current = true;
        onPlaybackComplete?.(dur);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [activeSource, iframeSrc, expectedMedia, allowIframeAutoComplete, onProgress, onPlaybackComplete]);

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
    <div
      ref={containerRef}
      className="overflow-hidden rounded-[18px] border border-white/10 bg-[#050810] text-[#f4f6fc] shadow-[0_24px_64px_-20px_rgba(0,0,0,0.8)]"
    >
      {/* Top title & selector bar */}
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
              onChange={(e) => setSelectedSubtitleKey(e.target.value)}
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
        </div>
      </div>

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
          ) : null}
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
                <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={onNextEpisode}>
                  Próximo episódio
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <div
          ref={viewportRef}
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
            playsInline
            preload="metadata"
            onClick={toggleControlsVisibility}
            onDoubleClick={() => void toggleFullscreen()}
            className="h-full w-full bg-black object-contain"
            onLoadedMetadata={(e) => {
              const video = e.currentTarget as VideoWithAudioTracks;
              const dur = Number.isFinite(video.duration) ? video.duration : 0;
              setDuration(dur);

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

              if (
                !resumedOnceRef.current &&
                initialPositionSeconds > 0 &&
                (dur === 0 || initialPositionSeconds < dur - 5)
              ) {
                resumedOnceRef.current = true;
                video.currentTime = initialPositionSeconds;
                setCurrentTime(initialPositionSeconds);
              }
            }}
            onPlay={() => {
              setPlaying(true);
              setPlayerError(null);
            }}
            onPlaying={() => {
              setPlaying(true);
              setPlayerError(null);
            }}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => {
              const video = e.currentTarget;
              const pos = video.currentTime;
              const dur = Number.isFinite(video.duration) ? video.duration : 0;
              setCurrentTime(pos);
              setDuration(dur);
              const now = Date.now();
              if (now - lastTimeUpdateProgressRef.current >= 4000) {
                lastTimeUpdateProgressRef.current = now;
                onProgress?.(pos, dur);
              }
              if (dur > 0 && pos / dur >= 0.9) {
                handleMarkComplete();
              }
            }}
            onEnded={() => {
              setPlaying(false);
              handleMarkComplete();
            }}
            onError={() =>
              tryFallbackSource(`Não foi possível reproduzir ${activeSource.format} nesta fonte.`)
            }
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

          {/* Custom styled subtitle overlay (always confined inside the video frame) */}
          {hasCustomSubtitleOverlay && visibleSubtitleLines.length > 0 ? (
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
              {visibleSubtitleLines.map((line, lineIdx) => (
                <span
                  key={`${lineIdx}-${line.slice(0, 24)}`}
                  className="max-w-4xl whitespace-pre-line rounded-md px-2 py-0.5 font-medium tracking-wide sm:px-2.5 sm:py-1"
                  style={getSubtitleStyleObject(subtitleSettings, isFullscreen)}
                >
                  {line}
                </span>
              ))}
            </div>
          ) : null}

          {/* Center play/pause button overlay (only when paused, or in fullscreen when controls are visible) */}
          {!playing || (isFullscreen && controlsVisible) ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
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

          {/* Subtitle customization popover */}
          {subtitlePanelOpen ? (
            <SubtitleSettingsPanel
              settings={subtitleSettings}
              onChange={handleSubtitleSettingsChange}
              onClose={() => setSubtitlePanelOpen(false)}
            />
          ) : null}

          {/* Responsive control bar: below video when not fullscreen (never covers video), floating overlay in fullscreen */}
          <div
            onClick={(e) => e.stopPropagation()}
            className={
              isFullscreen
                ? `absolute inset-x-0 bottom-0 z-20 space-y-1.5 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-3 pb-3 pt-8 transition-opacity duration-300 sm:space-y-2.5 sm:px-6 sm:pb-4 sm:pt-10 ${
                    controlsVisible || !playing || subtitlePanelOpen
                      ? 'opacity-100'
                      : 'pointer-events-none opacity-0'
                  }`
                : 'space-y-2 border-t border-white/10 bg-[#0a101e] px-3 py-2.5 sm:px-5 sm:py-3'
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
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 sm:gap-1.5">
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={playing ? 'Pausar' : 'Reproduzir'}
                  className="inline-flex h-8 w-8 touch-manipulation items-center justify-center rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] shadow-[0_6px_20px_-4px_rgba(104,123,255,0.85)] transition-transform hover:scale-105 hover:bg-[var(--primary-hover)] sm:h-10 sm:w-10"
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
                  className="inline-flex h-8 touch-manipulation items-center gap-1 rounded-full border border-white/15 bg-black/40 px-2 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/20 sm:h-9 sm:px-3"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">-10s</span>
                </button>
                <button
                  type="button"
                  onClick={() => seekBy(10)}
                  aria-label="Avançar 10 segundos"
                  className="inline-flex h-8 touch-manipulation items-center gap-1 rounded-full border border-white/15 bg-black/40 px-2 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/20 sm:h-9 sm:px-3"
                >
                  <span className="hidden sm:inline">+10s</span>
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? 'Ativar som' : 'Silenciar'}
                  className="inline-flex h-8 w-8 touch-manipulation items-center justify-center rounded-full border border-white/15 bg-black/40 text-white backdrop-blur-sm transition-colors hover:bg-white/20 sm:ml-1 sm:h-9 sm:w-9"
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
                  onClick={handleCyclePlaybackRate}
                  aria-label="Velocidade de reprodução"
                  title="Alterar velocidade de reprodução"
                  className="inline-flex h-8 touch-manipulation items-center gap-1 rounded-lg border border-white/15 bg-black/40 px-2 text-[11px] font-semibold text-slate-100 backdrop-blur-sm transition-colors hover:bg-white/20 sm:h-9 sm:px-2.5 sm:text-xs"
                >
                  <Gauge className="hidden h-3.5 w-3.5 text-[var(--gold)] sm:block" aria-hidden="true" />
                  {playbackRate}x
                </button>
                <button
                  type="button"
                  onClick={() => setSubtitlePanelOpen((prev) => !prev)}
                  aria-label="Personalizar legendas"
                  aria-pressed={subtitlePanelOpen}
                  title="Configurar legenda (atraso, cor, tamanho, fonte)"
                  className={`inline-flex h-8 touch-manipulation items-center gap-1 rounded-lg border px-2 text-xs font-medium backdrop-blur-sm transition-colors sm:h-9 sm:gap-1.5 sm:px-2.5 ${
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
                <Button variant="secondary" className="hidden px-3 py-1.5 text-xs lg:inline-flex" onClick={handleMarkComplete}>
                  Concluir e registrar sessão
                </Button>
                {hasNextEpisode && onNextEpisode ? (
                  <Button
                    variant="primary"
                    className="h-8 px-2 py-1 text-[11px] sm:h-9 sm:px-3 sm:py-1.5 sm:text-xs"
                    onClick={onNextEpisode}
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
                  className={`inline-flex h-8 touch-manipulation items-center gap-1 rounded-lg border px-2 text-xs font-medium backdrop-blur-sm transition-colors sm:h-9 sm:gap-1.5 sm:px-2.5 ${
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
                  className={`inline-flex h-8 w-8 touch-manipulation items-center justify-center rounded-lg border backdrop-blur-sm transition-colors sm:hidden ${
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
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
                  className="inline-flex h-8 w-8 touch-manipulation items-center justify-center rounded-lg border border-white/15 bg-black/40 text-white backdrop-blur-sm transition-colors hover:bg-white/20 sm:h-9 sm:w-9"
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

          <CineStreamDlnaModal
            open={dlnaModalOpen}
            onClose={() => setDlnaModalOpen(false)}
            title={subtitle ? `${title} · ${subtitle}` : title}
            streamUrl={activeSource.url}
            format={activeSource.format}
            subtitleUrl={activeSubtitleHttpUrl}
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
  );
}
