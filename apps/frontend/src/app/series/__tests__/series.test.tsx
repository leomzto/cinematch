import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SeriesPage from '../page';

const getSeriesListMock = vi.fn();
const updateEpisodeProgressMock = vi.fn();
const updateSeriesStatusMock = vi.fn();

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
    getSeriesList: (...args: unknown[]) => getSeriesListMock(...args),
    updateEpisodeProgress: (...args: unknown[]) => updateEpisodeProgressMock(...args),
    updateSeriesStatus: (...args: unknown[]) => updateSeriesStatusMock(...args),
  };
});

const SAMPLE_SERIES = [
  {
    content: {
      id: 301,
      type: 'SERIES' as const,
      tmdbId: 1396,
      title: 'Breaking Bad',
      originalTitle: 'Breaking Bad',
      overview: null,
      releaseYear: 2008,
      releaseDate: '2008-01-20',
      status: 'ENDED',
      runtimeMinutes: 45,
      posterPath: '/bb.jpg',
      backdropPath: null,
      tmdbRating: 8.9,
      tmdbVoteCount: 14000,
      imdbRating: 9.5,
      effectiveBrAge: 16,
      genres: [{ id: 18, name: 'Drama' }],
    },
    status: 'WATCHING' as const,
    statusSource: 'USER' as const,
    lastInteractionAt: '2026-11-20T20:00:00Z',
    completedAt: null,
    abandonedAt: null,
    watchedEpisodesCount: 10,
    totalAiredEpisodes: 62,
    completionPercent: 16.1,
    nextEpisode: {
      id: 5011,
      seasonNumber: 2,
      episodeNumber: 4,
      name: 'Down',
      airDate: '2009-03-29',
    },
  },
  {
    content: {
      id: 302,
      type: 'SERIES' as const,
      tmdbId: 66732,
      title: 'Stranger Things',
      originalTitle: 'Stranger Things',
      overview: null,
      releaseYear: 2016,
      releaseDate: '2016-07-15',
      status: 'RETURNING',
      runtimeMinutes: 50,
      posterPath: '/st.jpg',
      backdropPath: null,
      tmdbRating: 8.6,
      tmdbVoteCount: 17000,
      imdbRating: 8.7,
      effectiveBrAge: 14,
      genres: [{ id: 18, name: 'Drama' }],
    },
    status: 'PAUSED' as const,
    statusSource: 'SYSTEM' as const,
    lastInteractionAt: '2026-09-01T10:00:00Z',
    completedAt: null,
    abandonedAt: null,
    watchedEpisodesCount: 8,
    totalAiredEpisodes: 34,
    completionPercent: 23.5,
    nextEpisode: null,
  },
];

describe('SeriesPage', () => {
  beforeEach(() => {
    getSeriesListMock.mockReset();
    updateEpisodeProgressMock.mockReset();
    updateSeriesStatusMock.mockReset();

    getSeriesListMock.mockResolvedValue({
      items: SAMPLE_SERIES,
      counts: {
        WANT_TO_WATCH: 1,
        WATCHING: 1,
        PAUSED: 1,
        COMPLETED: 0,
        ABANDONED: 0,
      },
    });
  });

  it('exibe abas com contadores, indicador de status por inatividade e marca próximo episódio em 1 clique', async () => {
    updateEpisodeProgressMock.mockResolvedValue({});
    updateSeriesStatusMock.mockResolvedValue({});

    render(<SeriesPage />);

    expect(await screen.findByText('Breaking Bad')).toBeInTheDocument();
    expect(screen.getByText('Stranger Things')).toBeInTheDocument();
    expect(screen.getByText('Pausada por inatividade')).toBeInTheDocument();
    expect(screen.getByText(/T2E4/)).toBeInTheDocument();

    // 1-click next episode
    fireEvent.click(screen.getByRole('button', { name: /Marcar próximo episódio/i }));
    await waitFor(() => {
      expect(updateEpisodeProgressMock).toHaveBeenCalledWith(301, 5011, { watched: true });
    });

    // Status switcher
    fireEvent.change(screen.getByLabelText('Alterar status de Breaking Bad'), {
      target: { value: 'COMPLETED' },
    });
    await waitFor(() => {
      expect(updateSeriesStatusMock).toHaveBeenCalledWith(301, { status: 'COMPLETED' });
    });
  });
});
