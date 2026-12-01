import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BibliotecaPage from '../page';

const getLibraryMock = vi.fn();
const updateLibraryItemMock = vi.fn();
const removeWatchedMock = vi.fn();
const drawWishlistMock = vi.fn();
const exportLibraryMock = vi.fn();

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
    drawWishlist: (...args: unknown[]) => drawWishlistMock(...args),
    exportLibrary: (...args: unknown[]) => exportLibraryMock(...args),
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
    drawWishlistMock.mockReset();
    exportLibraryMock.mockReset();

    getLibraryMock.mockResolvedValue({
      items: [WATCHED_MOVIE_ITEM],
      total: 1,
    });
  });

  it('mostra nota principal separada da média das sessões (N2/T3), escala de 6 baldes e não exibe Exportar CSV', async () => {
    updateLibraryItemMock.mockResolvedValue({});

    render(<BibliotecaPage />);

    expect(await screen.findByText('Matrix')).toBeInTheDocument();
    expect(screen.getByText(/4\.5\/6 baldes/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Exportar CSV/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Exportar JSON/i })).toBeInTheDocument();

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

  it('sorteia título da Watchlist (RF191) ao clicar em Sortear da Watchlist', async () => {
    drawWishlistMock.mockResolvedValueOnce({
      ...WATCHED_MOVIE_ITEM.content,
      id: 300,
      title: 'Interestelar',
    });

    render(<BibliotecaPage />);
    expect(await screen.findByText('Matrix')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Sortear da Watchlist/i }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Título sorteado da Watchlist!');
    expect(dialog).toHaveTextContent('Interestelar');
  });

  it('separa Assistidos com tags Gostei e Não gostei e filtra por reação', async () => {
    getLibraryMock.mockResolvedValue({
      items: [
        WATCHED_MOVIE_ITEM,
        {
          ...WATCHED_MOVIE_ITEM,
          content: { ...WATCHED_MOVIE_ITEM.content, id: 201, title: 'Filme Ruim' },
          liked: false,
        },
      ],
      total: 2,
    });

    render(<BibliotecaPage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Minha Biblioteca' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Watchlist' })).toBeInTheDocument();
    expect(screen.getByText('Matrix')).toBeInTheDocument();
    expect(screen.getByText('Filme Ruim')).toBeInTheDocument();

    const reactionFilter = within(
      screen.getByLabelText('Filtrar assistidos por Gostei ou Não gostei'),
    );
    fireEvent.click(reactionFilter.getByRole('button', { name: 'Não gostei' }));
    expect(screen.queryByText('Matrix')).not.toBeInTheDocument();
    expect(screen.getByText('Filme Ruim')).toBeInTheDocument();
  });

  it('exige escolher Gostei ou Não gostei ao marcar item não assistido como Assistido', async () => {
    const wishlistItem = {
      ...WATCHED_MOVIE_ITEM,
      content: { ...WATCHED_MOVIE_ITEM.content, id: 205, title: 'Duna' },
      isWatched: false,
      watchedAddedAt: null,
      inWishlist: true,
      wishlistAddedAt: '2026-01-10T10:00:00Z',
      isFavorite: false,
      liked: null,
    };

    getLibraryMock.mockResolvedValue({
      items: [wishlistItem],
      total: 1,
    });
    updateLibraryItemMock.mockResolvedValue({});

    render(<BibliotecaPage />);
    fireEvent.click(screen.getByRole('tab', { name: 'Watchlist' }));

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
});
