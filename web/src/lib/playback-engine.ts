'use client';

import type HlsType from 'hls.js';
import type { MediaPlayerClass } from 'dashjs';
import {
  isPtBrLanguage,
  normalizeStreamingLanguageCode,
} from '@claquet/shared';
import {
  clearSharedHlsRollingCache,
  createRollingCacheHlsConfig,
} from './player-engine/hls-rolling-cache';

export { clearSharedHlsRollingCache };

export interface PlaybackAudioTrackOption {
  id: string;
  index: number;
  engine: 'hls' | 'dash' | 'native';
  code: string;
  label: string;
  isDubbed: boolean;
}

export function cleanupMediaEngines(
  video: HTMLVideoElement | null,
  hlsRef: { current: HlsType | null },
  dashRef: { current: MediaPlayerClass | null },
  dashTracksRef?: { current: unknown[] },
  clearVideoSrc = true,
  clearRollingCache = false,
): void {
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
  if (dashTracksRef) {
    dashTracksRef.current = [];
  }
  if (clearVideoSrc && video) {
    video.removeAttribute('src');
    if (typeof video.load === 'function') {
      video.load();
    }
  }
  if (clearRollingCache) {
    void clearSharedHlsRollingCache();
  }
}

export interface MountHlsPlaybackOptions {
  video: HTMLVideoElement;
  url: string;
  hlsRef: { current: HlsType | null };
  isCancelled: () => boolean;
  onAudioTracks: (tracks: PlaybackAudioTrackOption[]) => void;
  onSelectedAudioIndex: (index: number | null) => void;
  onFatalError: (message: string) => void;
  onNativeFallback?: () => void;
  onManifestParsed?: () => void;
  autoSelectPtBr?: boolean;
  startPositionSeconds?: number;
}

export async function mountHlsPlayback(opts: MountHlsPlaybackOptions): Promise<void> {
  const {
    video,
    url,
    hlsRef,
    isCancelled,
    onAudioTracks,
    onSelectedAudioIndex,
    onFatalError,
    onNativeFallback,
    onManifestParsed,
    autoSelectPtBr = true,
    startPositionSeconds,
  } = opts;

  try {
    const hlsModule = await import('hls.js');
    if (isCancelled()) return;
    const Hls = hlsModule.default;

    if (Hls && typeof Hls.isSupported === 'function' && Hls.isSupported()) {
      const isFileProtocol =
        typeof window !== 'undefined' && window.location.protocol === 'file:';
      const startPosition =
        typeof startPositionSeconds === 'number' &&
        Number.isFinite(startPositionSeconds) &&
        startPositionSeconds > 3
          ? startPositionSeconds
          : -1;
      const hlsConfig = createRollingCacheHlsConfig({
        startPosition,
        isFileProtocol,
        DefaultLoader: Hls.DefaultConfig?.loader,
      });
      const hls = new Hls(hlsConfig);
      hlsRef.current = hls;
      const NETWORK_RETRY_DELAYS = [500, 1500, 3000];
      let networkRetryCount = 0;
      let mediaRecoveryStage = 0;
      let networkRetryTimer: ReturnType<typeof setTimeout> | null = null;
      let recoveryResetTimer: ReturnType<typeof setTimeout> | null = null;
      let nativeFallbackTried = false;
      let preferredApplied = false;

      const applyNativeStartPosition = () => {
        if (
          typeof startPositionSeconds === 'number' &&
          Number.isFinite(startPositionSeconds) &&
          startPositionSeconds > 3
        ) {
          video.addEventListener(
            'loadedmetadata',
            () => {
              if (isCancelled()) return;
              try {
                video.currentTime = startPositionSeconds;
              } catch {
                // Ignore early seek error
              }
            },
            { once: true },
          );
        }
      };

      const clearRecoveryTimers = () => {
        if (networkRetryTimer) {
          clearTimeout(networkRetryTimer);
          networkRetryTimer = null;
        }
        if (recoveryResetTimer) {
          clearTimeout(recoveryResetTimer);
          recoveryResetTimer = null;
        }
      };

      const syncHlsAudioTracks = () => {
        if (isCancelled()) return;
        const rawTracks = Array.isArray(hls.audioTracks) ? hls.audioTracks : [];
        const mapped: PlaybackAudioTrackOption[] = rawTracks.map((track, idx) => {
          const code =
            normalizeStreamingLanguageCode(track.lang, track.name) || track.lang || 'und';
          const label = track.name || code.toUpperCase();
          return {
            id: `hls-${track.id ?? idx}`,
            index: idx,
            engine: 'hls',
            code,
            label,
            isDubbed: isPtBrLanguage(code, label),
          };
        });
        onAudioTracks(mapped);

        if (autoSelectPtBr && !preferredApplied && mapped.length > 0) {
          preferredApplied = true;
          const ptTrack = mapped.find((t) => isPtBrLanguage(t.code, t.label));
          if (ptTrack && hls.audioTrack !== ptTrack.index) {
            hls.audioTrack = ptTrack.index;
            onSelectedAudioIndex(ptTrack.index);
            return;
          }
        }
        if (typeof hls.audioTrack === 'number' && hls.audioTrack >= 0) {
          onSelectedAudioIndex(hls.audioTrack);
        } else if (mapped.length > 0) {
          onSelectedAudioIndex(0);
        }
      };

      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, syncHlsAudioTracks);
      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_evt, data) => {
        if (!isCancelled() && typeof data?.id === 'number') {
          onSelectedAudioIndex(data.id);
        }
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (isCancelled()) return;
        syncHlsAudioTracks();
        onManifestParsed?.();
      });
      hls.on(Hls.Events.FRAG_BUFFERED, () => {
        if (isCancelled()) return;
        if ((networkRetryCount > 0 || mediaRecoveryStage > 0) && !recoveryResetTimer) {
          recoveryResetTimer = setTimeout(() => {
            recoveryResetTimer = null;
            networkRetryCount = 0;
            mediaRecoveryStage = 0;
          }, 30_000);
        }
      });
      hls.on(Hls.Events.DESTROYING, clearRecoveryTimers);
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (isCancelled() || !data?.fatal) return;
        if (recoveryResetTimer) {
          clearTimeout(recoveryResetTimer);
          recoveryResetTimer = null;
        }
        const detailStr = typeof data.details === 'string' ? data.details : '';
        if (detailStr === 'manifestParsingError' && !nativeFallbackTried) {
          nativeFallbackTried = true;
          clearRecoveryTimers();
          if (hlsRef.current) {
            try {
              hlsRef.current.destroy();
            } catch {
              // Ignore teardown errors
            }
            hlsRef.current = null;
          }
          applyNativeStartPosition();
          video.src = url;
          onNativeFallback?.();
          return;
        }
        if (
          data.type === Hls.ErrorTypes.NETWORK_ERROR &&
          networkRetryCount < NETWORK_RETRY_DELAYS.length &&
          typeof hls.startLoad === 'function'
        ) {
          const delay = NETWORK_RETRY_DELAYS[networkRetryCount];
          networkRetryCount += 1;
          if (networkRetryTimer) clearTimeout(networkRetryTimer);
          networkRetryTimer = setTimeout(() => {
            networkRetryTimer = null;
            if (!isCancelled() && hlsRef.current === hls) {
              try {
                hls.startLoad();
              } catch {
                // ignore
              }
            }
          }, delay);
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          if (mediaRecoveryStage === 0 && typeof hls.recoverMediaError === 'function') {
            mediaRecoveryStage = 1;
            hls.recoverMediaError();
            return;
          }
          if (
            mediaRecoveryStage === 1 &&
            typeof hls.swapAudioCodec === 'function' &&
            typeof hls.recoverMediaError === 'function'
          ) {
            mediaRecoveryStage = 2;
            hls.swapAudioCodec();
            hls.recoverMediaError();
            return;
          }
        }
        clearRecoveryTimers();
        if (hlsRef.current) {
          try {
            hlsRef.current.destroy();
          } catch {
            // Ignore teardown errors
          }
          hlsRef.current = null;
        }
        onFatalError('Falha na reprodução HLS.');
      });

      hls.loadSource(url);
      hls.attachMedia(video);
      return;
    }

    if (
      typeof video.canPlayType === 'function' &&
      video.canPlayType('application/vnd.apple.mpegurl')
    ) {
      if (
        typeof startPositionSeconds === 'number' &&
        Number.isFinite(startPositionSeconds) &&
        startPositionSeconds > 3
      ) {
        video.addEventListener(
          'loadedmetadata',
          () => {
            if (isCancelled()) return;
            try {
              video.currentTime = startPositionSeconds;
            } catch {
              // Ignore early seek error
            }
          },
          { once: true },
        );
      }
      video.src = url;
      onNativeFallback?.();
      return;
    }

    onFatalError('Seu navegador não oferece suporte para reproduzir este formato de vídeo.');
  } catch {
    if (!isCancelled()) {
      onFatalError('Não foi possível iniciar o reprodutor para esta fonte.');
    }
  }
}

export interface MountDashPlaybackOptions {
  video: HTMLVideoElement;
  url: string;
  dashRef: { current: MediaPlayerClass | null };
  dashTracksRef?: { current: unknown[] };
  isCancelled: () => boolean;
  onAudioTracks: (tracks: PlaybackAudioTrackOption[]) => void;
  onSelectedAudioIndex: (index: number | null) => void;
  onFatalError: (message: string) => void;
  onStreamInitialized?: () => void;
  autoSelectPtBr?: boolean;
  startPositionSeconds?: number;
}

export async function mountDashPlayback(opts: MountDashPlaybackOptions): Promise<void> {
  const {
    video,
    url,
    dashRef,
    dashTracksRef,
    isCancelled,
    onAudioTracks,
    onSelectedAudioIndex,
    onFatalError,
    onStreamInitialized,
    autoSelectPtBr = true,
    startPositionSeconds,
  } = opts;

  const hasMse =
    typeof MediaSource !== 'undefined' ||
    typeof (window as unknown as { ManagedMediaSource?: unknown }).ManagedMediaSource !==
      'undefined';

  if (!hasMse) {
    onFatalError('Seu navegador não oferece suporte para reproduzir este formato de vídeo.');
    return;
  }

  try {
    const dashModule = (await import('dashjs')) as {
      MediaPlayer?: () => { create: () => MediaPlayerClass };
      default?: { MediaPlayer?: () => { create: () => MediaPlayerClass } };
    };
    if (isCancelled()) return;

    const mediaPlayerFactory = dashModule.MediaPlayer ?? dashModule.default?.MediaPlayer;
    if (!mediaPlayerFactory) {
      onFatalError('Reprodutor indisponível para esta fonte.');
      return;
    }

    const player = mediaPlayerFactory().create();
    dashRef.current = player;
    let preferredApplied = false;

    const syncDashAudioTracks = () => {
      if (isCancelled()) return;
      const tracks = player.getTracksFor?.('audio') ?? [];
      if (dashTracksRef) {
        dashTracksRef.current = tracks;
      }
      const mapped: PlaybackAudioTrackOption[] = tracks.map((track, idx) => {
        const rawLabel = track.labels?.[0]?.text ?? '';
        const code =
          normalizeStreamingLanguageCode(track.lang ?? undefined, rawLabel) ||
          track.lang ||
          'und';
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
      onAudioTracks(mapped);

      if (autoSelectPtBr && !preferredApplied && mapped.length > 0) {
        preferredApplied = true;
        const ptTrack = mapped.find((t) => isPtBrLanguage(t.code, t.label));
        if (ptTrack && tracks[ptTrack.index]) {
          player.setCurrentTrack?.(tracks[ptTrack.index]);
          onSelectedAudioIndex(ptTrack.index);
          return;
        }
      }
      const current = player.getCurrentTrackFor?.('audio');
      if (current) {
        const idx = tracks.findIndex((t) => t === current || t.id === current.id);
        onSelectedAudioIndex(idx >= 0 ? idx : 0);
      } else if (mapped.length > 0) {
        onSelectedAudioIndex(0);
      }
    };

    player.on('streamInitialized', () => {
      if (isCancelled()) return;
      syncDashAudioTracks();
      if (
        typeof startPositionSeconds === 'number' &&
        Number.isFinite(startPositionSeconds) &&
        startPositionSeconds > 3
      ) {
        try {
          if (typeof player.seek === 'function') {
            player.seek(startPositionSeconds);
          } else {
            video.currentTime = startPositionSeconds;
          }
        } catch {
          // Ignore early seek errors; player retry will apply resume position
        }
      }
      onStreamInitialized?.();
    });
    player.on('error', () => {
      if (isCancelled()) return;
      onFatalError('Falha na reprodução DASH.');
    });

    player.initialize(video, url, false);
  } catch {
    if (!isCancelled()) {
      onFatalError('Não foi possível iniciar o reprodutor DASH para esta fonte.');
    }
  }
}
