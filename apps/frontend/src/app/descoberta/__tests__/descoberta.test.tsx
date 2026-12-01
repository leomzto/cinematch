import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DescobertaPage from '../page';

const getDiscoveryMock = vi.fn();
const getGenresMock = vi.fn();
const swipeDiscoveryMock = vi.fn();
const undoDiscoveryMock = vi.fn();
const updateLibraryItemMock = vi.fn();
const createBlockMock = vi.fn();
const updateSettingsMock = vi.fn();
const setSettingsStateMock = vi.fn();

const mockSettings = {
  smartEnabled: true,
  learningEnabled: true,
  personalizationLevel: 'MEDIUM' as const,
  boldness: 'MEDIUM' as const,
  moviePopularity: 'BALANCED' as const,
  seriesPopularity: 'BALANCED' as const,
  eraPreference: 'BALANCED' as const,
  promptRatingAfterWatched: true,
  maxCertificationMovie: 14,
  maxCertificationSeries: null,
};

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    settings: mockSettings,
    setSettingsState: (...args: unknown[]) => setSettingsStateMock(...args),
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getDiscovery: (...args: unknown[]) => getDiscoveryMock(...args),
    getGenres: (...args: unknown[]) => getGenresMock(...args),
    swipeDiscovery: (...args: unknown[]) => swipeDiscoveryMock(...args),
    undoDiscovery: (...args: unknown[]) => undoDiscoveryMock(...args),
    updateLibraryItem: (...args: unknown[]) => updateLibraryItemMock(...args),
    createBlock: (...args: unknown[]) => createBlockMock(...args),
    updateSettings: (...args: unknown[]) => updateSettingsMock(...args),
  };
});

const SAMPLE_MOVIE = {
  id: 101,
  type: 'MOVIE' as const,
  tmdbId: 550,
  title: 'Clube da Luta',
  originalTitle: 'Fight Club',
  overview: 'Um homem insone forma um clube clandestino.',
  releaseYear: 1999,
  releaseDate: '1999-10-15',
  status: 'RELEASED',
  runtimeMinutes: 139,
  posterPath: '/p1.jpg',
  backdropPath: null,
  tmdbRating: 8.4,
  tmdbVoteCount: 28000,
  imdbRating: 8.8,
  effectiveBrAge: 18,
  genres: [{ id: 18, name: 'Drama' }],
  compatibilityPercent: 89,
};

const SECOND_MOVIE = {
  ...SAMPLE_MOVIE,
  id: 102,
  tmdbId: 27205,
  title: 'A Origem',
  originalTitle: 'Inception',
  releaseYear: 2010,
  effectiveBrAge: 14,
  compatibilityPercent: 92,
};

describe('DescobertaPage', () => {
  beforeEach(() => {
    getDiscoveryMock.mockReset();
    getGenresMock.mockReset();
    swipeDiscoveryMock.mockReset();
    undoDiscoveryMock.mockReset();
    updateLibraryItemMock.mockReset();
    createBlockMock.mockReset();
    updateSettingsMock.mockReset();
    setSettingsStateMock.mockReset();

    getGenresMock.mockResolvedValue([{ id: 18, name: 'Drama' }]);
    updateSettingsMock.mockImplementation(async (patch: Record<string, unknown>) => ({
      ...mockSettings,
      ...patch,
    }));
    getDiscoveryMock.mockResolvedValue({
      items: [SAMPLE_MOVIE, SECOND_MOVIE],
      canUndo: false,
    });
  });

  it('exibe cartão com rótulo explícito de compatibilidade estimada (D2/T4) e permite swipe com modal RF015 e Desfazer', async () => {
    swipeDiscoveryMock.mockResolvedValue({
      swipeId: 's1',
      action: 'WATCHED_LIKED',
      contentId: 101,
      canUndo: true,
    });
    updateLibraryItemMock.mockResolvedValue({});
    undoDiscoveryMock.mockResolvedValue({
      undone: true,
      item: SAMPLE_MOVIE,
    });

    render(<DescobertaPage />);

    expect(await screen.findByText('Clube da Luta')).toBeInTheDocument();
    expect(screen.getByText('Compatibilidade estimada: 89%')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Assistiu e gostou/i }));

    await waitFor(() => {
      expect(swipeDiscoveryMock).toHaveBeenCalledWith({
        contentId: 101,
        action: 'WATCHED_LIKED',
      });
    });

    // Modal RF015 aparece porque promptRatingAfterWatched = true
    expect(await screen.findByRole('dialog')).toHaveTextContent('Avaliar título assistido?');
    fireEvent.click(screen.getByRole('button', { name: '4 pipocas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar nota' }));

    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(101, { rating: 4 });
    });

    // Agora A Origem está no topo; Desfazer restaura Clube da Luta
    expect(screen.getByText('A Origem')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Desfazer/i }));

    await waitFor(() => {
      expect(undoDiscoveryMock).toHaveBeenCalled();
      expect(screen.getByText('Clube da Luta')).toBeInTheDocument();
    });

    // Atalhos: ← = Assistiu e gostou, → = Assistiu e não gostou
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => {
      expect(swipeDiscoveryMock).toHaveBeenLastCalledWith({
        contentId: 101,
        action: 'WATCHED_DISLIKED',
      });
    });
  });

  it('exibe estado vazio com sugestões de relaxamento de filtros (RF014)', async () => {
    getDiscoveryMock.mockResolvedValue({
      items: [],
      suggestions: ['Remova o filtro de ano para ampliar resultados.'],
    });

    render(<DescobertaPage />);

    expect(
      await screen.findByText('Nenhum título encontrado com os filtros atuais'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Remova o filtro de ano/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Importar/i })).not.toBeInTheDocument();
  });

  it('alterna switch ON/OFF do Modo SMART com holder descritivo e aplica configuração rápida (Fast Config)', async () => {
    render(<DescobertaPage />);

    expect(await screen.findByText('Clube da Luta')).toBeInTheDocument();

    const smartSwitch = screen.getByRole('switch', { name: /Alternar Modo SMART/i });
    expect(smartSwitch).toHaveAttribute('aria-checked', 'true');
    expect(within(smartSwitch).getByText('ON')).toBeInTheDocument();
    expect(screen.getByText(/ordena os títulos usando seu perfil de gosto/i)).toBeInTheDocument();

    // Desliga o Modo SMART
    fireEvent.click(smartSwitch);

    expect(smartSwitch).toHaveAttribute('aria-checked', 'false');
    expect(within(smartSwitch).getByText('OFF')).toBeInTheDocument();
    expect(
      screen.getByText(/exibe títulos variados dentro dos filtros ativos/i),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({ smartEnabled: false });
      expect(getDiscoveryMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ smart: false }),
      );
    });

    // Religa e abre Configuração rápida
    fireEvent.click(smartSwitch);
    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({ smartEnabled: true });
    });

    const fastConfigToggle = screen.getByRole('button', { name: /Configuração rápida/i });
    fireEvent.click(fastConfigToggle);
    expect(fastConfigToggle).toHaveAttribute('aria-expanded', 'true');

    // Preset rápido "Explorar novidades"
    const presetsGroup = screen.getByRole('group', { name: /Presets rápidos do Modo SMART/i });
    fireEvent.click(within(presetsGroup).getByRole('button', { name: /Explorar novidades/i }));

    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({
        personalizationLevel: 'MEDIUM',
        boldness: 'HIGH',
        moviePopularity: 'OBSCURE',
        seriesPopularity: 'OBSCURE',
        learningEnabled: true,
      });
    });

    // Ajuste direto de Personalização -> Alta
    const personalizationGroup = screen.getByRole('group', { name: 'Personalização' });
    fireEvent.click(within(personalizationGroup).getByRole('button', { name: 'Alta' }));

    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({ personalizationLevel: 'HIGH' });
    });
  });

  it('recarrega a fila automaticamente quando restam 5 cartas ou menos e não exibe botões de importação ou recarga manual', async () => {
    const initialSix = [101, 102, 103, 104, 105, 106].map((id) => ({
      ...SAMPLE_MOVIE,
      id,
      tmdbId: 500 + id,
      title: `Filme ${id}`,
    }));
    const prefetchedMovie = {
      ...SAMPLE_MOVIE,
      id: 107,
      tmdbId: 607,
      title: 'Filme 107 Recarregado',
    };

    getDiscoveryMock
      .mockResolvedValueOnce({ items: initialSix, canUndo: false })
      .mockResolvedValueOnce({ items: [prefetchedMovie], canUndo: true });
    swipeDiscoveryMock.mockResolvedValue({
      swipeId: 's-prefetch',
      action: 'WISHLIST',
      contentId: 101,
      canUndo: true,
    });

    render(<DescobertaPage />);

    expect(await screen.findByText('Filme 101')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Importar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Recarregar fila/i })).not.toBeInTheDocument();
    expect(getDiscoveryMock).toHaveBeenCalledTimes(1);

    // Faz 1 swipe -> restam 5 cartas -> dispara pré-carregamento automático em segundo plano
    fireEvent.click(screen.getByRole('button', { name: /Watchlist/i }));

    expect(await screen.findByText('Filme 102')).toBeInTheDocument();
    await waitFor(() => {
      expect(getDiscoveryMock).toHaveBeenCalledTimes(2);
    });
  });
});
