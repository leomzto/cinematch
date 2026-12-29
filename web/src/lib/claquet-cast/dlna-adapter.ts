import { apiRequest } from '../api';
import type { CinestreamFormat } from '../cinestream-api';
import type {
  CastDevice,
  CastMediaPayload,
  CastPlaybackState,
  CastPreparedMedia,
} from './types';

interface NativeClaquetDlnaDevice {
  id: string;
  friendlyName: string;
  manufacturer?: string | null;
  modelName?: string | null;
  host: string;
  controlUrl: string;
  supportsHls?: boolean;
  supportsMp4?: boolean;
  supportsMkv?: boolean;
}

interface NativeClaquetDlnaPlugin {
  discoverDevices(options?: { timeoutMs?: number }): Promise<{
    devices: NativeClaquetDlnaDevice[];
  }>;
  castMedia(options: {
    controlUrl: string;
    streamUrl: string;
    title: string;
    mimeType?: string;
    subtitleUrl?: string;
    startPositionSeconds?: number;
    durationSeconds?: number;
  }): Promise<{ ok: boolean }>;
  setNextUri?(options: {
    controlUrl: string;
    streamUrl: string;
    title: string;
    mimeType?: string;
    durationSeconds?: number;
  }): Promise<{ ok: boolean }>;
  play(options: { controlUrl: string }): Promise<{ ok: boolean }>;
  pause(options: { controlUrl: string }): Promise<{ ok: boolean }>;
  stop(options: { controlUrl: string }): Promise<{ ok: boolean }>;
  seek(options: { controlUrl: string; positionSeconds: number }): Promise<{ ok: boolean }>;
  getPositionInfo(options: { controlUrl: string }): Promise<{
    transportState: string;
    playbackState: CastPlaybackState;
    positionSeconds: number;
    durationSeconds: number;
    trackUri?: string | null;
  }>;
}

type WindowWithCapacitor = Window & {
  Capacitor?: {
    Plugins?: {
      ClaquetDlna?: NativeClaquetDlnaPlugin;
    };
  };
};

const NATIVE_REGISTRY_STORAGE_KEY = 'claquet:dlna-native-registry:v1';
const nativeDeviceRegistry = new Map<string, { controlUrl: string; friendlyName: string }>();

function loadPersistedNativeRegistry(): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(NATIVE_REGISTRY_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, { controlUrl?: string; friendlyName?: string }>;
    for (const [id, entry] of Object.entries(parsed)) {
      if (entry && typeof entry.controlUrl === 'string' && entry.controlUrl) {
        nativeDeviceRegistry.set(id, {
          controlUrl: entry.controlUrl,
          friendlyName: entry.friendlyName || 'Smart TV',
        });
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function persistNativeRegistry(): void {
  if (typeof window === 'undefined') return;
  try {
    const obj: Record<string, { controlUrl: string; friendlyName: string }> = {};
    nativeDeviceRegistry.forEach((value, key) => {
      obj[key] = value;
    });
    window.localStorage.setItem(NATIVE_REGISTRY_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Ignore storage write errors
  }
}

function getNativeDeviceRegistration(
  deviceId: string,
): { controlUrl: string; friendlyName: string } | undefined {
  let reg = nativeDeviceRegistry.get(deviceId);
  if (!reg) {
    loadPersistedNativeRegistry();
    reg = nativeDeviceRegistry.get(deviceId);
  }
  return reg;
}

function setNativeDeviceRegistration(
  deviceId: string,
  entry: { controlUrl: string; friendlyName: string },
): void {
  nativeDeviceRegistry.set(deviceId, entry);
  persistNativeRegistry();
}

function getNativeDlnaPlugin(): NativeClaquetDlnaPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as WindowWithCapacitor).Capacitor;
  const plugin = cap?.Plugins?.ClaquetDlna;
  if (!plugin) return null;
  return plugin;
}

export function isNativeCapacitorDlnaAvailable(): boolean {
  return getNativeDlnaPlugin() !== null;
}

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
  const nativePlugin = getNativeDlnaPlugin();
  if (nativePlugin) {
    const res = await nativePlugin.discoverDevices({ timeoutMs: 3500 });
    const devices: CastDevice[] = (res.devices ?? []).map((dev) => {
      setNativeDeviceRegistration(dev.id, {
        controlUrl: dev.controlUrl,
        friendlyName: dev.friendlyName,
      });
      return {
        id: dev.id,
        friendlyName: dev.friendlyName,
        protocol: 'dlna',
        manufacturer: dev.manufacturer ?? null,
        modelName: dev.modelName ?? null,
        host: dev.host,
        supportedProtocols: [],
        supportsHls: dev.supportsHls ?? true,
        supportsMp4: dev.supportsMp4 ?? true,
        supportsMkv: dev.supportsMkv ?? true,
      };
    });
    return {
      mode: 'lan',
      lanDiscoveryAvailable: true,
      devices,
    };
  }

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
  startPositionSeconds?: number;
  durationSeconds?: number;
}): Promise<{ ok: true; deviceId: string; deviceName: string; state: 'PLAYING' }> {
  const nativePlugin = getNativeDlnaPlugin();
  if (nativePlugin) {
    const reg = getNativeDeviceRegistration(params.deviceId);
    if (!reg) {
      throw new Error('Smart TV DLNA não encontrada. Faça uma nova busca na Wi-Fi.');
    }
    await nativePlugin.castMedia({
      controlUrl: reg.controlUrl,
      streamUrl: params.streamUrl,
      title: params.title,
      ...(params.mimeType ? { mimeType: params.mimeType } : {}),
      ...(params.subtitleUrl ? { subtitleUrl: params.subtitleUrl } : {}),
      ...(typeof params.startPositionSeconds === 'number' && params.startPositionSeconds > 0
        ? { startPositionSeconds: Math.round(params.startPositionSeconds) }
        : {}),
      ...(typeof params.durationSeconds === 'number' && params.durationSeconds > 0
        ? { durationSeconds: Math.round(params.durationSeconds) }
        : {}),
    });
    return {
      ok: true,
      deviceId: params.deviceId,
      deviceName: reg.friendlyName,
      state: 'PLAYING',
    };
  }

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

export async function setNextDlnaUriViaApi(params: {
  deviceId: string;
  streamUrl: string;
  title: string;
  mimeType?: string;
  durationSeconds?: number;
}): Promise<boolean> {
  const nativePlugin = getNativeDlnaPlugin();
  if (!nativePlugin || typeof nativePlugin.setNextUri !== 'function') {
    return false;
  }
  const reg = getNativeDeviceRegistration(params.deviceId);
  if (!reg) return false;
  try {
    const res = await nativePlugin.setNextUri({
      controlUrl: reg.controlUrl,
      streamUrl: params.streamUrl,
      title: params.title,
      ...(params.mimeType ? { mimeType: params.mimeType } : {}),
      ...(typeof params.durationSeconds === 'number' && params.durationSeconds > 0
        ? { durationSeconds: Math.round(params.durationSeconds) }
        : {}),
    });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function controlDlnaDeviceViaApi(params: {
  deviceId: string;
  action: 'PLAY' | 'PAUSE' | 'STOP' | 'SEEK';
  positionSeconds?: number;
}): Promise<{ ok: true; deviceId: string; action: 'PLAY' | 'PAUSE' | 'STOP' | 'SEEK' }> {
  const nativePlugin = getNativeDlnaPlugin();
  if (nativePlugin) {
    const reg = getNativeDeviceRegistration(params.deviceId);
    if (!reg) {
      throw new Error('Smart TV DLNA desconectada.');
    }
    if (params.action === 'PLAY') {
      await nativePlugin.play({ controlUrl: reg.controlUrl });
    } else if (params.action === 'PAUSE') {
      await nativePlugin.pause({ controlUrl: reg.controlUrl });
    } else if (params.action === 'STOP') {
      await nativePlugin.stop({ controlUrl: reg.controlUrl });
    } else if (params.action === 'SEEK') {
      await nativePlugin.seek({
        controlUrl: reg.controlUrl,
        positionSeconds: Math.max(0, Math.round(params.positionSeconds ?? 0)),
      });
    }
    return { ok: true, deviceId: params.deviceId, action: params.action };
  }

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
  const nativePlugin = getNativeDlnaPlugin();
  if (nativePlugin) {
    const reg = getNativeDeviceRegistration(deviceId);
    if (!reg) {
      throw new Error('Smart TV DLNA desconectada.');
    }
    const info = await nativePlugin.getPositionInfo({ controlUrl: reg.controlUrl });
    return {
      deviceId,
      deviceName: reg.friendlyName,
      transportState: info.transportState ?? 'STOPPED',
      playbackState: info.playbackState ?? 'IDLE',
      positionSeconds: info.positionSeconds ?? 0,
      durationSeconds: info.durationSeconds ?? 0,
      trackUri: info.trackUri ?? null,
    };
  }

  return apiRequest<DlnaStatusApiResponse>(
    `/cinestream/dlna/status/${encodeURIComponent(deviceId)}`,
  );
}
