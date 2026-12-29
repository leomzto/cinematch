import { getTmdbPosterUrl } from '@/lib/api';
import { getCinestreamAddonStreams } from '@/lib/cinestream-addons-api';
import { isSourcePtBrAudio, type CinestreamSource } from '@/lib/cinestream-api';
import {
  cancelOfflineDownload,
  deleteOfflineDownload,
  isOfflineDownloadSupported,
  listOfflineDownloads,
  startOfflineDownload,
  subscribeOfflineDownloadProgress,
  type OfflineDownloadItem,
} from '@/lib/native-downloads';

export const SMART_DOWNLOAD_STORAGE_KEY = 'claquet:smart-downloads-v1';
export const QUICK_DOWNLOAD_QUEUE_EVENT = 'claquet:quick-download-queue';

export interface SmartDownloadSettings {
  enabled: boolean;
  autoDeleteWatched: boolean;
  wifiOnly: boolean;
  aheadCount: number;
}

export const DEFAULT_SMART_DOWNLOAD_SETTINGS: SmartDownloadSettings = {
  enabled: true,
  autoDeleteWatched: true,
  wifiOnly: true,
  aheadCount: 1,
};

export type QuickDownloadAudioMode = 'dublado' | 'legendado';
export type QuickDownloadQuality = '4K' | '1080p' | '720p';

export interface QuickDownloadPrefs {
  preferredAudioMode?: QuickDownloadAudioMode;
  defaultQuality?: QuickDownloadQuality;
}

export interface QuickMovieDownloadOptions extends QuickDownloadPrefs {
  contentId: number | string;
  title: string;
  posterUrl?: string;
  posterPath?: string | null;
}

export interface QuickSeriesEpisodeInput {
  episodeNumber: number;
  title?: string;
}

export interface QuickSeriesDownloadOptions extends QuickDownloadPrefs {
  contentId: number | string;
  title: string;
  posterUrl?: string;
  posterPath?: string | null;
  seasonNumber: number;
  episodes: QuickSeriesEpisodeInput[];
}

export interface QuickDownloadQueueEntry {
  key: string;
  contentId: string;
  title: string;
  posterUrl?: string;
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle?: string;
  preferredAudioMode?: QuickDownloadAudioMode;
  defaultQuality?: QuickDownloadQuality;
  status: 'pending' | 'downloading' | 'paused' | 'completed' | 'failed';
  downloadId?: string;
  error?: string;
}

export interface QuickDownloadQueueState {
  paused: boolean;
  active: QuickDownloadQueueEntry | null;
  pending: QuickDownloadQueueEntry[];
  completedCount: number;
  failedCount: number;
}

export interface QuickDownloadResult {
  ok: boolean;
  item?: OfflineDownloadItem;
  error?: string;
}

export interface SmartNextEpisodeOptions extends QuickDownloadPrefs {
  contentId: number | string;
  title: string;
  posterUrl?: string;
  seasonNumber: number;
  episodeNumber: number;
  nextEpisodeNumber?: number;
  episodes?: QuickSeriesEpisodeInput[];
}

export function loadSmartDownloadSettings(): SmartDownloadSettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_SMART_DOWNLOAD_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(SMART_DOWNLOAD_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SMART_DOWNLOAD_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<SmartDownloadSettings>;
    const ahead = Number(parsed.aheadCount);
    return {
      enabled:
        typeof parsed.enabled === 'boolean'
          ? parsed.enabled
          : DEFAULT_SMART_DOWNLOAD_SETTINGS.enabled,
      autoDeleteWatched:
        typeof parsed.autoDeleteWatched === 'boolean'
          ? parsed.autoDeleteWatched
          : DEFAULT_SMART_DOWNLOAD_SETTINGS.autoDeleteWatched,
      wifiOnly:
        typeof parsed.wifiOnly === 'boolean'
          ? parsed.wifiOnly
          : DEFAULT_SMART_DOWNLOAD_SETTINGS.wifiOnly,
      aheadCount:
        Number.isFinite(ahead) && ahead >= 1 && ahead <= 5
          ? Math.round(ahead)
          : DEFAULT_SMART_DOWNLOAD_SETTINGS.aheadCount,
    };
  } catch {
    return { ...DEFAULT_SMART_DOWNLOAD_SETTINGS };
  }
}

export function saveSmartDownloadSettings(
  next: Partial<SmartDownloadSettings>,
): SmartDownloadSettings {
  const merged: SmartDownloadSettings = {
    ...loadSmartDownloadSettings(),
    ...next,
  };
  merged.aheadCount = Math.min(5, Math.max(1, Math.round(merged.aheadCount || 1)));
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SMART_DOWNLOAD_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // Ignore storage quota errors
    }
  }
  return merged;
}

function normalizeQualityRank(source: CinestreamSource): number {
  const raw = `${source.quality ?? ''} ${source.label ?? ''} ${source.url ?? ''}`.toUpperCase();
  if (raw.includes('4K') || raw.includes('2160P')) return 3;
  if (raw.includes('1080P') || raw.includes('FHD')) return 2;
  if (raw.includes('720P') || raw.includes('HD')) return 1;
  return 0;
}

function targetQualityRank(quality?: QuickDownloadQuality): number {
  if (quality === '4K') return 3;
  if (quality === '1080p') return 2;
  if (quality === '720p') return 1;
  return 2;
}

export function pickBestDownloadSource(
  sources: CinestreamSource[],
  prefs: QuickDownloadPrefs = {},
): CinestreamSource | null {
  const directSources = (sources ?? []).filter(
    (src) =>
      src &&
      src.format !== 'IFRAME' &&
      src.kind !== 'OFFICIAL_LINK' &&
      typeof src.url === 'string' &&
      /^https?:\/\//i.test(src.url),
  );
  if (directSources.length === 0) return null;

  const targetRank = targetQualityRank(prefs.defaultQuality);
  const wantDubbed = prefs.preferredAudioMode === 'dublado';
  const wantSubbed = prefs.preferredAudioMode === 'legendado';

  const scoreSource = (src: CinestreamSource): number => {
    let score = 0;

    // Formato: MP4 direto é ideal para download offline, seguido de HLS e DASH
    if (src.format === 'MP4') score += 40;
    else if (src.format === 'HLS') score += 28;
    else if (src.format === 'DASH') score += 12;

    // Preferência de áudio
    const isDubbed = isSourcePtBrAudio(src);
    if (wantDubbed && isDubbed) score += 30;
    else if (wantSubbed && !isDubbed) score += 24;
    else if (!prefs.preferredAudioMode && isDubbed) score += 8;

    // Proximidade da qualidade desejada
    const rank = normalizeQualityRank(src);
    if (rank > 0) {
      if (rank === targetRank) score += 20;
      else if (rank < targetRank) score += 14 - (targetRank - rank) * 3;
      else score += 10 - (rank - targetRank) * 2;
    }

    return score;
  };

  return [...directSources].sort((a, b) => scoreSource(b) - scoreSource(a))[0] ?? null;
}

export async function startQuickMovieDownload(
  opts: QuickMovieDownloadOptions,
): Promise<QuickDownloadResult> {
  const supported = await isOfflineDownloadSupported();
  if (!supported) {
    return {
      ok: false,
      error: 'Downloads offline disponíveis apenas no Claquet Android Mobile (.apk).',
    };
  }

  try {
    const streams = await getCinestreamAddonStreams(opts.contentId);
    const best = pickBestDownloadSource(streams.playableSources ?? [], {
      preferredAudioMode: opts.preferredAudioMode,
      defaultQuality: opts.defaultQuality,
    });
    if (!best) {
      return {
        ok: false,
        error: 'Nenhuma fonte MP4/HLS direta disponível para download deste filme.',
      };
    }

    const resolvedPosterUrl =
      opts.posterUrl ??
      (opts.posterPath ? getTmdbPosterUrl(opts.posterPath, 'w342') : undefined);

    const item = await startOfflineDownload({
      url: best.url,
      title: opts.title,
      posterUrl: resolvedPosterUrl,
      contentId: String(opts.contentId),
      mediaType: 'movie',
      format: best.format,
    });
    if (item.status === 'failed') {
      return { ok: false, item, error: item.error ?? 'Falha ao iniciar download.' };
    }
    return { ok: true, item };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao buscar fontes para download.',
    };
  }
}

// --- Fila sequencial controlada para downloads de séries ---

let queuePaused = false;
let queueRunning = false;
let activeEntry: QuickDownloadQueueEntry | null = null;
let pendingEntries: QuickDownloadQueueEntry[] = [];
let completedCount = 0;
let failedCount = 0;
const queueListeners = new Set<(state: QuickDownloadQueueState) => void>();

export function getQuickDownloadQueueState(): QuickDownloadQueueState {
  return {
    paused: queuePaused,
    active: activeEntry ? { ...activeEntry } : null,
    pending: pendingEntries.map((entry) => ({ ...entry })),
    completedCount,
    failedCount,
  };
}

function emitQueueState() {
  const snapshot = getQuickDownloadQueueState();
  for (const listener of queueListeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore listener errors
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(
        new CustomEvent<QuickDownloadQueueState>(QUICK_DOWNLOAD_QUEUE_EVENT, {
          detail: snapshot,
        }),
      );
    } catch {
      // Ignore environments without CustomEvent
    }
  }
}

export function subscribeQuickDownloadQueue(
  listener: (state: QuickDownloadQueueState) => void,
): () => void {
  queueListeners.add(listener);
  return () => {
    queueListeners.delete(listener);
  };
}

function waitForDownloadCompletion(downloadId: string): Promise<'completed' | 'failed' | 'cancelled'> {
  return new Promise((resolve) => {
    let settled = false;
    let unsubscribe = () => {};
    const finish = (status: 'completed' | 'failed' | 'cancelled') => {
      if (settled) return;
      settled = true;
      clearTimeout(safetyTimer);
      unsubscribe();
      resolve(status);
    };

    const safetyTimer = setTimeout(() => {
      finish('completed');
    }, 30 * 60 * 1000);

    unsubscribe = subscribeOfflineDownloadProgress((item) => {
      if (item.id !== downloadId) return;
      if (item.status === 'completed' || item.status === 'failed' || item.status === 'cancelled') {
        finish(item.status);
      }
    });
  });
}

async function processQuickDownloadQueue(): Promise<void> {
  if (queueRunning || queuePaused) return;
  queueRunning = true;

  try {
    while (!queuePaused && pendingEntries.length > 0) {
      const next = pendingEntries.shift()!;
      activeEntry = { ...next, status: 'downloading' };
      emitQueueState();

      try {
        const streams = await getCinestreamAddonStreams(next.contentId, {
          season: next.seasonNumber,
          episode: next.episodeNumber,
        });
        const best = pickBestDownloadSource(streams.playableSources ?? [], {
          preferredAudioMode: next.preferredAudioMode,
          defaultQuality: next.defaultQuality,
        });

        if (!best) {
          failedCount += 1;
          activeEntry = null;
          emitQueueState();
          continue;
        }

        const subtitleLabel = next.episodeTitle
          ? `T${next.seasonNumber}:E${next.episodeNumber} · ${next.episodeTitle}`
          : `T${next.seasonNumber}:E${next.episodeNumber}`;

        const started = await startOfflineDownload({
          url: best.url,
          title: next.title,
          subtitle: subtitleLabel,
          posterUrl: next.posterUrl,
          contentId: next.contentId,
          mediaType: 'tv',
          season: next.seasonNumber,
          episode: next.episodeNumber,
          format: best.format,
        });

        if (started.status === 'failed') {
          failedCount += 1;
          activeEntry = null;
          emitQueueState();
          continue;
        }

        if (activeEntry) {
          activeEntry = { ...activeEntry, downloadId: started.id };
          emitQueueState();
        }

        if (started.status === 'completed') {
          completedCount += 1;
        } else {
          const finalStatus = await waitForDownloadCompletion(started.id);
          if (finalStatus === 'completed') completedCount += 1;
          else if (finalStatus === 'failed') failedCount += 1;
        }
      } catch {
        failedCount += 1;
      } finally {
        activeEntry = null;
        emitQueueState();
      }
    }
  } finally {
    queueRunning = false;
  }
}

export async function startQuickSeriesDownload(
  opts: QuickSeriesDownloadOptions,
): Promise<{ enqueued: number; state: QuickDownloadQueueState }> {
  const supported = await isOfflineDownloadSupported();
  if (!supported || !opts.episodes.length) {
    return { enqueued: 0, state: getQuickDownloadQueueState() };
  }

  const contentIdStr = String(opts.contentId);
  const existingKeys = new Set<string>([
    ...(activeEntry ? [activeEntry.key] : []),
    ...pendingEntries.map((item) => item.key),
  ]);

  const resolvedPosterUrl =
    opts.posterUrl ??
    (opts.posterPath ? getTmdbPosterUrl(opts.posterPath, 'w342') : undefined);

  let enqueued = 0;
  for (const ep of opts.episodes) {
    const key = `${contentIdStr}:S${opts.seasonNumber}:E${ep.episodeNumber}`;
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    pendingEntries.push({
      key,
      contentId: contentIdStr,
      title: opts.title,
      posterUrl: resolvedPosterUrl,
      seasonNumber: opts.seasonNumber,
      episodeNumber: ep.episodeNumber,
      episodeTitle: ep.title,
      preferredAudioMode: opts.preferredAudioMode,
      defaultQuality: opts.defaultQuality,
      status: 'pending',
    });
    enqueued += 1;
  }

  queuePaused = false;
  emitQueueState();
  void processQuickDownloadQueue();
  return { enqueued, state: getQuickDownloadQueueState() };
}

export function pauseQuickDownloadQueue(): QuickDownloadQueueState {
  queuePaused = true;
  if (activeEntry) {
    activeEntry = { ...activeEntry, status: 'paused' };
  }
  emitQueueState();
  return getQuickDownloadQueueState();
}

export function resumeQuickDownloadQueue(): QuickDownloadQueueState {
  queuePaused = false;
  if (activeEntry) {
    activeEntry = { ...activeEntry, status: 'downloading' };
  }
  emitQueueState();
  void processQuickDownloadQueue();
  return getQuickDownloadQueueState();
}

export async function cancelQuickDownloadQueue(): Promise<QuickDownloadQueueState> {
  queuePaused = false;
  const activeId = activeEntry?.downloadId;
  activeEntry = null;
  pendingEntries = [];
  completedCount = 0;
  failedCount = 0;
  emitQueueState();
  if (activeId) {
    try {
      await cancelOfflineDownload(activeId);
    } catch {
      // Ignore native cancel errors
    }
  }
  return getQuickDownloadQueueState();
}

function isCellularConnection(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & {
    connection?: { type?: string; saveData?: boolean };
  };
  return nav.connection?.type === 'cellular' || Boolean(nav.connection?.saveData);
}

export async function triggerSmartNextEpisodeDownload(
  opts: SmartNextEpisodeOptions,
): Promise<{ triggered: boolean; reason?: string; enqueued?: number }> {
  const settings = loadSmartDownloadSettings();
  if (!settings.enabled) {
    return { triggered: false, reason: 'disabled' };
  }

  const supported = await isOfflineDownloadSupported();
  if (!supported) {
    return { triggered: false, reason: 'unsupported' };
  }

  const contentIdStr = String(opts.contentId);
  const existingDownloads = await listOfflineDownloads();

  if (settings.autoDeleteWatched) {
    const watchedMatches = existingDownloads.filter(
      (item) =>
        item.status === 'completed' &&
        item.contentId === contentIdStr &&
        item.season === opts.seasonNumber &&
        item.episode === opts.episodeNumber,
    );
    for (const item of watchedMatches) {
      await deleteOfflineDownload(item.id).catch(() => {});
    }
  }

  if (settings.wifiOnly && isCellularConnection()) {
    return { triggered: false, reason: 'wifi-only' };
  }

  const startEp = opts.nextEpisodeNumber ?? opts.episodeNumber + 1;
  const ahead = Math.max(1, settings.aheadCount);
  const candidateEpisodes: QuickSeriesEpisodeInput[] = [];

  for (let idx = 0; idx < ahead; idx += 1) {
    const targetEp = startEp + idx;
    const matched = opts.episodes?.find((ep) => ep.episodeNumber === targetEp);
    if (opts.episodes && opts.episodes.length > 0 && !matched) {
      continue;
    }
    const alreadyDownloaded = existingDownloads.some(
      (item) =>
        item.contentId === contentIdStr &&
        item.season === opts.seasonNumber &&
        item.episode === targetEp &&
        (item.status === 'completed' ||
          item.status === 'downloading' ||
          item.status === 'queued'),
    );
    if (!alreadyDownloaded) {
      candidateEpisodes.push(matched ?? { episodeNumber: targetEp });
    }
  }

  if (candidateEpisodes.length === 0) {
    return { triggered: false, reason: 'already-downloaded' };
  }

  const res = await startQuickSeriesDownload({
    contentId: opts.contentId,
    title: opts.title,
    posterUrl: opts.posterUrl,
    seasonNumber: opts.seasonNumber,
    episodes: candidateEpisodes,
    preferredAudioMode: opts.preferredAudioMode,
    defaultQuality: opts.defaultQuality,
  });

  return { triggered: res.enqueued > 0, enqueued: res.enqueued };
}
