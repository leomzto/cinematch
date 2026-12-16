import type { PrismaService } from '../../prisma/prisma.service';
import type { RedisService } from '../../common/redis.service';
import type { WatchmodeClient } from './watchmode.client';
import { WatchmodeService } from './watchmode.service';

describe('WatchmodeService (cache de 7 dias, fallback regional e links diretos)', () => {
  it('reaproveita cache persistente de fontes (< 7 dias) sem chamar a Watchmode API', async () => {
    const freshDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const prisma = {
      watchmodeCache: {
        findUnique: jest.fn().mockResolvedValue({
          key: 'sources:BR',
          kind: 'SOURCES',
          payload: [],
          updatedAt: freshDate,
        }),
      },
      streamingProvider: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 203,
            name: 'Netflix',
            logoPath: 'https://cdn.watchmode.com/provider_logos/netflix_100px.png',
            sourceType: 'sub',
            regions: ['BR'],
            isWatchmode: true,
          },
          {
            id: 349,
            name: 'AppleTV',
            logoPath: 'https://cdn.watchmode.com/provider_logos/appletv_100px.png',
            sourceType: 'purchase',
            regions: ['BR'],
            isWatchmode: true,
          },
        ]),
      },
    } as unknown as PrismaService;

    const redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
    } as unknown as RedisService;

    const client = {
      isConfigured: jest.fn().mockReturnValue(true),
      getSources: jest.fn(),
    } as unknown as WatchmodeClient;

    const service = new WatchmodeService(prisma, redis, client);
    const sources = await service.getOfficialSources();

    expect(client.getSources).not.toHaveBeenCalled();
    expect(sources).toHaveLength(2);
    expect(sources[0]).toMatchObject({
      id: 203,
      name: 'Netflix',
      sourceType: 'sub',
      logoPath: 'https://cdn.watchmode.com/provider_logos/netflix_100px.png',
    });
    expect(redis.setJson).toHaveBeenCalledTimes(1);
  });

  it('reaproveita disponibilidade em cache (< 7 dias) sem consultar Watchmode novamente', async () => {
    const recent = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const prisma = {
      content: {
        findUnique: jest.fn().mockResolvedValue({
          id: 42,
          type: 'MOVIE',
          tmdbId: 603,
          imdbId: 'tt0133093',
          watchmodeId: 1406847,
          watchmodeCheckedAt: recent,
        }),
      },
      contentAvailability: {
        findMany: jest.fn().mockResolvedValue([
          {
            providerId: 448,
            country: 'BR',
            kind: 'SUBSCRIPTION',
            webUrl: 'https://globoplay.globo.com/matrix/t/9w8yvNHHrZ/',
            format: 'HD',
            price: null,
            checkedAt: recent,
            provider: {
              name: 'Globoplay',
              logoPath: 'https://cdn.watchmode.com/provider_logos/globoplay_100px.png',
            },
          },
        ]),
      },
    } as unknown as PrismaService;

    const redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn(),
    } as unknown as RedisService;

    const client = {
      isConfigured: jest.fn().mockReturnValue(true),
      searchTitleByExternalId: jest.fn(),
      getTitleSources: jest.fn(),
    } as unknown as WatchmodeClient;

    const service = new WatchmodeService(prisma, redis, client);
    const res = await service.getTitleAvailability(42);

    expect(client.searchTitleByExternalId).not.toHaveBeenCalled();
    expect(client.getTitleSources).not.toHaveBeenCalled();
    expect(res.items[0]).toMatchObject({
      providerId: 448,
      providerName: 'Globoplay',
      kind: 'SUBSCRIPTION',
      webUrl: 'https://globoplay.globo.com/matrix/t/9w8yvNHHrZ/',
    });
  });

  it('busca, deduplica HD/4K preservando web_url e salva cache Watchmode quando expirado', async () => {
    const tx = {
      contentAvailability: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        upsert: jest.fn().mockResolvedValue({}),
      },
      streamingProvider: {
        upsert: jest.fn().mockResolvedValue({}),
      },
      content: {
        update: jest.fn().mockResolvedValue({}),
      },
    };

    const prisma = {
      watchmodeCache: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
      streamingProvider: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 203,
            name: 'Netflix',
            logoPath: 'https://cdn.watchmode.com/provider_logos/netflix_100px.png',
            sourceType: 'sub',
            regions: ['BR'],
          },
        ]),
      },
      $transaction: jest.fn(async (cb: (clientTx: typeof tx) => Promise<void>) => cb(tx)),
    } as unknown as PrismaService;

    const redis = {
      getJson: jest.fn().mockResolvedValue([
        {
          id: 203,
          name: 'Netflix',
          logoPath: 'https://cdn.watchmode.com/provider_logos/netflix_100px.png',
          sourceType: 'sub',
          regions: ['BR'],
        },
      ]),
      setJson: jest.fn(),
    } as unknown as RedisService;

    const client = {
      isConfigured: jest.fn().mockReturnValue(true),
      searchTitleByExternalId: jest.fn().mockResolvedValue(1406847),
      getTitleSources: jest.fn().mockResolvedValue([
        {
          source_id: 203,
          name: 'Netflix',
          type: 'sub',
          region: 'BR',
          web_url: 'https://www.netflix.com/watch/20557937',
          format: 'SD',
          price: null,
        },
        {
          source_id: 203,
          name: 'Netflix',
          type: 'sub',
          region: 'BR',
          web_url: 'https://www.netflix.com/watch/20557937',
          format: '4K',
          price: null,
        },
      ]),
    } as unknown as WatchmodeClient;

    const service = new WatchmodeService(prisma, redis, client);
    await service.ensureTitleAvailability({
      id: 10,
      type: 'MOVIE',
      tmdbId: 603,
      imdbId: 'tt0133093',
      watchmodeId: null,
      watchmodeCheckedAt: null,
    });

    expect(client.searchTitleByExternalId).toHaveBeenCalledWith({
      type: 'MOVIE',
      tmdbId: 603,
      imdbId: 'tt0133093',
    });
    expect(tx.contentAvailability.upsert).toHaveBeenCalledTimes(1);
    expect(tx.contentAvailability.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          providerId: 203,
          kind: 'SUBSCRIPTION',
          format: '4K',
          webUrl: 'https://www.netflix.com/watch/20557937',
        }),
      }),
    );
    expect(tx.content.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ watchmodeId: 1406847 }),
      }),
    );
  });

  it('ordena streamings por fama (Netflix, Prime Video, HBO Max, Paramount+, AppleTV+, Disney+) antes de menos conhecidos e variantes', async () => {
    const freshDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const prisma = {
      watchmodeCache: {
        findUnique: jest.fn().mockResolvedValue({
          key: 'sources:BR',
          kind: 'SOURCES',
          payload: [],
          updatedAt: freshDate,
        }),
      },
      streamingProvider: {
        findMany: jest.fn().mockResolvedValue([
          { id: 490, name: 'HBO Max (Via Amazon Prime)', logoPath: '/v1.png', sourceType: 'sub', regions: ['BR'], isWatchmode: true },
          { id: 349, name: 'AppleTV', logoPath: '/atv.png', sourceType: 'purchase', regions: ['BR'], isWatchmode: true },
          { id: 372, name: 'Disney+', logoPath: '/d.png', sourceType: 'sub', regions: ['BR'], isWatchmode: true },
          { id: 421, name: 'Curiosity Stream', logoPath: '/cs.png', sourceType: 'sub', regions: ['BR'], isWatchmode: true },
          { id: 371, name: 'AppleTV+', logoPath: '/atvp.png', sourceType: 'sub', regions: ['BR'], isWatchmode: true },
          { id: 444, name: 'Paramount+', logoPath: '/p.png', sourceType: 'sub', regions: ['BR'], isWatchmode: true },
          { id: 387, name: 'HBO Max', logoPath: '/hbo.png', sourceType: 'sub', regions: ['BR'], isWatchmode: true },
          { id: 26, name: 'Prime Video', logoPath: '/pv.png', sourceType: 'sub', regions: ['BR'], isWatchmode: true },
          { id: 203, name: 'Netflix', logoPath: '/nf.png', sourceType: 'sub', regions: ['BR'], isWatchmode: true },
          { id: 454, name: 'HBO MAX Free', logoPath: '/hbof.png', sourceType: 'free', regions: ['BR'], isWatchmode: true },
        ]),
      },
    } as unknown as PrismaService;

    const redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
    } as unknown as RedisService;

    const client = {
      isConfigured: jest.fn().mockReturnValue(true),
      getSources: jest.fn(),
    } as unknown as WatchmodeClient;

    const service = new WatchmodeService(prisma, redis, client);
    const sources = await service.getOfficialSources();

    expect(sources.map((s) => s.name)).toEqual([
      'Netflix',
      'Prime Video',
      'HBO Max',
      'Paramount+',
      'AppleTV+',
      'Disney+',
      'Curiosity Stream',
      'HBO Max (Via Amazon Prime)',
      'HBO MAX Free',
      'AppleTV',
    ]);
  });
});
