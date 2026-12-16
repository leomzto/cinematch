export type StremioContentType = 'movie' | 'series' | 'channel' | 'tv' | 'anime';

export type StremioResourceName = 'catalog' | 'meta' | 'stream' | 'subtitles' | 'addon_catalog';

export interface StremioExtraDescriptor {
  name: string;
  isRequired?: boolean;
  options?: string[];
  optionsLimit?: number;
}

export interface StremioCatalogDescriptor {
  type: StremioContentType | string;
  id: string;
  name?: string;
  extra?: StremioExtraDescriptor[];
  extraSupported?: string[];
  extraRequired?: string[];
}

export interface StremioResourceDescriptor {
  name: StremioResourceName | string;
  types?: string[];
  idPrefixes?: string[];
}

export interface StremioBehaviorHints {
  adult?: boolean;
  p2p?: boolean;
  configurable?: boolean;
  configurationRequired?: boolean;
}

export interface StremioManifest {
  id: string;
  version: string;
  name: string;
  description?: string;
  logo?: string;
  background?: string;
  types: string[];
  resources: Array<string | StremioResourceDescriptor>;
  catalogs: StremioCatalogDescriptor[];
  idPrefixes?: string[];
  behaviorHints?: StremioBehaviorHints;
  contactEmail?: string;
}

export interface StremioMetaPreview {
  id: string;
  type: string;
  name: string;
  poster?: string;
  posterShape?: 'square' | 'poster' | 'landscape';
  background?: string;
  logo?: string;
  description?: string;
  releaseInfo?: string;
  imdbRating?: string | number;
  genres?: string[];
}

export interface StremioVideoEntry {
  id: string;
  title?: string;
  season?: number;
  episode?: number;
  released?: string;
  overview?: string;
  thumbnail?: string;
}

export interface StremioMeta extends StremioMetaPreview {
  runtime?: string;
  cast?: string[];
  director?: string[];
  country?: string;
  language?: string;
  videos?: StremioVideoEntry[];
  behaviorHints?: {
    defaultVideoId?: string;
    hasScheduledVideos?: boolean;
  };
}

export interface StremioStreamBehaviorHints {
  notWebReady?: boolean;
  bingeGroup?: string;
  countryWhitelist?: string[];
  proxyHeaders?: {
    request?: Record<string, string>;
    response?: Record<string, string>;
  };
}

export interface StremioStreamSubtitle {
  id?: string;
  url: string;
  lang: string;
}

export interface StremioStream {
  name?: string;
  title?: string;
  description?: string;
  url?: string;
  externalUrl?: string;
  ytId?: string;
  infoHash?: string;
  fileIdx?: number;
  subtitles?: StremioStreamSubtitle[];
  behaviorHints?: StremioStreamBehaviorHints;
}

export interface StremioSubtitle {
  id: string;
  url: string;
  lang: string;
}

export type CineStreamAddonProtocol = 'STREMIO' | 'CINESTREAM_NATIVE';
export type CineStreamAddonTrustLevel =
  | 'OFFICIAL'
  | 'GLOBAL_DEFAULT'
  | 'VERIFIED'
  | 'COMMUNITY'
  | 'BLOCKED';
export type CineStreamAddonStatus =
  | 'ACTIVE'
  | 'PENDING_CONFIGURATION'
  | 'UNAVAILABLE'
  | 'BLOCKED';

export type AddonPlaybackFormat = 'HLS' | 'DASH' | 'MP4' | 'IFRAME' | 'EXTERNAL_LINK' | 'UNSUPPORTED';

export interface NormalizedAddonAudioTrack {
  code: string;
  label: string;
  isDubbed: boolean;
  confirmedPtBr: boolean;
}

export interface NormalizedAddonSubtitle {
  id: string;
  addonKey: string;
  addonName: string;
  code: string;
  rawLang: string;
  label: string;
  format: 'vtt' | 'srt';
  url: string;
  confirmedPtBr: boolean;
}

export interface NormalizedAddonStream {
  addonKey: string;
  addonName: string;
  protocol: CineStreamAddonProtocol;
  format: AddonPlaybackFormat;
  url: string;
  title: string;
  quality: string | null;
  notWebReady: boolean;
  audioTracks: NormalizedAddonAudioTrack[];
  subtitles: NormalizedAddonSubtitle[];
}

export interface NormalizedAddonCatalogItem {
  addonKey: string;
  addonName: string;
  externalId: string;
  imdbId: string | null;
  tmdbId: number | null;
  type: 'MOVIE' | 'SERIES';
  title: string;
  posterUrl: string | null;
  backdropUrl: string | null;
  overview: string | null;
  releaseYear: number | null;
}

export interface AddonExecutionContext {
  userId: string | null;
  country?: string;
  signal?: AbortSignal;
}

export interface CineStreamNativeAddonHandler {
  manifest: StremioManifest;
  getCatalog?: (
    params: { type: string; id: string; extra?: Record<string, string> },
    ctx: AddonExecutionContext,
  ) => Promise<StremioMetaPreview[]>;
  getMeta?: (
    params: { type: string; id: string },
    ctx: AddonExecutionContext,
  ) => Promise<StremioMeta | null>;
  getStreams?: (
    params: { type: string; id: string },
    ctx: AddonExecutionContext,
  ) => Promise<StremioStream[]>;
  getSubtitles?: (
    params: { type: string; id: string },
    ctx: AddonExecutionContext,
  ) => Promise<StremioSubtitle[]>;
}
