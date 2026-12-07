import { apiRequest } from '../api';
import type { CinestreamFormat } from '../cinestream-api';
import type {
  CastDevice,
  CastMediaPayload,
  CastPlaybackState,
  CastPreparedMedia,
} from './types';

export interface DlnaDiscoveryApiResponse {
  mode: 'lan' | 'cloud';
  lanDiscoveryAvailable: boolean;
  devices: Array<{
    id: string;
    friendlyName: string;
    manufacturer: string | null;
    modelName: string | null;
    host: string;
    supportedProtocols?: string[];
    supportsHls?: boolean;
    supportsMp4?: boolean;
    supportsMkv?: boolean;
  }>;
  message?: string;
}

export interface DlnaStatusApiResponse {
  deviceId: string;
  deviceName: string;
  transportState: string;
  playbackState: CastPlaybackState;
  positionSeconds: number;
  durationSeconds: number;
  trackUri: string | null;
}

export async function discoverDlnaDevicesViaApi(): Promise<{
  mode: 'lan' | 'cloud';
  lanDiscoveryAvailable: boolean;
  devices: CastDevice[];
  message?: string;
}> {
  const res = await apiRequest<DlnaDiscoveryApiResponse>('/cinestream/dlna/devices');
  return {
    mode: res.mode,
    lanDiscoveryAvailable: res.lanDiscoveryAvailable,
    message: res.message,
    devices: (res.devices ?? []).map((dev) => ({
      id: dev.id,
      friendlyName: dev.friendlyName,
      protocol: 'dlna',
      manufacturer: dev.manufacturer,
      modelName: dev.modelName,
      host: dev.host,
      supportedProtocols: dev.supportedProtocols ?? [],
      supportsHls: dev.supportsHls,
      supportsMp4: dev.supportsMp4,
      supportsMkv: dev.supportsMkv,
    })),
  };
}

export async function prepareCastMediaViaApi(params: {
  media: CastMediaPayload;
  targetProtocol: 'google_cast' | 'dlna';
  deviceId?: string;
}): Promise<CastPreparedMedia> {
  return apiRequest<CastPreparedMedia>('/cinestream/dlna/prepare', {
    method: 'POST',
    body: {
      streamUrl: params.media.streamUrl,
      format: params.media.format as CinestreamFormat | undefined,
      title: params.media.title,
      ...(params.media.subtitleUrl ? { subtitleUrl: params.media.subtitleUrl } : {}),
      targetProtocol: params.targetProtocol,
      ...(params.deviceId ? { deviceId: params.deviceId } : {}),
      ...(params.media.requestHeaders ? { requestHeaders: params.media.requestHeaders } : {}),
    },
  });
}

export async function castToDlnaDeviceViaApi(params: {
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
        ...(params.mimeType ? { mimeType: params.mimeType } : {}),
        ...(params.subtitleUrl ? { subtitleUrl: params.subtitleUrl } : {}),
      },
    },
  );
}

export async function controlDlnaDeviceViaApi(params: {
  deviceId: string;
  action: 'PLAY' | 'PAUSE' | 'STOP' | 'SEEK';
  positionSeconds?: number;
}): Promise<{ ok: true; deviceId: string; action: 'PLAY' | 'PAUSE' | 'STOP' | 'SEEK' }> {
  return apiRequest<{ ok: true; deviceId: string; action: 'PLAY' | 'PAUSE' | 'STOP' | 'SEEK' }>(
    '/cinestream/dlna/control',
    {
      method: 'POST',
      body: {
        deviceId: params.deviceId,
        action: params.action,
        ...(params.positionSeconds !== undefined
          ? { positionSeconds: Math.max(0, Math.round(params.positionSeconds)) }
          : {}),
      },
    },
  );
}

export async function getDlnaDeviceStatusViaApi(deviceId: string): Promise<DlnaStatusApiResponse> {
  return apiRequest<DlnaStatusApiResponse>(
    `/cinestream/dlna/status/${encodeURIComponent(deviceId)}`,
  );
}
