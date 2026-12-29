import { deriveClerkIssuerFromPublishableKey, validateEnv } from './env.schema';

describe('validateEnv', () => {
  it('aplica defaults seguros em desenvolvimento', () => {
    const env = validateEnv({ NODE_ENV: 'development' });
    expect(env.PORT).toBe(3001);
    expect(env.CORS_ORIGIN).toBe('http://localhost:3000');
    expect(env.EMAIL_FROM).toBe('Claquet <onboarding@resend.dev>');
    expect(env.APP_URL).toBe('http://localhost:3000');
    expect(env.APP_BASE_URL).toBe('http://localhost:3000');
    expect(env.CLERK_AUTHORIZED_PARTIES).toContain('http://cinematch.localhost:3000');
    expect(env.CLERK_AUTHORIZED_PARTIES).toContain('http://localhost:3000');
  });

  it('deriva CLERK_ISSUER automaticamente a partir de NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', () => {
    const env = validateEnv({
      NODE_ENV: 'development',
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
        'pk_test_Y3V0ZS1maXJlZmx5LTYyNTQuY2xlcmsuYWNjb3VudHMuZGV2JA',
    });
    expect(env.CLERK_PUBLISHABLE_KEY).toBe(
      'pk_test_Y3V0ZS1maXJlZmx5LTYyNTQuY2xlcmsuYWNjb3VudHMuZGV2JA',
    );
    expect(env.CLERK_ISSUER).toBe('https://cute-firefly-6254.clerk.accounts.dev');
  });

  it('rejeita chaves Clerk com prefixo inválido', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'development',
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'invalid_pk',
      }),
    ).toThrow(/Publishable key/);

    expect(() =>
      validateEnv({
        NODE_ENV: 'development',
        CLERK_SECRET_KEY: 'invalid_sk',
      }),
    ).toThrow(/CLERK_SECRET_KEY/);

    expect(() =>
      validateEnv({
        NODE_ENV: 'development',
        CLERK_WEBHOOK_SIGNING_SECRET: 'invalid_whsec',
      }),
    ).toThrow(/CLERK_WEBHOOK_SIGNING_SECRET/);
  });

  it('valida deriveClerkIssuerFromPublishableKey em caso inválido', () => {
    expect(deriveClerkIssuerFromPublishableKey('not-a-key')).toBeUndefined();
  });

  it('exige CLERK_SECRET_KEY, TV_SESSION_SECRET e valida RESEND_API_KEY e CORS_ORIGIN="*" em produção', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://cinematch.app',
      }),
    ).toThrow(/CLERK_SECRET_KEY/);

    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        CORS_ORIGIN: '*',
        DATABASE_URL: 'postgresql://user:pass@db:5432/prod',
        CLERK_SECRET_KEY: 'sk_live_example_123',
        TV_SESSION_SECRET: 'super-secret-tv-key-12345',
      }),
    ).toThrow(/CORS_ORIGIN/);

    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://cinematch.app',
        DATABASE_URL: 'postgresql://user:pass@db:5432/prod',
        CLERK_SECRET_KEY: 'sk_live_example_123',
        TV_SESSION_SECRET: 'super-secret-tv-key-12345',
        RESEND_API_KEY: 'invalid_resend_key',
      }),
    ).toThrow(/RESEND_API_KEY/);

    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://cinematch.app',
        DATABASE_URL: 'postgresql://user:pass@db:5432/prod',
        CLERK_SECRET_KEY: 'sk_live_example_123',
      }),
    ).toThrow(/TV_SESSION_SECRET/);
  });

  it('aceita configuração válida em produção mesmo sem RESEND_API_KEY ou REDIS_URL (boot seguro)', () => {
    const env = validateEnv({
      NODE_ENV: 'production',
      PORT: '4000',
      CORS_ORIGIN: 'https://cinematch.app',
      DATABASE_URL: 'postgresql://user:pass@db:5432/prod',
      REDIS_URL: '',
      TV_SESSION_SECRET: 'super-secret-tv-key-12345',
      CLERK_PUBLISHABLE_KEY: 'pk_live_Y3V0ZS1maXJlZmx5LTYyNTQuY2xlcmsuYWNjb3VudHMuZGV2JA',
      CLERK_SECRET_KEY: 'sk_live_example_123',
      CINESTREAM_ADDON_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef',
      RESEND_API_KEY: '',
    });
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('production');
    expect(env.REDIS_URL).toBeUndefined();
    expect(env.CLERK_ISSUER).toBe('https://cute-firefly-6254.clerk.accounts.dev');
    expect(env.RESEND_API_KEY).toBeUndefined();
  });

  it('valida variáveis TMDB, Trakt e Watchmode sem referência a OMDb', () => {
    const env = validateEnv({
      NODE_ENV: 'development',
      TMDB_API_KEY: 'tmdb-key-test',
      TRAKT_CLIENT_ID: 'trakt-client-test',
      TRAKT_CLIENT_SECRET: '',
      WATCHMODE_API_KEY: 'watchmode-key-test',
    });
    expect(env.TMDB_API_KEY).toBe('tmdb-key-test');
    expect(env.TRAKT_CLIENT_ID).toBe('trakt-client-test');
    expect(env.TRAKT_CLIENT_SECRET).toBeUndefined();
    expect(env.WATCHMODE_API_KEY).toBe('watchmode-key-test');
    expect('OMDB_API_KEY' in env).toBe(false);
  });
});
