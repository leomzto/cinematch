import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PersonProfileModal } from '../PersonProfileModal';

const pushMock = vi.fn();
const getSearchPersonMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getSearchPerson: (...args: unknown[]) => getSearchPersonMock(...args),
  };
});

describe('PersonProfileModal', () => {
  beforeEach(() => {
    pushMock.mockReset();
    getSearchPersonMock.mockReset();
  });

  it('exibe biografia, função principal, abas separadas de Filmes e Séries e badges Watchlist/Assistido', async () => {
    getSearchPersonMock.mockResolvedValue({
      id: 42,
      tmdbId: 525,
      name: 'Denis Villeneuve',
      profilePath: '/denis.jpg',
      biography: 'Cineasta canadense renomado por Duna e A Chegada.',
      knownForDepartment: 'Directing',
      movies: [
        {
          id: 101,
          tmdbId: 329865,
          type: 'MOVIE',
          title: 'A Chegada',
          releaseYear: 2016,
          posterPath: '/arrival.jpg',
          tmdbRating: 7.9,
          role: 'DIRECTOR',
          character: null,
          job: 'Director',
          userState: {
            isWatched: true,
            inWishlist: false,
            isFavorite: true,
            liked: true,
            rating: 6,
            effectiveRating: 6,
          },
        },
      ],
      series: [
        {
          id: 202,
          tmdbId: 90228,
          type: 'SERIES',
          title: 'Duna: A Profecia',
          releaseYear: 2024,
          posterPath: '/dune-prophecy.jpg',
          tmdbRating: 7.4,
          role: 'PRODUCER',
          character: null,
          job: 'Executive Producer',
          userState: {
            isWatched: false,
            inWishlist: true,
            isFavorite: false,
            liked: null,
            rating: null,
            effectiveRating: null,
          },
        },
      ],
    });

    const onClose = vi.fn();
    render(<PersonProfileModal personId={42} initialName="Denis Villeneuve" onClose={onClose} />);

    expect(await screen.findByText('Cineasta canadense renomado por Duna e A Chegada.')).toBeInTheDocument();
    expect(screen.getAllByText('Direção').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: /Filmes \(1\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Séries \(1\)/i })).toBeInTheDocument();

    expect(screen.getByText('A Chegada')).toBeInTheDocument();
    expect(screen.getByText('Assistido')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Séries \(1\)/i }));
    expect(screen.getByText('Duna: A Profecia')).toBeInTheDocument();
    expect(screen.getByText('Na Watchlist')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Duna: A Profecia'));
    expect(onClose).toHaveBeenCalled();
    expect(pushMock).toHaveBeenCalledWith('/conteudo/202');
  });
});
