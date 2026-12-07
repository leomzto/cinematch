'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Cast,
  Check,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Pause,
  Play,
  RefreshCw,
  Smartphone,
  Square,
  Tv,
  Unplug,
  Wifi,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useClaquetCast } from '@/context/ClaquetCastContext';
import type { CinestreamFormat } from '@/lib/cinestream-api';
import type { CastDevice, CastMediaPayload } from '@/lib/claquet-cast/types';
import {
  buildAndroidDlnaIntentUrl,
  buildVlcUrl,
  detectClientPlatform,
  downloadM3uPlaylist,
  inferStreamMimeType,
} from '@/lib/dlna-cast';

type VideoWithRemote = HTMLVideoElement & {
  remote?: {
    prompt?: () => Promise<void>;
    state?: string;
  };
  webkitShowPlaybackTargetPicker?: () => void;
};

export interface CineStreamDlnaModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  streamUrl: string;
  format: CinestreamFormat;
  subtitleUrl?: string;
  posterUrl?: string;
  currentTimeSeconds?: number;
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
  videoElement,
  onCastStarted,
}: CineStreamDlnaModalProps) {
  const platform = useMemo(() => detectClientPlatform(), []);
  const mimeType = useMemo(() => inferStreamMimeType(streamUrl, format), [streamUrl, format]);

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
  const [copiedKey, setCopiedKey] = useState<'video' | 'sub' | null>(null);

  const mediaPayload: CastMediaPayload = useMemo(
    () => ({
      title,
      streamUrl,
      format,
      subtitleUrl,
      posterUrl,
      currentTimeSeconds,
    }),
    [title, streamUrl, format, subtitleUrl, posterUrl, currentTimeSeconds],
  );

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    setLocalStatus(null);
    clearError();
    void scanDlnaDevices();
  }, [open, scanDlnaDevices, clearError]);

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

  const handleDlnaCastClick = async (device: CastDevice) => {
    setLocalError(null);
    setLocalStatus(null);
    const ok = await castToDlnaDevice(device, mediaPayload);
    if (ok) {
      setLocalStatus(`Transmitindo "${title}" para ${device.friendlyName} (DLNA).`);
      onCastStarted?.();
    }
  };

  const handleNativeBrowserCast = async () => {
    setLocalError(null);
    setLocalStatus(null);
    const vid = videoElement as VideoWithRemote | null | undefined;
    if (!vid) {
      setLocalError('Selecione uma fonte de vídeo direta para transmitir pelo navegador.');
      return;
    }

    try {
      if (vid.remote && typeof vid.remote.prompt === 'function') {
        await vid.remote.prompt();
        onCastStarted?.();
        setLocalStatus('Seletor de transmissão do navegador aberto.');
        return;
      }
      if (typeof vid.webkitShowPlaybackTargetPicker === 'function') {
        vid.webkitShowPlaybackTargetPicker();
        onCastStarted?.();
        setLocalStatus('Seletor AirPlay / TV aberto.');
        return;
      }
      setLocalError(
        'Este navegador não oferece seletor nativo aqui. Utilize Google Cast, DLNA ou os apps Mobile/PC abaixo.',
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotFoundError') {
        setLocalError('Nenhuma TV encontrada pelo seletor nativo do navegador.');
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setLocalError('Não foi possível abrir o seletor de transmissão do navegador.');
    }
  };

  const handleCopyUrl = async (value: string, kind: 'video' | 'sub') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(kind);
      setTimeout(() => setCopiedKey((prev) => (prev === kind ? null : prev)), 2000);
    } catch {
      setLocalError('Não foi possível copiar o link para a área de transferência.');
    }
  };

  const androidGenericIntent = buildAndroidDlnaIntentUrl({
    streamUrl,
    title,
    mimeType,
    subtitleUrl,
  });
  const webVideoCasterIntent = buildAndroidDlnaIntentUrl({
    streamUrl,
    title,
    mimeType,
    subtitleUrl,
    packageName: 'com.instantbits.cast.webvideo',
  });
  const bubbleUpnpIntent = buildAndroidDlnaIntentUrl({
    streamUrl,
    title,
    mimeType,
    subtitleUrl,
    packageName: 'com.bubblesoft.android.bubbleupnp',
  });
  const vlcAndroidIntent = buildAndroidDlnaIntentUrl({
    streamUrl,
    title,
    mimeType,
    subtitleUrl,
    packageName: 'org.videolan.vlc',
  });
  const vlcUrl = buildVlcUrl(streamUrl);

  const combinedError = localError || session.error;

  const mobileSection = (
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
          className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[var(--primary-hover)]"
        >
          <Cast className="h-3.5 w-3.5" aria-hidden="true" />
          Abrir em app DLNA (Android)
        </a>
        <a
          href={webVideoCasterIntent}
          className="inline-flex items-center justify-center gap-1.5 rounded-[8px] border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10"
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          Web Video Caster (DLNA)
        </a>
        <a
          href={bubbleUpnpIntent}
          className="inline-flex items-center justify-center gap-1.5 rounded-[8px] border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10"
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          BubbleUPnP (DLNA)
        </a>
        <a
          href={platform === 'ios' ? vlcUrl : vlcAndroidIntent}
          className="inline-flex items-center justify-center gap-1.5 rounded-[8px] border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10"
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          VLC Mobile
        </a>
      </div>
    </div>
  );

  const pcSection = (
    <div className="space-y-2.5 rounded-[10px] border border-white/10 bg-white/[0.03] p-3.5">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-200">
        <Laptop className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
        PC (VLC / Windows / Linux / macOS)
      </div>
      <p className="text-xs text-slate-400">
        Baixe a playlist <code className="text-slate-200">.m3u</code> e abra no VLC (<strong className="text-slate-200">Reprodução → Renderizador</strong>) ou no Windows (<strong className="text-slate-200">Transmitir para Dispositivo</strong>):
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="primary"
          className="px-3 py-2 text-xs"
          onClick={() => downloadM3uPlaylist({ title, streamUrl })}
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Baixar playlist .m3u (DLNA / VLC)
        </Button>
        <a
          href={vlcUrl}
          className="inline-flex items-center gap-1.5 rounded-[8px] border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10"
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          Abrir no VLC
        </a>
      </div>
    </div>
  );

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
                className="px-2 py-1 text-xs"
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
                className="px-2 py-1 text-xs"
                onClick={() => void disconnect(true)}
                aria-label="Parar TV"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="px-2.5 py-1 text-xs"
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

        {/* Google Cast (Chromecast / Android TV / Google TV) + Seletor nativo */}
        <div className="space-y-2.5 rounded-[10px] border border-white/10 bg-white/[0.03] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-200">
              <Cast className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              Google Cast (Chromecast / Google TV / Android TV)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="primary"
                className="px-3 py-1.5 text-xs"
                onClick={() => void handleGoogleCastClick()}
                disabled={session.status === 'connecting'}
              >
                <Cast className="h-3.5 w-3.5" aria-hidden="true" />
                {session.protocol === 'google_cast' && session.status === 'connected'
                  ? 'Enviar este título para TV'
                  : 'Selecionar TV (Google Cast)'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="px-2.5 py-1.5 text-xs"
                onClick={() => void handleNativeBrowserCast()}
              >
                Transmitir pelo navegador
              </Button>
            </div>
          </div>
          <p className="text-xs text-slate-400">
            {googleCastSdkReady
              ? 'Google Cast SDK carregado. A TV reproduz o stream de forma independente pela rede.'
              : 'Compatível com Google Chrome, Edge e Android com suporte Google Cast na mesma Wi-Fi.'}
          </p>
        </div>

        {/* Rede local DLNA / UPnP (MediaRenderer + AVTransport) */}
        <div className="space-y-2.5 rounded-[10px] border border-white/10 bg-white/[0.03] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-200">
              <Tv className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              Smart TVs na Rede Local (DLNA / UPnP)
            </div>
            <Button
              type="button"
              variant="secondary"
              className="px-2.5 py-1.5 text-xs"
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

          {dlnaScan.mode === 'cloud' && dlnaScan.message ? (
            <div className="flex items-start gap-2 rounded-[8px] border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-100">
              <Wifi className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-300" aria-hidden="true" />
              <span>{dlnaScan.message}</span>
            </div>
          ) : null}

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
                        {device.supportsHls ? (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300">
                            HLS
                          </span>
                        ) : null}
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
                      className="px-3 py-1.5 text-xs"
                      onClick={() => void handleDlnaCastClick(device)}
                      disabled={session.status === 'connecting'}
                    >
                      {isActive ? 'Reenviar título' : 'Transmitir'}
                    </Button>
                  </div>
                );
              })}
            </div>
          ) : !dlnaScan.scanning && dlnaScan.mode === 'lan' ? (
            <p className="text-xs text-slate-400">
              Nenhuma Smart TV DLNA encontrada na Wi-Fi atual. Utilize Google Cast acima ou as opções Mobile / PC abaixo.
            </p>
          ) : null}
        </div>

        {/* Prioriza plataforma atual mantendo Mobile e PC sempre visíveis */}
        {platform === 'desktop' ? (
          <>
            {pcSection}
            {mobileSection}
          </>
        ) : (
          <>
            {mobileSection}
            {pcSection}
          </>
        )}

        {/* Links diretos para cópia rápida */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              className="px-3 py-1.5 text-xs"
              onClick={() => void handleCopyUrl(streamUrl, 'video')}
            >
              {copiedKey === 'video' ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copiedKey === 'video' ? 'Link copiado!' : 'Copiar link do vídeo'}
            </Button>
            {subtitleUrl ? (
              <Button
                type="button"
                variant="secondary"
                className="px-3 py-1.5 text-xs"
                onClick={() => void handleCopyUrl(subtitleUrl, 'sub')}
              >
                {copiedKey === 'sub' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copiedKey === 'sub' ? 'Legenda copiada!' : 'Copiar link da legenda'}
              </Button>
            ) : null}
          </div>
          <Button type="button" variant="secondary" className="px-3 py-1.5 text-xs" onClick={onClose}>
            Fechar
          </Button>
        </div>
      </div>
    </Modal>
  );
}
