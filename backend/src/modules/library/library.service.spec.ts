import type { PrismaService } from '../../prisma/prisma.service';
import { LibraryService } from './library.service';

describe('LibraryService.updateLibraryItem', () => {
  it('remove automaticamente da Watchlist ao marcar como gostei/assistido ou atribuir nota', async () => {
    const upsertSpy = jest.fn().mockResolvedValue({
      userId: 'u1',
      contentId: 77,
      isWatched: true,
      inWishlist: false,
      wishlistAddedAt: null,
      liked: true,
      rating: 5,
    });
    const activityCreateSpy = jest.fn().mockResolvedValue({});

    const prismaMock = {
      content: {
        findUnique: jest.fn().mockResolvedValue({
          id: 77,
          type: 'MOVIE',
          status: 'RELEASED',
          releaseDate: new Date('2022-05-10'),
        }),
      },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          userContent: {
            findUnique: jest.fn().mockResolvedValue({
              userId: 'u1',
              contentId: 77,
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
          activity: { create: activityCreateSpy },
          watchSession: { findMany: jest.fn().mockResolvedValue([]) },
        }),
      ),
    } as unknown as PrismaService;

    const service = new LibraryService(prismaMock);
    await service.updateLibraryItem('u1', 77, { rating: 5 });

    expect(upsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          isWatched: true,
          liked: true,
          rating: 5,
          inWishlist: false,
          wishlistAddedAt: null,
        }),
      }),
    );
    expect(activityCreateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ type: 'WISHLIST_REMOVED' }),
      }),
    );
  });
});

describe('LibraryService.listLibrary', () => {
  const makeRow = (overrides: {
    contentId: number;
    type: 'MOVIE' | 'SERIES';
    title: string;
    liked?: boolean | null;
    rating?: number | null;
  }) => ({
    userId: 'u1',
    contentId: overrides.contentId,
    isWatched: true,
    watchedAddedAt: new Date('2026-02-01'),
    inWishlist: false,
    wishlistAddedAt: null,
    isFavorite: false,
    favoriteAddedAt: null,
    liked: overrides.liked ?? true,
    rating: overrides.rating ?? null,
    ratedAt: null,
    note: null,
    createdAt: new Date('2026-02-01'),
    updatedAt: new Date('2026-02-01'),
    content: {
      id: overrides.contentId,
      type: overrides.type,
      tmdbId: overrides.contentId * 10,
      originalTitle: overrides.title,
      overview: 'Sinopse',
      posterPath: '/p.jpg',
      backdropPath: null,
      releaseYear: 2024,
      releaseDate: new Date('2024-05-10'),
      status: 'RELEASED',
      runtimeMinutes: 120,
      tmdbRating: 7.5,
      tmdbVoteCount: 100,
      tmdbPopularity: 50,
      imdbRating: 7.8,
      effectiveBrAge: 14,
      translations: [{ language: 'pt-BR', title: overrides.title, overview: 'Sinopse', tagline: null }],
      genres: [],
    },
  });

  it('repassa q e liked para o filtro Prisma, aplica minRating e retorna counts { all, movie, series }', async () => {
    const findManySpy = jest.fn().mockResolvedValue([
      makeRow({ contentId: 1, type: 'MOVIE', title: 'Matrix', liked: true, rating: 5 }),
      makeRow({ contentId: 2, type: 'SERIES', title: 'Matrix Series', liked: true, rating: 4 }),
      makeRow({ contentId: 3, type: 'MOVIE', title: 'Matrix Low', liked: true, rating: 2 }),
    ]);

    const prismaMock = {
      userContent: { findMany: findManySpy },
      watchSession: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const service = new LibraryService(prismaMock);
    const result = await service.listLibrary('u1', {
      tab: 'WATCHED',
      type: 'MOVIE',
      sort: 'addedAt',
      order: 'desc',
      page: 1,
      limit: 20,
      q: 'Matrix',
      liked: true,
      minRating: 4,
      providerIds: undefined,
    });

    expect(findManySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'u1',
          isWatched: true,
          liked: true,
          content: expect.objectContaining({
            OR: [
              { originalTitle: { contains: 'Matrix', mode: 'insensitive' } },
              { translations: { some: { title: { contains: 'Matrix', mode: 'insensitive' } } } },
            ],
          }),
        }),
      }),
    );

    expect(result.counts).toEqual({ all: 2, movie: 1, series: 1 });
    expect(result.total).toBe(1);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].id).toBe(1);
  });
});

describe('LibraryService.updateSession', () => {
  it('NÃO marca UserContent.isWatched=true ao finalizar sessão de SERIES', async () => {
    const upsertSpy = jest.fn();
    const prismaMock = {
      watchSession: {
        findFirst: jest.fn().mockResolvedValue({
          id: 's1',
          userId: 'u1',
          contentId: 500,
          status: 'OPEN',
          startedAt: new Date('2026-01-01T20:00:00Z'),
          endedAt: null,
          watchedAt: new Date('2026-01-01T20:00:00Z'),
          hasTime: true,
          rating: null,
          note: null,
        }),
      },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          watchSession: {
            update: jest.fn().mockResolvedValue({
              id: 's1',
              contentId: 500,
              status: 'FINISHED',
              watchedAt: new Date('2026-01-01T20:00:00Z'),
              hasTime: true,
              rating: null,
              note: null,
            }),
            findMany: jest.fn().mockResolvedValue([]),
          },
          content: {
            findUnique: jest.fn().mockResolvedValue({ type: 'SERIES' }),
          },
          userContent: {
            findUnique: jest.fn().mockResolvedValue({ rating: null }),
            upsert: upsertSpy,
          },
          activity: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        }),
      ),
    } as unknown as PrismaService;

    const service = new LibraryService(prismaMock);
    await service.updateSession('u1', 's1', { status: 'FINISHED' });

    expect(upsertSpy).not.toHaveBeenCalled();
  });

  it('marca UserContent.isWatched=true ao finalizar sessão de MOVIE', async () => {
    const upsertSpy = jest.fn().mockResolvedValue({});
    const prismaMock = {
      watchSession: {
        findFirst: jest.fn().mockResolvedValue({
          id: 's2',
          userId: 'u1',
          contentId: 501,
          status: 'OPEN',
          startedAt: new Date('2026-01-01T20:00:00Z'),
          endedAt: null,
          watchedAt: new Date('2026-01-01T20:00:00Z'),
          hasTime: true,
          rating: 5,
          note: null,
        }),
      },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          watchSession: {
            update: jest.fn().mockResolvedValue({
              id: 's2',
              contentId: 501,
              status: 'FINISHED',
              watchedAt: new Date('2026-01-01T20:00:00Z'),
              hasTime: true,
              rating: 5,
              note: null,
            }),
            findMany: jest.fn().mockResolvedValue([{ rating: 5 }]),
          },
          content: {
            findUnique: jest.fn().mockResolvedValue({ type: 'MOVIE' }),
          },
          userContent: {
            findUnique: jest.fn().mockResolvedValue(null),
            upsert: upsertSpy,
          },
          activity: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        }),
      ),
    } as unknown as PrismaService;

    const service = new LibraryService(prismaMock);
    await service.updateSession('u1', 's2', { status: 'FINISHED' });

    expect(upsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ isWatched: true, liked: true }),
      }),
    );
  });
});
