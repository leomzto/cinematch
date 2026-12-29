import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@claquet/database';
import type {
  AggregatedRatingsResponse,
  ExternalRatingItem,
  RatingProvider,
} from '@claquet/shared';
import type { AppEnv } from '../../config/env.schema';
import { PrismaService } from '../../prisma/prisma.service';
import { TmdbClient } from '../catalog/tmdb.client';

const EXTERNAL_TIMEOUT_MS = 3000;
const MDBLIST_COOLDOWN_MS = 60 * 60 * 1000;
const COOLDOWN_CACHE_KEY = 'mdblist:cooldown:v1';
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

interface MdblistRawRating {
  source?: string;
  value?: number | string | null;
  score?: number | null;
  votes?: number | null;
}

interface MdblistRawResponse {
  ratings?: MdblistRawRating[];
  imdbid?: string;
}

interface CinemetaRawResponse {
  meta?: {
    imdbRating?: string | number | null;
  };
}

interface ResolvedTitleContext {
  imdbId: string | null;
  tmdbId: number | null;
  contentId: number | null;
  ttlMs: number;
}

export function normalizeMdblistSource(raw: string | undefined): RatingProvider | null {
  switch ((raw ?? '').trim().toLowerCase()) {
    case 'imdb':
      return 'imdb';
    case 'tmdb':
      return 'tmdb';
    case 'trakt':
      return 'trakt';
    case 'tomatoes':
    case 'rotten_tomatoes':
    case 'rottentomatoes':
      return 'rottentomatoes';
    case 'metacritic':
      return 'metacritic';
    case 'letterboxd':
      return 'letterboxd';
    default:
      return null;
  }
}

export function mergeRatingsSafely(
  existing: ExternalRatingItem[],
  incoming: ExternalRatingItem[],
): ExternalRatingItem[] {
  const byProvider = new Map<RatingProvider, ExternalRatingItem>();
  for (const item of existing) {
    if (
      item &&
      typeof item.normalizedScore10 === 'number' &&
      Number.isFinite(item.normalizedScore10) &&
      item.normalizedScore10 > 0
    ) {
      byProvider.set(item.provider, item);
    }
  }
  for (const item of incoming) {
    if (
      item &&
      typeof item.normalizedScore10 === 'number' &&
      Number.isFinite(item.normalizedScore10) &&
      item.normalizedScore10 > 0
    ) {
      const prev = byProvider.get(item.provider);
      byProvider.set(item.provider, {
        ...item,
        votes: item.votes ?? prev?.votes,
      });
    }
  }
  const order: RatingProvider[] = [
    'imdb',
    'tmdb',
    'trakt',
    'rottentomatoes',
    'metacritic',
    'letterboxd',
  ];
  return order
    .map((p) => byProvider.get(p))
    .filter((entry): entry is ExternalRatingItem => Boolean(entry));
}

@Injectable()
export class RatingsService {
  private readonly logger = new Logger(RatingsService.name);
  private readonly inFlight = new Map<string, Promise<AggregatedRatingsResponse>>();
  private localMdblistCooldownUntil = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppEnv, true>,
    @Optional() private readonly tmdb?: TmdbClient,
  ) {}

  private getMdblistApiKey(): string | null {
    const val = this.config.get('MDBLIST_API_KEY', { infer: true });
    return val && val.trim().length > 0 ? val.trim() : null;
  }

  private computeTtlMs(input: {
    mediaType: 'movie' | 'series';
    releaseDate?: Date | null;
    releaseYear?: number | null;
    status?: string | null;
    inProduction?: boolean | null;
  }): number {
    if (input.mediaType === 'series') {
      const ongoingStatuses = new Set(['RETURNING', 'IN_PRODUCTION', 'POST_PRODUCTION', 'PLANNED', 'PILOT']);
      if (input.inProduction === true || (input.status && ongoingStatuses.has(input.status))) {
        return SEVEN_DAYS_MS;
      }
      return THIRTY_DAYS_MS;
    }

    const nowMs = Date.now();
    const oneYearMs = 365 * 24 * 60 * 60 * 1000;
    if (input.releaseDate && nowMs - input.releaseDate.getTime() <= oneYearMs) {
      return SEVEN_DAYS_MS;
    }
    if (input.releaseYear && input.releaseYear >= new Date().getUTCFullYear() - 1) {
      return SEVEN_DAYS_MS;
    }
    return THIRTY_DAYS_MS;
  }

  private async resolveContext(
    mediaType: 'movie' | 'series',
    rawId: string,
  ): Promise<ResolvedTitleContext> {
    const trimmed = rawId.trim();
    const contentType = mediaType === 'series' ? 'SERIES' : 'MOVIE';

    if (/^tt\d+$/i.test(trimmed)) {
      const normalizedImdb = trimmed.toLowerCase();
      const existing = await this.prisma.content.findFirst({
        where: { imdbId: normalizedImdb },
        select: {
          id: true,
          tmdbId: true,
          releaseDate: true,
          releaseYear: true,
          status: true,
          series: { select: { inProduction: true } },
        },
      });
      return {
        imdbId: normalizedImdb,
        tmdbId: existing?.tmdbId ?? null,
        contentId: existing?.id ?? null,
        ttlMs: this.computeTtlMs({
          mediaType,
          releaseDate: existing?.releaseDate,
          releaseYear: existing?.releaseYear,
          status: existing?.status,
          inProduction: existing?.series?.inProduction,
        }),
      };
    }

    const numericId = Number(trimmed);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return { imdbId: null, tmdbId: null, contentId: null, ttlMs: THIRTY_DAYS_MS };
    }

    const selectFields = {
      id: true,
      tmdbId: true,
      imdbId: true,
      releaseDate: true,
      releaseYear: true,
      status: true,
      series: { select: { inProduction: true } },
    } as const;

    const byContent =
      (await this.prisma.content.findFirst({
        where: { id: numericId, type: contentType },
        select: selectFields,
      })) ??
      (await this.prisma.content.findUnique({
        where: { type_tmdbId: { type: contentType, tmdbId: numericId } },
        select: selectFields,
      }));

    const ttlMs = this.computeTtlMs({
      mediaType,
      releaseDate: byContent?.releaseDate,
      releaseYear: byContent?.releaseYear,
      status: byContent?.status,
      inProduction: byContent?.series?.inProduction,
    });

    if (byContent?.imdbId) {
      return {
        imdbId: byContent.imdbId,
        tmdbId: byContent.tmdbId,
        contentId: byContent.id,
        ttlMs,
      };
    }

    const targetTmdbId = byContent?.tmdbId ?? numericId;
    if (this.tmdb?.isConfigured()) {
      try {
        const details =
          mediaType === 'movie'
            ? await this.tmdb.getMovieDetails(targetTmdbId, 'pt-BR')
            : await this.tmdb.getSeriesDetails(targetTmdbId, 'pt-BR');
        const resolvedImdb = details?.external_ids?.imdb_id?.trim() || null;
        if (resolvedImdb) {
          if (byContent?.id) {
            await this.prisma.content
              .update({
                where: { id: byContent.id },
                data: { imdbId: resolvedImdb },
              })
              .catch(() => undefined);
          }
          return {
            imdbId: resolvedImdb,
            tmdbId: targetTmdbId,
            contentId: byContent?.id ?? null,
            ttlMs,
          };
        }
      } catch {
        // Fallback silencioso caso TMDB esteja indisponível
      }
    }

    return {
      imdbId: null,
      tmdbId: targetTmdbId,
      contentId: byContent?.id ?? null,
      ttlMs,
    };
  }

  private async isMdblistInCooldown(): Promise<boolean> {
    const now = Date.now();
    if (this.localMdblistCooldownUntil > now) {
      return true;
    }
    try {
      const row = await this.prisma.externalApiCache?.findUnique({
        where: { key: COOLDOWN_CACHE_KEY },
      });
      if (row && row.expiresAt.getTime() > now) {
        this.localMdblistCooldownUntil = row.expiresAt.getTime();
        return true;
      }
    } catch {
      // Ignora erro de leitura opcional
    }
    return false;
  }

  private async activateMdblistCooldown(): Promise<void> {
    const until = Date.now() + MDBLIST_COOLDOWN_MS;
    this.localMdblistCooldownUntil = until;
    try {
      await this.prisma.externalApiCache?.upsert({
        where: { key: COOLDOWN_CACHE_KEY },
        update: {
          payload: { active: true } as Prisma.InputJsonValue,
          fetchedAt: new Date(),
          expiresAt: new Date(until),
        },
        create: {
          key: COOLDOWN_CACHE_KEY,
          provider: 'mdblist',
          kind: 'rate_limit_cooldown',
          payload: { active: true } as Prisma.InputJsonValue,
          expiresAt: new Date(until),
        },
      });
    } catch {
      // Silencioso
    }
  }

  private normalizeMdblistRatings(data: MdblistRawResponse | null): ExternalRatingItem[] {
    if (!data?.ratings || !Array.isArray(data.ratings)) return [];
    const items: ExternalRatingItem[] = [];

    for (const raw of data.ratings) {
      const provider = normalizeMdblistSource(raw.source);
      if (!provider) continue;

      const numericVal =
        typeof raw.value === 'number'
          ? raw.value
          : typeof raw.value === 'string'
            ? Number(raw.value.replace('%', '').trim())
            : NaN;

      let normalizedScore10 = NaN;
      let displayScore: number | string = numericVal;

      if (provider === 'imdb') {
        if (Number.isFinite(numericVal) && numericVal > 0 && numericVal <= 10) {
          normalizedScore10 = Number(numericVal.toFixed(1));
          displayScore = normalizedScore10;
        }
      } else if (provider === 'letterboxd') {
        if (Number.isFinite(numericVal) && numericVal > 0 && numericVal <= 5) {
          normalizedScore10 = Number((numericVal * 2).toFixed(1));
          displayScore = Number(numericVal.toFixed(1));
        }
      } else {
        const pct =
          Number.isFinite(numericVal) && numericVal > 0
            ? numericVal <= 10 && provider === 'tmdb'
              ? numericVal * 10
              : numericVal
            : typeof raw.score === 'number' && raw.score > 0
              ? raw.score
              : NaN;
        if (Number.isFinite(pct) && pct > 0 && pct <= 100) {
          normalizedScore10 = Number((pct / 10).toFixed(1));
          displayScore = Math.round(pct);
        }
      }

      if (!Number.isFinite(normalizedScore10) || normalizedScore10 <= 0) continue;

      items.push({
        provider,
        score: displayScore,
        normalizedScore10,
        ...(typeof raw.votes === 'number' && raw.votes > 0 ? { votes: Math.round(raw.votes) } : {}),
      });
    }

    return mergeRatingsSafely([], items);
  }

  private async fetchFromMdblist(imdbId: string): Promise<{
    ratings: ExternalRatingItem[];
    rateLimited: boolean;
  }> {
    const apiKey = this.getMdblistApiKey();
    if (!apiKey) {
      return { ratings: [], rateLimited: false };
    }
    if (await this.isMdblistInCooldown()) {
      return { ratings: [], rateLimited: true };
    }

    const url = `https://api.mdblist.com/imdb/${encodeURIComponent(imdbId)}?apikey=${encodeURIComponent(apiKey)}`;
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(EXTERNAL_TIMEOUT_MS),
      });

      if (response.status === 429) {
        this.logger.warn('MDBList atingiu limite HTTP 429; ativando cooldown de 60 minutos.');
        await this.activateMdblistCooldown();
        return { ratings: [], rateLimited: true };
      }

      if (!response.ok) {
        this.logger.debug(`MDBList retornou status ${response.status} para ${imdbId}.`);
        return { ratings: [], rateLimited: false };
      }

      const json = (await response.json()) as MdblistRawResponse;
      return {
        ratings: this.normalizeMdblistRatings(json),
        rateLimited: false,
      };
    } catch {
      this.logger.debug(`MDBList timeout/erro de rede para ${imdbId}; usando fallback.`);
      return { ratings: [], rateLimited: false };
    }
  }

  private async fetchFromCinemeta(
    mediaType: 'movie' | 'series',
    imdbId: string,
  ): Promise<ExternalRatingItem[]> {
    const url = `https://v3-cinemeta.strem.io/meta/${mediaType}/${encodeURIComponent(imdbId)}.json`;
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(EXTERNAL_TIMEOUT_MS),
      });
      if (!response.ok) return [];

      const json = (await response.json()) as CinemetaRawResponse;
      const rawScore = json?.meta?.imdbRating;
      const parsed =
        typeof rawScore === 'number'
          ? rawScore
          : typeof rawScore === 'string'
            ? Number(rawScore.trim())
            : NaN;

      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10) {
        return [];
      }

      const rounded = Number(parsed.toFixed(1));
      return [
        {
          provider: 'imdb',
          score: rounded,
          normalizedScore10: rounded,
        },
      ];
    } catch {
      return [];
    }
  }

  private parseCachedRatings(raw: unknown): ExternalRatingItem[] {
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (item): item is ExternalRatingItem =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as ExternalRatingItem).provider === 'string' &&
        typeof (item as ExternalRatingItem).normalizedScore10 === 'number',
    );
  }

  async getAggregatedRatings(
    mediaType: 'movie' | 'series',
    rawId: string,
  ): Promise<AggregatedRatingsResponse> {
    const dedupKey = `${mediaType}:${rawId.trim().toLowerCase()}`;
    const existingFlight = this.inFlight.get(dedupKey);
    if (existingFlight) {
      return existingFlight;
    }

    const task = this.resolveAndFetch(mediaType, rawId).finally(() => {
      this.inFlight.delete(dedupKey);
    });
    this.inFlight.set(dedupKey, task);
    return task;
  }

  private async resolveAndFetch(
    mediaType: 'movie' | 'series',
    rawId: string,
  ): Promise<AggregatedRatingsResponse> {
    const now = new Date();
    const ctx = await this.resolveContext(mediaType, rawId);

    if (!ctx.imdbId) {
      return {
        imdbId: '',
        mediaType,
        source: 'cache',
        updatedAt: now.toISOString(),
        ratings: [],
      };
    }

    const cached = await this.prisma.externalRatingCache
      .findUnique({
        where: {
          imdbId_mediaType: {
            imdbId: ctx.imdbId,
            mediaType,
          },
        },
      })
      .catch(() => null);

    const existingRatings = this.parseCachedRatings(cached?.ratings);
    if (
      cached &&
      existingRatings.length > 0 &&
      now.getTime() - cached.fetchedAt.getTime() < ctx.ttlMs
    ) {
      return {
        imdbId: ctx.imdbId,
        mediaType,
        source: 'cache',
        updatedAt: cached.updatedAt.toISOString(),
        ratings: existingRatings,
      };
    }

    let chosenSource: 'mdblist' | 'cinemeta' | null = null;
    let fetchedRatings: ExternalRatingItem[] = [];

    const mdbResult = await this.fetchFromMdblist(ctx.imdbId);
    if (mdbResult.ratings.length > 0) {
      chosenSource = 'mdblist';
      fetchedRatings = mdbResult.ratings;
    } else {
      const cineRatings = await this.fetchFromCinemeta(mediaType, ctx.imdbId);
      if (cineRatings.length > 0) {
        chosenSource = 'cinemeta';
        fetchedRatings = cineRatings;
      }
    }

    if (chosenSource && fetchedRatings.length > 0) {
      const merged = mergeRatingsSafely(existingRatings, fetchedRatings);
      const saved = await this.prisma.externalRatingCache
        .upsert({
          where: {
            imdbId_mediaType: {
              imdbId: ctx.imdbId,
              mediaType,
            },
          },
          update: {
            tmdbId: ctx.tmdbId ?? cached?.tmdbId ?? null,
            source: chosenSource,
            ratings: merged as unknown as Prisma.InputJsonValue,
            fetchedAt: now,
          },
          create: {
            imdbId: ctx.imdbId,
            tmdbId: ctx.tmdbId,
            mediaType,
            source: chosenSource,
            ratings: merged as unknown as Prisma.InputJsonValue,
            fetchedAt: now,
          },
        })
        .catch(() => null);

      return {
        imdbId: ctx.imdbId,
        mediaType,
        source: chosenSource,
        updatedAt: saved?.updatedAt.toISOString() ?? now.toISOString(),
        ratings: merged,
      };
    }

    if (cached && existingRatings.length > 0) {
      return {
        imdbId: ctx.imdbId,
        mediaType,
        source: 'cache',
        stale: true,
        updatedAt: cached.updatedAt.toISOString(),
        ratings: existingRatings,
      };
    }

    return {
      imdbId: ctx.imdbId,
      mediaType,
      source: 'cache',
      updatedAt: now.toISOString(),
      ratings: [],
    };
  }
}
