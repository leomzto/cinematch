'use client';

import type HlsType from 'hls.js';
import type { MediaPlayerClass } from 'dashjs';
import {
  cleanupMediaEngines,
  mountDashPlayback,
  mountHlsPlayback,
  type PlaybackAudioTrackOption,
} from '@/lib/playback-engine';
import type {
  PlayerCallbacks,
  PlayerEngine,
  PlayerEngineId,
  PlayerSource,
  PlayerTrack,
} from './types';

interface NativeAudioTrack {
  id?: string;
  label?: string;
  language?: string;
  enabled: boolean;
}

interface NativeAudioTrackList {
  length: number;
  [index: number]: NativeAudioTrack;
}

interface VideoWithAudioTracks extends HTMLVideoElement {
  audioTracks?: NativeAudioTrackList;
}

function inferFormat(source: PlayerSource): 'HLS' | 'DASH' | 'DIRECT' {
  const declared = (source.format || '').toUpperCase().trim();
  if (declared === 'HLS' || declared === 'M3U8') return 'HLS';
  if (declared === 'DASH' || declared === 'MPD') return 'DASH';
  if (declared === 'MP4' || declared === 'MKV' || declared === 'WEBM') return 'DIRECT';

  const cleanUrl = source.url.split('?')[0].split('#')[0].toLowerCase();
  if (cleanUrl.endsWith('.m3u8')) return 'HLS';
  if (cleanUrl.endsWith('.mpd')) return 'DASH';
  return 'DIRECT';
}

export class Html5PlayerAdapter implements PlayerEngine {
  readonly id: PlayerEngineId = 'html5';
  readonly label = 'HTML5';

  private readonly video: VideoWithAudioTracks;
  private readonly callbacks?: PlayerCallbacks;
  private readonly hlsRef: { current: HlsType | null } = { current: null };
  private readonly dashRef: { current: MediaPlayerClass | null } = { current: null };
  private readonly dashTracksRef: { current: unknown[] } = { current: [] };

  private audioTracks: PlayerTrack[] = [];
  private audioTrackMeta: PlaybackAudioTrackOption[] = [];
  private subtitleTracks: PlayerTrack[] = [];
  private injectedTrackElements: HTMLTrackElement[] = [];
  private destroyed = false;
  private isTearingDown = false;
  private loadToken = 0;
  private currentFormat: 'HLS' | 'DASH' | 'DIRECT' = 'DIRECT';
  private pendingStartPositionMs: number | null = null;
  private lastNotifiedDurationMs = -1;

  private readonly handleLoadedMetadata = (): void => {
    if (this.destroyed || this.isTearingDown) return;
    if (
      this.currentFormat === 'DIRECT' &&
      this.pendingStartPositionMs !== null &&
      this.pendingStartPositionMs > 0 &&
      Number.isFinite(this.pendingStartPositionMs)
    ) {
      const targetSec = this.pendingStartPositionMs / 1000;
      this.pendingStartPositionMs = null;
      try {
        this.video.currentTime = targetSec;
      } catch {
        // Ignore early seek failure
      }
    }
    this.syncNativeAudioTracksIfEmpty();
    const dur = this.getDuration();
    if (dur > 0 && this.lastNotifiedDurationMs <= 0) {
      this.lastNotifiedDurationMs = dur;
      this.callbacks?.onReady?.(dur);
    }
  };

  private readonly handleDurationChange = (): void => {
    if (this.destroyed || this.isTearingDown) return;
    const dur = this.getDuration();
    if (dur > 0 && this.lastNotifiedDurationMs <= 0) {
      this.lastNotifiedDurationMs = dur;
      this.callbacks?.onReady?.(dur);
    }
  };

  private readonly handleTimeUpdate = (): void => {
    if (this.destroyed) return;
    this.callbacks?.onProgress?.(this.getCurrentPosition(), this.getDuration());
  };

  private readonly handleWaiting = (): void => {
    if (this.destroyed) return;
    this.callbacks?.onBuffering?.(true);
  };

  private readonly handlePlaying = (): void => {
    if (this.destroyed) return;
    this.callbacks?.onBuffering?.(false);
  };

  private readonly handleCanPlay = (): void => {
    if (this.destroyed) return;
    this.callbacks?.onBuffering?.(false);
  };

  private readonly handleEnded = (): void => {
    if (this.destroyed) return;
    this.callbacks?.onEnded?.();
  };

  private readonly handleError = (): void => {
    if (this.destroyed || this.isTearingDown) return;
    const mediaError = this.video.error;
    const code = mediaError ? `HTML5_MEDIA_ERR_${mediaError.code}` : 'HTML5_MEDIA_ERR';
    const message =
      mediaError?.message || 'Falha ao reproduzir mídia no player HTML5.';
    this.callbacks?.onError?.(code, message, true);
  };

  constructor(video: HTMLVideoElement, callbacks?: PlayerCallbacks) {
    this.video = video as VideoWithAudioTracks;
    this.callbacks = callbacks;

    this.video.addEventListener('loadedmetadata', this.handleLoadedMetadata);
    this.video.addEventListener('durationchange', this.handleDurationChange);
    this.video.addEventListener('timeupdate', this.handleTimeUpdate);
    this.video.addEventListener('waiting', this.handleWaiting);
    this.video.addEventListener('playing', this.handlePlaying);
    this.video.addEventListener('canplay', this.handleCanPlay);
    this.video.addEventListener('ended', this.handleEnded);
    this.video.addEventListener('error', this.handleError);
  }

  async load(source: PlayerSource, startPositionMs?: number): Promise<void> {
    if (this.destroyed) {
      throw new Error('Html5PlayerAdapter já foi destruído.');
    }

    const token = ++this.loadToken;
    const isCancelled = () => this.destroyed || this.loadToken !== token;

    this.clearInjectedSubtitles();
    this.isTearingDown = true;
    cleanupMediaEngines(this.video, this.hlsRef, this.dashRef, this.dashTracksRef, true);
    this.isTearingDown = false;

    this.audioTracks = [];
    this.audioTrackMeta = [];
    this.subtitleTracks = [];
    this.lastNotifiedDurationMs = -1;
    this.pendingStartPositionMs =
      typeof startPositionMs === 'number' && startPositionMs > 0
        ? startPositionMs
        : null;

    this.mountExternalSubtitles(source);

    const startSeconds =
      typeof startPositionMs === 'number' && startPositionMs > 0
        ? startPositionMs / 1000
        : undefined;

    const format = inferFormat(source);
    this.currentFormat = format;

    if (format === 'HLS') {
      await mountHlsPlayback({
        video: this.video,
        url: source.url,
        hlsRef: this.hlsRef,
        isCancelled,
        startPositionSeconds: startSeconds,
        onAudioTracks: (tracks) => {
          this.audioTrackMeta = tracks;
          this.audioTracks = tracks.map((t) => ({
            id: t.id,
            index: t.index,
            label: t.label,
            language: t.code,
            active: false,
          }));
          this.emitTracksChanged();
        },
        onSelectedAudioIndex: (index) => {
          this.audioTracks = this.audioTracks.map((t) => ({
            ...t,
            active: index !== null && t.index === index,
          }));
          this.emitTracksChanged();
        },
        onNativeFallback: () => {
          this.currentFormat = 'DIRECT';
        },
        onFatalError: (message) => {
          this.callbacks?.onError?.('HLS_FATAL', message, true);
        },
        onManifestParsed: () => {
          if (!isCancelled()) {
            const dur = this.getDuration();
            if (dur > 0 && this.lastNotifiedDurationMs <= 0) {
              this.lastNotifiedDurationMs = dur;
              this.callbacks?.onReady?.(dur);
            }
          }
        },
      });
      return;
    }

    if (format === 'DASH') {
      await mountDashPlayback({
        video: this.video,
        url: source.url,
        dashRef: this.dashRef,
        dashTracksRef: this.dashTracksRef,
        isCancelled,
        startPositionSeconds: startSeconds,
        onAudioTracks: (tracks) => {
          this.audioTrackMeta = tracks;
          this.audioTracks = tracks.map((t) => ({
            id: t.id,
            index: t.index,
            label: t.label,
            language: t.code,
            active: false,
          }));
          this.emitTracksChanged();
        },
        onSelectedAudioIndex: (index) => {
          this.audioTracks = this.audioTracks.map((t) => ({
            ...t,
            active: index !== null && t.index === index,
          }));
          this.emitTracksChanged();
        },
        onFatalError: (message) => {
          this.callbacks?.onError?.('DASH_FATAL', message, true);
        },
        onStreamInitialized: () => {
          if (!isCancelled()) {
            const dur = this.getDuration();
            if (dur > 0 && this.lastNotifiedDurationMs <= 0) {
              this.lastNotifiedDurationMs = dur;
              this.callbacks?.onReady?.(dur);
            }
          }
        },
      });
      return;
    }

    // Direct hardware <video> playback (MP4, MKV, WebM on webOS/Tizen/Web)
    this.video.src = source.url;
    if (typeof this.video.load === 'function') {
      this.video.load();
    }
  }

  play(): Promise<void> | void {
    if (this.destroyed) return;
    return this.video.play?.();
  }

  pause(): void {
    if (this.destroyed) return;
    this.video.pause?.();
  }

  seekTo(ms: number): void {
    if (this.destroyed || !Number.isFinite(ms)) return;
    const clampedMs = Math.max(0, ms);
    const seconds = clampedMs / 1000;
    if (this.dashRef.current && typeof this.dashRef.current.seek === 'function') {
      this.dashRef.current.seek(seconds);
      return;
    }
    this.video.currentTime = seconds;
  }

  getCurrentPosition(): number {
    if (this.destroyed) return 0;
    const currentSec = this.video.currentTime;
    if (!Number.isFinite(currentSec) || currentSec < 0) return 0;
    return Math.round(currentSec * 1000);
  }

  getDuration(): number {
    if (this.destroyed) return 0;
    const durationSec = this.video.duration;
    if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
    return Math.round(durationSec * 1000);
  }

  getAudioTracks(): PlayerTrack[] {
    return this.audioTracks.map((t) => ({ ...t }));
  }

  setAudioTrack(trackId: string): void {
    if (this.destroyed) return;
    const target = this.audioTracks.find((t) => t.id === trackId);
    if (!target) return;

    const meta = this.audioTrackMeta.find((m) => m.id === trackId);
    if (meta?.engine === 'hls' && this.hlsRef.current) {
      this.hlsRef.current.audioTrack = target.index;
    } else if (meta?.engine === 'dash' && this.dashRef.current) {
      const rawTrack = this.dashTracksRef.current[target.index];
      if (rawTrack) {
        this.dashRef.current.setCurrentTrack?.(
          rawTrack as Parameters<NonNullable<MediaPlayerClass['setCurrentTrack']>>[0],
        );
      }
    } else if (this.video.audioTracks && this.video.audioTracks.length > 0) {
      for (let i = 0; i < this.video.audioTracks.length; i += 1) {
        this.video.audioTracks[i].enabled = i === target.index;
      }
    }

    this.audioTracks = this.audioTracks.map((t) => ({
      ...t,
      active: t.id === trackId,
    }));
    this.emitTracksChanged();
  }

  getSubtitleTracks(): PlayerTrack[] {
    return this.subtitleTracks.map((t) => ({ ...t }));
  }

  setSubtitleTrack(trackId: string | null): void {
    if (this.destroyed) return;
    const textTracks = this.video.textTracks;
    const target = trackId
      ? this.subtitleTracks.find((t) => t.id === trackId) ?? null
      : null;

    if (textTracks && textTracks.length > 0) {
      let matchedAny = false;
      if (target) {
        for (let i = 0; i < textTracks.length; i += 1) {
          const tt = textTracks[i];
          const sameLabel = tt.label && target.label && tt.label === target.label;
          const sameLang =
            !target.language || !tt.language || tt.language.toLowerCase() === target.language.toLowerCase();
          if (sameLabel && sameLang) {
            tt.mode = 'showing';
            matchedAny = true;
          } else {
            tt.mode = 'disabled';
          }
        }
      }
      if (!matchedAny) {
        for (let i = 0; i < textTracks.length; i += 1) {
          textTracks[i].mode = target && i === target.index ? 'showing' : 'disabled';
        }
      }
    }

    this.subtitleTracks = this.subtitleTracks.map((t) => ({
      ...t,
      active: Boolean(target && t.id === target.id),
    }));
    this.emitTracksChanged();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.isTearingDown = true;
    this.loadToken += 1;

    this.video.removeEventListener('loadedmetadata', this.handleLoadedMetadata);
    this.video.removeEventListener('durationchange', this.handleDurationChange);
    this.video.removeEventListener('timeupdate', this.handleTimeUpdate);
    this.video.removeEventListener('waiting', this.handleWaiting);
    this.video.removeEventListener('playing', this.handlePlaying);
    this.video.removeEventListener('canplay', this.handleCanPlay);
    this.video.removeEventListener('ended', this.handleEnded);
    this.video.removeEventListener('error', this.handleError);

    this.clearInjectedSubtitles();
    cleanupMediaEngines(this.video, this.hlsRef, this.dashRef, this.dashTracksRef, true, true);

    this.audioTracks = [];
    this.audioTrackMeta = [];
    this.subtitleTracks = [];
  }

  private syncNativeAudioTracksIfEmpty(): void {
    if (this.audioTracks.length > 0) return;
    const nativeTracks = this.video.audioTracks;
    if (!nativeTracks || nativeTracks.length === 0) return;

    const mapped: PlayerTrack[] = [];
    for (let i = 0; i < nativeTracks.length; i += 1) {
      const tr = nativeTracks[i];
      mapped.push({
        id: tr.id || `native-audio-${i}`,
        index: i,
        label: tr.label || tr.language || `Áudio ${i + 1}`,
        language: tr.language || 'und',
        active: Boolean(tr.enabled),
      });
    }
    this.audioTracks = mapped;
    this.emitTracksChanged();
  }

  private mountExternalSubtitles(source: PlayerSource): void {
    if (!Array.isArray(source.subtitles) || source.subtitles.length === 0) {
      return;
    }

    const tracks: PlayerTrack[] = [];
    source.subtitles.forEach((sub, idx) => {
      const langCode = sub.code || sub.language || 'und';
      if (typeof document !== 'undefined') {
        const el = document.createElement('track');
        el.kind = 'subtitles';
        el.label = sub.label;
        el.srclang = langCode;
        el.src = sub.url;
        this.video.appendChild(el);
        this.injectedTrackElements.push(el);
      }
      tracks.push({
        id: `sub-${idx}-${langCode}`,
        index: idx,
        label: sub.label,
        language: langCode,
        active: false,
      });
    });

    this.subtitleTracks = tracks;
    this.emitTracksChanged();
  }

  private clearInjectedSubtitles(): void {
    for (const el of this.injectedTrackElements) {
      try {
        el.remove();
      } catch {
        // Ignore DOM cleanup errors
      }
    }
    this.injectedTrackElements = [];
  }

  private emitTracksChanged(): void {
    this.callbacks?.onTracksChanged?.(
      this.getAudioTracks(),
      this.getSubtitleTracks(),
    );
  }
}
