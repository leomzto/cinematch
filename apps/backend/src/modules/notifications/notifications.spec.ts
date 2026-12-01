import {
  isContentReleasedForAlert,
  isEpisodeAired,
  NotificationsService,
} from './notifications.service';

describe('Notifications (Module 11 - N6/S2)', () => {
  it('detects released titles and aired episodes deterministically by UTC date', () => {
    const ref = new Date('2026-11-29T12:00:00Z');
    expect(isContentReleasedForAlert('RELEASED', null, ref)).toBe(true);
    expect(isContentReleasedForAlert('PLANNED', new Date('2026-11-29T00:00:00Z'), ref)).toBe(true);
    expect(isContentReleasedForAlert('PLANNED', new Date('2026-12-01T00:00:00Z'), ref)).toBe(false);
    expect(isContentReleasedForAlert('IN_PRODUCTION', null, ref)).toBe(false);

    expect(isEpisodeAired(new Date('2026-11-28T00:00:00Z'), ref)).toBe(true);
    expect(isEpisodeAired(new Date('2026-11-30T00:00:00Z'), ref)).toBe(false);
    expect(isEpisodeAired(null, ref)).toBe(false);
  });

  it('evaluates UserReleaseAlert independently of global preference (N6) and respects dedupeKey idempotency', async () => {
    const createManyMock = jest.fn().mockResolvedValue({ count: 1 });
    const mockPrisma = {
      userSettings: { findUnique: jest.fn().mockResolvedValue({ languageContent: 'pt-BR' }) },
      notificationPreference: {
        findMany: jest.fn().mockResolvedValue([
          { category: 'UPCOMING_RELEASE', enabled: false },
          { category: 'NEW_EPISODE', enabled: false },
        ]),
      },
      userReleaseAlert: {
        findMany: jest.fn().mockResolvedValue([
          {
            userId: 'u1',
            contentId: 500,
            content: {
              id: 500,
              status: 'RELEASED',
              releaseDate: new Date('2026-11-20T00:00:00Z'),
              originalTitle: 'Duna 3',
              translations: [{ language: 'pt-BR', title: 'Duna: Parte Três', overview: null }],
            },
          },
        ]),
      },
      userContent: { findMany: jest.fn().mockResolvedValue([]) },
      userSeries: { findMany: jest.fn().mockResolvedValue([]) },
      notification: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([
            {
              id: 'n1',
              category: 'UPCOMING_RELEASE',
              title: 'Lançamento disponível: Duna: Parte Três',
              body: 'Duna: Parte Três já está disponível/lançado.',
              contentId: 500,
              link: '/titulo/500',
              dedupeKey: 'release:500',
              readAt: null,
              createdAt: new Date('2026-11-29T12:00:00Z'),
            },
          ]),
        createMany: createManyMock,
      },
    };

    const service = new NotificationsService(mockPrisma as never);
    const result = await service.evaluateNotifications('u1');

    expect(result.createdCount).toBe(1);
    expect(createManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        skipDuplicates: true,
        data: [
          expect.objectContaining({
            userId: 'u1',
            category: 'UPCOMING_RELEASE',
            contentId: 500,
            dedupeKey: 'release:500',
          }),
        ],
      }),
    );
  });
});
