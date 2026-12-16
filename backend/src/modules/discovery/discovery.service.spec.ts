import { UnauthorizedException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import type { CatalogService } from '../catalog/catalog.service';
import type { TmdbClient } from '../catalog/tmdb.client';
import { DiscoveryController } from './discovery.controller';
import { DiscoveryService } from './discovery.service';

describe('DiscoveryController & DiscoveryService', () => {
  it('rejeita requisição com Authorization inválido/expirado em vez de devolver prévia pública', async () => {
    const discoveryService = {
      getDiscoveryCards: jest.fn(),
    } as unknown as DiscoveryService;
    const controller = new DiscoveryController(discoveryService);

    await expect(
      controller.getCards(
        undefined,
        { headers: { authorization: 'Bearer expired.jwt.token' } } as never,
        { type: 'MOVIE', limit: 20 } as never,
      ),
    ).rejects.toThrow(UnauthorizedException);
    expect(discoveryService.getDiscoveryCards).not.toHaveBeenCalled();

    await controller.getCards(
      undefined,
      { headers: {} } as never,
      { type: 'MOVIE', limit: 20 } as never,
    );
    expect(discoveryService.getDiscoveryCards).toHaveBeenCalledWith(null, {
      type: 'MOVIE',
      limit: 20,
    });
  });

  it('exclui assistidos (UserContent e WatchSession), preserva N5/RF034 e exclui séries ativas (UserSeries)', async () => {
    let capturedWhere: Record<string, unknown> | undefined;

    const prismaMock = {
      userSettings: {
        upsert: jest.fn().mockResolvedValue({
          userId: 'user-1',
          smartEnabled: true,
          maxCertificationMovie: null,
          maxCertificationSeries: null,
          skipReappearDays: 30,
          personalizationLevel: 'MEDIUM',
          moviePopularity: 'BALANCED',
          seriesPopularity: 'BALANCED',
          eraPreference: 'BALANCED',
          boldness: 'MEDIUM',
          languageContent: 'pt-BR',
        }),
      },
      blockedEntity: { findMany: jest.fn().mockResolvedValue([]) },
      userGenrePreference: { findMany: jest.fn().mockResolvedValue([]) },
      tasteProfile: { findFirst: jest.fn().mockResolvedValue(null) },
      userContent: {
        findMany: jest.fn().mockImplementation(async (args: { where: { isWatched?: boolean } }) => {
          if (args.where.isWatched === false) {
            return [{ contentId: 30 }];
          }
          return [{ contentId: 10 }, { contentId: 11 }];
        }),
      },
      watchSession: {
        findMany: jest.fn().mockResolvedValue([{ contentId: 20 }, { contentId: 30 }]),
      },
      userSeries: {
        findMany: jest.fn().mockResolvedValue([{ seriesId: 40 }]),
      },
      swipe: {
        findMany: jest.fn().mockResolvedValue([{ contentId: 50 }]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      content: {
        findMany: jest.fn().mockImplementation(async (args: { where: Record<string, unknown> }) => {
          capturedWhere = args.where;
          return [];
        }),
      },
    } as unknown as PrismaService;

    const tmdbMock = {
      isConfigured: jest.fn().mockReturnValue(false),
    } as unknown as TmdbClient;

    const catalogServiceMock = {} as CatalogService;

    const service = new DiscoveryService(prismaMock, tmdbMock, catalogServiceMock);
    await service.getDiscoveryCards('user-1', { type: 'SERIES', limit: 20 } as never);

    const andClauses = (capturedWhere?.AND ?? []) as Array<{ id?: { notIn?: number[] } }>;
    const notInClause = andClauses.find((clause) => clause.id?.notIn);
    expect(notInClause?.id?.notIn).toEqual(expect.arrayContaining([10, 11, 20, 40, 50]));
    // 30 foi explicitamente marcado como isWatched: false -> continua elegível (N5/RF034)
    expect(notInClause?.id?.notIn).not.toContain(30);
  });

  it('remove título da Watchlist automaticamente ao fazer swipe WATCHED_LIKED ou WATCHED_DISLIKED', async () => {
    const upsertSpy = jest.fn().mockResolvedValue({
      userId: 'user-1',
      contentId: 55,
      isWatched: true,
      inWishlist: false,
      wishlistAddedAt: null,
      liked: true,
    });

    const prismaMock = {
      content: {
        findUnique: jest.fn().mockResolvedValue({
          id: 55,
          type: 'MOVIE',
          status: 'RELEASED',
          releaseDate: new Date('2020-01-01'),
        }),
      },
      userSettings: {
        upsert: jest.fn().mockResolvedValue({
          userId: 'user-1',
          learningEnabled: false,
          promptRatingAfterWatched: false,
        }),
      },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          userContent: {
            findUnique: jest.fn().mockResolvedValue({
              userId: 'user-1',
              contentId: 55,
              isWatched: false,
              watchedAddedAt: null,
              inWishlist: true,
              wishlistAddedAt: new Date('2026-01-01'),
              isFavorite: false,
              favoriteAddedAt: null,
              liked: null,
              rating: null,
              ratedAt: null,
              note: null,
            }),
            upsert: upsertSpy,
          },
          swipe: { create: jest.fn().mockResolvedValue({ id: 'swipe-1' }) },
          activity: { create: jest.fn().mockResolvedValue({ id: 'act-1' }) },
        }),
      ),
    } as unknown as PrismaService;

    const service = new DiscoveryService(
      prismaMock,
      { isConfigured: () => false } as unknown as TmdbClient,
      {} as CatalogService,
    );

    await service.swipe('user-1', { contentId: 55, action: 'WATCHED_LIKED' });

    expect(upsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          isWatched: true,
          liked: true,
          inWishlist: false,
          wishlistAddedAt: null,
        }),
      }),
    );
  });
});
