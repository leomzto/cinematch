import type { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.schema';
import type { PrismaService } from '../../prisma/prisma.service';
import type { TmdbClient } from '../catalog/tmdb.client';
import { mergeRatingsSafely, RatingsService } from './ratings.service';

describe('RatingsService (MDBList + Cinemeta + Neon Cache)', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  function createDeps(overrides?: {
    mdblistKey?: string | undefined;
    contentRow?: unknown;
    cacheRow?: unknown;
    cooldownRow?: unknown;
  }) {
    const config = {
      get: jest.fn((key: string) => {
        if (key === 'MDBLIST_API_KEY') return overrides?.mdblistKey;
        return undefined;
      }),
    } as unknown as ConfigService<AppEnv, true>;

    const prisma = {
      content: {
        findFirst: jest.fn().mockResolvedValue(overrides?.contentRow ?? null),
        update: jest.fn().mockResolvedValue({}),
      },
      externalRatingCache: {
        findUnique: jest.fn().mockResolvedValue(overrides?.cacheRow ?? null),
        upsert: jest.fn().mockImplementation(async ({ create }: { create: Record<string, unknown> }) => ({
          ...create,
          updatedAt: new Date(),
        })),
      },
      externalApiCache: {
        findUnique: jest.fn().mockResolvedValue(overrides?.cooldownRow ?? null),
        upsert: jest.fn().mockResolvedValue({}),
      },
    } as unknown as PrismaService;

    const tmdb = {
      isConfigured: jest.fn().mockReturnValue(false),
      getMovieDetails: jest.fn().mockResolvedValue(null),
      getSeriesDetails: jest.fn().mockResolvedValue(null),
    } as unknown as TmdbClient;

    return { prisma, config, tmdb };
  }

  it('normaliza todas as 6 fontes da MDBList e persiste no cache PostgreSQL', async () => {
    const { prisma, config, tmdb } = createDeps({ mdblistKey: 'secret-mdb-key' });

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ratings: [
          { source: 'imdb', value: 8.6, votes: 2100000 },
          { source: 'tmdb', value: 84, votes: 36000 },
          { source: 'trakt', value: 85, votes: 95000 },
          { source: 'tomatoes', value: 88 },
          { source: 'metacritic', value: 74 },
          { source: 'letterboxd', value: 4.3, votes: 1400000 },
        ],
      }),
    }) as unknown as typeof fetch;

    const service = new RatingsService(prisma, config, tmdb);
    const res = await service.getAggregatedRatings('movie', 'tt0816692');

    expect(res.source).toBe('mdblist');
    expect(res.imdbId).toBe('tt0816692');
    expect(res.ratings).toHaveLength(6);
    expect(res.ratings.find((r) => r.provider === 'rottentomatoes')).toEqual({
      provider: 'rottentomatoes',
      score: 88,
      normalizedScore10: 8.8,
    });
    expect(res.ratings.find((r) => r.provider === 'letterboxd')).toEqual({
      provider: 'letterboxd',
      score: 4.3,
      normalizedScore10: 8.6,
      votes: 1400000,
    });
    expect(prisma.externalRatingCache.upsert).toHaveBeenCalledTimes(1);
  });

  it('retorna cache válido imediatamente sem consultar APIs externas (7d recente / 30d antigo)', async () => {
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const oldRelease = new Date('2010-07-16T00:00:00.000Z');
    const cachedRatings = [
      { provider: 'imdb', score: 8.8, normalizedScore10: 8.8, votes: 2500000 },
    ];
    const { prisma, config, tmdb } = createDeps({
      mdblistKey: 'key',
      contentRow: { id: 1, tmdbId: 27205, releaseDate: oldRelease, releaseYear: 2010, status: 'RELEASED', series: null },
      cacheRow: {
        imdbId: 'tt1375666',
        mediaType: 'movie',
        source: 'mdblist',
        ratings: cachedRatings,
        fetchedAt: fiveDaysAgo,
        updatedAt: fiveDaysAgo,
      },
    });

    const fetchSpy = jest.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;

    const service = new RatingsService(prisma, config, tmdb);
    const res = await service.getAggregatedRatings('movie', 'tt1375666');

    expect(res.source).toBe('cache');
    expect(res.stale).toBeUndefined();
    expect(res.ratings).toEqual(cachedRatings);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('ativa cooldown de 60 min em HTTP 429 da MDBList e aciona fallback Cinemeta silenciosamente', async () => {
    const { prisma, config, tmdb } = createDeps({ mdblistKey: 'key' });

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ meta: { imdbRating: '8.7' } }),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    const service = new RatingsService(prisma, config, tmdb);
    const res = await service.getAggregatedRatings('movie', 'tt0816692');

    expect(res.source).toBe('cinemeta');
    expect(res.ratings).toEqual([
      { provider: 'imdb', score: 8.7, normalizedScore10: 8.7 },
    ]);
    expect(prisma.externalApiCache.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { key: 'mdblist:cooldown:v1' } }),
    );
  });

  it('preserva avaliações completas anteriores quando Cinemeta retorna apenas IMDb', async () => {
    const expiredDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    const previousComplete = [
      { provider: 'imdb', score: 8.4, normalizedScore10: 8.4, votes: 1000 },
      { provider: 'rottentomatoes', score: 92, normalizedScore10: 9.2 },
      { provider: 'metacritic', score: 81, normalizedScore10: 8.1 },
    ];
    const { prisma, config, tmdb } = createDeps({
      mdblistKey: undefined,
      cacheRow: {
        imdbId: 'tt0816692',
        mediaType: 'movie',
        source: 'mdblist',
        ratings: previousComplete,
        fetchedAt: expiredDate,
        updatedAt: expiredDate,
      },
    });

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ meta: { imdbRating: '8.7' } }),
    }) as unknown as typeof fetch;

    const service = new RatingsService(prisma, config, tmdb);
    const res = await service.getAggregatedRatings('movie', 'tt0816692');

    expect(res.source).toBe('cinemeta');
    expect(res.ratings.find((r) => r.provider === 'imdb')?.score).toBe(8.7);
    expect(res.ratings.find((r) => r.provider === 'rottentomatoes')?.score).toBe(92);
    expect(res.ratings.find((r) => r.provider === 'metacritic')?.score).toBe(81);
  });

  it('retorna stale cache quando todas as fontes externas falham', async () => {
    const expiredDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    const previous = [{ provider: 'imdb', score: 8.1, normalizedScore10: 8.1 }];
    const { prisma, config, tmdb } = createDeps({
      mdblistKey: 'key',
      cacheRow: {
        imdbId: 'tt0133093',
        mediaType: 'movie',
        source: 'mdblist',
        ratings: previous,
        fetchedAt: expiredDate,
        updatedAt: expiredDate,
      },
    });

    global.fetch = jest.fn().mockRejectedValue(new Error('network error')) as unknown as typeof fetch;

    const service = new RatingsService(prisma, config, tmdb);
    const res = await service.getAggregatedRatings('movie', 'tt0133093');

    expect(res.source).toBe('cache');
    expect(res.stale).toBe(true);
    expect(res.ratings).toEqual(previous);
  });

  it('resolve TMDb ID via TMDB external_ids quando ausente localmente e deduplica requisições simultâneas (single-flight)', async () => {
    const { prisma, config, tmdb } = createDeps({
      mdblistKey: undefined,
      contentRow: { id: 10, tmdbId: 603, imdbId: null, releaseDate: null, releaseYear: 1999, status: 'RELEASED', series: null },
    });
    (tmdb.isConfigured as jest.Mock).mockReturnValue(true);
    (tmdb.getMovieDetails as jest.Mock).mockResolvedValue({
      external_ids: { imdb_id: 'tt0133093' },
    });

    let resolveFetch!: (val: unknown) => void;
    const fetchPromise = new Promise((resolve) => {
      resolveFetch = resolve;
    });
    const fetchMock = jest.fn().mockReturnValue(fetchPromise);
    global.fetch = fetchMock as unknown as typeof fetch;

    const service = new RatingsService(prisma, config, tmdb);
    const p1 = service.getAggregatedRatings('movie', '603');
    const p2 = service.getAggregatedRatings('movie', '603');

    resolveFetch({
      ok: true,
      status: 200,
      json: async () => ({ meta: { imdbRating: '8.7' } }),
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(r1).toEqual(r2);
    expect(r1.imdbId).toBe('tt0133093');
    expect(prisma.content.update).toHaveBeenCalledWith({
      where: { id: 10 },
      data: { imdbId: 'tt0133093' },
    });
  });

  it('mergeRatingsSafely preserva notas antigas não presentes no payload parcial', () => {
    const merged = mergeRatingsSafely(
      [
        { provider: 'imdb', score: 7.8, normalizedScore10: 7.8, votes: 500000 },
        { provider: 'rottentomatoes', score: 90, normalizedScore10: 9 },
      ],
      [{ provider: 'imdb', score: 8.0, normalizedScore10: 8.0 }],
    );
    expect(merged).toEqual([
      { provider: 'imdb', score: 8.0, normalizedScore10: 8.0, votes: 500000 },
      { provider: 'rottentomatoes', score: 90, normalizedScore10: 9 },
    ]);
  });
});
