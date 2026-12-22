import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QuickActionsSheet } from '../QuickActionsSheet';
import type { ContentCardDto } from '@/lib/types';

const updateLibraryItemMock = vi.fn();
const removeWatchedFromLibraryMock = vi.fn();
const getCollectionsMock = vi.fn();
const addCollectionItemMock = vi.fn();
const removeCollectionItemMock = vi.fn();
const createBlockMock = vi.fn();

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    updateLibraryItem: (...args: unknown[]) => updateLibraryItemMock(...args),
    removeWatchedFromLibrary: (...args: unknown[]) => removeWatchedFromLibraryMock(...args),
    getCollections: (...args: unknown[]) => getCollectionsMock(...args),
    addCollectionItem: (...args: unknown[]) => addCollectionItemMock(...args),
    removeCollectionItem: (...args: unknown[]) => removeCollectionItemMock(...args),
    createBlock: (...args: unknown[]) => createBlockMock(...args),
  };
});

const SAMPLE_ITEM: ContentCardDto = {
  id: 101,
  type: 'MOVIE',
  tmdbId: 693134,
  title: 'Duna: Parte Dois',
  originalTitle: 'Dune: Part Two',
  overview: 'Paul Atreides se une aos Fremen.',
  releaseYear: 2024,
  releaseDate: '2024-03-01',
  status: 'RELEASED',
  runtimeMinutes: 166,
  posterPath: '/duna2.jpg',
  backdropPath: '/duna2-bg.jpg',
  tmdbRating: 8.3,
  tmdbVoteCount: 5200,
  imdbRating: 8.5,
  effectiveBrAge: 14,
  genres: [{ id: 878, name: 'Ficção científica' }],
  userState: {
    isWatched: false,
    inWishlist: false,
    isFavorite: false,
    liked: null,
    rating: null,
    effectiveRating: null,
  },
};

describe('QuickActionsSheet', () => {
  beforeEach(() => {
    updateLibraryItemMock.mockReset().mockResolvedValue({});
    removeWatchedFromLibraryMock.mockReset().mockResolvedValue({});
    getCollectionsMock.mockReset().mockResolvedValue([
      { id: 'col-1', name: 'Sci-Fi Essenciais', previewItems: [] },
    ]);
    addCollectionItemMock.mockReset().mockResolvedValue({});
    removeCollectionItemMock.mockReset().mockResolvedValue({});
    createBlockMock.mockReset().mockResolvedValue({ id: 'blk-1' });
  });

  it('executa marcar assistido, watchlist, favoritos, avaliação em 1-6 baldes, coleções e ocultar', async () => {
    const onClose = vi.fn();
    const onItemUpdated = vi.fn();
    const onHidden = vi.fn();

    render(
      <QuickActionsSheet
        open={true}
        onClose={onClose}
        item={SAMPLE_ITEM}
        onItemUpdated={onItemUpdated}
        onHidden={onHidden}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Duna: Parte Dois' })).toBeInTheDocument();

    // 1. Marcar assistido
    fireEvent.click(screen.getByRole('button', { name: /Marcar assistido/i }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(101, { isWatched: true });
    });

    // 2. Lista de interesse
    fireEvent.click(screen.getByRole('button', { name: /Lista de interesse/i }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(101, { inWishlist: true });
    });

    // 3. Favoritos
    fireEvent.click(screen.getByRole('button', { name: /Favoritos/i }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(101, { isFavorite: true });
    });

    // 4. Avaliar (1–6 baldes)
    fireEvent.click(screen.getByRole('button', { name: /Avaliar/i }));
    fireEvent.click(screen.getByRole('button', { name: '5' }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(101, { isWatched: true, rating: 5, liked: true });
    });

    // 5. Gerenciar coleções e adicionar à coleção
    fireEvent.click(screen.getByRole('button', { name: /Gerenciar listas e coleções/i }));
    const colBtn = await screen.findByRole('button', { name: /Sci-Fi Essenciais/i });
    fireEvent.click(colBtn);
    await waitFor(() => {
      expect(addCollectionItemMock).toHaveBeenCalledWith('col-1', 101);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));

    // 6. Ocultar título
    fireEvent.click(screen.getByRole('button', { name: /Ocultar título/i }));
    await waitFor(() => {
      expect(createBlockMock).toHaveBeenCalledWith({ target: 'CONTENT', contentId: 101 });
      expect(onHidden).toHaveBeenCalledWith(101);
      expect(onClose).toHaveBeenCalled();
    });
  });
});
