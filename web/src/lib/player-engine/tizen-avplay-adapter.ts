'use client';

import type {
  PlayerCallbacks,
  PlayerEngine,
  PlayerEngineId,
  PlayerSource,
  PlayerTrack,
} from './types';

export interface TizenAvPlayTrackInfo {
  type: 'AUDIO' | 'TEXT' | 'VIDEO' | string;
  index: number;
  extra_info?: string;
}

export interface TizenAvPlayListener {
  onbufferingstart?: () => void;
  onbufferingprogress?: (percent: number) => void;
  onbufferingcomplete?: () => void;
  oncurrentplaytime?: (currentTimeMs: number) => void;
  onstreamcompleted?: () => void;
  onerror?: (errorType: string) => void;
  onsubtitlechange?: (
    duration: number,
    text: string,
    data3: unknown,
    data4: unknown,
  ) => void;
}

export interface TizenAvPlayApi {
  open(url: string): void;
  close(): void;
  prepareAsync(
    successCallback: () => void,
    errorCallback?: (error: unknown) => void,
  ): void;
  play(): void;
  pause(): void;
  stop(): void;
  seekTo(
    milliseconds: number,
    successCallback?: () => void,
    errorCallback?: (error: unknown) => void,
  ): void;
  getCurrentTime(): number;
  getDuration(): number;
  getState?: () => string;
  setDisplayRect(x: number, y: number, width: number, height: number): void;
  setDisplayMethod(method: string): void;
  setListener(listener: TizenAvPlayListener): void;
  getTotalTrackInfo?: () => TizenAvPlayTrackInfo[];
  getCurrentStreamInfo?: () => TizenAvPlayTrackInfo[];
  setSelectTrack?: (type: 'AUDIO' | 'TEXT' | 'VIDEO', index: number) => void;
  setSilentSubtitle?: (silent: boolean) => void;
  setExternalSubtitlePath?: (path: string) => void;
  setStreamingProperty?: (propertyType: string, param: string) => void;
  setBufferingParam?: (option: string, unit: string, amount: number) => void;
  suspend?: () => void;
  restore?: (url?: string, startPositionMs?: number) => void;
}

export interface TizenAvPlayCallbacks extends PlayerCallbacks {
  onSubtitleCue?: (text: string, durationMs: number) => void;
}

interface TizenWindow extends Window {
  webapis?: {
    avplay?: TizenAvPlayApi;
  };
}

function getTizenAvPlay(): TizenAvPlayApi | null {
  if (typeof window === 'undefined') return null;
  return (window as TizenWindow).webapis?.avplay ?? null;
}

function parseTrackExtraInfo(raw?: string): { language: string; label: string } {
  if (!raw) return { language: 'und', label: '' };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const lang = String(
      parsed.language || parsed.track_lang || parsed.lang || 'und',
    );
    const label = String(parsed.label || parsed.name || lang.toUpperCase());
    return { language: lang, label };
  } catch {
    return { language: 'und', label: raw };
  }
}

export class TizenAvPlayAdapter implements PlayerEngine {
  readonly id: PlayerEngineId = 'avplay';
  readonly label = 'Samsung AVPlay';

  private readonly callbacks?: TizenAvPlayCallbacks;
  private destroyed = false;
  private isOpen = false;
  private isSuspended = false;
  private wasPlayingBeforeSuspend = false;
  private loadToken = 0;
  private currentSource: PlayerSource | null = null;
  private durationMs = 0;
  private lastKnownPositionMs = 0;
  private audioTracks: PlayerTrack[] = [];
  private subtitleTracks: PlayerTrack[] = [];
  private lifecycleBound = false;
  private subtitleClearTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') return;
    const isHidden =
      document.hidden ||
      (document as unknown as { webkitHidden?: boolean }).webkitHidden === true;
    const avplay = getTizenAvPlay();

    if (isHidden) {
      if (!this.isOpen || this.isSuspended || !avplay) return;
      this.lastKnownPositionMs = this.getCurrentPosition();
      try {
        const state = avplay.getState?.() ?? '';
        this.wasPlayingBeforeSuspend = state ? state === 'PLAYING' : true;
      } catch {
        this.wasPlayingBeforeSuspend = true;
      }
      this.isSuspended = true;
      try {
        avplay.pause();
      } catch {
        // ignore
      }
      if (typeof avplay.suspend === 'function') {
        try {
          avplay.suspend();
          return;
        } catch {
          // fallback below
        }
      }
      this.releaseHardwareDecoder();
      return;
    }

    if (!this.isSuspended) return;
    this.isSuspended = false;

    if (this.isOpen && avplay && typeof avplay.restore === 'function') {
      try {
        avplay.restore(this.currentSource?.url, this.lastKnownPositionMs);
        if (this.wasPlayingBeforeSuspend) {
          avplay.play();
        }
        return;
      } catch {
        // fallback re-load below
      }
    }

    if (this.currentSource && !this.destroyed) {
      void this.load(this.currentSource, this.lastKnownPositionMs).catch(() => {
        // error already reported via callbacks
      });
    }
  };

  private readonly handlePageHide = (): void => {
    this.releaseHardwareDecoder();
  };

  constructor(callbacks?: TizenAvPlayCallbacks) {
    this.callbacks = callbacks;
    this.bindLifecycleHandlers();
  }

  async load(source: PlayerSource, startPositionMs?: number): Promise<void> {
    if (this.destroyed) {
      throw new Error('TizenAvPlayAdapter já foi destruído.');
    }

    const avplay = getTizenAvPlay();
    if (!avplay) {
      const msg = 'Samsung AVPlay não está disponível neste dispositivo.';
      this.callbacks?.onError?.('AVPLAY_UNAVAILABLE', msg, true);
      throw new Error(msg);
    }

    // Garante que qualquer sessão anterior foi fechada antes de abrir nova URL
    if (this.isOpen) {
      this.releaseHardwareDecoder();
    }

    const token = ++this.loadToken;
    this.currentSource = source;
    this.isSuspended = false;
    this.audioTracks = [];
    this.subtitleTracks = [];
    this.durationMs = 0;
    this.lastKnownPositionMs =
      typeof startPositionMs === 'number' && startPositionMs > 0
        ? Math.round(startPositionMs)
        : 0;

    this.ensureAvPlayObject();

    try {
      avplay.open(source.url);
      this.isOpen = true;

      avplay.setDisplayRect(0, 0, 1920, 1080);
      avplay.setDisplayMethod('PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO');

      try {
        avplay.setBufferingParam?.(
          'PLAYER_BUFFER_FOR_PLAY',
          'PLAYER_BUFFER_SIZE_IN_SECOND',
          6,
        );
      } catch {
        // Alguns modelos Tizen antigos não suportam setBufferingParam
      }
      try {
        avplay.setBufferingParam?.(
          'PLAYER_BUFFER_FOR_RESUME',
          'PLAYER_BUFFER_SIZE_IN_SECOND',
          5,
        );
      } catch {
        // Alguns modelos Tizen antigos não suportam setBufferingParam
      }
      try {
        avplay.setStreamingProperty?.('PREBUFFER_MODE', '4000');
      } catch {
        // Alguns modelos Tizen antigos não suportam PREBUFFER_MODE
      }

      const userAgent =
        source.headers?.['User-Agent'] ?? source.headers?.['user-agent'];
      if (userAgent && typeof avplay.setStreamingProperty === 'function') {
        try {
          avplay.setStreamingProperty('USER_AGENT', userAgent);
        } catch {
          // Alguns modelos Tizen ignoram USER_AGENT
        }
      }

      avplay.setListener({
        onbufferingstart: () => {
          if (!this.destroyed && token === this.loadToken) {
            this.callbacks?.onBuffering?.(true);
            this.callbacks?.onBufferingStart?.();
          }
        },
        onbufferingcomplete: () => {
          if (!this.destroyed && token === this.loadToken) {
            this.callbacks?.onBuffering?.(false);
            this.callbacks?.onBufferingComplete?.();
          }
        },
        oncurrentplaytime: (currentTimeMs: number) => {
          if (this.destroyed || token !== this.loadToken) return;
          const safePos = Number.isFinite(currentTimeMs)
            ? Math.max(0, Math.round(currentTimeMs))
            : 0;
          this.lastKnownPositionMs = safePos;
          const dur = this.getDuration();
          this.callbacks?.onProgress?.(safePos, dur);
          this.callbacks?.onTimeUpdate?.(safePos, dur);
        },
        onsubtitlechange: (duration: number, text: string) => {
          if (this.destroyed || token !== this.loadToken) return;
          this.emitSubtitleCue(typeof text === 'string' ? text.trim() : '', duration);
        },
        onstreamcompleted: () => {
          if (this.destroyed || token !== this.loadToken) return;
          try {
            avplay.stop();
          } catch {
            // ignore
          }
          this.callbacks?.onEnded?.();
        },
        onerror: (errorType: string) => {
          if (this.destroyed || token !== this.loadToken) return;
          this.releaseHardwareDecoder();
          this.callbacks?.onError?.(
            errorType || 'AVPLAY_ERROR',
            `Erro no Samsung AVPlay: ${errorType || 'desconhecido'}`,
            true,
          );
        },
      });

      const externalSubs = source.subtitles ?? [];
      if (externalSubs.length > 0 && typeof avplay.setExternalSubtitlePath === 'function') {
        const preferredSub =
          externalSubs.find((s) => /pt-br|por|portugu/i.test(`${s.language ?? ''} ${s.label ?? ''}`)) ??
          externalSubs[0];
        if (preferredSub?.url && /^https?:\/\//i.test(preferredSub.url)) {
          try {
            avplay.setExternalSubtitlePath(preferredSub.url);
          } catch {
            // Ignora se firmware Tizen não suportar legenda externa no formato
          }
        }
      }
    } catch (err) {
      this.releaseHardwareDecoder();
      const message =
        err instanceof Error ? err.message : 'Falha ao inicializar Samsung AVPlay.';
      this.callbacks?.onError?.('AVPLAY_OPEN_ERROR', message, true);
      throw err;
    }

    await new Promise<void>((resolve, reject) => {
      avplay.prepareAsync(
        () => {
          if (this.destroyed || token !== this.loadToken) {
            this.releaseHardwareDecoder();
            resolve();
            return;
          }

          try {
            const rawDuration = avplay.getDuration();
            this.durationMs =
              Number.isFinite(rawDuration) && rawDuration > 0
                ? Math.round(rawDuration)
                : 0;
          } catch {
            this.durationMs = 0;
          }

          this.callbacks?.onReady?.(this.durationMs);

          try {
            avplay.play();
          } catch (playErr) {
            this.releaseHardwareDecoder();
            const msg =
              playErr instanceof Error
                ? playErr.message
                : 'Falha ao iniciar reprodução AVPlay.';
            this.callbacks?.onError?.('AVPLAY_PLAY_ERROR', msg, true);
            reject(playErr);
            return;
          }

          this.syncTracks(avplay);

          if (
            typeof startPositionMs === 'number' &&
            Number.isFinite(startPositionMs) &&
            startPositionMs > 0
          ) {
            const targetMs = Math.round(startPositionMs);
            try {
              avplay.seekTo(
                targetMs,
                () => {
                  if (!this.destroyed && token === this.loadToken) {
                    this.lastKnownPositionMs = targetMs;
                  }
                },
                () => {
                  // Ignora erro de seek inicial se o stream for ao vivo
                },
              );
            } catch {
              // Ignora erro de seek inicial se o stream for ao vivo
            }
          }

          resolve();
        },
        (err) => {
          this.releaseHardwareDecoder();
          if (this.destroyed || token !== this.loadToken) {
            resolve();
            return;
          }
          const msg =
            err instanceof Error
              ? err.message
              : `Falha ao preparar Samsung AVPlay: ${String(err ?? 'desconhecido')}`;
          this.callbacks?.onError?.('AVPLAY_PREPARE_ERROR', msg, true);
          reject(err instanceof Error ? err : new Error(msg));
        },
      );
    });
  }

  async openAndPlay(
    source: PlayerSource | string,
    startPositionMs?: number,
  ): Promise<void> {
    const normalized: PlayerSource =
      typeof source === 'string' ? { url: source } : source;
    return this.load(normalized, startPositionMs);
  }

  play(): void {
    if (this.destroyed || !this.isOpen) return;
    const avplay = getTizenAvPlay();
    try {
      avplay?.play();
    } catch {
      // ignore invalid state
    }
  }

  pause(): void {
    if (this.destroyed || !this.isOpen) return;
    const avplay = getTizenAvPlay();
    try {
      avplay?.pause();
    } catch {
      // ignore invalid state
    }
  }

  seekTo(ms: number): void {
    if (this.destroyed || !this.isOpen || !Number.isFinite(ms)) return;
    const avplay = getTizenAvPlay();
    const target = Math.max(0, Math.round(ms));
    this.lastKnownPositionMs = target;
    try {
      avplay?.seekTo(target);
    } catch {
      // ignore seek errors
    }
  }

  getCurrentPosition(): number {
    if (this.destroyed || !this.isOpen) return this.lastKnownPositionMs;
    const avplay = getTizenAvPlay();
    try {
      const current = avplay?.getCurrentTime();
      if (typeof current === 'number' && Number.isFinite(current) && current >= 0) {
        this.lastKnownPositionMs = Math.round(current);
      }
    } catch {
      // fallback to lastKnownPositionMs
    }
    return this.lastKnownPositionMs;
  }

  getDuration(): number {
    if (this.destroyed || !this.isOpen) return this.durationMs;
    const avplay = getTizenAvPlay();
    try {
      const duration = avplay?.getDuration();
      if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
        this.durationMs = Math.round(duration);
      }
    } catch {
      // fallback to cached durationMs
    }
    return this.durationMs;
  }

  getAudioTracks(): PlayerTrack[] {
    return this.audioTracks.map((t) => ({ ...t }));
  }

  setAudioTrack(trackId: string): void {
    if (this.destroyed || !this.isOpen) return;
    const target = this.audioTracks.find((t) => t.id === trackId);
    if (!target) return;

    const avplay = getTizenAvPlay();
    try {
      avplay?.setSelectTrack?.('AUDIO', target.index);
    } catch {
      // ignore unsupported track switch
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
    if (this.destroyed || !this.isOpen) return;
    const avplay = getTizenAvPlay();

    if (trackId === null) {
      try {
        avplay?.setSilentSubtitle?.(true);
      } catch {
        // ignore
      }
      this.subtitleTracks = this.subtitleTracks.map((t) => ({
        ...t,
        active: false,
      }));
      this.emitTracksChanged();
      return;
    }

    const target = this.subtitleTracks.find((t) => t.id === trackId);
    if (!target) return;

    try {
      avplay?.setSilentSubtitle?.(false);
      avplay?.setSelectTrack?.('TEXT', target.index);
    } catch {
      // ignore
    }

    this.subtitleTracks = this.subtitleTracks.map((t) => ({
      ...t,
      active: t.id === trackId,
    }));
    this.emitTracksChanged();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.loadToken++;
    this.currentSource = null;
    this.unbindLifecycleHandlers();
    this.releaseHardwareDecoder();
    this.removeAvPlayObject();
    this.audioTracks = [];
    this.subtitleTracks = [];
  }

  private ensureAvPlayObject(): void {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.avplayActive = 'true';
    let obj = document.getElementById('claquet-avplay-object') as HTMLObjectElement | null;
    if (!obj) {
      obj = document.createElement('object');
      obj.id = 'claquet-avplay-object';
      obj.type = 'application/avplayer';
      obj.style.position = 'fixed';
      obj.style.top = '0';
      obj.style.left = '0';
      obj.style.width = '1920px';
      obj.style.height = '1080px';
      obj.style.zIndex = '0';
      obj.style.pointerEvents = 'none';
      document.body.insertBefore(obj, document.body.firstChild);
    }
  }

  private removeAvPlayObject(): void {
    if (typeof document === 'undefined') return;
    delete document.documentElement.dataset.avplayActive;
    const obj = document.getElementById('claquet-avplay-object');
    if (obj && obj.parentNode) {
      obj.parentNode.removeChild(obj);
    }
  }

  private emitSubtitleCue(text: string, durationMs: number): void {
    if (this.subtitleClearTimer) {
      clearTimeout(this.subtitleClearTimer);
      this.subtitleClearTimer = null;
    }
    this.callbacks?.onSubtitleCue?.(text, durationMs);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('claquet:avplay-subtitle', {
          detail: { text, duration: durationMs },
        }),
      );
    }
    if (text && Number.isFinite(durationMs) && durationMs > 0) {
      this.subtitleClearTimer = setTimeout(() => {
        this.subtitleClearTimer = null;
        if (this.destroyed) return;
        this.callbacks?.onSubtitleCue?.('', 0);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('claquet:avplay-subtitle', {
              detail: { text: '', duration: 0 },
            }),
          );
        }
      }, durationMs);
    }
  }

  private releaseHardwareDecoder(): void {
    if (this.subtitleClearTimer) {
      clearTimeout(this.subtitleClearTimer);
      this.subtitleClearTimer = null;
    }
    if (typeof document !== 'undefined') {
      delete document.documentElement.dataset.avplayActive;
    }
    const avplay = getTizenAvPlay();
    if (!avplay) {
      this.isOpen = false;
      return;
    }

    if (this.isOpen) {
      try {
        avplay.stop();
      } catch {
        // ignore stop errors if already idle/stopped
      }
      try {
        avplay.close();
      } catch {
        // ignore close errors
      }
      this.isOpen = false;
    }
  }

  private bindLifecycleHandlers(): void {
    if (this.lifecycleBound) return;
    this.lifecycleBound = true;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      document.addEventListener('webkitvisibilitychange', this.handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', this.handlePageHide);
    }
  }

  private unbindLifecycleHandlers(): void {
    if (!this.lifecycleBound) return;
    this.lifecycleBound = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      document.removeEventListener('webkitvisibilitychange', this.handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.handlePageHide);
    }
  }

  private syncTracks(avplay: TizenAvPlayApi): void {
    let rawTracks: TizenAvPlayTrackInfo[] = [];
    try {
      rawTracks = avplay.getTotalTrackInfo?.() ?? [];
    } catch {
      rawTracks = [];
    }

    const audio: PlayerTrack[] = [];
    const subtitles: PlayerTrack[] = [];

    for (const track of rawTracks) {
      const info = parseTrackExtraInfo(track.extra_info);
      if (track.type === 'AUDIO') {
        audio.push({
          id: `avplay-audio-${track.index}`,
          index: track.index,
          label: info.label || `Áudio ${audio.length + 1}`,
          language: info.language,
          active: false,
        });
      } else if (track.type === 'TEXT') {
        subtitles.push({
          id: `avplay-sub-${track.index}`,
          index: track.index,
          label: info.label || `Legenda ${subtitles.length + 1}`,
          language: info.language,
          active: false,
        });
      }
    }

    let preferredAudioIndex = audio[0]?.index ?? null;
    const ptAudio = audio.find((t) =>
      /pt-br|por|pt|portugu|dub/i.test(`${t.language ?? ''} ${t.label ?? ''}`),
    );
    if (ptAudio) {
      preferredAudioIndex = ptAudio.index;
      if (ptAudio.index !== audio[0]?.index && typeof avplay.setSelectTrack === 'function') {
        try {
          avplay.setSelectTrack('AUDIO', ptAudio.index);
        } catch {
          preferredAudioIndex = audio[0]?.index ?? null;
        }
      }
    }
    for (const track of audio) {
      track.active = track.index === preferredAudioIndex;
    }

    this.audioTracks = audio;
    this.subtitleTracks = subtitles;
    this.emitTracksChanged();
  }

  private emitTracksChanged(): void {
    this.callbacks?.onTracksChanged?.(
      this.getAudioTracks(),
      this.getSubtitleTracks(),
    );
  }
}
