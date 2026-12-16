import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ConteudoDetailPage from '../page';

const getContentDetailMock = vi.fn();
const getRelatedContentsMock = vi.fn();
const updateLibraryItemMock = vi.fn();
const removeWatchedMock = vi.fn();

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: '101' }),
  useRouter: () => ({ push: vi.fn() }),
}));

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
    getContentDetail: (...args: unknown[]) => getContentDetailMock(...args),
    getRelatedContents: (...args: unknown[]) => getRelatedContentsMock(...args),
    updateLibraryItem: (...args: unknown[]) => updateLibraryItemMock(...args),
    removeWatchedFromLibrary: (...args: unknown[]) => removeWatchedMock(...args),
  };
});

function makeDetail(overrides?: {
  isWatched?: boolean;
  liked?: boolean | null;
  rating?: number | null;
}) {
  return {
    id: 101,
    type: 'MOVIE' as const,
    tmdbId: 550,
    title: 'Clube da Luta',
    originalTitle: 'Fight Club',
    overview: 'Um clássico sobre identidade.',
    releaseYear: 1999,
    releaseDate: '1999-10-15',
    status: 'RELEASED',
    runtimeMinutes: 139,
    posterPath: '/p1.jpg',
    backdropPath: null,
    tmdbRating: 8.4,
    tmdbVoteCount: 28000,
    traktRating: 8.6,
    traktVotes: 42000,
    imdbRating: 8.8,
    effectiveBrAge: 18,
    genres: [{ id: 18, name: 'Drama' }],
    certifications: [],
    credits: [],
    availability: [],
    videos: [],
    sessions: [],
    franchises: [],
    userState: {
      isWatched: overrides?.isWatched ?? false,
      inWishlist: false,
      isFavorite: false,
      liked: overrides?.liked ?? null,
      rating: overrides?.rating ?? null,
      note: null,
      watchedAddedAt: null,
      wishlistAddedAt: null,
      favoriteAddedAt: null,
      ratedAt: null,
    },
  };
}

describe('ConteudoDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getRelatedContentsMock.mockResolvedValue([]);
    updateLibraryItemMock.mockResolvedValue({});
    removeWatchedMock.mockResolvedValue({});
  });

  it('marca como assistido automaticamente ao clicar em Gostei ou Não gostei', async () => {
    getContentDetailMock
      .mockResolvedValueOnce(makeDetail({ isWatched: false, liked: null }))
      .mockResolvedValueOnce(makeDetail({ isWatched: true, liked: true }))
      .mockResolvedValueOnce(makeDetail({ isWatched: true, liked: false }));

    render(<ConteudoDetailPage />);
    expect(await screen.findByRole('heading', { name: 'Clube da Luta' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Gostei' }));

    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(101, {
        isWatched: true,
        liked: true,
      });
    });

    // Agora já assistido e Gostei marcado: alternar para Não gostei preserva isWatched: true
    fireEvent.click(await screen.findByRole('button', { name: 'Não gostei' }));

    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenLastCalledWith(101, {
        isWatched: true,
        liked: false,
      });
    });
  });

  it('exige escolher Gostei ou Não gostei ao clicar em Marcar assistido', async () => {
    getContentDetailMock
      .mockResolvedValueOnce(makeDetail({ isWatched: false, liked: null }))
      .mockResolvedValueOnce(makeDetail({ isWatched: true, liked: false }));

    render(<ConteudoDetailPage />);
    expect(await screen.findByRole('heading', { name: 'Clube da Luta' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Marcar assistido/i }));

    // Modal obrigatório abre e nada foi salvo ainda
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/Você gostou deste título\?/i);
    expect(updateLibraryItemMock).not.toHaveBeenCalled();

    // Cancelar não salva
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(updateLibraryItemMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Reabre e confirma "Não gostei"
    fireEvent.click(screen.getByRole('button', { name: /Marcar assistido/i }));
    const reopened = await screen.findByRole('dialog');
    fireEvent.click(within(reopened).getByRole('button', { name: 'Não gostei' }));

    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(101, {
        isWatched: true,
        liked: false,
      });
    });
  });

  it('não remove a tag Gostei/Não gostei enquanto o título permanecer como Assistido', async () => {
    getContentDetailMock.mockResolvedValue(makeDetail({ isWatched: true, liked: true }));

    render(<ConteudoDetailPage />);
    expect(await screen.findByRole('heading', { name: 'Clube da Luta' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Gostei' }));

    expect(updateLibraryItemMock).not.toHaveBeenCalled();
    expect(
      await screen.findByText(/Títulos assistidos mantêm a tag Gostei ou Não gostei/i),
    ).toBeInTheDocument();
  });

  it('exibe escala de 6 baldes e permite alternar Gostei manualmente preservando a nota atual', async () => {
    getContentDetailMock
      .mockResolvedValueOnce(makeDetail({ isWatched: true, liked: false, rating: 2 }))
      .mockResolvedValueOnce(makeDetail({ isWatched: true, liked: true, rating: 2 }))
      .mockResolvedValueOnce(makeDetail({ isWatched: true, liked: true, rating: 6 }));

    render(<ConteudoDetailPage />);
    expect(await screen.findByText('Nota principal (1–6 baldes)')).toBeInTheDocument();

    // Alterna manualmente para Gostei mesmo com nota 2
    fireEvent.click(screen.getByRole('button', { name: 'Gostei' }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(101, {
        isWatched: true,
        liked: true,
      });
    });

    // Avalia com 6 baldes
    fireEvent.click(screen.getByRole('button', { name: '6 baldes' }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenLastCalledWith(101, { rating: 6 });
    });
  });

  it('exibe serviços da Watchmode com links diretos web_url e logos oficiais', async () => {
    const base = makeDetail({ isWatched: false });
    getContentDetailMock.mockResolvedValueOnce({
      ...base,
      availability: [
        {
          providerId: 203,
          providerName: 'Netflix',
          logoPath: 'https://cdn.watchmode.com/provider_logos/netflix_100px.png',
          country: 'BR',
          kind: 'SUBSCRIPTION',
          webUrl: 'https://www.netflix.com/watch/20557937',
          format: '4K',
          price: null,
          checkedAt: '2026-12-02T00:00:00.000Z',
        },
        {
          providerId: 349,
          providerName: 'AppleTV',
          logoPath: 'https://cdn.watchmode.com/provider_logos/appletv_100px.png',
          country: 'BR',
          kind: 'RENT',
          webUrl: 'https://tv.apple.com/br/movie/fight-club/123',
          format: 'HD',
          price: 14.9,
          checkedAt: '2026-12-02T00:00:00.000Z',
        },
      ],
    });

    const { container } = render(<ConteudoDetailPage />);
    expect(await screen.findByText('Onde assistir (BR)')).toBeInTheDocument();
    expect(screen.getByText('Trakt')).toBeInTheDocument();
    expect(screen.getByText('8.6')).toBeInTheDocument();

    const netflixLink = screen.getByRole('link', { name: /Netflix/i });
    expect(netflixLink).toHaveAttribute('href', 'https://www.netflix.com/watch/20557937');
    expect(netflixLink).toHaveAttribute('target', '_blank');
    expect(netflixLink).toHaveAttribute('rel', 'noopener noreferrer');

    const appleLink = screen.getByRole('link', { name: /AppleTV/i });
    expect(appleLink).toHaveAttribute('href', 'https://tv.apple.com/br/movie/fight-club/123');
    expect(screen.getByText('R$ 14,90')).toBeInTheDocument();
    expect(
      container.querySelector('img[src="https://cdn.watchmode.com/provider_logos/netflix_100px.png"]'),
    ).toBeInTheDocument();
  });
});
