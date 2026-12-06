export type StreamingFormat = 'HLS' | 'DASH' | 'MP4' | 'IFRAME';

export type StreamingSourceKind = 'DIRECT_PLAYBACK' | 'OFFICIAL_LINK';

export type StreamingMediaType = 'MOVIE' | 'SERIES';

export interface StreamingAudioTrack {
  /** Código BCP-47 normalizado (ex.: "pt-BR", "en", "es"). */
  code: string;
  /** Rótulo legível exibido ao usuário (ex.: "Português (Brasil) · Dublado"). */
  label: string;
  /** Indica se a faixa é dublada. */
  isDubbed: boolean;
  isDefault?: boolean;
}

export interface StreamingSubtitleTrack {
  /** Código BCP-47 normalizado (ex.: "pt-BR", "en", "es"). */
  code: string;
  /** Rótulo legível exibido ao usuário (ex.: "Português (Brasil)"). */
  label: string;
  format: 'vtt' | 'srt' | 'embedded';
  /** URL da legenda externa (obrigatória para WebVTT em HTML5 `<track>`). */
  url?: string;
  isDefault?: boolean;
}

export interface StreamingSource {
  providerId: string;
  providerName: string;
  /**
   * Separação obrigatória:
   * - `DIRECT_PLAYBACK`: fonte de vídeo/embed reproduzível diretamente no player.
   * - `OFFICIAL_LINK`: link/disponibilidade em plataforma oficial (nunca tratado como stream direto).
   */
  kind: StreamingSourceKind;
  format: StreamingFormat;
  url: string;
  quality?: string;
  label?: string;
  audioTracks: StreamingAudioTrack[];
  subtitleTracks: StreamingSubtitleTrack[];
  requiresSubscription?: boolean;
  price?: number | null;
  country?: string;
}

export interface StreamingMediaQuery {
  contentId?: number;
  tmdbId: number;
  type: StreamingMediaType;
  title?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  country?: string;
}

export interface StreamingProviderSearchQuery {
  query?: string;
  type?: StreamingMediaType;
  limit?: number;
}

export interface StreamingProviderCatalogMatch {
  tmdbId: number;
  type: StreamingMediaType;
  title: string;
  year?: number | null;
  providerId: string;
  providerName: string;
  hasDirectPlayback: boolean;
  hasPtBrAudio: boolean;
  hasPtBrSubtitles: boolean;
  formats: StreamingFormat[];
}

export interface StreamingProviderSearchResult {
  providerId: string;
  items: StreamingProviderCatalogMatch[];
  error?: string;
}

export interface StreamingEpisodeInfo {
  id?: number;
  episodeNumber: number;
  name: string;
  overview: string | null;
  airDate: string | null;
  runtimeMinutes: number | null;
  stillPath: string | null;
  tmdbRating: number | null;
}

export interface StreamingSeasonInfo {
  seasonNumber: number;
  name: string | null;
  airDate: string | null;
  episodeCount: number;
  posterPath: string | null;
  episodes: StreamingEpisodeInfo[];
}

export interface StreamingProviderHealth {
  id: string;
  name: string;
  kind: StreamingSourceKind;
  priority: number;
  configured: boolean;
  formats: StreamingFormat[];
  reason?: string;
}

export interface StreamingProviderError {
  providerId: string;
  providerName: string;
  message: string;
}

export interface AggregatedSourcesResult {
  directSources: StreamingSource[];
  officialLinks: StreamingSource[];
  hasDirectPlayback: boolean;
  hasPtBrAudio: boolean;
  hasPtBrSubtitles: boolean;
  meetsPtBrSubtitleRequirement: boolean;
  audioNotice: string;
  availableAudioLanguages: Array<{ code: string; label: string; isDubbed: boolean }>;
  availableSubtitleLanguages: Array<{ code: string; label: string }>;
  providerErrors: StreamingProviderError[];
}

/**
 * Contrato obrigatório para qualquer adaptador externo do CineStream.
 * Novos provedores implementam esta interface de forma isolada e são
 * registrados dinamicamente via `ProviderManagerService` ou token `CINESTREAM_PROVIDERS`.
 */
export interface StreamingProvider {
  readonly id: string;
  readonly name: string;
  readonly kind: StreamingSourceKind;
  readonly priority: number;

  isConfigured(): boolean;
  getConfigStatus(): StreamingProviderHealth;

  searchCatalog(query: StreamingProviderSearchQuery): Promise<StreamingProviderSearchResult>;
  getPlaybackSources(query: StreamingMediaQuery): Promise<StreamingSource[]>;
  getSeasonsAndEpisodes(query: StreamingMediaQuery): Promise<StreamingSeasonInfo[]>;
}

export const CINESTREAM_PROVIDERS = Symbol('CINESTREAM_PROVIDERS');

const PT_BR_CODE_PATTERN = /^(pt[-_]br|por[-_]br)$/i;
const PT_BR_LABEL_PATTERN = /(portugu[eê]s.*brasil|pt[-_\s]?br|dublado.*br|brasileir)/i;

/**
 * Confirma rigorosamente se a faixa pertence ao Português Brasileiro (`pt-BR`).
 * Não assume que código genérico `pt` ou `pt-PT` seja `pt-BR`.
 */
export function isPtBrLanguage(code?: string | null, label?: string | null): boolean {
  const normalizedCode = (code ?? '').trim();
  if (normalizedCode && PT_BR_CODE_PATTERN.test(normalizedCode)) {
    return true;
  }
  const normalizedLabel = (label ?? '').trim();
  if (normalizedLabel && PT_BR_LABEL_PATTERN.test(normalizedLabel)) {
    return true;
  }
  return false;
}

export function sourceHasPtBrAudio(source: Pick<StreamingSource, 'audioTracks'>): boolean {
  return source.audioTracks.some((track) => isPtBrLanguage(track.code, track.label));
}

export function sourceHasPtBrSubtitles(source: Pick<StreamingSource, 'subtitleTracks'>): boolean {
  return source.subtitleTracks.some((track) => isPtBrLanguage(track.code, track.label));
}
