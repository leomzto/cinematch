'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  castToDlnaDeviceViaApi,
  controlDlnaDeviceViaApi,
  discoverDlnaDevicesViaApi,
  getDlnaDeviceStatusViaApi,
  prepareCastMediaViaApi,
} from '@/lib/claquet-cast/dlna-adapter';
import {
  GoogleCastAdapter,
  isGoogleCastFrameworkLoaded,
  loadGoogleCastSdk,
} from '@/lib/claquet-cast/google-cast-adapter';
import type {
  CastDevice,
  CastMediaPayload,
  CastPreparedMedia,
  CastSessionSnapshot,
} from '@/lib/claquet-cast/types';
import { inferStreamMimeType } from '@/lib/dlna-cast';

const CAST_SESSION_STORAGE_KEY = 'claquet:cast-session:v1';

interface DlnaScanState {
  scanning: boolean;
  mode: 'lan' | 'cloud' | null;
  lanDiscoveryAvailable: boolean;
  devices: CastDevice[];
  message: string | null;
}

export interface ClaquetCastContextValue {
  session: CastSessionSnapshot;
  dlnaScan: DlnaScanState;
  googleCastSdkReady: boolean;
  scanDlnaDevices: () => Promise<void>;
  connectAndCastGoogleCast: (media: CastMediaPayload) => Promise<boolean>;
  castToDlnaDevice: (device: CastDevice, media: CastMediaPayload) => Promise<boolean>;
  loadMediaOnActiveSession: (media: CastMediaPayload) => Promise<boolean>;
  play: () => Promise<void>;
  pause: () => Promise<void>;
  seek: (positionSeconds: number) => Promise<void>;
  disconnect: (stopPlaybackOnTv?: boolean) => Promise<void>;
  clearError: () => void;
}

const INITIAL_SESSION: CastSessionSnapshot = {
  status: 'idle',
  protocol: null,
  device: null,
  media: null,
  playbackState: 'IDLE',
  positionSeconds: 0,
  durationSeconds: 0,
  error: null,
  compatibilityWarning: null,
};

const INITIAL_DLNA_SCAN: DlnaScanState = {
  scanning: false,
  mode: null,
  lanDiscoveryAvailable: false,
  devices: [],
  message: null,
};

const FALLBACK_CONTEXT: ClaquetCastContextValue = {
  session: INITIAL_SESSION,
  dlnaScan: INITIAL_DLNA_SCAN,
  googleCastSdkReady: false,
  scanDlnaDevices: async () => {},
  connectAndCastGoogleCast: async () => false,
  castToDlnaDevice: async () => false,
  loadMediaOnActiveSession: async () => false,
  play: async () => {},
  pause: async () => {},
  seek: async () => {},
  disconnect: async () => {},
  clearError: () => {},
};

const ClaquetCastContext = createContext<ClaquetCastContextValue | null>(null);

function savePersistedCastSession(snapshot: CastSessionSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    if (snapshot.status === 'idle' || !snapshot.device || !snapshot.protocol) {
      window.sessionStorage.removeItem(CAST_SESSION_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(
      CAST_SESSION_STORAGE_KEY,
      JSON.stringify({
        protocol: snapshot.protocol,
        device: snapshot.device,
        media: snapshot.media,
        positionSeconds: snapshot.positionSeconds,
        durationSeconds: snapshot.durationSeconds,
      }),
    );
  } catch {
    // Ignore storage restriction errors
  }
}

function loadPersistedCastSession(): Partial<CastSessionSnapshot> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(CAST_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CastSessionSnapshot>;
    if (!parsed.protocol || !parsed.device?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function ClaquetCastProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<CastSessionSnapshot>(INITIAL_SESSION);
  const [dlnaScan, setDlnaScan] = useState<DlnaScanState>(INITIAL_DLNA_SCAN);
  const [googleCastSdkReady, setGoogleCastSdkReady] = useState(false);

  const googleAdapterRef = useRef<GoogleCastAdapter | null>(null);
  const sessionRef = useRef<CastSessionSnapshot>(INITIAL_SESSION);

  useEffect(() => {
    sessionRef.current = session;
    savePersistedCastSession(session);
  }, [session]);

  const prepareMediaSafely = useCallback(
    async (
      media: CastMediaPayload,
      protocol: 'google_cast' | 'dlna',
      deviceId?: string,
    ): Promise<CastPreparedMedia> => {
      const fallbackMime = inferStreamMimeType(media.streamUrl, media.format);
      if (media.format === 'IFRAME') {
        return {
          compatible: false,
          reason:
            'Esta fonte usa player embutido (IFRAME) e não expõe um fluxo de vídeo direto para a TV. Selecione outra fonte MP4 ou HLS.',
          resolvedUrl: media.streamUrl,
          mimeType: 'text/html',
          supportsRange: false,
          contentLength: null,
          signedUrlWarning: false,
          requiresProxy: false,
          redirected: false,
        };
      }

      try {
        return await prepareCastMediaViaApi({
          media,
          targetProtocol: protocol,
          deviceId,
        });
      } catch {
        return {
          compatible: true,
          resolvedUrl: media.streamUrl,
          mimeType: fallbackMime,
          supportsRange: false,
          contentLength: null,
          signedUrlWarning: false,
          requiresProxy: false,
          redirected: false,
        };
      }
    },
    [],
  );

  // Inicializa Google Cast SDK de forma passiva (sem conectar/reproduzir automaticamente em nenhuma TV)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const adapter = new GoogleCastAdapter();
    googleAdapterRef.current = adapter;

    const restored = loadPersistedCastSession();
    if (restored?.protocol === 'dlna' && restored.device) {
      setSession({
        ...INITIAL_SESSION,
        status: 'connected',
        protocol: 'dlna',
        device: restored.device,
        media: restored.media ?? null,
        playbackState: 'PLAYING',
        positionSeconds: restored.positionSeconds ?? 0,
        durationSeconds: restored.durationSeconds ?? 0,
      });
    }

    let unsubscribe: (() => void) | null = null;
    void loadGoogleCastSdk(4500).then((ok) => {
      setGoogleCastSdkReady(ok || isGoogleCastFrameworkLoaded());
      if (!ok && !isGoogleCastFrameworkLoaded()) return;

      unsubscribe = adapter.subscribe({
        onStateChange: (snap) => {
          setSession((prev) => {
            if (prev.protocol === 'dlna' && prev.status === 'connected') return prev;
            if (!snap.connected) {
              if (prev.protocol === 'google_cast') {
                return INITIAL_SESSION;
              }
              return prev;
            }
            return {
              ...prev,
              status: 'connected',
              protocol: 'google_cast',
              device: {
                id: snap.deviceId || 'google-cast',
                friendlyName: snap.deviceName || prev.device?.friendlyName || 'TV Google Cast',
                protocol: 'google_cast',
              },
              playbackState: snap.playbackState,
              positionSeconds: snap.positionSeconds,
              durationSeconds: snap.durationSeconds,
              error: null,
            };
          });
        },
      });
    });

    return () => {
      unsubscribe?.();
    };
  }, []);

  // Sincronização periódica de estado/posição para sessão DLNA ativa (inclui recuperação de queda temporária de Wi-Fi)
  useEffect(() => {
    if (
      session.protocol !== 'dlna' ||
      (session.status !== 'connected' && session.status !== 'reconnecting') ||
      !session.device?.id
    ) {
      return undefined;
    }

    const deviceId = session.device.id;
    let cancelled = false;
    let consecutiveFailures = 0;

    const poll = async () => {
      try {
        const status = await getDlnaDeviceStatusViaApi(deviceId);
        if (cancelled) return;
        consecutiveFailures = 0;

        setSession((prev) => {
          if (prev.protocol !== 'dlna' || prev.device?.id !== deviceId) return prev;
          return {
            ...prev,
            status: 'connected',
            playbackState: status.playbackState,
            positionSeconds:
              status.positionSeconds > 0 || status.playbackState === 'STOPPED'
                ? status.positionSeconds
                : prev.positionSeconds,
            durationSeconds:
              status.durationSeconds > 0 ? status.durationSeconds : prev.durationSeconds,
            error: null,
          };
        });
      } catch {
        if (cancelled) return;
        consecutiveFailures += 1;
        if (consecutiveFailures >= 2) {
          setSession((prev) => {
            if (prev.protocol !== 'dlna' || prev.device?.id !== deviceId) return prev;
            return {
              ...prev,
              status: 'reconnecting',
            };
          });
        }
      }
    };

    const interval = setInterval(() => void poll(), 4000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [session.protocol, session.status, session.device?.id]);

  const scanDlnaDevices = useCallback(async () => {
    setDlnaScan((prev) => ({ ...prev, scanning: true, message: null }));
    try {
      const res = await discoverDlnaDevicesViaApi();
      setDlnaScan({
        scanning: false,
        mode: res.mode,
        lanDiscoveryAvailable: res.lanDiscoveryAvailable,
        devices: res.devices,
        message: res.message ?? null,
      });
    } catch (err) {
      setDlnaScan((prev) => ({
        ...prev,
        scanning: false,
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível buscar dispositivos DLNA na rede local.',
      }));
    }
  }, []);

  const connectAndCastGoogleCast = useCallback(
    async (media: CastMediaPayload): Promise<boolean> => {
      if (media.format === 'IFRAME') {
        setSession((prev) => ({
          ...prev,
          error: null,
          compatibilityWarning:
            'Esta fonte usa player embutido (IFRAME) e não expõe um fluxo de vídeo direto para a TV. Selecione outra fonte MP4 ou HLS.',
        }));
        return false;
      }

      setSession((prev) => ({
        ...prev,
        status: 'connecting',
        error: null,
        compatibilityWarning: null,
      }));

      try {
        const adapter = googleAdapterRef.current ?? new GoogleCastAdapter();
        googleAdapterRef.current = adapter;

        // Solicita sessão imediatamente dentro do gesto do usuário antes de qualquer chamada de rede
        const dev = await adapter.requestSession();

        const prepared = await prepareMediaSafely(media, 'google_cast');
        const effectiveUrl = prepared.resolvedUrl || media.streamUrl;
        const effectiveMime =
          prepared.compatible && prepared.mimeType
            ? prepared.mimeType
            : inferStreamMimeType(media.streamUrl, media.format);

        await adapter.loadMedia(media, effectiveUrl, effectiveMime);

        setSession({
          status: 'connected',
          protocol: 'google_cast',
          device: {
            id: dev.deviceId,
            friendlyName: dev.deviceName,
            protocol: 'google_cast',
          },
          media: { ...media, streamUrl: effectiveUrl },
          playbackState: 'PLAYING',
          positionSeconds: Math.floor(media.currentTimeSeconds ?? 0),
          durationSeconds: 0,
          error: null,
          compatibilityWarning: !prepared.compatible ? (prepared.reason ?? null) : (prepared.reason ?? null),
        });
        return true;
      } catch (err) {
        setSession((prev) => ({
          ...prev,
          status: prev.device && prev.protocol ? 'connected' : 'error',
          error:
            err instanceof Error
              ? err.message
              : 'Não foi possível iniciar a transmissão via Google Cast.',
        }));
        return false;
      }
    },
    [prepareMediaSafely],
  );

  const castToDlnaDevice = useCallback(
    async (device: CastDevice, media: CastMediaPayload): Promise<boolean> => {
      setSession((prev) => ({
        ...prev,
        status: 'connecting',
        error: null,
        compatibilityWarning: null,
      }));

      try {
        const prepared = await prepareMediaSafely(media, 'dlna', device.id);
        if (!prepared.compatible) {
          setSession((prev) => ({
            ...prev,
            status: prev.device ? 'connected' : 'idle',
            compatibilityWarning: prepared.reason ?? 'Formato incompatível com esta TV DLNA.',
          }));
          return false;
        }

        const castRes = await castToDlnaDeviceViaApi({
          deviceId: device.id,
          streamUrl: prepared.resolvedUrl,
          title: media.subtitle ? `${media.title} · ${media.subtitle}` : media.title,
          mimeType: prepared.mimeType,
          subtitleUrl: media.subtitleUrl,
        });

        if (media.currentTimeSeconds && media.currentTimeSeconds > 5) {
          await controlDlnaDeviceViaApi({
            deviceId: device.id,
            action: 'SEEK',
            positionSeconds: media.currentTimeSeconds,
          }).catch(() => {});
        }

        const warningParts: string[] = [];
        if (prepared.reason) warningParts.push(prepared.reason);
        if (prepared.signedUrlWarning) {
          warningParts.push(
            'A fonte utiliza token temporário; caso expire em reproduções longas, selecione uma fonte alternativa.',
          );
        }

        setSession({
          status: 'connected',
          protocol: 'dlna',
          device: {
            ...device,
            id: castRes.deviceId,
            friendlyName: castRes.deviceName || device.friendlyName,
            protocol: 'dlna',
          },
          media: { ...media, streamUrl: prepared.resolvedUrl },
          playbackState: 'PLAYING',
          positionSeconds: Math.floor(media.currentTimeSeconds ?? 0),
          durationSeconds: 0,
          error: null,
          compatibilityWarning: warningParts.length > 0 ? warningParts.join(' ') : null,
        });
        return true;
      } catch (err) {
        setSession((prev) => ({
          ...prev,
          status: prev.device && prev.protocol ? 'connected' : 'error',
          error:
            err instanceof Error
              ? err.message
              : 'Falha ao enviar mídia para a TV DLNA selecionada.',
        }));
        return false;
      }
    },
    [prepareMediaSafely],
  );

  const loadMediaOnActiveSession = useCallback(
    async (media: CastMediaPayload): Promise<boolean> => {
      const current = sessionRef.current;
      if (current.status !== 'connected' || !current.device || !current.protocol) {
        return false;
      }
      if (current.protocol === 'google_cast') {
        const adapter = googleAdapterRef.current;
        if (!adapter) return false;
        const prepared = await prepareMediaSafely(media, 'google_cast');
        if (!prepared.compatible) {
          setSession((prev) => ({ ...prev, compatibilityWarning: prepared.reason ?? null }));
          return false;
        }
        await adapter.loadMedia(media, prepared.resolvedUrl, prepared.mimeType);
        setSession((prev) => ({
          ...prev,
          media: { ...media, streamUrl: prepared.resolvedUrl },
          playbackState: 'PLAYING',
          positionSeconds: Math.floor(media.currentTimeSeconds ?? 0),
          compatibilityWarning: prepared.reason ?? null,
          error: null,
        }));
        return true;
      }

      return castToDlnaDevice(current.device, media);
    },
    [castToDlnaDevice, prepareMediaSafely],
  );

  const play = useCallback(async () => {
    const current = sessionRef.current;
    if (!current.device || !current.protocol) return;
    if (current.protocol === 'google_cast') {
      googleAdapterRef.current?.play();
      setSession((prev) => ({ ...prev, playbackState: 'PLAYING' }));
      return;
    }
    await controlDlnaDeviceViaApi({ deviceId: current.device.id, action: 'PLAY' });
    setSession((prev) => ({ ...prev, status: 'connected', playbackState: 'PLAYING', error: null }));
  }, []);

  const pause = useCallback(async () => {
    const current = sessionRef.current;
    if (!current.device || !current.protocol) return;
    if (current.protocol === 'google_cast') {
      googleAdapterRef.current?.pause();
      setSession((prev) => ({ ...prev, playbackState: 'PAUSED' }));
      return;
    }
    await controlDlnaDeviceViaApi({ deviceId: current.device.id, action: 'PAUSE' });
    setSession((prev) => ({ ...prev, status: 'connected', playbackState: 'PAUSED', error: null }));
  }, []);

  const seek = useCallback(async (positionSeconds: number) => {
    const current = sessionRef.current;
    const target = Math.max(0, Math.floor(positionSeconds));
    if (!current.device || !current.protocol) return;
    if (current.protocol === 'google_cast') {
      googleAdapterRef.current?.seek(target);
      setSession((prev) => ({ ...prev, positionSeconds: target }));
      return;
    }
    await controlDlnaDeviceViaApi({
      deviceId: current.device.id,
      action: 'SEEK',
      positionSeconds: target,
    });
    setSession((prev) => ({ ...prev, status: 'connected', positionSeconds: target, error: null }));
  }, []);

  const disconnect = useCallback(async (stopPlaybackOnTv = false) => {
    const current = sessionRef.current;
    if (current.protocol === 'google_cast') {
      googleAdapterRef.current?.stop(stopPlaybackOnTv);
    } else if (current.protocol === 'dlna' && current.device?.id && stopPlaybackOnTv) {
      await controlDlnaDeviceViaApi({
        deviceId: current.device.id,
        action: 'STOP',
      }).catch(() => {});
    }
    setSession(INITIAL_SESSION);
  }, []);

  const clearError = useCallback(() => {
    setSession((prev) => ({ ...prev, error: null, compatibilityWarning: null }));
  }, []);

  // Controles de mídia na notificação e tela bloqueada via Media Session API quando conectado
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return undefined;
    const ms = navigator.mediaSession;
    if (session.status !== 'connected' || !session.media) {
      ms.playbackState = 'none';
      return undefined;
    }

    if (typeof window !== 'undefined' && 'MediaMetadata' in window) {
      try {
        ms.metadata = new MediaMetadata({
          title: session.media.title,
          artist: session.device?.friendlyName
            ? `Claquet TV+ · ${session.device.friendlyName}`
            : 'Claquet TV+',
          album: session.media.subtitle || 'Claquet Cast',
          ...(session.media.posterUrl
            ? { artwork: [{ src: session.media.posterUrl }] }
            : {}),
        });
      } catch {
        // Ignore MediaMetadata errors in unsupported environments
      }
    }

    ms.playbackState =
      session.playbackState === 'PLAYING'
        ? 'playing'
        : session.playbackState === 'PAUSED'
          ? 'paused'
          : 'none';

    ms.setActionHandler('play', () => void play());
    ms.setActionHandler('pause', () => void pause());
    ms.setActionHandler('seekbackward', () =>
      void seek(Math.max(0, sessionRef.current.positionSeconds - 10)),
    );
    ms.setActionHandler('seekforward', () =>
      void seek(sessionRef.current.positionSeconds + 10),
    );
    ms.setActionHandler('stop', () => void disconnect(true));

    return () => {
      ms.setActionHandler('play', null);
      ms.setActionHandler('pause', null);
      ms.setActionHandler('seekbackward', null);
      ms.setActionHandler('seekforward', null);
      ms.setActionHandler('stop', null);
    };
  }, [session.status, session.media, session.device?.friendlyName, session.playbackState, play, pause, seek, disconnect]);

  const value = useMemo<ClaquetCastContextValue>(
    () => ({
      session,
      dlnaScan,
      googleCastSdkReady,
      scanDlnaDevices,
      connectAndCastGoogleCast,
      castToDlnaDevice,
      loadMediaOnActiveSession,
      play,
      pause,
      seek,
      disconnect,
      clearError,
    }),
    [
      session,
      dlnaScan,
      googleCastSdkReady,
      scanDlnaDevices,
      connectAndCastGoogleCast,
      castToDlnaDevice,
      loadMediaOnActiveSession,
      play,
      pause,
      seek,
      disconnect,
      clearError,
    ],
  );

  return <ClaquetCastContext.Provider value={value}>{children}</ClaquetCastContext.Provider>;
}

export function useClaquetCast(): ClaquetCastContextValue {
  return useContext(ClaquetCastContext) ?? FALLBACK_CONTEXT;
}
