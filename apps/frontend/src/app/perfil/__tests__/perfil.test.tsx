import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PerfilPage from '../page';

const getStatsOverviewMock = vi.fn();
const getLibraryMock = vi.fn();
const getCollectionsMock = vi.fn();

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    user: {
      id: 'u1',
      email: 'marina@cinematch.dev',
      displayName: 'Marina Silva',
      avatarUrl: 'https://cdn.cinematch.dev/avatar.webp',
      coverUrl: 'https://cdn.cinematch.dev/cover.webp',
      createdAt: '2026-01-15T10:00:00Z',
    },
    updateProfile: vi.fn(),
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getStatsOverview: (...args: unknown[]) => getStatsOverviewMock(...args),
    getLibrary: (...args: unknown[]) => getLibraryMock(...args),
    getCollections: (...args: unknown[]) => getCollectionsMock(...args),
  };
});

describe('PerfilPage', () => {
  beforeEach(() => {
    getStatsOverviewMock.mockReset();
    getLibraryMock.mockReset();
    getCollectionsMock.mockReset();
  });

  it('exibe nome do usuário, KPIs de repertório, favoritos e links rápidos', async () => {
    getStatsOverviewMock.mockResolvedValue({
      year: 2026,
      yearTotals: { watchedMovies: 14, watchedSeries: 3, totalSessions: 20, totalWatchMinutes: 2100 },
      totals: { watchedMovies: 42, watchedSeries: 7, favoritesCount: 8, wishlistCount: 5 },
      topGenres: [
        { name: 'Drama', count: 12 },
        { name: 'Ficção científica', count: 9 },
      ],
    });
    getLibraryMock.mockResolvedValue({
      items: [
        {
          id: 'fav-1',
          userId: 'u1',
          contentId: 701,
          isWatched: true,
          inWishlist: false,
          isFavorite: true,
          liked: true,
          rating: 6,
          content: {
            id: 701,
            tmdbId: 7010,
            type: 'MOVIE',
            title: 'Chegada',
            releaseYear: 2016,
            posterPath: '/arrival.jpg',
            backdropPath: '/arrival-bg.jpg',
            genres: [{ id: 1, name: 'Ficção científica' }],
          },
        },
      ],
      total: 1,
    });
    getCollectionsMock.mockResolvedValue([{ id: 'col-1', name: 'Favoritos' }]);

    render(<PerfilPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Meu perfil' })).toBeInTheDocument();
    expect(screen.getByText('Marina Silva')).toBeInTheDocument();
    expect(await screen.findByText('Chegada')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getByAltText('Foto de perfil de Marina Silva')).toHaveAttribute(
      'src',
      'https://cdn.cinematch.dev/avatar.webp',
    );
    expect(screen.getByAltText('Capa do perfil')).toHaveAttribute(
      'src',
      'https://cdn.cinematch.dev/cover.webp',
    );
    expect(screen.getByRole('button', { name: /Alterar capa/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Alterar foto de perfil/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Editar perfil/i })).toHaveAttribute(
      'href',
      '/configuracoes',
    );
  });
});
