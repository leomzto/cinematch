import { validateEnv } from './env.schema';

describe('validateEnv', () => {
  it('aplica defaults seguros em desenvolvimento', () => {
    const env = validateEnv({ NODE_ENV: 'development' });
    expect(env.PORT).toBe(3001);
    expect(env.CORS_ORIGIN).toBe('http://localhost:3000');
  });

  it('rejeita segredo JWT fraco ou placeholder em produção', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://cinematch.app',
        JWT_ACCESS_SECRET: 'change-me-in-dev-min-32-chars-access-key',
        JWT_REFRESH_SECRET: 'strong-production-refresh-secret-with-more-than-32-chars',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('rejeita CORS_ORIGIN="*" em produção', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        CORS_ORIGIN: '*',
        JWT_ACCESS_SECRET: 'strong-production-access-secret-with-more-than-32-chars',
        JWT_REFRESH_SECRET: 'strong-production-refresh-secret-with-more-than-32-chars',
      }),
    ).toThrow(/CORS_ORIGIN/);
  });

  it('aceita configuração válida em produção', () => {
    const env = validateEnv({
      NODE_ENV: 'production',
      PORT: '4000',
      CORS_ORIGIN: 'https://cinematch.app',
      DATABASE_URL: 'postgresql://user:pass@db:5432/cinematch',
      REDIS_URL: 'redis://redis:6379',
      JWT_ACCESS_SECRET: 'prod-access-secret-key-with-more-than-32-characters',
      JWT_REFRESH_SECRET: 'prod-refresh-secret-key-with-more-than-32-characters',
    });
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('production');
  });
});
