import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SorteioPage from '../page';

const drawWishlistWithFiltersMock = vi.fn();
const getGenresMock = vi.fn();
const updateLibraryItemMock = vi.fn();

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
    drawWishlistWithFilters: (...args: unknown[]) => drawWishlistWithFiltersMock(...args),
    getGenres: (...args: unknown[]) => getGenresMock(...args),
    updateLibraryItem: (...args: unknown[]) => updateLibraryItemMock(...args),
  };
});

describe('SorteioPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getGenresMock.mockResolvedValue([
      { id: 28, name: 'Ação' },
      { id: 35, name: 'Comédia' },
    ]);
  });

  it('aplica filtros e sorteia título da Wishlist com ação rápida de assistir', async () => {
    drawWishlistWithFiltersMock.mockResolvedValue({
      totalCandidates: 5,
      item: {
        id: 88,
        type: 'MOVIE',
        tmdbId: 888,
        title: 'Mad Max: Estrada da Fúria',
        originalTitle: 'Mad Max: Fury Road',
        overview: 'Perseguição épica no deserto.',
        releaseYear: 2015,
        releaseDate: '2015-05-15',
        status: 'RELEASED',
        runtimeMinutes: 120,
        posterPath: '/madmax.jpg',
        backdropPath: null,
        tmdbRating: 8.1,
        tmdbVoteCount: 20000,
        imdbRating: 8.1,
        effectiveBrAge: 16,
        genres: [{ id: 28, name: 'Ação' }],
      },
    });
    updateLibraryItemMock.mockResolvedValue({});

    render(<SorteioPage />);

    const actionChip = await screen.findByRole('button', { name: 'Ação' });
    fireEvent.click(actionChip);
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'MOVIE' } });
    fireEvent.change(screen.getByLabelText('Classificação máxima BR (N7)'), {
      target: { value: '16' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Até 120 min' }));

    fireEvent.click(screen.getByRole('button', { name: /Sortear da Watchlist/i }));

    await waitFor(() => {
      expect(drawWishlistWithFiltersMock).toHaveBeenCalledWith({
        type: 'MOVIE',
        genreIds: [28],
        maxBrAge: 16,
        maxRuntimeMinutes: 120,
      });
    });

    expect(await screen.findByText('Mad Max: Estrada da Fúria')).toBeInTheDocument();
    expect(screen.getByText(/Sorteado entre 5 candidatos/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Marcar como assistido/i }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/Você gostou deste título\?/i);
    expect(updateLibraryItemMock).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Gostei' }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(88, {
        isWatched: true,
        liked: true,
      });
    });
  });
});
