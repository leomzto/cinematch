import { apiRequest } from './api';
import type { CinestreamFormat } from './cinestream-api';

export interface DlnaDevice {
  id: string;
  friendlyName: string;
  manufacturer: string | null;
  modelName: string | null;
  host: string;
}

export interface DlnaDiscoveryResponse {
  mode: 'lan' | 'cloud';
  lanDiscoveryAvailable: boolean;
  devices: DlnaDevice[];
  message?: string;
}

export type DlnaControlAction = 'PLAY' | 'PAUSE' | 'STOP' | 'SEEK';
export type ClientPlatform = 'android' | 'ios' | 'desktop';

export async function discoverDlnaDevices(): Promise<DlnaDiscoveryResponse> {
  return apiRequest<DlnaDiscoveryResponse>('/cinestream/dlna/devices');
}

export async function castToDlnaDevice(params: {
  deviceId: string;
  streamUrl: string;
  title: string;
  mimeType?: string;
  subtitleUrl?: string;
}): Promise<{ ok: true; deviceId: string; deviceName: string; state: 'PLAYING' }> {
  return apiRequest<{ ok: true; deviceId: string; deviceName: string; state: 'PLAYING' }>(
    '/cinestream/dlna/cast',
    {
      method: 'POST',
      body: {
        deviceId: params.deviceId,
        streamUrl: params.streamUrl,
        title: params.title,
        mimeType: params.mimeType,
        ...(params.subtitleUrl ? { subtitleUrl: params.subtitleUrl } : {}),
      },
    },
  );
}

export async function controlDlnaDevice(params: {
  deviceId: string;
  action: DlnaControlAction;
  positionSeconds?: number;
}): Promise<{ ok: true; deviceId: string; action: DlnaControlAction }> {
  return apiRequest<{ ok: true; deviceId: string; action: DlnaControlAction }>(
    '/cinestream/dlna/control',
    {
      method: 'POST',
      body: {
        deviceId: params.deviceId,
        action: params.action,
        ...(params.positionSeconds !== undefined
          ? { positionSeconds: Math.round(params.positionSeconds) }
          : {}),
      },
    },
  );
}

export function detectClientPlatform(userAgent?: string): ClientPlatform {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  return 'desktop';
}

export function inferStreamMimeType(url: string, format?: CinestreamFormat | string): string {
  const normalizedFormat = (format ?? '').toUpperCase();
  if (normalizedFormat === 'HLS' || /\.m3u8(\?|$)/i.test(url)) {
    return 'application/vnd.apple.mpegurl';
  }
  if (normalizedFormat === 'DASH' || /\.mpd(\?|$)/i.test(url)) {
    return 'application/dash+xml';
  }
  return 'video/mp4';
}

export function buildAndroidDlnaIntentUrl(params: {
  streamUrl: string;
  title: string;
  mimeType?: string;
  packageName?: string;
  subtitleUrl?: string;
}): string {
  const trimmed = params.streamUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return '';
  }
  let scheme = 'https';
  let hostAndPath = trimmed;
  try {
    const parsed = new URL(trimmed);
    scheme = parsed.protocol.replace(':', '');
    hostAndPath = `${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    hostAndPath = trimmed.replace(/^https?:\/\//i, '');
  }

  const mime = params.mimeType || inferStreamMimeType(params.streamUrl);
  const parts = [
    `intent://${hostAndPath}#Intent`,
    `scheme=${scheme}`,
    'action=android.intent.action.VIEW',
    `type=${mime}`,
    `S.title=${encodeURIComponent(params.title)}`,
  ];

  if (params.subtitleUrl) {
    parts.push(`S.subtitles_location=${encodeURIComponent(params.subtitleUrl)}`);
  }
  if (params.packageName) {
    parts.push(`package=${params.packageName}`);
  }
  parts.push('end');
  return parts.join(';');
}

export function buildVlcUrl(streamUrl: string): string {
  const trimmed = streamUrl.trim();
  if (!trimmed) return 'vlc://';
  if (/^vlc:\/\//i.test(trimmed)) return trimmed;
  if (!/^https?:\/\//i.test(trimmed)) return 'vlc://';
  return `vlc://${trimmed}`;
}

export function buildM3uPlaylist(params: { title: string; streamUrl: string }): string {
  const cleanTitle = params.title.replace(/[\r\n]+/g, ' ').trim() || 'Claquet TV+ Stream';
  return `#EXTM3U\n#EXTINF:-1,${cleanTitle}\n${params.streamUrl.trim()}\n`;
}

export function downloadM3uPlaylist(params: { title: string; streamUrl: string }): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const content = buildM3uPlaylist(params);
  const blob = new Blob([content], { type: 'audio/x-mpegurl;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  const slug =
    params.title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'claquet-tv-stream';

  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = `${slug}.m3u`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
}
