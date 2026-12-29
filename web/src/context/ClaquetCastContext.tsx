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
  setNextDlnaUriViaApi,
} from '@/lib/claquet-cast/dlna-adapter';
import {
  GoogleCastAdapter,
  isGoogleCastFrameworkLoaded,
  loadGoogleCastSdk,
} from '@/lib/claquet-cast/google-cast-adapter';
import type {
  CastDevice,
  CastEpisodeItem,
  CastMediaPayload,
  CastPreparedMedia,
  CastSessionSnapshot,
} from '@/lib/claquet-cast/types';
import { getCinestreamAddonStreams } from '@/lib/cinestream-addons-api';
import { syncPlaybackProgressToServer, type CinestreamSource } from '@/lib/cinestream-api';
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
  playNextEpisode: () => Promise<boolean>;
  playEpisode: (seasonNumber: number, episodeNumber: number) => Promise<boolean>;
  setAutoplayNextEpisode: (enabled: boolean) => void;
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
  autoplayNextEpisode: true,
  loadingEpisode: false,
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
  playNextEpisode: async () => false,
  playEpisode: async () => false,
  setAutoplayNextEpisode: () => {},
  disconnect: async () => {},
  clearError: () => {},
};

export function findNextCastEpisode(media: CastMediaPayload | null | undefined): CastEpisodeItem | null {
  if (!media || media.mediaType !== 'SERIES' || !media.seasons?.length) return null;
  const currentSeason = media.seasonNumber;
  const currentEpisode = media.episodeNumber;
  if (typeof currentSeason !== 'number' || typeof currentEpisode !== 'number') return null;

  const sortedSeasons = [...media.seasons].sort((a, b) => a.seasonNumber - b.seasonNumber);
  const seasonIdx = sortedSeasons.findIndex((s) => s.seasonNumber === currentSeason);
  if (seasonIdx === -1) return null;

  const currentSeasonEps = [...sortedSeasons[seasonIdx].episodes].sort(
    (a, b) => a.episodeNumber - b.episodeNumber,
  );
  const nextInSeason = currentSeasonEps.find((ep) => ep.episodeNumber > currentEpisode);
  if (nextInSeason) return nextInSeason;

  for (let i = seasonIdx + 1; i < sortedSeasons.length; i += 1) {
    const nextSeasonEps = [...sortedSeasons[i].episodes].sort(
      (a, b) => a.episodeNumber - b.episodeNumber,
    );
    if (nextSeasonEps.length > 0) return nextSeasonEps[0];
  }
  return null;
}

function selectBestTvStream(sources: CinestreamSource[]): CinestreamSource | null {
  const direct = sources.filter((s) => s.format !== 'IFRAME' && Boolean(s.url));
  if (direct.length === 0) return null;

  const score = (src: CinestreamSource): number => {
    let pts = 0;
    const hasPtTrack = (src.audioTracks ?? []).some((t) => {
      const code = (t.code ?? '').toLowerCase();
      return code === 'pt-br' || code === 'pt' || code === 'por';
    });
    if (src.hasPtBrAudio || hasPtTrack) pts += 100;
    if (src.format === 'MP4') pts += 30;
    else if (src.format === 'HLS') pts += 20;
    if (src.quality?.includes('1080')) pts += 10;
    else if (src.quality?.includes('4K') || src.quality?.includes('2160')) pts += 8;
    return pts;
  };

  return [...direct].sort((a, b) => score(b) - score(a))[0] ?? null;
}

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
  const lastSyncedPosRef = useRef<{ key: string; pos: number }>({ key: '', pos: -1 });
  const maxPositionSeenRef = useRef<{ key: string; maxPos: number }>({ key: '', maxPos: 0 });
  const autoAdvancedKeyRef = useRef<string>('');
  const playNextEpisodeRef = useRef<() => Promise<boolean>>(async () => false);

  useEffect(() => {
    sessionRef.current = session;
    savePersistedCastSession(session);
  }, [session]);

  const syncProgressNow = useCallback((snap: CastSessionSnapshot, completed = false) => {
    const media = snap.media;
    if (!media?.contentId) return;
    const key = `${media.contentId}:${media.seasonNumber ?? 0}:${media.episodeNumber ?? 0}`;
    const pos = Math.max(0, Math.round(snap.positionSeconds));
    const dur = Math.max(0, Math.round(snap.durationSeconds || media.durationSeconds || 0));
    lastSyncedPosRef.current = { key, pos };
    void syncPlaybackProgressToServer({
      contentId: media.contentId,
      type: media.mediaType ?? 'MOVIE',
      title: media.title,
      posterPath: media.posterPath ?? null,
      backdropPath: media.backdropPath ?? null,
      seasonNumber: media.mediaType === 'SERIES' ? (media.seasonNumber ?? 0) : 0,
      episodeNumber: media.mediaType === 'SERIES' ? (media.episodeNumber ?? 0) : 0,
      positionSeconds: pos,
      durationSeconds: dur,
      completed,
      updatedAt: new Date().toISOString(),
    });
  }, []);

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
    let inFlight = false;
    let consecutiveFailures = 0;

    const poll = async () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      try {
        const status = await getDlnaDeviceStatusViaApi(deviceId);
        if (cancelled) return;
        consecutiveFailures = 0;

        const currentSnap = sessionRef.current;
        const media = currentSnap.media;
        const episodeKey = media?.contentId
          ? `${media.contentId}:${media.seasonNumber ?? 0}:${media.episodeNumber ?? 0}`
          : '';

        if (maxPositionSeenRef.current.key !== episodeKey) {
          maxPositionSeenRef.current = { key: episodeKey, maxPos: 0 };
        }
        const effectivePos =
          status.positionSeconds > 0 || status.playbackState === 'STOPPED'
            ? status.positionSeconds
            : currentSnap.positionSeconds;
        const effectiveDur =
          status.durationSeconds > 0 ? status.durationSeconds : currentSnap.durationSeconds;

        if (effectivePos > maxPositionSeenRef.current.maxPos) {
          maxPositionSeenRef.current.maxPos = effectivePos;
        }

        setSession((prev) => {
          if (prev.protocol !== 'dlna' || prev.device?.id !== deviceId) return prev;
          return {
            ...prev,
            status: 'connected',
            playbackState: status.playbackState,
            positionSeconds: effectivePos,
            durationSeconds: effectiveDur,
            error: null,
          };
        });

        // Sincronizar progresso com "Continuar Assistindo" a cada ~10s
        if (
          media?.contentId &&
          (lastSyncedPosRef.current.key !== episodeKey ||
            Math.abs(effectivePos - lastSyncedPosRef.current.pos) >= 10)
        ) {
          syncProgressNow({
            ...currentSnap,
            positionSeconds: effectivePos,
            durationSeconds: effectiveDur,
          });
        }

        // Autoplay do próximo episódio ao fim do episódio atual (STOPPED após >= 94% da duração)
        if (
          status.playbackState === 'STOPPED' &&
          currentSnap.autoplayNextEpisode &&
          !currentSnap.loadingEpisode &&
          effectiveDur >= 60 &&
          maxPositionSeenRef.current.maxPos >= effectiveDur * 0.94 &&
          episodeKey &&
          autoAdvancedKeyRef.current !== episodeKey &&
          findNextCastEpisode(media)
        ) {
          autoAdvancedKeyRef.current = episodeKey;
          syncProgressNow(
            {
              ...currentSnap,
              positionSeconds: effectiveDur,
              durationSeconds: effectiveDur,
            },
            true,
          );
          void playNextEpisodeRef.current();
        }
      } catch {
        if (cancelled) return;
        consecutiveFailures += 1;
        if (consecutiveFailures >= 15) {
          cancelled = true;
          setSession((prev) => {
            if (prev.protocol !== 'dlna' || prev.device?.id !== deviceId) return prev;
            return {
              ...prev,
              status: 'error',
              error: 'Conexão com a TV DLNA perdida após múltiplas tentativas.',
            };
          });
        } else if (consecutiveFailures >= 2) {
          setSession((prev) => {
            if (prev.protocol !== 'dlna' || prev.device?.id !== deviceId) return prev;
            return {
              ...prev,
              status: 'reconnecting',
            };
          });
        }
      } finally {
        inFlight = false;
      }
    };

    const initialTimer = setTimeout(() => void poll(), 800);
    const interval = setInterval(() => void poll(), 1800);
    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [session.protocol, session.status, session.device?.id, syncProgressNow]);

  // Sincronização periódica e autoplay de próximo episódio também para Google Cast
  useEffect(() => {
    if (session.protocol !== 'google_cast' || session.status !== 'connected') {
      return undefined;
    }

    const currentSnap = sessionRef.current;
    const media = currentSnap.media;
    const episodeKey = media?.contentId
      ? `${media.contentId}:${media.seasonNumber ?? 0}:${media.episodeNumber ?? 0}`
      : '';

    if (maxPositionSeenRef.current.key !== episodeKey) {
      maxPositionSeenRef.current = { key: episodeKey, maxPos: 0 };
    }
    if (session.positionSeconds > maxPositionSeenRef.current.maxPos) {
      maxPositionSeenRef.current.maxPos = session.positionSeconds;
    }

    if (
      media?.contentId &&
      (lastSyncedPosRef.current.key !== episodeKey ||
        Math.abs(session.positionSeconds - lastSyncedPosRef.current.pos) >= 10)
    ) {
      syncProgressNow(currentSnap);
    }

    if (
      (session.playbackState === 'STOPPED' || session.playbackState === 'IDLE') &&
      currentSnap.autoplayNextEpisode &&
      !currentSnap.loadingEpisode &&
      session.durationSeconds >= 60 &&
      maxPositionSeenRef.current.maxPos >= session.durationSeconds * 0.94 &&
      episodeKey &&
      autoAdvancedKeyRef.current !== episodeKey &&
      findNextCastEpisode(media)
    ) {
      autoAdvancedKeyRef.current = episodeKey;
      syncProgressNow(
        {
          ...currentSnap,
          positionSeconds: session.durationSeconds,
        },
        true,
      );
      void playNextEpisodeRef.current();
    }

    return undefined;
  }, [
    session.protocol,
    session.status,
    session.playbackState,
    session.positionSeconds,
    session.durationSeconds,
    syncProgressNow,
  ]);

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
        adapter.subscribe({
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

        const prepared = await prepareMediaSafely(media, 'google_cast');
        const effectiveUrl = prepared.resolvedUrl || media.streamUrl;
        const effectiveMime =
          prepared.compatible && prepared.mimeType
            ? prepared.mimeType
            : inferStreamMimeType(media.streamUrl, media.format);

        await adapter.loadMedia(media, effectiveUrl, effectiveMime);

        setSession((prev) => ({
          ...INITIAL_SESSION,
          autoplayNextEpisode: prev.autoplayNextEpisode,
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
          durationSeconds: Math.floor(media.durationSeconds ?? 0),
          error: null,
          compatibilityWarning: !prepared.compatible ? (prepared.reason ?? null) : (prepared.reason ?? null),
        }));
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
          startPositionSeconds: media.currentTimeSeconds,
          durationSeconds: media.durationSeconds,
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

        setSession((prev) => ({
          ...INITIAL_SESSION,
          autoplayNextEpisode: prev.autoplayNextEpisode,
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
          durationSeconds: Math.floor(media.durationSeconds ?? 0),
          error: null,
          compatibilityWarning: warningParts.length > 0 ? warningParts.join(' ') : null,
        }));

        // Best-effort: pré-configura SetNextAVTransportURI se for série com próximo episódio
        const nextEp = findNextCastEpisode(media);
        if (nextEp && media.contentId) {
          void getCinestreamAddonStreams(media.contentId, {
            season: nextEp.seasonNumber,
            episode: nextEp.episodeNumber,
          })
            .then((streamsRes) => {
              const bestNext = selectBestTvStream(streamsRes.playableSources ?? []);
              if (!bestNext) return;
              return setNextDlnaUriViaApi({
                deviceId: castRes.deviceId,
                streamUrl: bestNext.url,
                title: `${media.title} · Temporada ${nextEp.seasonNumber} · Episódio ${nextEp.episodeNumber}: ${nextEp.name}`,
                mimeType: inferStreamMimeType(bestNext.url, bestNext.format),
              });
            })
            .catch(() => {});
        }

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
    setSession((prev) => ({ ...prev, status: 'connected', playbackState: 'PLAYING', error: null }));
    try {
      await controlDlnaDeviceViaApi({ deviceId: current.device.id, action: 'PLAY' });
    } catch (err) {
      setSession((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Falha ao retomar reprodução na TV.',
      }));
    }
  }, []);

  const pause = useCallback(async () => {
    const current = sessionRef.current;
    if (!current.device || !current.protocol) return;
    if (current.protocol === 'google_cast') {
      googleAdapterRef.current?.pause();
      setSession((prev) => ({ ...prev, playbackState: 'PAUSED' }));
      syncProgressNow(current);
      return;
    }
    setSession((prev) => ({ ...prev, status: 'connected', playbackState: 'PAUSED', error: null }));
    syncProgressNow(current);
    try {
      await controlDlnaDeviceViaApi({ deviceId: current.device.id, action: 'PAUSE' });
    } catch (err) {
      setSession((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Falha ao pausar reprodução na TV.',
      }));
    }
  }, [syncProgressNow]);

  const seek = useCallback(
    async (positionSeconds: number) => {
      const current = sessionRef.current;
      const target = Math.max(0, Math.floor(positionSeconds));
      if (!current.device || !current.protocol) return;
      if (current.protocol === 'google_cast') {
        googleAdapterRef.current?.seek(target);
        setSession((prev) => ({ ...prev, positionSeconds: target }));
        syncProgressNow({ ...current, positionSeconds: target });
        return;
      }
      setSession((prev) => ({ ...prev, status: 'connected', positionSeconds: target, error: null }));
      syncProgressNow({ ...current, positionSeconds: target });
      try {
        await controlDlnaDeviceViaApi({
          deviceId: current.device.id,
          action: 'SEEK',
          positionSeconds: target,
        });
      } catch (err) {
        setSession((prev) => ({
          ...prev,
          error: err instanceof Error ? err.message : 'Falha ao avançar/retroceder na TV.',
        }));
      }
    },
    [syncProgressNow],
  );

  const playEpisode = useCallback(
    async (seasonNumber: number, episodeNumber: number): Promise<boolean> => {
      const current = sessionRef.current;
      const media = current.media;
      if (current.status !== 'connected' || !media?.contentId) return false;

      const targetSeason = media.seasons?.find((s) => s.seasonNumber === seasonNumber);
      const targetEp = targetSeason?.episodes.find((ep) => ep.episodeNumber === episodeNumber);
      const episodeTitle = targetEp
        ? `Temporada ${seasonNumber} · Episódio ${episodeNumber}: ${targetEp.name}`
        : `Temporada ${seasonNumber} · Episódio ${episodeNumber}`;

      setSession((prev) => ({ ...prev, loadingEpisode: true, error: null }));
      try {
        const streamsRes = await getCinestreamAddonStreams(media.contentId, {
          season: seasonNumber,
          episode: episodeNumber,
        });
        const bestSource = selectBestTvStream(streamsRes.playableSources ?? []);
        if (!bestSource) {
          setSession((prev) => ({
            ...prev,
            loadingEpisode: false,
            error: `Nenhuma fonte direta compatível encontrada para T${seasonNumber}E${episodeNumber}.`,
          }));
          return false;
        }

        const nextMedia: CastMediaPayload = {
          ...media,
          streamUrl: bestSource.url,
          format: bestSource.format,
          subtitle: episodeTitle,
          subtitleUrl: streamsRes.subtitles?.[0]?.url ?? undefined,
          seasonNumber,
          episodeNumber,
          currentTimeSeconds: 0,
          durationSeconds: 0,
        };
        const ok = await loadMediaOnActiveSession(nextMedia);
        setSession((prev) => ({ ...prev, loadingEpisode: false }));
        return ok;
      } catch (err) {
        setSession((prev) => ({
          ...prev,
          loadingEpisode: false,
          error:
            err instanceof Error
              ? err.message
              : `Falha ao carregar T${seasonNumber}E${episodeNumber} para a TV.`,
        }));
        return false;
      }
    },
    [loadMediaOnActiveSession],
  );

  const playNextEpisode = useCallback(async (): Promise<boolean> => {
    const nextEp = findNextCastEpisode(sessionRef.current.media);
    if (!nextEp) return false;
    return playEpisode(nextEp.seasonNumber, nextEp.episodeNumber);
  }, [playEpisode]);

  useEffect(() => {
    playNextEpisodeRef.current = playNextEpisode;
  }, [playNextEpisode]);

  const setAutoplayNextEpisode = useCallback((enabled: boolean) => {
    setSession((prev) => ({ ...prev, autoplayNextEpisode: enabled }));
  }, []);

  const disconnect = useCallback(
    async (stopPlaybackOnTv = false) => {
      const current = sessionRef.current;
      syncProgressNow(current);
      if (current.protocol === 'google_cast') {
        googleAdapterRef.current?.stop(stopPlaybackOnTv);
      } else if (current.protocol === 'dlna' && current.device?.id && stopPlaybackOnTv) {
        await controlDlnaDeviceViaApi({
          deviceId: current.device.id,
          action: 'STOP',
        }).catch(() => {});
      }
      setSession((prev) => ({
        ...INITIAL_SESSION,
        autoplayNextEpisode: prev.autoplayNextEpisode,
      }));
    },
    [syncProgressNow],
  );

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
    ms.setActionHandler(
      'nexttrack',
      findNextCastEpisode(session.media) ? () => void playNextEpisode() : null,
    );
    ms.setActionHandler('stop', () => void disconnect(true));

    return () => {
      ms.setActionHandler('play', null);
      ms.setActionHandler('pause', null);
      ms.setActionHandler('seekbackward', null);
      ms.setActionHandler('seekforward', null);
      ms.setActionHandler('nexttrack', null);
      ms.setActionHandler('stop', null);
    };
  }, [
    session.status,
    session.media,
    session.device?.friendlyName,
    session.playbackState,
    play,
    pause,
    seek,
    playNextEpisode,
    disconnect,
  ]);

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
      playNextEpisode,
      playEpisode,
      setAutoplayNextEpisode,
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
      playNextEpisode,
      playEpisode,
      setAutoplayNextEpisode,
      disconnect,
      clearError,
    ],
  );

  return <ClaquetCastContext.Provider value={value}>{children}</ClaquetCastContext.Provider>;
}

export function useClaquetCast(): ClaquetCastContextValue {
  return useContext(ClaquetCastContext) ?? FALLBACK_CONTEXT;
}
