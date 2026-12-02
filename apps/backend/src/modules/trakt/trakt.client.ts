import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.schema';

const TRAKT_API_URL = 'https://api.trakt.tv';
const TRAKT_AUTH_URL = 'https://trakt.tv/oauth/authorize';
const REQUEST_TIMEOUT_MS = 6000;

export interface TraktExternalIds {
  trakt?: number;
  slug?: string;
  imdb?: string | null;
  tmdb?: number | null;
  tvdb?: number | null;
}

export interface TraktMediaSummary {
  title: string;
  year?: number | null;
  ids: TraktExternalIds;
  rating?: number | null;
  votes?: number | null;
  released?: string | null;
  first_aired?: string | null;
}

export interface TraktTrendingItem {
  watchers: number;
  movie?: TraktMediaSummary;
  show?: TraktMediaSummary;
}

export interface TraktAnticipatedItem {
  list_count: number;
  movie?: TraktMediaSummary;
  show?: TraktMediaSummary;
}

export interface TraktPopularListEntry {
  like_count: number;
  comment_count: number;
  list: {
    name: string;
    description?: string | null;
    item_count: number;
    likes: number;
    ids: { trakt: number; slug: string };
    user?: {
      username?: string;
      name?: string;
      ids?: { slug?: string };
    };
  };
}

export interface TraktListItem {
  rank?: number;
  type: 'movie' | 'show' | string;
  movie?: TraktMediaSummary;
  show?: TraktMediaSummary;
}

export interface TraktOAuthTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  created_at?: number;
}

export interface TraktUserSettingsResponse {
  user?: {
    username?: string;
    name?: string;
    ids?: { slug?: string };
  };
}

export interface TraktWatchedEntry {
  plays?: number;
  last_watched_at?: string;
  movie?: TraktMediaSummary;
  show?: TraktMediaSummary;
}

@Injectable()
export class TraktClient {
  private readonly logger = new Logger(TraktClient.name);

  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  private getClientId(): string | null {
    const id = this.config.get('TRAKT_CLIENT_ID', { infer: true });
    return id && id.trim().length > 0 ? id.trim() : null;
  }

  private getClientSecret(): string | null {
    const secret = this.config.get('TRAKT_CLIENT_SECRET', { infer: true });
    return secret && secret.trim().length > 0 ? secret.trim() : null;
  }

  private getRedirectUri(): string | null {
    const explicit = this.config.get('TRAKT_REDIRECT_URI', { infer: true });
    if (explicit && explicit.trim().length > 0) {
      return explicit.trim();
    }
    const appUrl = this.config.get('APP_URL', { infer: true });
    if (!appUrl) return null;
    return `${appUrl.replace(/\/+$/, '')}/api/v1/integrations/trakt/callback`;
  }

  isConfigured(): boolean {
    return this.getClientId() !== null;
  }

  isOAuthConfigured(): boolean {
    return this.getClientId() !== null && this.getClientSecret() !== null && this.getRedirectUri() !== null;
  }

  getRedirectUriForStatus(): string | null {
    return this.getRedirectUri();
  }

  buildAuthorizeUrl(state: string): string | null {
    const clientId = this.getClientId();
    const redirectUri = this.getRedirectUri();
    if (!clientId || !redirectUri || !this.getClientSecret()) {
      return null;
    }

    const url = new URL(TRAKT_AUTH_URL);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('state', state);
    return url.toString();
  }

  private async request<T>(
    path: string,
    query: Record<string, string | number | undefined> = {},
    accessToken?: string,
  ): Promise<T | null> {
    const clientId = this.getClientId();
    if (!clientId) {
      return null;
    }

    const url = new URL(`${TRAKT_API_URL}${path}`);
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') {
        url.searchParams.set(k, String(v));
      }
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'trakt-api-version': '2',
      'trakt-api-key': clientId,
      'User-Agent': 'CineMatch/1.0',
    };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (response.status === 429) {
        this.logger.warn(`Trakt rate-limit (429) atingido em ${path}; mantendo cache/fallback.`);
        return null;
      }

      if (!response.ok) {
        this.logger.warn(`Trakt retornou status ${response.status} em ${path}`);
        return null;
      }

      return (await response.json()) as T;
    } catch (err) {
      const message = err instanceof Error ? err.name : 'UnknownError';
      this.logger.warn(`Falha de rede/timeout ao consultar Trakt em ${path}: ${message}`);
      return null;
    }
  }

  async getTrending(media: 'movies' | 'shows', limit = 15): Promise<TraktTrendingItem[] | null> {
    return this.request<TraktTrendingItem[]>(`/${media}/trending`, {
      limit,
      extended: 'full',
    });
  }

  async getPopular(media: 'movies' | 'shows', limit = 15): Promise<TraktMediaSummary[] | null> {
    return this.request<TraktMediaSummary[]>(`/${media}/popular`, {
      limit,
      extended: 'full',
    });
  }

  async getAnticipated(
    media: 'movies' | 'shows',
    limit = 15,
  ): Promise<TraktAnticipatedItem[] | null> {
    return this.request<TraktAnticipatedItem[]>(`/${media}/anticipated`, {
      limit,
      extended: 'full',
    });
  }

  async getPopularLists(limit = 6): Promise<TraktPopularListEntry[] | null> {
    return this.request<TraktPopularListEntry[]>('/lists/popular', { limit });
  }

  async getListItems(traktListId: number, limit = 10): Promise<TraktListItem[] | null> {
    return this.request<TraktListItem[]>(`/lists/${traktListId}/items`, { limit });
  }

  async getRelated(
    media: 'movies' | 'shows',
    idOrSlug: string | number,
    limit = 10,
  ): Promise<TraktMediaSummary[] | null> {
    return this.request<TraktMediaSummary[]>(`/${media}/${encodeURIComponent(String(idOrSlug))}/related`, {
      limit,
      extended: 'full',
    });
  }

  async lookupByTmdbId(
    type: 'MOVIE' | 'SERIES',
    tmdbId: number,
  ): Promise<{ movie?: TraktMediaSummary; show?: TraktMediaSummary } | null> {
    const idType = 'tmdb';
    const mediaType = type === 'MOVIE' ? 'movie' : 'show';
    const results = await this.request<Array<{ movie?: TraktMediaSummary; show?: TraktMediaSummary }>>(
      `/search/${idType}/${tmdbId}`,
      { type: mediaType, limit: 1 },
    );
    return results?.[0] ?? null;
  }

  async exchangeCodeForToken(code: string): Promise<TraktOAuthTokenResponse | null> {
    const clientId = this.getClientId();
    const clientSecret = this.getClientSecret();
    const redirectUri = this.getRedirectUri();
    if (!clientId || !clientSecret || !redirectUri) {
      return null;
    }

    try {
      const response = await fetch(`${TRAKT_API_URL}/oauth/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'trakt-api-version': '2',
          'trakt-api-key': clientId,
          'User-Agent': 'CineMatch/1.0',
        },
        body: JSON.stringify({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        this.logger.warn(`Trakt OAuth token exchange retornou status ${response.status}`);
        return null;
      }

      return (await response.json()) as TraktOAuthTokenResponse;
    } catch (err) {
      const name = err instanceof Error ? err.name : 'UnknownError';
      this.logger.warn(`Falha de rede no Trakt OAuth token exchange: ${name}`);
      return null;
    }
  }

  async refreshAccessToken(refreshToken: string): Promise<TraktOAuthTokenResponse | null> {
    const clientId = this.getClientId();
    const clientSecret = this.getClientSecret();
    const redirectUri = this.getRedirectUri();
    if (!clientId || !clientSecret || !redirectUri) {
      return null;
    }

    try {
      const response = await fetch(`${TRAKT_API_URL}/oauth/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'trakt-api-version': '2',
          'trakt-api-key': clientId,
          'User-Agent': 'CineMatch/1.0',
        },
        body: JSON.stringify({
          refresh_token: refreshToken,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'refresh_token',
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        return null;
      }
      return (await response.json()) as TraktOAuthTokenResponse;
    } catch {
      return null;
    }
  }

  async getUserSettings(accessToken: string): Promise<TraktUserSettingsResponse | null> {
    return this.request<TraktUserSettingsResponse>('/users/settings', {}, accessToken);
  }

  async getUserWatched(
    accessToken: string,
    media: 'movies' | 'shows',
  ): Promise<TraktWatchedEntry[] | null> {
    return this.request<TraktWatchedEntry[]>(`/sync/watched/${media}`, {}, accessToken);
  }

  async getUserRecommendations(
    accessToken: string,
    media: 'movies' | 'shows',
    limit = 10,
  ): Promise<TraktMediaSummary[] | null> {
    return this.request<TraktMediaSummary[]>(`/recommendations/${media}`, { limit }, accessToken);
  }
}
