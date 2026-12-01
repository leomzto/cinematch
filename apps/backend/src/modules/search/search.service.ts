import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@cinematch/database';
import type { ContentCardDto } from '@cinematch/shared';
import { loadContentCardMap } from '../../common/content-card-loader';
import { resolveLocalizedTranslation } from '../../common/content-helpers';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { TmdbClient } from '../catalog/tmdb.client';
import type {
  CreateSavedSearchDto,
  SearchQueryDto,
  SuggestionsQueryDto,
} from './search.dto';

export interface UserSearchContext {
  preferredLanguage: string;
  blockedContentIds: number[];
  blockedPersonIds: number[];
  blockedFranchiseIds: number[];
  movieMaxBrAge: number | null;
  seriesMaxBrAge: number | null;
}

export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function resolveEffectiveAgeCaps(
  queryMaxBrAge: number | undefined,
  settingsMovieMax: number | null | undefined,
  settingsSeriesMax: number | null | undefined,
): { movieMaxBrAge: number | null; seriesMaxBrAge: number | null } {
  const combine = (a: number | undefined, b: number | null | undefined): number | null => {
    if (typeof a === 'number' && typeof b === 'number') return Math.min(a, b);
    if (typeof a === 'number') return a;
    if (typeof b === 'number') return b;
    return null;
  };
  return {
    movieMaxBrAge: combine(queryMaxBrAge, settingsMovieMax),
    seriesMaxBrAge: combine(queryMaxBrAge, settingsSeriesMax),
  };
}

const TMDB_SYNC_CACHE_TTL_MS = 3 * 60 * 1000;
const TMDB_SYNC_CACHE_MAX_ENTRIES = 500;

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);
  private readonly recentTmdbSyncs = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly tmdb: TmdbClient,
    private readonly catalogService: CatalogService,
  ) {}

  private async getUserContext(
    userId: string | undefined,
    queryMaxBrAge?: number,
  ): Promise<UserSearchContext> {
    if (!userId) {
      return {
        preferredLanguage: 'pt-BR',
        blockedContentIds: [],
        blockedPersonIds: [],
        blockedFranchiseIds: [],
        ...resolveEffectiveAgeCaps(queryMaxBrAge, null, null),
      };
    }

    const [settings, blocks] = await Promise.all([
      this.prisma.userSettings.findUnique({ where: { userId } }),
      this.prisma.blockedEntity.findMany({ where: { userId } }),
    ]);

    return {
      preferredLanguage: settings?.languageContent ?? 'pt-BR',
      blockedContentIds: blocks
        .map((b) => b.contentId)
        .filter((v): v is number => v !== null),
      blockedPersonIds: blocks
        .map((b) => b.personId)
        .filter((v): v is number => v !== null),
      blockedFranchiseIds: blocks
        .map((b) => b.franchiseId)
        .filter((v): v is number => v !== null),
      ...resolveEffectiveAgeCaps(
        queryMaxBrAge,
        settings?.maxCertificationMovie ?? null,
        settings?.maxCertificationSeries ?? null,
      ),
    };
  }

  private buildContentFilterConditions(
    ctx: UserSearchContext,
    filters: {
      q?: string;
      type?: 'ALL' | 'MOVIE' | 'SERIES';
      genreIds?: number[];
      yearFrom?: number;
      yearTo?: number;
      country?: string;
      language?: string;
      minTmdbRating?: number;
      minImdbRating?: number;
      providerIds?: number[];
      status?: string;
    },
  ): Prisma.Sql[] {
    const conditions: Prisma.Sql[] = [];

    if (filters.type && filters.type !== 'ALL') {
      conditions.push(Prisma.sql`c."type" = ${filters.type}::"ContentType"`);
    }

    if (ctx.blockedContentIds.length > 0) {
      conditions.push(Prisma.sql`NOT (c."id" = ANY(${ctx.blockedContentIds}::int[]))`);
    }

    if (ctx.blockedPersonIds.length > 0) {
      conditions.push(Prisma.sql`
        NOT EXISTS (
          SELECT 1 FROM "PersonOnContent" poc_blk
          WHERE poc_blk."contentId" = c."id"
            AND poc_blk."personId" = ANY(${ctx.blockedPersonIds}::int[])
        )
      `);
    }

    if (ctx.blockedFranchiseIds.length > 0) {
      conditions.push(Prisma.sql`
        NOT EXISTS (
          SELECT 1 FROM "ContentFranchise" cf_blk
          WHERE cf_blk."contentId" = c."id"
            AND cf_blk."franchiseId" = ANY(${ctx.blockedFranchiseIds}::int[])
        )
      `);
    }

    // N7 conservative BR age filter: unknown (NULL) titles MUST be hidden when cap is active
    if (ctx.movieMaxBrAge !== null) {
      conditions.push(Prisma.sql`
        (c."type" <> 'MOVIE'::"ContentType" OR (c."effectiveBrAge" IS NOT NULL AND c."effectiveBrAge" <= ${ctx.movieMaxBrAge}))
      `);
    }
    if (ctx.seriesMaxBrAge !== null) {
      conditions.push(Prisma.sql`
        (c."type" <> 'SERIES'::"ContentType" OR (c."effectiveBrAge" IS NOT NULL AND c."effectiveBrAge" <= ${ctx.seriesMaxBrAge}))
      `);
    }

    if (filters.genreIds && filters.genreIds.length > 0) {
      conditions.push(Prisma.sql`
        EXISTS (
          SELECT 1 FROM "ContentGenre" cg
          WHERE cg."contentId" = c."id"
            AND cg."genreId" = ANY(${filters.genreIds}::int[])
        )
      `);
    }

    if (filters.yearFrom !== undefined) {
      conditions.push(Prisma.sql`c."releaseYear" >= ${filters.yearFrom}`);
    }
    if (filters.yearTo !== undefined) {
      conditions.push(Prisma.sql`c."releaseYear" <= ${filters.yearTo}`);
    }
    if (filters.country !== undefined) {
      conditions.push(Prisma.sql`${filters.country} = ANY(c."originCountries")`);
    }
    if (filters.language !== undefined) {
      conditions.push(Prisma.sql`lower(c."originalLanguage") = lower(${filters.language})`);
    }
    if (filters.minTmdbRating !== undefined) {
      conditions.push(Prisma.sql`c."tmdbRating" >= ${filters.minTmdbRating}`);
    }
    if (filters.minImdbRating !== undefined) {
      conditions.push(Prisma.sql`c."imdbRating" >= ${filters.minImdbRating}`);
    }
    if (filters.status !== undefined) {
      conditions.push(Prisma.sql`c."status" = ${filters.status}::"ProductionStatus"`);
    }
    if (filters.providerIds && filters.providerIds.length > 0) {
      conditions.push(Prisma.sql`
        EXISTS (
          SELECT 1 FROM "ContentAvailability" ca
          WHERE ca."contentId" = c."id"
            AND ca."providerId" = ANY(${filters.providerIds}::int[])
        )
      `);
    }

    if (filters.q) {
      const q = filters.q;
      const escaped = escapeLikePattern(q);
      conditions.push(Prisma.sql`
        (
          public.immutable_unaccent(lower(c."originalTitle")) % public.immutable_unaccent(lower(${q}))
          OR public.immutable_unaccent(lower(c."originalTitle")) %> public.immutable_unaccent(lower(${q}))
          OR public.immutable_unaccent(lower(c."originalTitle")) LIKE '%' || public.immutable_unaccent(lower(${escaped})) || '%' ESCAPE '\'
          OR to_tsvector('pg_catalog.simple'::regconfig, public.immutable_unaccent(c."originalTitle")) @@ websearch_to_tsquery('pg_catalog.simple'::regconfig, public.immutable_unaccent(${q}))
          OR EXISTS (
            SELECT 1 FROM "ContentTranslation" ct
            WHERE ct."contentId" = c."id"
              AND (
                public.immutable_unaccent(lower(ct."title")) % public.immutable_unaccent(lower(${q}))
                OR public.immutable_unaccent(lower(ct."title")) %> public.immutable_unaccent(lower(${q}))
                OR public.immutable_unaccent(lower(ct."title")) LIKE '%' || public.immutable_unaccent(lower(${escaped})) || '%' ESCAPE '\'
                OR to_tsvector('pg_catalog.simple'::regconfig, public.immutable_unaccent(ct."title")) @@ websearch_to_tsquery('pg_catalog.simple'::regconfig, public.immutable_unaccent(${q}))
                OR to_tsvector('pg_catalog.simple'::regconfig, public.immutable_unaccent(coalesce(ct."overview", ''))) @@ websearch_to_tsquery('pg_catalog.simple'::regconfig, public.immutable_unaccent(${q}))
              )
          )
          OR EXISTS (
            SELECT 1 FROM "PersonOnContent" poc
            JOIN "Person" p ON p."id" = poc."personId"
            WHERE poc."contentId" = c."id"
              AND (
                public.immutable_unaccent(lower(p."name")) % public.immutable_unaccent(lower(${q}))
                OR public.immutable_unaccent(lower(p."name")) %> public.immutable_unaccent(lower(${q}))
                OR public.immutable_unaccent(lower(p."name")) LIKE '%' || public.immutable_unaccent(lower(${escaped})) || '%' ESCAPE '\'
              )
          )
          OR EXISTS (
            SELECT 1 FROM "ContentFranchise" cf
            JOIN "Franchise" f ON f."id" = cf."franchiseId"
            WHERE cf."contentId" = c."id"
              AND (
                public.immutable_unaccent(lower(f."name")) % public.immutable_unaccent(lower(${q}))
                OR public.immutable_unaccent(lower(f."name")) %> public.immutable_unaccent(lower(${q}))
                OR public.immutable_unaccent(lower(f."name")) LIKE '%' || public.immutable_unaccent(lower(${escaped})) || '%' ESCAPE '\'
              )
          )
        )
      `);
    }

    return conditions;
  }

  private async queryContentPage(
    ctx: UserSearchContext,
    query: SearchQueryDto,
  ): Promise<{ ids: number[]; total: number }> {
    const conditions = this.buildContentFilterConditions(ctx, query);
    const whereSql =
      conditions.length > 0 ? Prisma.join(conditions, ' AND ') : Prisma.sql`TRUE`;

    const countRows = await this.prisma.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
      SELECT COUNT(*)::bigint AS total
      FROM "Content" c
      WHERE ${whereSql}
    `);
    const total = Number(countRows[0]?.total ?? 0n);
    if (total === 0) {
      return { ids: [], total: 0 };
    }

    const offset = (query.page - 1) * query.limit;
    const q = query.q;
    const escaped = q ? escapeLikePattern(q) : '';

    let orderSql: Prisma.Sql;
    if (query.sort === 'popularity') {
      orderSql = Prisma.sql`c."tmdbPopularity" DESC NULLS LAST, c."id" ASC`;
    } else if (query.sort === 'rating') {
      orderSql = Prisma.sql`c."tmdbRating" DESC NULLS LAST, c."imdbRating" DESC NULLS LAST, c."id" ASC`;
    } else if (query.sort === 'releaseDate') {
      orderSql = Prisma.sql`c."releaseDate" DESC NULLS LAST, c."releaseYear" DESC NULLS LAST, c."id" ASC`;
    } else if (query.sort === 'title') {
      orderSql = Prisma.sql`
        public.immutable_unaccent(lower(
          COALESCE(
            (SELECT ct."title" FROM "ContentTranslation" ct WHERE ct."contentId" = c."id" AND lower(ct."language") = lower(${ctx.preferredLanguage}) LIMIT 1),
            (SELECT ct."title" FROM "ContentTranslation" ct WHERE ct."contentId" = c."id" AND lower(ct."language") = 'pt-br' LIMIT 1),
            c."originalTitle"
          )
        )) ASC,
        c."id" ASC
      `;
    } else if (q) {
      orderSql = Prisma.sql`
        (
          CASE
            WHEN public.immutable_unaccent(lower(c."originalTitle")) = public.immutable_unaccent(lower(${q})) THEN 100.0
            WHEN public.immutable_unaccent(lower(c."originalTitle")) LIKE public.immutable_unaccent(lower(${escaped})) || '%' ESCAPE '\' THEN 50.0
            WHEN public.immutable_unaccent(lower(c."originalTitle")) LIKE '%' || public.immutable_unaccent(lower(${escaped})) || '%' ESCAPE '\' THEN 25.0
            ELSE 0.0
          END
          + similarity(public.immutable_unaccent(lower(c."originalTitle")), public.immutable_unaccent(lower(${q}))) * 35.0
          + COALESCE((
              SELECT MAX(
                CASE
                  WHEN public.immutable_unaccent(lower(ct."title")) = public.immutable_unaccent(lower(${q})) THEN 110.0
                  WHEN public.immutable_unaccent(lower(ct."title")) LIKE public.immutable_unaccent(lower(${escaped})) || '%' ESCAPE '\' THEN 55.0
                  WHEN public.immutable_unaccent(lower(ct."title")) LIKE '%' || public.immutable_unaccent(lower(${escaped})) || '%' ESCAPE '\' THEN 28.0
                  ELSE 0.0
                END
                + similarity(public.immutable_unaccent(lower(ct."title")), public.immutable_unaccent(lower(${q}))) * 40.0
                + ts_rank(
                    to_tsvector('pg_catalog.simple'::regconfig, public.immutable_unaccent(coalesce(ct."overview", ''))),
                    websearch_to_tsquery('pg_catalog.simple'::regconfig, public.immutable_unaccent(${q}))
                  ) * 15.0
              )
              FROM "ContentTranslation" ct
              WHERE ct."contentId" = c."id"
            ), 0.0)
          + COALESCE((
              SELECT MAX(similarity(public.immutable_unaccent(lower(p."name")), public.immutable_unaccent(lower(${q}))) * 20.0)
              FROM "PersonOnContent" poc
              JOIN "Person" p ON p."id" = poc."personId"
              WHERE poc."contentId" = c."id"
            ), 0.0)
          + COALESCE((
              SELECT MAX(similarity(public.immutable_unaccent(lower(f."name")), public.immutable_unaccent(lower(${q}))) * 20.0)
              FROM "ContentFranchise" cf
              JOIN "Franchise" f ON f."id" = cf."franchiseId"
              WHERE cf."contentId" = c."id"
            ), 0.0)
          + COALESCE(c."tmdbPopularity", 0.0) * 0.001
        ) DESC,
        c."id" ASC
      `;
    } else {
      orderSql = Prisma.sql`COALESCE(c."tmdbPopularity", 0.0) DESC, c."id" ASC`;
    }

    const rows = await this.prisma.$queryRaw<Array<{ id: number }>>(Prisma.sql`
      SELECT c."id"
      FROM "Content" c
      WHERE ${whereSql}
      ORDER BY ${orderSql}
      LIMIT ${query.limit}
      OFFSET ${offset}
    `);

    return {
      ids: rows.map((r) => r.id),
      total,
    };
  }

  private async queryMatchingPeople(
    q: string,
    blockedPersonIds: number[],
    limit: number,
  ): Promise<Array<{ id: number; tmdbId: number; name: string; profilePath: string | null }>> {
    const escaped = escapeLikePattern(q);
    const blockFilter =
      blockedPersonIds.length > 0
        ? Prisma.sql`AND NOT (p."id" = ANY(${blockedPersonIds}::int[]))`
        : Prisma.empty;

    return this.prisma.$queryRaw<
      Array<{ id: number; tmdbId: number; name: string; profilePath: string | null }>
    >(Prisma.sql`
      SELECT p."id", p."tmdbId", p."name", p."profilePath"
      FROM "Person" p
      WHERE (
        public.immutable_unaccent(lower(p."name")) % public.immutable_unaccent(lower(${q}))
        OR public.immutable_unaccent(lower(p."name")) %> public.immutable_unaccent(lower(${q}))
        OR public.immutable_unaccent(lower(p."name")) LIKE '%' || public.immutable_unaccent(lower(${escaped})) || '%' ESCAPE '\'
      )
      ${blockFilter}
      ORDER BY
        (
          CASE
            WHEN public.immutable_unaccent(lower(p."name")) = public.immutable_unaccent(lower(${q})) THEN 100.0
            WHEN public.immutable_unaccent(lower(p."name")) LIKE public.immutable_unaccent(lower(${escaped})) || '%' ESCAPE '\' THEN 50.0
            ELSE 0.0
          END
          + similarity(public.immutable_unaccent(lower(p."name")), public.immutable_unaccent(lower(${q}))) * 40.0
        ) DESC,
        p."id" ASC
      LIMIT ${limit}
    `);
  }

  private async queryMatchingFranchises(
    q: string,
    blockedFranchiseIds: number[],
    limit: number,
  ): Promise<Array<{ id: number; tmdbCollectionId: number | null; name: string }>> {
    const escaped = escapeLikePattern(q);
    const blockFilter =
      blockedFranchiseIds.length > 0
        ? Prisma.sql`AND NOT (f."id" = ANY(${blockedFranchiseIds}::int[]))`
        : Prisma.empty;

    return this.prisma.$queryRaw<
      Array<{ id: number; tmdbCollectionId: number | null; name: string }>
    >(Prisma.sql`
      SELECT f."id", f."tmdbCollectionId", f."name"
      FROM "Franchise" f
      WHERE (
        public.immutable_unaccent(lower(f."name")) % public.immutable_unaccent(lower(${q}))
        OR public.immutable_unaccent(lower(f."name")) %> public.immutable_unaccent(lower(${q}))
        OR public.immutable_unaccent(lower(f."name")) LIKE '%' || public.immutable_unaccent(lower(${escaped})) || '%' ESCAPE '\'
      )
      ${blockFilter}
      ORDER BY
        (
          CASE
            WHEN public.immutable_unaccent(lower(f."name")) = public.immutable_unaccent(lower(${q})) THEN 100.0
            WHEN public.immutable_unaccent(lower(f."name")) LIKE public.immutable_unaccent(lower(${escaped})) || '%' ESCAPE '\' THEN 50.0
            ELSE 0.0
          END
          + similarity(public.immutable_unaccent(lower(f."name")), public.immutable_unaccent(lower(${q}))) * 40.0
        ) DESC,
        f."id" ASC
      LIMIT ${limit}
    `);
  }

  private isTmdbSyncCached(key: string): boolean {
    const expiresAt = this.recentTmdbSyncs.get(key);
    if (!expiresAt) return false;
    if (Date.now() > expiresAt) {
      this.recentTmdbSyncs.delete(key);
      return false;
    }
    return true;
  }

  private markTmdbSyncCached(key: string): void {
    if (this.recentTmdbSyncs.size >= TMDB_SYNC_CACHE_MAX_ENTRIES) {
      const oldestKey = this.recentTmdbSyncs.keys().next().value;
      if (oldestKey !== undefined) {
        this.recentTmdbSyncs.delete(oldestKey);
      }
    }
    this.recentTmdbSyncs.set(key, Date.now() + TMDB_SYNC_CACHE_TTL_MS);
  }

  private async syncUnsyncedTmdbCandidates(
    candidates: Array<{ type: 'MOVIE' | 'SERIES'; tmdbId: number }>,
    maxSync = 8,
  ): Promise<boolean> {
    if (candidates.length === 0) return false;

    const deduped: Array<{ type: 'MOVIE' | 'SERIES'; tmdbId: number }> = [];
    const seen = new Set<string>();
    for (const c of candidates) {
      const k = `${c.type}:${c.tmdbId}`;
      if (!seen.has(k)) {
        seen.add(k);
        deduped.push(c);
      }
    }

    const movieIds = deduped.filter((c) => c.type === 'MOVIE').map((c) => c.tmdbId);
    const seriesIds = deduped.filter((c) => c.type === 'SERIES').map((c) => c.tmdbId);

    const existingPairs = new Set<string>();
    const [existingMovies, existingSeries] = await Promise.all([
      movieIds.length > 0
        ? this.prisma.content.findMany({
            where: { type: 'MOVIE', tmdbId: { in: movieIds } },
            select: { tmdbId: true },
          })
        : Promise.resolve([]),
      seriesIds.length > 0
        ? this.prisma.content.findMany({
            where: { type: 'SERIES', tmdbId: { in: seriesIds } },
            select: { tmdbId: true },
          })
        : Promise.resolve([]),
    ]);

    for (const row of existingMovies) existingPairs.add(`MOVIE:${row.tmdbId}`);
    for (const row of existingSeries) existingPairs.add(`SERIES:${row.tmdbId}`);

    const missing = deduped
      .filter((c) => !existingPairs.has(`${c.type}:${c.tmdbId}`))
      .slice(0, maxSync);

    let syncedCount = 0;
    for (let i = 0; i < missing.length; i += 4) {
      const chunk = missing.slice(i, i + 4);
      const outcomes = await Promise.allSettled(
        chunk.map((c) =>
          this.catalogService.syncFromTmdb(c.type, c.tmdbId, {
            skipEpisodes: true,
            skipOmdb: true,
          }),
        ),
      );
      for (const outcome of outcomes) {
        if (outcome.status === 'fulfilled') {
          syncedCount += 1;
        }
      }
    }

    return syncedCount > 0;
  }

  private async tryReplenishSearchFromTmdb(query: SearchQueryDto): Promise<boolean> {
    const trimmed = query.q?.trim() ?? '';
    if (trimmed.length < 2 || !this.tmdb.isConfigured()) {
      return false;
    }

    const cacheKey = `search:${query.type}:${trimmed.toLowerCase()}`;
    if (this.isTmdbSyncCached(cacheKey)) {
      return false;
    }

    try {
      const targets: Array<'MOVIE' | 'SERIES'> =
        query.type === 'ALL' ? ['MOVIE', 'SERIES'] : [query.type];

      const responses = await Promise.all(
        targets.map(async (type) => ({
          type,
          res: await this.tmdb.search(type, trimmed, 1),
        })),
      );

      this.markTmdbSyncCached(cacheKey);

      const perTypeLists = responses.map(({ type, res }) =>
        (res?.results ?? []).slice(0, 6).map((item) => ({ type, tmdbId: item.id })),
      );
      const interleaved: Array<{ type: 'MOVIE' | 'SERIES'; tmdbId: number }> = [];
      const maxLen = Math.max(0, ...perTypeLists.map((l) => l.length));
      for (let i = 0; i < maxLen; i += 1) {
        for (const list of perTypeLists) {
          if (i < list.length) interleaved.push(list[i]);
        }
      }

      return this.syncUnsyncedTmdbCandidates(interleaved, 8);
    } catch (err) {
      this.logger.debug(
        `Fallback TMDB na busca ignorado com segurança: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  private async tryReplenishBrowseFromTmdb(query: SearchQueryDto): Promise<boolean> {
    if (!this.tmdb.isConfigured()) {
      return false;
    }

    const cacheKey = `browse:${query.type}:${query.genreIds?.join(',') ?? ''}:${query.yearFrom ?? ''}:${query.yearTo ?? ''}:${query.country ?? ''}:${query.minTmdbRating ?? ''}`;
    if (this.isTmdbSyncCached(cacheKey)) {
      return false;
    }

    try {
      const targets: Array<'MOVIE' | 'SERIES'> =
        query.type === 'ALL' ? ['MOVIE', 'SERIES'] : [query.type];

      const responses = await Promise.all(
        targets.map(async (type) => {
          const discoverParams: Record<string, string | number | undefined> = {
            page: 1,
            sort_by: 'popularity.desc',
            with_genres: query.genreIds?.join(','),
            'vote_average.gte': query.minTmdbRating,
            with_origin_country: query.country,
          };
          if (query.yearFrom !== undefined) {
            discoverParams[type === 'MOVIE' ? 'primary_release_date.gte' : 'first_air_date.gte'] =
              `${query.yearFrom}-01-01`;
          }
          if (query.yearTo !== undefined) {
            discoverParams[type === 'MOVIE' ? 'primary_release_date.lte' : 'first_air_date.lte'] =
              `${query.yearTo}-12-31`;
          }
          return {
            type,
            res: await this.tmdb.discover(type, discoverParams),
          };
        }),
      );

      this.markTmdbSyncCached(cacheKey);

      const perTypeLists = responses.map(({ type, res }) =>
        (res?.results ?? []).slice(0, 6).map((item) => ({ type, tmdbId: item.id })),
      );
      const interleaved: Array<{ type: 'MOVIE' | 'SERIES'; tmdbId: number }> = [];
      const maxLen = Math.max(0, ...perTypeLists.map((l) => l.length));
      for (let i = 0; i < maxLen; i += 1) {
        for (const list of perTypeLists) {
          if (i < list.length) interleaved.push(list[i]);
        }
      }

      return this.syncUnsyncedTmdbCandidates(interleaved, 8);
    } catch (err) {
      this.logger.debug(
        `Reposição TMDB na navegação ignorada com segurança: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  private buildHistoryFiltersSnapshot(query: SearchQueryDto): Prisma.InputJsonValue | typeof Prisma.JsonNull {
    const snapshot: Record<string, unknown> = {};
    if (query.type !== 'ALL') snapshot.type = query.type;
    if (query.genreIds?.length) snapshot.genreIds = query.genreIds;
    if (query.yearFrom !== undefined) snapshot.yearFrom = query.yearFrom;
    if (query.yearTo !== undefined) snapshot.yearTo = query.yearTo;
    if (query.country !== undefined) snapshot.country = query.country;
    if (query.language !== undefined) snapshot.language = query.language;
    if (query.minTmdbRating !== undefined) snapshot.minTmdbRating = query.minTmdbRating;
    if (query.minImdbRating !== undefined) snapshot.minImdbRating = query.minImdbRating;
    if (query.maxBrAge !== undefined) snapshot.maxBrAge = query.maxBrAge;
    if (query.providerIds?.length) snapshot.providerIds = query.providerIds;
    if (query.status !== undefined) snapshot.status = query.status;
    if (query.sort !== 'relevance') snapshot.sort = query.sort;
    return Object.keys(snapshot).length > 0
      ? (snapshot as Prisma.InputJsonValue)
      : Prisma.JsonNull;
  }

  async search(query: SearchQueryDto, userId?: string) {
    const ctx = await this.getUserContext(userId, query.maxBrAge);

    let pageResult = await this.queryContentPage(ctx, query);

    if (query.page === 1 && this.tmdb.isConfigured()) {
      let replenished = false;
      if (query.q && query.q.trim().length >= 2) {
        replenished = await this.tryReplenishSearchFromTmdb(query);
      } else if (!query.q && pageResult.total < 12) {
        replenished = await this.tryReplenishBrowseFromTmdb(query);
      }
      if (replenished) {
        pageResult = await this.queryContentPage(ctx, query);
      }
    }

    const [cardMap, people, franchises] = await Promise.all([
      loadContentCardMap(this.prisma, pageResult.ids, userId, ctx.preferredLanguage),
      query.q
        ? this.queryMatchingPeople(query.q, ctx.blockedPersonIds, 10)
        : Promise.resolve([]),
      query.q
        ? this.queryMatchingFranchises(query.q, ctx.blockedFranchiseIds, 10)
        : Promise.resolve([]),
    ]);

    const items: ContentCardDto[] = pageResult.ids
      .map((id) => cardMap.get(id))
      .filter((c): c is ContentCardDto => Boolean(c));

    if (userId && query.saveHistory && query.q && query.q.trim().length >= 2) {
      await this.prisma.searchHistory.create({
        data: {
          userId,
          query: query.q.trim(),
          filters: this.buildHistoryFiltersSnapshot(query),
        },
      });
    }

    return {
      items,
      people,
      franchises,
      total: pageResult.total,
      page: query.page,
      limit: query.limit,
    };
  }

  async getSuggestions(query: SuggestionsQueryDto, userId?: string) {
    const q = query.q.trim();
    if (q.length < 1) {
      return { contents: [], people: [], franchises: [] };
    }

    const ctx = await this.getUserContext(userId, query.maxBrAge);
    const { ids } = await this.queryContentPage(ctx, {
      q,
      type: 'ALL',
      genreIds: undefined,
      providerIds: undefined,
      sort: 'relevance',
      page: 1,
      limit: 8,
      saveHistory: false,
    });

    const [contentRows, people, franchises] = await Promise.all([
      ids.length > 0
        ? this.prisma.content.findMany({
            where: { id: { in: ids } },
            select: {
              id: true,
              type: true,
              originalTitle: true,
              releaseYear: true,
              posterPath: true,
              translations: {
                select: { language: true, title: true, overview: true },
              },
            },
          })
        : Promise.resolve([]),
      this.queryMatchingPeople(q, ctx.blockedPersonIds, 4),
      this.queryMatchingFranchises(q, ctx.blockedFranchiseIds, 4),
    ]);

    const byId = new Map(contentRows.map((c) => [c.id, c]));
    const contents = ids
      .map((id) => byId.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c))
      .map((c) => {
        const localized = resolveLocalizedTranslation(
          c.translations,
          c.originalTitle,
          ctx.preferredLanguage,
        );
        return {
          id: c.id,
          type: c.type,
          title: localized.title,
          releaseYear: c.releaseYear,
          posterPath: c.posterPath,
        };
      });

    return {
      contents,
      people: people.map((p) => ({
        id: p.id,
        name: p.name,
        profilePath: p.profilePath,
      })),
      franchises: franchises.map((f) => ({
        id: f.id,
        name: f.name,
      })),
    };
  }

  async getHistory(userId: string) {
    const items = await this.prisma.searchHistory.findMany({
      where: { userId },
      orderBy: { searchedAt: 'desc' },
      take: 30,
    });
    return { items };
  }

  async deleteHistoryItem(userId: string, id: string): Promise<{ ok: true }> {
    const res = await this.prisma.searchHistory.deleteMany({
      where: { id, userId },
    });
    if (res.count === 0) {
      throw new NotFoundException('Item do histórico de busca não encontrado.');
    }
    return { ok: true };
  }

  async clearHistory(userId: string): Promise<{ ok: true }> {
    await this.prisma.searchHistory.deleteMany({
      where: { userId },
    });
    return { ok: true };
  }

  async getSavedSearches(userId: string) {
    const items = await this.prisma.savedSearch.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return { items };
  }

  async createSavedSearch(userId: string, dto: CreateSavedSearchDto) {
    return this.prisma.savedSearch.create({
      data: {
        userId,
        name: dto.name,
        query: dto.query ?? null,
        filters: dto.filters
          ? (dto.filters as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      },
    });
  }

  async deleteSavedSearch(userId: string, id: string): Promise<{ ok: true }> {
    const res = await this.prisma.savedSearch.deleteMany({
      where: { id, userId },
    });
    if (res.count === 0) {
      throw new NotFoundException('Busca salva não encontrada.');
    }
    return { ok: true };
  }

  private isContentVisibleForContext(
    content: {
      id: number;
      type: 'MOVIE' | 'SERIES';
      effectiveBrAge: number | null;
      credits: Array<{ personId: number }>;
      franchises: Array<{ franchiseId: number }>;
    },
    ctx: UserSearchContext,
  ): boolean {
    if (ctx.blockedContentIds.includes(content.id)) return false;
    if (content.credits.some((c) => ctx.blockedPersonIds.includes(c.personId))) return false;
    if (content.franchises.some((f) => ctx.blockedFranchiseIds.includes(f.franchiseId))) {
      return false;
    }
    const maxAge =
      content.type === 'MOVIE' ? ctx.movieMaxBrAge : ctx.seriesMaxBrAge;
    if (maxAge !== null) {
      if (content.effectiveBrAge === null || content.effectiveBrAge > maxAge) {
        return false;
      }
    }
    return true;
  }

  async getPersonById(personId: number, userId?: string) {
    const person = await this.prisma.person.findUnique({
      where: { id: personId },
      include: {
        credits: {
          include: {
            content: {
              select: {
                id: true,
                type: true,
                effectiveBrAge: true,
                tmdbPopularity: true,
                releaseDate: true,
                credits: { select: { personId: true } },
                franchises: { select: { franchiseId: true } },
              },
            },
          },
          orderBy: [{ castOrder: 'asc' }, { id: 'asc' }],
        },
      },
    });

    if (!person) {
      throw new NotFoundException('Pessoa não encontrada.');
    }

    const ctx = await this.getUserContext(userId);
    const seen = new Set<number>();
    const visibleContentIds: number[] = [];

    const sortedCredits = [...person.credits].sort((a, b) => {
      const popA = a.content.tmdbPopularity ?? 0;
      const popB = b.content.tmdbPopularity ?? 0;
      if (popB !== popA) return popB - popA;
      return a.content.id - b.content.id;
    });

    for (const credit of sortedCredits) {
      if (seen.has(credit.content.id)) continue;
      if (!this.isContentVisibleForContext(credit.content, ctx)) continue;
      seen.add(credit.content.id);
      visibleContentIds.push(credit.content.id);
    }

    const cardMap = await loadContentCardMap(
      this.prisma,
      visibleContentIds,
      userId,
      ctx.preferredLanguage,
    );

    const filmography = visibleContentIds
      .map((id) => cardMap.get(id))
      .filter((c): c is ContentCardDto => Boolean(c));

    const creditRowsSeen = new Set<string>();
    const credits = sortedCredits
      .map((credit) => {
        const card = cardMap.get(credit.content.id);
        if (!card) return null;
        const dedupKey = `${credit.content.id}:${credit.role}:${credit.character ?? ''}`;
        if (creditRowsSeen.has(dedupKey)) return null;
        creditRowsSeen.add(dedupKey);
        return {
          ...card,
          role: credit.role,
          character: credit.character,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    return {
      id: person.id,
      tmdbId: person.tmdbId,
      name: person.name,
      profilePath: person.profilePath,
      filmography,
      credits,
    };
  }

  async getFranchiseById(franchiseId: number, userId?: string) {
    const franchise = await this.prisma.franchise.findUnique({
      where: { id: franchiseId },
      include: {
        contents: {
          include: {
            content: {
              select: {
                id: true,
                type: true,
                effectiveBrAge: true,
                releaseDate: true,
                credits: { select: { personId: true } },
                franchises: { select: { franchiseId: true } },
              },
            },
          },
        },
      },
    });

    if (!franchise) {
      throw new NotFoundException('Franquia não encontrada.');
    }

    const ctx = await this.getUserContext(userId);
    const visibleEntries = franchise.contents
      .filter((entry) => this.isContentVisibleForContext(entry.content, ctx))
      .sort((a, b) => {
        const relA = a.releaseOrder ?? Number.MAX_SAFE_INTEGER;
        const relB = b.releaseOrder ?? Number.MAX_SAFE_INTEGER;
        if (relA !== relB) return relA - relB;

        const chronA = a.chronologicalOrder ?? Number.MAX_SAFE_INTEGER;
        const chronB = b.chronologicalOrder ?? Number.MAX_SAFE_INTEGER;
        if (chronA !== chronB) return chronA - chronB;

        const dateA = a.content.releaseDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const dateB = b.content.releaseDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
        if (dateA !== dateB) return dateA - dateB;

        return a.contentId - b.contentId;
      });

    const cardMap = await loadContentCardMap(
      this.prisma,
      visibleEntries.map((e) => e.contentId),
      userId,
      ctx.preferredLanguage,
    );

    const contents = visibleEntries
      .map((entry) => {
        const card = cardMap.get(entry.contentId);
        if (!card) return null;
        return {
          releaseOrder: entry.releaseOrder,
          chronologicalOrder: entry.chronologicalOrder,
          kind: entry.kind,
          content: card,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    return {
      id: franchise.id,
      tmdbCollectionId: franchise.tmdbCollectionId,
      name: franchise.name,
      contents,
    };
  }
}
