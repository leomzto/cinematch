import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SeriesTrackerSection } from '../SeriesTrackerSection';

const getSeriesProgressMock = vi.fn();
const rateSeriesSeasonMock = vi.fn();
const updateEpisodeProgressMock = vi.fn();
const markSeasonWatchedMock = vi.fn();
const markUpToEpisodeMock = vi.fn();

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getSeriesProgress: (...args: unknown[]) => getSeriesProgressMock(...args),
    rateSeriesSeason: (...args: unknown[]) => rateSeriesSeasonMock(...args),
    updateEpisodeProgress: (...args: unknown[]) => updateEpisodeProgressMock(...args),
    markSeasonWatched: (...args: unknown[]) => markSeasonWatchedMock(...args),
    markUpToEpisode: (...args: unknown[]) => markUpToEpisodeMock(...args),
  };
});

const SAMPLE_PROGRESS = {
  contentId: 400,
  title: 'Severance',
  userStatus: 'WATCHING' as const,
  statusSource: 'USER' as const,
  lastInteractionAt: '2026-11-20T20:00:00Z',
  completedAt: null,
  abandonedAt: null,
  watchedEpisodesCount: 1,
  totalAiredEpisodes: 2,
  completionPercent: 50,
  nextEpisode: {
    id: 1002,
    seasonNumber: 1,
    episodeNumber: 2,
    name: 'Half Loop',
    airDate: '2022-02-18',
  },
  seriesRating: null,
  effectiveSeriesRating: 4.5,
  strictSpoilerProtection: true,
  seasons: [
    {
      id: 10,
      seasonNumber: 1,
      name: 'Temporada 1',
      airDate: '2022-02-18',
      episodeCount: 3,
      posterPath: null,
      watchedCount: 1,
      totalAiredCount: 2,
      userRating: null,
      effectiveRating: 4.5,
      episodes: [
        {
          id: 1001,
          episodeNumber: 1,
          name: 'Good News About Hell',
          overview: 'Mark lidera a equipe.',
          airDate: '2022-02-18',
          isAired: true,
          runtimeMinutes: 57,
          stillPath: '/ep1.jpg',
          tmdbRating: 8.4,
          spoilerHidden: false,
          watched: true,
          watchedAt: '2026-11-18T20:00:00Z',
          rating: 5,
          comment: 'Abertura sensacional',
        },
        {
          id: 1002,
          episodeNumber: 2,
          name: 'Half Loop',
          overview: null,
          airDate: '2022-02-18',
          isAired: true,
          runtimeMinutes: 47,
          stillPath: null,
          tmdbRating: 8.1,
          spoilerHidden: true,
          watched: false,
          watchedAt: null,
          rating: null,
          comment: null,
        },
        {
          id: 1003,
          episodeNumber: 3,
          name: 'Episódio Futuro',
          overview: null,
          airDate: '2027-01-01',
          isAired: false,
          runtimeMinutes: 50,
          stillPath: null,
          tmdbRating: null,
          spoilerHidden: true,
          watched: false,
          watchedAt: null,
          rating: null,
          comment: null,
        },
      ],
    },
  ],
};

describe('SeriesTrackerSection', () => {
  beforeEach(() => {
    getSeriesProgressMock.mockReset();
    rateSeriesSeasonMock.mockReset();
    updateEpisodeProgressMock.mockReset();
    markSeasonWatchedMock.mockReset();
    markUpToEpisodeMock.mockReset();

    getSeriesProgressMock.mockResolvedValue(SAMPLE_PROGRESS);
  });

  it('oculta spoilers quando spoilerHidden=true, desabilita episódio não exibido e suporta ações N2/temporada', async () => {
    markUpToEpisodeMock.mockResolvedValue({});
    markSeasonWatchedMock.mockResolvedValue({});
    rateSeriesSeasonMock.mockResolvedValue({});

    render(<SeriesTrackerSection contentId={400} isAuthenticated />);

    expect(await screen.findByText('Temporada 1')).toBeInTheDocument();
    expect(screen.getByText('Proteção contra spoilers ativa')).toBeInTheDocument();
    expect(screen.getAllByText(/Spoiler oculto/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Não exibido ainda')).toBeInTheDocument();

    // Unaired episode checkbox must be disabled
    const unairedCheckbox = screen.getByLabelText('Marcar episódio T1E3 como assistido');
    expect(unairedCheckbox).toBeDisabled();

    // Aired episode checkbox is enabled
    const ep2Checkbox = screen.getByLabelText('Marcar episódio T1E2 como assistido');
    expect(ep2Checkbox).not.toBeDisabled();

    // Mark up to episode 2
    fireEvent.click(screen.getByRole('button', { name: /Marcar até este ep/i }));
    await waitFor(() => {
      expect(markUpToEpisodeMock).toHaveBeenCalledWith(400, 1002);
    });

    // Bulk mark season watched
    fireEvent.click(screen.getByRole('button', { name: /Marcar temporada assistida/i }));
    await waitFor(() => {
      expect(markSeasonWatchedMock).toHaveBeenCalledWith(400, 1);
    });
  });
});
