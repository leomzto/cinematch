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

    it('deduplicates recent searches case-insensitively keeping the newest query', async () => {
      const mockPrisma = {
        searchHistory: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'h3', query: 'Nolan', searchedAt: new Date('2026-12-01T12:00:00Z'), filters: null },
            { id: 'h2', query: 'Matrix', searchedAt: new Date('2026-12-01T11:00:00Z'), filters: null },
            { id: 'h1', query: 'nolan', searchedAt: new Date('2026-12-01T10:00:00Z'), filters: null },
          ]),
        },
      } as unknown as PrismaService;
      const tmdb = new TmdbClient(mockConfig);
      const service = new SearchService(mockPrisma, tmdb, {} as unknown as CatalogService);
      const res = await service.getHistory('user-1');

      expect(res.items.map((i) => i.id)).toEqual(['h3', 'h2']);
    });

    it('enriches person details with biography, separated movies/series, and userState', async () => {
      const mockPrisma = {
        person: {
          findUnique: jest.fn().mockResolvedValue({
            id: 7,
            tmdbId: 525,
            name: 'Christopher Nolan',
            profilePath: '/nolan.jpg',
            credits: [
              {
                contentId: 10,
                role: 'DIRECTOR',
                character: null,
                castOrder: null,
                content: {
                  id: 10,
                  type: 'MOVIE',
                  tmdbId: 157336,
                  effectiveBrAge: 10,
                  tmdbPopularity: 120,
                  releaseDate: new Date('2014-11-06T00:00:00Z'),
                  credits: [{ personId: 7 }],
                  franchises: [],
                },
              },
            ],
          }),
        },
        userSettings: { findUnique: jest.fn().mockResolvedValue(null) },
        blockedEntity: { findMany: jest.fn().mockResolvedValue([]) },
        content: {
          findMany: jest
            .fn()
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([
              {
                id: 10,
                type: 'MOVIE',
                tmdbId: 157336,
                originalTitle: 'Interstellar',
                releaseYear: 2014,
                releaseDate: new Date('2014-11-06T00:00:00Z'),
                status: 'RELEASED',
                runtimeMinutes: 169,
                posterPath: '/inter.jpg',
                backdropPath: '/inter-bg.jpg',
                tmdbRating: 8.4,
                tmdbVoteCount: 30000,
                imdbRating: 8.7,
                effectiveBrAge: 10,
                translations: [{ language: 'pt-BR', title: 'Interestelar', overview: '...' }],
                genres: [{ genre: { id: 878, name: 'Ficção científica' } }],
              },
            ]),
        },
        userContent: {
          findMany: jest.fn().mockResolvedValue([
            {
              contentId: 10,
              isWatched: true,
              inWishlist: false,
              isFavorite: true,
              liked: true,
              rating: 6,
            },
          ]),
        },
        watchSession: { findMany: jest.fn().mockResolvedValue([]) },
      } as unknown as PrismaService;

      const tmdb = new TmdbClient(mockConfig);
      jest.spyOn(tmdb, 'isConfigured').mockReturnValue(true);
      jest.spyOn(tmdb, 'getPersonDetails').mockResolvedValue({
        id: 525,
        name: 'Christopher Nolan',
        biography: 'Cineasta britânico-americano.',
        birthday: '1970-07-30',
        place_of_birth: 'London, England',
        known_for_department: 'Directing',
        profile_path: '/nolan.jpg',
        combined_credits: {
          cast: [],
          crew: [
            {
              id: 999999,
              media_type: 'tv',
              name: 'Série Teste TMDB',
              first_air_date: '2022-01-01',
              poster_path: '/tv.jpg',
              vote_average: 7.9,
              popularity: 50,
              job: 'Producer',
            },
          ],
        },
      });

      const service = new SearchService(mockPrisma, tmdb, {} as unknown as CatalogService);
      const res = await service.getPersonById(7, 'user-1');

      expect(res.biography).toBe('Cineasta britânico-americano.');
      expect(res.knownForDepartment).toBe('Directing');
      expect(res.movies).toHaveLength(1);
      expect(res.movies[0].title).toBe('Interestelar');
      expect(res.movies[0].userState?.isWatched).toBe(true);
      expect(res.series).toHaveLength(1);
      expect(res.series[0].id).toBeNull();
      expect(res.series[0].title).toBe('Série Teste TMDB');
    });
  });
});
