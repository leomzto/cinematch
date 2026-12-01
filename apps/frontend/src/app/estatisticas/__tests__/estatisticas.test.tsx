import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EstatisticasPage from '../page';

const getStatsOverviewMock = vi.fn();
const getExportsMock = vi.fn();
const createExportMock = vi.fn();
const downloadExportBlobMock = vi.fn();
const triggerBlobDownloadMock = vi.fn();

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
    getStatsOverview: (...args: unknown[]) => getStatsOverviewMock(...args),
    getExports: (...args: unknown[]) => getExportsMock(...args),
    createExport: (...args: unknown[]) => createExportMock(...args),
    downloadExportBlob: (...args: unknown[]) => downloadExportBlobMock(...args),
    triggerBlobDownload: (...args: unknown[]) => triggerBlobDownloadMock(...args),
  };
});

const SAMPLE_STATS = {
  year: 2026,
  availableYears: [2026, 2025],
  totals: {
    watchedMovies: 42,
    watchedSeries: 7,
    watchedEpisodes: 118,
    wishlistCount: 19,
    favoritesCount: 11,
    totalSessions: 64,
    totalDiaryEntries: 15,
    totalWatchMinutes: 6300,
    completedSeries: 4,
  },
  yearTotals: {
    watchedMovies: 18,
    watchedSeries: 3,
    watchedEpisodes: 45,
    totalSessions: 24,
    totalWatchMinutes: 2400,
  },
  ratings: {
    averageEffectiveRating: 4.25,
    ratedCount: 30,
    distribution: [
      { rating: 6, count: 5 },
      { rating: 5, count: 14 },
      { rating: 4, count: 10 },
      { rating: 3, count: 4 },
      { rating: 2, count: 2 },
      { rating: 1, count: 0 },
    ],
  },
  topGenres: [
    { genreId: 878, name: 'Ficção científica', count: 16 },
    { genreId: 18, name: 'Drama', count: 12 },
  ],
  byDecade: [{ decade: '2020s', count: 20 }],
  topCountries: [{ country: 'US', count: 25 }],
  topPeople: [{ personId: 1, name: 'Denis Villeneuve', role: 'DIRECTOR', count: 5 }],
  monthlyActivity: [
    { month: '2026-01', movies: 3, episodes: 8, sessions: 4 },
    { month: '2026-02', movies: 2, episodes: 5, sessions: 3 },
  ],
  streakDays: { current: 4, longest: 12 },
  seriesCompletionRate: 57,
};

describe('EstatisticasPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getStatsOverviewMock.mockResolvedValue(SAMPLE_STATS);
    getExportsMock.mockResolvedValue([
      {
        id: 'exp-1',
        kind: 'MY_LIST',
        format: 'JSON',
        status: 'DONE',
        downloadUrl: '/exports/exp-1/download',
        expiresAt: '2026-12-10T00:00:00Z',
        createdAt: '2026-11-29T10:00:00Z',
        completedAt: '2026-11-29T10:00:01Z',
      },
    ]);
  });

  it('renderiza KPIs, distribuição de 6 baldes, remove opção CSV e permite gerar/baixar exportação JSON', async () => {
    createExportMock.mockResolvedValue({
      id: 'exp-2',
      kind: 'MY_LIST',
      format: 'JSON',
      status: 'DONE',
      downloadUrl: '/exports/exp-2/download',
      expiresAt: null,
      createdAt: '2026-11-29T12:00:00Z',
      completedAt: '2026-11-29T12:00:01Z',
    });
    downloadExportBlobMock.mockResolvedValue({
      blob: new Blob(['{}']),
      filename: 'minha-lista.json',
      contentType: 'application/json',
    });

    render(<EstatisticasPage />);

    expect(await screen.findByText('42')).toBeInTheDocument();
    expect(screen.getByText('4.25')).toBeInTheDocument();
    expect(screen.getByText('Ficção científica')).toBeInTheDocument();
    expect(screen.getByText(/Denis Villeneuve/)).toBeInTheDocument();
    expect(screen.getByText('57%')).toBeInTheDocument();
    expect(screen.getByText('6 baldes')).toBeInTheDocument();
    expect(screen.getByText('1 balde')).toBeInTheDocument();

    // CSV option must not exist in format selector, and JSON is default
    const formatSelect = screen.getByLabelText('Formato') as HTMLSelectElement;
    expect(formatSelect.value).toBe('JSON');
    expect(screen.queryByRole('option', { name: 'CSV' })).not.toBeInTheDocument();

    // Year change triggers API call
    fireEvent.change(screen.getByLabelText('Selecionar ano das estatísticas'), {
      target: { value: '2025' },
    });
    await waitFor(() => {
      expect(getStatsOverviewMock).toHaveBeenCalledWith(2025);
    });

    // Generate export (defaults to JSON)
    fireEvent.click(screen.getByRole('button', { name: /Gerar exportação/i }));
    await waitFor(() => {
      expect(createExportMock).toHaveBeenCalledWith({ kind: 'MY_LIST', format: 'JSON' });
    });

    // Download existing export
    const downloadBtns = await screen.findAllByRole('button', { name: /Baixar/i });
    fireEvent.click(downloadBtns[0]);
    await waitFor(() => {
      expect(downloadExportBlobMock).toHaveBeenCalled();
      expect(triggerBlobDownloadMock).toHaveBeenCalled();
    });
  });
});
