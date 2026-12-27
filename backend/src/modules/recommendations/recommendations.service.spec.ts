import type { CatalogService } from '../catalog/catalog.service';
import type { TmdbClient } from '../catalog/tmdb.client';
import type { PrismaService } from '../../prisma/prisma.service';
import { RecommendationsService } from './recommendations.service';

function makeSettings(overrides: Record<string, unknown> = {}) {
  return {
    userId: 'user-1',
    languageUi: 'pt-BR',
    languageContent: 'pt-BR',
    smartEnabled: true,
    learningEnabled: true,
    personalizationLevel: 'MEDIUM',
    contentMix: 'BALANCED',
    boldness: 'MEDIUM',
    moviePopularity: 'BALANCED',
    seriesPopularity: 'BALANCED',
    eraPreference: 'BALANCED',
    externalRatingInfluence: 'MEDIUM',
    externalRatingSources: [],
    minExternalRating: null,
    maxCertificationMovie: 14,
    maxCertificationSeries: 14,
    preferredCountries: [],
    preferredLanguages: [],
    skipReappearDays: 14,
    recommendationSectionLayout: null,
    ...overrides,
  };
}

function makeContentRow(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    type: 'MOVIE',
    tmdbId: 1000 + id,
    originalTitle: `Movie ${id}`,
    releaseYear: 2023,
    releaseDate: new Date('2023-05-01T00:00:00.000Z'),
    status: 'RELEASED',
    runtimeMinutes: 110,
    posterPath: `/poster-${id}.jpg`,
    backdropPath: null,
    originCountries: ['US'],
    originalLanguage: 'en',
    tmdbRating: 7.8,
    tmdbVoteCount: 800,
    tmdbPopularity: 60,
    traktRating: 7.9,
    traktVotes: 400,
    traktWatchers: 20,
    imdbRating: 7.7,
    effectiveBrAge: 12,
    translations: [{ language: 'pt-BR', title: `Filme ${id}`, overview: null }],
    genres: [{ genreId: 878, genre: { id: 878, name: 'Sci-Fi' } }],
    credits: [],
    franchises: [],
    keywords: [],
    ...overrides,
  };
}

describe('RecommendationsService', () => {
  function createMocks() {
    const tasteWeightsStore: Array<{
      profileId: string;
      dimension: string;
      refKey: string;
      learnedWeight: number;
      manualWeight: number | null;
      updatedAt: Date;
    }> = [];

    const tx = {
      tasteWeight: {
        updateMany: jest.fn(async ({ where, data }: { where: { profileId: string }; data: { learnedWeight: number } }) => {
          for (const w of tasteWeightsStore) {
            if (w.profileId === where.profileId) w.learnedWeight = data.learnedWeight;
          }
          return { count: tasteWeightsStore.length };
        }),
        upsert: jest.fn(async ({ where, update, create }: any) => {
          const existing = tasteWeightsStore.find(
            (w) =>
              w.profileId === where.profileId_dimension_refKey.profileId &&
              w.dimension === where.profileId_dimension_refKey.dimension &&
              w.refKey === where.profileId_dimension_refKey.refKey,
          );
          if (existing) {
            existing.learnedWeight = update.learnedWeight;
            existing.updatedAt = new Date();
            return existing;
          }
          const created = {
            profileId: create.profileId,
            dimension: create.dimension,
            refKey: create.refKey,
            learnedWeight: create.learnedWeight,
            manualWeight: create.manualWeight ?? null,
            updatedAt: new Date(),
          };
          tasteWeightsStore.push(created);
          return created;
        }),
        findMany: jest.fn(async ({ where }: { where: { profileId: string } }) =>
          tasteWeightsStore.filter((w) => w.profileId === where.profileId),
        ),
      },
      tasteSnapshot: {
        create: jest.fn(async () => ({ id: 'snap-1' })),
      },
      recommendationBatch: {
        create: jest.fn(async () => ({ id: 'batch-new', userId: 'user-1', createdAt: new Date() })),
      },
      recommendation: {
        createMany: jest.fn(async () => ({ count: 1 })),
      },
    };

    const prisma = {
      $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
      tasteProfile: {
        findFirst: jest.fn<Promise<any>, any[]>(),
        create: jest.fn<Promise<any>, any[]>(),
      },
      userSettings: {
        upsert: jest.fn<Promise<any>, any[]>(async () => makeSettings()),
        findUnique: jest.fn<Promise<any>, any[]>(async () => ({ learningEnabled: true })),
      },
      blockedEntity: { findMany: jest.fn<Promise<any[]>, any[]>(async () => []) },
      userGenrePreference: { findMany: jest.fn<Promise<any[]>, any[]>(async () => []) },
      userContent: { findMany: jest.fn<Promise<any[]>, any[]>(async () => []) },
      userSeries: { findMany: jest.fn<Promise<any[]>, any[]>(async () => []) },
      recommendationFeedback: { findMany: jest.fn<Promise<any[]>, any[]>(async () => []) },
      swipe: { findMany: jest.fn<Promise<any[]>, any[]>(async () => []) },
      watchSession: { findMany: jest.fn<Promise<any[]>, any[]>(async () => []) },
      userSeasonRating: { findMany: jest.fn<Promise<any[]>, any[]>(async () => []) },
      userEpisodeProgress: { findMany: jest.fn<Promise<any[]>, any[]>(async () => []) },
      recommendationBatch: {
        findMany: jest.fn<Promise<any[]>, any[]>(async () => []),
        findFirst: jest.fn<Promise<any>, any[]>(),
      },
      recommendation: { findMany: jest.fn<Promise<any[]>, any[]>(async () => []) },
      content: { findMany: jest.fn<Promise<any[]>, any[]>(async () => []) },
      genre: {
        findMany: jest.fn<Promise<any[]>, any[]>(async () => [
          { id: 878, name: 'Sci-Fi' },
          { id: 18, name: 'Drama' },
        ]),
      },
      person: { findMany: jest.fn<Promise<any[]>, any[]>(async () => []) },
      franchise: { findMany: jest.fn<Promise<any[]>, any[]>(async () => []) },
      keyword: { findMany: jest.fn<Promise<any[]>, any[]>(async () => []) },
    };

    const tmdb = {
      isConfigured: jest.fn(() => false),
      discover: jest.fn<Promise<any>, any[]>(async () => null),
    };

    const catalogService = {
      syncFromTmdb: jest.fn<Promise<any>, any[]>(async () => null),
    };

    const service = new RecommendationsService(
      prisma as unknown as PrismaService,
      tmdb as unknown as TmdbClient,
      catalogService as unknown as CatalogService,
    );

    return { service, prisma, tx, tmdb, catalogService, tasteWeightsStore };
  }

  it('excludes watched, watchlist, active/completed series, SKIP swipes, recent batches and unreleased titles, and returns emptyMessage when none remain', async () => {
    const { service, prisma, tx } = createMocks();
    const profile = {
      id: 'prof-1',
      userId: 'user-1',
      kind: 'GENERAL',
      name: 'Perfil Geral',
      isActive: true,
      learningSince: null,
      weights: [],
    };
    prisma.tasteProfile.findFirst.mockResolvedValue(profile);
    prisma.userSettings.upsert.mockResolvedValue(makeSettings({ learningEnabled: false }));
    prisma.userContent.findMany.mockResolvedValue([
      { contentId: 1, isWatched: true, inWishlist: false },
      { contentId: 2, isWatched: false, inWishlist: true },
    ]);
    prisma.userSeries.findMany.mockResolvedValue([
      { seriesId: 3, status: 'WATCHING' },
      { seriesId: 4, status: 'PAUSED' },
      { seriesId: 5, status: 'COMPLETED' },
      { seriesId: 6, status: 'ABANDONED' },
    ]);
    prisma.swipe.findMany.mockResolvedValue([{ contentId: 7 }]);
    prisma.recommendationBatch.findMany.mockResolvedValue([{ id: 'batch-prev' }]);
    prisma.recommendation.findMany
      .mockResolvedValueOnce([{ contentId: 8 }]) // recentRecommendations in generateRecommendations
      .mockResolvedValueOnce([]); // recs in hydrateBatchResponse

    // Simulate DB returning only an unreleased item on candidate query (caught by JS guard too)
    prisma.content.findMany
      .mockResolvedValueOnce([
        makeContentRow(99, { status: 'POST_PRODUCTION', releaseDate: new Date('2099-01-01') }),
      ])
      .mockResolvedValueOnce([]);

    const result = await service.generateRecommendations('user-1', { type: 'ALL', limit: 10 });

    const firstCandidateWhere = prisma.content.findMany.mock.calls[0]?.[0]?.where?.AND;
    const notInClause = firstCandidateWhere.find((c: any) => c.id?.notIn);
    expect(notInClause.id.notIn).toEqual(expect.arrayContaining([1, 2, 3, 4, 5, 7, 8]));
    expect(notInClause.id.notIn).not.toContain(6); // ABANDONED is penalized, not hard-excluded
    expect(tx.recommendation.createMany).not.toHaveBeenCalled();
    expect(result.totalItems).toBe(0);
    expect(result.sections).toEqual([]);
    expect(result.emptyMessage).toMatch(/Nenhum título novo disponível/i);
  });

  it('computes 6-bucket ratings (3.5 midpoint), divergent manual liked flag, WatchSession and UserSeasonRating fallbacks while preserving manualWeight', async () => {
    const { service, prisma, tasteWeightsStore } = createMocks();
    tasteWeightsStore.push({
      profileId: 'prof-1',
      dimension: 'GENRE',
      refKey: '999',
      learnedWeight: 0,
      manualWeight: 4.5,
      updatedAt: new Date(),
    });

    const profile = {
      id: 'prof-1',
      userId: 'user-1',
      kind: 'GENERAL',
      name: 'Perfil Geral',
      isActive: true,
      learningSince: null,
      weights: tasteWeightsStore,
    };
    prisma.tasteProfile.findFirst.mockResolvedValue(profile);
    prisma.userContent.findMany.mockResolvedValue([
      // rating 6 (+1.25) AND liked false (-0.6) => net +0.65 on genre 878
      {
        contentId: 10,
        rating: 6,
        liked: false,
        isFavorite: false,
        inWishlist: false,
        ratedAt: new Date(),
        favoriteAddedAt: null,
        wishlistAddedAt: null,
        watchedAddedAt: null,
        updatedAt: new Date(),
      },
    ]);
    prisma.watchSession.findMany.mockResolvedValue([
      // fallback rating 1 (-1.25) when uc.rating is absent for contentId 11
      { contentId: 11, rating: 1 },
    ]);
    prisma.userSeasonRating.findMany.mockResolvedValue([
      // fallback rating 5 (+0.75) when uc.rating is absent for seriesId 12
      { rating: 5, season: { seriesId: 12 } },
    ]);
    prisma.content.findMany
      .mockResolvedValueOnce([
        // Signal contents
        makeContentRow(10, { genres: [{ genreId: 878 }], credits: [], franchises: [], keywords: [], originCountries: [], originalLanguage: null, releaseYear: null }),
        makeContentRow(11, { genres: [{ genreId: 18 }], credits: [], franchises: [], keywords: [], originCountries: [], originalLanguage: null, releaseYear: null }),
        makeContentRow(12, { type: 'SERIES', genres: [{ genreId: 35 }], credits: [], franchises: [], keywords: [], originCountries: [], originalLanguage: null, releaseYear: null }),
      ])
      .mockResolvedValue([]);

    await service.generateRecommendations('user-1', { type: 'ALL', limit: 10 });

    const scifi = tasteWeightsStore.find((w) => w.dimension === 'GENRE' && w.refKey === '878');
    const drama = tasteWeightsStore.find((w) => w.dimension === 'GENRE' && w.refKey === '18');
    const comedy = tasteWeightsStore.find((w) => w.dimension === 'GENRE' && w.refKey === '35');
    const manual = tasteWeightsStore.find((w) => w.dimension === 'GENRE' && w.refKey === '999');

    expect(scifi?.learnedWeight).toBeCloseTo(0.65, 3);
    expect(drama?.learnedWeight).toBeCloseTo(-1.25, 3);
    expect(comedy?.learnedWeight).toBeCloseTo(0.75, 3);
    expect(manual?.manualWeight).toBe(4.5);
  });

  it('replenishes additional TMDB candidates when local eligible candidates are below limit', async () => {
    const { service, prisma, tmdb, catalogService } = createMocks();
    const profile = {
      id: 'prof-1',
      userId: 'user-1',
      kind: 'GENERAL',
      name: 'Perfil Geral',
      isActive: true,
      learningSince: null,
      weights: [],
    };
    prisma.tasteProfile.findFirst.mockResolvedValue(profile);
    prisma.userSettings.upsert.mockResolvedValue(makeSettings({ learningEnabled: false }));
    tmdb.isConfigured.mockReturnValue(true);
    tmdb.discover
      .mockResolvedValueOnce({
        page: 1,
        total_pages: 2,
        total_results: 2,
        results: [{ id: 55001 }, { id: 55002 }],
      })
      .mockResolvedValueOnce({
        page: 2,
        total_pages: 2,
        total_results: 2,
        results: [],
      });

    // Initial local candidates: empty
    prisma.content.findMany
      .mockResolvedValueOnce([]) // popularCandidates
      .mockResolvedValueOnce([]) // hiddenGemCandidates
      .mockResolvedValueOnce([{ tmdbId: 55001 }]) // existing check during replenish
      .mockResolvedValueOnce([makeContentRow(201, { tmdbId: 55002 })]) // post-replenish popularCandidates
      .mockResolvedValueOnce([]) // post-replenish hiddenGemCandidates
      .mockResolvedValueOnce([makeContentRow(201, { tmdbId: 55002 })]); // loadContentCardMap

    prisma.recommendation.findMany
      .mockResolvedValueOnce([]) // recentRecommendations
      .mockResolvedValueOnce([
        {
          id: 'rec-201',
          contentId: 201,
          section: 'BEST_MATCH',
          rank: 1,
          score: 70,
          level: 'MEDIUM',
          factors: { simple: 'Teste', detailed: [] },
          flags: null,
          content: makeContentRow(201, { tmdbId: 55002 }),
        },
      ]);

    const res = await service.generateRecommendations('user-1', { type: 'MOVIE', limit: 5 });

    expect(tmdb.discover).toHaveBeenCalledWith(
      'MOVIE',
      expect.objectContaining({ page: 1 }),
    );
    expect(catalogService.syncFromTmdb).toHaveBeenCalledTimes(1);
    expect(catalogService.syncFromTmdb).toHaveBeenCalledWith('MOVIE', 55002, {
      skipEpisodes: true,
    });
    expect(res.totalItems).toBe(1);
    expect(res.emptyMessage).toContain('Exibindo 1 de 5');
  });

  it('aplica cooldown temporal (createdAt > cutoff) ao filtrar recomendações marcadas como IRRELEVANT', async () => {
    const { service, prisma } = createMocks();
    prisma.userSettings.upsert.mockResolvedValue(
      makeSettings({ learningEnabled: false, skipReappearDays: 7 }),
    );
    prisma.tasteProfile.findFirst.mockResolvedValue({
      id: 'prof-1',
      userId: 'user-1',
      kind: 'GENERAL',
      name: 'Perfil Geral',
      isActive: true,
      learningSince: null,
      weights: [],
    });
    prisma.recommendationBatch.findFirst.mockResolvedValue({
      id: 'batch-1',
      userId: 'user-1',
      profileId: 'prof-1',
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      layoutSnapshot: null,
    });
    prisma.recommendation.findMany.mockResolvedValue([]);

    await service.getRecommendations('user-1');

    expect(prisma.recommendationFeedback.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          value: 'IRRELEVANT',
          createdAt: expect.objectContaining({ gt: expect.any(Date) }),
        }),
      }),
    );
    expect(prisma.userContent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          OR: [{ isWatched: true }, { inWishlist: true }],
        }),
      }),
    );
  });

  it('recalibrateActiveProfile recomputes learned weights when learningEnabled is true', async () => {
    const { service, prisma, tasteWeightsStore } = createMocks();
    prisma.userSettings.findUnique.mockResolvedValue({ learningEnabled: true });
    prisma.tasteProfile.findFirst.mockResolvedValue({
      id: 'prof-1',
      userId: 'user-1',
      kind: 'GENERAL',
      isActive: true,
      learningSince: null,
    });
    prisma.userContent.findMany.mockResolvedValue([
      {
        contentId: 10,
        isWatched: true,
        inWishlist: false,
        isFavorite: false,
        liked: true,
        rating: 6,
        watchedAddedAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    prisma.content.findMany.mockResolvedValue([
      makeContentRow(10, {
        genres: [{ genreId: 878 }],
        credits: [],
        franchises: [],
        keywords: [],
        originCountries: [],
        originalLanguage: null,
        releaseYear: null,
      }),
    ]);

    await service.recalibrateActiveProfile('user-1');

    const scifi = tasteWeightsStore.find((w) => w.dimension === 'GENRE' && w.refKey === '878');
    expect(scifi?.learnedWeight).toBeGreaterThan(0);
  });
});
