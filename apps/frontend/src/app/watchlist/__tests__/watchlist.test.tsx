import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WatchlistPage from '../page';

const getLibraryMock = vi.fn();
const updateLibraryItemMock = vi.fn();
const getReleaseAlertsMock = vi.fn();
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
    getLibrary: (...args: unknown[]) => getLibraryMock(...args),
    updateLibraryItem: (...args: unknown[]) => updateLibraryItemMock(...args),
    getReleaseAlerts: (...args: unknown[]) => getReleaseAlertsMock(...args),
    activateReleaseAlert: (...args: unknown[]) => activateReleaseAlertMock(...args),
    deactivateReleaseAlert: (...args: unknown[]) => deactivateReleaseAlertMock(...args),
  };
});

const SAMPLE_WATCHLIST_ITEM = {
  id: 'lib-w1',
  userId: 'u1',
  contentId: 301,
  isWatched: false,
  inWishlist: true,
  isFavorite: false,
  liked: null,
  rating: null,
  watchedAddedAt: null,
  wishlistAddedAt: '2026-11-20T12:00:00Z',
  favoriteAddedAt: null,
  notes: null,
  updatedAt: '2026-11-20T12:00:00Z',
  content: {
    id: 301,
    tmdbId: 3010,
    type: 'MOVIE' as const,
    title: 'Duna: Parte Dois',
    releaseYear: 2024,
    posterPath: '/duna2.jpg',
    backdropPath: '/duna2-bg.jpg',
    tmdbRating: 8.3,
    imdbRating: null,
    effectiveBrAge: 14,
    genres: [{ id: 1, name: 'Ficção científica' }],
  },
};

describe('WatchlistPage', () => {
  beforeEach(() => {
    getLibraryMock.mockReset();
    updateLibraryItemMock.mockReset();
    getReleaseAlertsMock.mockReset();
    activateReleaseAlertMock.mockReset();
    deactivateReleaseAlertMock.mockReset();
    getReleaseAlertsMock.mockResolvedValue([]);
  });

  it('renderiza itens da Watchlist e exige Gostei/Não gostei ao marcar como Já assisti', async () => {
    getLibraryMock.mockResolvedValue({
      items: [SAMPLE_WATCHLIST_ITEM],
      total: 1,
    });
    updateLibraryItemMock.mockResolvedValue({});

    render(<WatchlistPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Watchlist' })).toBeInTheDocument();
    expect(await screen.findByText('Duna: Parte Dois')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Já assisti/i }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Você gostou deste título?');

    fireEvent.click(screen.getByRole('button', { name: 'Gostei' }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(301, {
        isWatched: true,
        liked: true,
        inWishlist: false,
      });
    });
  });

  it('exibe estado vazio quando não há títulos salvos', async () => {
    getLibraryMock.mockResolvedValue({ items: [], total: 0 });

    render(<WatchlistPage />);

    expect(await screen.findByText('Sua Watchlist está livre')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Explorar Descoberta/i })).toHaveAttribute(
      'href',
      '/descoberta',
    );
  });

  it('filtra títulos com alerta na aba Alertas de lançamento e permite ativar/desativar sininho', async () => {
    getLibraryMock.mockResolvedValue({ items: [], total: 0 });
    getReleaseAlertsMock.mockResolvedValue([
      {
        contentId: 888,
        createdAt: '2026-12-01T10:00:00Z',
        content: {
          id: 888,
          tmdbId: 8880,
          type: 'MOVIE' as const,
          title: 'Duna: Messias',
          originalTitle: 'Dune Messiah',
          overview: null,
          releaseYear: 2026,
          releaseDate: '2026-12-18',
          status: 'IN_PRODUCTION',
          runtimeMinutes: null,
          posterPath: '/dune3.jpg',
          backdropPath: null,
          tmdbRating: 0,
          tmdbVoteCount: 0,
          imdbRating: null,
          effectiveBrAge: null,
          genres: [],
        },
      },
    ]);
    deactivateReleaseAlertMock.mockResolvedValue({ active: false, contentId: 888 });
    activateReleaseAlertMock.mockResolvedValue({ active: true, contentId: 888 });

    render(<WatchlistPage />);

    const alertsTab = await screen.findByRole('tab', { name: /Alertas de lançamento · 1/i });
    fireEvent.click(alertsTab);

    expect(await screen.findByText('Duna: Messias')).toBeInTheDocument();
    expect(screen.getByText(/Estreia prevista:/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Alerta ativo' }));
    await waitFor(() => {
      expect(deactivateReleaseAlertMock).toHaveBeenCalledWith(888);
    });
    expect(await screen.findByRole('button', { name: 'Reativar' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reativar' }));
    await waitFor(() => {
      expect(activateReleaseAlertMock).toHaveBeenCalledWith(888);
    });
  });
});
