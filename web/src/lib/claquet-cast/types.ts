import type { CinestreamFormat } from '../cinestream-api';

export type CastProtocol = 'google_cast' | 'dlna';

export type CastSessionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export type CastPlaybackState =
  | 'IDLE'
  | 'BUFFERING'
  | 'PLAYING'
  | 'PAUSED'
  | 'STOPPED';

export interface CastDevice {
  id: string;
  friendlyName: string;
  protocol: CastProtocol;
  manufacturer?: string | null;
  modelName?: string | null;
  host?: string;
  supportsHls?: boolean;
  supportsMp4?: boolean;
  supportsMkv?: boolean;
  supportedProtocols?: string[];
}

export interface CastEpisodeItem {
  seasonNumber: number;
  episodeNumber: number;
  name: string;
}

export interface CastSeasonItem {
  seasonNumber: number;
  episodes: CastEpisodeItem[];
}

export interface CastMediaPayload {
  title: string;
  subtitle?: string;
  streamUrl: string;
  format?: CinestreamFormat;
  subtitleUrl?: string;
  posterUrl?: string;
  currentTimeSeconds?: number;
  durationSeconds?: number;
  requestHeaders?: Record<string, string>;
  contentId?: number;
  mediaType?: 'MOVIE' | 'SERIES';
  posterPath?: string | null;
  backdropPath?: string | null;
  seasonNumber?: number;
  episodeNumber?: number;
  seasons?: CastSeasonItem[];
}

export interface CastPreparedMedia {
  compatible: boolean;
  reason?: string;
  resolvedUrl: string;
  mimeType: string;
  supportsRange: boolean;
  contentLength: number | null;
  signedUrlWarning: boolean;
  requiresProxy: boolean;
  redirected: boolean;
}

export interface CastSessionSnapshot {
  status: CastSessionStatus;
  protocol: CastProtocol | null;
  device: CastDevice | null;
  media: CastMediaPayload | null;
  playbackState: CastPlaybackState;
  positionSeconds: number;
  durationSeconds: number;
  error: string | null;
  compatibilityWarning: string | null;
  autoplayNextEpisode: boolean;
  loadingEpisode: boolean;
}
