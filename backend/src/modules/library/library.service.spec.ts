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
