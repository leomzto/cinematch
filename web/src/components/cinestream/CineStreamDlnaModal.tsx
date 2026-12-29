'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Cast,
  ExternalLink,
  Pause,
  Play,
  RefreshCw,
  Smartphone,
  Square,
  Tv,
  Unplug,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useClaquetCast } from '@/context/ClaquetCastContext';
import type { CinestreamFormat } from '@/lib/cinestream-api';
import { isNativeCapacitorDlnaAvailable } from '@/lib/claquet-cast/dlna-adapter';
import type { CastDevice, CastMediaPayload, CastSeasonItem } from '@/lib/claquet-cast/types';
import {
  buildAndroidDlnaIntentUrl,
  buildVlcUrl,
  detectClientPlatform,
  inferStreamMimeType,
} from '@/lib/dlna-cast';

export interface CineStreamDlnaModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  streamUrl: string;
  format: CinestreamFormat;
  subtitleUrl?: string;
  posterUrl?: string;
  currentTimeSeconds?: number;
  durationSeconds?: number;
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
  videoElement?: HTMLVideoElement | null;
  onCastStarted?: () => void;
}

export function CineStreamDlnaModal({
  open,
  onClose,
  title,
  streamUrl,
  format,
  subtitleUrl,
  posterUrl,
  currentTimeSeconds = 0,
  durationSeconds = 0,
  castMeta,
  videoElement: _videoElement,
  onCastStarted,
}: CineStreamDlnaModalProps) {
  const platform = useMemo(() => detectClientPlatform(), []);
  const mimeType = useMemo(() => inferStreamMimeType(streamUrl, format), [streamUrl, format]);
  const [nativeDlnaAvailable, setNativeDlnaAvailable] = useState<boolean>(() =>
    isNativeCapacitorDlnaAvailable(),
  );

  const {
    session,
    dlnaScan,
    googleCastSdkReady,
    scanDlnaDevices,
    connectAndCastGoogleCast,
    castToDlnaDevice,
    loadMediaOnActiveSession,
    play,
    pause,
    disconnect,
    clearError,
  } = useClaquetCast();

  const [localStatus, setLocalStatus] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const mediaPayload: CastMediaPayload = useMemo(
    () => ({
      title,
      streamUrl,
      format,
      subtitleUrl,
      posterUrl: posterUrl ?? castMeta?.posterUrl,
      currentTimeSeconds,
      durationSeconds,
      contentId: castMeta?.contentId,
      mediaType: castMeta?.mediaType,
      posterPath: castMeta?.posterPath,
      backdropPath: castMeta?.backdropPath,
      seasonNumber: castMeta?.seasonNumber,
      episodeNumber: castMeta?.episodeNumber,
      seasons: castMeta?.seasons,
    }),
    [title, streamUrl, format, subtitleUrl, posterUrl, currentTimeSeconds, durationSeconds, castMeta],
  );

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    setLocalStatus(null);
    clearError();
    const hasNative = isNativeCapacitorDlnaAvailable();
    setNativeDlnaAvailable(hasNative);
    if (hasNative) {
      void scanDlnaDevices();
    }
  }, [open, clearError, scanDlnaDevices]);

  const handleDlnaCastClick = async (device: CastDevice) => {
    setLocalError(null);
    setLocalStatus(null);
    const ok = await castToDlnaDevice(device, mediaPayload);
    if (ok) {
      setLocalStatus(`Transmitindo "${title}" para ${device.friendlyName} (DLNA).`);
      onCastStarted?.();
    }
  };

  const handleGoogleCastClick = async () => {
    setLocalError(null);
    setLocalStatus(null);
    const ok =
      session.status === 'connected' && session.protocol === 'google_cast'
        ? await loadMediaOnActiveSession(mediaPayload)
        : await connectAndCastGoogleCast(mediaPayload);
    if (ok) {
      setLocalStatus(`Transmitindo "${title}" via Google Cast.`);
      onCastStarted?.();
    }
  };

  const androidGenericIntent = buildAndroidDlnaIntentUrl({
    streamUrl,
    title,
    mimeType,
    subtitleUrl,
  });
  const vlcAndroidIntent = buildAndroidDlnaIntentUrl({
    streamUrl,
    title,
    mimeType,
    subtitleUrl,
    packageName: 'org.videolan.vlc',
  });
  const vlcUrl = buildVlcUrl(streamUrl);

  const [confirmStopArmed, setConfirmStopArmed] = useState(false);
  const combinedError = localError || session.error;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Transmitir para TV (Claquet Cast)"
      description={`${title} · Fonte ${format}`}
      maxWidthClass="max-w-2xl"
      variant="sheet"
    >
      <div className="space-y-4">
        {session.status === 'connected' && session.device ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5">
            <div className="text-xs">
              <p className="font-bold text-emerald-200">
                Conectado a {session.device.friendlyName} (
                {session.protocol === 'google_cast' ? 'Google Cast' : 'DLNA'})
              </p>
              <p className="text-[11px] text-emerald-300/80">
                A reprodução continua na TV mesmo se você sair desta tela ou bloquear o celular.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="secondary"
                className="touch-manipulation px-2 py-1 text-xs"
                onClick={() => void (session.playbackState === 'PLAYING' ? pause() : play())}
                aria-label={session.playbackState === 'PLAYING' ? 'Pausar TV' : 'Reproduzir TV'}
              >
                {session.playbackState === 'PLAYING' ? (
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className={`touch-manipulation px-2 py-1 text-xs ${
                  confirmStopArmed ? 'border-red-500/70 bg-red-600/30 text-red-100' : ''
                }`}
                onClick={() => {
                  if (!confirmStopArmed) {
                    setConfirmStopArmed(true);
                    window.setTimeout(() => setConfirmStopArmed(false), 3000);
                    return;
                  }
                  setConfirmStopArmed(false);
                  void disconnect(true);
                }}
                aria-label={confirmStopArmed ? 'Confirmar parar TV' : 'Parar TV'}
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                {confirmStopArmed ? <span className="ml-1">Confirmar?</span> : null}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="touch-manipulation px-2.5 py-1 text-xs"
                onClick={() => void disconnect(false)}
              >
                <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
                Desconectar
              </Button>
            </div>
          </div>
        ) : null}

        {localStatus ? (
          <div className="rounded-[8px] border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            {localStatus}
          </div>
        ) : null}

        {session.compatibilityWarning ? (
          <div className="flex items-start gap-2 rounded-[8px] border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{session.compatibilityWarning}</span>
          </div>
        ) : null}

        {combinedError ? (
          <div className="rounded-[8px] border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            {combinedError}
          </div>
        ) : null}

        {/* 1ª opção no app Android: Smart TVs na Rede Local (DLNA Nativo) */}
        {nativeDlnaAvailable ? (
          <div className="space-y-2.5 rounded-[10px] border border-[#0064FF]/40 bg-[#0064FF]/[0.07] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-100">
                <Tv className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                Smart TVs na Rede Local (DLNA Nativo)
              </div>
              <Button
                type="button"
                variant="secondary"
                className="touch-manipulation px-2.5 py-1.5 text-xs"
                onClick={() => void scanDlnaDevices()}
                disabled={dlnaScan.scanning}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${dlnaScan.scanning ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {dlnaScan.scanning ? 'Buscando...' : 'Buscar TVs DLNA'}
              </Button>
            </div>

            {dlnaScan.devices.length > 0 ? (
              <div className="space-y-2">
                {dlnaScan.devices.map((device) => {
                  const isActive =
                    session.status === 'connected' &&
                    session.protocol === 'dlna' &&
                    session.device?.id === device.id;
                  return (
                    <div
                      key={device.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-white/10 bg-[#0d1527] px-3 py-2.5"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-xs font-semibold text-white">{device.friendlyName}</p>
                          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-300">
                            DLNA
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {[device.manufacturer, device.modelName, device.host]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="primary"
                        className="touch-manipulation px-3 py-1.5 text-xs"
                        onClick={() => void handleDlnaCastClick(device)}
                        disabled={session.status === 'connecting'}
                      >
                        {isActive ? 'Reenviar título' : 'Transmitir'}
                      </Button>
                    </div>
                  );
                })}
              </div>
            ) : !dlnaScan.scanning ? (
              <p className="text-xs text-slate-300">
                Nenhuma Smart TV DLNA encontrada na Wi-Fi atual. Certifique-se de estar na mesma rede da TV e toque em Buscar TVs DLNA.
              </p>
            ) : null}
          </div>
        ) : null}

        {/* Google Cast (Chromecast / Android TV / Google TV) */}
        <div className="space-y-2.5 rounded-[10px] border border-white/10 bg-white/[0.03] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-200">
              <Cast className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              Google Cast (Chromecast / Google TV / Android TV)
            </div>
            <Button
              type="button"
              variant="primary"
              className="touch-manipulation px-3 py-1.5 text-xs"
              onClick={() => void handleGoogleCastClick()}
              disabled={session.status === 'connecting'}
            >
              <Cast className="h-3.5 w-3.5" aria-hidden="true" />
              {session.protocol === 'google_cast' && session.status === 'connected'
                ? 'Enviar este título para TV'
                : 'Selecionar TV (Google Cast)'}
            </Button>
          </div>
          <p className="text-xs text-slate-400">
            {googleCastSdkReady
              ? 'Google Cast SDK carregado. A TV reproduz o stream de forma independente pela rede.'
              : 'Compatível com Google Chrome, Edge e Android com suporte Google Cast na mesma Wi-Fi.'}
          </p>
        </div>

        {/* Mobile DLNA (Android & iOS) */}
        <div className="space-y-2.5 rounded-[10px] border border-white/10 bg-white/[0.03] p-3.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-200">
            <Smartphone className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
            Mobile DLNA (Android & iOS)
          </div>
          <p className="text-xs text-slate-400">
            A TV busca o fluxo diretamente pela URL enviada, permitindo minimizar ou bloquear o celular durante a reprodução:
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <a
              href={androidGenericIntent}
              className="inline-flex touch-manipulation items-center justify-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[var(--primary-hover)]"
            >
              <Cast className="h-3.5 w-3.5" aria-hidden="true" />
              Abrir em app DLNA (Android)
            </a>
            <a
              href={platform === 'ios' ? vlcUrl : vlcAndroidIntent}
              className="inline-flex touch-manipulation items-center justify-center gap-1.5 rounded-[8px] border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              VLC Mobile
            </a>
          </div>
        </div>

        <div className="flex justify-end border-t border-white/10 pt-3">
          <Button type="button" variant="secondary" className="touch-manipulation px-3 py-1.5 text-xs" onClick={onClose}>
            Fechar
          </Button>
        </div>
      </div>
    </Modal>
  );
}
