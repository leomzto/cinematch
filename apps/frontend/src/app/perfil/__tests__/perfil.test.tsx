import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PerfilPage from '../page';

const getStatsOverviewMock = vi.fn();
const getLibraryMock = vi.fn();
const getCollectionsMock = vi.fn();
const getFavoriteCoversMock = vi.fn();
const checkUsernameAvailabilityMock = vi.fn();
const changePasswordMock = vi.fn();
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
      avatarUrl: 'https://cdn.cinematch.dev/avatar.webp',
      coverUrl: 'https://cdn.cinematch.dev/cover.webp',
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
    changePassword: (...args: unknown[]) => changePasswordMock(...args),
  };
});

describe('PerfilPage', () => {
  beforeEach(() => {
    getStatsOverviewMock.mockReset();
    getLibraryMock.mockReset();
    getCollectionsMock.mockReset();
    getFavoriteCoversMock.mockReset();
    checkUsernameAvailabilityMock.mockReset();
    changePasswordMock.mockReset();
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

  it('exibe nome, @username real, KPIs, capa dos favoritos, 12 avatares nativos, edição e troca de senha', async () => {
    render(<PerfilPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Meu perfil' })).toBeInTheDocument();
    expect(screen.getByText('Marina Silva')).toBeInTheDocument();
    expect(screen.getByText(/@marina_cine/i)).toBeInTheDocument();
    expect(await screen.findByText('Chegada')).toBeInTheDocument();
    expect(screen.getByAltText('Foto de perfil de Marina Silva')).toHaveAttribute(
      'src',
      'https://cdn.cinematch.dev/avatar.webp',
    );
    expect(screen.getByAltText('Capa do perfil')).toHaveAttribute(
      'src',
      'https://cdn.cinematch.dev/cover.webp',
    );

    // 1. Seletor de capa restrito aos favoritos
    fireEvent.click(screen.getByRole('button', { name: /Alterar capa/i }));
    const coverDialog = await screen.findByRole('dialog');
    expect(coverDialog).toHaveTextContent('Escolher capa dos favoritos');
    fireEvent.click(await screen.findByRole('button', { name: /Chegada/i }));
    await waitFor(() => {
      expect(updateProfileMock).toHaveBeenCalledWith({
        coverUrl: 'https://image.tmdb.org/t/p/w1280/arrival-bg.jpg',
      });
    });

    // 2. Seletor de avatares nativos (>= 10 opções)
    fireEvent.click(screen.getByRole('button', { name: /Alterar foto de perfil/i }));
    const avatarDialog = await screen.findByRole('dialog');
    expect(avatarDialog).toHaveTextContent(/Avatares Nativos \(12\)/i);
    fireEvent.click(screen.getByRole('button', { name: 'Selecionar avatar Claquete Noir' }));
    await waitFor(() => {
      expect(updateProfileMock).toHaveBeenCalledWith({
        avatarUrl: '/avatars/clapperboard.svg',
      });
    });

    // 3. Modal de alteração de senha direto na página de perfil
    fireEvent.click(screen.getByRole('button', { name: /Alterar senha/i }));
    const pwdDialog = await screen.findByRole('dialog');
    expect(pwdDialog).toHaveTextContent('Alterar senha');
    fireEvent.change(screen.getByLabelText('Senha atual'), { target: { value: 'SenhaAntiga1' } });
    fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: 'NovaSenha123!' } });
    fireEvent.change(screen.getByLabelText('Confirmar nova senha'), { target: { value: 'NovaSenha123!' } });
    changePasswordMock.mockResolvedValue({ ok: true });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
    await waitFor(() => {
      expect(changePasswordMock).toHaveBeenCalledWith({
        currentPassword: 'SenhaAntiga1',
        newPassword: 'NovaSenha123!',
        confirmPassword: 'NovaSenha123!',
      });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Fechar janela' }));

    // 4. Edição de @username no Perfil
    fireEvent.click(screen.getByRole('button', { name: /Editar perfil/i }));
    expect(await screen.findByLabelText('@username')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('@username'), { target: { value: 'novo_handle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar perfil' }));
    await waitFor(() => {
      expect(updateProfileMock).toHaveBeenCalledWith(
        expect.objectContaining({ username: 'novo_handle' }),
      );
    });
  });

  it('orienta favoritar títulos quando usuário não possui favoritos para capa', async () => {
    getFavoriteCoversMock.mockResolvedValueOnce([]);
    render(<PerfilPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Meu perfil' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Alterar capa/i }));
    expect(
      await screen.findByText(/Você ainda não tem favoritos com imagem de capa/i),
    ).toBeInTheDocument();
  });
});
