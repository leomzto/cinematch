import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAccessTokenCache,
  createDiaryEntry,
  getSeriesList,
  getSeriesProgress,
  getTimeline,
  markSeasonWatched,
  markUpToEpisode,
  rateSeriesSeason,
  restoreTimelineActivity,
  searchCatalog,
  setAccessTokenProvider,
  updateEpisodeProgress,
  updateSeriesStatus,
} from '../api';

describe('Phase 2 API helpers', () => {
  beforeEach(() => {
    clearAccessTokenCache();
    setAccessTokenProvider(async () => 'test-token');
    vi.restoreAllMocks();
  });

  it('searchCatalog serializa filtros csv (genreIds, providerIds) e maxBrAge corretamente', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response(
        JSON.stringify({
          items: [],
          people: [],
          franchises: [],
          total: 0,
          page: 1,
          limit: 20,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    await searchCatalog({
      q: 'matrix',
      type: 'MOVIE',
      genreIds: [28, 878],
      providerIds: [8, 119],
      maxBrAge: 14,
      sort: 'rating',
      saveHistory: true,
    });

    const apiCalls = fetchMock.mock.calls.filter(([u]) => String(u) !== '/auth/access-token');
    const calledUrl = String(apiCalls[0]?.[0] ?? '');
    expect(calledUrl).toContain('/search?');
    expect(calledUrl).toContain('q=matrix');
    expect(calledUrl).toContain('type=MOVIE');
    expect(calledUrl).toContain('genreIds=28%2C878');
    expect(calledUrl).toContain('providerIds=8%2C119');
    expect(calledUrl).toContain('maxBrAge=14');
    expect(calledUrl).toContain('sort=rating');
    expect(calledUrl).toContain('saveHistory=true');
  });

  it('helpers de Séries e Episódios chamam os endpoints congelados com método e payload corretos', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input) === '/auth/access-token') {
        return new Response(JSON.stringify({ token: 'test-token', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ items: [], counts: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await getSeriesList('WATCHING');
    await getSeriesProgress(55);
    await updateSeriesStatus(55, { status: 'PAUSED', notifyNewEpisodes: false });
    await rateSeriesSeason(55, 2, 4);
    await updateEpisodeProgress(55, 901, { watched: true, rating: 5, comment: 'Excelente' });
    await markSeasonWatched(55, 2);
    await markUpToEpisode(55, 905);

    const calls = fetchMock.mock.calls
      .filter(([u]) => String(u) !== '/auth/access-token')
      .map(([url, init]) => ({
        url: String(url),
        method: init?.method ?? 'GET',
        body: init?.body,
      }));

    expect(calls[0].url).toContain('/series?status=WATCHING');
    expect(calls[1].url).toContain('/series/55/progress');
    expect(calls[2]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ status: 'PAUSED', notifyNewEpisodes: false }),
    });
    expect(calls[3]).toMatchObject({
      method: 'PUT',
      body: JSON.stringify({ rating: 4 }),
    });
    expect(calls[4]).toMatchObject({
      method: 'PUT',
      body: JSON.stringify({ watched: true, rating: 5, comment: 'Excelente' }),
    });
    expect(calls[5].url).toContain('/series/55/seasons/2/mark-watched');
    expect(calls[5].method).toBe('POST');
    expect(calls[6].url).toContain('/series/55/episodes/905/mark-up-to');
    expect(calls[6].method).toBe('POST');
  });

  it('helpers de Timeline e Diário chamam GET/POST corretamente', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input) === '/auth/access-token') {
        return new Response(JSON.stringify({ token: 'test-token', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ items: [], total: 0, page: 1, limit: 20 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await getTimeline({ type: 'EPISODE_WATCHED', page: 2 });
    await restoreTimelineActivity('act-1');
    await createDiaryEntry({ body: 'Maratona de domingo', entryDate: '2026-11-29', contentId: 10 });

    const calls = fetchMock.mock.calls
      .filter(([u]) => String(u) !== '/auth/access-token')
      .map(([url, init]) => ({
        url: String(url),
        method: init?.method ?? 'GET',
        body: init?.body,
      }));

    expect(calls[0].url).toContain('/timeline?type=EPISODE_WATCHED&page=2');
    expect(calls[1].url).toContain('/timeline/act-1/restore');
    expect(calls[1].method).toBe('POST');
    expect(calls[2]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ body: 'Maratona de domingo', entryDate: '2026-11-29', contentId: 10 }),
    });
  });
});
