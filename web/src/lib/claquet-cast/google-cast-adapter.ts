import type { CastMediaPayload, CastPlaybackState } from './types';

interface GoogleCastGlobal {
  cast?: {
    framework?: {
      CastContext?: {
        getInstance(): {
          setOptions(opts: Record<string, unknown>): void;
          requestSession(): Promise<unknown>;
          getCurrentSession(): GoogleCastSession | null;
          endCurrentSession(stopCasting: boolean): void;
          addEventListener(type: string, handler: (event: unknown) => void): void;
          removeEventListener(type: string, handler: (event: unknown) => void): void;
        };
      };
      CastContextEventType?: {
        SESSION_STATE_CHANGED: string;
        CAST_STATE_CHANGED: string;
      };
      SessionState?: {
        SESSION_STARTED: string;
        SESSION_RESUMED: string;
        SESSION_ENDED: string;
      };
      RemotePlayer?: new () => GoogleCastRemotePlayer;
      RemotePlayerController?: new (
        player: GoogleCastRemotePlayer,
      ) => GoogleCastRemotePlayerController;
      RemotePlayerEventType?: {
        ANY_CHANGE: string;
        PLAYER_STATE_CHANGED: string;
        CURRENT_TIME_CHANGED: string;
        DURATION_CHANGED: string;
        IS_CONNECTED_CHANGED: string;
      };
    };
  };
  chrome?: {
    cast?: {
      AutoJoinPolicy?: { ORIGIN_SCOPED: string };
      media?: {
        DEFAULT_MEDIA_RECEIVER_APP_ID?: string;
        MediaInfo: new (contentId: string, contentType: string) => {
          streamType?: string;
          metadata?: unknown;
          tracks?: unknown[];
        };
        LoadRequest: new (mediaInfo: unknown) => {
          autoplay?: boolean;
          currentTime?: number;
          activeTrackIds?: number[];
        };
        GenericMediaMetadata: new () => {
          title?: string;
          subtitle?: string;
          images?: Array<{ url: string }>;
        };
        Track?: new (trackId: number, trackType: string) => {
          trackContentId?: string;
          trackContentType?: string;
          subtype?: string;
          name?: string;
          language?: string;
        };
        TrackType?: { TEXT: string };
        TextTrackType?: { SUBTITLES: string };
        StreamType?: { BUFFERED: string };
      };
    };
  };
  __onGCastApiAvailable?: (isAvailable: boolean) => void;
}

interface GoogleCastSession {
  getCastDevice?: () => { friendlyName?: string; deviceId?: string };
  getSessionId?: () => string;
  loadMedia: (request: unknown) => Promise<void>;
}

interface GoogleCastRemotePlayer {
  isConnected?: boolean;
  playerState?: string;
  currentTime?: number;
  duration?: number;
  isPaused?: boolean;
}

interface GoogleCastRemotePlayerController {
  playOrPause(): void;
  seek(): void;
  stop(): void;
  addEventListener(type: string, handler: () => void): void;
  removeEventListener(type: string, handler: () => void): void;
}

const CAST_SDK_URL = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';

let sdkPromise: Promise<boolean> | null = null;
let initializedContext = false;

export interface GoogleCastListenerCallbacks {
  onStateChange: (snapshot: {
    connected: boolean;
    deviceName: string | null;
    deviceId: string | null;
    playbackState: CastPlaybackState;
    positionSeconds: number;
    durationSeconds: number;
  }) => void;
}

function mapGooglePlayerState(state?: string): CastPlaybackState {
  switch ((state ?? '').toUpperCase()) {
    case 'PLAYING':
      return 'PLAYING';
    case 'PAUSED':
      return 'PAUSED';
    case 'BUFFERING':
      return 'BUFFERING';
    case 'IDLE':
      return 'IDLE';
    default:
      return 'STOPPED';
  }
}

export function isGoogleCastFrameworkLoaded(): boolean {
  if (typeof window === 'undefined') return false;
  const g = window as unknown as GoogleCastGlobal;
  return Boolean(g.cast?.framework?.CastContext && g.chrome?.cast?.media);
}

export function loadGoogleCastSdk(timeoutMs = 5000): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  if (isGoogleCastFrameworkLoaded()) {
    ensureCastContextInitialized();
    return Promise.resolve(true);
  }
  if (sdkPromise) return sdkPromise;

  sdkPromise = new Promise<boolean>((resolve) => {
    const g = window as unknown as GoogleCastGlobal;
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (ok) {
        ensureCastContextInitialized();
      } else {
        sdkPromise = null;
      }
      resolve(ok);
    };

    const timer = setTimeout(() => finish(isGoogleCastFrameworkLoaded()), timeoutMs);
    const prevCallback = g.__onGCastApiAvailable;

    g.__onGCastApiAvailable = (isAvailable: boolean) => {
      clearTimeout(timer);
      prevCallback?.(isAvailable);
      finish(Boolean(isAvailable) && isGoogleCastFrameworkLoaded());
    };

    const existing = document.querySelector(`script[src="${CAST_SDK_URL}"]`);
    if (!existing) {
      const script = document.createElement('script');
      script.src = CAST_SDK_URL;
      script.async = true;
      script.onerror = () => {
        clearTimeout(timer);
        finish(false);
      };
      document.head.appendChild(script);
    }
  });

  return sdkPromise;
}

export function ensureCastContextInitialized(): boolean {
  if (!isGoogleCastFrameworkLoaded()) return false;
  if (initializedContext) return true;
  const g = window as unknown as GoogleCastGlobal;
  const context = g.cast?.framework?.CastContext?.getInstance();
  if (!context) return false;

  const appId =
    g.chrome?.cast?.media?.DEFAULT_MEDIA_RECEIVER_APP_ID ?? 'CC1AD845';
  const originScoped = g.chrome?.cast?.AutoJoinPolicy?.ORIGIN_SCOPED ?? 'origin_scoped';

  context.setOptions({
    receiverApplicationId: appId,
    autoJoinPolicy: originScoped,
    resumeSavedSession: true,
  });
  initializedContext = true;
  return true;
}

export class GoogleCastAdapter {
  private player: GoogleCastRemotePlayer | null = null;
  private controller: GoogleCastRemotePlayerController | null = null;
  private teardownListeners: Array<() => void> = [];

  private ensureRemotePlayer(): void {
    if (!isGoogleCastFrameworkLoaded()) return;
    const g = window as unknown as GoogleCastGlobal;
    const fw = g.cast?.framework;
    if (!this.player && fw?.RemotePlayer) {
      this.player = new fw.RemotePlayer();
    }
    if (this.player && !this.controller && fw?.RemotePlayerController) {
      this.controller = new fw.RemotePlayerController(this.player);
    }
  }

  subscribe(callbacks: GoogleCastListenerCallbacks): () => void {
    this.unsubscribe();
    if (!isGoogleCastFrameworkLoaded()) return () => {};
    ensureCastContextInitialized();
    this.ensureRemotePlayer();

    const g = window as unknown as GoogleCastGlobal;
    const fw = g.cast!.framework!;
    const context = fw.CastContext!.getInstance();

    const emitSnapshot = () => {
      const session = context.getCurrentSession();
      const dev = session?.getCastDevice?.();
      const connected = Boolean(session && (this.player ? this.player.isConnected !== false : true));
      callbacks.onStateChange({
        connected,
        deviceName: dev?.friendlyName ?? null,
        deviceId: dev?.deviceId ?? session?.getSessionId?.() ?? null,
        playbackState: mapGooglePlayerState(this.player?.playerState),
        positionSeconds: Math.max(0, Math.floor(this.player?.currentTime ?? 0)),
        durationSeconds: Math.max(0, Math.floor(this.player?.duration ?? 0)),
      });
    };

    const sessionEvt = fw.CastContextEventType?.SESSION_STATE_CHANGED;
    if (sessionEvt) {
      const sessionHandler = () => emitSnapshot();
      context.addEventListener(sessionEvt, sessionHandler);
      this.teardownListeners.push(() => context.removeEventListener(sessionEvt, sessionHandler));
    }

    const playerEvt = fw.RemotePlayerEventType?.ANY_CHANGE;
    if (this.controller && playerEvt) {
      const playerHandler = () => emitSnapshot();
      this.controller.addEventListener(playerEvt, playerHandler);
      this.teardownListeners.push(() =>
        this.controller?.removeEventListener(playerEvt, playerHandler),
      );
    }

    // Emite imediatamente caso já exista sessão retomada (resumeSavedSession)
    emitSnapshot();

    return () => this.unsubscribe();
  }

  unsubscribe(): void {
    for (const fn of this.teardownListeners) {
      try {
        fn();
      } catch {
        // ignore listener cleanup errors
      }
    }
    this.teardownListeners = [];
  }

  async requestSession(): Promise<{ deviceName: string; deviceId: string }> {
    const ok = await loadGoogleCastSdk();
    if (!ok || !isGoogleCastFrameworkLoaded()) {
      throw new Error(
        'Google Cast SDK indisponível neste navegador. Utilize Chrome/Edge desktop, Android TV/Chrome Android ou selecione DLNA.',
      );
    }
    const g = window as unknown as GoogleCastGlobal;
    const context = g.cast!.framework!.CastContext!.getInstance();
    await context.requestSession();

    const session = context.getCurrentSession();
    if (!session) {
      throw new Error('Nenhuma sessão Google Cast foi iniciada.');
    }
    const dev = session.getCastDevice?.();
    return {
      deviceName: dev?.friendlyName || 'Dispositivo Google Cast',
      deviceId: dev?.deviceId || session.getSessionId?.() || 'google-cast-session',
    };
  }

  async loadMedia(
    media: CastMediaPayload,
    resolvedUrl: string,
    mimeType: string,
  ): Promise<void> {
    if (!isGoogleCastFrameworkLoaded()) {
      throw new Error('Google Cast SDK não inicializado.');
    }
    const g = window as unknown as GoogleCastGlobal;
    const context = g.cast!.framework!.CastContext!.getInstance();
    const session = context.getCurrentSession();
    if (!session) {
      throw new Error('Nenhuma TV Google Cast conectada.');
    }

    const mediaNs = g.chrome!.cast!.media!;
    const mediaInfo = new mediaNs.MediaInfo(resolvedUrl, mimeType);
    if (mediaNs.StreamType?.BUFFERED) {
      mediaInfo.streamType = mediaNs.StreamType.BUFFERED;
    }

    const meta = new mediaNs.GenericMediaMetadata();
    meta.title = media.title;
    if (media.subtitle) meta.subtitle = media.subtitle;
    if (media.posterUrl) meta.images = [{ url: media.posterUrl }];
    mediaInfo.metadata = meta;

    const request = new mediaNs.LoadRequest(mediaInfo);
    request.autoplay = true;
    if (media.currentTimeSeconds && media.currentTimeSeconds > 2) {
      request.currentTime = Math.floor(media.currentTimeSeconds);
    }

    if (
      media.subtitleUrl &&
      mediaNs.Track &&
      mediaNs.TrackType?.TEXT &&
      mediaNs.TextTrackType?.SUBTITLES
    ) {
      const track = new mediaNs.Track(1, mediaNs.TrackType.TEXT);
      track.trackContentId = media.subtitleUrl;
      track.trackContentType = 'text/vtt';
      track.subtype = mediaNs.TextTrackType.SUBTITLES;
      track.name = 'Português (Brasil)';
      track.language = 'pt-BR';
      mediaInfo.tracks = [track];
      request.activeTrackIds = [1];
    }

    await session.loadMedia(request);
  }

  play(): void {
    this.ensureRemotePlayer();
    if (this.player?.isPaused && this.controller) {
      this.controller.playOrPause();
    }
  }

  pause(): void {
    this.ensureRemotePlayer();
    if (this.player && !this.player.isPaused && this.controller) {
      this.controller.playOrPause();
    }
  }

  seek(positionSeconds: number): void {
    this.ensureRemotePlayer();
    if (this.player && this.controller) {
      this.player.currentTime = Math.max(0, positionSeconds);
      this.controller.seek();
    }
  }

  stop(stopCastingOnTv = true): void {
    this.ensureRemotePlayer();
    if (stopCastingOnTv) {
      this.controller?.stop();
    }
    if (!isGoogleCastFrameworkLoaded()) return;
    const g = window as unknown as GoogleCastGlobal;
    g.cast?.framework?.CastContext?.getInstance()?.endCurrentSession(stopCastingOnTv);
  }
}
