import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  POSTER_PLACEHOLDER_SVG,
  apiRequest,
  clearAccessTokenCache,
  getApiBaseUrl,
  getApiOrigin,
  getClientAccessToken,
  getSocketAccessToken,
  getTmdbPosterUrl,
  setAccessTokenProvider,
} from '../api';

function makeJwtWithExp(expSecondsFromNow: number): string {
  const header = btoa(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const payload = btoa(
    JSON.stringify({
      sub: 'user_clerk_1',
      exp: Math.floor(Date.now() / 1000) + expSecondsFromNow,
    }),
  )
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `${header}.${payload}.signature`;
}

describe('api client (Clerk Bearer token)', () => {
  beforeEach(() => {
    setAccessTokenProvider(null);
    clearAccessTokenCache();
    vi.restoreAllMocks();
  });

  it('constrói URL do TMDB ou retorna placeholder SVG quando posterPath é nulo', () => {
    expect(getTmdbPosterUrl('/abc.jpg', 'w500')).toBe('https://image.tmdb.org/t/p/w500/abc.jpg');
    expect(getTmdbPosterUrl('abc.jpg', 'w342')).toBe('https://image.tmdb.org/t/p/w342/abc.jpg');
    expect(getTmdbPosterUrl(null)).toBe(POSTER_PLACEHOLDER_SVG);
  });

  it('deduplifica chamadas simultâneas ao tokenProvider do Clerk, faz cache em memória e retorna null sem sessão', async () => {
    const jwt = makeJwtWithExp(600);
    const providerMock = vi.fn(async () => jwt);
    setAccessTokenProvider(providerMock);

    const [t1, t2, t3] = await Promise.all([
      getClientAccessToken(),
      getClientAccessToken(),
      getSocketAccessToken(),
    ]);

    expect(t1).toBe(jwt);
    expect(t2).toBe(jwt);
    expect(t3).toBe(jwt);
    expect(providerMock).toHaveBeenCalledTimes(1);

    // Chamada subsequente usa cache em memória
    const t4 = await getClientAccessToken();
    expect(t4).toBe(jwt);
    expect(providerMock).toHaveBeenCalledTimes(1);

    // Sem sessão ou sem provider retorna null silenciosamente
    setAccessTokenProvider(null);
    expect(await getClientAccessToken()).toBeNull();
  });

  it('injeta Bearer token e renova com forceRefresh uma única vez em 401 simultâneos', async () => {
    const expiredJwt = makeJwtWithExp(300);
    const freshJwt = makeJwtWithExp(600);
    let tokenCallCount = 0;

    setAccessTokenProvider(async () => {
      tokenCallCount += 1;
      return tokenCallCount === 1 ? expiredJwt : freshJwt;
    });

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const authHeader = new Headers(init?.headers).get('Authorization');
      if (authHeader === `Bearer ${expiredJwt}`) {
        return new Response(
          JSON.stringify({ statusCode: 401, error: 'Unauthorized', message: 'Token expirado' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(JSON.stringify({ ok: true, tokenUsed: authHeader }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    const [res1, res2] = await Promise.all([
      apiRequest<{ ok: boolean; tokenUsed: string }>('/settings'),
      apiRequest<{ ok: boolean; tokenUsed: string }>('/library'),
    ]);

    expect(res1.tokenUsed).toBe(`Bearer ${freshJwt}`);
    expect(res2.tokenUsed).toBe(`Bearer ${freshJwt}`);
    expect(tokenCallCount).toBe(2);
  });

  it('lança ApiError com statusCode e mensagem estruturada do backend', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            statusCode: 400,
            error: 'Bad Request',
            message: ['Parâmetro inválido', 'Campo obrigatório'],
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await expect(apiRequest('/contents', { method: 'POST', skipAuth: true })).rejects.toMatchObject({
      name: 'ApiError',
      statusCode: 400,
      messages: ['Parâmetro inválido', 'Campo obrigatório'],
    });
    expect(new ApiError({ statusCode: 400, error: 'Bad Request', message: 'Erro' })).toBeInstanceOf(
      Error,
    );
  });

  it('usa proxy da mesma origem HTTPS em getApiBaseUrl e getApiOrigin via túnel ngrok', () => {
    const originalLocation = window.location;
    try {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: {
          ...originalLocation,
          hostname: 'demo.ngrok-free.app',
          protocol: 'https:',
          origin: 'https://demo.ngrok-free.app',
        },
      });

      expect(getApiBaseUrl()).toBe('/api/v1');
      expect(getApiOrigin()).toBe('https://demo.ngrok-free.app');
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });
});
