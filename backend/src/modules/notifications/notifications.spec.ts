import { ConflictException } from '@nestjs/common';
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

  it('evaluates UserReleaseAlert independently of global preference (N6), dispatches release email and isolates email errors', async () => {
    const createManyMock = jest.fn().mockResolvedValue({ count: 1 });
    const mockPrisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'u1',
          email: 'u1@cinematch.dev',
          displayName: 'Usuário',
          emailUnsubscribeToken: 'unsub-1',
          emailNotificationsEnabled: true,
        }),
      },
      userSettings: { findUnique: jest.fn().mockResolvedValue({ languageContent: 'pt-BR' }) },
      notificationPreference: {
        findMany: jest.fn().mockResolvedValue([
          { category: 'UPCOMING_RELEASE', enabled: false, frequency: 'OFF' },
          { category: 'NEW_EPISODE', enabled: true, frequency: 'OFF' },
        ]),
      },
      userReleaseAlert: {
        findMany: jest.fn().mockResolvedValue([
          {
            userId: 'u1',
            contentId: 500,
            content: {
              id: 500,
              type: 'MOVIE',
              tmdbId: 99500,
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
              link: '/conteudo/500',
              dedupeKey: 'release:500',
              readAt: null,
              createdAt: new Date('2026-11-29T12:00:00Z'),
            },
          ]),
        createMany: createManyMock,
      },
    };

    const mailMock = {
      sendReleaseAlertEmail: jest.fn().mockRejectedValue(new Error('Resend unavailable')),
    };

    const service = new NotificationsService(mockPrisma as never, mailMock as never);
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
    expect(mailMock.sendReleaseAlertEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        email: 'u1@cinematch.dev',
        title: 'Duna: Parte Três',
        contentType: 'MOVIE',
        contentId: 500,
        dedupeKey: 'release-email:u1:release:500',
      }),
    );
  });

  it('ignores global NEW_EPISODE notifications when frequency === OFF and respects email opt-out', async () => {
    const mockPrisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'u1',
          email: 'u1@cinematch.dev',
          emailNotificationsEnabled: false,
        }),
      },
      userSettings: { findUnique: jest.fn().mockResolvedValue({ languageContent: 'pt-BR' }) },
      notificationPreference: {
        findMany: jest.fn().mockResolvedValue([
          { category: 'NEW_EPISODE', enabled: true, frequency: 'OFF' },
          { category: 'UPCOMING_RELEASE', enabled: true, frequency: 'INSTANT' },
        ]),
      },
      userReleaseAlert: {
        findMany: jest.fn().mockResolvedValue([
          {
            userId: 'u1',
            contentId: 501,
            content: {
              id: 501,
              type: 'MOVIE',
              tmdbId: 99501,
              status: 'RELEASED',
              releaseDate: new Date('2026-11-20T00:00:00Z'),
              originalTitle: 'Filme X',
              translations: [],
            },
          },
        ]),
      },
      userContent: { findMany: jest.fn().mockResolvedValue([]) },
      userSeries: {
        findMany: jest.fn().mockResolvedValue([
          {
            seriesId: 600,
            notifyNewEpisodes: true,
            createdAt: new Date('2026-01-01T00:00:00Z'),
            series: {
              content: { tmdbId: 600, originalTitle: 'Série Y', translations: [] },
              seasons: [
                {
                  id: 1,
                  seasonNumber: 1,
                  episodes: [
                    {
                      id: 10,
                      episodeNumber: 1,
                      airDate: new Date('2026-11-01T00:00:00Z'),
                      userProgress: [],
                    },
                  ],
                },
              ],
            },
          },
        ]),
      },
      notification: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([
            {
              id: 'n2',
              category: 'UPCOMING_RELEASE',
              title: 'Lançamento disponível: Filme X',
              body: 'Filme X já está disponível/lançado.',
              contentId: 501,
              link: '/conteudo/501',
              dedupeKey: 'release:501',
              readAt: null,
              createdAt: new Date('2026-11-29T12:00:00Z'),
            },
          ]),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const mailMock = {
      sendReleaseAlertEmail: jest.fn(),
    };

    const service = new NotificationsService(mockPrisma as never, mailMock as never);
    const res = await service.evaluateNotifications('u1');

    // Only UPCOMING_RELEASE created, NOT NEW_EPISODE (because frequency === 'OFF')
    expect(res.createdCount).toBe(1);
    expect(mailMock.sendReleaseAlertEmail).not.toHaveBeenCalled();
  });

  it('prevents cross-user push device fcmToken hijack by throwing ConflictException', async () => {
    const mockPrisma = {
      pushDevice: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'dev-1',
          userId: 'victim-user-id',
        }),
        update: jest.fn(),
        create: jest.fn(),
      },
    };

    const service = new NotificationsService(mockPrisma as never);

    await expect(
      service.registerPushDevice('attacker-user-id', {
        fcmToken: 'fcm-token-12345678',
        platform: 'WEB',
      }),
    ).rejects.toThrow(ConflictException);

    expect(mockPrisma.pushDevice.update).not.toHaveBeenCalled();
    expect(mockPrisma.pushDevice.create).not.toHaveBeenCalled();
  });

  it('aplica high-watermark em NEW_EPISODE ignorando episódios exibidos antes de userSeries.createdAt', async () => {
    const createManyMock = jest.fn().mockResolvedValue({ count: 1 });
    const mockPrisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'u1',
          email: 'u1@cinematch.dev',
          emailNotificationsEnabled: false,
        }),
      },
      userSettings: { findUnique: jest.fn().mockResolvedValue({ languageContent: 'pt-BR' }) },
      notificationPreference: {
        findMany: jest.fn().mockResolvedValue([
          { category: 'NEW_EPISODE', enabled: true, frequency: 'INSTANT' },
        ]),
      },
      userReleaseAlert: { findMany: jest.fn().mockResolvedValue([]) },
      userContent: { findMany: jest.fn().mockResolvedValue([]) },
      userEpisodeProgress: { findMany: jest.fn().mockResolvedValue([]) },
      userSeries: {
        findMany: jest.fn().mockResolvedValue([
          {
            seriesId: 700,
            notifyNewEpisodes: true,
            createdAt: new Date('2026-06-01T00:00:00Z'),
            series: {
              content: { tmdbId: 700, originalTitle: 'Série Longa', translations: [] },
              seasons: [
                {
                  id: 70,
                  seasonNumber: 1,
                  airDate: new Date('2020-01-01T00:00:00Z'),
                  episodes: [
                    {
                      id: 7001,
                      episodeNumber: 1,
                      name: 'Piloto Antigo',
                      airDate: new Date('2020-01-01T00:00:00Z'),
                    },
                    {
                      id: 7002,
                      episodeNumber: 2,
                      name: 'Episódio Novo',
                      airDate: new Date('2026-06-15T00:00:00Z'),
                    },
                  ],
                },
              ],
            },
          },
        ]),
      },
      notification: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([
            {
              id: 'n-ep-new',
              category: 'NEW_EPISODE',
              title: 'Novo episódio: Série Longa (T01E02)',
              body: 'Série Longa — T01E02: Episódio Novo',
              contentId: 700,
              link: '/conteudo/700',
              dedupeKey: 'episode:7002',
              readAt: null,
              createdAt: new Date('2026-06-16T00:00:00Z'),
            },
          ]),
        createMany: createManyMock,
      },
    };

    const service = new NotificationsService(mockPrisma as never);
    const res = await service.evaluateNotifications('u1');

    expect(res.createdCount).toBe(1);
    expect(createManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({
            category: 'NEW_EPISODE',
            dedupeKey: 'episode:7002',
          }),
        ],
      }),
    );
  });

  it('soft-deletes notifications and filters deletedAt: null in reads', async () => {
    const updateMock = jest.fn().mockResolvedValue({ id: 'n-1' });
    const countMock = jest.fn().mockResolvedValue(0);
    const findManyMock = jest.fn().mockResolvedValue([]);
    const mockPrisma = {
      notification: {
        findFirst: jest.fn().mockResolvedValue({ id: 'n-1' }),
        update: updateMock,
        count: countMock,
        findMany: findManyMock,
      },
    };

    const service = new NotificationsService(mockPrisma as never);
    const delRes = await service.deleteNotification('u1', 'n-1');
    expect(delRes).toEqual({ ok: true, id: 'n-1' });
    expect(updateMock).toHaveBeenCalledWith({
      where: { id: 'n-1' },
      data: { deletedAt: expect.any(Date) },
    });

    await service.listNotifications('u1', { page: 1, limit: 20, unreadOnly: false });
    expect(countMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ deletedAt: null }) }),
    );
    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ deletedAt: null }) }),
    );
  });
});
