export type OfflineDownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface OfflineDownloadItem {
  id: string;
  url: string;
  title: string;
  subtitle?: string;
  posterUrl?: string;
  contentId?: string;
  mediaType?: 'movie' | 'tv' | string;
  season?: number;
  episode?: number;
  status: OfflineDownloadStatus;
  progress: number;
  bytesDownloaded: number;
  totalBytes: number;
  filePath?: string;
  error?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface StartOfflineDownloadOptions {
  id?: string;
  url: string;
  title: string;
  subtitle?: string;
  posterUrl?: string;
  contentId?: string;
  mediaType?: 'movie' | 'tv' | string;
  season?: number;
  episode?: number;
  headers?: Record<string, string>;
  format?: string;
}

export interface CacheStats {
  usedBytes: number;
  maxBytes: number;
  entryCount: number;
  flavor?: string;
  supported: boolean;
}

export interface PreDownloadOptions {
  url: string;
  headers?: Record<string, string>;
  maxBytes?: number;
  contentId?: string;
}

export interface OfflinePlaybackResult {
  positionMs: number;
  durationMs: number;
  completed: boolean;
  returnedProgress: boolean;
}

interface CapacitorPluginListenerHandle {
  remove: () => Promise<void> | void;
}

interface CapacitorClaquetDownloadPlugin {
  isOfflineDownloadSupported?: () => Promise<{ supported?: boolean; flavor?: string } | boolean>;
  startPreDownload?: (
    opts: PreDownloadOptions,
  ) => Promise<{ started?: boolean; flavor?: string }>;
  cancelPreDownload?: () => Promise<void>;
  evictPreDownload?: (opts: { url: string }) => Promise<void>;
  clearPreDownloadCache?: () => Promise<void>;
  getCacheStats?: () => Promise<Partial<CacheStats>>;
  startOfflineDownload?: (
    opts: StartOfflineDownloadOptions,
  ) => Promise<Partial<OfflineDownloadItem>>;
  pauseOfflineDownload?: (opts: { id: string }) => Promise<void>;
  cancelOfflineDownload?: (opts: { id: string }) => Promise<void>;
  deleteOfflineDownload?: (opts: { id: string }) => Promise<void>;
  listOfflineDownloads?: () => Promise<
    { items?: OfflineDownloadItem[]; downloads?: OfflineDownloadItem[] } | OfflineDownloadItem[]
  >;
  playOfflineDownload?: (opts: {
    id: string;
    startPositionMs?: number;
  }) => Promise<Partial<OfflinePlaybackResult>>;
  addListener?: (
    eventName: string,
    listenerFunc: (item: OfflineDownloadItem) => void,
  ) => Promise<CapacitorPluginListenerHandle> | CapacitorPluginListenerHandle;
}

interface NativeDownloadBridgeWindow {
  Capacitor?: {
    getPlatform?: () => string;
    Plugins?: {
      ClaquetDownload?: CapacitorClaquetDownloadPlugin;
    };
  };
  ClaquetNativeApp?: {
    getFlavor?: () => string;
    isTv?: () => boolean;
  };
}

function getBridgeWindow(): NativeDownloadBridgeWindow | null {
  if (typeof window === 'undefined') return null;
  return window as unknown as NativeDownloadBridgeWindow;
}

function getDownloadPlugin(): CapacitorClaquetDownloadPlugin | null {
  const w = getBridgeWindow();
  return w?.Capacitor?.Plugins?.ClaquetDownload ?? null;
}

function normalizeDownloadItem(
  raw: Partial<OfflineDownloadItem> | null | undefined,
  fallback?: Partial<StartOfflineDownloadOptions>,
): OfflineDownloadItem {
  const validStatuses: OfflineDownloadStatus[] = [
    'queued',
    'downloading',
    'paused',
    'completed',
    'failed',
    'cancelled',
  ];
  const rawStatus = raw?.status;
  const status: OfflineDownloadStatus =
    rawStatus && validStatuses.includes(rawStatus) ? rawStatus : 'failed';

  const progress =
    typeof raw?.progress === 'number' && Number.isFinite(raw.progress)
      ? Math.max(0, Math.min(100, raw.progress))
      : 0;
  const bytesDownloaded =
    typeof raw?.bytesDownloaded === 'number' && Number.isFinite(raw.bytesDownloaded)
      ? Math.max(0, Math.round(raw.bytesDownloaded))
      : 0;
  const totalBytes =
    typeof raw?.totalBytes === 'number' && Number.isFinite(raw.totalBytes)
      ? Math.max(0, Math.round(raw.totalBytes))
      : 0;

  return {
    id: raw?.id ?? fallback?.id ?? '',
    url: raw?.url ?? fallback?.url ?? '',
    title: raw?.title ?? fallback?.title ?? '',
    subtitle: raw?.subtitle ?? fallback?.subtitle,
    posterUrl: raw?.posterUrl ?? fallback?.posterUrl,
    contentId: raw?.contentId ?? fallback?.contentId,
    mediaType: raw?.mediaType ?? fallback?.mediaType,
    season: raw?.season ?? fallback?.season,
    episode: raw?.episode ?? fallback?.episode,
    status,
    progress,
    bytesDownloaded,
    totalBytes,
    filePath: raw?.filePath,
    error: raw?.error,
    createdAt: raw?.createdAt,
    updatedAt: raw?.updatedAt,
  };
}

export function isNativeDownloadPluginAvailable(): boolean {
  return getDownloadPlugin() !== null;
}

export async function isOfflineDownloadSupported(): Promise<boolean> {
  const w = getBridgeWindow();
  const plugin = getDownloadPlugin();
  if (!w || !plugin) return false;

  // Offline downloads are strictly for Android Mobile APK (never TV)
  const flavor = w.ClaquetNativeApp?.getFlavor?.();
  if (w.ClaquetNativeApp?.isTv?.() === true || flavor === 'tv') {
    return false;
  }

  if (typeof plugin.isOfflineDownloadSupported === 'function') {
    try {
      const res = await plugin.isOfflineDownloadSupported();
      if (typeof res === 'boolean') return res;
      if (res && typeof res === 'object') {
        if (res.flavor === 'tv') return false;
        return Boolean(res.supported);
      }
      return false;
    } catch {
      return false;
    }
  }

  return (
    w.Capacitor?.getPlatform?.() === 'android' &&
    typeof plugin.startOfflineDownload === 'function'
  );
}

export async function startNativePreDownload(
  opts: PreDownloadOptions,
): Promise<{ started: boolean; flavor?: string }> {
  const plugin = getDownloadPlugin();
  if (!plugin || typeof plugin.startPreDownload !== 'function' || !opts?.url) {
    return { started: false };
  }

  try {
    const res = await plugin.startPreDownload(opts);
    return {
      started: Boolean(res?.started),
      ...(res?.flavor ? { flavor: res.flavor } : {}),
    };
  } catch {
    return { started: false };
  }
}

export async function cancelNativePreDownload(): Promise<void> {
  const plugin = getDownloadPlugin();
  if (!plugin || typeof plugin.cancelPreDownload !== 'function') return;

  try {
    await plugin.cancelPreDownload();
  } catch {
    // Fail gracefully when plugin is absent or busy
  }
}

export async function evictNativePreDownload(url: string): Promise<void> {
  const plugin = getDownloadPlugin();
  if (!plugin || typeof plugin.evictPreDownload !== 'function' || !url) return;

  try {
    await plugin.evictPreDownload({ url });
  } catch {
    // Fail gracefully
  }
}

export async function clearNativePreDownloadCache(): Promise<void> {
  const plugin = getDownloadPlugin();
  if (!plugin || typeof plugin.clearPreDownloadCache !== 'function') return;

  try {
    await plugin.clearPreDownloadCache();
  } catch {
    // Fail gracefully
  }
}

export async function getNativeCacheStats(): Promise<CacheStats> {
  const fallback: CacheStats = {
    usedBytes: 0,
    maxBytes: 0,
    entryCount: 0,
    supported: false,
  };
  const plugin = getDownloadPlugin();
  if (!plugin || typeof plugin.getCacheStats !== 'function') {
    return fallback;
  }

  try {
    const raw = await plugin.getCacheStats();
    return {
      usedBytes:
        typeof raw?.usedBytes === 'number' && Number.isFinite(raw.usedBytes)
          ? Math.max(0, Math.round(raw.usedBytes))
          : 0,
      maxBytes:
        typeof raw?.maxBytes === 'number' && Number.isFinite(raw.maxBytes)
          ? Math.max(0, Math.round(raw.maxBytes))
          : 0,
      entryCount:
        typeof raw?.entryCount === 'number' && Number.isFinite(raw.entryCount)
          ? Math.max(0, Math.round(raw.entryCount))
          : 0,
      ...(raw?.flavor ? { flavor: raw.flavor } : {}),
      supported: typeof raw?.supported === 'boolean' ? raw.supported : true,
    };
  } catch {
    return fallback;
  }
}

export async function startOfflineDownload(
  opts: StartOfflineDownloadOptions,
): Promise<OfflineDownloadItem> {
  const plugin = getDownloadPlugin();
  if (!plugin || typeof plugin.startOfflineDownload !== 'function') {
    return normalizeDownloadItem(
      {
        status: 'failed',
        error: 'Downloads offline indisponíveis neste dispositivo.',
      },
      opts,
    );
  }

  try {
    const res = await plugin.startOfflineDownload(opts);
    return normalizeDownloadItem(res, opts);
  } catch (err) {
    return normalizeDownloadItem(
      {
        status: 'failed',
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao iniciar download offline.',
      },
      opts,
    );
  }
}

export async function pauseOfflineDownload(id: string): Promise<void> {
  const plugin = getDownloadPlugin();
  if (!plugin || typeof plugin.pauseOfflineDownload !== 'function' || !id) return;

  try {
    await plugin.pauseOfflineDownload({ id });
  } catch {
    // Fail gracefully
  }
}

export async function cancelOfflineDownload(id: string): Promise<void> {
  const plugin = getDownloadPlugin();
  if (!plugin || typeof plugin.cancelOfflineDownload !== 'function' || !id) return;

  try {
    await plugin.cancelOfflineDownload({ id });
  } catch {
    // Fail gracefully
  }
}

export async function deleteOfflineDownload(id: string): Promise<void> {
  const plugin = getDownloadPlugin();
  if (!plugin || typeof plugin.deleteOfflineDownload !== 'function' || !id) return;

  try {
    await plugin.deleteOfflineDownload({ id });
  } catch {
    // Fail gracefully
  }
}

export async function listOfflineDownloads(): Promise<OfflineDownloadItem[]> {
  const plugin = getDownloadPlugin();
  if (!plugin || typeof plugin.listOfflineDownloads !== 'function') {
    return [];
  }

  try {
    const res = await plugin.listOfflineDownloads();
    const list = Array.isArray(res)
      ? res
      : Array.isArray(res?.items)
        ? res.items
        : Array.isArray(res?.downloads)
          ? res.downloads
          : [];
    return list.map((item) => normalizeDownloadItem(item));
  } catch {
    return [];
  }
}

export async function playOfflineDownload(
  id: string,
  startPositionMs?: number,
): Promise<OfflinePlaybackResult> {
  const fallbackPosition =
    typeof startPositionMs === 'number' && Number.isFinite(startPositionMs)
      ? Math.max(0, Math.round(startPositionMs))
      : 0;
  const fallback: OfflinePlaybackResult = {
    positionMs: fallbackPosition,
    durationMs: 0,
    completed: false,
    returnedProgress: false,
  };

  const plugin = getDownloadPlugin();
  if (!plugin || typeof plugin.playOfflineDownload !== 'function' || !id) {
    return fallback;
  }

  try {
    const res = await plugin.playOfflineDownload({
      id,
      ...(typeof startPositionMs === 'number' ? { startPositionMs } : {}),
    });
    const positionMs =
      typeof res?.positionMs === 'number' && Number.isFinite(res.positionMs)
        ? Math.max(0, Math.round(res.positionMs))
        : fallbackPosition;
    const durationMs =
      typeof res?.durationMs === 'number' && Number.isFinite(res.durationMs)
        ? Math.max(0, Math.round(res.durationMs))
        : 0;

    return {
      positionMs,
      durationMs,
      completed: Boolean(res?.completed),
      returnedProgress:
        typeof res?.returnedProgress === 'boolean'
          ? res.returnedProgress
          : typeof res?.positionMs === 'number' && res.positionMs >= 0,
    };
  } catch {
    return fallback;
  }
}

export function subscribeOfflineDownloadProgress(
  listener: (item: OfflineDownloadItem) => void,
): () => void {
  const plugin = getDownloadPlugin();
  if (!plugin || typeof plugin.addListener !== 'function') {
    return () => {};
  }

  let unsubscribed = false;
  let handle: CapacitorPluginListenerHandle | null = null;

  try {
    const maybePromise = plugin.addListener('downloadProgress', (raw) => {
      if (unsubscribed) return;
      listener(normalizeDownloadItem(raw));
    });

    if (maybePromise && typeof (maybePromise as Promise<CapacitorPluginListenerHandle>).then === 'function') {
      void (maybePromise as Promise<CapacitorPluginListenerHandle>)
        .then((resolved) => {
          if (unsubscribed) {
            try {
              void resolved?.remove?.();
            } catch {
              // ignore
            }
          } else {
            handle = resolved;
          }
        })
        .catch(() => {
          // ignore
        });
    } else if (maybePromise && typeof (maybePromise as CapacitorPluginListenerHandle).remove === 'function') {
      handle = maybePromise as CapacitorPluginListenerHandle;
    }
  } catch {
    return () => {};
  }

  return () => {
    unsubscribed = true;
    if (handle && typeof handle.remove === 'function') {
      try {
        void handle.remove();
      } catch {
        // ignore
      }
      handle = null;
    }
  };
}
