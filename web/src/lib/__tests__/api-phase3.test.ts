import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acceptSmartCollectionSuggestion,
  clearAccessTokenCache,
  createCollection,
  generateRecommendations,
  getApiAssetUrl,
  getCollections,
  getSharedCollection,
  getTasteProfiles,
  recalculateCollection,
  reorderCollectionItems,
  resolveCollectionCoverUrl,
  sendRecommendationFeedback,
  setAccessTokenProvider,
  setTasteLearningEnabled,
  updateTasteProfileWeights,
  uploadCollectionCover,
} from '../api';

describe('Phase 3 API helpers', () => {
  beforeEach(() => {
    clearAccessTokenCache();
    setAccessTokenProvider(async () => 'test-token');
    vi.restoreAllMocks();
  });

  it('uploadCollectionCover envia FormData sem serializar JSON e sem definir Content-Type manual', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response(JSON.stringify({ id: 'col-1', name: 'Sci-Fi', items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const file = new File(['fake-png-bytes'], 'cover.png', { type: 'image/png' });
    await uploadCollectionCover('col-1', file);

    const apiCalls = fetchMock.mock.calls;
    expect(apiCalls).toHaveLength(1);
    const [url, init] = apiCalls[0]!;
    expect(String(url)).toContain('/collections/col-1/cover');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBeInstanceOf(FormData);
    const sentForm = init?.body as FormData;
    expect(sentForm.get('file')).toBe(file);

    const headers = new Headers(init?.headers as HeadersInit);
    expect(headers.get('Content-Type')).toBeNull();
    expect(headers.get('Authorization')).toBe('Bearer test-token');
  });

  it('getSharedCollection usa skipAuth=true e não envia Authorization', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          id: 'col-1',
          name: 'Pública',
          description: null,
          kind: 'MANUAL',
          coverMode: 'AUTO',
          coverUrl: null,
          itemCount: 0,
          items: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await getSharedCollection('share-abc');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain('/collections/shared/share-abc');
    const headers = new Headers(init?.headers as HeadersInit);
    expect(headers.get('Authorization')).toBeNull();
  });

  it('helpers de Collections chamam endpoints congelados com método e payload corretos', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input) === '/auth/access-token') {
        return new Response(JSON.stringify({ token: 'test-token', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ items: [], id: 'col-1', itemsList: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await getCollections({ includeDeleted: true, kind: 'SMART' });
    await createCollection({
      name: 'Favoritos Sci-Fi',
      kind: 'SMART',
      smartCriteria: { genreIds: [878], minTmdbRating: 7.5 },
    });
    await reorderCollectionItems('col-1', [10, 20, 30]);
    await recalculateCollection('col-1');
    await acceptSmartCollectionSuggestion('sug-1');

    const calls = fetchMock.mock.calls
      .filter(([u]) => String(u) !== '/auth/access-token')
      .map(([url, init]) => ({
        url: String(url),
        method: init?.method ?? 'GET',
        body: init?.body,
      }));

    expect(calls[0].url).toContain('/collections?includeDeleted=true&kind=SMART');
    expect(calls[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({
        name: 'Favoritos Sci-Fi',
        kind: 'SMART',
        smartCriteria: { genreIds: [878], minTmdbRating: 7.5 },
      }),
    });
    expect(calls[2].url).toContain('/collections/col-1/items/reorder');
    expect(calls[2]).toMatchObject({
      method: 'PUT',
      body: JSON.stringify({ orderedContentIds: [10, 20, 30] }),
    });
    expect(calls[3].url).toContain('/collections/col-1/recalculate');
    expect(calls[3].method).toBe('POST');
    expect(calls[4].url).toContain('/collections/suggestions/sug-1/accept');
    expect(calls[4].method).toBe('POST');
  });

  it('helpers de Taste Profile e Recommendations chamam endpoints congelados', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input) === '/auth/access-token') {
        return new Response(JSON.stringify({ token: 'test-token', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ learningEnabled: true, profiles: [], activeProfile: null, sections: [], totalItems: 0 }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    await getTasteProfiles();
    await updateTasteProfileWeights('prof-1', [
      { dimension: 'GENRE', refKey: '878', manualWeight: 4.5 },
    ]);
    await setTasteLearningEnabled(false);
    await generateRecommendations({ profileId: 'prof-1', type: 'MOVIE', limit: 20 });
    await sendRecommendationFeedback({ contentId: 42, recommendationId: 'rec-1', value: 'RELEVANT' });

    const calls = fetchMock.mock.calls
      .filter(([u]) => String(u) !== '/auth/access-token')
      .map(([url, init]) => ({
        url: String(url),
        method: init?.method ?? 'GET',
        body: init?.body,
      }));

    expect(calls[0].url).toContain('/taste/profiles');
    expect(calls[1].url).toContain('/taste/profiles/prof-1/weights');
    expect(calls[1]).toMatchObject({
      method: 'PUT',
      body: JSON.stringify({
        weights: [{ dimension: 'GENRE', refKey: '878', manualWeight: 4.5 }],
      }),
    });
    expect(calls[2].url).toContain('/taste/learning');
    expect(calls[2]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ learningEnabled: false }),
    });
    expect(calls[3].url).toContain('/recommendations/generate');
    expect(calls[3]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ profileId: 'prof-1', type: 'MOVIE', limit: 20 }),
    });
    expect(calls[4].url).toContain('/recommendations/feedback');
    expect(calls[4]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ contentId: 42, recommendationId: 'rec-1', value: 'RELEVANT' }),
    });
  });

  it('resolve urls de ativos relativos e capas de coleção corretamente', () => {
    expect(getApiAssetUrl('/api/v1/collections/1/cover/a.png')).toBe(
      'http://localhost:3001/api/v1/collections/1/cover/a.png',
    );
    expect(resolveCollectionCoverUrl('/api/v1/collections/1/cover/a.png')).toBe(
      'http://localhost:3001/api/v1/collections/1/cover/a.png',
    );
    expect(resolveCollectionCoverUrl('/poster123.jpg')).toBe(
      'https://image.tmdb.org/t/p/w500/poster123.jpg',
    );
  });
});
