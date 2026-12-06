import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hasExcludedRealityGenre } from '../../common/content-helpers';
import type { AppEnv } from '../../config/env.schema';

const TMDB_BASE_URL = 'https://api.themoviedb.org/3';
const REQUEST_TIMEOUT_MS = 6000;

export interface TmdbGenreItem {
  id: number;
  name: string;
}

export interface TmdbProviderItem {
  provider_id: number;
  provider_name: string;
  logo_path?: string | null;
}

export interface TmdbCastItem {
  id: number;
  name: string;
  profile_path?: string | null;
  character?: string | null;
  order?: number;
  credit_id?: string;
}

export interface TmdbCrewItem {
  id: number;
  name: string;
  profile_path?: string | null;
  job?: string;
  department?: string;
  credit_id?: string;
}

export interface TmdbVideoItem {
  site?: string;
  key?: string;
  name?: string;
  type?: string;
  iso_639_1?: string;
}

export interface TmdbWatchProviderCountry {
  flatrate?: TmdbProviderItem[];
  free?: TmdbProviderItem[];
  ads?: TmdbProviderItem[];
  rent?: TmdbProviderItem[];
  buy?: TmdbProviderItem[];
}

export interface TmdbMovieDetails {
  id: number;
  imdb_id?: string | null;
  original_title?: string;
  title?: string;
  overview?: string | null;
  tagline?: string | null;
  original_language?: string | null;
  origin_country?: string[];
  production_countries?: Array<{ iso_3166_1?: string }>;
  release_date?: string | null;
  status?: string | null;
  runtime?: number | null;
  budget?: number | null;
  revenue?: number | null;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number | null;
  vote_count?: number | null;
  popularity?: number | null;
  genres?: TmdbGenreItem[];
  belongs_to_collection?: {
    id: number;
    name: string;
    poster_path?: string | null;
    backdrop_path?: string | null;
  } | null;
  production_companies?: Array<{
    id: number;
    name: string;
    logo_path?: string | null;
    origin_country?: string | null;
  }>;
  images?: {
    posters?: Array<{ file_path: string; iso_639_1?: string | null }>;
    backdrops?: Array<{ file_path: string; iso_639_1?: string | null }>;
  };
  credits?: {
    cast?: TmdbCastItem[];
    crew?: TmdbCrewItem[];
  };
  videos?: {
    results?: TmdbVideoItem[];
  };
  release_dates?: {
    results?: Array<{
      iso_3166_1: string;
      release_dates?: Array<{
        certification?: string;
        type?: number;
        release_date?: string;
      }>;
    }>;
  };
  'watch/providers'?: {
    results?: Record<string, TmdbWatchProviderCountry>;
  };
  keywords?: {
    keywords?: Array<{ id: number; name: string }>;
  };
  external_ids?: {
    imdb_id?: string | null;
  };
}

export interface TmdbSeriesDetails {
  id: number;
  original_name?: string;
  name?: string;
  overview?: string | null;
  tagline?: string | null;
  original_language?: string | null;
  origin_country?: string[];
  first_air_date?: string | null;
  last_air_date?: string | null;
  next_episode_to_air?: { air_date?: string | null } | null;
  in_production?: boolean;
  number_of_seasons?: number | null;
  number_of_episodes?: number | null;
  episode_run_time?: number[];
  status?: string | null;
  type?: string | null;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number | null;
  vote_count?: number | null;
  popularity?: number | null;
  genres?: TmdbGenreItem[];
  created_by?: Array<{ id: number; name: string; profile_path?: string | null }>;
  credits?: {
    cast?: TmdbCastItem[];
    crew?: TmdbCrewItem[];
  };
  videos?: {
    results?: TmdbVideoItem[];
  };
  content_ratings?: {
    results?: Array<{ iso_3166_1: string; rating?: string }>;
  };
  'watch/providers'?: {
    results?: Record<string, TmdbWatchProviderCountry>;
  };
  keywords?: {
    results?: Array<{ id: number; name: string }>;
  };
  external_ids?: {
    imdb_id?: string | null;
  };
  seasons?: Array<{
    id?: number;
    season_number: number;
    name?: string | null;
    air_date?: string | null;
    episode_count?: number | null;
    poster_path?: string | null;
    vote_average?: number | null;
  }>;
  production_companies?: Array<{
    id: number;
    name: string;
    logo_path?: string | null;
    origin_country?: string | null;
  }>;
  networks?: Array<{
    id: number;
    name: string;
    logo_path?: string | null;
    origin_country?: string | null;
  }>;
  images?: {
    posters?: Array<{ file_path: string; iso_639_1?: string | null }>;
    backdrops?: Array<{ file_path: string; iso_639_1?: string | null }>;
  };
}

export interface TmdbSeasonDetails {
  id?: number;
  season_number: number;
  episodes?: Array<{
    id?: number;
    episode_number: number;
    name?: string | null;
    overview?: string | null;
    air_date?: string | null;
    runtime?: number | null;
    still_path?: string | null;
    vote_average?: number | null;
    vote_count?: number | null;
  }>;
}

export interface TmdbDiscoverResponse {
  page: number;
  results: Array<{
    id: number;
    media_type?: 'movie' | 'tv' | 'person' | string;
    genre_ids?: number[];
    title?: string;
    name?: string;
    original_title?: string;
    original_name?: string;
    release_date?: string | null;
    first_air_date?: string | null;
    poster_path?: string | null;
    backdrop_path?: string | null;
    vote_average?: number | null;
    vote_count?: number | null;
    popularity?: number | null;
  }>;
  total_pages: number;
  total_results: number;
}

export interface TmdbPersonCreditItem {
  id: number;
  media_type?: 'movie' | 'tv' | string;
  genre_ids?: number[];
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number | null;
  popularity?: number | null;
  character?: string | null;
  job?: string | null;
  department?: string | null;
  order?: number | null;
}

export interface TmdbPersonDetails {
  id: number;
  name: string;
  biography?: string | null;
  birthday?: string | null;
  deathday?: string | null;
  place_of_birth?: string | null;
  known_for_department?: string | null;
  profile_path?: string | null;
  combined_credits?: {
    cast?: TmdbPersonCreditItem[];
    crew?: TmdbPersonCreditItem[];
  };
}

@Injectable()
export class TmdbClient {
  private readonly logger = new Logger(TmdbClient.name);

  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  private getApiKey(): string | null {
    const key = this.config.get('TMDB_API_KEY', { infer: true });
    return key && key.trim().length > 0 ? key.trim() : null;
  }

  isConfigured(): boolean {
    return this.getApiKey() !== null;
  }

  private async request<T>(
    path: string,
    query: Record<string, string | number | undefined> = {},
  ): Promise<T | null> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      return null;
    }

    const url = new URL(`${TMDB_BASE_URL}${path}`);
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') {
        url.searchParams.set(k, String(v));
      }
    }

    const isBearer = apiKey.startsWith('eyJ');
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (isBearer) {
      headers.Authorization = `Bearer ${apiKey}`;
    } else {
      url.searchParams.set('api_key', apiKey);
    }

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        this.logger.warn(`TMDB retornou status ${response.status} em ${path}`);
        return null;
      }

      return (await response.json()) as T;
    } catch (err) {
      const message = err instanceof Error ? err.name : 'UnknownError';
      this.logger.warn(`Falha de rede/timeout ao consultar TMDB em ${path}: ${message}`);
      return null;
    }
  }

  async getGenres(type: 'MOVIE' | 'SERIES', language = 'pt-BR'): Promise<TmdbGenreItem[] | null> {
    const endpoint = type === 'MOVIE' ? '/genre/movie/list' : '/genre/tv/list';
    const data = await this.request<{ genres?: TmdbGenreItem[] }>(endpoint, { language });
    return data?.genres ?? null;
  }

  async getWatchProviders(
    type: 'MOVIE' | 'SERIES',
    watchRegion = 'BR',
  ): Promise<TmdbProviderItem[] | null> {
    const endpoint = type === 'MOVIE' ? '/watch/providers/movie' : '/watch/providers/tv';
    const data = await this.request<{ results?: TmdbProviderItem[] }>(endpoint, {
      language: 'pt-BR',
      watch_region: watchRegion,
    });
    return data?.results ?? null;
  }

  async getMovieDetails(tmdbId: number, language = 'pt-BR'): Promise<TmdbMovieDetails | null> {
    return this.request<TmdbMovieDetails>(`/movie/${tmdbId}`, {
      language,
      append_to_response: 'credits,videos,release_dates,watch/providers,keywords,external_ids,images',
      include_image_language: 'pt,en,null',
    });
  }

  async getSeriesDetails(tmdbId: number, language = 'pt-BR'): Promise<TmdbSeriesDetails | null> {
    return this.request<TmdbSeriesDetails>(`/tv/${tmdbId}`, {
      language,
      append_to_response: 'credits,videos,content_ratings,watch/providers,keywords,external_ids,images',
      include_image_language: 'pt,en,null',
    });
  }

  async getSeasonDetails(
    tmdbId: number,
    seasonNumber: number,
    language = 'pt-BR',
  ): Promise<TmdbSeasonDetails | null> {
    return this.request<TmdbSeasonDetails>(`/tv/${tmdbId}/season/${seasonNumber}`, {
      language,
    });
  }

  private filterExcludedResponse(
    response: TmdbDiscoverResponse | null,
  ): TmdbDiscoverResponse | null {
    if (!response) return null;
    const results = (response.results ?? []).filter(
      (item) => !hasExcludedRealityGenre(item.genre_ids),
    );
    return {
      ...response,
      results,
    };
  }

  async discover(
    type: 'MOVIE' | 'SERIES',
    params: Record<string, string | number | undefined>,
  ): Promise<TmdbDiscoverResponse | null> {
    const endpoint = type === 'MOVIE' ? '/discover/movie' : '/discover/tv';
    const effectiveParams: Record<string, string | number | undefined> = {
      language: 'pt-BR',
      ...params,
    };

    if (type === 'SERIES') {
      const existingWithout =
        typeof effectiveParams.without_genres === 'string'
          ? effectiveParams.without_genres
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : [];
      const mergedWithout = Array.from(new Set([...existingWithout, '10764', '10767']));
      effectiveParams.without_genres = mergedWithout.join(',');
    }

    const res = await this.request<TmdbDiscoverResponse>(endpoint, effectiveParams);
    return this.filterExcludedResponse(res);
  }

  async getTrending(
    type: 'MOVIE' | 'SERIES' | 'ALL',
    timeWindow: 'day' | 'week' = 'week',
    page = 1,
  ): Promise<TmdbDiscoverResponse | null> {
    const media = type === 'MOVIE' ? 'movie' : type === 'SERIES' ? 'tv' : 'all';
    const res = await this.request<TmdbDiscoverResponse>(`/trending/${media}/${timeWindow}`, {
      language: 'pt-BR',
      page,
    });
    return this.filterExcludedResponse(res);
  }

  async getPopular(type: 'MOVIE' | 'SERIES', page = 1): Promise<TmdbDiscoverResponse | null> {
    const endpoint = type === 'MOVIE' ? '/movie/popular' : '/tv/popular';
    const res = await this.request<TmdbDiscoverResponse>(endpoint, {
      language: 'pt-BR',
      region: 'BR',
      page,
    });
    return this.filterExcludedResponse(res);
  }

  async getUpcomingMovies(region = 'BR', page = 1): Promise<TmdbDiscoverResponse | null> {
    return this.request<TmdbDiscoverResponse>('/movie/upcoming', {
      language: 'pt-BR',
      region,
      page,
    });
  }

  async getNowPlayingMovies(region = 'BR', page = 1): Promise<TmdbDiscoverResponse | null> {
    return this.request<TmdbDiscoverResponse>('/movie/now_playing', {
      language: 'pt-BR',
      region,
      page,
    });
  }

  async getOnTheAirSeries(page = 1): Promise<TmdbDiscoverResponse | null> {
    const res = await this.request<TmdbDiscoverResponse>('/tv/on_the_air', {
      language: 'pt-BR',
      page,
    });
    return this.filterExcludedResponse(res);
  }

  async getAiringTodaySeries(page = 1): Promise<TmdbDiscoverResponse | null> {
    const res = await this.request<TmdbDiscoverResponse>('/tv/airing_today', {
      language: 'pt-BR',
      page,
    });
    return this.filterExcludedResponse(res);
  }

  async getRecommendations(
    type: 'MOVIE' | 'SERIES',
    tmdbId: number,
    page = 1,
  ): Promise<TmdbDiscoverResponse | null> {
    const endpoint = type === 'MOVIE' ? `/movie/${tmdbId}/recommendations` : `/tv/${tmdbId}/recommendations`;
    const res = await this.request<TmdbDiscoverResponse>(endpoint, {
      language: 'pt-BR',
      page,
    });
    return this.filterExcludedResponse(res);
  }

  async search(
    type: 'MOVIE' | 'SERIES',
    query: string,
    page = 1,
  ): Promise<TmdbDiscoverResponse | null> {
    const endpoint = type === 'MOVIE' ? '/search/movie' : '/search/tv';
    const res = await this.request<TmdbDiscoverResponse>(endpoint, {
      language: 'pt-BR',
      query,
      page,
      include_adult: 'false',
    });
    return this.filterExcludedResponse(res);
  }

  async getPersonDetails(tmdbId: number, language = 'pt-BR'): Promise<TmdbPersonDetails | null> {
    const data = await this.request<TmdbPersonDetails>(`/person/${tmdbId}`, {
      language,
      append_to_response: 'combined_credits',
    });
    if (!data) {
      return null;
    }
    if (data.combined_credits) {
      data.combined_credits = {
        cast: (data.combined_credits.cast ?? []).filter(
          (item) => !hasExcludedRealityGenre(item.genre_ids),
        ),
        crew: (data.combined_credits.crew ?? []).filter(
          (item) => !hasExcludedRealityGenre(item.genre_ids),
        ),
      };
    }
    if (!data.biography?.trim() && language !== 'en-US') {
      const enFallback = await this.request<TmdbPersonDetails>(`/person/${tmdbId}`, {
        language: 'en-US',
      });
      if (enFallback?.biography?.trim()) {
        data.biography = enFallback.biography;
      }
    }
    return data;
  }
}
