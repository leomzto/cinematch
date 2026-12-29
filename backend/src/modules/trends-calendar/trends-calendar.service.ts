import { Injectable, Logger, Optional } from '@nestjs/common';
import type { ContentType, Prisma, ProductionStatus } from '@claquet/database';
import type { ContentCardDto } from '@claquet/shared';
import { loadContentCardMap } from '../../common/content-card-loader';
import {
  EXCLUDED_REALITY_VARIETY_WHERE,
  hasExcludedRealityGenre,
  isContentUnreleased,
} from '../../common/content-helpers';
import { RedisService } from '../../common/redis.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { TmdbClient } from '../catalog/tmdb.client';
import { TraktService, type TraktNormalizedItem } from '../trakt/trakt.service';
import type { CalendarQueryDto, TrendsQueryDto } from './trends-calendar.dto';

const TRENDS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CALENDAR_SYNC_TTL_MS = 6 * 60 * 60 * 1000;

export type TrendSource = 'TMDB' | 'TRAKT';

export interface TrendContentItemDto extends ContentCardDto {
  sources: TrendSource[];
  traktWatchers: number | null;
  traktListCount: number | null;
  traktRating: number | null;
  traktVotes: number | null;
  tmdbPopularity: number | null;
  releaseDate: string | null;
}

export interface CalendarEntryDto {
  key: string;
  contentId: number;
  type: ContentType;
  title: string;
  posterPath: string | null;
  backdropPath: string | null;
  effectiveBrAge: number | null;
  entryKind: 'MOVIE_RELEASE' | 'SERIES_PREMIERE' | 'SEASON_RETURN' | 'EPISODE_AIR';
  releaseDate: string | null;
  dateConfirmed: boolean;
  daysUntil: number | null;
  isImminent: boolean;
  isTracked: boolean;
  releaseAlertActive: boolean;
  episodeInfo: string | null;
  traktListCount: number | null;
  tmdbPopularity: number | null;
  hasBrStreaming: boolean;
  streamingNote: string;
}

interface TmdbListContentRef {
  contentId: number;
  type: ContentType;
  tmdbPopularity: number | null;
}

@Injectable()
export class TrendsCalendarService {
  private readonly logger = new Logger(TrendsCalendarService.name);
  private readonly inflight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly tmdb: TmdbClient,
    @Optional() private readonly trakt?: TraktService,
    @Optional() private readonly catalogService?: CatalogService,
  ) {}

  private async withExternalCache<T>(
    cacheKey: string,
    provider: string,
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

    const existingPromise = this.inflight.get(cacheKey);
    if (existingPromise) {
      return (await existingPromise) as T | null;
    }

    const task = (async (): Promise<T | null> => {
      try {
        const fresh = await fetcher();
        if (fresh === null) return null;
        const expiresAt = new Date(Date.now() + ttlMs);
        if (this.prisma.externalApiCache) {
          await this.prisma.externalApiCache.upsert({
            where: { key: cacheKey },
            update: {
              provider,
              kind,
              payload: fresh as unknown as Prisma.InputJsonValue,
              fetchedAt: new Date(),
              expiresAt,
            },
            create: {
              key: cacheKey,
              provider,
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

  private async resolveTmdbIdsToContentIds(
    type: ContentType,
    items: Array<{ id: number; media_type?: string; genre_ids?: number[]; popularity?: number | null }>,
    maxSync: number,
  ): Promise<TmdbListContentRef[]> {
    const refs: TmdbListContentRef[] = [];
    let syncedCount = 0;

    for (const item of items.slice(0, maxSync)) {
      if (hasExcludedRealityGenre(item.genre_ids)) continue;
      const resolvedType: ContentType =
        item.media_type === 'tv' ? 'SERIES' : item.media_type === 'movie' ? 'MOVIE' : type;
      if (item.media_type === 'person') continue;

      let existing = await this.prisma.content.findUnique({
        where: { type_tmdbId: { type: resolvedType, tmdbId: item.id } },
        select: { id: true, tmdbPopularity: true, genres: { select: { genreId: true } } },
      });

      if (!existing && this.catalogService && syncedCount < maxSync) {
        try {
          const synced = (await this.catalogService.syncFromTmdb(resolvedType, item.id, {
            skipEpisodes: true,
          })) as { id: number; genres?: Array<{ id?: number; genreId?: number }> };
          const syncedGenres = (synced.genres ?? [])
            .map((g) => g.genreId ?? g.id)
            .filter((gid): gid is number => typeof gid === 'number')
            .map((genreId) => ({ genreId }));
          existing = {
            id: synced.id,
            tmdbPopularity: item.popularity ?? null,
            genres: syncedGenres,
          };
          syncedCount += 1;
        } catch {
          // Segue sem interromper caso item falhe no sync
        }
      }

      if (existing) {
        if (existing.genres && hasExcludedRealityGenre(existing.genres.map((g) => g.genreId))) {
          continue;
        }
        refs.push({
          contentId: existing.id,
          type: resolvedType,
          tmdbPopularity: item.popularity ?? existing.tmdbPopularity ?? null,
        });
      }
    }

    return refs;
  }

  private async getCachedTmdbFeed(
    feedKey: string,
    type: 'ALL' | 'MOVIE' | 'SERIES',
    limit: number,
    fetcher: () => Promise<Array<{ id: number; media_type?: string; genre_ids?: number[]; popularity?: number | null }>>,
  ): Promise<TmdbListContentRef[]> {
    if (!this.tmdb.isConfigured()) return [];
    const cacheKey = `tmdb:feed:v2:${feedKey}:${type}:${limit}`;
    const res = await this.withExternalCache<TmdbListContentRef[]>(
      cacheKey,
      'TMDB',
      feedKey.toUpperCase(),
      TRENDS_CACHE_TTL_MS,
      async () => {
        const items = await fetcher();
        if (items.length === 0) return [];
        const fallbackType: ContentType = type === 'SERIES' ? 'SERIES' : 'MOVIE';
        return this.resolveTmdbIdsToContentIds(fallbackType, items, Math.min(limit, 12));
      },
    );
    return res ?? [];
  }

  private mergeSources(
    tmdbRefs: TmdbListContentRef[],
    traktItems: TraktNormalizedItem[],
    cardMap: Map<number, ContentCardDto>,
    metaMap: Map<
      number,
      {
        status: ProductionStatus | null;
        traktRating: number | null;
        traktVotes: number | null;
        traktWatchers: number | null;
        tmdbPopularity: number | null;
        releaseDate: Date | null;
      }
    >,
    limit: number,
    filterFn?: (
      card: ContentCardDto,
      meta:
        | {
            status: ProductionStatus | null;
            effectiveBrAge?: number | null;
            traktRating: number | null;
            traktVotes: number | null;
            traktWatchers: number | null;
            tmdbPopularity: number | null;
            releaseDate: Date | null;
          }
        | undefined,
    ) => boolean,
  ): TrendContentItemDto[] {
    const combined = new Map<
      number,
      {
        sources: Set<TrendSource>;
        traktWatchers: number | null;
        traktListCount: number | null;
        traktRating: number | null;
        traktVotes: number | null;
        tmdbPopularity: number | null;
        orderRank: number;
      }
    >();

    tmdbRefs.forEach((ref, idx) => {
      const existing = combined.get(ref.contentId);
      if (existing) {
        existing.sources.add('TMDB');
        existing.tmdbPopularity = existing.tmdbPopularity ?? ref.tmdbPopularity;
      } else {
        combined.set(ref.contentId, {
          sources: new Set(['TMDB']),
          traktWatchers: null,
          traktListCount: null,
          traktRating: null,
          traktVotes: null,
          tmdbPopularity: ref.tmdbPopularity,
          orderRank: idx * 2,
        });
      }
    });

    traktItems.forEach((item, idx) => {
      const existing = combined.get(item.contentId);
      if (existing) {
        existing.sources.add('TRAKT');
        existing.traktWatchers = item.watchers ?? existing.traktWatchers;
        existing.traktListCount = item.listCount ?? existing.traktListCount;
        existing.traktRating = item.traktRating ?? existing.traktRating;
        existing.traktVotes = item.traktVotes ?? existing.traktVotes;
      } else {
        combined.set(item.contentId, {
          sources: new Set(['TRAKT']),
          traktWatchers: item.watchers ?? null,
          traktListCount: item.listCount ?? null,
          traktRating: item.traktRating ?? null,
          traktVotes: item.traktVotes ?? null,
          tmdbPopularity: null,
          orderRank: idx * 2 + 1,
        });
      }
    });

    const sortedEntries = [...combined.entries()]
      .sort((a, b) => a[1].orderRank - b[1].orderRank);

    const results: TrendContentItemDto[] = [];
    for (const [contentId, entry] of sortedEntries) {
      if (results.length >= limit) break;
      const card = cardMap.get(contentId);
      if (!card) continue;
      if (card.genres?.some((g) => hasExcludedRealityGenre([g.id]))) continue;
      const meta = metaMap.get(contentId);
      if (filterFn && !filterFn(card, meta)) continue;
      results.push({
        ...card,
        sources: [...entry.sources],
        traktWatchers: entry.traktWatchers ?? meta?.traktWatchers ?? null,
        traktListCount: entry.traktListCount,
        traktRating: entry.traktRating ?? meta?.traktRating ?? null,
        traktVotes: entry.traktVotes ?? meta?.traktVotes ?? null,
        tmdbPopularity: entry.tmdbPopularity ?? meta?.tmdbPopularity ?? null,
        releaseDate: meta?.releaseDate ? meta.releaseDate.toISOString().slice(0, 10) : null,
      });
    }
    return results;
  }

  async getTrends(query: TrendsQueryDto, userId?: string) {
    const types: ContentType[] =
      query.type === 'ALL' ? ['MOVIE', 'SERIES'] : [query.type];
    const perTypeLimit = query.type === 'ALL' ? Math.ceil(query.limit / 2) + 2 : query.limit;

    const wantTrending = query.category === 'ALL' || query.category === 'TRENDING';
    const wantPopular = query.category === 'ALL' || query.category === 'POPULAR';
    const wantAnticipated = query.category === 'ALL' || query.category === 'ANTICIPATED';
    const wantNowPlaying = query.category === 'ALL' || query.category === 'NOW_PLAYING';
    const wantLists = query.category === 'ALL' || query.category === 'COMMUNITY_LISTS';

    const [
      tmdbTrendingRefs,
      traktTrendingMovies,
      traktTrendingSeries,
      tmdbPopularMovies,
      tmdbPopularSeries,
      traktPopularMovies,
      traktPopularSeries,
      traktAnticipatedMovies,
      traktAnticipatedSeries,
      tmdbUpcomingMovies,
      tmdbNowPlayingMovies,
      tmdbOnTheAirSeries,
      communityListsRaw,
    ] = await Promise.all([
      wantTrending
        ? this.getCachedTmdbFeed('trending_week', query.type, query.limit, async () => {
            const res = await this.tmdb.getTrending(query.type, 'week', 1);
            return res?.results ?? [];
          })
        : Promise.resolve([]),
      wantTrending && types.includes('MOVIE') && this.trakt
        ? this.trakt.getTrending('MOVIE', perTypeLimit)
        : Promise.resolve([]),
      wantTrending && types.includes('SERIES') && this.trakt
        ? this.trakt.getTrending('SERIES', perTypeLimit)
        : Promise.resolve([]),
      wantPopular && types.includes('MOVIE')
        ? this.getCachedTmdbFeed('popular_movie', 'MOVIE', perTypeLimit, async () => {
            const res = await this.tmdb.getPopular('MOVIE', 1);
            return (res?.results ?? []).map((r) => ({ ...r, media_type: 'movie' }));
          })
        : Promise.resolve([]),
      wantPopular && types.includes('SERIES')
        ? this.getCachedTmdbFeed('popular_series', 'SERIES', perTypeLimit, async () => {
            const res = await this.tmdb.getPopular('SERIES', 1);
            return (res?.results ?? []).map((r) => ({ ...r, media_type: 'tv' }));
          })
        : Promise.resolve([]),
      wantPopular && types.includes('MOVIE') && this.trakt
        ? this.trakt.getPopular('MOVIE', perTypeLimit)
        : Promise.resolve([]),
      wantPopular && types.includes('SERIES') && this.trakt
        ? this.trakt.getPopular('SERIES', perTypeLimit)
        : Promise.resolve([]),
      wantAnticipated && types.includes('MOVIE') && this.trakt
        ? this.trakt.getAnticipated('MOVIE', perTypeLimit)
        : Promise.resolve([]),
      wantAnticipated && types.includes('SERIES') && this.trakt
        ? this.trakt.getAnticipated('SERIES', perTypeLimit)
        : Promise.resolve([]),
      wantAnticipated && types.includes('MOVIE')
        ? this.getCachedTmdbFeed('upcoming_movie', 'MOVIE', perTypeLimit, async () => {
            const res = await this.tmdb.getUpcomingMovies('BR', 1);
            return (res?.results ?? []).map((r) => ({ ...r, media_type: 'movie' }));
          })
        : Promise.resolve([]),
      wantNowPlaying && types.includes('MOVIE')
        ? this.getCachedTmdbFeed('now_playing_movie', 'MOVIE', perTypeLimit, async () => {
            const res = await this.tmdb.getNowPlayingMovies('BR', 1);
            return (res?.results ?? []).map((r) => ({ ...r, media_type: 'movie' }));
          })
        : Promise.resolve([]),
      wantNowPlaying && types.includes('SERIES')
        ? this.getCachedTmdbFeed('on_the_air_series', 'SERIES', perTypeLimit, async () => {
            const res = await this.tmdb.getOnTheAirSeries(1);
            return (res?.results ?? []).map((r) => ({ ...r, media_type: 'tv' }));
          })
        : Promise.resolve([]),
      wantLists && this.trakt ? this.trakt.getPopularLists(4) : Promise.resolve([]),
    ]);

    const traktTrending = [...traktTrendingMovies, ...traktTrendingSeries];
    const traktPopular = [...traktPopularMovies, ...traktPopularSeries];
    const traktAnticipated = [...traktAnticipatedMovies, ...traktAnticipatedSeries];
    const tmdbPopular = [...tmdbPopularMovies, ...tmdbPopularSeries];
    const tmdbNowPlaying = [...tmdbNowPlayingMovies, ...tmdbOnTheAirSeries];

    const allContentIds = new Set<number>();
    for (const ref of [...tmdbTrendingRefs, ...tmdbPopular, ...tmdbUpcomingMovies, ...tmdbNowPlaying]) {
      allContentIds.add(ref.contentId);
    }
    for (const item of [...traktTrending, ...traktPopular, ...traktAnticipated]) {
      allContentIds.add(item.contentId);
    }
    for (const list of communityListsRaw) {
      for (const cid of list.contentIds) allContentIds.add(cid);
    }

    const idList = [...allContentIds];
    const [cardMap, metaRows, userSettings, blockedRows] = await Promise.all([
      loadContentCardMap(this.prisma, idList, userId),
      idList.length > 0 && typeof this.prisma.content?.findMany === 'function'
        ? this.prisma.content.findMany({
            where: { id: { in: idList } },
            select: {
              id: true,
              status: true,
              effectiveBrAge: true,
              traktRating: true,
              traktVotes: true,
              traktWatchers: true,
              tmdbPopularity: true,
              releaseDate: true,
            },
          })
        : Promise.resolve([]),
      userId && typeof this.prisma.userSettings?.findUnique === 'function'
        ? this.prisma.userSettings.findUnique({
            where: { userId },
            select: {
              languageContent: true,
              maxCertificationMovie: true,
              maxCertificationSeries: true,
            },
          })
        : Promise.resolve(null),
      userId && typeof this.prisma.blockedEntity?.findMany === 'function'
        ? this.prisma.blockedEntity.findMany({
            where: { userId },
            select: { contentId: true, personId: true, franchiseId: true },
          })
        : Promise.resolve([]),
    ]);

    const maxAgeMovie = userSettings?.maxCertificationMovie ?? null;
    const maxAgeSeries = userSettings?.maxCertificationSeries ?? null;
    const blockedContentIds = new Set<number>();
    const blockedPersonIds = new Set<number>();
    const blockedFranchiseIds = new Set<number>();
    for (const row of blockedRows ?? []) {
      if (typeof row.contentId === 'number') blockedContentIds.add(row.contentId);
      if (typeof row.personId === 'number') blockedPersonIds.add(row.personId);
      if (typeof row.franchiseId === 'number') blockedFranchiseIds.add(row.franchiseId);
    }

    if (
      idList.length > 0 &&
      (blockedPersonIds.size > 0 || blockedFranchiseIds.size > 0) &&
      typeof this.prisma.content?.findMany === 'function'
    ) {
      const blockedRelRows = await this.prisma.content.findMany({
        where: {
          id: { in: idList },
          OR: [
            ...(blockedFranchiseIds.size > 0
              ? [{ franchises: { some: { franchiseId: { in: [...blockedFranchiseIds] } } } }]
              : []),
            ...(blockedPersonIds.size > 0
              ? [{ credits: { some: { personId: { in: [...blockedPersonIds] } } } }]
              : []),
          ],
        },
        select: { id: true },
      });
      for (const row of blockedRelRows ?? []) {
        blockedContentIds.add(row.id);
      }
    }

    const metaMap = new Map(
      metaRows.map((row) => [
        row.id,
        {
          status: row.status ?? null,
          effectiveBrAge: row.effectiveBrAge ?? null,
          traktRating: row.traktRating,
          traktVotes: row.traktVotes,
          traktWatchers: row.traktWatchers,
          tmdbPopularity: row.tmdbPopularity,
          releaseDate: row.releaseDate,
        },
      ]),
    );

    const isAllowedForUser = (
      card: ContentCardDto,
      meta?: { effectiveBrAge?: number | null },
    ): boolean => {
      if (!userId) return true;
      if (blockedContentIds.has(card.id)) return false;
      const cap = card.type === 'MOVIE' ? maxAgeMovie : maxAgeSeries;
      if (cap !== null) {
        const effAge = card.effectiveBrAge ?? meta?.effectiveBrAge ?? null;
        if (effAge === null || effAge > cap) return false;
      }
      return true;
    };

    const now = new Date();
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const ninetyDaysAgoMs = todayUtc.getTime() - 90 * 24 * 60 * 60 * 1000;
    const nowMs = now.getTime();

    const trendingItems = this.mergeSources(
      tmdbTrendingRefs,
      traktTrending,
      cardMap,
      metaMap,
      query.limit,
      (card, meta) =>
        isAllowedForUser(card, meta) &&
        !isContentUnreleased(meta?.status ?? 'UNKNOWN', meta?.releaseDate ?? null),
    );
    const popularItems = this.mergeSources(
      tmdbPopular,
      traktPopular,
      cardMap,
      metaMap,
      query.limit,
      (card, meta) =>
        isAllowedForUser(card, meta) &&
        !isContentUnreleased(meta?.status ?? 'UNKNOWN', meta?.releaseDate ?? null),
    );
    const anticipatedItems = this.mergeSources(
      tmdbUpcomingMovies,
      traktAnticipated,
      cardMap,
      metaMap,
      query.limit,
      (card, meta) =>
        isAllowedForUser(card, meta) &&
        (isContentUnreleased(meta?.status ?? 'UNKNOWN', meta?.releaseDate ?? null) ||
          (meta?.releaseDate != null && meta.releaseDate.getTime() > todayUtc.getTime())),
    );
    const nowPlayingItems = this.mergeSources(
      tmdbNowPlaying,
      [],
      cardMap,
      metaMap,
      query.limit,
      (card, meta) => {
        if (!isAllowedForUser(card, meta)) return false;
        if (isContentUnreleased(meta?.status ?? 'UNKNOWN', meta?.releaseDate ?? null)) {
          return false;
        }
        if (card.type === 'MOVIE') {
          if (!meta?.releaseDate) return false;
          const releaseMs = meta.releaseDate.getTime();
          return releaseMs >= ninetyDaysAgoMs && releaseMs <= nowMs;
        }
        // SERIES: em exibição (RETURNING) ou lançamento recente nos últimos 90 dias
        if (meta?.status === 'RETURNING') return true;
        if (meta?.releaseDate) {
          const releaseMs = meta.releaseDate.getTime();
          return releaseMs >= ninetyDaysAgoMs && releaseMs <= nowMs;
        }
        return false;
      },
    );

    const communityLists = communityListsRaw.map((list) => ({
      traktListId: list.traktListId,
      slug: list.slug,
      name: list.name,
      description: list.description,
      likes: list.likes,
      itemCount: list.itemCount,
      username: list.username,
      sampleItems: list.contentIds
        .map((id) => cardMap.get(id))
        .filter((item): item is ContentCardDto => Boolean(item))
        .filter((item) => isAllowedForUser(item, metaMap.get(item.id))),
    }));

    return {
      cachedAt: new Date().toISOString(),
      sourcesStatus: {
        tmdb: this.tmdb.isConfigured(),
        trakt: Boolean(this.trakt?.isConfigured()),
      },
      sections: {
        trending: {
          title: 'Em alta agora',
          description: 'Combinando audiência em tempo real da Trakt com alta semanal do TMDB (métricas separadas por fonte).',
          items: trendingItems,
        },
        popular: {
          title: 'Mais populares',
          description: 'Títulos com maior popularidade no catálogo TMDB e comunidade Trakt.',
          items: popularItems,
        },
        anticipated: {
          title: 'Mais aguardados',
          description: 'Próximas estreias no TMDB e títulos mais salvos em listas da Trakt.',
          items: anticipatedItems,
        },
        nowPlaying: {
          title: 'Em cartaz e no ar',
          description: 'Filmes em cartaz no Brasil e séries atualmente em exibição.',
          items: nowPlayingItems,
        },
      },
      communityLists,
    };
  }

  private async ensureCalendarExternalFeeds(type: 'ALL' | 'MOVIE' | 'SERIES') {
    const syncTasks: Promise<unknown>[] = [];
    if (type !== 'SERIES' && this.tmdb.isConfigured()) {
      syncTasks.push(
        this.withExternalCache(
          'calendar:tmdb:v2:upcoming_movies',
          'TMDB',
          'CALENDAR_UPCOMING',
          CALENDAR_SYNC_TTL_MS,
          async () => {
            const [upcoming, nowPlaying] = await Promise.all([
              this.tmdb.getUpcomingMovies('BR', 1),
              this.tmdb.getNowPlayingMovies('BR', 1),
            ]);
            const [upcomingRefs, nowPlayingRefs] = await Promise.all([
              this.resolveTmdbIdsToContentIds('MOVIE', (upcoming?.results ?? []).slice(0, 6), 6),
              this.resolveTmdbIdsToContentIds('MOVIE', (nowPlaying?.results ?? []).slice(0, 6), 6),
            ]);
            return [...upcomingRefs, ...nowPlayingRefs];
          },
        ),
      );
    }

    if (type !== 'MOVIE' && this.tmdb.isConfigured()) {
      syncTasks.push(
        this.withExternalCache(
          'calendar:tmdb:v2:on_air_series',
          'TMDB',
          'CALENDAR_SERIES',
          CALENDAR_SYNC_TTL_MS,
          async () => {
            const [onAir, airingToday] = await Promise.all([
              this.tmdb.getOnTheAirSeries(1),
              this.tmdb.getAiringTodaySeries(1),
            ]);
            const [onAirRefs, airingTodayRefs] = await Promise.all([
              this.resolveTmdbIdsToContentIds('SERIES', (onAir?.results ?? []).slice(0, 6), 6),
              this.resolveTmdbIdsToContentIds('SERIES', (airingToday?.results ?? []).slice(0, 6), 6),
            ]);
            return [...onAirRefs, ...airingTodayRefs];
          },
        ),
      );
    }

    if (this.trakt?.isConfigured()) {
      if (type !== 'SERIES') {
        syncTasks.push(this.trakt.getAnticipated('MOVIE', 10));
      }
      if (type !== 'MOVIE') {
        syncTasks.push(this.trakt.getAnticipated('SERIES', 10));
      }
    }

    await Promise.allSettled(syncTasks);
  }

  async getCalendar(query: CalendarQueryDto, userId?: string) {
    await this.ensureCalendarExternalFeeds(query.type);

    const now = new Date();
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const dayMs = 24 * 60 * 60 * 1000;

    let rangeStart = new Date(todayUtc.getTime() - 14 * dayMs);
    let rangeEnd = new Date(todayUtc.getTime() + 30 * dayMs);
    if (query.period === 'WEEK') {
      rangeStart = todayUtc;
      rangeEnd = new Date(todayUtc.getTime() + 7 * dayMs);
    } else if (query.period === 'MONTH') {
      rangeStart = new Date(todayUtc.getTime() - 7 * dayMs);
      rangeEnd = new Date(todayUtc.getTime() + 30 * dayMs);
    } else if (query.period === 'QUARTER') {
      rangeStart = todayUtc;
      rangeEnd = new Date(todayUtc.getTime() + 90 * dayMs);
    } else if (query.period === 'RECENT') {
      rangeStart = new Date(todayUtc.getTime() - 45 * dayMs);
      rangeEnd = todayUtc;
    } else if (query.period === 'UPCOMING') {
      rangeStart = todayUtc;
      rangeEnd = new Date(todayUtc.getTime() + 365 * dayMs);
    } else if (query.period === 'ALL') {
      rangeStart = new Date(todayUtc.getTime() - 45 * dayMs);
      rangeEnd = new Date(todayUtc.getTime() + 365 * dayMs);
    }

    const typeFilter: Prisma.ContentWhereInput =
      query.type === 'ALL' ? {} : { type: query.type };

    let trackedIds = new Set<number>();
    let releaseAlertIds = new Set<number>();
    let trackedSeriesIds: number[] = [];
    let globalMovieReleasesEnabled = false;
    let globalSeriesReleasesEnabled = false;

    const applyCompatibility = Boolean(query.onlyCompatible && userId);
    const blockedContentIds = new Set<number>();
    const blockedPersonIds = new Set<number>();
    const blockedFranchiseIds = new Set<number>();
    const avoidGenreIds = new Set<number>();
    const preferredGenreIds = new Set<number>();
    let maxAgeMovie: number | null = null;
    let maxAgeSeries: number | null = null;

    if (userId) {
      const [
        wishlistRows,
        userSeriesRows,
        alertRows,
        notifPrefs,
        userSettings,
        blockedRows,
        genrePrefRows,
        activeTasteProfile,
      ] = await Promise.all([
        this.prisma.userContent.findMany({
          where: { userId, inWishlist: true },
          select: { contentId: true },
        }),
        this.prisma.userSeries.findMany({
          where: { userId, status: { in: ['WATCHING', 'WANT_TO_WATCH'] } },
          select: { seriesId: true },
        }),
        this.prisma.userReleaseAlert.findMany({
          where: { userId },
          select: { contentId: true },
        }),
        this.prisma.notificationPreference.findMany({
          where: {
            userId,
            category: { in: ['UPCOMING_RELEASE', 'NEW_EPISODE', 'NEW_SEASON'] },
          },
        }),
        typeof this.prisma.userSettings?.findUnique === 'function'
          ? this.prisma.userSettings.findUnique({
              where: { userId },
              select: { maxCertificationMovie: true, maxCertificationSeries: true },
            })
          : Promise.resolve(null),
        typeof this.prisma.blockedEntity?.findMany === 'function'
          ? this.prisma.blockedEntity.findMany({
              where: { userId },
              select: { contentId: true, personId: true, franchiseId: true },
            })
          : Promise.resolve([]),
        applyCompatibility && typeof this.prisma.userGenrePreference?.findMany === 'function'
          ? this.prisma.userGenrePreference.findMany({
              where: { userId },
              select: { genreId: true, mode: true },
            })
          : Promise.resolve([]),
        applyCompatibility && typeof this.prisma.tasteProfile?.findFirst === 'function'
          ? this.prisma.tasteProfile.findFirst({
              where: { userId, isActive: true },
              include: {
                weights: {
                  where: { dimension: 'GENRE' },
                  select: { refKey: true, learnedWeight: true, manualWeight: true },
                },
              },
            })
          : Promise.resolve(null),
      ]);

      trackedSeriesIds = userSeriesRows.map((s) => s.seriesId);
      releaseAlertIds = new Set(alertRows.map((a) => a.contentId));
      trackedIds = new Set([
        ...wishlistRows.map((w) => w.contentId),
        ...trackedSeriesIds,
        ...releaseAlertIds,
      ]);
      globalMovieReleasesEnabled = notifPrefs.some(
        (p) => p.category === 'UPCOMING_RELEASE' && p.enabled,
      );
      globalSeriesReleasesEnabled = notifPrefs.some(
        (p) => (p.category === 'NEW_EPISODE' || p.category === 'NEW_SEASON') && p.enabled,
      );

      // N7/S3 e bloqueios individuais aplicam-se sempre para usuário autenticado
      maxAgeMovie = userSettings?.maxCertificationMovie ?? null;
      maxAgeSeries = userSettings?.maxCertificationSeries ?? null;
      for (const row of blockedRows ?? []) {
        if (typeof row.contentId === 'number') blockedContentIds.add(row.contentId);
        if (typeof row.personId === 'number') blockedPersonIds.add(row.personId);
        if (typeof row.franchiseId === 'number') blockedFranchiseIds.add(row.franchiseId);
      }

      if (applyCompatibility) {
        for (const pref of genrePrefRows ?? []) {
          if (pref.mode === 'AVOID') avoidGenreIds.add(pref.genreId);
          else if (pref.mode === 'EXPLORE') preferredGenreIds.add(pref.genreId);
        }
        for (const weight of activeTasteProfile?.weights ?? []) {
          const gid = Number(weight.refKey);
          if (!Number.isInteger(gid) || gid <= 0) continue;
          const eff = weight.manualWeight ?? weight.learnedWeight ?? 0;
          if (eff >= 0.15) preferredGenreIds.add(gid);
          else if (eff <= -0.5) avoidGenreIds.add(gid);
        }
      }
    }

    const hasProfilePreferences =
      preferredGenreIds.size > 0 ||
      avoidGenreIds.size > 0 ||
      maxAgeMovie !== null ||
      maxAgeSeries !== null;

    if (query.onlyTracked && trackedIds.size === 0) {
      return {
        cachedAt: new Date().toISOString(),
        period: query.period,
        items: [] as CalendarEntryDto[],
        tbaItems: [] as CalendarEntryDto[],
        trackingSummary: {
          trackedCount: 0,
          globalMovieReleasesEnabled,
          globalSeriesReleasesEnabled,
          compatibilityApplied: applyCompatibility,
          hasProfilePreferences,
        },
        streamingDisclaimer:
          'As datas exibidas representam a estreia original do filme, temporada ou episódio (TMDB/Trakt) e podem diferir da chegada em streamings no Brasil.',
      };
    }

    const trackedIdArray = [...trackedIds];
    const blockedIdArray = [...blockedContentIds];
    const blockedPersonArray = [...blockedPersonIds];
    const blockedFranchiseArray = [...blockedFranchiseIds];

    const sqlAgeFilter: Prisma.ContentWhereInput =
      userId && (maxAgeMovie !== null || maxAgeSeries !== null)
        ? {
            OR: [
              {
                type: 'MOVIE',
                ...(maxAgeMovie !== null ? { effectiveBrAge: { not: null, lte: maxAgeMovie } } : {}),
              },
              {
                type: 'SERIES',
                ...(maxAgeSeries !== null ? { effectiveBrAge: { not: null, lte: maxAgeSeries } } : {}),
              },
            ],
          }
        : {};

    const baseCalWhere: Prisma.ContentWhereInput = {
      ...typeFilter,
      ...EXCLUDED_REALITY_VARIETY_WHERE,
      status: { not: 'CANCELED' },
      ...sqlAgeFilter,
      ...(query.onlyTracked ? { id: { in: trackedIdArray } } : {}),
      ...(blockedIdArray.length > 0 ? { id: { notIn: blockedIdArray } } : {}),
      ...(blockedPersonArray.length > 0
        ? { credits: { none: { personId: { in: blockedPersonArray } } } }
        : {}),
      ...(blockedFranchiseArray.length > 0
        ? { franchises: { none: { franchiseId: { in: blockedFranchiseArray } } } }
        : {}),
    };

    const datedTake = applyCompatibility ? query.limit * 4 : query.limit * 2;
    const datedInclude = {
      translations: true,
      genres: { select: { genreId: true } },
      series: {
        select: {
          nextEpisodeAirDate: true,
          numberOfSeasons: true,
          inProduction: true,
        },
      },
      availability: {
        where: { country: 'BR' },
        select: { providerId: true },
        take: 1,
      },
    } as const;

    const [premiereContents, returnSeriesContents, tbaContents, upcomingEpisodes] =
      await Promise.all([
        this.prisma.content.findMany({
          where: {
            ...baseCalWhere,
            releaseDate: { gte: rangeStart, lte: rangeEnd },
          },
          include: datedInclude,
          orderBy: [{ releaseDate: 'asc' }, { tmdbPopularity: 'desc' }],
          take: datedTake,
        }),
        query.type !== 'MOVIE'
          ? this.prisma.content.findMany({
              where: {
                ...baseCalWhere,
                type: 'SERIES',
                series: {
                  nextEpisodeAirDate: { gte: rangeStart, lte: rangeEnd },
                },
              },
              include: datedInclude,
              orderBy: [
                { series: { nextEpisodeAirDate: 'asc' } },
                { tmdbPopularity: 'desc' },
              ],
              take: datedTake,
            })
          : Promise.resolve([]),
        query.period === 'RECENT'
          ? Promise.resolve([])
          : this.prisma.content.findMany({
              where: {
                ...baseCalWhere,
                releaseDate: null,
                status: { in: ['RUMORED', 'PLANNED', 'IN_PRODUCTION', 'POST_PRODUCTION'] },
                OR: [
                  { series: null },
                  { series: { nextEpisodeAirDate: null } },
                ],
              },
              include: {
                translations: true,
                genres: { select: { genreId: true } },
                availability: {
                  where: { country: 'BR' },
                  select: { providerId: true },
                  take: 1,
                },
              },
              orderBy: [{ tmdbPopularity: 'desc' }, { id: 'desc' }],
              take: applyCompatibility ? 32 : 16,
            }),
        query.type !== 'MOVIE' && trackedSeriesIds.length > 0 && typeof this.prisma.episode?.findMany === 'function'
          ? this.prisma.episode.findMany({
              where: {
                airDate: { gte: rangeStart, lte: rangeEnd },
                season: {
                  seriesId: { in: trackedSeriesIds },
                  series: {
                    content: {
                      ...EXCLUDED_REALITY_VARIETY_WHERE,
                      status: { not: 'CANCELED' },
                    },
                  },
                },
              },
              include: {
                season: {
                  select: {
                    seasonNumber: true,
                    seriesId: true,
                    series: {
                      select: {
                        content: {
                          include: {
                            translations: true,
                            genres: { select: { genreId: true } },
                            availability: {
                              where: { country: 'BR' },
                              select: { providerId: true },
                              take: 1,
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
              orderBy: [{ airDate: 'asc' }],
              take: 30,
            })
          : Promise.resolve([]),
      ]);

    const datedById = new Map<number, (typeof premiereContents)[number]>();
    for (const c of premiereContents) datedById.set(c.id, c);
    for (const c of returnSeriesContents) {
      if (!datedById.has(c.id)) datedById.set(c.id, c);
    }
    const datedContents = [...datedById.values()];

    if (
      userId &&
      (blockedPersonIds.size > 0 || blockedFranchiseIds.size > 0) &&
      typeof this.prisma.content?.findMany === 'function'
    ) {
      const candidateIds = Array.from(
        new Set<number>([
          ...datedContents.map((c) => c.id),
          ...tbaContents.map((c) => c.id),
          ...upcomingEpisodes
            .map((ep) => ep.season?.series?.content?.id)
            .filter((id): id is number => typeof id === 'number'),
        ]),
      );
      if (candidateIds.length > 0) {
        const blockedRelRows = await this.prisma.content.findMany({
          where: {
            id: { in: candidateIds },
            OR: [
              ...(blockedFranchiseIds.size > 0
                ? [{ franchises: { some: { franchiseId: { in: [...blockedFranchiseIds] } } } }]
                : []),
              ...(blockedPersonIds.size > 0
                ? [{ credits: { some: { personId: { in: [...blockedPersonIds] } } } }]
                : []),
            ],
          },
          select: { id: true },
        });
        for (const row of blockedRelRows ?? []) {
          blockedContentIds.add(row.id);
        }
      }
    }

    const isEligibleCalendarContent = (content: {
      id: number;
      type: ContentType;
      effectiveBrAge: number | null;
      genres?: Array<{ genreId: number }>;
    }): boolean => {
      const genreIds = (content.genres ?? []).map((g) => g.genreId);
      if (hasExcludedRealityGenre(genreIds)) return false;

      if (userId) {
        if (blockedContentIds.has(content.id)) return false;
        const cap = content.type === 'MOVIE' ? maxAgeMovie : maxAgeSeries;
        if (cap !== null && (content.effectiveBrAge === null || content.effectiveBrAge > cap)) {
          return false;
        }
      }

      if (!applyCompatibility) return true;
      if (trackedIds.has(content.id)) return true;
      if (genreIds.some((gid) => avoidGenreIds.has(gid))) return false;
      if (preferredGenreIds.size > 0) {
        return genreIds.some((gid) => preferredGenreIds.has(gid));
      }
      return true;
    };

    const filteredDatedContents = (datedContents ?? []).filter((c) => isEligibleCalendarContent(c));
    const filteredTbaContents = (tbaContents ?? []).filter((c) => isEligibleCalendarContent(c)).slice(0, 16);
    const filteredUpcomingEpisodes = upcomingEpisodes.filter((ep) => {
      const content = ep.season?.series?.content;
      return content ? isEligibleCalendarContent(content) : false;
    });

    const datedEntries: CalendarEntryDto[] = [];
    const seenKeys = new Set<string>();

    const toEntryDateMeta = (d: Date | null) => {
      if (!d) {
        return { dateStr: null, daysUntil: null, isImminent: false, dateConfirmed: false };
      }
      const dateStr = d.toISOString().slice(0, 10);
      const targetUtc = new Date(`${dateStr}T00:00:00.000Z`);
      const daysUntil = Math.round((targetUtc.getTime() - todayUtc.getTime()) / dayMs);
      return {
        dateStr,
        daysUntil,
        isImminent: daysUntil >= 0 && daysUntil <= 7,
        dateConfirmed: true,
      };
    };

    for (const c of filteredDatedContents) {
      const title =
        c.translations.find((t) => t.language === 'pt-BR')?.title ??
        c.translations[0]?.title ??
        c.originalTitle;
      const nextEp = c.series?.nextEpisodeAirDate ?? null;
      const useNextEp =
        c.type === 'SERIES' &&
        nextEp &&
        nextEp.getTime() >= rangeStart.getTime() &&
        nextEp.getTime() <= rangeEnd.getTime();
      const targetDate = useNextEp ? nextEp : c.releaseDate;
      if (!targetDate) continue;

      const meta = toEntryDateMeta(targetDate);
      const entryKind: CalendarEntryDto['entryKind'] =
        c.type === 'MOVIE'
          ? 'MOVIE_RELEASE'
          : useNextEp
            ? (c.series?.numberOfSeasons ?? 1) > 1
              ? 'SEASON_RETURN'
              : 'SERIES_PREMIERE'
            : 'SERIES_PREMIERE';

      const key = `content:${c.id}:${entryKind}:${meta.dateStr}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      datedEntries.push({
        key,
        contentId: c.id,
        type: c.type,
        title,
        posterPath: c.posterPath,
        backdropPath: c.backdropPath,
        effectiveBrAge: c.effectiveBrAge,
        entryKind,
        releaseDate: meta.dateStr,
        dateConfirmed: meta.dateConfirmed,
        daysUntil: meta.daysUntil,
        isImminent: meta.isImminent,
        isTracked: trackedIds.has(c.id),
        releaseAlertActive: releaseAlertIds.has(c.id),
        episodeInfo: useNextEp ? 'Próximo episódio previsto' : null,
        traktListCount: null,
        tmdbPopularity: c.tmdbPopularity ?? null,
        hasBrStreaming: c.availability.length > 0,
        streamingNote:
          c.availability.length > 0
            ? 'Catálogo BR detectado — consulte Onde Assistir nos detalhes.'
            : 'Data de lançamento oficial — disponibilidade em streaming no Brasil pode variar.',
      });
    }

    for (const ep of filteredUpcomingEpisodes) {
      const content = ep.season?.series?.content;
      if (!content || !ep.airDate) continue;
      const title =
        content.translations.find((t) => t.language === 'pt-BR')?.title ??
        content.translations[0]?.title ??
        content.originalTitle;
      const meta = toEntryDateMeta(ep.airDate);
      const code = `T${String(ep.season.seasonNumber).padStart(2, '0')}E${String(ep.episodeNumber).padStart(2, '0')}`;
      const key = `ep:${content.id}:${code}:${meta.dateStr}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      datedEntries.push({
        key,
        contentId: content.id,
        type: 'SERIES',
        title,
        posterPath: content.posterPath,
        backdropPath: content.backdropPath,
        effectiveBrAge: content.effectiveBrAge,
        entryKind: 'EPISODE_AIR',
        releaseDate: meta.dateStr,
        dateConfirmed: meta.dateConfirmed,
        daysUntil: meta.daysUntil,
        isImminent: meta.isImminent,
        isTracked: true,
        releaseAlertActive: releaseAlertIds.has(content.id),
        episodeInfo: ep.name ? `${code} · ${ep.name}` : code,
        traktListCount: null,
        tmdbPopularity: content.tmdbPopularity ?? null,
        hasBrStreaming: content.availability.length > 0,
        streamingNote: 'Exibição do episódio conforme calendário original (TMDB).',
      });
    }

    datedEntries.sort((a, b) => {
      if (a.releaseDate && b.releaseDate && a.releaseDate !== b.releaseDate) {
        return a.releaseDate.localeCompare(b.releaseDate);
      }
      if (a.isTracked !== b.isTracked) return a.isTracked ? -1 : 1;
      return (b.tmdbPopularity ?? 0) - (a.tmdbPopularity ?? 0);
    });

    const tbaItems: CalendarEntryDto[] = filteredTbaContents.map((c) => {
      const title =
        c.translations.find((t) => t.language === 'pt-BR')?.title ??
        c.translations[0]?.title ??
        c.originalTitle;
      return {
        key: `tba:${c.id}`,
        contentId: c.id,
        type: c.type,
        title,
        posterPath: c.posterPath,
        backdropPath: c.backdropPath,
        effectiveBrAge: c.effectiveBrAge,
        entryKind: c.type === 'MOVIE' ? 'MOVIE_RELEASE' : 'SERIES_PREMIERE',
        releaseDate: null,
        dateConfirmed: false,
        daysUntil: null,
        isImminent: false,
        isTracked: trackedIds.has(c.id),
        releaseAlertActive: releaseAlertIds.has(c.id),
        episodeInfo: 'Data oficial ainda não confirmada',
        traktListCount: null,
        tmdbPopularity: c.tmdbPopularity ?? null,
        hasBrStreaming: c.availability.length > 0,
        streamingNote: 'Lançamento aguardado sem data confirmada no TMDB.',
      };
    });

    return {
      cachedAt: now.toISOString(),
      period: query.period,
      items: datedEntries.slice(0, query.limit),
      tbaItems,
      trackingSummary: {
        trackedCount: trackedIds.size,
        globalMovieReleasesEnabled,
        globalSeriesReleasesEnabled,
        compatibilityApplied: applyCompatibility,
        hasProfilePreferences,
      },
      streamingDisclaimer:
        'As datas exibidas representam a estreia original do filme, temporada ou episódio (TMDB/Trakt) e podem diferir da entrada em streamings no Brasil.',
    };
  }
}
