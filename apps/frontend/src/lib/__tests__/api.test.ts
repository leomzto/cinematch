import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACCESS_TOKEN_KEY,
  ApiError,
  POSTER_PLACEHOLDER_SVG,
  REFRESH_TOKEN_KEY,
  apiRequest,
  clearStoredTokens,
  getTmdbPosterUrl,
  setStoredTokens,
} from '../api';

describe('api client', () => {
  beforeEach(() => {
    clearStoredTokens();
    vi.restoreAllMocks();
  });

  it('constrói URL do TMDB ou retorna placeholder SVG quando posterPath é nulo', () => {
    expect(getTmdbPosterUrl('/abc.jpg', 'w500')).toBe('https://image.tmdb.org/t/p/w500/abc.jpg');
    expect(getTmdbPosterUrl('abc.jpg', 'w342')).toBe('https://image.tmdb.org/t/p/w342/abc.jpg');
    expect(getTmdbPosterUrl(null)).toBe(POSTER_PLACEHOLDER_SVG);
  });

  it('injeta Bearer token e usa mutex único ao renovar sessão em 401 simultâneos', async () => {
    setStoredTokens('expired-access', 'valid-refresh');

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const authHeader = new Headers(init?.headers).get('Authorization');

      if (url.endsWith('/auth/refresh')) {
        return new Response(
          JSON.stringify({
            accessToken: 'new-access',
            refreshToken: 'new-refresh',
            user: { id: 'u1', email: 'a@b.com', displayName: 'Ana', timeZone: 'America/Sao_Paulo', createdAt: '' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (authHeader === 'Bearer expired-access') {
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

    expect(res1.tokenUsed).toBe('Bearer new-access');
    expect(res2.tokenUsed).toBe('Bearer new-access');

    const refreshCalls = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/auth/refresh'));
    expect(refreshCalls).toHaveLength(1);
    expect(window.localStorage.getItem(ACCESS_TOKEN_KEY)).toBe('new-access');
    expect(window.localStorage.getItem(REFRESH_TOKEN_KEY)).toBe('new-refresh');
  });

  it('lança ApiError com statusCode e mensagem estruturada do backend', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            statusCode: 400,
            error: 'Bad Request',
            message: ['E-mail inválido', 'Senha muito curta'],
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await expect(apiRequest('/auth/register', { method: 'POST', skipAuth: true })).rejects.toMatchObject({
      name: 'ApiError',
      statusCode: 400,
      messages: ['E-mail inválido', 'Senha muito curta'],
    });
    expect(new ApiError({ statusCode: 400, error: 'Bad Request', message: 'Erro' })).toBeInstanceOf(Error);
  });
});
