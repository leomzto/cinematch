import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../../../prisma/prisma.service';
import { CinestreamService } from '../cinestream.service';
import { ProviderManagerService } from '../provider-manager.service';

describe('CinestreamService Playback Progress Sync', () => {
  it('lista progresso ordenado por updatedAt desc e deduplica continueWatching por contentId', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 'p1',
        userId: 'user-1',
        contentId: 2522,
        mediaType: 'SERIES',
        title: 'The Pitt',
        posterPath: null,
        backdropPath: '/the-pitt.jpg',
        seasonNumber: 2,
        episodeNumber: 2,
        positionSeconds: 120,
        durationSeconds: 3100,
        completed: false,
        updatedAt: new Date('2026-12-07T02:35:00.000Z'),
      },
      {
        id: 'p2',
        userId: 'user-1',
        contentId: 2466,
        mediaType: 'MOVIE',
        title: 'Mayday',
        posterPath: '/mayday-p.jpg',
        backdropPath: '/mayday.jpg',
        seasonNumber: 0,
        episodeNumber: 0,
        positionSeconds: 480,
        durationSeconds: 6000,
        completed: false,
        updatedAt: new Date('2026-12-07T02:30:00.000Z'),
      },
      {
        id: 'p3',
        userId: 'user-1',
        contentId: 2522,
        mediaType: 'SERIES',
        title: 'The Pitt',
        posterPath: null,
        backdropPath: '/the-pitt.jpg',
        seasonNumber: 2,
        episodeNumber: 1,
        positionSeconds: 1800,
        durationSeconds: 3000,
        completed: false,
        updatedAt: new Date('2026-12-07T02:20:00.000Z'),
      },
    ]);

    const prismaMock = {
      cineStreamPlaybackProgress: {
        findMany,
      },
    } as unknown as PrismaService;

    const service = new CinestreamService(prismaMock, new ProviderManagerService());
    const result = await service.listPlaybackProgress('user-1');

    expect(findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      orderBy: [{ updatedAt: 'desc' }, { contentId: 'desc' }, { id: 'desc' }],
      take: 80,
    });
    expect(result.items).toHaveLength(3);
    expect(result.continueWatching).toHaveLength(2);
    expect(result.continueWatching[0]).toMatchObject({
      contentId: 2522,
      type: 'SERIES',
      seasonNumber: 2,
      episodeNumber: 2,
    });
    expect(result.continueWatching[1]).toMatchObject({
      contentId: 2466,
      type: 'MOVIE',
    });
    expect(result.continueWatching[1].seasonNumber).toBeUndefined();
    expect(result.continueWatching[1].episodeNumber).toBeUndefined();
  });

  it('normaliza season/episode para 0 em filmes ao fazer upsert', async () => {
    const upsert = jest.fn().mockResolvedValue({
      id: 'p1',
      userId: 'user-1',
      contentId: 2466,
      mediaType: 'MOVIE',
      title: 'Mayday',
      posterPath: null,
      backdropPath: '/mayday.jpg',
      seasonNumber: 0,
      episodeNumber: 0,
      positionSeconds: 480,
      durationSeconds: 6000,
      completed: false,
      updatedAt: new Date('2026-12-07T02:40:00.000Z'),
    });

    const prismaMock = {
      content: {
        findUnique: jest.fn().mockResolvedValue({ id: 2466 }),
      },
      cineStreamPlaybackProgress: {
        upsert,
      },
    } as unknown as PrismaService;

    const service = new CinestreamService(prismaMock, new ProviderManagerService());
    const result = await service.upsertPlaybackProgress('user-1', {
      contentId: 2466,
      type: 'MOVIE',
      title: 'Mayday',
      posterPath: null,
      backdropPath: '/mayday.jpg',
      seasonNumber: 3,
      episodeNumber: 4,
      positionSeconds: 480,
      durationSeconds: 6000,
      completed: false,
    });

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId_contentId_seasonNumber_episodeNumber: {
            userId: 'user-1',
            contentId: 2466,
            seasonNumber: 0,
            episodeNumber: 0,
          },
        },
        create: expect.objectContaining({
          seasonNumber: 0,
          episodeNumber: 0,
        }),
      }),
    );
    expect(result.item.seasonNumber).toBeUndefined();
    expect(result.item.episodeNumber).toBeUndefined();
  });

  it('lança NotFoundException quando contentId não existe', async () => {
    const prismaMock = {
      content: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;

    const service = new CinestreamService(prismaMock, new ProviderManagerService());
    await expect(
      service.upsertPlaybackProgress('user-1', {
        contentId: 999999,
        type: 'MOVIE',
        title: 'Inexistente',
        seasonNumber: 0,
        episodeNumber: 0,
        positionSeconds: 10,
        durationSeconds: 100,
        completed: false,
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('remove todos os registros de progresso do usuário para um contentId', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 2 });
    const prismaMock = {
      cineStreamPlaybackProgress: {
        updateMany,
      },
    } as unknown as PrismaService;

    const service = new CinestreamService(prismaMock, new ProviderManagerService());
    const result = await service.deletePlaybackProgress('user-1', 2522);

    expect(updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', contentId: 2522 },
      data: { dismissedAt: expect.any(Date) },
    });
    expect(result).toMatchObject({ removed: true, contentId: 2522 });
  });

  it('avança para 0% do próximo episódio e mantém WATCHING ao concluir episódio não-final de série', async () => {
    const upsertProgress = jest
      .fn()
      .mockResolvedValueOnce({
        id: 'p-ep1',
        userId: 'user-1',
        contentId: 2522,
        mediaType: 'SERIES',
        title: 'The Pitt',
        posterPath: '/p.jpg',
        backdropPath: '/b.jpg',
        seasonNumber: 1,
        episodeNumber: 1,
        positionSeconds: 2700,
        durationSeconds: 2700,
        completed: true,
        updatedAt: new Date('2026-12-15T12:00:00.000Z'),
      })
      .mockResolvedValueOnce({
        id: 'p-ep2',
        userId: 'user-1',
        contentId: 2522,
        mediaType: 'SERIES',
        title: 'The Pitt',
        posterPath: '/p.jpg',
        backdropPath: '/b.jpg',
        seasonNumber: 1,
        episodeNumber: 2,
        positionSeconds: 0,
        durationSeconds: 0,
        completed: false,
        updatedAt: new Date('2026-12-15T12:00:00.010Z'),
      });
    const upsertUserSeries = jest.fn().mockResolvedValue({});

    const prismaMock = {
      content: {
        findUnique: jest.fn().mockResolvedValue({ id: 2522 }),
      },
      season: {
        findMany: jest.fn().mockResolvedValue([
          {
            seasonNumber: 1,
            episodes: [
              { episodeNumber: 1, airDate: new Date('2025-01-01T00:00:00.000Z') },
              { episodeNumber: 2, airDate: new Date('2025-01-08T00:00:00.000Z') },
            ],
          },
        ]),
      },
      cineStreamPlaybackProgress: {
        upsert: upsertProgress,
      },
      userSeries: {
        upsert: upsertUserSeries,
      },
    } as unknown as PrismaService;

    const service = new CinestreamService(prismaMock, new ProviderManagerService());
    const result = await service.upsertPlaybackProgress('user-1', {
      contentId: 2522,
      type: 'SERIES',
      title: 'The Pitt',
      posterPath: '/p.jpg',
      backdropPath: '/b.jpg',
      seasonNumber: 1,
      episodeNumber: 1,
      positionSeconds: 2700,
      durationSeconds: 2700,
      completed: true,
    });

    expect(upsertProgress).toHaveBeenCalledTimes(2);
    expect(upsertUserSeries).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ status: 'WATCHING', completedAt: null }),
      }),
    );
    expect(result.item).toMatchObject({
      contentId: 2522,
      seasonNumber: 1,
      episodeNumber: 2,
      positionSeconds: 0,
      durationSeconds: 0,
      completed: false,
    });
  });

  it('marca série como COMPLETED ao concluir 100% do último episódio do catálogo', async () => {
    const upsertProgress = jest.fn().mockResolvedValue({
      id: 'p-ep2',
      userId: 'user-1',
      contentId: 2522,
      mediaType: 'SERIES',
      title: 'The Pitt',
      posterPath: '/p.jpg',
      backdropPath: '/b.jpg',
      seasonNumber: 1,
      episodeNumber: 2,
      positionSeconds: 2700,
      durationSeconds: 2700,
      completed: true,
      updatedAt: new Date('2026-12-15T12:00:00.000Z'),
    });
    const upsertUserSeries = jest.fn().mockResolvedValue({});
    const upsertUserContent = jest.fn().mockResolvedValue({});

    const prismaMock = {
      content: {
        findUnique: jest.fn().mockResolvedValue({ id: 2522 }),
      },
      season: {
        findMany: jest.fn().mockResolvedValue([
          {
            seasonNumber: 1,
            episodes: [
              { episodeNumber: 1, airDate: new Date('2025-01-01T00:00:00.000Z') },
              { episodeNumber: 2, airDate: new Date('2025-01-08T00:00:00.000Z') },
            ],
          },
        ]),
      },
      cineStreamPlaybackProgress: {
        upsert: upsertProgress,
      },
      userSeries: {
        upsert: upsertUserSeries,
      },
      userContent: {
        upsert: upsertUserContent,
      },
    } as unknown as PrismaService;

    const service = new CinestreamService(prismaMock, new ProviderManagerService());
    const result = await service.upsertPlaybackProgress('user-1', {
      contentId: 2522,
      type: 'SERIES',
      title: 'The Pitt',
      posterPath: '/p.jpg',
      backdropPath: '/b.jpg',
      seasonNumber: 1,
      episodeNumber: 2,
      positionSeconds: 2700,
      durationSeconds: 2700,
      completed: true,
    });

    expect(upsertProgress).toHaveBeenCalledTimes(1);
    expect(upsertUserSeries).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ status: 'COMPLETED' }),
      }),
    );
    expect(upsertUserContent).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ isWatched: true }),
      }),
    );
    expect(result.item).toMatchObject({
      contentId: 2522,
      seasonNumber: 1,
      episodeNumber: 2,
      completed: true,
    });
  });

  it('normaliza episódio não-final já concluído no banco para 0% do próximo episódio ao listar', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 'p1',
        userId: 'user-1',
        contentId: 2522,
        mediaType: 'SERIES',
        title: 'The Pitt',
        posterPath: '/p.jpg',
        backdropPath: '/b.jpg',
        seasonNumber: 1,
        episodeNumber: 1,
        positionSeconds: 2700,
        durationSeconds: 2700,
        completed: true,
        updatedAt: new Date('2026-12-15T12:00:00.000Z'),
      },
    ]);

    const prismaMock = {
      cineStreamPlaybackProgress: {
        findMany,
      },
      season: {
        findMany: jest.fn().mockResolvedValue([
          {
            seasonNumber: 1,
            episodes: [
              { episodeNumber: 1, airDate: new Date('2025-01-01T00:00:00.000Z') },
              { episodeNumber: 2, airDate: new Date('2025-01-08T00:00:00.000Z') },
            ],
          },
        ]),
      },
    } as unknown as PrismaService;

    const service = new CinestreamService(prismaMock, new ProviderManagerService());
    const result = await service.listPlaybackProgress('user-1');

    expect(result.continueWatching).toHaveLength(1);
    expect(result.continueWatching[0]).toMatchObject({
      contentId: 2522,
      seasonNumber: 1,
      episodeNumber: 2,
      positionSeconds: 0,
      durationSeconds: 0,
      completed: false,
    });
  });

  it('marca userEpisodeProgress de forma idempotente ao atingir >= 90% e avança para próximo episódio não assistido', async () => {
    const upsertProgress = jest
      .fn()
      .mockResolvedValueOnce({
        id: 'p-ep1',
        userId: 'user-1',
        contentId: 2522,
        mediaType: 'SERIES',
        title: 'The Pitt',
        posterPath: '/p.jpg',
        backdropPath: '/b.jpg',
        seasonNumber: 1,
        episodeNumber: 1,
        positionSeconds: 2450,
        durationSeconds: 2700,
        completed: true,
        updatedAt: new Date('2026-12-15T12:00:00.000Z'),
      })
      .mockResolvedValueOnce({
        id: 'p-ep2',
        userId: 'user-1',
        contentId: 2522,
        mediaType: 'SERIES',
        title: 'The Pitt',
        posterPath: '/p.jpg',
        backdropPath: '/b.jpg',
        seasonNumber: 1,
        episodeNumber: 2,
        positionSeconds: 0,
        durationSeconds: 0,
        completed: false,
        updatedAt: new Date('2026-12-15T12:00:00.010Z'),
      });
    const upsertEpisodeProgress = jest.fn().mockResolvedValue({});
    const upsertUserSeries = jest.fn().mockResolvedValue({});

    const prismaMock = {
      content: {
        findUnique: jest.fn().mockResolvedValue({ id: 2522 }),
      },
      episode: {
        findFirst: jest.fn().mockResolvedValue({ id: 101 }),
      },
      userEpisodeProgress: {
        upsert: upsertEpisodeProgress,
        findMany: jest.fn().mockResolvedValue([{ episodeId: 101 }]),
      },
      season: {
        findMany: jest.fn().mockResolvedValue([
          {
            seasonNumber: 1,
            episodes: [
              { id: 101, episodeNumber: 1, airDate: new Date('2025-01-01T00:00:00.000Z') },
              { id: 102, episodeNumber: 2, airDate: new Date('2025-01-08T00:00:00.000Z') },
            ],
          },
        ]),
      },
      cineStreamPlaybackProgress: {
        upsert: upsertProgress,
      },
      userSeries: {
        upsert: upsertUserSeries,
      },
    } as unknown as PrismaService;

    const service = new CinestreamService(prismaMock, new ProviderManagerService());
    const result = await service.upsertPlaybackProgress('user-1', {
      contentId: 2522,
      type: 'SERIES',
      title: 'The Pitt',
      posterPath: '/p.jpg',
      backdropPath: '/b.jpg',
      seasonNumber: 1,
      episodeNumber: 1,
      positionSeconds: 2450,
      durationSeconds: 2700,
      completed: false,
    });

    expect(upsertEpisodeProgress).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_episodeId: { userId: 'user-1', episodeId: 101 } },
        update: expect.objectContaining({ watched: true }),
      }),
    );
    expect(result.item).toMatchObject({
      contentId: 2522,
      seasonNumber: 1,
      episodeNumber: 2,
      completed: false,
    });
  });

  it('reconcilia listPlaybackProgress com UserSeries (WATCHING adiciona próximo ep/percentual e COMPLETED exclui)', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 'p-done',
        userId: 'user-1',
        contentId: 999,
        mediaType: 'SERIES',
        title: 'Série Concluída',
        posterPath: '/done.jpg',
        backdropPath: '/done-b.jpg',
        seasonNumber: 1,
        episodeNumber: 2,
        positionSeconds: 100,
        durationSeconds: 2000,
        completed: false,
        updatedAt: new Date('2026-12-15T11:00:00.000Z'),
      },
    ]);

    const prismaMock = {
      cineStreamPlaybackProgress: {
        findMany,
      },
      userSeries: {
        findMany: jest.fn().mockResolvedValue([
          {
            seriesId: 999,
            status: 'COMPLETED',
            lastInteractionAt: new Date('2026-12-15T12:00:00.000Z'),
            series: {
              content: { id: 999, originalTitle: 'Série Concluída', posterPath: '/done.jpg', backdropPath: '/done-b.jpg', translations: [] },
              seasons: [],
            },
          },
          {
            seriesId: 2522,
            status: 'WATCHING',
            lastInteractionAt: new Date('2026-12-15T13:00:00.000Z'),
            series: {
              content: { id: 2522, originalTitle: 'The Pitt', posterPath: '/p.jpg', backdropPath: '/b.jpg', translations: [{ language: 'pt-BR', title: 'The Pitt' }] },
              seasons: [
                {
                  seasonNumber: 1,
                  episodes: [
                    { id: 101, episodeNumber: 1, airDate: new Date('2025-01-01T00:00:00.000Z'), userProgress: [{ episodeId: 101 }] },
                    { id: 102, episodeNumber: 2, airDate: new Date('2025-01-08T00:00:00.000Z'), userProgress: [] },
                  ],
                },
              ],
            },
          },
        ]),
      },
    } as unknown as PrismaService;

    const service = new CinestreamService(prismaMock, new ProviderManagerService());
    const result = await service.listPlaybackProgress('user-1');

    expect(result.continueWatching).toHaveLength(1);
    expect(result.continueWatching[0]).toMatchObject({
      contentId: 2522,
      seasonNumber: 1,
      episodeNumber: 2,
      seriesCompletionPercent: 50,
      watchedEpisodesCount: 1,
      totalAiredEpisodes: 2,
      seriesStatus: 'WATCHING',
      completed: false,
    });
  });

  it('Sprint 1: conclusão de episódio (isFinished=true) faz upsert em userEpisodeProgress e cria watchSession+activity de forma idempotente (30m)', async () => {
    const upsertEpisodeProgress = jest.fn().mockResolvedValue({});
    const watchSessionCreate = jest.fn().mockResolvedValue({ id: 'ws-1' });
    const activityFindFirst = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'act-1' });
    const activityCreate = jest.fn().mockResolvedValue({ id: 'act-1' });
    const upsertProgress = jest.fn().mockResolvedValue({
      id: 'p-ep1',
      userId: 'user-1',
      contentId: 2522,
      mediaType: 'SERIES',
      title: 'The Pitt',
      posterPath: '/p.jpg',
      backdropPath: '/b.jpg',
      seasonNumber: 1,
      episodeNumber: 1,
      positionSeconds: 2600,
      durationSeconds: 2700,
      completed: true,
      updatedAt: new Date('2026-12-26T12:00:00.000Z'),
    });

    const prismaMock = {
      content: { findUnique: jest.fn().mockResolvedValue({ id: 2522 }) },
      episode: { findFirst: jest.fn().mockResolvedValue({ id: 101, name: 'Piloto' }) },
      season: { findMany: jest.fn().mockResolvedValue([]) },
      cineStreamPlaybackProgress: { upsert: upsertProgress },
      userEpisodeProgress: { upsert: upsertEpisodeProgress },
      watchSession: { create: watchSessionCreate },
      activity: { findFirst: activityFindFirst, create: activityCreate },
      userSeries: { upsert: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;

    const service = new CinestreamService(prismaMock, new ProviderManagerService());
    const payload = {
      contentId: 2522,
      type: 'SERIES' as const,
      title: 'The Pitt',
      seasonNumber: 1,
      episodeNumber: 1,
      positionSeconds: 2600,
      durationSeconds: 2700,
      completed: true,
      watchedAt: '2026-12-26T12:00:00.000Z',
      platform: 'Claquet TV+ (webOS)',
    };

    await service.upsertPlaybackProgress('user-1', payload);
    await service.upsertPlaybackProgress('user-1', payload);

    expect(upsertEpisodeProgress).toHaveBeenCalledTimes(2);
    expect(watchSessionCreate).toHaveBeenCalledTimes(1);
    expect(watchSessionCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          contentId: 2522,
          status: 'FINISHED',
          note: 'T01E01 — Piloto · Claquet TV+ (webOS)',
        }),
      }),
    );
    expect(activityCreate).toHaveBeenCalledTimes(1);
    expect(activityCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          type: 'EPISODE_WATCHED',
          episodeId: 101,
          sessionId: 'ws-1',
          note: 'T01E01 — Piloto · Claquet TV+ (webOS)',
          metadata: expect.objectContaining({
            platform: 'Claquet TV+ (webOS)',
            seasonNumber: 1,
            episodeNumber: 1,
            episodeCode: 'T01E01',
            episodeTitle: 'Piloto',
          }),
        }),
      }),
    );
  });

  it('ao concluir MOVIE (>=90% ou completed=true) cria WatchSession, Activity WATCHED (idempotente 30m) e marca UserContent.isWatched', async () => {
    const upsertProgress = jest.fn().mockResolvedValue({
      id: 'p-mov-1',
      userId: 'user-1',
      contentId: 2466,
      mediaType: 'MOVIE',
      title: 'Mayday',
      posterPath: '/mayday.jpg',
      backdropPath: null,
      seasonNumber: 0,
      episodeNumber: 0,
      positionSeconds: 5800,
      durationSeconds: 6000,
      completed: true,
      updatedAt: new Date('2026-12-26T15:00:00.000Z'),
    });
    const activityFindFirst = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'act-mov-1' });
    const watchSessionCreate = jest.fn().mockResolvedValue({ id: 'ws-mov-1' });
    const activityCreate = jest.fn().mockResolvedValue({ id: 'act-mov-1' });
    const userContentUpsert = jest.fn().mockResolvedValue({});

    const prismaMock = {
      content: { findUnique: jest.fn().mockResolvedValue({ id: 2466 }) },
      cineStreamPlaybackProgress: { upsert: upsertProgress },
      activity: { findFirst: activityFindFirst, create: activityCreate },
      watchSession: { create: watchSessionCreate },
      userContent: { upsert: userContentUpsert },
    } as unknown as PrismaService;

    const service = new CinestreamService(prismaMock, new ProviderManagerService());
    const payload = {
      contentId: 2466,
      type: 'MOVIE' as const,
      title: 'Mayday',
      seasonNumber: 0,
      episodeNumber: 0,
      positionSeconds: 5800,
      durationSeconds: 6000,
      completed: true,
      platform: 'Claquet TV+ (webOS)',
      watchedAt: '2026-12-26T15:00:00.000Z',
    };

    await service.upsertPlaybackProgress('user-1', payload);
    await service.upsertPlaybackProgress('user-1', payload);

    expect(watchSessionCreate).toHaveBeenCalledTimes(1);
    expect(watchSessionCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          contentId: 2466,
          status: 'FINISHED',
          hasTime: true,
          note: 'Claquet TV+ (webOS)',
        }),
      }),
    );
    expect(activityCreate).toHaveBeenCalledTimes(1);
    expect(activityCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          type: 'MOVIE_WATCHED',
          contentId: 2466,
          sessionId: 'ws-mov-1',
          metadata: expect.objectContaining({
            platform: 'Claquet TV+ (webOS)',
            source: 'cinestream',
          }),
        }),
      }),
    );
    expect(userContentUpsert).toHaveBeenCalledTimes(2);
    expect(userContentUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ isWatched: true }),
        update: expect.objectContaining({ isWatched: true }),
      }),
    );
  });

  it('guarda monotônica ignora ping atrasado (clientUpdatedAt < existing.updatedAt - 2000ms) sem regredir completed ou positionSeconds', async () => {
    const existingRow = {
      id: 'p-new',
      userId: 'user-1',
      contentId: 2466,
      mediaType: 'MOVIE',
      title: 'Mayday',
      posterPath: null,
      backdropPath: null,
      seasonNumber: 0,
      episodeNumber: 0,
      positionSeconds: 5900,
      durationSeconds: 6000,
      completed: true,
      updatedAt: new Date('2026-12-26T16:00:10.000Z'),
    };
    const upsertProgress = jest.fn();
    const prismaMock = {
      content: { findUnique: jest.fn().mockResolvedValue({ id: 2466 }) },
      cineStreamPlaybackProgress: {
        findUnique: jest.fn().mockResolvedValue(existingRow),
        upsert: upsertProgress,
      },
    } as unknown as PrismaService;

    const service = new CinestreamService(prismaMock, new ProviderManagerService());
    const staleClientMs = new Date('2026-12-26T16:00:00.000Z').getTime();
    const res = await service.upsertPlaybackProgress('user-1', {
      contentId: 2466,
      type: 'MOVIE',
      title: 'Mayday',
      seasonNumber: 0,
      episodeNumber: 0,
      positionSeconds: 1200,
      durationSeconds: 6000,
      completed: false,
      clientUpdatedAt: staleClientMs,
      deviceId: 'old-device',
    });

    expect(upsertProgress).not.toHaveBeenCalled();
    expect(res.item.completed).toBe(true);
    expect(res.item.positionSeconds).toBe(5900);
  });
});
