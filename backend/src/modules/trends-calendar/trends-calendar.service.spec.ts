import type { RedisService } from '../../common/redis.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { TmdbClient } from '../catalog/tmdb.client';
import type { TraktService } from '../trakt/trakt.service';
import { TrendsCalendarService } from './trends-calendar.service';

describe('TrendsCalendarService', () => {
  it('mantém métricas separadas entre TMDB e Trakt em getTrends e reaproveita cache', async () => {
    const tmdbTrendingCache = [{ contentId: 10, type: 'MOVIE', tmdbPopularity: 215.4 }];
    const prisma = {
      externalApiCache: {
        findUnique: jest.fn().mockResolvedValue({
          key: 'tmdb:feed:trending_week:MOVIE:6',
          provider: 'TMDB',
          kind: 'TRENDING_WEEK',
          payload: tmdbTrendingCache,
          fetchedAt: new Date(),
          expiresAt: new Date(Date.now() + 3600_000),
        }),
      },
      content: {
        findMany: jest.fn().mockImplementation((args: { where?: { id?: { in?: number[] } } }) => {
          if (args.where?.id?.in) {
            return Promise.resolve([
              {
                id: 10,
                type: 'MOVIE',
                tmdbId: 603,
                originalTitle: 'The Matrix',
                releaseYear: 1999,
                releaseDate: new Date('1999-03-31T00:00:00.000Z'),
                status: 'RELEASED',
                runtimeMinutes: 136,
                posterPath: '/matrix.jpg',
                backdropPath: null,
                tmdbRating: 8.2,
                tmdbVoteCount: 25000,
                tmdbPopularity: 215.4,
                traktRating: 8.7,
                traktVotes: 50000,
                traktWatchers: 410,
                effectiveBrAge: 14,
                translations: [{ language: 'pt-BR', title: 'Matrix', overview: 'Neo' }],
                genres: [],
              },
            ]);
          }
          return Promise.resolve([]);
        }),
      },
      userContent: { findMany: jest.fn().mockResolvedValue([]) },
      watchSession: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
    } as unknown as RedisService;

    const tmdb = {
      isConfigured: jest.fn().mockReturnValue(true),
      getTrending: jest.fn(),
    } as unknown as TmdbClient;

    const trakt = {
      isConfigured: jest.fn().mockReturnValue(true),
      getTrending: jest.fn().mockResolvedValue([
        {
          contentId: 10,
          type: 'MOVIE',
          tmdbId: 603,
          traktId: 481,
          traktSlug: 'the-matrix-1999',
          title: 'The Matrix',
          traktRating: 8.7,
          traktVotes: 50000,
          watchers: 410,
        },
      ]),
      getPopular: jest.fn().mockResolvedValue([]),
      getAnticipated: jest.fn().mockResolvedValue([]),
      getPopularLists: jest.fn().mockResolvedValue([]),
    } as unknown as TraktService;

    const service = new TrendsCalendarService(prisma, redis, tmdb, trakt);
    const res = await service.getTrends({ type: 'MOVIE', category: 'TRENDING', limit: 6 });

    expect(tmdb.getTrending).not.toHaveBeenCalled();
    expect(res.sections.trending.items).toHaveLength(1);
    expect(res.sections.trending.items[0]).toMatchObject({
      id: 10,
      sources: ['TMDB', 'TRAKT'],
      traktWatchers: 410,
      tmdbPopularity: 215.4,
      traktRating: 8.7,
    });
  });

  it('separa lançamentos com data confirmada em ordem cronológica e títulos TBA no calendário', async () => {
    const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const prisma = {
      content: {
        findMany: jest
          .fn()
          // datedContents
          .mockResolvedValueOnce([
            {
              id: 50,
              type: 'MOVIE',
              originalTitle: 'Upcoming Film',
              posterPath: '/up.jpg',
              backdropPath: null,
              effectiveBrAge: 12,
              releaseDate: tomorrow,
              tmdbPopularity: 150,
              translations: [{ language: 'pt-BR', title: 'Estreia da Semana' }],
              series: null,
              availability: [],
            },
          ])
          // returnSeriesContents
          .mockResolvedValueOnce([])
          // tbaContents
          .mockResolvedValueOnce([
            {
              id: 51,
              type: 'SERIES',
              originalTitle: 'Mystery Show',
              posterPath: null,
              backdropPath: null,
              effectiveBrAge: null,
              releaseDate: null,
              tmdbPopularity: 90,
              translations: [{ language: 'pt-BR', title: 'Série Sem Data' }],
              availability: [],
            },
          ]),
      },
      userContent: { findMany: jest.fn().mockResolvedValue([{ contentId: 50 }]) },
      userSeries: { findMany: jest.fn().mockResolvedValue([]) },
      userReleaseAlert: { findMany: jest.fn().mockResolvedValue([{ contentId: 50 }]) },
      notificationPreference: {
        findMany: jest.fn().mockResolvedValue([{ category: 'UPCOMING_RELEASE', enabled: true }]),
      },
      episode: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
    } as unknown as RedisService;

    const tmdb = { isConfigured: jest.fn().mockReturnValue(false) } as unknown as TmdbClient;

    const service = new TrendsCalendarService(prisma, redis, tmdb);
    const cal = await service.getCalendar(
      { type: 'ALL', period: 'MONTH', onlyTracked: false, limit: 20 },
      'user-1',
    );

    expect(cal.items).toHaveLength(1);
    expect(cal.items[0]).toMatchObject({
      contentId: 50,
      title: 'Estreia da Semana',
      dateConfirmed: true,
      isImminent: true,
      isTracked: true,
      releaseAlertActive: true,
      entryKind: 'MOVIE_RELEASE',
    });
    expect(cal.tbaItems).toHaveLength(1);
    expect(cal.tbaItems[0]).toMatchObject({
      contentId: 51,
      title: 'Série Sem Data',
      dateConfirmed: false,
      releaseDate: null,
    });
    expect(cal.trackingSummary.globalMovieReleasesEnabled).toBe(true);
  });

  it('remove reality shows e talk shows em getTrends mesmo quando retornados do cache', async () => {
    const prisma = {
      externalApiCache: {
        findUnique: jest.fn().mockResolvedValue({
          key: 'tmdb:feed:v2:trending_week:ALL:6',
          provider: 'TMDB',
          kind: 'TRENDING_WEEK',
          payload: [
            { contentId: 10, type: 'MOVIE', tmdbPopularity: 215.4 },
            { contentId: 99, type: 'SERIES', tmdbPopularity: 300.0 },
          ],
          fetchedAt: new Date(),
          expiresAt: new Date(Date.now() + 3600_000),
        }),
      },
      content: {
        findMany: jest.fn().mockImplementation((args: { where?: { id?: { in?: number[] } } }) => {
          if (args.where?.id?.in) {
            return Promise.resolve([
              {
                id: 10,
                type: 'MOVIE',
                tmdbId: 603,
                originalTitle: 'The Matrix',
                releaseYear: 1999,
                releaseDate: new Date('1999-03-31T00:00:00.000Z'),
                status: 'RELEASED',
                runtimeMinutes: 136,
                posterPath: '/matrix.jpg',
                backdropPath: null,
                tmdbRating: 8.2,
                tmdbVoteCount: 25000,
                tmdbPopularity: 215.4,
                traktRating: null,
                traktVotes: null,
                traktWatchers: null,
                effectiveBrAge: 14,
                translations: [{ language: 'pt-BR', title: 'Matrix', overview: 'Neo' }],
                genres: [{ genre: { id: 878, name: 'Ficção científica' } }],
              },
              {
                id: 99,
                type: 'SERIES',
                tmdbId: 9999,
                originalTitle: 'The Voice',
                releaseYear: 2011,
                releaseDate: new Date('2011-04-26T00:00:00.000Z'),
                status: 'RETURNING',
                runtimeMinutes: 60,
                posterPath: '/voice.jpg',
                backdropPath: null,
                tmdbRating: 6.1,
                tmdbVoteCount: 500,
                tmdbPopularity: 300.0,
                traktRating: null,
                traktVotes: null,
                traktWatchers: null,
                effectiveBrAge: 10,
                translations: [{ language: 'pt-BR', title: 'The Voice', overview: 'Reality' }],
                genres: [{ genre: { id: 10764, name: 'Reality' } }],
              },
            ]);
          }
          return Promise.resolve([]);
        }),
      },
      userContent: { findMany: jest.fn().mockResolvedValue([]) },
      watchSession: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
    } as unknown as RedisService;

    const tmdb = {
      isConfigured: jest.fn().mockReturnValue(true),
      getTrending: jest.fn(),
    } as unknown as TmdbClient;

    const service = new TrendsCalendarService(prisma, redis, tmdb);
    const res = await service.getTrends({ type: 'ALL', category: 'TRENDING', limit: 6 });

    expect(res.sections.trending.items.map((i) => i.id)).toEqual([10]);
  });

  it('filtra lançamentos compatíveis com o perfil e preferências do usuário em getCalendar quando onlyCompatible=true', async () => {
    const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const prisma = {
      content: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            {
              id: 50,
              type: 'MOVIE',
              originalTitle: 'Compatible Sci-Fi',
              posterPath: '/scifi.jpg',
              backdropPath: null,
              effectiveBrAge: 12,
              releaseDate: tomorrow,
              tmdbPopularity: 150,
              translations: [{ language: 'pt-BR', title: 'Sci-Fi Compatível' }],
              genres: [{ genreId: 878 }],
              series: null,
              availability: [],
            },
            {
              id: 52,
              type: 'MOVIE',
              originalTitle: 'Avoided Horror',
              posterPath: '/horror.jpg',
              backdropPath: null,
              effectiveBrAge: 12,
              releaseDate: tomorrow,
              tmdbPopularity: 180,
              translations: [{ language: 'pt-BR', title: 'Terror Evitado' }],
              genres: [{ genreId: 27 }],
              series: null,
              availability: [],
            },
            {
              id: 53,
              type: 'MOVIE',
              originalTitle: 'Too Mature Film',
              posterPath: '/adult.jpg',
              backdropPath: null,
              effectiveBrAge: 18,
              releaseDate: tomorrow,
              tmdbPopularity: 190,
              translations: [{ language: 'pt-BR', title: 'Acima da Classificação' }],
              genres: [{ genreId: 878 }],
              series: null,
              availability: [],
            },
          ])
          .mockResolvedValueOnce([]),
      },
      userContent: { findMany: jest.fn().mockResolvedValue([]) },
      userSeries: { findMany: jest.fn().mockResolvedValue([]) },
      userReleaseAlert: { findMany: jest.fn().mockResolvedValue([]) },
      notificationPreference: { findMany: jest.fn().mockResolvedValue([]) },
      userSettings: {
        findUnique: jest.fn().mockResolvedValue({
          maxCertificationMovie: 14,
          maxCertificationSeries: 14,
        }),
      },
      blockedEntity: { findMany: jest.fn().mockResolvedValue([]) },
      userGenrePreference: {
        findMany: jest.fn().mockResolvedValue([
          { genreId: 878, mode: 'EXPLORE' },
          { genreId: 27, mode: 'AVOID' },
        ]),
      },
      tasteProfile: { findFirst: jest.fn().mockResolvedValue(null) },
      episode: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
    } as unknown as RedisService;

    const tmdb = { isConfigured: jest.fn().mockReturnValue(false) } as unknown as TmdbClient;

    const service = new TrendsCalendarService(prisma, redis, tmdb);
    const cal = await service.getCalendar(
      { type: 'ALL', period: 'MONTH', onlyTracked: false, onlyCompatible: true, limit: 20 },
      'user-1',
    );

    expect(cal.items.map((i) => i.contentId)).toEqual([50]);
    expect(cal.trackingSummary.compatibilityApplied).toBe(true);
    expect(cal.trackingSummary.hasProfilePreferences).toBe(true);
  });

  it('aplica filtros de lançamento em getTrends (trending, popular, anticipated e nowPlaying)', async () => {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const recentDate = new Date(now - 15 * dayMs);
    const oldDate = new Date(now - 200 * dayMs);
    const futureDate = new Date(now + 45 * dayMs);

    const catalogRows = [
      {
        id: 1,
        type: 'MOVIE',
        tmdbId: 1001,
        originalTitle: 'Recent Movie',
        releaseYear: 2026,
        releaseDate: recentDate,
        status: 'RELEASED',
        runtimeMinutes: 120,
        posterPath: '/1.jpg',
        backdropPath: null,
        tmdbRating: 7.8,
        tmdbVoteCount: 500,
        tmdbPopularity: 200,
        traktRating: null,
        traktVotes: null,
        traktWatchers: null,
        effectiveBrAge: 12,
        translations: [{ language: 'pt-BR', title: 'Filme Recente', overview: 'Ok' }],
        genres: [],
      },
      {
        id: 2,
        type: 'MOVIE',
        tmdbId: 1002,
        originalTitle: 'Old Movie',
        releaseYear: 2020,
        releaseDate: oldDate,
        status: 'RELEASED',
        runtimeMinutes: 110,
        posterPath: '/2.jpg',
        backdropPath: null,
        tmdbRating: 8.1,
        tmdbVoteCount: 1500,
        tmdbPopularity: 180,
        traktRating: null,
        traktVotes: null,
        traktWatchers: null,
        effectiveBrAge: 14,
        translations: [{ language: 'pt-BR', title: 'Filme Antigo', overview: 'Ok' }],
        genres: [],
      },
      {
        id: 3,
        type: 'MOVIE',
        tmdbId: 1003,
        originalTitle: 'Future Movie',
        releaseYear: 2027,
        releaseDate: futureDate,
        status: 'POST_PRODUCTION',
        runtimeMinutes: 130,
        posterPath: '/3.jpg',
        backdropPath: null,
        tmdbRating: 0,
        tmdbVoteCount: 0,
        tmdbPopularity: 300,
        traktRating: null,
        traktVotes: null,
        traktWatchers: null,
        effectiveBrAge: null,
        translations: [{ language: 'pt-BR', title: 'Filme Futuro', overview: 'Em breve' }],
        genres: [],
      },
      {
        id: 4,
        type: 'SERIES',
        tmdbId: 2001,
        originalTitle: 'Returning Series',
        releaseYear: 2023,
        releaseDate: oldDate,
        status: 'RETURNING',
        runtimeMinutes: 50,
        posterPath: '/4.jpg',
        backdropPath: null,
        tmdbRating: 8.4,
        tmdbVoteCount: 900,
        tmdbPopularity: 220,
        traktRating: null,
        traktVotes: null,
        traktWatchers: null,
        effectiveBrAge: 16,
        translations: [{ language: 'pt-BR', title: 'Série No Ar', overview: 'Ok' }],
        genres: [],
      },
    ];

    const prisma = {
      externalApiCache: {
        findUnique: jest.fn().mockImplementation(({ where }: { where: { key: string } }) => {
          const expiresAt = new Date(Date.now() + 3600_000);
          if (where.key.includes('trending_week')) {
            return Promise.resolve({
              key: where.key,
              payload: [
                { contentId: 1, type: 'MOVIE', tmdbPopularity: 200 },
                { contentId: 3, type: 'MOVIE', tmdbPopularity: 300 },
              ],
              expiresAt,
            });
          }
          if (where.key.includes('popular_movie')) {
            return Promise.resolve({
              key: where.key,
              payload: [
                { contentId: 1, type: 'MOVIE', tmdbPopularity: 200 },
                { contentId: 3, type: 'MOVIE', tmdbPopularity: 300 },
              ],
              expiresAt,
            });
          }
          if (where.key.includes('upcoming_movie')) {
            return Promise.resolve({
              key: where.key,
              payload: [
                { contentId: 1, type: 'MOVIE', tmdbPopularity: 200 },
                { contentId: 3, type: 'MOVIE', tmdbPopularity: 300 },
              ],
              expiresAt,
            });
          }
          if (where.key.includes('now_playing_movie')) {
            return Promise.resolve({
              key: where.key,
              payload: [
                { contentId: 1, type: 'MOVIE', tmdbPopularity: 200 },
                { contentId: 2, type: 'MOVIE', tmdbPopularity: 180 },
                { contentId: 3, type: 'MOVIE', tmdbPopularity: 300 },
              ],
              expiresAt,
            });
          }
          if (where.key.includes('on_the_air_series')) {
            return Promise.resolve({
              key: where.key,
              payload: [{ contentId: 4, type: 'SERIES', tmdbPopularity: 220 }],
              expiresAt,
            });
          }
          return Promise.resolve({ key: where.key, payload: [], expiresAt });
        }),
      },
      content: {
        findMany: jest.fn().mockResolvedValue(catalogRows),
      },
      userContent: { findMany: jest.fn().mockResolvedValue([]) },
      watchSession: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
    } as unknown as RedisService;

    const tmdb = {
      isConfigured: jest.fn().mockReturnValue(true),
    } as unknown as TmdbClient;

    const service = new TrendsCalendarService(prisma, redis, tmdb);
    const res = await service.getTrends({ type: 'ALL', category: 'ALL', limit: 10 });

    // Trending exclui não lançados (id 3)
    expect(res.sections.trending.items.map((i) => i.id)).toEqual([1]);
    // Popular exclui não lançados (id 3)
    expect(res.sections.popular.items.map((i) => i.id)).toEqual([1]);
    // Anticipated ("Em Breve") mantém futuros (id 3)
    expect(res.sections.anticipated.items.map((i) => i.id)).toEqual([3]);
    // NowPlaying inclui filme recente (id 1) e série em exibição (id 4), excluindo filme antigo (2) e futuro (3)
    expect(res.sections.nowPlaying.items.map((i) => i.id).sort()).toEqual([1, 4]);
  });

  it('aplica N7 (classificação indicativa BR) e BlockedEntity em getTrends para usuário autenticado', async () => {
    const expiresAt = new Date(Date.now() + 3600_000);
    const catalogRows = [
      {
        id: 1,
        type: 'MOVIE',
        tmdbId: 101,
        originalTitle: 'Livre Movie',
        releaseYear: 2025,
        releaseDate: new Date('2025-01-10T00:00:00.000Z'),
        status: 'RELEASED',
        runtimeMinutes: 100,
        posterPath: '/1.jpg',
        backdropPath: null,
        tmdbRating: 7.5,
        tmdbVoteCount: 500,
        tmdbPopularity: 100,
        effectiveBrAge: 10,
        translations: [{ language: 'pt-BR', title: 'Filme 10+', overview: '' }],
        genres: [],
      },
      {
        id: 2,
        type: 'MOVIE',
        tmdbId: 102,
        originalTitle: 'Adult Movie',
        releaseYear: 2025,
        releaseDate: new Date('2025-01-10T00:00:00.000Z'),
        status: 'RELEASED',
        runtimeMinutes: 110,
        posterPath: '/2.jpg',
        backdropPath: null,
        tmdbRating: 8.0,
        tmdbVoteCount: 500,
        tmdbPopularity: 120,
        effectiveBrAge: 18,
        translations: [{ language: 'pt-BR', title: 'Filme 18+', overview: '' }],
        genres: [],
      },
      {
        id: 3,
        type: 'MOVIE',
        tmdbId: 103,
        originalTitle: 'Blocked Movie',
        releaseYear: 2025,
        releaseDate: new Date('2025-01-10T00:00:00.000Z'),
        status: 'RELEASED',
        runtimeMinutes: 95,
        posterPath: '/3.jpg',
        backdropPath: null,
        tmdbRating: 7.0,
        tmdbVoteCount: 400,
        tmdbPopularity: 110,
        effectiveBrAge: 0,
        translations: [{ language: 'pt-BR', title: 'Filme Bloqueado', overview: '' }],
        genres: [],
      },
      {
        id: 4,
        type: 'MOVIE',
        tmdbId: 104,
        originalTitle: 'Unknown Age Movie',
        releaseYear: 2025,
        releaseDate: new Date('2025-01-10T00:00:00.000Z'),
        status: 'RELEASED',
        runtimeMinutes: 95,
        posterPath: '/4.jpg',
        backdropPath: null,
        tmdbRating: 7.0,
        tmdbVoteCount: 400,
        tmdbPopularity: 90,
        effectiveBrAge: null,
        translations: [{ language: 'pt-BR', title: 'Sem Classificação', overview: '' }],
        genres: [],
      },
    ];

    const prisma = {
      externalApiCache: {
        findUnique: jest.fn().mockResolvedValue({
          key: 'tmdb:feed:trending_week:MOVIE:10',
          payload: [
            { contentId: 1, type: 'MOVIE', tmdbPopularity: 100 },
            { contentId: 2, type: 'MOVIE', tmdbPopularity: 120 },
            { contentId: 3, type: 'MOVIE', tmdbPopularity: 110 },
            { contentId: 4, type: 'MOVIE', tmdbPopularity: 90 },
          ],
          expiresAt,
        }),
      },
      content: { findMany: jest.fn().mockResolvedValue(catalogRows) },
      userContent: { findMany: jest.fn().mockResolvedValue([]) },
      watchSession: { findMany: jest.fn().mockResolvedValue([]) },
      userSettings: {
        findUnique: jest.fn().mockResolvedValue({
          languageContent: 'pt-BR',
          maxCertificationMovie: 12,
          maxCertificationSeries: 12,
        }),
      },
      blockedEntity: {
        findMany: jest.fn().mockResolvedValue([{ contentId: 3, personId: null, franchiseId: null }]),
      },
    } as unknown as PrismaService;

    const redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
    } as unknown as RedisService;
    const tmdb = { isConfigured: jest.fn().mockReturnValue(true) } as unknown as TmdbClient;

    const service = new TrendsCalendarService(prisma, redis, tmdb);
    const res = await service.getTrends(
      { type: 'MOVIE', category: 'TRENDING', limit: 10 },
      'user-restricted',
    );

    expect(res.sections.trending.items.map((i) => i.id)).toEqual([1]);
  });

  it('aplica N7 e BlockedEntity em getCalendar mesmo com onlyCompatible=false', async () => {
    const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const prisma = {
      content: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            {
              id: 70,
              type: 'MOVIE',
              originalTitle: 'Safe Release',
              posterPath: null,
              backdropPath: null,
              effectiveBrAge: 10,
              releaseDate: tomorrow,
              tmdbPopularity: 100,
              translations: [{ language: 'pt-BR', title: 'Estreia 10+' }],
              genres: [],
              series: null,
              availability: [],
            },
            {
              id: 71,
              type: 'MOVIE',
              originalTitle: 'Adult Release',
              posterPath: null,
              backdropPath: null,
              effectiveBrAge: 18,
              releaseDate: tomorrow,
              tmdbPopularity: 150,
              translations: [{ language: 'pt-BR', title: 'Estreia 18+' }],
              genres: [],
              series: null,
              availability: [],
            },
            {
              id: 72,
              type: 'MOVIE',
              originalTitle: 'Blocked Release',
              posterPath: null,
              backdropPath: null,
              effectiveBrAge: 0,
              releaseDate: tomorrow,
              tmdbPopularity: 120,
              translations: [{ language: 'pt-BR', title: 'Estreia Bloqueada' }],
              genres: [],
              series: null,
              availability: [],
            },
          ])
          .mockResolvedValueOnce([]),
      },
      userContent: { findMany: jest.fn().mockResolvedValue([]) },
      userSeries: { findMany: jest.fn().mockResolvedValue([]) },
      userReleaseAlert: { findMany: jest.fn().mockResolvedValue([]) },
      notificationPreference: { findMany: jest.fn().mockResolvedValue([]) },
      userSettings: {
        findUnique: jest.fn().mockResolvedValue({
          maxCertificationMovie: 12,
          maxCertificationSeries: 12,
        }),
      },
      blockedEntity: {
        findMany: jest.fn().mockResolvedValue([{ contentId: 72, personId: null, franchiseId: null }]),
      },
      episode: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
    } as unknown as RedisService;
    const tmdb = { isConfigured: jest.fn().mockReturnValue(false) } as unknown as TmdbClient;

    const service = new TrendsCalendarService(prisma, redis, tmdb);
    const cal = await service.getCalendar(
      { type: 'ALL', period: 'MONTH', onlyTracked: false, onlyCompatible: false, limit: 20 },
      'user-restricted',
    );

    expect(cal.items.map((i) => i.contentId)).toEqual([70]);
  });
});
