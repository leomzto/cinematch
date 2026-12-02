import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PerfilPage from '../page';

const getStatsOverviewMock = vi.fn();
const getLibraryMock = vi.fn();
const getCollectionsMock = vi.fn();
const getFavoriteCoversMock = vi.fn();
const checkUsernameAvailabilityMock = vi.fn();
const updateProfileMock = vi.fn();

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    user: {
      id: 'u1',
      email: 'marina@cinematch.dev',
      username: 'marina_cine',
      displayName: 'Marina Silva',
      bio: 'Curadora de ficção científica e dramas',
      socialLinks: { instagram: '@marina_cine', letterboxd: 'marina_cine' },
      isPrivateProfile: false,
      shareActivity: true,
      followersCount: 4,
      followingCount: 9,
      avatarUrl: '/avatars/clapperboard.svg',
      coverUrl: 'https://cdn.cinematch.dev/cover.webp',
      coverPositionX: 35,
      coverPositionY: 75,
      createdAt: '2026-01-15T10:00:00Z',
    },
    updateProfile: updateProfileMock,
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getStatsOverview: (...args: unknown[]) => getStatsOverviewMock(...args),
    getLibrary: (...args: unknown[]) => getLibraryMock(...args),
    getCollections: (...args: unknown[]) => getCollectionsMock(...args),
    getFavoriteCovers: (...args: unknown[]) => getFavoriteCoversMock(...args),
    checkUsernameAvailability: (...args: unknown[]) => checkUsernameAvailabilityMock(...args),
  };
});

describe('PerfilPage', () => {
  beforeEach(() => {
    getStatsOverviewMock.mockReset();
    getLibraryMock.mockReset();
    getCollectionsMock.mockReset();
    getFavoriteCoversMock.mockReset();
    checkUsernameAvailabilityMock.mockReset();
    updateProfileMock.mockReset();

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
    getFavoriteCoversMock.mockResolvedValue([
      {
        contentId: 701,
        title: 'Chegada',
        type: 'MOVIE',
        releaseYear: 2016,
        backdropPath: '/arrival-bg.jpg',
        posterPath: '/arrival.jpg',
        imageUrl: 'https://image.tmdb.org/t/p/w1280/arrival-bg.jpg',
      },
    ]);
    checkUsernameAvailabilityMock.mockResolvedValue({ username: 'novo_handle', available: true, own: false });
    updateProfileMock.mockResolvedValue({});
  });

  it('exibe fallback de avatar legado, aplica object-position da capa, omite Alterar senha e testa DiceBear + reposicionamento', async () => {
    render(<PerfilPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Meu perfil' })).toBeInTheDocument();
    expect(screen.getByText('Marina Silva')).toBeInTheDocument();
    expect(screen.getAllByText(/@marina_cine/i).length).toBeGreaterThan(0);
    expect(screen.getByText('Curadora de ficção científica e dramas')).toBeInTheDocument();
    expect((await screen.findAllByText('Chegada')).length).toBeGreaterThan(0);

    // Botão Alterar senha NÃO deve existir na tela de Perfil
    expect(screen.queryByRole('button', { name: /Alterar senha/i })).not.toBeInTheDocument();

    // Avatar legado cai com segurança no fallback DiceBear local
    expect(screen.getByAltText('Foto de perfil de Marina Silva')).toHaveAttribute(
      'src',
      '/avatars/notionists-noir.svg',
    );
    const coverImg = screen.getByAltText('Capa do perfil');
    expect(coverImg).toHaveAttribute('src', 'https://cdn.cinematch.dev/cover.webp');
    expect(coverImg).toHaveStyle({ objectPosition: '35% 75%' });

    // 1. Seletor de capa restrito aos favoritos com reposicionamento X/Y
    fireEvent.click(screen.getByRole('button', { name: /Alterar \/ reposicionar capa/i }));
    const coverDialog = await screen.findByRole('dialog');
    expect(coverDialog).toHaveTextContent('Capa e enquadramento do perfil');
    fireEvent.click(await within(coverDialog).findByRole('button', { name: /Chegada/i }));
    fireEvent.change(screen.getByLabelText('Posição horizontal da capa'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('Posição vertical da capa'), { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar capa e enquadramento' }));
    await waitFor(() => {
      expect(updateProfileMock).toHaveBeenCalledWith({
        coverUrl: 'https://image.tmdb.org/t/p/w1280/arrival-bg.jpg',
        coverPositionX: 20,
        coverPositionY: 80,
      });
    });

    // 2. Seletor de avatares nativos DiceBear (12 opções)
    fireEvent.click(screen.getByRole('button', { name: /Alterar foto de perfil/i }));
    const avatarDialog = await screen.findByRole('dialog');
    expect(avatarDialog).toHaveTextContent(/Avatares Nativos \(12\)/i);
    expect(avatarDialog).toHaveTextContent('Croodles');
    expect(avatarDialog).toHaveTextContent('Notionists');
    expect(avatarDialog).toHaveTextContent('Lorelei');
    fireEvent.click(screen.getByRole('button', { name: 'Selecionar avatar Cinéfilo Traço' }));
    await waitFor(() => {
      expect(updateProfileMock).toHaveBeenCalledWith({
        avatarUrl: '/avatars/croodles-cinefilo.svg',
      });
    });

    // 3. Edição de @username, bio e privacidade no Perfil
    fireEvent.click(screen.getByRole('button', { name: /Editar perfil/i }));
    expect(await screen.findByLabelText('@username')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('@username'), { target: { value: 'novo_handle' } });
    expect(await screen.findByText(/@novo_handle disponível/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Biografia'), { target: { value: 'Nova bio de cinema' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Perfil privado' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar perfil' }));
    await waitFor(() => {
      expect(updateProfileMock).toHaveBeenCalledWith(
        expect.objectContaining({
          username: 'novo_handle',
          bio: 'Nova bio de cinema',
          isPrivateProfile: true,
        }),
      );
    });

    // 4. Cartão para compartilhar
    fireEvent.click(screen.getByRole('button', { name: /Abrir cartão para compartilhar/i }));
    expect(
      await screen.findByRole('heading', { name: 'Seu cartão para compartilhar' }),
    ).toBeInTheDocument();
  });

  it('orienta favoritar títulos quando usuário não possui favoritos para capa', async () => {
    getFavoriteCoversMock.mockResolvedValueOnce([]);
    render(<PerfilPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Meu perfil' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /reposicionar capa/i }));
    expect(
      await screen.findByText(/Você ainda não tem favoritos com imagem de capa/i),
    ).toBeInTheDocument();
  });
});
