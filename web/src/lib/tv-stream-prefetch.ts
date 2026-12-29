import {
  getCinestreamAddonStreams,
  type CinestreamAddonStreamsResponse,
} from './cinestream-addons-api';
import type { CinestreamSource } from './cinestream-api';
import type { ContentType } from './types';

const STREAM_CACHE_TTL_MS = 90_000;
const MAX_STREAM_CACHE_ENTRIES = 100;

export interface StreamPrefetchKeyParams {
  type: ContentType | 'MOVIE' | 'SERIES';
  contentId: number | string;
  season?: number;
  episode?: number;
}

export interface FetchStreamsWithCacheParams extends StreamPrefetchKeyParams {
  forceRefresh?: boolean;
  onPartialSources?: (
    sources: CinestreamSource[],
    response: CinestreamAddonStreamsResponse,
  ) => void;
}

interface StreamCacheEntry {
  data: CinestreamAddonStreamsResponse;
  expiresAt: number;
}

const streamCache = new Map<string, StreamCacheEntry>();
const inFlightPromises = new Map<string, Promise<CinestreamAddonStreamsResponse>>();

/**
 * Gera a chave canônica de cache para fontes de um título/episódio.
 */
export function buildStreamCacheKey(params: StreamPrefetchKeyParams): string {
  return `${params.type}:${params.contentId}:${params.season ?? 0}:${params.episode ?? 0}`;
}

/**
 * Retorna fontes em cache de forma síncrona caso ainda estejam dentro do TTL (90s).
 */
export function getCachedTitleStreams(
  params: StreamPrefetchKeyParams,
): CinestreamAddonStreamsResponse | null {
  const key = buildStreamCacheKey(params);
  const entry = streamCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    streamCache.delete(key);
    return null;
  }
  return entry.data;
}

/**
 * Invalida todo o cache de fontes ou apenas uma chave específica.
 */
export function invalidateTitleStreamsCache(params?: StreamPrefetchKeyParams): void {
  if (!params) {
    streamCache.clear();
    return;
  }
  streamCache.delete(buildStreamCacheKey(params));
}

function writeCacheEntry(key: string, data: CinestreamAddonStreamsResponse): void {
  if (streamCache.size >= MAX_STREAM_CACHE_ENTRIES && !streamCache.has(key)) {
    const oldestKey = streamCache.keys().next().value;
    if (oldestKey) streamCache.delete(oldestKey);
  }
  streamCache.set(key, {
    data,
    expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
  });
}

/**
 * Busca fontes nos add-ons com cache em memória (TTL 90s) e deduplicação de
 * requisições simultâneas (`inFlightPromises`).
 */
export async function fetchStreamsWithCache(
  params: FetchStreamsWithCacheParams,
): Promise<CinestreamAddonStreamsResponse> {
  const key = buildStreamCacheKey(params);

  if (!params.forceRefresh) {
    const cached = getCachedTitleStreams(params);
    if (cached) {
      params.onPartialSources?.(cached.playableSources, cached);
      return cached;
    }

    const existingFlight = inFlightPromises.get(key);
    if (existingFlight) {
      const response = await existingFlight;
      params.onPartialSources?.(response.playableSources, response);
      return response;
    }
  }

  const queryParams =
    params.type === 'SERIES'
      ? { season: params.season, episode: params.episode }
      : {};

  const requestPromise = getCinestreamAddonStreams(params.contentId, queryParams).then(
    (response) => {
      const shouldCache =
        response.playableSources.length > 0 ||
        response.externalLinks.length > 0 ||
        (response.clientStreamRequests?.length ?? 0) > 0 ||
        response.errors.length === 0;
      if (shouldCache) {
        writeCacheEntry(key, response);
      }
      return response;
    },
  );

  inFlightPromises.set(key, requestPromise);

  try {
    const response = await requestPromise;
    params.onPartialSources?.(response.playableSources, response);
    return response;
  } finally {
    inFlightPromises.delete(key);
  }
}

const MAX_CONCURRENT_PREFETCHES = 2;
let activePrefetchCount = 0;
const prefetchQueue: StreamPrefetchKeyParams[] = [];

function drainPrefetchQueue(): void {
  while (activePrefetchCount < MAX_CONCURRENT_PREFETCHES && prefetchQueue.length > 0) {
    const next = prefetchQueue.shift();
    if (!next) break;
    const key = buildStreamCacheKey(next);
    if (getCachedTitleStreams(next) || inFlightPromises.has(key)) continue;
    activePrefetchCount += 1;
    void fetchStreamsWithCache(next)
      .catch(() => undefined)
      .finally(() => {
        activePrefetchCount = Math.max(0, activePrefetchCount - 1);
        drainPrefetchQueue();
      });
  }
}

/**
 * Pré-carrega fontes em segundo plano (fire-and-forget, sem lançar exceções)
 * ao abrir detalhes de um título ou focar um episódio.
 */
export function prefetchTitleStreams(params: StreamPrefetchKeyParams): void {
  const key = buildStreamCacheKey(params);
  if (getCachedTitleStreams(params) || inFlightPromises.has(key)) {
    return;
  }
  if (prefetchQueue.some((item) => buildStreamCacheKey(item) === key)) {
    return;
  }
  prefetchQueue.push(params);
  drainPrefetchQueue();
}
