import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WatchlistPage from '../page';

const getLibraryMock = vi.fn();
const updateLibraryItemMock = vi.fn();
const getReleaseAlertsMock = vi.fn();
const activateReleaseAlertMock = vi.fn();
const deactivateReleaseAlertMock = vi.fn();
const getProvidersMock = vi.fn();

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    settings: {
      streamingProviders: [{ providerId: 203 }],
    },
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
    getProviders: (...args: unknown[]) => getProvidersMock(...args),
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
    getProvidersMock.mockReset();
    getReleaseAlertsMock.mockResolvedValue([]);
    getProvidersMock.mockResolvedValue([
      {
        id: 203,
        name: 'Netflix',
        logoPath: 'https://cdn.watchmode.com/provider_logos/netflix_100px.png',
        sourceType: 'sub',
        regions: ['BR'],
        displayPriority: 1,
      },
      {
        id: 157,
        name: 'Amazon Prime Video',
        logoPath: 'https://cdn.watchmode.com/provider_logos/prime_100px.png',
        sourceType: 'sub',
        regions: ['BR'],
        displayPriority: 2,
      },
    ]);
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
    expect(dialog).toHaveTextContent(/baldes de pipoca/i);
    expect(screen.getByRole('button', { name: /Não avaliar/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Avaliar com 5 baldes' }));
    fireEvent.click(screen.getByRole('button', { name: /Confirmar avaliação/i }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(301, {
        isWatched: true,
        liked: true,
        rating: 5,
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

  it('filtra a watchlist por streaming oficial da Watchmode e por Meus streamings', async () => {
    getLibraryMock.mockResolvedValue({
      items: [SAMPLE_WATCHLIST_ITEM],
      total: 1,
    });

    render(<WatchlistPage />);

    expect(await screen.findByText('Duna: Parte Dois')).toBeInTheDocument();

    const netflixButton = await screen.findByRole('button', { name: /Netflix/i });
    fireEvent.click(netflixButton);

    await waitFor(() => {
      expect(getLibraryMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          tab: 'wishlist',
          providerIds: [203],
        }),
      );
    });

    const primeButton = await screen.findByRole('button', { name: /Amazon Prime Video/i });
    fireEvent.click(primeButton);

    await waitFor(() => {
      expect(getLibraryMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          tab: 'wishlist',
          providerIds: [203, 157],
        }),
      );
    });

    const myStreamingsButton = screen.getByRole('button', { name: /Meus streamings \(1\)/i });
    fireEvent.click(myStreamingsButton);

    await waitFor(() => {
      expect(getLibraryMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          tab: 'wishlist',
          providerIds: [203],
        }),
      );
    });
  });

  it('separa títulos não lançados na subcategoria Em Breve com data de estreia formatada (DD/MM/AAAA)', async () => {
    const unreleasedWithDate = {
      ...SAMPLE_WATCHLIST_ITEM,
      id: 'lib-w2',
      contentId: 302,
      content: {
        ...SAMPLE_WATCHLIST_ITEM.content,
        id: 302,
        tmdbId: 3020,
        title: 'Vingadores: Guerras Secretas',
        releaseYear: 2099,
        releaseDate: '2099-05-07',
        status: 'IN_PRODUCTION',
      },
    };
    const unreleasedWithoutDate = {
      ...SAMPLE_WATCHLIST_ITEM,
      id: 'lib-w3',
      contentId: 303,
      content: {
        ...SAMPLE_WATCHLIST_ITEM.content,
        id: 303,
        tmdbId: 3030,
        title: 'Projeto Sem Data',
        releaseYear: null,
        releaseDate: null,
        status: 'PLANNED',
      },
    };

    getLibraryMock.mockResolvedValue({
      items: [SAMPLE_WATCHLIST_ITEM, unreleasedWithDate, unreleasedWithoutDate],
      total: 3,
    });

    render(<WatchlistPage />);

    expect(await screen.findByText('Duna: Parte Dois')).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: /Em Breve — Aguardando lançamento/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Vingadores: Guerras Secretas')).toBeInTheDocument();
    expect(screen.getByText('Estreia em 07/05/2099')).toBeInTheDocument();
    expect(screen.getByText('Projeto Sem Data')).toBeInTheDocument();
    expect(screen.getByText('Data a definir')).toBeInTheDocument();
  });
});
