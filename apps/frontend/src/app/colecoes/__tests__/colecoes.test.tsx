import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ColecoesPage from '../page';

const getCollectionsMock = vi.fn();
const createCollectionMock = vi.fn();
const updateCollectionMock = vi.fn();
const deleteCollectionMock = vi.fn();
const restoreCollectionMock = vi.fn();
const getSmartCollectionSuggestionsMock = vi.fn();
const generateSmartCollectionSuggestionsMock = vi.fn();
const acceptSmartCollectionSuggestionMock = vi.fn();
const dismissSmartCollectionSuggestionMock = vi.fn();
const getGenresMock = vi.fn();
const updateSettingsMock = vi.fn();

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    settings: { collectionViewMode: 'GRID' },
    setSettingsState: vi.fn(),
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getCollections: (...args: unknown[]) => getCollectionsMock(...args),
    createCollection: (...args: unknown[]) => createCollectionMock(...args),
    updateCollection: (...args: unknown[]) => updateCollectionMock(...args),
    deleteCollection: (...args: unknown[]) => deleteCollectionMock(...args),
    restoreCollection: (...args: unknown[]) => restoreCollectionMock(...args),
    getSmartCollectionSuggestions: (...args: unknown[]) =>
      getSmartCollectionSuggestionsMock(...args),
    generateSmartCollectionSuggestions: (...args: unknown[]) =>
      generateSmartCollectionSuggestionsMock(...args),
    acceptSmartCollectionSuggestion: (...args: unknown[]) =>
      acceptSmartCollectionSuggestionMock(...args),
    dismissSmartCollectionSuggestion: (...args: unknown[]) =>
      dismissSmartCollectionSuggestionMock(...args),
    getGenres: (...args: unknown[]) => getGenresMock(...args),
    updateSettings: (...args: unknown[]) => updateSettingsMock(...args),
  };
});

const SAMPLE_COLLECTIONS = [
  {
    id: 'col-1',
    name: 'Favoritos Sci-Fi',
    description: 'Ficção científica imperdível',
    kind: 'MANUAL' as const,
    smartCriteria: null,
    coverMode: 'AUTO' as const,
    coverContentId: null,
    coverUrl: null,
    pinned: true,
    sortOrder: 0,
    shareToken: null,
    itemCount: 4,
    previewPosters: ['/p1.jpg'],
    deletedAt: null,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-10T00:00:00Z',
  },
  {
    id: 'col-2',
    name: 'Drama Nota 8+',
    description: null,
    kind: 'SMART' as const,
    smartCriteria: { genreIds: [18], minTmdbRating: 8 },
    coverMode: 'AUTO' as const,
    coverContentId: null,
    coverUrl: null,
    pinned: false,
    sortOrder: 1,
    shareToken: 'share-xyz',
    itemCount: 7,
    previewPosters: [],
    deletedAt: null,
    createdAt: '2026-11-05T00:00:00Z',
    updatedAt: '2026-11-12T00:00:00Z',
  },
];

describe('ColecoesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCollectionsMock.mockResolvedValue(SAMPLE_COLLECTIONS);
    getGenresMock.mockResolvedValue([
      { id: 18, name: 'Drama' },
      { id: 878, name: 'Ficção científica' },
    ]);
    getSmartCollectionSuggestionsMock.mockResolvedValue([
      {
        id: 'sug-1',
        collectionId: null,
        name: 'Maratona Anos 90',
        criteria: { yearFrom: 1990, yearTo: 1999 },
        preview: { itemCount: 5 },
        status: 'PENDING',
        createdAt: '2026-11-28T00:00:00Z',
      },
    ]);
  });

  it('lista coleções, cria coleção manual/SMART e aceita sugestões SMART', async () => {
    createCollectionMock.mockResolvedValue({ ...SAMPLE_COLLECTIONS[0], id: 'col-new', items: [] });
    acceptSmartCollectionSuggestionMock.mockResolvedValue({
      suggestion: { id: 'sug-1', status: 'ACCEPTED' },
      collection: { ...SAMPLE_COLLECTIONS[1], id: 'col-sug', items: [] },
    });
    updateSettingsMock.mockResolvedValue({ collectionViewMode: 'LIST' });

    render(<ColecoesPage />);

    expect(await screen.findByText('Favoritos Sci-Fi')).toBeInTheDocument();
    expect(screen.getByText('Drama Nota 8+')).toBeInTheDocument();
    expect(screen.getByText('Maratona Anos 90')).toBeInTheDocument();

    // Toggle view mode to LIST
    fireEvent.click(screen.getByRole('button', { name: 'Visualização em lista' }));
    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({ collectionViewMode: 'LIST' });
    });

    // Accept smart suggestion
    fireEvent.click(screen.getByRole('button', { name: /Aceitar/i }));
    await waitFor(() => {
      expect(acceptSmartCollectionSuggestionMock).toHaveBeenCalledWith('sug-1');
    });

    // Open create collection modal and submit SMART collection
    fireEvent.click(screen.getByRole('button', { name: /Nova coleção/i }));
    fireEvent.change(screen.getByLabelText(/Nome da coleção/i), {
      target: { value: 'Sci-Fi Clássico' },
    });
    fireEvent.click(screen.getByRole('button', { name: /SMART Preenchida por regras/i }));
    fireEvent.click(screen.getByRole('button', { name: /Criar coleção/i }));

    await waitFor(() => {
      expect(createCollectionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Sci-Fi Clássico',
          kind: 'SMART',
        }),
      );
    });
  });

  it('permite filtrar Lixeira e restaurar coleção deletada', async () => {
    getCollectionsMock.mockImplementation(async (params?: { includeDeleted?: boolean }) => {
      if (params?.includeDeleted) {
        return [
          {
            ...SAMPLE_COLLECTIONS[0],
            id: 'col-trash',
            name: 'Lista Antiga',
            deletedAt: '2026-11-20T00:00:00Z',
          },
        ];
      }
      return SAMPLE_COLLECTIONS;
    });
    restoreCollectionMock.mockResolvedValue({
      ...SAMPLE_COLLECTIONS[0],
      id: 'col-trash',
      deletedAt: null,
      items: [],
    });

    render(<ColecoesPage />);
    expect(await screen.findByText('Favoritos Sci-Fi')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Lixeira' }));
    expect(await screen.findByText('Lista Antiga')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Restaurar/i }));
    await waitFor(() => {
      expect(restoreCollectionMock).toHaveBeenCalledWith('col-trash');
    });
  });
});
