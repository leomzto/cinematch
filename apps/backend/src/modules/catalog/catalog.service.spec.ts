import { ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.schema';
import type { RedisService } from '../../common/redis.service';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  CatalogService,
  computeEffectiveBrAge,
  mapTmdbProductionStatus,
} from './catalog.service';
import { OmdbClient } from './omdb.client';
import { TmdbClient } from './tmdb.client';

describe('CatalogService & External Clients', () => {
  describe('computeEffectiveBrAge (N7 / S3)', () => {
    it('prioriza BR > país de origem > US > outros mapeados', () => {
      expect(
        computeEffectiveBrAge(
          ['JP'],
          [
            { country: 'US', brEquivalentAge: 14 },
            { country: 'JP', brEquivalentAge: 16 },
            { country: 'BR', brEquivalentAge: 12 },
          ],
        ),
      ).toBe(12);

      expect(
        computeEffectiveBrAge(
          ['GB'],
          [
            { country: 'US', brEquivalentAge: 14 },
            { country: 'GB', brEquivalentAge: 16 },
          ],
        ),
      ).toBe(16);

      expect(
        computeEffectiveBrAge(
          ['KR'],
          [
            { country: 'DE', brEquivalentAge: 12 },
            { country: 'US', brEquivalentAge: 14 },
          ],
        ),
      ).toBe(14);
    });

    it('retorna null quando não há equivalência confiável (nunca converte para 0)', () => {
      expect(computeEffectiveBrAge(['BR'], [])).toBeNull();
      expect(
        computeEffectiveBrAge(['US'], [{ country: 'US', brEquivalentAge: null }]),
      ).toBeNull();
    });
  });

  describe('mapTmdbProductionStatus', () => {
    it('mapeia status TMDB corretamente', () => {
      expect(mapTmdbProductionStatus('Released')).toBe('RELEASED');
      expect(mapTmdbProductionStatus('Returning Series')).toBe('RETURNING');
      expect(mapTmdbProductionStatus('In Production')).toBe('IN_PRODUCTION');
      expect(mapTmdbProductionStatus('Canceled')).toBe('CANCELED');
      expect(mapTmdbProductionStatus('UnknownXYZ')).toBe('UNKNOWN');
    });
  });

  describe('Fallback gracioso de TMDB/OMDb sem vazar segredos', () => {
    const secretTmdb = 'super-secret-tmdb-key-12345';
    const secretOmdb = 'super-secret-omdb-key-67890';

    const mockConfig = {
      get: jest.fn((key: string) => {
        if (key === 'TMDB_API_KEY') return secretTmdb;
        if (key === 'OMDB_API_KEY') return secretOmdb;
        return undefined;
      }),
    } as unknown as ConfigService<AppEnv, true>;

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('TmdbClient e OmdbClient retornam null em falha de rede sem lançar chave secreta', async () => {
      jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'));

      const tmdb = new TmdbClient(mockConfig);
      const omdb = new OmdbClient(mockConfig);

      await expect(tmdb.getMovieDetails(100)).resolves.toBeNull();
      await expect(omdb.getByImdbId('tt0133093')).resolves.toBeNull();
    });

    it('CatalogService usa cache local quando TMDB está indisponível', async () => {
      const tmdb = new TmdbClient(mockConfig);
      const omdb = new OmdbClient(mockConfig);
      jest.spyOn(tmdb, 'isConfigured').mockReturnValue(false);

      const mockContent = {
        id: 42,
        type: 'MOVIE',
        tmdbId: 603,
        imdbId: 'tt0133093',
        originalTitle: 'The Matrix',
        originalLanguage: 'en',
        originCountries: ['US'],
        releaseDate: new Date('1999-03-31T00:00:00.000Z'),
        releaseYear: 1999,
        status: 'RELEASED',
        statusRaw: 'Released',
        runtimeMinutes: 136,
        posterPath: '/matrix.jpg',
        backdropPath: '/matrix-bg.jpg',
        tmdbRating: 8.2,
        tmdbVoteCount: 25000,
        tmdbPopularity: 90,
        imdbRating: 8.7,
        imdbVoteCount: 2000000,
        metascore: 73,
        rottenTomatoes: 83,
        awardsText: 'Won 4 Oscars',
        effectiveBrAge: 14,
        translations: [{ language: 'pt-BR', title: 'Matrix', overview: 'Neo', tagline: null }],
        genres: [],
        keywords: [],
        certifications: [],
        videos: [],
        availability: [],
        credits: [],
        franchises: [],
        series: null,
      };

      const mockPrisma = {
        content: {
          findUnique: jest
            .fn()
            .mockResolvedValueOnce({ id: 42 })
            .mockResolvedValueOnce(mockContent),
        },
      } as unknown as PrismaService;

      const mockRedis = {
        getJson: jest.fn().mockResolvedValue(null),
        setJson: jest.fn().mockResolvedValue(undefined),
      } as unknown as RedisService;

      const service = new CatalogService(mockPrisma, tmdb, omdb, mockRedis);
      const result = await service.syncFromTmdb('MOVIE', 603);

      expect(result.id).toBe(42);
      expect(result.title).toBe('Matrix');
      expect((result as { syncSource?: string }).syncSource).toBe('DB_CACHE_FALLBACK');
    });

    it('CatalogService lança 503 quando TMDB está offline e não há cache local', async () => {
      const tmdb = new TmdbClient(mockConfig);
      const omdb = new OmdbClient(mockConfig);
      jest.spyOn(tmdb, 'isConfigured').mockReturnValue(false);

      const mockPrisma = {
        content: {
          findUnique: jest.fn().mockResolvedValue(null),
        },
      } as unknown as PrismaService;

      const mockRedis = {} as unknown as RedisService;
      const service = new CatalogService(mockPrisma, tmdb, omdb, mockRedis);

      await expect(service.syncFromTmdb('MOVIE', 999999)).rejects.toThrow(
        ServiceUnavailableException,
      );
    });
  });

  describe('getPopularContents', () => {
    const mockConfig = {
      get: jest.fn((key: string) => (key === 'TMDB_API_KEY' ? 'test-key' : undefined)),
    } as unknown as ConfigService<AppEnv, true>;

    const makeCatalogRow = (id: number, type: 'MOVIE' | 'SERIES', tmdbId: number, title: string) => ({
      id,
      type,
      tmdbId,
      originalTitle: title,
      releaseDate: new Date('2023-05-01T00:00:00.000Z'),
      releaseYear: 2023,
      status: 'RELEASED',
      runtimeMinutes: 120,
      posterPath: `/poster-${id}.jpg`,
      backdropPath: null,
      tmdbRating: 8.1,
      tmdbVoteCount: 1500,
      imdbRating: null,
      effectiveBrAge: 14,
      translations: [{ language: 'pt-BR', title, overview: `Sinopse de ${title}` }],
      genres: [{ genre: { id: 28, name: 'Ação' } }],
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('retorna itens locais populares para visitante sem consultar TMDB quando há itens suficientes', async () => {
      const tmdb = new TmdbClient(mockConfig);
      const omdb = new OmdbClient(mockConfig);
      const discoverSpy = jest.spyOn(tmdb, 'discover');

      const mockPrisma = {
        content: {
          findMany: jest.fn().mockResolvedValue([
            makeCatalogRow(1, 'MOVIE', 1001, 'Filme Popular 1'),
            makeCatalogRow(2, 'SERIES', 2001, 'Série Popular 1'),
          ]),
        },
      } as unknown as PrismaService;

      const service = new CatalogService(mockPrisma, tmdb, omdb, {} as RedisService);
      const res = await service.getPopularContents({ type: 'ALL', limit: 2, excludeInteracted: false });

      expect(res.total).toBe(2);
      expect(res.items.map((item) => item.title)).toEqual(['Filme Popular 1', 'Série Popular 1']);
      expect(res.items[0].userState).toBeNull();
      expect(discoverSpy).not.toHaveBeenCalled();
    });

    it('sincroniza populares via TMDB quando catálogo local tem menos que limit', async () => {
      const tmdb = new TmdbClient(mockConfig);
      const omdb = new OmdbClient(mockConfig);
      jest.spyOn(tmdb, 'isConfigured').mockReturnValue(true);
      const discoverSpy = jest.spyOn(tmdb, 'discover').mockResolvedValue({
        page: 1,
        results: [{ id: 550 }, { id: 27205 }],
        total_pages: 1,
        total_results: 2,
      });

      const localMovie = makeCatalogRow(10, 'MOVIE', 550, 'Clube da Luta');
      const syncedMovie = makeCatalogRow(11, 'MOVIE', 27205, 'A Origem');

      const findManyMock = jest
        .fn()
        // Initial query returns only 1 item (< limit 2)
        .mockResolvedValueOnce([localMovie])
        // Check existing tmdbIds before syncing
        .mockResolvedValueOnce([{ tmdbId: 550 }])
        // Re-query after sync returns 2 items
        .mockResolvedValueOnce([localMovie, syncedMovie]);

      const mockPrisma = {
        content: {
          findMany: findManyMock,
        },
      } as unknown as PrismaService;

      const service = new CatalogService(mockPrisma, tmdb, omdb, {} as RedisService);
      const syncSpy = jest
        .spyOn(service, 'syncFromTmdb')
        .mockResolvedValue({} as Awaited<ReturnType<CatalogService['syncFromTmdb']>>);

      const res = await service.getPopularContents({ type: 'MOVIE', limit: 2, excludeInteracted: false });

      expect(discoverSpy).toHaveBeenCalledWith('MOVIE', expect.objectContaining({ sort_by: 'popularity.desc' }));
      expect(syncSpy).toHaveBeenCalledTimes(1);
      expect(syncSpy).toHaveBeenCalledWith('MOVIE', 27205, { skipEpisodes: true, skipOmdb: true });
      expect(res.total).toBe(2);
      expect(res.items.map((i) => i.title)).toEqual(['Clube da Luta', 'A Origem']);
    });

    it('não falha se TMDB estiver offline durante sincronização de populares', async () => {
      const tmdb = new TmdbClient(mockConfig);
      const omdb = new OmdbClient(mockConfig);
      jest.spyOn(tmdb, 'isConfigured').mockReturnValue(true);
      jest.spyOn(tmdb, 'discover').mockRejectedValue(new Error('TMDB timeout'));

      const localRow = makeCatalogRow(1, 'MOVIE', 1001, 'Local Offline');
      const mockPrisma = {
        content: {
          findMany: jest.fn().mockResolvedValue([localRow]),
        },
      } as unknown as PrismaService;

      const service = new CatalogService(mockPrisma, tmdb, omdb, {} as RedisService);
      const res = await service.getPopularContents({ type: 'MOVIE', limit: 6, excludeInteracted: false });

      expect(res.total).toBe(1);
      expect(res.items[0].title).toBe('Local Offline');
    });

    it('exclui títulos já interagidos quando excludeInteracted=true e hidrata userState', async () => {
      const tmdb = new TmdbClient(mockConfig);
      const omdb = new OmdbClient(mockConfig);
      jest.spyOn(tmdb, 'isConfigured').mockReturnValue(false);

      const eligibleRow = makeCatalogRow(20, 'SERIES', 3001, 'Série Elegível');
      const findManyContentMock = jest.fn().mockResolvedValue([eligibleRow]);

      const mockPrisma = {
        blockedEntity: { findMany: jest.fn().mockResolvedValue([]) },
        userSettings: {
          findUnique: jest.fn().mockResolvedValue({
            languageContent: 'pt-BR',
            maxCertificationMovie: null,
            maxCertificationSeries: null,
          }),
        },
        userContent: {
          findMany: jest
            .fn()
            // Interacted IDs query
            .mockResolvedValueOnce([{ contentId: 10 }])
            // Hydration query for returned candidates
            .mockResolvedValueOnce([
              {
                contentId: 20,
                isWatched: false,
                inWishlist: false,
                isFavorite: false,
                liked: null,
                rating: null,
              },
            ]),
        },
        watchSession: { findMany: jest.fn().mockResolvedValue([]) },
        content: { findMany: findManyContentMock },
      } as unknown as PrismaService;

      const service = new CatalogService(mockPrisma, tmdb, omdb, {} as RedisService);
      const res = await service.getPopularContents(
        { type: 'ALL', limit: 12, excludeInteracted: true },
        'user-1',
      );

      expect(findManyContentMock).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: expect.arrayContaining([{ id: { notIn: [10] } }]),
          }),
        }),
      );
      expect(res.items).toHaveLength(1);
      expect(res.items[0].title).toBe('Série Elegível');
      expect(res.items[0].userState).toEqual({
        isWatched: false,
        inWishlist: false,
        isFavorite: false,
        liked: null,
        rating: null,
        effectiveRating: null,
      });
    });
  });
});
