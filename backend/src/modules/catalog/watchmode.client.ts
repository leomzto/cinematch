import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ContentType } from '@claquet/database';
import type { AppEnv } from '../../config/env.schema';

const WATCHMODE_BASE_URL = 'https://api.watchmode.com/v1';
const REQUEST_TIMEOUT_MS = 8000;

export interface WatchmodeSourceItem {
  id: number;
  name: string;
  type: string;
  logo_100px?: string | null;
  regions?: string[];
}

export interface WatchmodeTitleSourceItem {
  source_id: number;
  name: string;
  type: string;
  region: string;
  web_url?: string | null;
  format?: string | null;
  price?: number | null;
}

export interface WatchmodeListTitleItem {
  watchmodeId: number;
  tmdbId: number | null;
  imdbId: string | null;
  title: string;
  type: string;
}

interface WatchmodeSearchResponse {
  title_results?: Array<{
    id: number;
    name?: string;
    type?: string;
    tmdb_id?: number | null;
    imdb_id?: string | null;
  }>;
}

interface WatchmodeListTitlesResponse {
  titles?: Array<{
    id: number;
    title?: string;
    type?: string;
    tmdb_id?: number | null;
    imdb_id?: string | null;
  }>;
}

type WatchmodeHttpResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number | null };

@Injectable()
export class WatchmodeClient {
  private readonly logger = new Logger(WatchmodeClient.name);

  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  private getApiKey(): string | null {
    const key = this.config.get('WATCHMODE_API_KEY', { infer: true })?.trim();
    if (!key || key === 'your_watchmode_api_key') {
      return null;
    }
    return key;
  }

  isConfigured(): boolean {
    return this.getApiKey() !== null;
  }

  private async requestJson<T>(
    endpointPath: string,
    params: Record<string, string | number | undefined> = {},
  ): Promise<WatchmodeHttpResult<T>> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      return { ok: false, status: null };
    }

    const url = new URL(`${WATCHMODE_BASE_URL}${endpointPath}`);
    url.searchParams.set('apiKey', apiKey);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && String(v).trim().length > 0) {
        url.searchParams.set(k, String(v));
      }
    }

    try {
      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!res.ok) {
        this.logger.warn(`Watchmode HTTP ${res.status} em ${endpointPath}`);
        return { ok: false, status: res.status };
      }

      const data = (await res.json()) as T;
      return { ok: true, data };
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      const safeMsg = rawMsg.replace(/apiKey=[^&\s]+/gi, 'apiKey=[REDACTED]');
      this.logger.warn(
        `Falha de rede/timeout ao consultar Watchmode em ${endpointPath}: ${safeMsg}`,
      );
      return { ok: false, status: null };
    }
  }

  async getSources(regions = 'BR'): Promise<WatchmodeSourceItem[] | null> {
    const primary = await this.requestJson<WatchmodeSourceItem[]>('/sources/', { regions });
    if (primary.ok && Array.isArray(primary.data) && primary.data.length > 0) {
      return primary.data;
    }

    if (
      !primary.ok &&
      primary.status !== null &&
      primary.status !== 400 &&
      primary.status !== 403 &&
      primary.status !== 422
    ) {
      return null;
    }

    const globalRes = await this.requestJson<WatchmodeSourceItem[]>('/sources/');
    if (globalRes.ok && Array.isArray(globalRes.data)) {
      return globalRes.data;
    }
    return null;
  }

  async searchTitleByExternalId(params: {
    type: ContentType;
    tmdbId: number;
    imdbId?: string | null;
  }): Promise<number | null> {
    const searchField = params.type === 'MOVIE' ? 'tmdb_movie_id' : 'tmdb_tv_id';
    const byTmdb = await this.requestJson<WatchmodeSearchResponse>('/search/', {
      search_field: searchField,
      search_value: params.tmdbId,
    });

    const tmdbMatch = byTmdb.ok ? byTmdb.data.title_results?.[0]?.id : undefined;
    if (typeof tmdbMatch === 'number' && Number.isFinite(tmdbMatch)) {
      return tmdbMatch;
    }

    const imdb = params.imdbId?.trim();
    if (imdb) {
      const byImdb = await this.requestJson<WatchmodeSearchResponse>('/search/', {
        search_field: 'imdb_id',
        search_value: imdb,
      });
      const imdbMatch = byImdb.ok ? byImdb.data.title_results?.[0]?.id : undefined;
      if (typeof imdbMatch === 'number' && Number.isFinite(imdbMatch)) {
        return imdbMatch;
      }
    }

    return null;
  }

  async getTitleSources(
    watchmodeTitleId: number,
    regions = 'BR',
  ): Promise<WatchmodeTitleSourceItem[] | null> {
    const primary = await this.requestJson<WatchmodeTitleSourceItem[]>(
      `/title/${watchmodeTitleId}/sources/`,
      { regions },
    );

    if (primary.ok && Array.isArray(primary.data) && primary.data.length > 0) {
      return primary.data;
    }

    if (
      !primary.ok &&
      primary.status !== null &&
      primary.status !== 400 &&
      primary.status !== 403 &&
      primary.status !== 422
    ) {
      return null;
    }

    const globalRes = await this.requestJson<WatchmodeTitleSourceItem[]>(
      `/title/${watchmodeTitleId}/sources/`,
    );
    if (globalRes.ok && Array.isArray(globalRes.data)) {
      return globalRes.data;
    }

    return null;
  }

  async listTitlesBySource(params: {
    type: ContentType;
    sourceIds: number[];
    regions?: string;
    limit?: number;
  }): Promise<WatchmodeListTitleItem[] | null> {
    if (params.sourceIds.length === 0) return [];
    const types = params.type === 'MOVIE' ? 'movie' : 'tv_series';
    const sourceIdsCsv = params.sourceIds.join(',');
    const regions = params.regions ?? 'BR';
    const limit = params.limit ?? 50;

    let res = await this.requestJson<WatchmodeListTitlesResponse>('/list-titles/', {
      types,
      source_ids: sourceIdsCsv,
      regions,
      limit,
    });

    if (
      (!res.ok && (res.status === 400 || res.status === 403 || res.status === 422)) ||
      (res.ok && (!res.data.titles || res.data.titles.length === 0))
    ) {
      res = await this.requestJson<WatchmodeListTitlesResponse>('/list-titles/', {
        types,
        source_ids: sourceIdsCsv,
        limit,
      });
    }

    if (!res.ok || !Array.isArray(res.data.titles)) {
      return null;
    }

    return res.data.titles
      .filter((t) => typeof t.id === 'number')
      .map((t) => ({
        watchmodeId: t.id,
        tmdbId: typeof t.tmdb_id === 'number' ? t.tmdb_id : null,
        imdbId: typeof t.imdb_id === 'string' ? t.imdb_id : null,
        title: t.title ?? '',
        type: t.type ?? types,
      }));
  }
}
