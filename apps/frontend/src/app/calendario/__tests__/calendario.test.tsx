import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CalendarioPage from '../page';

const getCalendarMock = vi.fn();
const activateReleaseAlertMock = vi.fn();
const deactivateReleaseAlertMock = vi.fn();

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getCalendar: (...args: unknown[]) => getCalendarMock(...args),
    activateReleaseAlert: (...args: unknown[]) => activateReleaseAlertMock(...args),
    deactivateReleaseAlert: (...args: unknown[]) => deactivateReleaseAlertMock(...args),
  };
});

describe('CalendarioPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    activateReleaseAlertMock.mockResolvedValue({ active: true, contentId: 50 });
    deactivateReleaseAlertMock.mockResolvedValue({ active: false, contentId: 50 });
    getCalendarMock.mockResolvedValue({
      cachedAt: '2026-12-02T00:00:00.000Z',
      period: 'MONTH',
      streamingDisclaimer:
        'As datas exibidas representam a estreia original do filme, temporada ou episódio.',
      trackingSummary: {
        trackedCount: 1,
        globalMovieReleasesEnabled: true,
        globalSeriesReleasesEnabled: false,
      },
      items: [
        {
          key: 'content:50:MOVIE_RELEASE:2026-12-04',
          contentId: 50,
          type: 'MOVIE',
          title: 'Estreia Iminente',
          posterPath: '/up.jpg',
          backdropPath: null,
          effectiveBrAge: 12,
          entryKind: 'MOVIE_RELEASE',
          releaseDate: '2026-12-04',
          dateConfirmed: true,
          daysUntil: 2,
          isImminent: true,
          isTracked: true,
          releaseAlertActive: false,
          episodeInfo: null,
          traktListCount: null,
          tmdbPopularity: 120,
          hasBrStreaming: false,
          streamingNote: 'Data de lançamento oficial — disponibilidade em streaming no Brasil pode variar.',
        },
      ],
      tbaItems: [
        {
          key: 'tba:51',
          contentId: 51,
          type: 'SERIES',
          title: 'Série Aguardada',
          posterPath: null,
          backdropPath: null,
          effectiveBrAge: null,
          entryKind: 'SERIES_PREMIERE',
          releaseDate: null,
          dateConfirmed: false,
          daysUntil: null,
          isImminent: false,
          isTracked: false,
          releaseAlertActive: false,
          episodeInfo: 'Data oficial ainda não confirmada',
          traktListCount: null,
          tmdbPopularity: 90,
          hasBrStreaming: false,
          streamingNote: 'Lançamento aguardado sem data confirmada no TMDB.',
        },
      ],
    });
  });

  it('exibe calendário cronológico, seção TBA, filtro apenas acompanhados e toggle de alerta individual', async () => {
    render(<CalendarioPage />);

    expect(await screen.findByRole('heading', { name: 'Calendário de Lançamentos' })).toBeInTheDocument();
    expect(await screen.findByText('Estreia Iminente')).toBeInTheDocument();
    expect(screen.getByText('Série Aguardada')).toBeInTheDocument();
    expect(screen.getByText('Em breve')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Avisar na estreia' }));
    await waitFor(() => {
      expect(activateReleaseAlertMock).toHaveBeenCalledWith(50);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Apenas acompanhados' }));
    await waitFor(() => {
      expect(getCalendarMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          onlyTracked: true,
        }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Compatíveis com meu perfil' }));
    await waitFor(() => {
      expect(getCalendarMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          onlyCompatible: true,
        }),
      );
    });
  });
});
