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
      orderBy: { updatedAt: 'desc' },
      take: 50,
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
    const deleteMany = jest.fn().mockResolvedValue({ count: 2 });
    const prismaMock = {
      cineStreamPlaybackProgress: {
        deleteMany,
      },
    } as unknown as PrismaService;

    const service = new CinestreamService(prismaMock, new ProviderManagerService());
    const result = await service.deletePlaybackProgress('user-1', 2522);

    expect(deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', contentId: 2522 },
    });
    expect(result).toEqual({ removed: true, contentId: 2522 });
  });
});
