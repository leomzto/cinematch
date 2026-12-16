import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  activateReleaseAlert,
  chooseCoopRound,
  clearAccessTokenCache,
  createCoopRoom,
  deactivateReleaseAlert,
  drawWishlistWithFilters,
  evaluateNotifications,
  getNotifications,
  getStatsOverview,
  getUnreadNotificationsCount,
  joinCoopRoom,
  setAccessTokenProvider,
  startCoopRound,
  voteCoopRound,
} from '../api';

describe('Phase 4 API helpers', () => {
  beforeEach(() => {
    clearAccessTokenCache();
    setAccessTokenProvider(async () => 'access-p4');
    vi.restoreAllMocks();
  });

  it('helpers de Stats, Coop, Notifications, ReleaseAlerts e Draw chamam contratos congelados', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response(JSON.stringify({ items: [], unreadCount: 2, totalCandidates: 1, item: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await getStatsOverview(2026);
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
    await drawWishlistWithFilters({
      type: 'MOVIE',
      genreIds: [28, 878],
      maxBrAge: 14,
      maxRuntimeMinutes: 130,
    });

    const calls = fetchMock.mock.calls
      .filter(([u]) => String(u) !== '/auth/access-token')
      .map(([u, i]) => ({
        url: String(u),
        method: i?.method ?? 'GET',
        body: i?.body,
      }));

    expect(calls[0].url).toContain('/stats/overview?year=2026');
    expect(calls[1].url).toContain('/coop/rooms');
    expect(calls[1].method).toBe('POST');
    expect(calls[2].url).toContain('/coop/rooms/join');
    expect(calls[3].url).toContain('/coop/rooms/AB12/rounds');
    expect(calls[4].url).toContain('/coop/rooms/AB12/rounds/rnd-1/vote');
    expect(calls[5].url).toContain('/coop/rooms/AB12/rounds/rnd-1/choose');
    expect(calls[6].url).toContain('/notifications?unreadOnly=true&category=NEW_EPISODE&page=1&limit=20');
    expect(calls[7].url).toContain('/notifications/unread-count');
    expect(calls[8]).toMatchObject({ method: 'POST' });
    expect(calls[9]).toMatchObject({ method: 'POST' });
    expect(calls[9].url).toContain('/notifications/release-alerts/55');
    expect(calls[10]).toMatchObject({ method: 'DELETE' });
    expect(calls[11].url).toContain(
      '/library/draw?type=MOVIE&genreIds=28%2C878&maxBrAge=14&maxRuntimeMinutes=130',
    );
  });
});
