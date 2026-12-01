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
});
