'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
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
  Wifi,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { CinestreamFormat } from '@/lib/cinestream-api';
import {
  buildAndroidDlnaIntentUrl,
  buildVlcUrl,
  castToDlnaDevice,
  controlDlnaDevice,
  detectClientPlatform,
  discoverDlnaDevices,
  downloadM3uPlaylist,
  inferStreamMimeType,
  type DlnaDevice,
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
  currentTimeSeconds = 0,
  videoElement,
  onCastStarted,
}: CineStreamDlnaModalProps) {
  const platform = useMemo(() => detectClientPlatform(), []);
  const mimeType = useMemo(() => inferStreamMimeType(streamUrl, format), [streamUrl, format]);

  const [scanning, setScanning] = useState(false);
  const [scanMode, setScanMode] = useState<'lan' | 'cloud' | null>(null);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [devices, setDevices] = useState<DlnaDevice[]>([]);
  const [castingDeviceId, setCastingDeviceId] = useState<string | null>(null);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [errorFeedback, setErrorFeedback] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'video' | 'sub' | null>(null);

  const handleScanDevices = useCallback(async () => {
    setScanning(true);
    setErrorFeedback(null);
    try {
      const res = await discoverDlnaDevices();
      setScanMode(res.mode);
      setDevices(res.devices ?? []);
      setScanMessage(res.message ?? null);
    } catch (err) {
      setErrorFeedback(
        err instanceof Error ? err.message : 'Não foi possível buscar TVs DLNA na rede.',
      );
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void handleScanDevices();
  }, [open, handleScanDevices]);

  const handleNativeBrowserCast = async () => {
    setErrorFeedback(null);
    setStatusFeedback(null);
    const vid = videoElement as VideoWithRemote | null | undefined;
    if (!vid) {
      setErrorFeedback('Inicie ou selecione uma fonte de vídeo direta para transmitir pelo navegador.');
      return;
    }

    try {
      if (vid.remote && typeof vid.remote.prompt === 'function') {
        await vid.remote.prompt();
        onCastStarted?.();
        setStatusFeedback('Solicitação de transmissão enviada para a TV pelo navegador.');
        return;
      }
      if (typeof vid.webkitShowPlaybackTargetPicker === 'function') {
        vid.webkitShowPlaybackTargetPicker();
        onCastStarted?.();
        setStatusFeedback('Seletor AirPlay / TV aberto.');
        return;
      }
      setErrorFeedback(
        'Este navegador não expõe Remote Playback API direta aqui. Use o menu Transmitir do Chrome/Edge ou as opções DLNA para Mobile/PC abaixo.',
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotFoundError') {
        setErrorFeedback('Nenhuma TV ou Chromecast disponível foi encontrado pelo navegador.');
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setErrorFeedback('Não foi possível abrir o seletor de transmissão do navegador.');
    }
  };

  const handleCastToLanDevice = async (device: DlnaDevice) => {
    setCastingDeviceId(device.id);
    setErrorFeedback(null);
    setStatusFeedback(null);
    try {
      const res = await castToDlnaDevice({
        deviceId: device.id,
        streamUrl,
        title,
        mimeType,
        subtitleUrl,
      });
      setActiveDeviceId(res.deviceId);
      setStatusFeedback(`Transmitindo "${title}" para ${res.deviceName}.`);
      onCastStarted?.();
    } catch (err) {
      setErrorFeedback(
        err instanceof Error ? err.message : 'Falha ao enviar mídia para a TV DLNA.',
      );
    } finally {
      setCastingDeviceId(null);
    }
  };

  const handleControlLanDevice = async (action: 'PLAY' | 'PAUSE' | 'STOP' | 'SEEK') => {
    if (!activeDeviceId) return;
    setErrorFeedback(null);
    try {
      await controlDlnaDevice({
        deviceId: activeDeviceId,
        action,
        positionSeconds: action === 'SEEK' ? currentTimeSeconds : undefined,
      });
      if (action === 'STOP') {
        setActiveDeviceId(null);
        setStatusFeedback('Transmissão DLNA encerrada.');
      } else if (action === 'SEEK') {
        setStatusFeedback('Posição atual sincronizada na TV.');
      }
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'Erro ao controlar a TV DLNA.');
    }
  };

  const handleCopyUrl = async (value: string, kind: 'video' | 'sub') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(kind);
      setTimeout(() => setCopiedKey((prev) => (prev === kind ? null : prev)), 2000);
    } catch {
      setErrorFeedback('Não foi possível copiar o link para a área de transferência.');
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

  const mobileSection = (
    <div className="space-y-2.5 rounded-[10px] border border-white/10 bg-white/[0.03] p-3.5">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-200">
        <Smartphone className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
        Mobile DLNA (Android & iOS)
      </div>
      <p className="text-xs text-slate-400">
        No celular, envie o stream direto para seu app DLNA/UPnP instalado (Smart TV, Roku, Fire TV, LG, Samsung, Xbox):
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
      title="Transmitir para TV (DLNA)"
      description={`${title} · Fonte ${format}`}
      maxWidthClass="max-w-2xl"
      variant="sheet"
    >
      <div className="space-y-4">
        {statusFeedback ? (
          <div className="rounded-[8px] border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            {statusFeedback}
          </div>
        ) : null}

        {errorFeedback ? (
          <div className="rounded-[8px] border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            {errorFeedback}
          </div>
        ) : null}

        {/* Transmissão nativa do navegador + Descoberta DLNA UPnP na rede local */}
        <div className="space-y-2.5 rounded-[10px] border border-white/10 bg-white/[0.03] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-200">
              <Tv className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              TVs na Rede Local (DLNA / UPnP & Navegador)
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                className="px-2.5 py-1.5 text-xs"
                onClick={() => void handleNativeBrowserCast()}
              >
                <Cast className="h-3.5 w-3.5" aria-hidden="true" />
                Transmitir pelo navegador
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="px-2.5 py-1.5 text-xs"
                onClick={() => void handleScanDevices()}
                disabled={scanning}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {scanning ? 'Buscando...' : 'Buscar TVs DLNA'}
              </Button>
            </div>
          </div>

          {scanMode === 'cloud' && scanMessage ? (
            <div className="flex items-start gap-2 rounded-[8px] border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-100">
              <Wifi className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-300" aria-hidden="true" />
              <span>{scanMessage}</span>
            </div>
          ) : null}

          {devices.length > 0 ? (
            <div className="space-y-2">
              {devices.map((device) => {
                const isActive = activeDeviceId === device.id;
                const isCasting = castingDeviceId === device.id;
                return (
                  <div
                    key={device.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-white/10 bg-[#0d1527] px-3 py-2.5"
                  >
                    <div>
                      <p className="text-xs font-semibold text-white">{device.friendlyName}</p>
                      <p className="text-[11px] text-slate-400">
                        {[device.manufacturer, device.modelName, device.host]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {isActive ? (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            className="px-2 py-1 text-xs"
                            onClick={() => void handleControlLanDevice('PLAY')}
                            aria-label="Reproduzir na TV"
                          >
                            <Play className="h-3 w-3" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            className="px-2 py-1 text-xs"
                            onClick={() => void handleControlLanDevice('PAUSE')}
                            aria-label="Pausar na TV"
                          >
                            <Pause className="h-3 w-3" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            className="px-2 py-1 text-xs"
                            onClick={() => void handleControlLanDevice('STOP')}
                            aria-label="Parar na TV"
                          >
                            <Square className="h-3 w-3" aria-hidden="true" />
                          </Button>
                          {currentTimeSeconds > 5 ? (
                            <Button
                              type="button"
                              variant="secondary"
                              className="px-2.5 py-1 text-[11px]"
                              onClick={() => void handleControlLanDevice('SEEK')}
                            >
                              Ir para tempo atual
                            </Button>
                          ) : null}
                        </>
                      ) : (
                        <Button
                          type="button"
                          variant="primary"
                          className="px-3 py-1.5 text-xs"
                          onClick={() => void handleCastToLanDevice(device)}
                          disabled={isCasting}
                        >
                          {isCasting ? 'Enviando...' : 'Transmitir'}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : !scanning && scanMode === 'lan' ? (
            <p className="text-xs text-slate-400">
              Nenhuma Smart TV DLNA encontrada nesta busca. Verifique se TV e servidor estão na mesma Wi-Fi ou use as opções Mobile / PC abaixo.
            </p>
          ) : null}
        </div>

        {/* Prioriza a plataforma detectada mantendo PC e Mobile sempre disponíveis */}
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
