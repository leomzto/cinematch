import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CompararPage from '../page';

const replaceMock = vi.fn();
const compareContentsMock = vi.fn();
const searchCatalogMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock }),
  usePathname: () => '/comparar',
  useSearchParams: () => new URLSearchParams('ids=10,20'),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    compareContents: (...args: unknown[]) => compareContentsMock(...args),
    searchCatalog: (...args: unknown[]) => searchCatalogMock(...args),
  };
});

function makeDetail(id: number, title: string) {
  return {
    id,
    type: 'MOVIE' as const,
    tmdbId: id * 10,
    title,
    originalTitle: title,
    overview: null,
    releaseYear: 2024,
    releaseDate: '2024-03-01',
    status: 'RELEASED',
    runtimeMinutes: 150,
    posterPath: `/${id}.jpg`,
    backdropPath: null,
    tmdbRating: 8.3,
    tmdbVoteCount: 5000,
    imdbRating: 8.5,
    metascore: 80,
    rottenTomatoes: 92,
    effectiveBrAge: 14,
    genres: [{ id: 878, name: 'Ficção científica' }],
    certifications: [{ country: 'BR', certification: '14', brEquivalentAge: 14 }],
    videos: [],
    credits: [{ personId: 1, name: 'Timothée Chalamet', profilePath: null, role: 'ACTOR', character: 'Paul', castOrder: 0 }],
    availability: [
      {
        providerId: 8,
        providerName: 'Max',
        logoPath: null,
        country: 'BR',
        kind: 'SUBSCRIPTION' as const,
        checkedAt: '2026-11-29T00:00:00Z',
      },
    ],
    sessions: [],
    sessionAverageRating: null,
    effectiveRating: null,
    userState: null,
  };
}

describe('CompararPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    compareContentsMock.mockResolvedValue({
      items: [makeDetail(10, 'Duna: Parte 2'), makeDetail(20, 'Oppenheimer')],
    });
  });

  it('carrega títulos da query ?ids e permite buscar/adicionar novo título', async () => {
    searchCatalogMock.mockResolvedValue({
      items: [makeDetail(30, 'Interestelar')],
      people: [],
      franchises: [],
      total: 1,
      page: 1,
      limit: 8,
    });

    render(<CompararPage />);

    expect(await screen.findAllByText('Duna: Parte 2')).not.toHaveLength(0);
    expect(screen.getAllByText('Oppenheimer').length).toBeGreaterThan(0);
    expect(screen.getAllByText('92%').length).toBe(2);

    fireEvent.change(screen.getByPlaceholderText(/Buscar filme ou série/i), {
      target: { value: 'Interestelar' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Buscar título/i }));

    expect(await screen.findByText('Interestelar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Adicionar/i }));
    expect(replaceMock).toHaveBeenCalledWith('/comparar?ids=10,20,30', { scroll: false });
  });
});
