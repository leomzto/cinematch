import { apiRequest } from './api';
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

export interface CinestreamAddonCatalogResponse {
  shelves: CinestreamAddonCatalogShelf[];
  searchResults?: CinestreamAddonCatalogItem[];
  errors: Array<{ addonId: string; addonName: string; message: string }>;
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
}

export async function listCinestreamAddons(): Promise<{ items: CinestreamAddonView[] }> {
  return apiRequest<{ items: CinestreamAddonView[] }>('/cinestream/addons');
}

export async function importCinestreamAddon(
  manifestUrl: string,
): Promise<{ addon: CinestreamAddonView }> {
  return apiRequest<{ addon: CinestreamAddonView }>('/cinestream/addons/import', {
    method: 'POST',
    body: JSON.stringify({ manifestUrl }),
  });
}

export async function updateCinestreamAddonPreference(
  addonId: string,
  payload: { enabled?: boolean; priority?: number; config?: Record<string, string> },
): Promise<{ addon: CinestreamAddonView }> {
  return apiRequest<{ addon: CinestreamAddonView }>(`/cinestream/addons/${addonId}/preference`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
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
} = {}): Promise<CinestreamAddonCatalogResponse> {
  const qs = new URLSearchParams();
  if (params.type) qs.set('type', params.type);
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.addonId) qs.set('addonId', params.addonId);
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
  return apiRequest<CinestreamAddonStreamsResponse>(
    `/cinestream/addons/streams/${contentId}${suffix ? `?${suffix}` : ''}`,
  );
}
