import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  activateReleaseAlert,
  chooseCoopRound,
  clearStoredTokens,
  compareContents,
  createCoopRoom,
  createExport,
  deactivateReleaseAlert,
  downloadExportBlob,
  drawWishlistWithFilters,
  evaluateNotifications,
  getNotifications,
  getRetrospectiveImageBlob,
  getRetrospectivePdfBlob,
  getSharedRetrospective,
  getStatsOverview,
  getUnreadNotificationsCount,
  joinCoopRoom,
  setStoredTokens,
  startCoopRound,
  voteCoopRound,
} from '../api';

describe('Phase 4 API helpers', () => {
  beforeEach(() => {
    clearStoredTokens();
    vi.restoreAllMocks();
    setStoredTokens('access-p4', 'refresh-p4');
  });

  it('fetchAuthenticatedBlob envia Bearer token, renova em 401 e extrai filename', async () => {
    let callCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/auth/refresh')) {
        return new Response(
          JSON.stringify({
            accessToken: 'new-access-p4',
            refreshToken: 'new-refresh-p4',
            user: { id: 'u1', email: 'a@b.com', displayName: 'Ana', timeZone: 'UTC', createdAt: '' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      callCount += 1;
      if (callCount === 1) {
        return new Response('Unauthorized', { status: 401 });
      }
      return new Response(new Blob(['png-bytes'], { type: 'image/png' }), {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Content-Disposition': 'attachment; filename="retro-2026.png"',
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await getRetrospectiveImageBlob(2026);
    expect(res.filename).toBe('retro-2026.png');
    expect(res.contentType).toBe('image/png');
    expect(res.blob).toBeInstanceOf(Blob);

    const retryHeaders = fetchMock.mock.calls[2]![1]?.headers as Headers;
    expect(retryHeaders.get('Authorization')).toBe('Bearer new-access-p4');
  });

  it('downloadExportBlob e getRetrospectivePdfBlob usam endpoint e Bearer token corretos', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(new Blob(['pdf-bytes'], { type: 'application/pdf' }), {
        status: 200,
        headers: { 'Content-Type': 'application/pdf' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await getRetrospectivePdfBlob(2026);
    await downloadExportBlob('exp-99');

    expect(String(fetchMock.mock.calls[0]![0])).toContain('/retrospective/2026/pdf');
    expect(String(fetchMock.mock.calls[1]![0])).toContain('/exports/exp-99/download');
    const h0 = fetchMock.mock.calls[0]![1]?.headers as Headers;
    expect(h0.get('Authorization')).toBe('Bearer access-p4');
  });

  it('getSharedRetrospective usa skipAuth=true sem enviar Authorization', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(
        JSON.stringify({ year: 2026, displayName: 'Leo', snapshot: {}, generatedAt: null }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await getSharedRetrospective('tok-xyz');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain('/retrospective/shared/tok-xyz');
    expect((init?.headers as Headers).get('Authorization')).toBeNull();
  });

  it('helpers de Stats, Exports, Coop, Notifications, Compare e Draw chamam contratos congelados', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ items: [], unreadCount: 2, totalCandidates: 1, item: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await getStatsOverview(2026);
    await createExport({ kind: 'RETROSPECTIVE', format: 'PDF', year: 2026 });
    await createCoopRoom();
    await joinCoopRoom({ code: 'AB12', alias: 'Leo' });
    await startCoopRound('AB12', { targetMatches: 2, filters: { type: 'MOVIE', maxBrAge: 14 } });
    await voteCoopRound('AB12', 'rnd-1', { contentId: 55, liked: true });
    await chooseCoopRound('AB12', 'rnd-1', { method: 'RANDOM' });
    await getNotifications({ unreadOnly: true, category: 'NEW_EPISODE', page: 1, limit: 20 });
    await getUnreadNotificationsCount();
    await evaluateNotifications();
    await activateReleaseAlert(55);
    await deactivateReleaseAlert(55);
    await compareContents([10, 20, 30]);
    await drawWishlistWithFilters({
      type: 'MOVIE',
      genreIds: [28, 878],
      maxBrAge: 14,
      maxRuntimeMinutes: 130,
    });

    const calls = fetchMock.mock.calls.map(([u, i]) => ({
      url: String(u),
      method: i?.method ?? 'GET',
      body: i?.body,
    }));

    expect(calls[0].url).toContain('/stats/overview?year=2026');
    expect(calls[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ kind: 'RETROSPECTIVE', format: 'PDF', year: 2026 }),
    });
    expect(calls[2].url).toContain('/coop/rooms');
    expect(calls[2].method).toBe('POST');
    expect(calls[3].url).toContain('/coop/rooms/join');
    expect(calls[4].url).toContain('/coop/rooms/AB12/rounds');
    expect(calls[5].url).toContain('/coop/rooms/AB12/rounds/rnd-1/vote');
    expect(calls[6].url).toContain('/coop/rooms/AB12/rounds/rnd-1/choose');
    expect(calls[7].url).toContain('/notifications?unreadOnly=true&category=NEW_EPISODE&page=1&limit=20');
    expect(calls[8].url).toContain('/notifications/unread-count');
    expect(calls[9]).toMatchObject({ method: 'POST' });
    expect(calls[10]).toMatchObject({ method: 'POST' });
    expect(calls[10].url).toContain('/notifications/release-alerts/55');
    expect(calls[11]).toMatchObject({ method: 'DELETE' });
    expect(calls[12].url).toContain('/contents/compare?ids=10,20,30');
    expect(calls[13].url).toContain(
      '/library/draw?type=MOVIE&genreIds=28%2C878&maxBrAge=14&maxRuntimeMinutes=130',
    );
  });
});
