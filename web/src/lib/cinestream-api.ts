import { apiRequest } from './api';
import type { ContentDetailDto, ContentType } from './types';

export type CinestreamFormat = 'HLS' | 'DASH' | 'MP4' | 'IFRAME';
export type CinestreamSourceKind = 'DIRECT_PLAYBACK' | 'OFFICIAL_LINK';

export interface CinestreamAudioTrack {
  code: string;
  label: string;
  isDubbed: boolean;
  isDefault?: boolean;
}

export interface CinestreamSubtitleTrack {
  code: string;
  label: string;
  format: 'vtt' | 'srt' | 'embedded';
  url?: string;
  isDefault?: boolean;
}

export interface CinestreamSource {
  providerId: string;
  providerName: string;
  addonName?: string;
  kind: CinestreamSourceKind;
  format: CinestreamFormat;
  url: string;
  quality?: string;
  label?: string;
  hasPtBrAudio?: boolean;
  audioTracks: CinestreamAudioTrack[];
  subtitleTracks: CinestreamSubtitleTrack[];
  requiresSubscription?: boolean;
  price?: number | null;
  country?: string;
}

export interface ClientStreamRequestSpec {
  addonId: string;
  addonKey: string;
  addonName: string;
  requestUrls: string[];
}

export interface CinestreamProviderHealth {
  id: string;
  name: string;
  kind: CinestreamSourceKind;
  priority: number;
  configured: boolean;
  formats: CinestreamFormat[];
  reason?: string;
}

export interface CinestreamProviderError {
  providerId: string;
  providerName: string;
  message: string;
}

export interface CinestreamCatalogItem {
  id: number;
  tmdbId: number;
  type: ContentType;
  title: string;
  originalTitle: string;
  overview: string | null;
  releaseYear: number | null;
  releaseDate: string | null;
  runtimeMinutes: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  tmdbRating: number | null;
  imdbRating: number | null;
  effectiveBrAge: number | null;
  genres: Array<{ id: number; name: string }>;
  hasDirectPlayback: boolean;
  hasPtBrSubtitles: boolean;
  hasPtBrAudio: boolean;
  officialLinksCount: number;
  trailerKey?: string | null;
}

export interface CinestreamCatalogShelf {
  id: string;
  title: string;
  subtitle?: string;
  items: CinestreamCatalogItem[];
}

export interface CinestreamCatalogResponse {
  hero: CinestreamCatalogItem | null;
  shelves: CinestreamCatalogShelf[];
  searchResults?: CinestreamCatalogItem[];
  genres: Array<{ id: number; name: string }>;
  providers: CinestreamProviderHealth[];
  selectedProviderId?: string | null;
  providerErrors: CinestreamProviderError[];
}

export interface CinestreamEpisodeInfo {
  id?: number;
  episodeNumber: number;
  name: string;
  overview: string | null;
  airDate: string | null;
  runtimeMinutes: number | null;
  stillPath: string | null;
  tmdbRating: number | null;
}

export interface CinestreamSeasonInfo {
  seasonNumber: number;
  name: string | null;
  airDate: string | null;
  episodeCount: number;
  posterPath: string | null;
  episodes: CinestreamEpisodeInfo[];
}

export interface CinestreamAggregatedSources {
  directSources: CinestreamSource[];
  officialLinks: CinestreamSource[];
  hasDirectPlayback: boolean;
  hasPtBrAudio: boolean;
  hasPtBrSubtitles: boolean;
  meetsPtBrSubtitleRequirement: boolean;
  audioNotice: string;
  availableAudioLanguages: Array<{ code: string; label: string; isDubbed: boolean }>;
  availableSubtitleLanguages: Array<{ code: string; label: string }>;
  providerErrors: CinestreamProviderError[];
}

export interface CinestreamTrailerInfo {
  key: string;
  name: string | null;
  language: string | null;
  kind: string | null;
}

export interface CinestreamTitleDetailResponse {
  content: ContentDetailDto;
  trailer?: CinestreamTrailerInfo | null;
  seasons: CinestreamSeasonInfo[];
  sources: CinestreamAggregatedSources;
  providers: CinestreamProviderHealth[];
  providerErrors: CinestreamProviderError[];
}

export function pickBestTrailer(
  videos?: Array<{ site?: string | null; key?: string | null; name?: string | null; kind?: string | null; language?: string | null }>,
): CinestreamTrailerInfo | null {
  if (!Array.isArray(videos) || videos.length === 0) return null;
  const yt = videos.filter((v) => v?.key && (!v.site || v.site.toLowerCase() === 'youtube'));
  if (yt.length === 0) return null;
  const score = (v: (typeof yt)[number]): number => {
    const lang = (v.language ?? '').toLowerCase();
    const kind = (v.kind ?? '').toLowerCase();
    const isPt = lang === 'pt-br' || lang === 'pt';
    const isEn = lang === 'en-us' || lang === 'en';
    const isTrailer = kind.includes('trailer');
    const isTeaser = kind.includes('teaser');
    if (isPt && isTrailer) return 100;
    if (isPt && isTeaser) return 90;
    if (isPt) return 80;
    if (isEn && isTrailer) return 70;
    if (isEn && isTeaser) return 60;
    if (isEn) return 50;
    if (isTrailer) return 40;
    return 10;
  };
  const best = [...yt].sort((a, b) => score(b) - score(a))[0];
  if (!best?.key) return null;
  return {
    key: best.key,
    name: best.name ?? null,
    language: best.language ?? null,
    kind: best.kind ?? null,
  };
}

/** Todas as chaves YouTube (sem duplicatas), ordenadas por prioridade PT-BR/trailer, para fallback. */
export function listTrailerKeys(
  videos?: Array<{ site?: string | null; key?: string | null; kind?: string | null; language?: string | null }>,
): string[] {
  if (!Array.isArray(videos)) return [];
  const rank = (v: { kind?: string | null; language?: string | null }): number => {
    const lang = (v.language ?? '').toLowerCase();
    const kind = (v.kind ?? '').toLowerCase();
    const pt = lang === 'pt-br' || lang === 'pt' ? 2 : lang.startsWith('en') ? 1 : 0;
    const k = kind.includes('trailer') ? 2 : kind.includes('teaser') ? 1 : 0;
    return pt * 10 + k;
  };
  const yt = videos.filter(
    (v): v is typeof v & { key: string } => Boolean(v?.key) && (!v.site || v.site.toLowerCase() === 'youtube'),
  );
  const sorted = [...yt].sort((a, b) => rank(b) - rank(a));
  return Array.from(new Set(sorted.map((v) => v.key)));
}

export interface CinestreamContinueWatchingEntry {
  userId?: string | null;
  contentId: number;
  type: ContentType;
  title: string;
  posterPath: string | null;
  backdropPath: string | null;
  seasonNumber?: number;
  episodeNumber?: number;
  positionSeconds: number;
  durationSeconds: number;
  completed?: boolean;
  updatedAt: string;
  platform?: string;
  watchedAt?: string;
  clientUpdatedAt?: number;
  deviceId?: string;
  seriesCompletionPercent?: number;
  watchedEpisodesCount?: number;
  totalAiredEpisodes?: number;
  seriesStatus?: 'WATCHING' | 'WANT_TO_WATCH' | 'PAUSED' | 'COMPLETED' | 'ABANDONED' | null;
}

const PROGRESS_STORAGE_KEY = 'cinematch:cinestream-progress-v1';
const REMOVED_PROGRESS_STORAGE_KEY = 'cinematch:cinestream-removed-progress-v1';
const DEVICE_ID_STORAGE_KEY = 'claquet_device_id';
const OUTBOX_STORAGE_KEY = 'claquet_progress_outbox';

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.trim().length > 0) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return 'web-ephemeral';
  }
}

interface ProgressOutboxItem {
  key: string;
  entry: CinestreamContinueWatchingEntry;
  clientUpdatedAt: number;
  deviceId: string;
}

function loadProgressOutbox(): ProgressOutboxItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ProgressOutboxItem[]) : [];
  } catch {
    return [];
  }
}

function saveProgressOutbox(items: ProgressOutboxItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(OUTBOX_STORAGE_KEY);
    } else {
      window.localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(items.slice(0, 50)));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function enqueueProgressOutbox(
  entry: CinestreamContinueWatchingEntry,
  clientUpdatedAt: number,
  deviceId: string,
): void {
  const key = progressEntryKey(entry);
  const current = loadProgressOutbox().filter((item) => item.key !== key);
  saveProgressOutbox([{ key, entry, clientUpdatedAt, deviceId }, ...current]);
}

function removeFromProgressOutbox(key: string): void {
  const current = loadProgressOutbox();
  const next = current.filter((item) => item.key !== key);
  if (next.length !== current.length) {
    saveProgressOutbox(next);
  }
}

function purgeContentFromProgressOutbox(contentId: number): void {
  const current = loadProgressOutbox();
  const next = current.filter((item) => item.entry.contentId !== contentId);
  if (next.length !== current.length) {
    saveProgressOutbox(next);
  }
}

export function compareContinueWatchingOrder(
  a: CinestreamContinueWatchingEntry,
  b: CinestreamContinueWatchingEntry,
): number {
  const tsA = Number.isFinite(Date.parse(a.updatedAt)) ? Date.parse(a.updatedAt) : 0;
  const tsB = Number.isFinite(Date.parse(b.updatedAt)) ? Date.parse(b.updatedAt) : 0;
  if (tsB !== tsA) return tsB - tsA;
  if (b.contentId !== a.contentId) return b.contentId - a.contentId;
  const seasonDiff = (b.seasonNumber ?? 0) - (a.seasonNumber ?? 0);
  if (seasonDiff !== 0) return seasonDiff;
  return (b.episodeNumber ?? 0) - (a.episodeNumber ?? 0);
}

function removedProgressKey(contentId: number, userId?: string | null): string {
  return `${userId ?? 'anon'}:${contentId}`;
}

function loadRemovedProgressMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(REMOVED_PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, string>;
  } catch {
    return {};
  }
}

function markRemovedProgress(contentId: number, userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const map = loadRemovedProgressMap();
    map[removedProgressKey(contentId, userId)] = new Date().toISOString();
    const entries = Object.entries(map)
      .sort((a, b) => b[1].localeCompare(a[1]))
      .slice(0, 100);
    window.localStorage.setItem(REMOVED_PROGRESS_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors
  }
}

function clearRemovedProgress(contentId: number, userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const map = loadRemovedProgressMap();
    const key = removedProgressKey(contentId, userId);
    if (key in map) {
      delete map[key];
      window.localStorage.setItem(REMOVED_PROGRESS_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export async function getCinestreamCatalog(params: {
  type?: 'ALL' | ContentType;
  q?: string;
  genreId?: number;
  providerId?: string;
  streamingCatalogId?: string;
  source?: 'providers' | 'tmdb';
  page?: number;
  limit?: number;
  onlyPtBrSubtitles?: boolean;
} = {}): Promise<CinestreamCatalogResponse> {
  const qs = new URLSearchParams();
  if (params.type) qs.set('type', params.type);
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.genreId) qs.set('genreId', String(params.genreId));
  if (params.providerId) qs.set('providerId', params.providerId);
  if (params.streamingCatalogId) qs.set('streamingCatalogId', params.streamingCatalogId);
  if (params.source) qs.set('source', params.source);
  if (params.page && params.page > 1) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.onlyPtBrSubtitles) qs.set('onlyPtBrSubtitles', 'true');
  const suffix = qs.toString();
  return apiRequest<CinestreamCatalogResponse>(`/cinestream/catalog${suffix ? `?${suffix}` : ''}`);
}

export async function getCinestreamTitleDetail(
  contentId: number | string,
  params: { season?: number; episode?: number; providerId?: string } = {},
): Promise<CinestreamTitleDetailResponse> {
  const qs = new URLSearchParams();
  if (typeof params.season === 'number') qs.set('season', String(params.season));
  if (typeof params.episode === 'number') qs.set('episode', String(params.episode));
  if (params.providerId) qs.set('providerId', params.providerId);
  const suffix = qs.toString();
  return apiRequest<CinestreamTitleDetailResponse>(
    `/cinestream/titles/${contentId}${suffix ? `?${suffix}` : ''}`,
  );
}

function matchesUserScope(entryUserId: string | null | undefined, queryUserId: string | null | undefined): boolean {
  if (queryUserId === undefined || entryUserId === undefined) return true;
  return entryUserId === (queryUserId ?? null);
}

function loadRawPlaybackProgressList(
  userId?: string | null,
): CinestreamContinueWatchingEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is CinestreamContinueWatchingEntry =>
          Boolean(item) &&
          typeof (item as CinestreamContinueWatchingEntry).contentId === 'number' &&
          typeof (item as CinestreamContinueWatchingEntry).title === 'string' &&
          matchesUserScope((item as CinestreamContinueWatchingEntry).userId, userId),
      )
      .sort(compareContinueWatchingOrder);
  } catch {
    return [];
  }
}

export function loadContinueWatchingList(
  userId?: string | null,
): CinestreamContinueWatchingEntry[] {
  const sorted = loadRawPlaybackProgressList(userId);
  const seenContentIds = new Set<number>();
  const deduplicated: CinestreamContinueWatchingEntry[] = [];

  for (const entry of sorted) {
    if (seenContentIds.has(entry.contentId)) continue;
    seenContentIds.add(entry.contentId);
    deduplicated.push(entry);
  }

  return deduplicated;
}

export function getSavedPlaybackProgress(
  contentId: number,
  seasonNumber?: number,
  episodeNumber?: number,
  userId?: string | null,
): CinestreamContinueWatchingEntry | null {
  const list = loadRawPlaybackProgressList(userId);
  return (
    list.find(
      (entry) =>
        entry.contentId === contentId &&
        (seasonNumber === undefined || entry.seasonNumber === seasonNumber) &&
        (episodeNumber === undefined || entry.episodeNumber === episodeNumber),
    ) ?? null
  );
}

export function detectPlaybackPlatform(): string {
  if (typeof window === 'undefined') return 'Claquet Web';
  const win = window as Window & {
    tizen?: unknown;
    webOS?: unknown;
    webOSSystem?: unknown;
    PalmSystem?: unknown;
    Capacitor?: { getPlatform?: () => string };
    ClaquetNativeApp?: { isTv?: () => boolean; getFlavor?: () => string };
  };
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const dsPlatform =
    typeof document !== 'undefined' ? document.documentElement?.dataset?.tvPlatform : undefined;

  if (win.tizen || dsPlatform === 'tizen' || /Tizen/i.test(ua)) {
    return 'Claquet TV+ (Tizen)';
  }
  if (
    win.webOS ||
    win.webOSSystem ||
    win.PalmSystem ||
    dsPlatform === 'webos' ||
    /webOS|Web0S|NetCast/i.test(ua)
  ) {
    return 'Claquet TV+ (webOS)';
  }
  if (
    win.ClaquetNativeApp?.isTv?.() ||
    win.ClaquetNativeApp?.getFlavor?.() === 'tv' ||
    dsPlatform === 'android-tv' ||
    dsPlatform === 'androidtv' ||
    /Android.*TV|AFT[A-Z0-9]|BRAVIA|GoogleTV|SMART-TV|SmartTV/i.test(ua)
  ) {
    return 'Claquet TV+ (Android TV)';
  }
  const capPlatform = win.Capacitor?.getPlatform?.();
  if (
    capPlatform === 'android' ||
    win.ClaquetNativeApp?.getFlavor?.() === 'mobile' ||
    /Android/i.test(ua)
  ) {
    return 'Android Mobile';
  }
  if (capPlatform === 'ios' || /iPhone|iPad|iPod/i.test(ua)) {
    return 'iOS Mobile';
  }
  return 'Claquet Web';
}

export function savePlaybackProgress(entry: CinestreamContinueWatchingEntry): void {
  if (typeof window === 'undefined') return;
  clearRemovedProgress(entry.contentId, entry.userId ?? null);
  try {
    const normalizedEntry: CinestreamContinueWatchingEntry = {
      ...entry,
      platform: entry.platform ?? detectPlaybackPlatform(),
      watchedAt: entry.watchedAt ?? entry.updatedAt,
    };
    const current = loadRawPlaybackProgressList();
    const entryUserKey = normalizedEntry.userId ?? null;
    const filtered = current.filter(
      (item) =>
        !(
          (item.userId ?? null) === entryUserKey &&
          item.contentId === normalizedEntry.contentId &&
          item.seasonNumber === normalizedEntry.seasonNumber &&
          item.episodeNumber === normalizedEntry.episodeNumber
        ),
    );
    const next = [normalizedEntry, ...filtered].slice(0, 50);
    window.localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchRemotePlaybackProgress(): Promise<{
  items: CinestreamContinueWatchingEntry[];
  continueWatching: CinestreamContinueWatchingEntry[];
  dismissedContentIds?: number[];
}> {
  return apiRequest<{
    items: CinestreamContinueWatchingEntry[];
    continueWatching: CinestreamContinueWatchingEntry[];
    dismissedContentIds?: number[];
  }>('/cinestream/progress', { cache: 'no-store' });
}

export async function syncPlaybackProgressToServer(
  entry: CinestreamContinueWatchingEntry,
  options?: { keepalive?: boolean },
): Promise<{ item: CinestreamContinueWatchingEntry } | null> {
  const clientUpdatedAt = entry.clientUpdatedAt ?? Date.now();
  const deviceId = entry.deviceId ?? getOrCreateDeviceId();
  const key = progressEntryKey(entry);
  try {
    const result = await apiRequest<{ item: CinestreamContinueWatchingEntry }>(
      '/cinestream/progress',
      {
        method: 'PUT',
        keepalive: options?.keepalive,
        body: {
          contentId: entry.contentId,
          type: entry.type,
          title: entry.title,
          posterPath: entry.posterPath ?? null,
          backdropPath: entry.backdropPath ?? null,
          seasonNumber: entry.type === 'SERIES' ? (entry.seasonNumber ?? 0) : 0,
          episodeNumber: entry.type === 'SERIES' ? (entry.episodeNumber ?? 0) : 0,
          positionSeconds: Math.max(0, Math.round(entry.positionSeconds)),
          durationSeconds: Math.max(0, Math.round(entry.durationSeconds)),
          completed: Boolean(entry.completed),
          platform: entry.platform ?? detectPlaybackPlatform(),
          watchedAt: entry.watchedAt ?? entry.updatedAt,
          clientUpdatedAt,
          deviceId,
        },
      },
    );
    removeFromProgressOutbox(key);
    return result;
  } catch {
    enqueueProgressOutbox(entry, clientUpdatedAt, deviceId);
    return null;
  }
}

export async function flushProgressOutbox(options?: { keepalive?: boolean }): Promise<number> {
  const items = loadProgressOutbox();
  if (items.length === 0) return 0;
  let flushed = 0;
  for (const item of items) {
    const res = await syncPlaybackProgressToServer(
      {
        ...item.entry,
        clientUpdatedAt: item.clientUpdatedAt,
        deviceId: item.deviceId,
      },
      options,
    );
    if (res) {
      flushed += 1;
    }
  }
  return flushed;
}

let outboxOnlineListenerRegistered = false;
if (typeof window !== 'undefined' && !outboxOnlineListenerRegistered) {
  outboxOnlineListenerRegistered = true;
  window.addEventListener('online', () => {
    void flushProgressOutbox();
  });
}

function progressEntryKey(entry: CinestreamContinueWatchingEntry): string {
  const s = entry.type === 'SERIES' ? (entry.seasonNumber ?? 0) : 0;
  const e = entry.type === 'SERIES' ? (entry.episodeNumber ?? 0) : 0;
  return `${entry.contentId}:${s}:${e}`;
}

export function mergeRemotePlaybackProgress(
  userId: string,
  remoteItems: CinestreamContinueWatchingEntry[],
  dismissedContentIds: number[] = [],
): {
  continueWatching: CinestreamContinueWatchingEntry[];
  pendingSync: CinestreamContinueWatchingEntry[];
} {
  if (typeof window === 'undefined') {
    const dismissedSet = new Set(dismissedContentIds);
    const seen = new Set<number>();
    const continueWatching = remoteItems
      .filter((item) => {
        if (dismissedSet.has(item.contentId)) return false;
        if (seen.has(item.contentId)) return false;
        seen.add(item.contentId);
        return true;
      })
      .sort(compareContinueWatchingOrder);
    return { continueWatching, pendingSync: [] };
  }

  for (const dismissedId of dismissedContentIds) {
    markRemovedProgress(dismissedId, userId);
    purgeContentFromProgressOutbox(dismissedId);
  }

  const dismissedSet = new Set(dismissedContentIds);
  const allLocal = loadRawPlaybackProgressList();
  const otherUsersEntries = allLocal.filter((item) => (item.userId ?? null) !== userId);
  const localUserEntries = allLocal.filter(
    (item) => (item.userId ?? null) === userId && !dismissedSet.has(item.contentId),
  );
  const removedMap = loadRemovedProgressMap();

  const remoteMap = new Map<string, CinestreamContinueWatchingEntry>();
  let pendingDeletes: number[] = [];
  try {
    const rawPending = window.localStorage.getItem('cinematch:cinestream-pending-deletes-v1');
    if (rawPending) pendingDeletes = JSON.parse(rawPending) as number[];
  } catch {
    // ignore
  }
  if (pendingDeletes.length > 0) {
    for (const delId of pendingDeletes) {
      void deleteRemotePlaybackProgress(delId);
    }
  }
  for (const item of remoteItems) {
    if (pendingDeletes.includes(item.contentId) || dismissedSet.has(item.contentId)) {
      continue;
    }
    const removedAt = removedMap[removedProgressKey(item.contentId, userId)];
    if (removedAt && item.updatedAt.localeCompare(removedAt) <= 0) {
      continue;
    }
    remoteMap.set(progressEntryKey(item), { ...item, userId });
  }

  const mergedMap = new Map<string, CinestreamContinueWatchingEntry>(remoteMap);
  const pendingSync: CinestreamContinueWatchingEntry[] = [];

  for (const localItem of localUserEntries) {
    const key = progressEntryKey(localItem);
    const remoteItem = remoteMap.get(key);
    if (!remoteItem) {
      if (removedMap[removedProgressKey(localItem.contentId, userId)]) {
        continue;
      }
      mergedMap.set(key, localItem);
      if (pendingSync.length < 10) {
        pendingSync.push(localItem);
      }
      continue;
    }

    if (localItem.updatedAt.localeCompare(remoteItem.updatedAt) > 0) {
      mergedMap.set(key, localItem);
      if (pendingSync.length < 10) {
        pendingSync.push(localItem);
      }
    }
  }

  const nextUserEntries = Array.from(mergedMap.values()).sort(compareContinueWatchingOrder);
  const nextAll = [...nextUserEntries, ...otherUsersEntries]
    .sort(compareContinueWatchingOrder)
    .slice(0, 50);

  try {
    window.localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(nextAll));
  } catch {
    // Ignore storage quota errors
  }

  return {
    continueWatching: loadContinueWatchingList(userId),
    pendingSync,
  };
}

export function removePlaybackProgress(
  contentId: number,
  userId?: string | null,
): CinestreamContinueWatchingEntry[] {
  if (typeof window === 'undefined') return [];
  const normalizedUserId = userId ?? null;
  markRemovedProgress(contentId, normalizedUserId);
  purgeContentFromProgressOutbox(contentId);
  try {
    const current = loadRawPlaybackProgressList();
    const next = current.filter(
      (item) => !((item.userId ?? null) === normalizedUserId && item.contentId === contentId),
    );
    window.localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return loadContinueWatchingList(userId);
}

export async function deleteRemotePlaybackProgress(contentId: number): Promise<boolean> {
  try {
    await apiRequest<{ removed: boolean }>(`/cinestream/progress/${contentId}`, {
      method: 'DELETE',
    });
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('cinematch:cinestream-pending-deletes-v1');
        if (raw) {
          const parsed = (JSON.parse(raw) as number[]).filter((id) => id !== contentId);
          window.localStorage.setItem('cinematch:cinestream-pending-deletes-v1', JSON.stringify(parsed));
        }
      } catch {
        // ignore
      }
    }
    return true;
  } catch {
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('cinematch:cinestream-pending-deletes-v1');
        const list = raw ? (JSON.parse(raw) as number[]) : [];
        if (!list.includes(contentId)) {
          list.push(contentId);
          window.localStorage.setItem('cinematch:cinestream-pending-deletes-v1', JSON.stringify(list));
        }
      } catch {
        // ignore
      }
    }
    return false;
  }
}

export function isSourcePtBrAudio(source: CinestreamSource): boolean {
  if (source.hasPtBrAudio) return true;
  if (
    source.audioTracks?.some(
      (t) =>
        t.isDubbed ||
        /pt[-_]?br|^pt$|por|portugu[eê]s|dublado/i.test(`${t.code} ${t.label}`),
    )
  ) {
    return true;
  }
  const text = `${source.label ?? ''} ${source.providerName ?? ''}`.toLowerCase();
  return /\b(dublado|pt[-_]?br|portugu[eê]s|dual\s*[aá]udio|dub)\b/i.test(text);
}

export function partitionSourcesByPtBr(sources: CinestreamSource[]): {
  ptBrSources: CinestreamSource[];
  nonPtBrSources: CinestreamSource[];
  hasPtBrAudio: boolean;
} {
  const ptBrSources: CinestreamSource[] = [];
  const nonPtBrSources: CinestreamSource[] = [];
  for (const s of sources) {
    if (isSourcePtBrAudio(s)) {
      ptBrSources.push(s);
    } else {
      nonPtBrSources.push(s);
    }
  }
  return {
    ptBrSources,
    nonPtBrSources,
    hasPtBrAudio: ptBrSources.length > 0,
  };
}

export interface CinestreamIntroMarker {
  contentId: number;
  seasonNumber?: number;
  episodeNumber?: number;
  introStartSec: number;
  introEndSec: number;
  recapStartSec?: number | null;
  recapEndSec?: number | null;
  confidence?: number;
  votes?: number;
}

export interface TvRemoteCommand {
  id?: string;
  action: 'PLAY_TITLE' | 'PLAY_PAUSE' | 'SEEK_DELTA' | 'TOGGLE_SUBTITLES' | 'NEXT_EPISODE';
  contentId?: number;
  mediaType?: 'MOVIE' | 'SERIES';
  seasonNumber?: number;
  episodeNumber?: number;
  positionSeconds?: number;
  deltaSeconds?: number;
  createdAt?: string;
}

export async function fetchIntroMarkers(
  contentId: number,
  seasonNumber?: number,
  episodeNumber?: number,
): Promise<CinestreamIntroMarker | null> {
  if (!Number.isFinite(contentId) || contentId <= 0) return null;
  try {
    const query = new URLSearchParams();
    if (typeof seasonNumber === 'number' && Number.isFinite(seasonNumber)) {
      query.set('seasonNumber', String(seasonNumber));
    }
    if (typeof episodeNumber === 'number' && Number.isFinite(episodeNumber)) {
      query.set('episodeNumber', String(episodeNumber));
    }
    const qs = query.toString();
    const res = await apiRequest<{ marker?: CinestreamIntroMarker | null } | CinestreamIntroMarker | null>(
      `/cinestream/titles/${contentId}/intro-markers${qs ? `?${qs}` : ''}`,
      { cache: 'no-store' },
    );
    if (!res) return null;
    if (typeof res === 'object' && 'marker' in res) {
      return res.marker ?? null;
    }
    if (
      typeof res === 'object' &&
      typeof (res as CinestreamIntroMarker).introStartSec === 'number' &&
      typeof (res as CinestreamIntroMarker).introEndSec === 'number'
    ) {
      return res as CinestreamIntroMarker;
    }
    return null;
  } catch {
    return null;
  }
}

export async function submitIntroMarker(
  contentId: number,
  payload: {
    seasonNumber?: number;
    episodeNumber?: number;
    introStartSec: number;
    introEndSec: number;
    recapStartSec?: number | null;
    recapEndSec?: number | null;
  },
): Promise<CinestreamIntroMarker | null> {
  if (!Number.isFinite(contentId) || contentId <= 0) return null;
  try {
    const res = await apiRequest<{ marker?: CinestreamIntroMarker | null } | CinestreamIntroMarker | null>(
      `/cinestream/titles/${contentId}/intro-markers`,
      {
        method: 'POST',
        body: payload,
      },
    );
    if (!res) return null;
    if (typeof res === 'object' && 'marker' in res) {
      return res.marker ?? null;
    }
    return res as CinestreamIntroMarker;
  } catch {
    return null;
  }
}

export async function sendTvRemoteCommand(
  cmd: TvRemoteCommand,
): Promise<{ ok: boolean; command?: TvRemoteCommand } | null> {
  try {
    const res = await apiRequest<{ ok?: boolean; command?: TvRemoteCommand } | null>(
      '/cinestream/tv-remote/commands',
      {
        method: 'POST',
        body: cmd,
      },
    );
    if (!res) return null;
    return { ok: res.ok ?? true, command: res.command };
  } catch {
    return null;
  }
}

export async function pollTvRemoteCommands(): Promise<TvRemoteCommand[]> {
  try {
    const res = await apiRequest<{ commands?: TvRemoteCommand[] } | TvRemoteCommand[] | null>(
      '/cinestream/tv-remote/commands',
      { cache: 'no-store' },
    );
    if (Array.isArray(res)) return res;
    if (res && Array.isArray(res.commands)) return res.commands;
    return [];
  } catch {
    return [];
  }
}
