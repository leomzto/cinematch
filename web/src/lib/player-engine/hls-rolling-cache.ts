import type {
  HlsConfig,
  Loader,
  LoaderCallbacks,
  LoaderConfiguration,
  LoaderContext,
  LoaderResponse,
  LoaderStats,
} from 'hls.js';
import { detectPlayerPlatform } from './platform-engines';

const CACHE_STORAGE_NAME = 'claquet-hls-rolling-v1';

export const LOW_SPEC_TV_CACHE_BYTES = 16 * 1024 * 1024; // 16 MB
export const STANDARD_TV_CACHE_BYTES = 32 * 1024 * 1024; // 32 MB
export const DESKTOP_WEB_CACHE_BYTES = 160 * 1024 * 1024; // 160 MB

export interface HlsRollingCacheEntry {
  data: ArrayBuffer;
  size: number;
  createdAt: number;
  url: string;
}

export interface HlsRollingCacheStats {
  usedBytes: number;
  maxBytes: number;
  entryCount: number;
  hits: number;
  misses: number;
  evictions: number;
}

export interface HlsRollingCacheOptions {
  maxBytes?: number;
  enableCacheStorage?: boolean;
  cacheName?: string;
}

export function isSmartTv(): boolean {
  const platform = detectPlayerPlatform();
  if (platform === 'tizen' || platform === 'webos' || platform === 'android-tv') {
    return true;
  }
  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent || '';
    return /SmartTV|SMART-TV|Tizen|Web0S|webOS|NetCast|BRAVIA|AFT[A-Z0-9]|AndroidTV|Android TV|GoogleTV|HbbTV/i.test(
      ua,
    );
  }
  return false;
}

export function isLowSpecTv(): boolean {
  if (!isSmartTv()) return false;
  if (typeof navigator === 'undefined') return false;

  const nav = navigator as Navigator & { deviceMemory?: number };
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2) {
    return true;
  }
  if (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 2) {
    return true;
  }

  const ua = nav.userAgent || '';
  if (/Tizen\s+[1-6]\./i.test(ua)) {
    return true;
  }
  if (/Web0S;\s*Linux\/SmartTV/i.test(ua)) {
    const chromeMatch = ua.match(/Chrome\/(\d+)/i);
    if (chromeMatch && Number(chromeMatch[1]) < 80) {
      return true;
    }
  }

  return false;
}

export function getDefaultRollingCacheBudgetBytes(): number {
  if (isLowSpecTv()) return LOW_SPEC_TV_CACHE_BYTES;
  if (isSmartTv()) return STANDARD_TV_CACHE_BYTES;
  return DESKTOP_WEB_CACHE_BYTES;
}

function canUseCacheStorage(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location?.protocol === 'file:') return false;
  return typeof caches !== 'undefined' && typeof caches.open === 'function';
}

export class HlsRollingCache {
  readonly maxBytes: number;
  private readonly cacheName: string;
  private readonly enableCacheStorage: boolean;
  private readonly entries = new Map<string, HlsRollingCacheEntry>();
  private readonly inFlight = new Map<string, Promise<boolean>>();
  private generation = 0;
  private abortController: AbortController | null =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  private usedBytes = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(options?: HlsRollingCacheOptions | number) {
    if (typeof options === 'number') {
      this.maxBytes = Math.max(1024, Math.floor(options));
      this.enableCacheStorage = true;
      this.cacheName = CACHE_STORAGE_NAME;
    } else {
      this.maxBytes = Math.max(
        1024,
        Math.floor(options?.maxBytes ?? getDefaultRollingCacheBudgetBytes()),
      );
      this.enableCacheStorage = options?.enableCacheStorage ?? false;
      this.cacheName = options?.cacheName ?? CACHE_STORAGE_NAME;
    }
  }

  has(url: string): boolean {
    return this.entries.has(url);
  }

  get(url: string): ArrayBuffer | null {
    const entry = this.entries.get(url);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    // Refresh LRU order
    this.entries.delete(url);
    this.entries.set(url, entry);
    this.hits += 1;
    return entry.data;
  }

  set(url: string, data: ArrayBuffer): boolean {
    if (!url || !data) return false;
    const size = data.byteLength;
    if (size <= 0 || size > this.maxBytes) {
      return false;
    }

    const existing = this.entries.get(url);
    if (existing) {
      this.usedBytes = Math.max(0, this.usedBytes - existing.size);
      this.entries.delete(url);
    }

    while (this.usedBytes + size > this.maxBytes && this.entries.size > 0) {
      const oldestKey = this.entries.keys().next().value;
      if (typeof oldestKey !== 'string') break;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldest) {
        this.usedBytes = Math.max(0, this.usedBytes - oldest.size);
      }
      this.evictions += 1;
      this.deleteFromCacheStorage(oldestKey);
    }

    this.entries.set(url, {
      data,
      size,
      createdAt: Date.now(),
      url,
    });
    this.usedBytes += size;
    this.mirrorToCacheStorage(url, data);
    return true;
  }

  evictWatched(url: string): boolean {
    const existing = this.entries.get(url);
    if (!existing) return false;
    this.entries.delete(url);
    this.usedBytes = Math.max(0, this.usedBytes - existing.size);
    this.evictions += 1;
    this.deleteFromCacheStorage(url);
    return true;
  }

  async prefetchUrls(urls: string[], signal?: AbortSignal): Promise<number> {
    if (!Array.isArray(urls) || urls.length === 0) return 0;
    if (typeof fetch !== 'function') return 0;

    const gen = this.generation;
    const internalSignal = this.abortController?.signal;
    let cachedCount = 0;
    const uniqueUrls = Array.from(
      new Set(urls.filter((u) => typeof u === 'string' && u.length > 0)),
    );

    const tasks = uniqueUrls.map(async (url) => {
      if (signal?.aborted || internalSignal?.aborted || gen !== this.generation) return;
      if (this.entries.has(url)) return;

      const existingFlight = this.inFlight.get(url);
      if (existingFlight) {
        await existingFlight;
        return;
      }

      const fetchController =
        typeof AbortController !== 'undefined' ? new AbortController() : null;
      const onExternalAbort = () => fetchController?.abort();
      signal?.addEventListener?.('abort', onExternalAbort, { once: true });
      internalSignal?.addEventListener?.('abort', onExternalAbort, { once: true });

      const flightPromise = (async (): Promise<boolean> => {
        try {
          const response = await fetch(url, {
            signal: fetchController?.signal ?? signal ?? internalSignal,
          });
          if (!response.ok || signal?.aborted || internalSignal?.aborted || gen !== this.generation) {
            return false;
          }
          const buffer = await response.arrayBuffer();
          if (signal?.aborted || internalSignal?.aborted || gen !== this.generation) {
            return false;
          }
          if (this.set(url, buffer)) {
            cachedCount += 1;
            return true;
          }
          return false;
        } catch {
          return false;
        } finally {
          this.inFlight.delete(url);
          signal?.removeEventListener?.('abort', onExternalAbort);
          internalSignal?.removeEventListener?.('abort', onExternalAbort);
        }
      })();

      this.inFlight.set(url, flightPromise);
      await flightPromise;
    });

    await Promise.all(tasks);
    return cachedCount;
  }

  async clear(): Promise<void> {
    this.generation += 1;
    try {
      this.abortController?.abort();
    } catch {
      // ignore
    }
    this.abortController =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    this.entries.clear();
    this.inFlight.clear();
    this.usedBytes = 0;

    if (this.enableCacheStorage && canUseCacheStorage()) {
      try {
        await caches.delete(this.cacheName);
      } catch {
        // Ignore CacheStorage teardown errors
      }
    }
  }

  async destroy(): Promise<void> {
    await this.clear();
  }

  getStats(): HlsRollingCacheStats {
    return {
      usedBytes: this.usedBytes,
      maxBytes: this.maxBytes,
      entryCount: this.entries.size,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
    };
  }

  private mirrorToCacheStorage(url: string, data: ArrayBuffer): void {
    if (!this.enableCacheStorage || !canUseCacheStorage()) return;
    if (!/^https?:\/\//i.test(url)) return;

    try {
      void caches
        .open(this.cacheName)
        .then((cache) =>
          cache.put(
            url,
            new Response(data, {
              headers: { 'Content-Type': 'application/octet-stream' },
            }),
          ),
        )
        .catch(() => {
          // Ignore quota or opaque storage errors on Smart TVs
        });
    } catch {
      // Ignore
    }
  }

  private deleteFromCacheStorage(url: string): void {
    if (!this.enableCacheStorage || !canUseCacheStorage()) return;
    if (!/^https?:\/\//i.test(url)) return;

    try {
      void caches
        .open(this.cacheName)
        .then((cache) => cache.delete(url))
        .catch(() => {
          // ignore
        });
    } catch {
      // ignore
    }
  }
}

let sharedRollingCache: HlsRollingCache | null = null;

export function getSharedHlsRollingCache(): HlsRollingCache {
  if (!sharedRollingCache) {
    sharedRollingCache = new HlsRollingCache();
  }
  return sharedRollingCache;
}

export async function clearSharedHlsRollingCache(): Promise<void> {
  if (!sharedRollingCache) return;
  await sharedRollingCache.clear();
}

export function parseHlsMediaPlaylistSegments(
  playlistText: string,
  baseUrl: string,
): string[] {
  if (!playlistText || typeof playlistText !== 'string') return [];
  if (playlistText.includes('#EXT-X-BYTERANGE')) return [];

  const segments: string[] = [];
  const lines = playlistText.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    try {
      const resolved = new URL(line, baseUrl).toString();
      segments.push(resolved);
    } catch {
      // Skip malformed segment URI
    }
  }

  return segments;
}

export interface CreateRollingCacheHlsConfigOptions {
  lowSpec?: boolean;
  startPosition?: number;
  isFileProtocol?: boolean;
  DefaultLoader?: new (config: HlsConfig) => Loader<LoaderContext>;
  cache?: HlsRollingCache;
  lookaheadSegments?: number;
}

export function createRollingCacheHlsConfig(
  opts?: CreateRollingCacheHlsConfigOptions,
): Partial<HlsConfig> {
  const lowSpec = opts?.lowSpec ?? isLowSpecTv();
  const isFileProtocol =
    opts?.isFileProtocol ??
    (typeof window !== 'undefined' && window.location?.protocol === 'file:');
  const startPosition =
    typeof opts?.startPosition === 'number' && Number.isFinite(opts.startPosition)
      ? opts.startPosition
      : -1;
  const cache = opts?.cache ?? getSharedHlsRollingCache();
  const lookaheadCount = Math.max(1, opts?.lookaheadSegments ?? 3);

  const config: Partial<HlsConfig> = {
    enableWorker: !isFileProtocol,
    startPosition,
    maxBufferLength: lowSpec ? 30 : 60,
    maxMaxBufferLength: lowSpec ? 45 : 90,
    backBufferLength: 15,
    maxBufferSize: lowSpec ? 30 * 1024 * 1024 : 75 * 1024 * 1024,
    startFragPrefetch: true,
  };

  const DefaultLoader = opts?.DefaultLoader;
  if (typeof DefaultLoader === 'function') {
    const knownSegmentsByPlaylist = new Map<string, string[]>();
    const segmentToPlaylist = new Map<string, string>();
    const MAX_TRACKED_PLAYLISTS = 4;

    const getFragmentCacheKey = (ctx: LoaderContext | undefined): string | null => {
      const url = ctx?.url;
      if (!url) return null;
      if (typeof ctx.rangeStart === 'number' && Number.isFinite(ctx.rangeStart)) {
        const endPart =
          typeof ctx.rangeEnd === 'number' && Number.isFinite(ctx.rangeEnd)
            ? ctx.rangeEnd
            : '';
        return `${url}#${ctx.rangeStart}-${endPart}`;
      }
      return url;
    };

    const pruneSegmentMaps = () => {
      while (knownSegmentsByPlaylist.size > MAX_TRACKED_PLAYLISTS) {
        const oldestPlaylist = knownSegmentsByPlaylist.keys().next().value;
        if (typeof oldestPlaylist !== 'string') break;
        const oldSegments = knownSegmentsByPlaylist.get(oldestPlaylist) ?? [];
        knownSegmentsByPlaylist.delete(oldestPlaylist);
        for (const seg of oldSegments) {
          if (segmentToPlaylist.get(seg) === oldestPlaylist) {
            segmentToPlaylist.delete(seg);
          }
        }
      }
    };

    const prefetchUpcoming = (currentUrl: string) => {
      const playlistUrl = segmentToPlaylist.get(currentUrl);
      if (!playlistUrl) return;
      const list = knownSegmentsByPlaylist.get(playlistUrl);
      if (!list || list.length === 0) return;
      const idx = list.indexOf(currentUrl);
      if (idx < 0) return;
      const upcoming = list.slice(idx + 1, idx + 1 + lookaheadCount);
      if (upcoming.length > 0) {
        void cache.prefetchUrls(upcoming);
      }
    };

    class RollingCachePlaylistLoader extends DefaultLoader {
      override load(
        context: LoaderContext,
        loaderConfig: LoaderConfiguration,
        callbacks: LoaderCallbacks<LoaderContext>,
      ): void {
        const wrappedCallbacks: LoaderCallbacks<LoaderContext> = {
          ...callbacks,
          onSuccess: (
            response: LoaderResponse,
            stats: LoaderStats,
            ctx: LoaderContext,
            networkDetails: Parameters<LoaderCallbacks<LoaderContext>['onSuccess']>[3],
          ) => {
            if (
              typeof response?.data === 'string' &&
              response.data.includes('#EXTINF') &&
              !response.data.includes('#EXT-X-BYTERANGE')
            ) {
              const base = response.url || ctx.url;
              const parsed = parseHlsMediaPlaylistSegments(response.data, base);
              if (parsed.length > 0) {
                knownSegmentsByPlaylist.delete(base);
                knownSegmentsByPlaylist.set(base, parsed);
                for (const seg of parsed) {
                  segmentToPlaylist.set(seg, base);
                }
                pruneSegmentMaps();
              }
            }
            callbacks.onSuccess(response, stats, ctx, networkDetails);
          },
        };
        super.load(context, loaderConfig, wrappedCallbacks);
      }
    }

    class RollingCacheFragmentLoader extends DefaultLoader {
      private aborted = false;

      override abort(): void {
        this.aborted = true;
        super.abort();
      }

      override load(
        context: LoaderContext,
        loaderConfig: LoaderConfiguration,
        callbacks: LoaderCallbacks<LoaderContext>,
      ): void {
        this.aborted = false;
        const url = context?.url;
        const cacheKey = getFragmentCacheKey(context);
        const cached = cacheKey ? cache.get(cacheKey) : null;

        if (cached && url && cacheKey) {
          const now =
            typeof performance !== 'undefined' ? performance.now() : Date.now();
          const stats: LoaderStats = {
            aborted: false,
            loaded: cached.byteLength,
            retry: 0,
            total: cached.byteLength,
            chunkCount: 1,
            bwEstimate: 0,
            loading: { start: now, first: now, end: now },
            parsing: { start: now, end: now },
            buffering: { start: now, first: now, end: now },
          };

          Promise.resolve().then(() => {
            if (this.aborted) return;
            callbacks.onSuccess(
              { url, data: cached },
              stats,
              context,
              null,
            );
            cache.evictWatched(cacheKey);
            prefetchUpcoming(url);
          });
          return;
        }

        const wrappedCallbacks: LoaderCallbacks<LoaderContext> = {
          ...callbacks,
          onSuccess: (
            response: LoaderResponse,
            stats: LoaderStats,
            ctx: LoaderContext,
            networkDetails: Parameters<LoaderCallbacks<LoaderContext>['onSuccess']>[3],
          ) => {
            const key = getFragmentCacheKey(ctx) ?? cacheKey;
            if (key && response?.data instanceof ArrayBuffer) {
              cache.set(key, response.data);
            }
            callbacks.onSuccess(response, stats, ctx, networkDetails);
            if (url) {
              prefetchUpcoming(url);
            }
          },
        };

        super.load(context, loaderConfig, wrappedCallbacks);
      }
    }

    config.pLoader = RollingCachePlaylistLoader as unknown as HlsConfig['pLoader'];
    config.fLoader = RollingCacheFragmentLoader as unknown as HlsConfig['fLoader'];
  }

  return config;
}
