import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ContentType, Prisma } from '@claquet/database';
import { randomBytes } from 'node:crypto';
import { hasExcludedRealityGenre, isContentUnreleased } from '../../common/content-helpers';
import { decryptSecretToken, encryptSecretToken } from '../../common/secret-crypto.util';
import { RedisService } from '../../common/redis.service';
import type { AppEnv } from '../../config/env.schema';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { TmdbClient } from '../catalog/tmdb.client';
import { TraktClient, type TraktMediaSummary } from './trakt.client';

const TRAKT_LISTS_TTL_MS = 6 * 60 * 60 * 1000;
const TRAKT_RELATED_TTL_MS = 24 * 60 * 60 * 1000;
const OAUTH_STATE_TTL_SEC = 600;

export interface TraktNormalizedItem {
  contentId: number;
  type: ContentType;
  tmdbId: number | null;
  traktId: number | null;
  traktSlug: string | null;
  title: string;
  traktRating: number | null;
  traktVotes: number | null;
  watchers?: number;
  listCount?: number;
  releaseDate?: string | null;
}

export interface TraktCommunityListDto {
  traktListId: number;
  slug: string;
  name: string;
  description: string | null;
  likes: number;
  itemCount: number;
  username: string | null;
  contentIds: number[];
}

@Injectable()
export class TraktService {
  private readonly logger = new Logger(TraktService.name);
  private readonly inflight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly config: ConfigService<AppEnv, true>,
    private readonly trakt: TraktClient,
    private readonly tmdb: TmdbClient,
    @Optional() private readonly catalogService?: CatalogService,
  ) {}

  isConfigured(): boolean {
    return this.trakt.isConfigured();
  }

  isOAuthConfigured(): boolean {
    return this.trakt.isOAuthConfigured();
  }

  private async withCache<T>(
    cacheKey: string,
    kind: string,
    ttlMs: number,
    fetcher: () => Promise<T | null>,
  ): Promise<T | null> {
    const redisKey = `extcache:${cacheKey}`;
    const redisHit = await this.redis.getJson<T>(redisKey);
    if (redisHit !== null) {
      return redisHit;
    }

    const now = new Date();
    if (this.prisma.externalApiCache) {
      const dbRow = await this.prisma.externalApiCache.findUnique({
        where: { key: cacheKey },
      });
      if (dbRow && dbRow.expiresAt.getTime() > now.getTime()) {
        const payload = dbRow.payload as T;
        await this.redis.setJson(redisKey, payload, Math.max(60, Math.floor(ttlMs / 1000)));
        return payload;
      }
    }

    const active = this.inflight.get(cacheKey);
    if (active) {
      return (await active) as T | null;
    }

    const task = (async (): Promise<T | null> => {
      try {
        const fresh = await fetcher();
        if (fresh === null) {
          return null;
        }
        const expiresAt = new Date(Date.now() + ttlMs);
        if (this.prisma.externalApiCache) {
          await this.prisma.externalApiCache.upsert({
            where: { key: cacheKey },
            update: {
              provider: 'TRAKT',
              kind,
              payload: fresh as unknown as Prisma.InputJsonValue,
              fetchedAt: new Date(),
              expiresAt,
            },
            create: {
              key: cacheKey,
              provider: 'TRAKT',
              kind,
              payload: fresh as unknown as Prisma.InputJsonValue,
              fetchedAt: new Date(),
              expiresAt,
            },
          });
        }
        await this.redis.setJson(redisKey, fresh, Math.max(60, Math.floor(ttlMs / 1000)));
        return fresh;
      } finally {
        this.inflight.delete(cacheKey);
      }
    })();

    this.inflight.set(cacheKey, task);
    return task;
  }

  async resolveOrSyncContent(
    type: ContentType,
    media: TraktMediaSummary,
    metrics?: { watchers?: number },
  ): Promise<number | null> {
    const tmdbId =
      typeof media.ids?.tmdb === 'number' && media.ids.tmdb > 0 ? media.ids.tmdb : null;
    const traktId =
      typeof media.ids?.trakt === 'number' && media.ids.trakt > 0 ? media.ids.trakt : null;
    const imdbId = media.ids?.imdb?.trim() || null;

    let existing =
      tmdbId !== null
        ? await this.prisma.content.findUnique({
            where: { type_tmdbId: { type, tmdbId } },
            select: { id: true, genres: { select: { genreId: true } } },
          })
        : null;

    if (!existing && imdbId) {
      existing = await this.prisma.content.findUnique({
        where: { imdbId },
        select: { id: true, genres: { select: { genreId: true } } },
      });
    }

    if (!existing && traktId !== null) {
      existing = await this.prisma.content.findFirst({
        where: { type, traktId },
        select: { id: true, genres: { select: { genreId: true } } },
      });
    }

    if (!existing && tmdbId !== null && this.catalogService && this.tmdb.isConfigured()) {
      try {
        const synced = (await this.catalogService.syncFromTmdb(type, tmdbId, {
          skipEpisodes: true,
        })) as { id: number; genres?: Array<{ id?: number; genreId?: number }> };
        const syncedGenreIds = (synced.genres ?? [])
          .map((g) => g.genreId ?? g.id)
          .filter((gid): gid is number => typeof gid === 'number');
        existing = {
          id: synced.id,
          genres: syncedGenreIds.map((genreId) => ({ genreId })),
        };
      } catch (err) {
        this.logger.debug(
          `Sync TMDB via Trakt ignorado para ${type}:${tmdbId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    if (!existing) {
      return null;
    }

    if (existing.genres && hasExcludedRealityGenre(existing.genres.map((g) => g.genreId))) {
      return null;
    }

    await this.prisma.content
      .update({
        where: { id: existing.id },
        data: {
          ...(traktId !== null ? { traktId } : {}),
          ...(media.ids?.slug ? { traktSlug: media.ids.slug } : {}),
          ...(typeof media.rating === 'number' ? { traktRating: Number(media.rating.toFixed(2)) } : {}),
          ...(typeof media.votes === 'number' ? { traktVotes: media.votes } : {}),
          ...(typeof metrics?.watchers === 'number' ? { traktWatchers: metrics.watchers } : {}),
          traktUpdatedAt: new Date(),
        },
      })
      .catch(() => null);

    return existing.id;
  }

  async getTrending(type: ContentType, limit = 12): Promise<TraktNormalizedItem[]> {
    if (!this.trakt.isConfigured()) return [];
    const media = type === 'MOVIE' ? 'movies' : 'shows';
    const cacheKey = `trakt:v2:trending:${type}:${limit}`;

    const cached = await this.withCache<TraktNormalizedItem[]>(
      cacheKey,
      'TRENDING',
      TRAKT_LISTS_TTL_MS,
      async () => {
        const raw = await this.trakt.getTrending(media, limit);
        if (!raw) return null;
        const normalized: TraktNormalizedItem[] = [];
        for (const entry of raw) {
          const item = type === 'MOVIE' ? entry.movie : entry.show;
          if (!item) continue;
          const contentId = await this.resolveOrSyncContent(type, item, {
            watchers: entry.watchers,
          });
          if (!contentId) continue;
          normalized.push({
            contentId,
            type,
            tmdbId: item.ids?.tmdb ?? null,
            traktId: item.ids?.trakt ?? null,
            traktSlug: item.ids?.slug ?? null,
            title: item.title,
            traktRating: typeof item.rating === 'number' ? Number(item.rating.toFixed(2)) : null,
            traktVotes: item.votes ?? null,
            watchers: entry.watchers,
            releaseDate: item.released ?? item.first_aired?.slice(0, 10) ?? null,
          });
        }
        return normalized;
      },
    );

    return cached ?? [];
  }

  async getPopular(type: ContentType, limit = 12): Promise<TraktNormalizedItem[]> {
    if (!this.trakt.isConfigured()) return [];
    const media = type === 'MOVIE' ? 'movies' : 'shows';
    const cacheKey = `trakt:v2:popular:${type}:${limit}`;

    const cached = await this.withCache<TraktNormalizedItem[]>(
      cacheKey,
      'POPULAR',
      TRAKT_LISTS_TTL_MS,
      async () => {
        const raw = await this.trakt.getPopular(media, limit);
        if (!raw) return null;
        const normalized: TraktNormalizedItem[] = [];
        for (const item of raw) {
          const contentId = await this.resolveOrSyncContent(type, item);
          if (!contentId) continue;
          normalized.push({
            contentId,
            type,
            tmdbId: item.ids?.tmdb ?? null,
            traktId: item.ids?.trakt ?? null,
            traktSlug: item.ids?.slug ?? null,
            title: item.title,
            traktRating: typeof item.rating === 'number' ? Number(item.rating.toFixed(2)) : null,
            traktVotes: item.votes ?? null,
            releaseDate: item.released ?? item.first_aired?.slice(0, 10) ?? null,
          });
        }
        return normalized;
      },
    );

    return cached ?? [];
  }

  async getAnticipated(type: ContentType, limit = 12): Promise<TraktNormalizedItem[]> {
    if (!this.trakt.isConfigured()) return [];
    const media = type === 'MOVIE' ? 'movies' : 'shows';
    const cacheKey = `trakt:v2:anticipated:${type}:${limit}`;

    const cached = await this.withCache<TraktNormalizedItem[]>(
      cacheKey,
      'ANTICIPATED',
      TRAKT_LISTS_TTL_MS,
      async () => {
        const raw = await this.trakt.getAnticipated(media, limit);
        if (!raw) return null;
        const normalized: TraktNormalizedItem[] = [];
        for (const entry of raw) {
          const item = type === 'MOVIE' ? entry.movie : entry.show;
          if (!item) continue;
          const contentId = await this.resolveOrSyncContent(type, item);
          if (!contentId) continue;
          normalized.push({
            contentId,
            type,
            tmdbId: item.ids?.tmdb ?? null,
            traktId: item.ids?.trakt ?? null,
            traktSlug: item.ids?.slug ?? null,
            title: item.title,
            traktRating: typeof item.rating === 'number' ? Number(item.rating.toFixed(2)) : null,
            traktVotes: item.votes ?? null,
            listCount: entry.list_count,
            releaseDate: item.released ?? item.first_aired?.slice(0, 10) ?? null,
          });
        }
        return normalized;
      },
    );

    return cached ?? [];
  }

  async getPopularLists(limit = 4): Promise<TraktCommunityListDto[]> {
    if (!this.trakt.isConfigured()) return [];
    const cacheKey = `trakt:popular_lists:${limit}`;

    const cached = await this.withCache<TraktCommunityListDto[]>(
      cacheKey,
      'COMMUNITY_LISTS',
      TRAKT_RELATED_TTL_MS,
      async () => {
        const rawLists = await this.trakt.getPopularLists(limit);
        if (!rawLists) return null;
        const lists: TraktCommunityListDto[] = [];
        for (const entry of rawLists.slice(0, limit)) {
          const listId = entry.list?.ids?.trakt;
          if (!listId) continue;
          const rawItems = await this.trakt.getListItems(listId, 8);
          const contentIds: number[] = [];
          for (const li of rawItems ?? []) {
            if (li.type === 'movie' && li.movie) {
              const id = await this.resolveOrSyncContent('MOVIE', li.movie);
              if (id) contentIds.push(id);
            } else if (li.type === 'show' && li.show) {
              const id = await this.resolveOrSyncContent('SERIES', li.show);
              if (id) contentIds.push(id);
            }
            if (contentIds.length >= 6) break;
          }
          lists.push({
            traktListId: listId,
            slug: entry.list.ids.slug,
            name: entry.list.name,
            description: entry.list.description ?? null,
            likes: entry.like_count ?? entry.list.likes ?? 0,
            itemCount: entry.list.item_count ?? 0,
            username: entry.list.user?.name || entry.list.user?.username || null,
            contentIds: [...new Set(contentIds)],
          });
        }
        return lists;
      },
    );

    return cached ?? [];
  }

  async getRelatedForContent(
    type: ContentType,
    tmdbId: number,
    limit = 8,
  ): Promise<TraktNormalizedItem[]> {
    if (!this.trakt.isConfigured() || !Number.isInteger(tmdbId) || tmdbId <= 0) {
      return [];
    }
    const cacheKey = `trakt:v2:related:${type}:${tmdbId}:${limit}`;
    const media = type === 'MOVIE' ? 'movies' : 'shows';

    const cached = await this.withCache<TraktNormalizedItem[]>(
      cacheKey,
      'RELATED',
      TRAKT_RELATED_TTL_MS,
      async () => {
        const contentRow = await this.prisma.content.findUnique({
          where: { type_tmdbId: { type, tmdbId } },
          select: { traktId: true, traktSlug: true },
        });
        let lookupId: string | number | null = contentRow?.traktSlug ?? contentRow?.traktId ?? null;
        if (!lookupId) {
          const found = await this.trakt.lookupByTmdbId(type, tmdbId);
          const summary = type === 'MOVIE' ? found?.movie : found?.show;
          lookupId = summary?.ids?.slug ?? summary?.ids?.trakt ?? null;
        }
        if (!lookupId) {
          return [];
        }

        const relatedRaw = await this.trakt.getRelated(media, lookupId, limit);
        if (!relatedRaw) return null;

        const items: TraktNormalizedItem[] = [];
        for (const item of relatedRaw) {
          const contentId = await this.resolveOrSyncContent(type, item);
          if (!contentId) continue;
          items.push({
            contentId,
            type,
            tmdbId: item.ids?.tmdb ?? null,
            traktId: item.ids?.trakt ?? null,
            traktSlug: item.ids?.slug ?? null,
            title: item.title,
            traktRating: typeof item.rating === 'number' ? Number(item.rating.toFixed(2)) : null,
            traktVotes: item.votes ?? null,
          });
        }
        return items;
      },
    );

    return cached ?? [];
  }

  async getConnectionStatus(userId: string) {
    const conn = this.prisma.traktConnection
      ? await this.prisma.traktConnection.findUnique({
          where: { userId },
          select: {
            traktUsername: true,
            traktSlug: true,
            lastSyncedAt: true,
            expiresAt: true,
            createdAt: true,
          },
        })
      : null;

    return {
      apiConfigured: this.trakt.isConfigured(),
      oauthConfigured: this.trakt.isOAuthConfigured(),
      redirectUri: this.trakt.getRedirectUriForStatus(),
      connected: Boolean(conn),
      traktUsername: conn?.traktUsername ?? null,
      traktSlug: conn?.traktSlug ?? null,
      lastSyncedAt: conn?.lastSyncedAt ? conn.lastSyncedAt.toISOString() : null,
    };
  }

  async createOAuthAuthorizeUrl(userId: string): Promise<{ authorizeUrl: string }> {
    if (!this.trakt.isOAuthConfigured()) {
      throw new ServiceUnavailableException(
        'OAuth da Trakt requer TRAKT_CLIENT_SECRET configurado no servidor. Consultas públicas de tendências continuam ativas normalmente.',
      );
    }

    const state = randomBytes(24).toString('hex');
    await this.redis.setJson(`trakt:oauth:state:${state}`, { userId }, OAUTH_STATE_TTL_SEC);
    const authorizeUrl = this.trakt.buildAuthorizeUrl(state);
    if (!authorizeUrl) {
      throw new ServiceUnavailableException('Não foi possível montar URL de autorização da Trakt.');
    }

    return { authorizeUrl };
  }

  async handleOAuthCallback(code: string | undefined, state: string | undefined): Promise<string> {
    const appUrl = this.config.get('APP_URL', { infer: true }).replace(/\/+$/, '');
    if (!code || !state) {
      throw new BadRequestException('Parâmetros OAuth da Trakt ausentes.');
    }
    if (!this.trakt.isOAuthConfigured()) {
      throw new ServiceUnavailableException('TRAKT_CLIENT_SECRET não configurado no servidor.');
    }

    const stateData = await this.redis.getJson<{ userId: string }>(`trakt:oauth:state:${state}`);
    if (!stateData?.userId) {
      throw new BadRequestException('Estado OAuth da Trakt inválido ou expirado.');
    }
    await this.redis.del(`trakt:oauth:state:${state}`);

    const token = await this.trakt.exchangeCodeForToken(code);
    if (!token?.access_token) {
      throw new ServiceUnavailableException('Falha ao trocar código OAuth junto à Trakt.');
    }

    const profile = await this.trakt.getUserSettings(token.access_token);
    const expiresAt = token.expires_in
      ? new Date(Date.now() + token.expires_in * 1000)
      : null;

    const encAccessToken = encryptSecretToken(token.access_token);
    const encRefreshToken = token.refresh_token ? encryptSecretToken(token.refresh_token) : null;

    await this.prisma.traktConnection.upsert({
      where: { userId: stateData.userId },
      update: {
        traktUsername: profile?.user?.username ?? null,
        traktSlug: profile?.user?.ids?.slug ?? null,
        accessToken: encAccessToken,
        refreshToken: encRefreshToken,
        scope: token.scope ?? null,
        expiresAt,
      },
      create: {
        userId: stateData.userId,
        traktUsername: profile?.user?.username ?? null,
        traktSlug: profile?.user?.ids?.slug ?? null,
        accessToken: encAccessToken,
        refreshToken: encRefreshToken,
        scope: token.scope ?? null,
        expiresAt,
      },
    });

    return `${appUrl}/configuracoes?trakt=connected`;
  }

  async importWatchedHistory(userId: string) {
    if (!this.trakt.isOAuthConfigured()) {
      throw new ServiceUnavailableException(
        'Importação de histórico Trakt requer TRAKT_CLIENT_SECRET e conexão OAuth autorizada pelo usuário.',
      );
    }

    const conn = await this.prisma.traktConnection.findUnique({ where: { userId } });
    if (!conn) {
      throw new BadRequestException('Conecte sua conta Trakt antes de importar histórico.');
    }

    let accessToken = decryptSecretToken(conn.accessToken);
    const plainRefreshToken = conn.refreshToken ? decryptSecretToken(conn.refreshToken) : null;
    if (conn.expiresAt && conn.expiresAt.getTime() < Date.now() + 60_000) {
      if (!plainRefreshToken) {
        throw new UnauthorizedException(
          'Sessão Trakt expirada. Reconecte sua conta Trakt para importar o histórico.',
        );
      }
      const refreshed = await this.trakt.refreshAccessToken(plainRefreshToken);
      if (!refreshed?.access_token) {
        throw new UnauthorizedException(
          'Não foi possível renovar sua sessão Trakt. Reconecte sua conta Trakt para continuar.',
        );
      }
      accessToken = refreshed.access_token;
      await this.prisma.traktConnection.update({
        where: { userId },
        data: {
          accessToken: encryptSecretToken(refreshed.access_token),
          refreshToken: encryptSecretToken(refreshed.refresh_token ?? plainRefreshToken),
          expiresAt: refreshed.expires_in
            ? new Date(Date.now() + refreshed.expires_in * 1000)
            : conn.expiresAt,
        },
      });
    }

    const [movies, shows] = await Promise.all([
      this.trakt.getUserWatched(accessToken, 'movies'),
      this.trakt.getUserWatched(accessToken, 'shows'),
    ]);

    let importedCount = 0;
    const processEntries = async (
      type: ContentType,
      entries: Array<{ last_watched_at?: string; movie?: TraktMediaSummary; show?: TraktMediaSummary }>,
    ) => {
      for (const entry of entries.slice(0, 40)) {
        const media = type === 'MOVIE' ? entry.movie : entry.show;
        if (!media) continue;
        const contentId = await this.resolveOrSyncContent(type, media);
        if (!contentId) continue;

        const contentMeta = await this.prisma.content.findUnique({
          where: { id: contentId },
          select: { status: true, releaseDate: true },
        });
        if (contentMeta && isContentUnreleased(contentMeta.status, contentMeta.releaseDate)) {
          continue;
        }

        // Regra não destrutiva: nunca sobrescreve notas, gostei, favoritos ou histórico existente no Claquet
        const existingUc = await this.prisma.userContent.findUnique({
          where: { userId_contentId: { userId, contentId } },
          select: { isWatched: true },
        });
        if (existingUc?.isWatched) continue;

        const watchedAt = entry.last_watched_at ? new Date(entry.last_watched_at) : new Date();
        await this.prisma.userContent.upsert({
          where: { userId_contentId: { userId, contentId } },
          update: {
            isWatched: true,
            watchedAddedAt: watchedAt,
          },
          create: {
            userId,
            contentId,
            isWatched: true,
            watchedAddedAt: watchedAt,
          },
        });
        importedCount += 1;
      }
    };

    const movieList = movies ?? [];
    const showList = shows ?? [];
    const totalAvailable = movieList.length + showList.length;
    const truncated = movieList.length > 40 || showList.length > 40;

    await processEntries('MOVIE', movieList);
    await processEntries('SERIES', showList);

    await this.prisma.traktConnection.update({
      where: { userId },
      data: { lastSyncedAt: new Date() },
    });

    return {
      importedCount,
      totalAvailable,
      truncated,
      lastSyncedAt: new Date().toISOString(),
    };
  }

  async disconnect(userId: string) {
    if (this.prisma.traktConnection) {
      await this.prisma.traktConnection.deleteMany({ where: { userId } });
    }
    return { disconnected: true };
  }
}
