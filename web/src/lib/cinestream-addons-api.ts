import { apiRequest, getApiBaseUrl } from './api';
import type { CinestreamSource } from './cinestream-api';
import type { ContentType } from './types';

export interface CinestreamAddonView {
  id: string;
  addonKey: string;
  manifestId: string;
  name: string;
  version: string;
  description: string | null;
  logoUrl: string | null;
  protocol: 'STREMIO' | 'CINESTREAM_NATIVE';
  trustLevel: string;
  status: 'ACTIVE' | 'PENDING_CONFIGURATION' | 'UNAVAILABLE' | 'BLOCKED' | string;
  isGlobalDefault: boolean;
  isBlocked: boolean;
  blockReason: string | null;
  enabledForUser: boolean;
  priority: number;
  canUninstall: boolean;
  configurable: boolean;
  resources: string[];
  types: string[];
  catalogsCount: number;
  lastError: string | null;
}

export interface CinestreamAddonCatalogItem {
  addonKey: string;
  addonName: string;
  externalId: string;
  imdbId: string | null;
  tmdbId: number | null;
  type: ContentType;
  title: string;
  posterUrl: string | null;
  backdropUrl: string | null;
  overview: string | null;
  releaseYear: number | null;
  contentId: number | null;
  tmdbRating: number | null;
  effectiveBrAge: number | null;
}

export interface CinestreamAddonCatalogShelf {
  id: string;
  addonId: string;
  addonKey: string;
  addonName: string;
  title: string;
  items: CinestreamAddonCatalogItem[];
}

export interface CinestreamAddonStreamingService {
  catalogId: string;
  name: string;
  addonId: string;
  logoUrl: string | null;
  types: ContentType[];
}

export interface CinestreamAddonCatalogResponse {
  shelves: CinestreamAddonCatalogShelf[];
  streamingServices?: CinestreamAddonStreamingService[];
  searchResults?: CinestreamAddonCatalogItem[];
  errors: Array<{ addonId: string; addonName: string; message: string }>;
}

export interface ClientStreamRequest {
  addonId: string;
  addonKey: string;
  addonName: string;
  requestUrls: string[];
}

export interface CinestreamAddonStreamsResponse {
  playableSources: CinestreamSource[];
  externalLinks: Array<{
    addonKey: string;
    addonName: string;
    title: string;
    url: string;
  }>;
  subtitles: Array<{
    id: string;
    addonKey: string;
    addonName: string;
    code: string;
    rawLang: string;
    label: string;
    format: 'vtt' | 'srt';
    url: string;
    confirmedPtBr: boolean;
  }>;
  hasPtBrAudio: boolean;
  hasPtBrSubtitles: boolean;
  audioNotice: string;
  errors: Array<{ addonId: string; addonName: string; message: string }>;
  clientStreamRequests?: ClientStreamRequest[];
}

export async function listCinestreamAddons(): Promise<{ items: CinestreamAddonView[] }> {
  return apiRequest<{ items: CinestreamAddonView[] }>('/cinestream/addons');
}

export async function importCinestreamAddon(
  manifestUrl: string,
): Promise<{ addon: CinestreamAddonView }> {
  return apiRequest<{ addon: CinestreamAddonView }>('/cinestream/addons/import', {
    method: 'POST',
    body: { manifestUrl },
  });
}

export async function updateCinestreamAddonPreference(
  addonId: string,
  payload: { enabled?: boolean; priority?: number; config?: Record<string, string> },
): Promise<{ addon: CinestreamAddonView }> {
  return apiRequest<{ addon: CinestreamAddonView }>(`/cinestream/addons/${addonId}/preference`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function removeCinestreamAddon(addonId: string): Promise<{ removed: true }> {
  return apiRequest<{ removed: true }>(`/cinestream/addons/${addonId}`, {
    method: 'DELETE',
  });
}

export async function getCinestreamAddonCatalog(params: {
  type?: 'ALL' | ContentType;
  q?: string;
  addonId?: string;
  catalogId?: string;
} = {}): Promise<CinestreamAddonCatalogResponse> {
  const qs = new URLSearchParams();
  if (params.type) qs.set('type', params.type);
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.addonId) qs.set('addonId', params.addonId);
  if (params.catalogId) qs.set('catalogId', params.catalogId);
  const suffix = qs.toString();
  return apiRequest<CinestreamAddonCatalogResponse>(
    `/cinestream/addons/catalog${suffix ? `?${suffix}` : ''}`,
  );
}

export async function getCinestreamAddonStreams(
  contentId: number | string,
  params: { season?: number; episode?: number } = {},
): Promise<CinestreamAddonStreamsResponse> {
  const qs = new URLSearchParams();
  if (typeof params.season === 'number') qs.set('season', String(params.season));
  if (typeof params.episode === 'number') qs.set('episode', String(params.episode));
  const suffix = qs.toString();
  const data = await apiRequest<CinestreamAddonStreamsResponse>(
    `/cinestream/addons/streams/${contentId}${suffix ? `?${suffix}` : ''}`,
  );

  const proxyBase = `${getApiBaseUrl()}/cinestream/addons/subtitles/proxy`;
  const toProxyUrl = (rawUrl?: string): string | undefined => {
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl) || rawUrl.includes('/cinestream/addons/subtitles/proxy')) {
      return rawUrl;
    }
    return `${proxyBase}?url=${encodeURIComponent(rawUrl)}`;
  };

  const proxiedSubtitles = (data.subtitles ?? []).map((sub) => ({
    ...sub,
    format: 'vtt' as const,
    url: toProxyUrl(sub.url) ?? sub.url,
  }));

  const normalizedPlayable: CinestreamSource[] = (data.playableSources ?? []).map((src) => ({
    ...src,
    subtitleTracks: (src.subtitleTracks ?? []).map((sub) => ({
      ...sub,
      format: 'vtt' as const,
      url: toProxyUrl(sub.url),
    })),
  }));

  const errors = [...(data.errors ?? [])];
  const clientRequests = Array.isArray(data.clientStreamRequests)
    ? data.clientStreamRequests
    : [];

  if (clientRequests.length > 0 && typeof fetch === 'function') {
    interface RawBrowserStream {
      name?: string;
      title?: string;
      description?: string;
      url?: string;
    }

    const inferFormat = (rawUrl: string): CinestreamSource['format'] => {
      const lower = rawUrl.toLowerCase();
      if (lower.includes('.m3u8')) return 'HLS';
      if (lower.includes('.mpd')) return 'DASH';
      return 'MP4';
    };

    const extractQuality = (text: string): string | undefined => {
      const match = text.match(/\b(2160p|4k|1080p|720p|480p)\b/i);
      if (!match) return undefined;
      return match[1].toUpperCase() === '2160P' ? '4K' : match[1].toUpperCase();
    };

    const subtitleTracksForClient = proxiedSubtitles.map((sub) => ({
      code: sub.code,
      label: sub.label,
      format: 'vtt' as const,
      url: sub.url,
    }));

    const resolvedLists = await Promise.all(
      clientRequests.map(async (req): Promise<CinestreamSource[]> => {
        for (const reqUrl of req.requestUrls) {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 12_000);
          try {
            const response = await fetch(reqUrl, {
              method: 'GET',
              headers: { Accept: 'application/json' },
              signal: controller.signal,
            });
            if (!response.ok) {
              throw new Error(`HTTP ${response.status}`);
            }
            const json = (await response.json()) as { streams?: RawBrowserStream[] };
            const rawStreams = Array.isArray(json?.streams) ? json.streams : [];
            if (rawStreams.length === 0) continue;

            const sources: CinestreamSource[] = [];
            for (const item of rawStreams) {
              if (!item?.url || !/^https?:\/\//i.test(item.url.trim())) continue;
              const url = item.url.trim();
              const titleText =
                [item.name, item.title, item.description]
                  .filter((part): part is string => Boolean(part?.trim()))
                  .join(' · ')
                  .replace(/\s+/g, ' ')
                  .trim() || req.addonName;
              const lowerText = titleText.toLowerCase();
              const hasPtBrAudio =
                /\b(?:dublado|pt-?br|portugu[eê]s|dual(?:\s+audio|\s+[aá]udio)?)\b/i.test(
                  lowerText,
                );
              const quality = extractQuality(titleText);

              sources.push({
                providerId: `addon:${req.addonKey}`,
                providerName: req.addonName,
                addonName: req.addonName,
                kind: 'DIRECT_PLAYBACK',
                format: inferFormat(url),
                url,
                ...(quality ? { quality } : {}),
                label: `${req.addonName} · ${titleText}`,
                hasPtBrAudio,
                audioTracks: hasPtBrAudio
                  ? [{ code: 'pt-BR', label: 'Português (Brasil)', isDubbed: true }]
                  : [],
                subtitleTracks: subtitleTracksForClient,
              });
            }
            return sources;
          } catch (err) {
            if (reqUrl === req.requestUrls[req.requestUrls.length - 1]) {
              errors.push({
                addonId: req.addonId,
                addonName: req.addonName,
                message:
                  err instanceof Error
                    ? err.message
                    : 'Falha ao consultar add-on diretamente pelo navegador.',
              });
            }
          } finally {
            clearTimeout(timeoutId);
          }
        }
        return [];
      }),
    );

    for (const list of resolvedLists) {
      normalizedPlayable.push(...list);
    }
  }

  const hasPtBrAudio =
    Boolean(data.hasPtBrAudio) ||
    normalizedPlayable.some((src) => src.audioTracks?.some((a) => a.isDubbed || a.code === 'pt-BR'));
  const hasPtBrSubtitles = Boolean(data.hasPtBrSubtitles) || proxiedSubtitles.length > 0;

  let audioNotice = data.audioNotice;
  if (normalizedPlayable.length > 0 && (data.playableSources?.length ?? 0) === 0) {
    if (hasPtBrAudio) {
      audioNotice = 'Áudio dublado em português (PT-BR) identificado nos add-ons ativos.';
    } else if (hasPtBrSubtitles) {
      audioNotice =
        'Áudio dublado em português (PT-BR) não confirmado nos add-ons ativos; legendas PT-BR disponíveis.';
    } else {
      audioNotice =
        'Áudio dublado e legendas em português (PT-BR) não confirmados para estas fontes de add-ons.';
    }
  }

  return {
    ...data,
    playableSources: normalizedPlayable,
    subtitles: proxiedSubtitles,
    hasPtBrAudio,
    hasPtBrSubtitles,
    audioNotice,
    errors,
  };
}

export interface DirectoryCategory {
  name: string;
  slug: string;
}

export interface DirectoryAddonSummary {
  uuid: string;
  slug: string;
  manifestId: string;
  name: string;
  version: string;
  description: string | null;
  logoUrl: string | null;
  directoryUrl: string | null;
  manifestUrl: string | null;
  configureUrl: string | null;
  stars: number;
  recentStars?: number;
  nsfw: boolean;
  categories: DirectoryCategory[];
  types: string[];
  resources: string[];
  hasCatalogs: boolean;
  requiresConfiguration: boolean;
  isP2pOnly: boolean;
  compatible: boolean;
  compatibilityNote: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface DirectoryAddonDetail extends DirectoryAddonSummary {
  documentation: string | null;
  idPrefixes: string[];
  catalogsCount: number;
}

export interface DirectoryPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  nextCursor: string | null;
}

export async function getAddonStoreCategories(
  params: { includeCatalogs?: boolean } = {},
): Promise<{
  categories: DirectoryCategory[];
  attributionUrl: string;
}> {
  const qs = params.includeCatalogs ? '?includeCatalogs=true' : '';
  return apiRequest(`/cinestream/addons/store/categories${qs}`);
}

export async function getAddonStoreRising(
  params: { includeCatalogs?: boolean } = {},
): Promise<{
  addons: DirectoryAddonSummary[];
  attributionUrl: string;
}> {
  const qs = params.includeCatalogs ? '?includeCatalogs=true' : '';
  return apiRequest(`/cinestream/addons/store/rising${qs}`);
}

export async function listAddonStoreAddons(
  params: {
    page?: number;
    limit?: number;
    search?: string;
    category?: string;
    sortBy?: 'stars' | 'createdAt';
    order?: 'asc' | 'desc';
    cursor?: string;
    includeCatalogs?: boolean;
  } = {},
): Promise<{
  addons: DirectoryAddonSummary[];
  pagination: DirectoryPagination;
  attributionUrl: string;
}> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.category?.trim()) qs.set('category', params.category.trim());
  if (params.sortBy) qs.set('sortBy', params.sortBy);
  if (params.order) qs.set('order', params.order);
  if (params.cursor) qs.set('cursor', params.cursor);
  if (params.includeCatalogs) qs.set('includeCatalogs', 'true');
  const suffix = qs.toString();
  return apiRequest(`/cinestream/addons/store/addons${suffix ? `?${suffix}` : ''}`);
}

export async function getAddonStoreDetail(uuidOrSlug: string): Promise<{
  addon: DirectoryAddonDetail;
  attributionUrl: string;
}> {
  return apiRequest(`/cinestream/addons/store/addons/${encodeURIComponent(uuidOrSlug)}`);
}

export async function installStoreAddon(payload: {
  uuidOrSlug: string;
  manifestUrl?: string;
}): Promise<{ addon: CinestreamAddonView }> {
  return apiRequest('/cinestream/addons/store/install', {
    method: 'POST',
    body: payload,
  });
}
