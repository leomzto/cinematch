import type { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.schema';
import type { PrismaService } from '../../prisma/prisma.service';
import type { CatalogService } from '../catalog/catalog.service';
import { TmdbClient } from '../catalog/tmdb.client';
import {
  escapeLikePattern,
  resolveEffectiveAgeCaps,
  SearchService,
} from './search.service';

describe('SearchService & Helpers', () => {
  describe('escapeLikePattern', () => {
    it('escapes %, _ and \\ characters safely', () => {
      expect(escapeLikePattern('100%_test\\path')).toBe('100\\%\\_test\\\\path');
      expect(escapeLikePattern('Matrix')).toBe('Matrix');
    });
  });

  describe('resolveEffectiveAgeCaps (N7)', () => {
    it('picks the stricter (minimum) age limit between query and user settings', () => {
      expect(resolveEffectiveAgeCaps(16, 12, 18)).toEqual({
        movieMaxBrAge: 12,
        seriesMaxBrAge: 16,
      });
      expect(resolveEffectiveAgeCaps(undefined, 14, null)).toEqual({
        movieMaxBrAge: 14,
        seriesMaxBrAge: null,
      });
      expect(resolveEffectiveAgeCaps(10, null, null)).toEqual({
        movieMaxBrAge: 10,
        seriesMaxBrAge: 10,
      });
    });
  });

  describe('SearchService.search', () => {
    const mockConfig = {
      get: jest.fn(() => undefined),
    } as unknown as ConfigService<AppEnv, true>;

    it('persists SearchHistory when authenticated, saveHistory=true and q.length >= 2', async () => {
      const mockPrisma = {
        userSettings: { findUnique: jest.fn().mockResolvedValue(null) },
        blockedEntity: { findMany: jest.fn().mockResolvedValue([]) },
        $queryRaw: jest
          .fn()
          .mockResolvedValueOnce([{ total: 1n }])
          .mockResolvedValueOnce([{ id: 10 }])
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([]),
        content: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 10,
              type: 'MOVIE',
              tmdbId: 603,
              originalTitle: 'The Matrix',
              releaseYear: 1999,
              releaseDate: new Date('1999-03-31T00:00:00.000Z'),
              status: 'RELEASED',
              runtimeMinutes: 136,
              posterPath: '/m.jpg',
              backdropPath: null,
              tmdbRating: 8.7,
              tmdbVoteCount: 20000,
              imdbRating: 8.7,
              effectiveBrAge: 14,
              translations: [{ language: 'pt-BR', title: 'Matrix', overview: 'Neo' }],
              genres: [{ genre: { id: 28, name: 'Ação' } }],
            },
          ]),
        },
        userContent: { findMany: jest.fn().mockResolvedValue([]) },
        watchSession: { findMany: jest.fn().mockResolvedValue([]) },
        searchHistory: { create: jest.fn().mockResolvedValue({ id: 'h1' }) },
      } as unknown as PrismaService;

      const tmdb = new TmdbClient(mockConfig);
      jest.spyOn(tmdb, 'isConfigured').mockReturnValue(false);
      const catalog = {} as unknown as CatalogService;

      const service = new SearchService(mockPrisma, tmdb, catalog);
      const res = await service.search(
        {
          q: 'Matrix',
          type: 'ALL',
          genreIds: undefined,
          providerIds: undefined,
          sort: 'relevance',
          page: 1,
          limit: 20,
          saveHistory: true,
        },
        'user-1',
      );

      expect(res.total).toBe(1);
      expect(res.items).toHaveLength(1);
      expect(res.items[0].title).toBe('Matrix');
      expect(mockPrisma.searchHistory.create).toHaveBeenCalledTimes(1);
    });

    it('falls back gracefully when TMDB search throws or returns null', async () => {
      const mockPrisma = {
        $queryRaw: jest
          .fn()
          .mockResolvedValueOnce([{ total: 0n }])
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([]),
      } as unknown as PrismaService;

      const tmdb = new TmdbClient(mockConfig);
      jest.spyOn(tmdb, 'isConfigured').mockReturnValue(true);
      jest.spyOn(tmdb, 'search').mockRejectedValue(new Error('timeout'));
      const catalog = {} as unknown as CatalogService;

      const service = new SearchService(mockPrisma, tmdb, catalog);
      const res = await service.search({
        q: 'Inexistente',
        type: 'MOVIE',
        genreIds: undefined,
        providerIds: undefined,
        sort: 'relevance',
        page: 1,
        limit: 20,
        saveHistory: false,
      });

      expect(res.total).toBe(0);
      expect(res.items).toEqual([]);
    });
  });
});
