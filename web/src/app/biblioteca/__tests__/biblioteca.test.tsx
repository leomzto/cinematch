import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BibliotecaPage from '../page';

const getLibraryMock = vi.fn();
const updateLibraryItemMock = vi.fn();
const removeWatchedMock = vi.fn();

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    settings: { listViewMode: 'GRID' },
    setSettingsState: vi.fn(),
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getLibrary: (...args: unknown[]) => getLibraryMock(...args),
    updateLibraryItem: (...args: unknown[]) => updateLibraryItemMock(...args),
    removeWatchedFromLibrary: (...args: unknown[]) => removeWatchedMock(...args),
  };
});

const WATCHED_MOVIE_ITEM = {
  content: {
    id: 200,
    type: 'MOVIE' as const,
    tmdbId: 603,
    title: 'Matrix',
    originalTitle: 'The Matrix',
    overview: 'Realidade simulada.',
    releaseYear: 1999,
    releaseDate: '1999-03-31',
    status: 'RELEASED',
    runtimeMinutes: 136,
    posterPath: '/matrix.jpg',
    backdropPath: null,
    tmdbRating: 8.2,
    tmdbVoteCount: 25000,
    imdbRating: 8.7,
    effectiveBrAge: 14,
    genres: [{ id: 28, name: 'Ação' }],
  },
  isWatched: true,
  watchedAddedAt: '2026-01-10T10:00:00Z',
  inWishlist: false,
  wishlistAddedAt: null,
  isFavorite: true,
  favoriteAddedAt: '2026-01-10T10:00:00Z',
  liked: true,
  rating: null,
  effectiveRating: 4.5,
  sessionAverageRating: 4.5,
  note: null,
};

describe('BibliotecaPage', () => {
  beforeEach(() => {
    getLibraryMock.mockReset();
    updateLibraryItemMock.mockReset();
    removeWatchedMock.mockReset();

    getLibraryMock.mockResolvedValue({
      items: [WATCHED_MOVIE_ITEM],
      total: 1,
    });
  });

  it('mostra nota principal separada da média das sessões (N2/T3), escala de 6 baldes e não exibe exportar/watchlist', async () => {
    updateLibraryItemMock.mockResolvedValue({});

    render(<BibliotecaPage />);

    expect(await screen.findByText('Matrix')).toBeInTheDocument();
    expect(screen.getByText(/4\.5\/6 baldes/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Exportar CSV/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Exportar JSON/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sortear da Watchlist/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Watchlist' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '6 baldes' }));

    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(200, { rating: 6 });
    });

    // Alterna manualmente para Não gostei preservando nota 6 (índice 0 é o filtro de reação, índice 1 é o botão do card)
    const dislikeButtons = screen.getAllByRole('button', { name: 'Não gostei' });
    fireEvent.click(dislikeButtons[1]);
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenLastCalledWith(200, {
        isWatched: true,
        liked: false,
      });
    });
    expect(screen.getByRole('button', { name: '6 baldes' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('exige confirmação N5 ao remover filme de Assistidos preservando sessões, notas e perguntando sobre Favoritos', async () => {
    removeWatchedMock.mockResolvedValue({});

    render(<BibliotecaPage />);
    expect(await screen.findByText('Matrix')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Assistido' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/Remover de Assistidos\?/i);
    expect(dialog).toHaveTextContent(/sessões de visualização/i);
    expect(dialog).toHaveTextContent(/Favoritos/i);

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar remoção' }));

    await waitFor(() => {
      expect(removeWatchedMock).toHaveBeenCalledWith(200, { removeFromFavorites: false });
    });
  });

  it('separa Assistidos com tags Gostei e Não gostei, mostra apenas abas Assistidos e Favoritos e filtra por reação', async () => {
    const badMovie = {
      ...WATCHED_MOVIE_ITEM,
      content: { ...WATCHED_MOVIE_ITEM.content, id: 201, title: 'Filme Ruim' },
      liked: false,
    };

    getLibraryMock.mockImplementation(async (params?: { liked?: boolean }) => {
      if (params?.liked === false) {
        return {
          items: [badMovie],
          total: 1,
          counts: { all: 1, movie: 1, series: 0 },
        };
      }
      return {
        items: [WATCHED_MOVIE_ITEM, badMovie],
        total: 2,
        counts: { all: 2, movie: 2, series: 0 },
      };
    });

    render(<BibliotecaPage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Minha coleção' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Assistidos' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Favoritos' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Watchlist' })).not.toBeInTheDocument();
    expect(screen.getByText('Matrix')).toBeInTheDocument();
    expect(screen.getByText('Filme Ruim')).toBeInTheDocument();

    const reactionFilter = within(
      screen.getByLabelText('Filtrar assistidos por Gostei ou Não gostei'),
    );
    fireEvent.click(reactionFilter.getByRole('button', { name: 'Não gostei' }));

    await waitFor(() => {
      expect(getLibraryMock).toHaveBeenCalledWith(
        expect.objectContaining({ liked: false }),
      );
    });
    expect(await screen.findByText('Filme Ruim')).toBeInTheDocument();
    expect(screen.queryByText('Matrix')).not.toBeInTheDocument();
  });

  it('exige escolher Gostei ou Não gostei ao marcar favorito não assistido como Assistido', async () => {
    const favoriteItem = {
      ...WATCHED_MOVIE_ITEM,
      content: { ...WATCHED_MOVIE_ITEM.content, id: 205, title: 'Duna' },
      isWatched: false,
      watchedAddedAt: null,
      inWishlist: false,
      wishlistAddedAt: null,
      isFavorite: true,
      liked: null,
    };

    getLibraryMock.mockResolvedValue({
      items: [favoriteItem],
      total: 1,
    });
    updateLibraryItemMock.mockResolvedValue({});

    render(<BibliotecaPage />);
    fireEvent.click(screen.getByRole('tab', { name: 'Favoritos' }));

    expect(await screen.findByText('Duna')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Assistido' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/Você gostou deste título\?/i);
    expect(updateLibraryItemMock).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Gostei' }));

    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(205, {
        isWatched: true,
        liked: true,
      });
    });
  });

  it('foca o campo de busca ao pressionar "/" e aplica preset "5–6 baldes"', async () => {
    render(<BibliotecaPage />);

    expect(await screen.findByText('Matrix')).toBeInTheDocument();
    const searchInput = screen.getByLabelText('Pesquisar filmes e séries na coleção');
    expect(document.activeElement).not.toBe(searchInput);

    fireEvent.keyDown(window, { key: '/' });
    expect(document.activeElement).toBe(searchInput);

    fireEvent.click(screen.getByRole('button', { name: '5–6 baldes' }));
    await waitFor(() => {
      expect(getLibraryMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ minRating: 5 }),
      );
    });

    // Escape focado no input de busca limpa apenas o texto sem perder o filtro "5–6 baldes"
    searchInput.focus();
    fireEvent.change(searchInput, { target: { value: 'Mat' } });
    expect((searchInput as HTMLInputElement).value).toBe('Mat');

    fireEvent.keyDown(searchInput, { key: 'Escape' });
    expect((searchInput as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: '5–6 baldes' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
