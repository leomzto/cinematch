import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@claquet/database';
import type { ContentCardDto } from '@claquet/shared';
import { loadContentCardMap } from '../../common/content-card-loader';
import {
  EXCLUDED_TV_GENRE_IDS,
  hasExcludedRealityGenre,
  resolveLocalizedTranslation,
} from '../../common/content-helpers';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { TmdbClient } from '../catalog/tmdb.client';
import {
  searchQuerySchema,
  type CreateSavedSearchDto,
  type SearchQueryDto,
  type SuggestionsQueryDto,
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
const TMDB_PERSON_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const TMDB_BR_PROVIDER_KEYWORDS: Record<number, string[]> = {
  8: ['netflix'],
  119: ['amazon prime', 'prime video'],
  337: ['disney+', 'disney plus'],
  1899: ['max', 'hbo max'],
  307: ['globoplay'],
  350: ['apple tv+', 'apple tv plus'],
  531: ['paramount+', 'paramount plus'],
  283: ['crunchyroll'],
  11: ['mubi'],
  619: ['star+', 'star plus'],
  167: ['claro video', 'claro tv'],
  384: ['hbo max', 'max'],
};

export interface PersonFilmographyItemDto {
  id: number | null;
  tmdbId: number;
  type: 'MOVIE' | 'SERIES';
  title: string;
  releaseYear: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  tmdbRating: number | null;
  tmdbPopularity?: number | null;
  role: string;
  character: string | null;
  job: string | null;
  userState: ContentCardDto['userState'];
}

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);
  private readonly recentTmdbSyncs = new Map<string, number>();
  private readonly browseTmdbIdsCache = new Map<string, { expiresAt: number; tmdbIds: number[] }>();
  private readonly personDetailsCache = new Map<
    string,
    { expiresAt: number; data: NonNullable<Awaited<ReturnType<TmdbClient['getPersonDetails']>>> }
  >();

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
      releaseDateFrom?: string;
      releaseDateTo?: string;
      country?: string;
      language?: string;
      minTmdbRating?: number;
      maxTmdbRating?: number;
      minImdbRating?: number;
      minRuntime?: number;
      maxRuntime?: number;
      providerIds?: number[];
      availabilityKinds?: string[];
      status?: string;
      watchedState?: 'ALL' | 'WATCHED' | 'UNWATCHED';
      tmdbIdsFilter?: number[];
    },
    userId?: string,
  ): Prisma.Sql[] {
    const conditions: Prisma.Sql[] = [
      Prisma.sql`
        NOT EXISTS (
          SELECT 1 FROM "ContentGenre" cg_ex
          WHERE cg_ex."contentId" = c."id"
            AND cg_ex."genreId" = ANY(${[...EXCLUDED_TV_GENRE_IDS]}::int[])
        )
      `,
    ];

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
    if (filters.releaseDateFrom !== undefined) {
      conditions.push(Prisma.sql`c."releaseDate" >= ${filters.releaseDateFrom}::date`);
    }
    if (filters.releaseDateTo !== undefined) {
      conditions.push(Prisma.sql`c."releaseDate" <= ${filters.releaseDateTo}::date`);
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
    if (filters.maxTmdbRating !== undefined) {
      conditions.push(Prisma.sql`c."tmdbRating" <= ${filters.maxTmdbRating}`);
    }
    if (filters.minImdbRating !== undefined) {
      conditions.push(Prisma.sql`c."imdbRating" >= ${filters.minImdbRating}`);
    }
    if (filters.minRuntime !== undefined) {
      conditions.push(Prisma.sql`c."runtimeMinutes" IS NOT NULL AND c."runtimeMinutes" >= ${filters.minRuntime}`);
    }
    if (filters.maxRuntime !== undefined) {
      conditions.push(Prisma.sql`c."runtimeMinutes" IS NOT NULL AND c."runtimeMinutes" <= ${filters.maxRuntime}`);
    }
    if (filters.status !== undefined) {
      conditions.push(Prisma.sql`c."status" = ${filters.status}::"ProductionStatus"`);
    }
    if (filters.providerIds && filters.providerIds.length > 0 && filters.availabilityKinds && filters.availabilityKinds.length > 0) {
      conditions.push(Prisma.sql`
        EXISTS (
          SELECT 1 FROM "ContentAvailability" ca
          WHERE ca."contentId" = c."id"
            AND ca."providerId" = ANY(${filters.providerIds}::int[])
            AND ca."kind"::text = ANY(${filters.availabilityKinds}::text[])
        )
      `);
    } else if (filters.providerIds && filters.providerIds.length > 0) {
      conditions.push(Prisma.sql`
        EXISTS (
          SELECT 1 FROM "ContentAvailability" ca
          WHERE ca."contentId" = c."id"
            AND ca."providerId" = ANY(${filters.providerIds}::int[])
        )
      `);
    } else if (filters.availabilityKinds && filters.availabilityKinds.length > 0) {
      conditions.push(Prisma.sql`
        EXISTS (
          SELECT 1 FROM "ContentAvailability" ca
          WHERE ca."contentId" = c."id"
            AND ca."kind"::text = ANY(${filters.availabilityKinds}::text[])
        )
      `);
    }
    if (userId && filters.watchedState === 'WATCHED') {
      conditions.push(Prisma.sql`
        EXISTS (
          SELECT 1 FROM "UserContent" uc_w
          WHERE uc_w."contentId" = c."id"
            AND uc_w."userId" = ${userId}::uuid
            AND uc_w."isWatched" = TRUE
        )
      `);
    } else if (userId && filters.watchedState === 'UNWATCHED') {
      conditions.push(Prisma.sql`
        NOT EXISTS (
          SELECT 1 FROM "UserContent" uc_w
          WHERE uc_w."contentId" = c."id"
            AND uc_w."userId" = ${userId}::uuid
            AND uc_w."isWatched" = TRUE
        )
      `);
    }
    if (filters.tmdbIdsFilter && filters.tmdbIdsFilter.length > 0) {
      conditions.push(Prisma.sql`c."tmdbId" = ANY(${filters.tmdbIdsFilter}::int[])`);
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
    userId?: string,
    tmdbIdsFilter?: number[],
    options?: { skipCount?: boolean },
  ): Promise<{ ids: number[]; total: number }> {
    const conditions = this.buildContentFilterConditions(
      ctx,
      { ...query, tmdbIdsFilter },
      userId,
    );
    const whereSql =
      conditions.length > 0 ? Prisma.join(conditions, ' AND ') : Prisma.sql`TRUE`;

    let total = 0;
    if (!options?.skipCount) {
      const countRows = await this.prisma.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS total
        FROM "Content" c
        WHERE ${whereSql}
      `);
      total = Number(countRows[0]?.total ?? 0n);
      if (total === 0) {
        return { ids: [], total: 0 };
      }
    }

    const offset = (query.page - 1) * query.limit;
    const q = query.q;
    const escaped = q ? escapeLikePattern(q) : '';
    const isAsc = query.sortDir === 'asc';

    let orderSql: Prisma.Sql;
    if (query.sort === 'popularity') {
      orderSql = isAsc
        ? Prisma.sql`c."tmdbPopularity" ASC NULLS LAST, c."id" ASC`
        : Prisma.sql`c."tmdbPopularity" DESC NULLS LAST, c."id" ASC`;
    } else if (query.sort === 'rating') {
      orderSql = isAsc
        ? Prisma.sql`c."tmdbRating" ASC NULLS LAST, c."imdbRating" ASC NULLS LAST, c."id" ASC`
        : Prisma.sql`c."tmdbRating" DESC NULLS LAST, c."imdbRating" DESC NULLS LAST, c."id" ASC`;
    } else if (query.sort === 'releaseDate') {
      orderSql = isAsc
        ? Prisma.sql`c."releaseDate" ASC NULLS LAST, c."releaseYear" ASC NULLS LAST, c."id" ASC`
        : Prisma.sql`c."releaseDate" DESC NULLS LAST, c."releaseYear" DESC NULLS LAST, c."id" ASC`;
    } else if (query.sort === 'title') {
      const titleDir = query.sortDir === 'desc' ? 'desc' : 'asc';
      orderSql =
        titleDir === 'desc'
          ? Prisma.sql`
              public.immutable_unaccent(lower(
                COALESCE(
                  (SELECT ct."title" FROM "ContentTranslation" ct WHERE ct."contentId" = c."id" AND lower(ct."language") = lower(${ctx.preferredLanguage}) LIMIT 1),
                  (SELECT ct."title" FROM "ContentTranslation" ct WHERE ct."contentId" = c."id" AND lower(ct."language") = 'pt-br' LIMIT 1),
                  c."originalTitle"
                )
              )) DESC,
              c."id" ASC
            `
          : Prisma.sql`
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

  private getBrowseTmdbFilterKey(query: SearchQueryDto): string {
    return [
      query.type,
      query.genreIds?.join(',') ?? '',
      query.providerIds?.slice().sort((a, b) => a - b).join(',') ?? '',
      query.yearFrom ?? '',
      query.yearTo ?? '',
      query.releaseDateFrom ?? '',
      query.releaseDateTo ?? '',
      query.country ?? '',
      query.language ?? '',
      query.minTmdbRating ?? '',
      query.maxTmdbRating ?? '',
      query.minRuntime ?? '',
      query.maxRuntime ?? '',
      query.studioId ?? '',
      query.networkId ?? '',
      query.seriesType ?? '',
      query.sort,
      query.sortDir ?? '',
    ].join(':');
  }

  private mapSeriesTypeToTmdb(seriesType?: SearchQueryDto['seriesType']): number | undefined {
    switch (seriesType) {
      case 'DOCUMENTARY':
        return 0;
      case 'NEWS':
        return 1;
      case 'MINISERIES':
        return 2;
      case 'SCRIPTED':
        return 4;
      case 'TALK_SHOW':
        return 5;
      case 'VIDEO':
        return 6;
      default:
        return undefined;
    }
  }

  private mapSortToTmdb(type: 'MOVIE' | 'SERIES', sort: SearchQueryDto['sort'], sortDir?: 'asc' | 'desc'): string {
    const dir = sortDir ?? (sort === 'title' ? 'asc' : 'desc');
    if (sort === 'rating') return `vote_average.${dir}`;
    if (sort === 'releaseDate') {
      return type === 'MOVIE' ? `primary_release_date.${dir}` : `first_air_date.${dir}`;
    }
    return `popularity.${dir}`;
  }

  private async tryReplenishBrowseFromTmdb(
    query: SearchQueryDto,
    tmdbProviderIds?: number[],
  ): Promise<boolean> {
    if (!this.tmdb.isConfigured()) {
      return false;
    }

    const filterKey = this.getBrowseTmdbFilterKey(query);
    const cacheKey = `browse:${filterKey}`;
    if (this.isTmdbSyncCached(cacheKey)) {
      return false;
    }

    try {
      const targets: Array<'MOVIE' | 'SERIES'> =
        query.networkId || query.seriesType
          ? ['SERIES']
          : query.type === 'ALL'
            ? ['MOVIE', 'SERIES']
            : [query.type];

      const responses = await Promise.all(
        targets.map(async (type) => {
          const discoverParams: Record<string, string | number | undefined> = {
            page: 1,
            sort_by: this.mapSortToTmdb(type, query.sort, query.sortDir),
            with_genres: query.genreIds?.join(','),
            'vote_average.gte': query.minTmdbRating,
            'vote_average.lte': query.maxTmdbRating,
            with_origin_country: query.country,
            with_original_language: query.language,
            'with_runtime.gte': query.minRuntime,
            'with_runtime.lte': query.maxRuntime,
            with_companies: query.studioId,
            ...(tmdbProviderIds && tmdbProviderIds.length > 0
              ? { with_watch_providers: tmdbProviderIds.join('|'), watch_region: 'BR' }
              : {}),
          };
          if (type === 'SERIES') {
            if (query.networkId !== undefined) discoverParams.with_networks = query.networkId;
            const tmdbType = this.mapSeriesTypeToTmdb(query.seriesType);
            if (tmdbType !== undefined) discoverParams.with_type = tmdbType;
          }
          if (query.sort === 'rating') {
            discoverParams['vote_count.gte'] = 50;
          }
          const dateGte =
            query.releaseDateFrom ?? (query.yearFrom !== undefined ? `${query.yearFrom}-01-01` : undefined);
          const dateLte =
            query.releaseDateTo ?? (query.yearTo !== undefined ? `${query.yearTo}-12-31` : undefined);
          if (dateGte) {
            discoverParams[type === 'MOVIE' ? 'primary_release_date.gte' : 'first_air_date.gte'] = dateGte;
          }
          if (dateLte) {
            discoverParams[type === 'MOVIE' ? 'primary_release_date.lte' : 'first_air_date.lte'] = dateLte;
          }
          return {
            type,
            res: await this.tmdb.discover(type, discoverParams),
          };
        }),
      );

      this.markTmdbSyncCached(cacheKey);

      const perTypeLists = responses.map(({ type, res }) =>
        (res?.results ?? []).slice(0, 12).map((item) => ({ type, tmdbId: item.id })),
      );
      const interleaved: Array<{ type: 'MOVIE' | 'SERIES'; tmdbId: number }> = [];
      const maxLen = Math.max(0, ...perTypeLists.map((l) => l.length));
      for (let i = 0; i < maxLen; i += 1) {
        for (const list of perTypeLists) {
          if (i < list.length) interleaved.push(list[i]);
        }
      }

      if (query.studioId || query.networkId || query.seriesType) {
        const ids = interleaved.map((i) => i.tmdbId);
        if (this.browseTmdbIdsCache.size >= 150) {
          const oldest = this.browseTmdbIdsCache.keys().next().value;
          if (oldest) this.browseTmdbIdsCache.delete(oldest);
        }
        this.browseTmdbIdsCache.set(filterKey, {
          expiresAt: Date.now() + 10 * 60 * 1000,
          tmdbIds: ids,
        });
      }

      return this.syncUnsyncedTmdbCandidates(interleaved, 10);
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
    if (query.releaseDateFrom !== undefined) snapshot.releaseDateFrom = query.releaseDateFrom;
    if (query.releaseDateTo !== undefined) snapshot.releaseDateTo = query.releaseDateTo;
    if (query.country !== undefined) snapshot.country = query.country;
    if (query.language !== undefined) snapshot.language = query.language;
    if (query.minTmdbRating !== undefined) snapshot.minTmdbRating = query.minTmdbRating;
    if (query.maxTmdbRating !== undefined) snapshot.maxTmdbRating = query.maxTmdbRating;
    if (query.minImdbRating !== undefined) snapshot.minImdbRating = query.minImdbRating;
    if (query.minRuntime !== undefined) snapshot.minRuntime = query.minRuntime;
    if (query.maxRuntime !== undefined) snapshot.maxRuntime = query.maxRuntime;
    if (query.studioId !== undefined) snapshot.studioId = query.studioId;
    if (query.networkId !== undefined) snapshot.networkId = query.networkId;
    if (query.seriesType !== undefined) snapshot.seriesType = query.seriesType;
    if (query.maxBrAge !== undefined) snapshot.maxBrAge = query.maxBrAge;
    if (query.providerIds?.length) snapshot.providerIds = query.providerIds;
    if (query.availabilityKinds?.length) snapshot.availabilityKinds = query.availabilityKinds;
    if (query.status !== undefined) snapshot.status = query.status;
    if (query.watchedState && query.watchedState !== 'ALL') snapshot.watchedState = query.watchedState;
    if (query.sort !== 'relevance') snapshot.sort = query.sort;
    if (query.sortDir) snapshot.sortDir = query.sortDir;
    return Object.keys(snapshot).length > 0
      ? (snapshot as Prisma.InputJsonValue)
      : Prisma.JsonNull;
  }

  private async resolveEffectiveProviderIds(
    rawIds?: number[],
  ): Promise<{ dbIds?: number[]; tmdbIds?: number[] }> {
    if (!rawIds || rawIds.length === 0) return {};
    if (typeof this.prisma.streamingProvider?.findMany !== 'function') {
      return { dbIds: rawIds };
    }
    try {
      const allProviders = await this.prisma.streamingProvider.findMany({
        select: { id: true, name: true },
      });
      if (!Array.isArray(allProviders) || allProviders.length === 0) {
        return { dbIds: rawIds };
      }
      const dbIdSet = new Set(allProviders.map((p) => p.id));
      const resolvedDb = new Set<number>();
      const resolvedTmdb = new Set<number>();

      for (const id of rawIds) {
        if (dbIdSet.has(id)) {
          resolvedDb.add(id);
          const match = allProviders.find((p) => p.id === id);
          if (match) {
            const lower = match.name.toLowerCase();
            for (const [tmdbIdStr, keywords] of Object.entries(TMDB_BR_PROVIDER_KEYWORDS)) {
              if (keywords.some((kw) => lower.includes(kw))) {
                resolvedTmdb.add(Number(tmdbIdStr));
              }
            }
          }
        } else if (TMDB_BR_PROVIDER_KEYWORDS[id]) {
          resolvedTmdb.add(id);
          const keywords = TMDB_BR_PROVIDER_KEYWORDS[id];
          for (const p of allProviders) {
            const lower = p.name.toLowerCase();
            if (keywords.some((kw) => lower.includes(kw))) {
              resolvedDb.add(p.id);
            }
          }
          if (resolvedDb.size === 0) resolvedDb.add(id);
        } else {
          resolvedDb.add(id);
        }
      }

      return {
        dbIds: resolvedDb.size > 0 ? Array.from(resolvedDb) : rawIds,
        tmdbIds: resolvedTmdb.size > 0 ? Array.from(resolvedTmdb) : undefined,
      };
    } catch {
      return { dbIds: rawIds };
    }
  }

  async search(query: SearchQueryDto, userId?: string) {
    const ctx = await this.getUserContext(userId, query.maxBrAge);
    const { dbIds: resolvedProviderIds, tmdbIds: resolvedTmdbProviderIds } =
      await this.resolveEffectiveProviderIds(query.providerIds);
    const effectiveQuery: SearchQueryDto =
      resolvedProviderIds && resolvedProviderIds !== query.providerIds
        ? { ...query, providerIds: resolvedProviderIds }
        : query;
    const hasTmdbScopedFilter = Boolean(
      effectiveQuery.studioId || effectiveQuery.networkId || effectiveQuery.seriesType,
    );
    const filterKey = hasTmdbScopedFilter ? this.getBrowseTmdbFilterKey(effectiveQuery) : '';

    if (hasTmdbScopedFilter && this.tmdb.isConfigured()) {
      const cached = this.browseTmdbIdsCache.get(filterKey);
      if (!cached || cached.expiresAt <= Date.now()) {
        await this.tryReplenishBrowseFromTmdb(effectiveQuery, resolvedTmdbProviderIds);
      }
    }

    const cachedScoped =
      hasTmdbScopedFilter && filterKey ? this.browseTmdbIdsCache.get(filterKey) : undefined;
    const tmdbIdsFilter = hasTmdbScopedFilter
      ? cachedScoped && cachedScoped.tmdbIds.length > 0
        ? cachedScoped.tmdbIds
        : [-1]
      : undefined;

    let pageResult = await this.queryContentPage(ctx, effectiveQuery, userId, tmdbIdsFilter);

    if (effectiveQuery.page === 1 && this.tmdb.isConfigured()) {
      let replenished = false;
      if (effectiveQuery.q && effectiveQuery.q.trim().length >= 2 && pageResult.total < 8) {
        replenished = await this.tryReplenishSearchFromTmdb(effectiveQuery);
      } else if (!effectiveQuery.q && !hasTmdbScopedFilter && pageResult.total < 12) {
        replenished = await this.tryReplenishBrowseFromTmdb(effectiveQuery, resolvedTmdbProviderIds);
      }
      if (replenished) {
        pageResult = await this.queryContentPage(ctx, effectiveQuery, userId, tmdbIdsFilter);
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
    const { ids } = await this.queryContentPage(
      ctx,
      searchQuerySchema.parse({
        q,
        type: 'ALL',
        sort: 'relevance',
        page: 1,
        limit: 8,
        saveHistory: false,
      }),
      undefined,
      undefined,
      { skipCount: true },
    );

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
    const rawItems = await this.prisma.searchHistory.findMany({
      where: { userId },
      orderBy: { searchedAt: 'desc' },
      take: 60,
    });
    const seen = new Set<string>();
    const items: typeof rawItems = [];
    for (const row of rawItems) {
      const normalized = row.query.trim().toLowerCase();
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      items.push(row);
      if (items.length >= 30) break;
    }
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
      genres?: Array<{ genreId: number }>;
    },
    ctx: UserSearchContext,
  ): boolean {
    if (content.genres?.some((g) => hasExcludedRealityGenre([g.genreId]))) return false;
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

  private async getCachedTmdbPersonDetails(tmdbId: number, language: string) {
    if (!this.tmdb || typeof this.tmdb.isConfigured !== 'function' || !this.tmdb.isConfigured()) {
      return null;
    }
    const cacheKey = `${tmdbId}:${language}`;
    const cached = this.personDetailsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
    const fetched = await this.tmdb.getPersonDetails(tmdbId, language);
    if (fetched) {
      if (this.personDetailsCache.size >= 200) {
        const firstKey = this.personDetailsCache.keys().next().value;
        if (firstKey) this.personDetailsCache.delete(firstKey);
      }
      this.personDetailsCache.set(cacheKey, {
        expiresAt: Date.now() + TMDB_PERSON_CACHE_TTL_MS,
        data: fetched,
      });
    }
    return fetched;
  }

  private inferKnownForDepartment(
    credits: Array<{ role: string }>,
    tmdbDepartment?: string | null,
  ): string | null {
    if (tmdbDepartment && tmdbDepartment.trim().length > 0) {
      return tmdbDepartment;
    }
    const counts = new Map<string, number>();
    for (const c of credits) {
      counts.set(c.role, (counts.get(c.role) ?? 0) + 1);
    }
    let topRole = 'ACTOR';
    let topCount = -1;
    for (const [role, count] of counts.entries()) {
      if (count > topCount) {
        topCount = count;
        topRole = role;
      }
    }
    if (topRole === 'DIRECTOR') return 'Directing';
    if (topRole === 'CREATOR' || topRole === 'WRITER') return 'Writing';
    if (topRole === 'PRODUCER') return 'Production';
    if (topCount > 0) return 'Acting';
    return null;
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
                tmdbId: true,
                effectiveBrAge: true,
                tmdbPopularity: true,
                releaseDate: true,
                genres: { select: { genreId: true } },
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
    const tmdbPerson = await this.getCachedTmdbPersonDetails(
      person.tmdbId,
      ctx.preferredLanguage,
    );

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

    // Look up local Content matches for any additional TMDB credits so userState (Watched/Watchlist) is included
    const tmdbPairs: Array<{ type: 'MOVIE' | 'SERIES'; tmdbId: number }> = [];
    const seenTmdbPairKeys = new Set<string>();
    const combinedRawCredits = [
      ...(tmdbPerson?.combined_credits?.cast ?? []).map((item) => ({
        item,
        kind: 'cast' as const,
      })),
      ...(tmdbPerson?.combined_credits?.crew ?? []).map((item) => ({
        item,
        kind: 'crew' as const,
      })),
    ];

    for (const entry of combinedRawCredits) {
      if (hasExcludedRealityGenre(entry.item.genre_ids)) continue;
      const type =
        entry.item.media_type === 'movie'
          ? 'MOVIE'
          : entry.item.media_type === 'tv'
            ? 'SERIES'
            : null;
      if (!type || typeof entry.item.id !== 'number') continue;
      const pairKey = `${type}:${entry.item.id}`;
      if (seenTmdbPairKeys.has(pairKey)) continue;
      seenTmdbPairKeys.add(pairKey);
      tmdbPairs.push({ type, tmdbId: entry.item.id });
    }

    const extraLocalContents =
      tmdbPairs.length > 0 && typeof this.prisma.content?.findMany === 'function'
        ? await this.prisma.content.findMany({
            where: {
              OR: tmdbPairs.slice(0, 120).map((p) => ({
                type: p.type,
                tmdbId: p.tmdbId,
              })),
            },
            select: {
              id: true,
              type: true,
              tmdbId: true,
              effectiveBrAge: true,
              tmdbPopularity: true,
              genres: { select: { genreId: true } },
              credits: { select: { personId: true } },
              franchises: { select: { franchiseId: true } },
            },
          })
        : [];

    const allCardIds = new Set<number>(visibleContentIds);
    const localContentByPair = new Map<string, number>();
    const excludedPairKeys = new Set<string>();
    for (const c of extraLocalContents) {
      if (!this.isContentVisibleForContext(c, ctx)) {
        excludedPairKeys.add(`${c.type}:${c.tmdbId}`);
        continue;
      }
      localContentByPair.set(`${c.type}:${c.tmdbId}`, c.id);
      allCardIds.add(c.id);
    }

    const cardMap = await loadContentCardMap(
      this.prisma,
      Array.from(allCardIds),
      userId,
      ctx.preferredLanguage,
    );

    for (const card of cardMap.values()) {
      localContentByPair.set(`${card.type}:${card.tmdbId}`, card.id);
    }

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

    const groupedByTypeAndTmdb = new Map<string, PersonFilmographyItemDto>();

    for (const credit of credits) {
      const pairKey = `${credit.type}:${credit.tmdbId}`;
      if (groupedByTypeAndTmdb.has(pairKey)) continue;
      groupedByTypeAndTmdb.set(pairKey, {
        id: credit.id,
        tmdbId: credit.tmdbId,
        type: credit.type,
        title: credit.title,
        releaseYear: credit.releaseYear,
        posterPath: credit.posterPath,
        backdropPath: credit.backdropPath,
        tmdbRating: credit.tmdbRating,
        tmdbPopularity: credit.tmdbVoteCount ?? 0,
        role: credit.role,
        character: credit.character,
        job: credit.role === 'DIRECTOR' ? 'Direção' : credit.role === 'CREATOR' ? 'Criação' : null,
        userState: credit.userState ?? null,
      });
    }

    for (const { item, kind } of combinedRawCredits) {
      const type =
        item.media_type === 'movie'
          ? ('MOVIE' as const)
          : item.media_type === 'tv'
            ? ('SERIES' as const)
            : null;
      if (!type || typeof item.id !== 'number') continue;

      const title = (item.title || item.name || item.original_title || item.original_name || '').trim();
      if (!title) continue;

      const pairKey = `${type}:${item.id}`;
      if (excludedPairKeys.has(pairKey)) continue;
      const localId = localContentByPair.get(pairKey) ?? null;
      const localCard = localId ? cardMap.get(localId) : undefined;

      const dateStr = item.release_date || item.first_air_date || '';
      const parsedYear = /^\d{4}/.test(dateStr) ? Number(dateStr.slice(0, 4)) : null;
      const normalizedRole =
        kind === 'cast'
          ? 'ACTOR'
          : item.job === 'Director'
            ? 'DIRECTOR'
            : item.job === 'Creator'
              ? 'CREATOR'
              : item.job === 'Writer' || item.job === 'Screenplay'
                ? 'WRITER'
                : item.job === 'Producer'
                  ? 'PRODUCER'
                  : 'OTHER';

      const existingEntry = groupedByTypeAndTmdb.get(pairKey);
      if (existingEntry) {
        if (!existingEntry.character && item.character) {
          existingEntry.character = item.character;
        }
        if (!existingEntry.job && item.job) {
          existingEntry.job = item.job;
        }
        if (typeof item.popularity === 'number') {
          existingEntry.tmdbPopularity = Math.max(existingEntry.tmdbPopularity ?? 0, item.popularity);
        }
        continue;
      }

      groupedByTypeAndTmdb.set(pairKey, {
        id: localCard?.id ?? localId,
        tmdbId: item.id,
        type,
        title: localCard?.title ?? title,
        releaseYear: localCard?.releaseYear ?? parsedYear,
        posterPath: localCard?.posterPath ?? item.poster_path ?? null,
        backdropPath: localCard?.backdropPath ?? item.backdrop_path ?? null,
        tmdbRating: localCard?.tmdbRating ?? (typeof item.vote_average === 'number' && item.vote_average > 0 ? Number(item.vote_average.toFixed(1)) : null),
        tmdbPopularity: item.popularity ?? 0,
        role: normalizedRole,
        character: item.character?.trim() || null,
        job: item.job?.trim() || null,
        userState: localCard?.userState ?? null,
      });
    }

    const sortEntries = (a: PersonFilmographyItemDto, b: PersonFilmographyItemDto) => {
      const popDiff = (b.tmdbPopularity ?? 0) - (a.tmdbPopularity ?? 0);
      if (Math.abs(popDiff) > 0.01) return popDiff;
      return (b.releaseYear ?? 0) - (a.releaseYear ?? 0);
    };

    const allEntries = Array.from(groupedByTypeAndTmdb.values());
    const movies = allEntries.filter((item) => item.type === 'MOVIE').sort(sortEntries).slice(0, 48);
    const series = allEntries.filter((item) => item.type === 'SERIES').sort(sortEntries).slice(0, 48);

    return {
      id: person.id,
      tmdbId: person.tmdbId,
      name: person.name,
      profilePath: person.profilePath ?? tmdbPerson?.profile_path ?? null,
      biography: tmdbPerson?.biography?.trim() || null,
      birthday: tmdbPerson?.birthday ?? null,
      placeOfBirth: tmdbPerson?.place_of_birth ?? null,
      knownForDepartment: this.inferKnownForDepartment(
        person.credits,
        tmdbPerson?.known_for_department,
      ),
      filmography,
      credits,
      movies,
      series,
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
                genres: { select: { genreId: true } },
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
