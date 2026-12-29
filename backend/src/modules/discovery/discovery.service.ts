import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma, type SwipeAction, type TasteDimension } from '@claquet/database';
import {
  EXCLUDED_REALITY_VARIETY_WHERE,
  isContentUnreleased,
  toContentCardDto,
} from '../../common/content-helpers';
import { RedisService } from '../../common/redis.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { TmdbClient } from '../catalog/tmdb.client';
import { WatchmodeService } from '../catalog/watchmode.service';
import type { DiscoveryQueryDto, SwipeBodyDto, UndoBodyDto } from './discovery.dto';

interface UserContentSnapshot {
  exists: boolean;
  isWatched?: boolean;
  watchedAddedAt?: string | null;
  inWishlist?: boolean;
  wishlistAddedAt?: string | null;
  isFavorite?: boolean;
  favoriteAddedAt?: string | null;
  liked?: boolean | null;
  rating?: number | null;
  ratedAt?: string | null;
  note?: string | null;
}

@Injectable()
export class DiscoveryService {
  private readonly logger = new Logger(DiscoveryService.name);
  private readonly activeReplenishes = new Set<string>();
  private readonly discoverPageCursor = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly tmdb: TmdbClient,
    private readonly catalogService: CatalogService,
    @Optional() private readonly watchmodeService?: WatchmodeService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private buildCatalogWhere(
    query: DiscoveryQueryDto,
    effectiveMaxBrAge: number | null,
    exclusions?: {
      excludedContentIds: number[];
      blockedPersonIds: number[];
      blockedFranchiseIds: number[];
    },
  ): Prisma.ContentWhereInput {
    const and: Prisma.ContentWhereInput[] = [
      { type: query.type },
      EXCLUDED_REALITY_VARIETY_WHERE,
    ];

    if (exclusions?.excludedContentIds.length) {
      and.push({ id: { notIn: exclusions.excludedContentIds } });
    }
    if (exclusions?.blockedPersonIds.length) {
      and.push({ credits: { none: { personId: { in: exclusions.blockedPersonIds } } } });
    }
    if (exclusions?.blockedFranchiseIds.length) {
      and.push({ franchises: { none: { franchiseId: { in: exclusions.blockedFranchiseIds } } } });
    }
    if (query.genreIds && query.genreIds.length > 0) {
      and.push({ genres: { some: { genreId: { in: query.genreIds } } } });
    }
    if (query.providerIds && query.providerIds.length > 0) {
      and.push({
        availability: {
          some: {
            providerId: { in: query.providerIds },
          },
        },
      });
    }
    if (query.yearFrom !== undefined || query.yearTo !== undefined) {
      and.push({
        releaseYear: {
          ...(query.yearFrom !== undefined ? { gte: query.yearFrom } : {}),
          ...(query.yearTo !== undefined ? { lte: query.yearTo } : {}),
        },
      });
    }
    if (query.minTmdbRating !== undefined) {
      and.push({ tmdbRating: { gte: query.minTmdbRating } });
    }
    if (query.minImdbRating !== undefined) {
      and.push({ imdbRating: { gte: query.minImdbRating } });
    }
    if (query.country !== undefined) {
      and.push({ originCountries: { has: query.country } });
    }
    if (query.status !== undefined) {
      and.push({ status: query.status });
    }
    // N7/S3 conservative BR age filter: when active, unknown (NULL) titles MUST be hidden
    if (effectiveMaxBrAge !== null) {
      and.push({ effectiveBrAge: { not: null, lte: effectiveMaxBrAge } });
    }

    return { AND: and };
  }

  private buildAppliedFiltersDto(query: DiscoveryQueryDto, effectiveMaxBrAge: number | null) {
    return {
      type: query.type,
      genreIds: query.genreIds ?? [],
      providerIds: query.providerIds ?? [],
      yearFrom: query.yearFrom ?? null,
      yearTo: query.yearTo ?? null,
      minTmdbRating: query.minTmdbRating ?? null,
      minImdbRating: query.minImdbRating ?? null,
      country: query.country ?? null,
      maxBrAge: effectiveMaxBrAge,
      status: query.status ?? null,
    };
  }

  private async getPublicPreviewCards(query: DiscoveryQueryDto) {
    const effectiveMaxBrAge = typeof query.maxBrAge === 'number' ? query.maxBrAge : null;
    const where = this.buildCatalogWhere(query, effectiveMaxBrAge);

    let candidates = await this.prisma.content.findMany({
      where,
      include: {
        translations: true,
        genres: { include: { genre: true } },
      },
      take: query.limit,
      orderBy: [{ tmdbPopularity: 'desc' }, { tmdbRating: 'desc' }, { id: 'asc' }],
    });

    if (
      query.providerIds &&
      query.providerIds.length > 0 &&
      candidates.length < 6 &&
      this.watchmodeService?.isConfigured()
    ) {
      await this.tryReplenishByWatchmodeSources(query, 6);
      candidates = await this.prisma.content.findMany({
        where,
        include: {
          translations: true,
          genres: { include: { genre: true } },
        },
        take: query.limit,
        orderBy: [{ tmdbPopularity: 'desc' }, { tmdbRating: 'desc' }, { id: 'asc' }],
      });
    } else if (this.tmdb.isConfigured() && candidates.length < 6) {
      await this.tryReplenishFromTmdb(query, 8);
      candidates = await this.prisma.content.findMany({
        where,
        include: {
          translations: true,
          genres: { include: { genre: true } },
        },
        take: query.limit,
        orderBy: [{ tmdbPopularity: 'desc' }, { tmdbRating: 'desc' }, { id: 'asc' }],
      });
    }

    const items = candidates.map((c) => toContentCardDto(c, null, [], 'pt-BR'));

    return {
      items,
      total: candidates.length,
      totalAvailable: candidates.length,
      canUndo: false,
      smartEnabled: false,
      isPublicPreview: true,
      appliedFilters: this.buildAppliedFiltersDto(query, effectiveMaxBrAge),
      ...(items.length === 0
        ? {
            emptyReason:
              'Nenhum conteúdo encontrado com os filtros informados na prévia pública.',
            suggestions: [
              'Tente ampliar o intervalo de anos ou remover alguns filtros.',
            ],
          }
        : {}),
    };
  }

  async getDiscoveryCards(userId: string | null, query: DiscoveryQueryDto) {
    if (!userId) {
      return this.getPublicPreviewCards(query);
    }

    const [settings, blocks, genrePrefs, generalProfile] = await Promise.all([
      this.prisma.userSettings.upsert({
        where: { userId },
        update: {},
        create: { userId },
      }),
      this.prisma.blockedEntity.findMany({ where: { userId } }),
      this.prisma.userGenrePreference.findMany({ where: { userId } }),
      this.prisma.tasteProfile.findFirst({
        where: { userId, kind: 'GENERAL', isActive: true },
        include: { weights: true },
      }),
    ]);

    const smartEnabled = query.smart ?? settings.smartEnabled;
    const settingsMaxAge =
      query.type === 'MOVIE'
        ? settings.maxCertificationMovie
        : settings.maxCertificationSeries;

    let effectiveMaxBrAge: number | null = null;
    if (typeof query.maxBrAge === 'number' && typeof settingsMaxAge === 'number') {
      effectiveMaxBrAge = Math.min(query.maxBrAge, settingsMaxAge);
    } else if (typeof query.maxBrAge === 'number') {
      effectiveMaxBrAge = query.maxBrAge;
    } else if (typeof settingsMaxAge === 'number') {
      effectiveMaxBrAge = settingsMaxAge;
    }

    const skipCutoff = new Date(
      Date.now() - settings.skipReappearDays * 24 * 60 * 60 * 1000,
    );

    const [
      excludedUserContents,
      explicitUnwatched,
      watchSessions,
      excludedUserSeries,
      recentSkips,
    ] = await Promise.all([
      this.prisma.userContent.findMany({
        where: {
          userId,
          // N5 / RF034 / RF106: títulos removidos de Assistidos (isWatched=false) voltam a ficar elegíveis mesmo mantendo rating
          OR: [{ isWatched: true }, { inWishlist: true }],
        },
        select: { contentId: true },
      }),
      this.prisma.userContent.findMany({
        where: { userId, isWatched: false },
        select: { contentId: true },
      }),
      this.prisma.watchSession.findMany({
        where: { userId },
        select: { contentId: true },
        distinct: ['contentId'],
      }),
      query.type === 'SERIES'
        ? this.prisma.userSeries.findMany({
            where: {
              userId,
              status: { in: ['WATCHING', 'COMPLETED', 'PAUSED', 'ABANDONED', 'WANT_TO_WATCH'] },
            },
            select: { seriesId: true },
          })
        : Promise.resolve([]),
      this.prisma.swipe.findMany({
        where: {
          userId,
          action: 'SKIP',
          undoneAt: null,
          createdAt: { gt: skipCutoff },
        },
        select: { contentId: true },
      }),
    ]);

    const explicitUnwatchedIds = new Set(explicitUnwatched.map((uc) => uc.contentId));
    const watchSessionContentIds = watchSessions
      .map((ws) => ws.contentId)
      .filter((id) => !explicitUnwatchedIds.has(id));
    const seriesExcludedIds = excludedUserSeries
      .map((us) => us.seriesId)
      .filter((id) => !explicitUnwatchedIds.has(id));

    const blockedContentIds = blocks
      .map((b) => b.contentId)
      .filter((v): v is number => v !== null);
    const blockedPersonIds = blocks
      .map((b) => b.personId)
      .filter((v): v is number => v !== null);
    const blockedFranchiseIds = blocks
      .map((b) => b.franchiseId)
      .filter((v): v is number => v !== null);

    const excludedContentIds = [
      ...new Set([
        ...excludedUserContents.map((uc) => uc.contentId),
        ...watchSessionContentIds,
        ...seriesExcludedIds,
        ...recentSkips.map((s) => s.contentId),
        ...blockedContentIds,
      ]),
    ];

    const where = this.buildCatalogWhere(query, effectiveMaxBrAge, {
      excludedContentIds,
      blockedPersonIds,
      blockedFranchiseIds,
    });

    let candidates = await this.prisma.content.findMany({
      where,
      include: {
        translations: true,
        genres: { include: { genre: true } },
        credits: { select: { personId: true } },
        franchises: { select: { franchiseId: true } },
      },
      take: Math.max(query.limit * 4, 80),
      orderBy: [{ tmdbPopularity: 'desc' }, { id: 'asc' }],
    });

    if (
      query.providerIds &&
      query.providerIds.length > 0 &&
      candidates.length < 6 &&
      this.watchmodeService?.isConfigured()
    ) {
      await this.tryReplenishByWatchmodeSources(query, 6);
      candidates = await this.prisma.content.findMany({
        where,
        include: {
          translations: true,
          genres: { include: { genre: true } },
          credits: { select: { personId: true } },
          franchises: { select: { franchiseId: true } },
        },
        take: Math.max(query.limit * 4, 80),
        orderBy: [{ tmdbPopularity: 'desc' }, { id: 'asc' }],
      });
    } else if (this.tmdb.isConfigured()) {
      if (candidates.length < 6) {
        await this.tryReplenishFromTmdb(query, 8);
        candidates = await this.prisma.content.findMany({
          where,
          include: {
            translations: true,
            genres: { include: { genre: true } },
            credits: { select: { personId: true } },
            franchises: { select: { franchiseId: true } },
          },
          take: Math.max(query.limit * 4, 80),
          orderBy: [{ tmdbPopularity: 'desc' }, { id: 'asc' }],
        });
        if (process.env.VERCEL !== '1') {
          void this.replenishInBackground(query, 16);
        }
      } else if (candidates.length < Math.max(query.limit * 2, 40)) {
        if (process.env.VERCEL !== '1') {
          void this.replenishInBackground(query, 16);
        }
      }
    }

    let ordered = candidates;
    if (smartEnabled) {
      const personalizationMult =
        settings.personalizationLevel === 'HIGH'
          ? 1.6
          : settings.personalizationLevel === 'LOW'
            ? 0.5
            : 1.0;
      const popPref =
        query.type === 'MOVIE' ? settings.moviePopularity : settings.seriesPopularity;
      const eraPref = settings.eraPreference;
      const boldness = settings.boldness;
      const currentYear = new Date().getFullYear();

      const weightMap = new Map<string, number>();
      for (const w of generalProfile?.weights ?? []) {
        const effective = w.manualWeight ?? w.learnedWeight;
        weightMap.set(`${w.dimension}:${w.refKey}`, effective);
      }
      const exploreGenres = new Set(
        genrePrefs.filter((g) => g.mode === 'EXPLORE').map((g) => g.genreId),
      );
      const avoidGenres = new Set(
        genrePrefs.filter((g) => g.mode === 'AVOID').map((g) => g.genreId),
      );

      ordered = [...candidates]
        .map((item) => {
          const pop = item.tmdbPopularity ?? 1;
          const votes = item.tmdbVoteCount ?? 0;
          const rating = item.tmdbRating ?? 5;

          let popScore = Math.log10(pop + 1) * 1.5;
          if (popPref === 'POPULAR') {
            popScore = Math.log10(pop + 1) * 2.5;
          } else if (popPref === 'OBSCURE') {
            popScore = pop < 25 ? 3.0 : -1.0;
          }

          let score = popScore + rating * 0.4;

          if (eraPref === 'RECENT' && item.releaseYear !== null && item.releaseYear >= currentYear - 5) {
            score += 1.8;
          } else if (eraPref === 'CLASSIC' && item.releaseYear !== null && item.releaseYear <= 2000) {
            score += 1.8;
          }

          if (boldness === 'HIGH' && rating >= 7.0 && (pop < 25 || votes < 500)) {
            score += 2.0;
          } else if (boldness === 'LOW' && votes >= 500) {
            score += 1.0;
          }

          for (const g of item.genres) {
            score += (weightMap.get(`GENRE:${g.genre.id}`) ?? 0) * personalizationMult;
            if (exploreGenres.has(g.genre.id)) {
              score += boldness === 'HIGH' ? 2.5 : 1.5;
            }
            if (avoidGenres.has(g.genre.id)) score -= 2.0;
          }
          for (const c of item.credits) {
            score += (weightMap.get(`PERSON:${c.personId}`) ?? 0) * 0.5 * personalizationMult;
          }
          for (const f of item.franchises) {
            score += (weightMap.get(`FRANCHISE:${f.franchiseId}`) ?? 0) * 1.2 * personalizationMult;
          }

          return { item, score };
        })
        .sort((a, b) => b.score - a.score)
        .map((entry) => entry.item);
    } else {
      ordered = [...candidates];
      for (let i = ordered.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
      }
    }

    const [sliced, undoableSwipe] = [
      ordered.slice(0, query.limit),
      await this.prisma.swipe.findFirst({
        where: { userId, undoneAt: null },
        select: { id: true },
      }),
    ];
    const items = sliced.map((c) => toContentCardDto(c, null, [], settings.languageContent));

    return {
      items,
      total: candidates.length,
      totalAvailable: candidates.length,
      canUndo: Boolean(undoableSwipe),
      smartEnabled,
      isPublicPreview: false,
      appliedFilters: this.buildAppliedFiltersDto(query, effectiveMaxBrAge),
      ...(items.length === 0
        ? {
            emptyReason:
              'Nenhum conteúdo encontrado com os filtros e limites de classificação atuais.',
            suggestions: [
              'Tente ampliar o intervalo de anos ou remover alguns filtros.',
              'Verifique seus bloqueios ou o limite de classificação indicativa nas configurações.',
            ],
          }
        : {}),
    };
  }

  private getReplenishKey(query: DiscoveryQueryDto): string {
    return [
      query.type,
      (query.genreIds ?? []).join(','),
      (query.providerIds ?? []).join(','),
      query.yearFrom ?? '',
      query.yearTo ?? '',
      query.minTmdbRating ?? '',
      query.country ?? '',
    ].join(':');
  }

  private async tryReplenishByWatchmodeSources(
    query: DiscoveryQueryDto,
    maxToSync: number,
  ): Promise<void> {
    if (!this.watchmodeService || !query.providerIds?.length) return;
    try {
      const tmdbIds = await this.watchmodeService.getTmdbIdsForSources(
        query.type,
        query.providerIds,
      );
      if (tmdbIds.length === 0) return;

      const slice = tmdbIds.slice(0, Math.min(maxToSync, 4));
      for (const tmdbId of slice) {
        try {
          let existing = await this.prisma.content.findUnique({
            where: { type_tmdbId: { type: query.type, tmdbId } },
            select: {
              id: true,
              type: true,
              tmdbId: true,
              imdbId: true,
              watchmodeId: true,
              watchmodeCheckedAt: true,
            },
          });

          if (!existing && this.tmdb.isConfigured()) {
            await this.catalogService.syncFromTmdb(query.type, tmdbId, {
              skipEpisodes: true,
            });
            existing = await this.prisma.content.findUnique({
              where: { type_tmdbId: { type: query.type, tmdbId } },
              select: {
                id: true,
                type: true,
                tmdbId: true,
                imdbId: true,
                watchmodeId: true,
                watchmodeCheckedAt: true,
              },
            });
          }

          if (existing) {
            await this.watchmodeService.ensureTitleAvailability(existing);
          }
        } catch (err) {
          this.logger.debug(
            `Falha ao sincronizar título TMDB=${tmdbId} para filtro Watchmode: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        }
      }
    } catch (err) {
      this.logger.warn(
        `Falha ao repor descoberta por streaming Watchmode: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  private async replenishInBackground(query: DiscoveryQueryDto, maxToSync: number): Promise<void> {
    const key = this.getReplenishKey(query);
    if (this.activeReplenishes.has(key)) return;
    this.activeReplenishes.add(key);
    try {
      await this.tryReplenishFromTmdb(query, maxToSync);
    } finally {
      this.activeReplenishes.delete(key);
    }
  }

  private async tryReplenishFromTmdb(query: DiscoveryQueryDto, maxToSync: number) {
    try {
      const needed = Math.max(1, Math.min(maxToSync, 12));
      const key = this.getReplenishKey(query);
      const redisCursorKey = `discovery:cursor:${key}`;
      const remoteCursor = await this.redis?.getJson<number>(redisCursorKey);
      const startPage =
        typeof remoteCursor === 'number' && remoteCursor >= 1
          ? remoteCursor
          : (this.discoverPageCursor.get(key) ?? 1);
      const baseDiscoverParams: Record<string, string | number | undefined> = {
        sort_by: 'popularity.desc',
        with_genres: query.genreIds?.join(','),
        'vote_average.gte': query.minTmdbRating,
        with_origin_country: query.country,
      };
      if (query.yearFrom !== undefined) {
        const dateKey =
          query.type === 'MOVIE' ? 'primary_release_date.gte' : 'first_air_date.gte';
        baseDiscoverParams[dateKey] = `${query.yearFrom}-01-01`;
      }
      if (query.yearTo !== undefined) {
        const dateKey =
          query.type === 'MOVIE' ? 'primary_release_date.lte' : 'first_air_date.lte';
        baseDiscoverParams[dateKey] = `${query.yearTo}-12-31`;
      }

      let synced = 0;
      const maxPage = Math.min(500, startPage + 3);
      for (let page = startPage; page <= maxPage && synced < needed; page += 1) {
        const res = await this.tmdb.discover(query.type, {
          ...baseDiscoverParams,
          page,
        });
        if (!res?.results?.length) break;

        const pageTmdbIds = res.results.map((r) => r.id);
        const existing = await this.prisma.content.findMany({
          where: { type: query.type, tmdbId: { in: pageTmdbIds } },
          select: { tmdbId: true },
        });
        const existingSet = new Set(existing.map((e) => e.tmdbId));
        const allMissingOnPage = pageTmdbIds.filter((id) => !existingSet.has(id));
        const missingIds = allMissingOnPage.slice(0, needed - synced);

        for (let i = 0; i < missingIds.length && synced < needed; i += 4) {
          const chunk = missingIds.slice(i, i + 4);
          const outcomes = await Promise.allSettled(
            chunk.map((tmdbId) =>
              this.catalogService.syncFromTmdb(query.type, tmdbId, {
                skipEpisodes: true,
              }),
            ),
          );
          for (const outcome of outcomes) {
            if (outcome.status === 'fulfilled') {
              synced += 1;
            }
          }
        }

        const exhaustedTotal =
          typeof res.total_pages === 'number' && page >= Math.min(res.total_pages, 500);
        if (exhaustedTotal) {
          this.discoverPageCursor.set(key, 1);
          await this.redis?.setJson(`discovery:cursor:${key}`, 1, 3600);
          break;
        }

        const nextPage = allMissingOnPage.length <= missingIds.length ? page + 1 : page;
        this.discoverPageCursor.set(key, nextPage);
        await this.redis?.setJson(`discovery:cursor:${key}`, nextPage, 3600);
      }
    } catch (err) {
      this.logger.debug(
        `Reposição TMDB ignorada com segurança: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private getTasteDelta(action: SwipeAction): number {
    switch (action) {
      case 'WATCHED_LIKED':
        return 1.0;
      case 'WISHLIST':
        return 0.5;
      case 'WATCHED_DISLIKED':
        return -0.8;
      case 'SKIP':
        return 0;
    }
  }

  private async adjustTasteWeights(
    tx: Prisma.TransactionClient,
    userId: string,
    contentId: number,
    delta: number,
  ) {
    if (delta === 0) return;

    const profile = await tx.tasteProfile.findFirst({
      where: { userId, kind: 'GENERAL', isActive: true },
      select: { id: true },
    });
    if (!profile) return;

    const content = await tx.content.findUnique({
      where: { id: contentId },
      select: {
        genres: { select: { genreId: true } },
        credits: {
          where: { role: { in: ['DIRECTOR', 'CREATOR', 'ACTOR'] } },
          orderBy: { castOrder: 'asc' },
          take: 5,
          select: { personId: true },
        },
        franchises: { select: { franchiseId: true } },
      },
    });
    if (!content) return;

    const signals: Array<{ dimension: TasteDimension; refKey: string; delta: number }> = [];
    for (const g of content.genres) {
      signals.push({ dimension: 'GENRE', refKey: String(g.genreId), delta });
    }
    for (const c of content.credits) {
      signals.push({ dimension: 'PERSON', refKey: String(c.personId), delta: delta * 0.5 });
    }
    for (const f of content.franchises) {
      signals.push({ dimension: 'FRANCHISE', refKey: String(f.franchiseId), delta: delta * 1.2 });
    }

    await Promise.all(
      signals.map((sig) =>
        tx.tasteWeight.upsert({
          where: {
            profileId_dimension_refKey: {
              profileId: profile.id,
              dimension: sig.dimension,
              refKey: sig.refKey,
            },
          },
          update: {
            learnedWeight: { increment: sig.delta },
          },
          create: {
            profileId: profile.id,
            dimension: sig.dimension,
            refKey: sig.refKey,
            learnedWeight: sig.delta,
          },
        }),
      ),
    );
  }

  async swipe(userId: string, dto: SwipeBodyDto) {
    const content = await this.prisma.content.findUnique({
      where: { id: dto.contentId },
      select: { id: true, type: true, status: true, releaseDate: true },
    });
    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }

    const isUnreleased = isContentUnreleased(content.status, content.releaseDate);
    let effectiveAction: SwipeAction = dto.action;
    if (isUnreleased) {
      if (dto.action === 'WATCHED_LIKED') {
        effectiveAction = 'WISHLIST';
      } else if (dto.action === 'WATCHED_DISLIKED') {
        effectiveAction = 'SKIP';
      }
    }
    const effectiveRating =
      !isUnreleased &&
      (effectiveAction === 'WATCHED_LIKED' || effectiveAction === 'WATCHED_DISLIKED') &&
      typeof dto.rating === 'number'
        ? dto.rating
        : undefined;

    const settings = await this.prisma.userSettings.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });

    const result = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const existing = await tx.userContent.findUnique({
        where: { userId_contentId: { userId, contentId: dto.contentId } },
      });

      const previousState: UserContentSnapshot = existing
        ? {
            exists: true,
            isWatched: existing.isWatched,
            watchedAddedAt: existing.watchedAddedAt?.toISOString() ?? null,
            inWishlist: existing.inWishlist,
            wishlistAddedAt: existing.wishlistAddedAt?.toISOString() ?? null,
            isFavorite: existing.isFavorite,
            favoriteAddedAt: existing.favoriteAddedAt?.toISOString() ?? null,
            liked: existing.liked,
            rating: existing.rating,
            ratedAt: existing.ratedAt?.toISOString() ?? null,
            note: existing.note,
          }
        : { exists: false };

      let userContent = existing;

      if (effectiveAction === 'WATCHED_LIKED' || effectiveAction === 'WATCHED_DISLIKED') {
        const liked = effectiveAction === 'WATCHED_LIKED';
        userContent = await tx.userContent.upsert({
          where: { userId_contentId: { userId, contentId: dto.contentId } },
          update: {
            isWatched: true,
            watchedAddedAt: existing?.watchedAddedAt ?? now,
            inWishlist: false,
            wishlistAddedAt: null,
            liked,
            ...(effectiveRating !== undefined
              ? { rating: effectiveRating, ratedAt: now }
              : {}),
          },
          create: {
            userId,
            contentId: dto.contentId,
            isWatched: true,
            watchedAddedAt: now,
            inWishlist: false,
            wishlistAddedAt: null,
            liked,
            ...(effectiveRating !== undefined
              ? { rating: effectiveRating, ratedAt: now }
              : {}),
          },
        });
      } else if (effectiveAction === 'WISHLIST') {
        userContent = await tx.userContent.upsert({
          where: { userId_contentId: { userId, contentId: dto.contentId } },
          update: {
            inWishlist: true,
            wishlistAddedAt: existing?.wishlistAddedAt ?? now,
            ...(isUnreleased ? { isWatched: false } : {}),
          },
          create: {
            userId,
            contentId: dto.contentId,
            isWatched: false,
            inWishlist: true,
            wishlistAddedAt: now,
          },
        });
      }

      const swipe = await tx.swipe.create({
        data: {
          userId,
          contentId: dto.contentId,
          action: effectiveAction,
          previousState: previousState as unknown as Prisma.InputJsonValue,
        },
      });

      if (effectiveAction === 'WATCHED_LIKED' || effectiveAction === 'WATCHED_DISLIKED') {
        await tx.activity.create({
          data: {
            userId,
            type:
              effectiveRating !== undefined
                ? 'RATING_CHANGED'
                : content.type === 'MOVIE'
                  ? 'MOVIE_WATCHED'
                  : 'OTHER',
            contentId: dto.contentId,
            occurredAt: now,
            metadata: {
              swipeId: swipe.id,
              action: effectiveAction,
              ...(effectiveRating !== undefined ? { rating: effectiveRating } : {}),
            },
          },
        });
      } else if (effectiveAction === 'WISHLIST') {
        await tx.activity.create({
          data: {
            userId,
            type: 'WISHLIST_ADDED',
            contentId: dto.contentId,
            occurredAt: now,
            metadata: { swipeId: swipe.id, action: effectiveAction },
          },
        });
      }

      if (settings.learningEnabled && effectiveAction !== 'SKIP') {
        await this.adjustTasteWeights(
          tx,
          userId,
          dto.contentId,
          this.getTasteDelta(effectiveAction),
        );
      }

      return { swipe, userContent };
    });

    return {
      swipe: result.swipe,
      userContent: result.userContent,
      effectiveAction,
      promptRating:
        settings.promptRatingAfterWatched &&
        effectiveRating === undefined &&
        (effectiveAction === 'WATCHED_LIKED' || effectiveAction === 'WATCHED_DISLIKED'),
      canUndo: true,
    };
  }

  async undo(userId: string, dto: UndoBodyDto) {
    const swipe = dto.swipeId
      ? await this.prisma.swipe.findFirst({
          where: { id: dto.swipeId, userId, undoneAt: null },
        })
      : await this.prisma.swipe.findFirst({
          where: { userId, undoneAt: null },
          orderBy: { createdAt: 'desc' },
        });

    if (!swipe) {
      throw new NotFoundException('Nenhuma interação recente disponível para desfazer.');
    }

    const settings = await this.prisma.userSettings.findUnique({
      where: { userId },
      select: { learningEnabled: true },
    });

    const restored = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const updated = await tx.swipe.updateMany({
        where: { id: swipe.id, userId, undoneAt: null },
        data: { undoneAt: now },
      });
      if (updated.count === 0) {
        throw new ConflictException('Interação já foi desfeita.');
      }

      const prev = (swipe.previousState ?? { exists: false }) as unknown as UserContentSnapshot;
      let restoredUserContent = null;

      if (swipe.action !== 'SKIP') {
        if (!prev.exists) {
          await tx.userContent.deleteMany({
            where: { userId, contentId: swipe.contentId },
          });
        } else {
          restoredUserContent = await tx.userContent.upsert({
            where: { userId_contentId: { userId, contentId: swipe.contentId } },
            update: {
              isWatched: prev.isWatched ?? false,
              watchedAddedAt: prev.watchedAddedAt ? new Date(prev.watchedAddedAt) : null,
              inWishlist: prev.inWishlist ?? false,
              wishlistAddedAt: prev.wishlistAddedAt ? new Date(prev.wishlistAddedAt) : null,
              isFavorite: prev.isFavorite ?? false,
              favoriteAddedAt: prev.favoriteAddedAt ? new Date(prev.favoriteAddedAt) : null,
              liked: prev.liked ?? null,
              rating: prev.rating ?? null,
              ratedAt: prev.ratedAt ? new Date(prev.ratedAt) : null,
              note: prev.note ?? null,
            },
            create: {
              userId,
              contentId: swipe.contentId,
              isWatched: prev.isWatched ?? false,
              watchedAddedAt: prev.watchedAddedAt ? new Date(prev.watchedAddedAt) : null,
              inWishlist: prev.inWishlist ?? false,
              wishlistAddedAt: prev.wishlistAddedAt ? new Date(prev.wishlistAddedAt) : null,
              isFavorite: prev.isFavorite ?? false,
              favoriteAddedAt: prev.favoriteAddedAt ? new Date(prev.favoriteAddedAt) : null,
              liked: prev.liked ?? null,
              rating: prev.rating ?? null,
              ratedAt: prev.ratedAt ? new Date(prev.ratedAt) : null,
              note: prev.note ?? null,
            },
          });
        }

        // Soft-delete Activity created by this swipe
        await tx.$executeRaw`
          UPDATE "Activity"
          SET "deletedAt" = ${now}
          WHERE "userId" = ${userId}::uuid
            AND "deletedAt" IS NULL
            AND "metadata"->>'swipeId' = ${swipe.id}
        `;

        if (settings?.learningEnabled) {
          await this.adjustTasteWeights(
            tx,
            userId,
            swipe.contentId,
            -this.getTasteDelta(swipe.action),
          );
        }
      }

      return restoredUserContent;
    });

    const [undoneContent, remainingSessions] = await Promise.all([
      this.prisma.content.findUnique({
        where: { id: swipe.contentId },
        include: {
          translations: true,
          genres: { include: { genre: true } },
        },
      }),
      this.prisma.watchSession.findMany({
        where: { userId, contentId: swipe.contentId },
        select: { rating: true },
      }),
    ]);

    return {
      ok: true,
      undoneSwipeId: swipe.id,
      contentId: swipe.contentId,
      restoredUserContent: restored,
      item: undoneContent
        ? toContentCardDto(
            undoneContent,
            restored,
            remainingSessions.map((s) => s.rating),
          )
        : null,
    };
  }
}
