import type { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../config/env.schema';
import { RedisService } from './redis.service';

describe('RedisService (fallback em memória)', () => {
  let service: RedisService;

  beforeEach(() => {
    const mockConfig = {
      get: jest.fn((key: string) => {
        if (key === 'REDIS_URL') return 'redis://127.0.0.1:63999';
        return undefined;
      }),
    } as unknown as ConfigService<AppEnv, true>;

    service = new RedisService(mockConfig);
  });

  afterEach(async () => {
    await service.onModuleDestroy();
  });

  it('usa fallback em memória com segurança quando Redis está indisponível', async () => {
    await service.set('chave:1', 'valor-1', 60);
    expect(await service.get('chave:1')).toBe('valor-1');
    expect(service.isRedisConnected()).toBe(false);

    await service.setJson('chave:json', { ok: true, count: 3 }, 60);
    expect(await service.getJson<{ ok: boolean; count: number }>('chave:json')).toEqual({
      ok: true,
      count: 3,
    });

    await service.del('chave:1');
    expect(await service.get('chave:1')).toBeNull();
  });

  it('expira entradas em memória após o TTL', async () => {
    await service.set('chave:ttl', 'expira', 1);
    jest.spyOn(Date, 'now').mockReturnValueOnce(Date.now() + 2000);
    expect(await service.get('chave:ttl')).toBeNull();
    jest.restoreAllMocks();
  });
});
