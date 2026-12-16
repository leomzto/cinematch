import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BuscaPage from '../page';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () =>
    new URLSearchParams(typeof window !== 'undefined' ? window.location.search : ''),
}));

const searchCatalogMock = vi.fn();
const getSearchSuggestionsMock = vi.fn();
const getSearchHistoryMock = vi.fn();
const deleteSearchHistoryItemMock = vi.fn();
const clearSearchHistoryMock = vi.fn();
const getSavedSearchesMock = vi.fn();
const createSavedSearchMock = vi.fn();
const getSearchPersonMock = vi.fn();
const getSearchFranchiseMock = vi.fn();
const getGenresMock = vi.fn();
const getProvidersMock = vi.fn();
const updateSettingsMock = vi.fn();

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    settings: { searchViewMode: 'GRID' },
    setSettingsState: vi.fn(),
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    searchCatalog: (...args: unknown[]) => searchCatalogMock(...args),
    getSearchSuggestions: (...args: unknown[]) => getSearchSuggestionsMock(...args),
    getSearchHistory: (...args: unknown[]) => getSearchHistoryMock(...args),
    deleteSearchHistoryItem: (...args: unknown[]) => deleteSearchHistoryItemMock(...args),
    clearSearchHistory: (...args: unknown[]) => clearSearchHistoryMock(...args),
    getSavedSearches: (...args: unknown[]) => getSavedSearchesMock(...args),
    createSavedSearch: (...args: unknown[]) => createSavedSearchMock(...args),
    getSearchPerson: (...args: unknown[]) => getSearchPersonMock(...args),
    getSearchFranchise: (...args: unknown[]) => getSearchFranchiseMock(...args),
    getGenres: (...args: unknown[]) => getGenresMock(...args),
    getProviders: (...args: unknown[]) => getProvidersMock(...args),
    updateSettings: (...args: unknown[]) => updateSettingsMock(...args),
  };
});

const SAMPLE_MOVIE = {
  id: 101,
  type: 'MOVIE' as const,
  tmdbId: 157336,
  title: 'Interestelar',
  originalTitle: 'Interstellar',
  overview: 'Uma jornada espacial em busca de um novo lar.',
  releaseYear: 2014,
  releaseDate: '2014-11-06',
  status: 'RELEASED',
  runtimeMinutes: 169,
  posterPath: '/interstellar.jpg',
  backdropPath: null,
  tmdbRating: 8.6,
  tmdbVoteCount: 34000,
  imdbRating: 8.7,
  effectiveBrAge: 10,
  genres: [{ id: 878, name: 'Ficção Científica' }],
};

describe('BuscaPage', () => {
  beforeEach(() => {
    searchCatalogMock.mockReset();
    getSearchSuggestionsMock.mockReset();
    getSearchHistoryMock.mockReset();
    deleteSearchHistoryItemMock.mockReset();
    clearSearchHistoryMock.mockReset();
    getSavedSearchesMock.mockReset();
    createSavedSearchMock.mockReset();
    getSearchPersonMock.mockReset();
    getSearchFranchiseMock.mockReset();
    getGenresMock.mockReset();
    getProvidersMock.mockReset();
    updateSettingsMock.mockReset();

    getGenresMock.mockResolvedValue([{ id: 878, name: 'Ficção Científica' }]);
    getProvidersMock.mockResolvedValue([{ id: 8, name: 'Netflix', logoPath: null }]);
    getSearchHistoryMock.mockResolvedValue([
      { id: 'h1', query: 'nolan', searchedAt: '2026-11-28T10:00:00Z' },
    ]);
    getSavedSearchesMock.mockResolvedValue([
      { id: 'sv1', name: 'Sci-fi livre/10', query: 'espaço', filters: { maxBrAge: 10 } },
    ]);
    searchCatalogMock.mockResolvedValue({
      items: [SAMPLE_MOVIE],
      people: [{ id: 7, tmdbId: 525, name: 'Christopher Nolan', profilePath: null }],
      franchises: [{ id: 9, tmdbCollectionId: 2344, name: 'Coleção Matrix' }],
      total: 1,
      page: 1,
      limit: 20,
    });
    getSearchSuggestionsMock.mockResolvedValue({
      contents: [],
      people: [],
      franchises: [],
    });
  });

  it('exibe resultados, histórico recente, buscas salvas e abre modal de pessoa e franquia', async () => {
    getSearchPersonMock.mockResolvedValue({
      id: 7,
      tmdbId: 525,
      name: 'Christopher Nolan',
      profilePath: null,
      credits: [{ ...SAMPLE_MOVIE, role: 'DIRECTOR', character: null }],
    });
    getSearchFranchiseMock.mockResolvedValue({
      id: 9,
      tmdbCollectionId: 2344,
      name: 'Coleção Matrix',
      contents: [
        {
          releaseOrder: 1,
          chronologicalOrder: 1,
          kind: 'MAIN',
          content: SAMPLE_MOVIE,
        },
      ],
    });

    render(<BuscaPage />);

    expect(await screen.findByText('Interestelar')).toBeInTheDocument();
    expect(screen.getByText('Sci-fi livre/10')).toBeInTheDocument();
    expect(screen.getByText('nolan')).toBeInTheDocument();

    // Open Person modal
    fireEvent.click(screen.getByRole('button', { name: 'Christopher Nolan' }));
    const personDialog = await screen.findByRole('dialog');
    expect(personDialog).toHaveTextContent('Christopher Nolan');
    expect(personDialog).toHaveTextContent('Filmes (1)');
    expect(personDialog).toHaveTextContent('Séries (0)');
    fireEvent.click(screen.getByRole('button', { name: 'Fechar janela' }));

    // Open Franchise modal
    fireEvent.click(screen.getByRole('button', { name: 'Coleção Matrix' }));
    const franchiseDialog = await screen.findByRole('dialog');
    expect(franchiseDialog).toHaveTextContent('Coleção Matrix');
    expect(franchiseDialog).toHaveTextContent('Interestelar');
  });

  it('limita buscas recentes a 3 itens e exibe botão Ver mais / Ver menos somente acima de 3', async () => {
    getSearchHistoryMock.mockResolvedValueOnce([
      { id: 'h4', query: 'oppenheimer', searchedAt: '2026-12-01T14:00:00Z' },
      { id: 'h3', query: 'duna', searchedAt: '2026-12-01T13:00:00Z' },
      { id: 'h2', query: 'interestelar', searchedAt: '2026-12-01T12:00:00Z' },
      { id: 'h1', query: 'nolan', searchedAt: '2026-12-01T11:00:00Z' },
    ]);

    render(<BuscaPage />);

    expect(await screen.findByText('oppenheimer')).toBeInTheDocument();
    expect(screen.getByText('duna')).toBeInTheDocument();
    expect(screen.getByText('interestelar')).toBeInTheDocument();
    expect(screen.queryByText('nolan')).not.toBeInTheDocument();

    const expandBtn = screen.getByRole('button', { name: /Ver mais/i });
    fireEvent.click(expandBtn);
    expect(screen.getByText('nolan')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ver menos' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ver menos' }));
    expect(screen.queryByText('nolan')).not.toBeInTheDocument();
  });

  it('executa busca com saveHistory=true, alterna grade/lista salvando searchViewMode e salva nova busca', async () => {
    updateSettingsMock.mockResolvedValue({ searchViewMode: 'LIST' });
    createSavedSearchMock.mockResolvedValue({ id: 'sv2', name: 'Minha busca', query: 'matrix' });

    render(<BuscaPage />);
    expect(await screen.findByText('Interestelar')).toBeInTheDocument();

    const input = screen.getByLabelText('Buscar títulos, pessoas ou franquias');
    fireEvent.change(input, { target: { value: 'matrix' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));

    await waitFor(() => {
      expect(searchCatalogMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          q: 'matrix',
          saveHistory: true,
        }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Visualização em lista' }));
    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({ searchViewMode: 'LIST' });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Salvar busca' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Salvar busca atual');
    fireEvent.change(screen.getByLabelText('Nome da busca salva'), {
      target: { value: 'Minha busca' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar busca' }));

    await waitFor(() => {
      expect(createSavedSearchMock).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Minha busca', query: 'matrix' }),
      );
    });
  });

  it('executa automaticamente a busca quando ?q= está presente na URL', async () => {
    window.history.replaceState(null, '', '/busca?q=interestelar');
    try {
      render(<BuscaPage />);

      await waitFor(() => {
        expect(searchCatalogMock).toHaveBeenCalledWith(
          expect.objectContaining({
            q: 'interestelar',
            saveHistory: true,
          }),
        );
      });
      const input = screen.getByLabelText('Buscar títulos, pessoas ou franquias') as HTMLInputElement;
      expect(input.value).toBe('interestelar');
    } finally {
      window.history.replaceState(null, '', '/busca');
    }
  });
});
