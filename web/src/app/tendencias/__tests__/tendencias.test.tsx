import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TendenciasPage from '../page';

const getTrendsMock = vi.fn();
const updateLibraryItemMock = vi.fn();
const activateReleaseAlertMock = vi.fn();
const getReleaseAlertsMock = vi.fn();

vi.mock('@/context/AuthContext', () => ({
  useOptionalAuth: () => ({ isAuthenticated: true, isLoaded: true, user: { id: 'u1' } }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getTrends: (...args: unknown[]) => getTrendsMock(...args),
    updateLibraryItem: (...args: unknown[]) => updateLibraryItemMock(...args),
    activateReleaseAlert: (...args: unknown[]) => activateReleaseAlertMock(...args),
    getReleaseAlerts: (...args: unknown[]) => getReleaseAlertsMock(...args),
  };
});

describe('TendenciasPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateLibraryItemMock.mockResolvedValue({});
    activateReleaseAlertMock.mockResolvedValue({ active: true, contentId: 202 });
    getReleaseAlertsMock.mockResolvedValue([]);
    getTrendsMock.mockResolvedValue({
      cachedAt: '2026-12-02T00:00:00.000Z',
      sourcesStatus: { tmdb: true, trakt: true },
      sections: {
        trending: {
          title: 'Em alta agora',
          description: 'Métricas separadas por fonte.',
          items: [
            {
              id: 101,
              type: 'MOVIE',
              tmdbId: 603,
              title: 'Matrix',
              originalTitle: 'The Matrix',
              status: 'RELEASED',
              releaseYear: 1999,
              posterPath: '/matrix.jpg',
              backdropPath: null,
              tmdbRating: 8.2,
              effectiveBrAge: 14,
              genres: [],
              sources: ['TMDB', 'TRAKT'],
              traktWatchers: 340,
              traktListCount: null,
              traktRating: 8.7,
              traktVotes: 50000,
              tmdbPopularity: 210,
              releaseDate: '1999-03-31',
              userState: null,
            },
          ],
        },
        popular: { title: 'Mais populares', description: '', items: [] },
        anticipated: {
          title: 'Mais aguardados',
          description: '',
          items: [
            {
              id: 202,
              type: 'MOVIE',
              tmdbId: 99002,
              title: 'Futuro Épico',
              originalTitle: 'Future Epic',
              status: 'POST_PRODUCTION',
              releaseYear: 2028,
              posterPath: '/future.jpg',
              backdropPath: null,
              tmdbRating: null,
              effectiveBrAge: null,
              genres: [],
              sources: ['TMDB'],
              traktWatchers: null,
              traktListCount: 80,
              traktRating: null,
              traktVotes: null,
              tmdbPopularity: 120,
              releaseDate: '2028-07-20',
              userState: null,
            },
          ],
        },
        nowPlaying: { title: 'Em cartaz e no ar', description: '', items: [] },
      },
      communityLists: [
        {
          traktListId: 1,
          slug: 'top-sci-fi',
          name: 'Clássicos Sci-Fi',
          description: 'Seleção da comunidade.',
          likes: 420,
          itemCount: 25,
          username: 'cinefan',
          sampleItems: [],
        },
      ],
    });
  });

  it('exibe tendências sem listas da comunidade e aplica filtro por formato', async () => {
    render(<TendenciasPage />);

    expect(await screen.findByRole('heading', { name: 'Tendências' })).toBeInTheDocument();
    expect(await screen.findByText('Matrix')).toBeInTheDocument();
    expect(screen.getByText('340 assistindo')).toBeInTheDocument();
    expect(screen.queryByText('Clássicos Sci-Fi')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Listas da comunidade' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Filmes' }));
    await waitFor(() => {
      expect(getTrendsMock).toHaveBeenLastCalledWith({
        type: 'MOVIE',
        category: 'ALL',
        limit: 12,
      });
    });
  });

  it('exibe baldes de pipoca e visto/gostei/não gostei para título disponível em Tendências', async () => {
    render(<TendenciasPage />);

    await screen.findByText('Matrix');
    fireEvent.click(screen.getByRole('button', { name: 'Ações rápidas para Matrix' }));

    expect(await screen.findByRole('dialog', { name: 'Ações rápidas para Matrix' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '5 baldes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Visto' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gostei' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Não gostei' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '5 baldes' }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(101, {
        isWatched: true,
        rating: 5,
        liked: true,
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Não gostei' }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(101, {
        isWatched: true,
        liked: false,
      });
    });
  });

  it('exibe alerta de lançamento e Watchlist para título ainda não lançado em Tendências', async () => {
    render(<TendenciasPage />);

    await screen.findByText('Futuro Épico');
    fireEvent.click(screen.getByRole('button', { name: 'Ações rápidas para Futuro Épico' }));

    expect(
      await screen.findByRole('dialog', { name: 'Ações rápidas para Futuro Épico' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ativar alerta de lançamento' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Adicionar à Watchlist' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '5 baldes' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ativar alerta de lançamento' }));
    await waitFor(() => {
      expect(activateReleaseAlertMock).toHaveBeenCalledWith(202);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar à Watchlist' }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(202, { inWishlist: true });
    });
  });
});
