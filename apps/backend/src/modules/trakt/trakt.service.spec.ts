import { ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { RedisService } from '../../common/redis.service';
import type { AppEnv } from '../../config/env.schema';
import type { PrismaService } from '../../prisma/prisma.service';
import type { TmdbClient } from '../catalog/tmdb.client';
import { TraktClient } from './trakt.client';
import { TraktService } from './trakt.service';

describe('TraktService & TraktClient', () => {
  const makeConfig = (overrides: Record<string, string | undefined> = {}) =>
    ({
      get: jest.fn((key: string) => {
        if (key in overrides) return overrides[key];
        if (key === 'TRAKT_CLIENT_ID') return 'trakt-client-id-secret';
        if (key === 'APP_URL') return 'http://localhost:3000';
        return undefined;
      }),
    }) as unknown as ConfigService<AppEnv, true>;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('TraktClient trata falha de rede ou HTTP 429 graciosamente sem vazar client_id', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 429,
    } as Response);

    const client = new TraktClient(makeConfig());
    await expect(client.getTrending('movies', 5)).resolves.toBeNull();
    expect(client.isConfigured()).toBe(true);
    expect(client.isOAuthConfigured()).toBe(false);
  });

  it('reaproveita cache persistente em external_api_cache sem consultar Trakt novamente', async () => {
    const futureExpiry = new Date(Date.now() + 3600_000);
    const cachedItems = [
      {
        contentId: 77,
        type: 'MOVIE',
        tmdbId: 603,
        traktId: 481,
        traktSlug: 'the-matrix-1999',
        title: 'The Matrix',
        traktRating: 8.7,
        traktVotes: 50000,
        watchers: 320,
      },
    ];

    const prisma = {
      externalApiCache: {
        findUnique: jest.fn().mockResolvedValue({
          key: 'trakt:trending:MOVIE:12',
          provider: 'TRAKT',
          kind: 'TRENDING',
          payload: cachedItems,
          fetchedAt: new Date(),
          expiresAt: futureExpiry,
        }),
      },
    } as unknown as PrismaService;

    const redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
    } as unknown as RedisService;

    const client = new TraktClient(makeConfig());
    const spyTrending = jest.spyOn(client, 'getTrending');
    const tmdb = { isConfigured: jest.fn().mockReturnValue(false) } as unknown as TmdbClient;

    const service = new TraktService(prisma, redis, makeConfig(), client, tmdb);
    const result = await service.getTrending('MOVIE', 12);

    expect(spyTrending).not.toHaveBeenCalled();
    expect(result).toHaveLength(1);
    expect(result[0].contentId).toBe(77);
    expect(redis.setJson).toHaveBeenCalledTimes(1);
  });

  it('correlaciona título Trakt ao registro canônico existente sem duplicar no catálogo', async () => {
    const prisma = {
      externalApiCache: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
      content: {
        findUnique: jest.fn().mockResolvedValue({ id: 99 }),
        update: jest.fn().mockResolvedValue({ id: 99 }),
      },
    } as unknown as PrismaService;

    const redis = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
    } as unknown as RedisService;

    const client = new TraktClient(makeConfig());
    jest.spyOn(client, 'getPopular').mockResolvedValue([
      {
        title: 'Inception',
        rating: 8.8123,
        votes: 72000,
        ids: { trakt: 16662, slug: 'inception-2010', imdb: 'tt1375666', tmdb: 27205 },
      },
    ]);

    const tmdb = { isConfigured: jest.fn().mockReturnValue(true) } as unknown as TmdbClient;
    const syncSpy = jest.fn();
    const catalogMock = { syncFromTmdb: syncSpy };

    const service = new TraktService(
      prisma,
      redis,
      makeConfig(),
      client,
      tmdb,
      catalogMock as never,
    );
    const items = await service.getPopular('MOVIE', 10);

    expect(syncSpy).not.toHaveBeenCalled();
    expect(items[0]).toMatchObject({
      contentId: 99,
      traktId: 16662,
      traktRating: 8.81,
    });
  });

  it('bloqueia OAuth Trakt com mensagem clara quando TRAKT_CLIENT_SECRET está ausente', async () => {
    const prisma = {} as unknown as PrismaService;
    const redis = {} as unknown as RedisService;
    const client = new TraktClient(makeConfig({ TRAKT_CLIENT_SECRET: undefined }));
    const tmdb = { isConfigured: jest.fn().mockReturnValue(false) } as unknown as TmdbClient;

    const service = new TraktService(prisma, redis, makeConfig(), client, tmdb);
    await expect(service.createOAuthAuthorizeUrl('user-1')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
