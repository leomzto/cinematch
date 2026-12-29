import {
  isNativeDownloadPluginAvailable,
  startNativePreDownload,
} from '../native-downloads';
import {
  getSharedHlsRollingCache,
  parseHlsMediaPlaylistSegments,
} from './hls-rolling-cache';

const MAX_PREWARMED_EPISODES = 5;
const NATIVE_PREWARM_MAX_BYTES = 45 * 1024 * 1024; // 45 MB
const HLS_PREWARM_SEGMENT_COUNT = 3;

export interface PrewarmableStream {
  url: string;
  format?: string;
  headers?: Record<string, string>;
  title?: string;
  name?: string;
  quality?: string;
  audioMode?: string;
  language?: string;
  isDubbed?: boolean;
  [key: string]: unknown;
}

export type PrewarmStrategy =
  | 'native-android'
  | 'hls-rolling-cache'
  | 'range-warmup'
  | 'metadata-only';

export interface PrewarmedEpisodeEntry {
  key: string;
  streams: PrewarmableStream[];
  bestStream: PrewarmableStream | null;
  prewarmedAt: number;
  strategy: PrewarmStrategy;
}

export interface PrewarmNextEpisodeOptions {
  key: string;
  resolveStreams: () => Promise<PrewarmableStream[]>;
  preferredAudioMode?: string;
  signal?: AbortSignal;
}

const prewarmedEpisodes = new Map<string, PrewarmedEpisodeEntry>();
const inFlightPrewarms = new Map<string, Promise<PrewarmedEpisodeEntry | null>>();

function isHttpUrl(url: unknown): url is string {
  return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
}

function isHlsStream(stream: PrewarmableStream): boolean {
  const fmt = (stream.format || '').toUpperCase();
  if (fmt === 'HLS' || fmt === 'M3U8') return true;
  return /\.m3u8(\?|$)/i.test(stream.url);
}

function pickBestStream(
  streams: PrewarmableStream[],
  preferredAudioMode?: string,
): PrewarmableStream | null {
  const valid = streams.filter((s) => isHttpUrl(s?.url));
  if (valid.length === 0) return null;

  if (preferredAudioMode) {
    const normalized = preferredAudioMode.toLowerCase();
    const wantsDubbed =
      normalized.includes('dub') || normalized === 'pt' || normalized === 'pt-br';
    const wantsOriginal =
      normalized.includes('orig') || normalized.includes('leg') || normalized === 'sub';

    const matched = valid.find((s) => {
      const mode = String(s.audioMode || '').toLowerCase();
      const label = `${s.title || ''} ${s.name || ''} ${s.language || ''}`.toLowerCase();
      if (wantsDubbed) {
        return (
          s.isDubbed === true ||
          mode.includes('dub') ||
          /\b(dub|dublado|pt-br|portugu[eê]s|nacional)\b/i.test(label)
        );
      }
      if (wantsOriginal) {
        return (
          s.isDubbed === false ||
          mode.includes('orig') ||
          mode.includes('leg') ||
          /\b(leg|legendado|sub|original)\b/i.test(label)
        );
      }
      return mode === normalized;
    });
    if (matched) return matched;
  }

  return valid[0];
}

function storePrewarmedEntry(entry: PrewarmedEpisodeEntry): void {
  if (prewarmedEpisodes.has(entry.key)) {
    prewarmedEpisodes.delete(entry.key);
  }
  while (prewarmedEpisodes.size >= MAX_PREWARMED_EPISODES) {
    const oldestKey = prewarmedEpisodes.keys().next().value;
    if (typeof oldestKey !== 'string') break;
    prewarmedEpisodes.delete(oldestKey);
  }
  prewarmedEpisodes.set(entry.key, entry);
}

function extractFirstMasterVariantUrl(
  masterText: string,
  baseUrl: string,
): string | null {
  const lines = masterText.split(/\r?\n/);
  let expectVariantUri = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXT-X-STREAM-INF')) {
      expectVariantUri = true;
      continue;
    }
    if (expectVariantUri && !line.startsWith('#')) {
      try {
        return new URL(line, baseUrl).toString();
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function prewarmHlsIntoRollingCache(
  manifestUrl: string,
  signal?: AbortSignal,
): Promise<boolean> {
  if (typeof fetch !== 'function' || signal?.aborted) return false;
  if (typeof document !== 'undefined' && document.documentElement?.dataset?.avplayActive === 'true') {
    return false;
  }

  try {
    const manifestRes = await fetch(manifestUrl, { signal });
    if (!manifestRes.ok || signal?.aborted) return false;

    let playlistText = await manifestRes.text();
    let mediaPlaylistUrl = manifestUrl;

    if (playlistText.includes('#EXT-X-STREAM-INF')) {
      const variantUrl = extractFirstMasterVariantUrl(playlistText, manifestUrl);
      if (variantUrl && !signal?.aborted) {
        const variantRes = await fetch(variantUrl, { signal });
        if (variantRes.ok && !signal?.aborted) {
          playlistText = await variantRes.text();
          mediaPlaylistUrl = variantUrl;
        }
      }
    }

    if (playlistText.includes('#EXT-X-BYTERANGE')) return false;

    const segments = parseHlsMediaPlaylistSegments(playlistText, mediaPlaylistUrl);
    if (segments.length === 0 || signal?.aborted) return false;

    const targetSegments = segments.slice(0, HLS_PREWARM_SEGMENT_COUNT);
    const cachedCount = await getSharedHlsRollingCache().prefetchUrls(
      targetSegments,
      signal,
    );
    return cachedCount > 0 || targetSegments.some((u) => getSharedHlsRollingCache().has(u));
  } catch {
    return false;
  }
}

const FORBIDDEN_PREWARM_HEADERS = new Set([
  'user-agent',
  'referer',
  'origin',
  'host',
  'cookie',
  'connection',
  'content-length',
]);

function filterSafePrewarmHeaders(headers?: Record<string, string>): Record<string, string> {
  const safe: Record<string, string> = {};
  if (!headers) return safe;
  for (const [key, val] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (
      FORBIDDEN_PREWARM_HEADERS.has(lower) ||
      lower.startsWith('sec-') ||
      lower.startsWith('proxy-')
    ) {
      continue;
    }
    safe[key] = val;
  }
  return safe;
}

async function prewarmDirectRange(
  streamUrl: string,
  headers?: Record<string, string>,
  signal?: AbortSignal,
): Promise<boolean> {
  if (typeof fetch !== 'function' || signal?.aborted) return false;

  try {
    const res = await fetch(streamUrl, {
      headers: {
        ...filterSafePrewarmHeaders(headers),
        Range: 'bytes=0-1048575',
      },
      signal,
    });
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      return false;
    }
    void res.body?.cancel().catch(() => {});
    return true;
  } catch {
    // Safely ignore CORS or abort errors
    return false;
  }
}

export async function prewarmNextEpisode(
  opts: PrewarmNextEpisodeOptions,
): Promise<PrewarmedEpisodeEntry | null> {
  const { key, resolveStreams, preferredAudioMode, signal } = opts;
  if (!key || signal?.aborted) return null;

  const existing = prewarmedEpisodes.get(key);
  if (existing) {
    return existing;
  }

  let task = inFlightPrewarms.get(key);
  if (!task) {
    task = (async (): Promise<PrewarmedEpisodeEntry | null> => {
      try {
        const rawStreams = await resolveStreams();

        const streams = Array.isArray(rawStreams)
          ? rawStreams.filter((s) => isHttpUrl(s?.url))
          : [];
        const bestStream = pickBestStream(streams, preferredAudioMode);

        let strategy: PrewarmStrategy = 'metadata-only';

        if (bestStream) {
          if (isNativeDownloadPluginAvailable()) {
            const nativeRes = await startNativePreDownload({
              url: bestStream.url,
              headers: bestStream.headers,
              maxBytes: NATIVE_PREWARM_MAX_BYTES,
            });
            if (nativeRes.started) {
              strategy = 'native-android';
            }
          } else if (isHlsStream(bestStream)) {
            const warmed = await prewarmHlsIntoRollingCache(bestStream.url);
            if (warmed) {
              strategy = 'hls-rolling-cache';
            }
          } else {
            const warmed = await prewarmDirectRange(
              bestStream.url,
              bestStream.headers,
            );
            if (warmed) {
              strategy = 'range-warmup';
            }
          }
        }

        const entry: PrewarmedEpisodeEntry = {
          key,
          streams,
          bestStream,
          prewarmedAt: Date.now(),
          strategy,
        };
        storePrewarmedEntry(entry);
        return entry;
      } catch {
        return null;
      } finally {
        inFlightPrewarms.delete(key);
      }
    })();

    inFlightPrewarms.set(key, task);
  }

  const result = await task;
  return signal?.aborted ? null : result;
}

export function getPrewarmedEpisode(key: string): PrewarmedEpisodeEntry | null {
  return prewarmedEpisodes.get(key) ?? null;
}

export function clearPrewarmedEpisodes(): void {
  prewarmedEpisodes.clear();
  inFlightPrewarms.clear();
}
