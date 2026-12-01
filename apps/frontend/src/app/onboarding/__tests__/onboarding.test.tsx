import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OnboardingPage from '../page';

const pushMock = vi.fn();
const getPopularContentsMock = vi.fn();
const updateLibraryItemMock = vi.fn();
const updateSettingsMock = vi.fn();
const setSettingsStateMock = vi.fn();
const getTasteProfilesMock = vi.fn();
const recomputeTasteProfileMock = vi.fn();

let mockIsAuthenticated = true;
let mockSettings: { onboardingStatus?: 'PENDING' | 'COMPLETED' | 'SKIPPED' } | null = {
  onboardingStatus: 'PENDING',
};

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: mockIsAuthenticated,
    isLoading: false,
    settings: mockSettings,
    setSettingsState: (...args: unknown[]) => setSettingsStateMock(...args),
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getPopularContents: (...args: unknown[]) => getPopularContentsMock(...args),
    updateLibraryItem: (...args: unknown[]) => updateLibraryItemMock(...args),
    updateSettings: (...args: unknown[]) => updateSettingsMock(...args),
    getTasteProfiles: (...args: unknown[]) => getTasteProfilesMock(...args),
    recomputeTasteProfile: (...args: unknown[]) => recomputeTasteProfileMock(...args),
  };
});

const DECK_ITEMS = [
  {
    id: 1,
    type: 'MOVIE' as const,
    tmdbId: 603,
    title: 'Matrix',
    originalTitle: 'The Matrix',
    overview: 'Um hacker descobre a verdade sobre sua realidade.',
    releaseYear: 1999,
    releaseDate: '1999-03-31',
    status: 'RELEASED' as const,
    runtimeMinutes: 136,
    posterPath: '/matrix.jpg',
    backdropPath: null,
    tmdbRating: 8.2,
    tmdbVoteCount: 25000,
    imdbRating: 8.7,
    effectiveBrAge: 14,
    genres: [{ id: 878, name: 'Ficção científica' }],
  },
  {
    id: 2,
    type: 'SERIES' as const,
    tmdbId: 1396,
    title: 'Breaking Bad',
    originalTitle: 'Breaking Bad',
    overview: 'Professor de química entra no mundo do crime.',
    releaseYear: 2008,
    releaseDate: '2008-01-20',
    status: 'ENDED' as const,
    runtimeMinutes: 45,
    posterPath: '/bb.jpg',
    backdropPath: null,
    tmdbRating: 8.9,
    tmdbVoteCount: 15000,
    imdbRating: 9.5,
    effectiveBrAge: 16,
    genres: [{ id: 18, name: 'Drama' }],
  },
  {
    id: 3,
    type: 'MOVIE' as const,
    tmdbId: 27205,
    title: 'A Origem',
    originalTitle: 'Inception',
    overview: 'Invasão de sonhos corporativos.',
    releaseYear: 2010,
    releaseDate: '2010-07-16',
    status: 'RELEASED' as const,
    runtimeMinutes: 148,
    posterPath: '/inception.jpg',
    backdropPath: null,
    tmdbRating: 8.4,
    tmdbVoteCount: 35000,
    imdbRating: 8.8,
    effectiveBrAge: 14,
    genres: [{ id: 28, name: 'Ação' }],
  },
  {
    id: 4,
    type: 'MOVIE' as const,
    tmdbId: 155,
    title: 'Batman: O Cavaleiro das Trevas',
    originalTitle: 'The Dark Knight',
    overview: 'Batman enfrenta o Coringa em Gotham.',
    releaseYear: 2008,
    releaseDate: '2008-07-18',
    status: 'RELEASED' as const,
    runtimeMinutes: 152,
    posterPath: '/tdk.jpg',
    backdropPath: null,
    tmdbRating: 8.5,
    tmdbVoteCount: 32000,
    imdbRating: 9.0,
    effectiveBrAge: 12,
    genres: [{ id: 28, name: 'Ação' }],
  },
  {
    id: 5,
    type: 'SERIES' as const,
    tmdbId: 66732,
    title: 'Stranger Things',
    originalTitle: 'Stranger Things',
    overview: 'Mistérios sobrenaturais em Hawkins.',
    releaseYear: 2016,
    releaseDate: '2016-07-15',
    status: 'RETURNING' as const,
    runtimeMinutes: 50,
    posterPath: '/st.jpg',
    backdropPath: null,
    tmdbRating: 8.6,
    tmdbVoteCount: 17000,
    imdbRating: 8.7,
    effectiveBrAge: 14,
    genres: [{ id: 9648, name: 'Mistério' }],
  },
];

describe('OnboardingPage', () => {
  beforeEach(() => {
    mockIsAuthenticated = true;
    mockSettings = { onboardingStatus: 'PENDING' };
    pushMock.mockReset();
    getPopularContentsMock.mockReset();
    updateLibraryItemMock.mockReset();
    updateSettingsMock.mockReset();
    setSettingsStateMock.mockReset();
    getTasteProfilesMock.mockReset();
    recomputeTasteProfileMock.mockReset();

    getPopularContentsMock.mockResolvedValue({
      items: DECK_ITEMS,
      total: DECK_ITEMS.length,
    });
    updateLibraryItemMock.mockResolvedValue({});
    updateSettingsMock.mockImplementation(async (patch: Record<string, unknown>) => ({
      ...mockSettings,
      ...patch,
    }));
    getTasteProfilesMock.mockResolvedValue({
      learningEnabled: true,
      profiles: [{ id: 'profile-general-uuid', kind: 'GENERAL', isActive: true }],
      activeProfile: { id: 'profile-general-uuid', kind: 'GENERAL', isActive: true },
    });
    recomputeTasteProfileMock.mockResolvedValue({});
  });

  it('carrega populares com excludeInteracted=true e executa Gostei, Não gostei, Watchlist, 1..6 baldes e Pular atualizando a barra de progresso', async () => {
    render(<OnboardingPage />);

    await waitFor(() => {
      expect(getPopularContentsMock).toHaveBeenCalledWith({
        type: 'ALL',
        limit: 16,
        excludeInteracted: true,
      });
    });

    expect(screen.getByText('0 de 5 avaliados/interagidos')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Matrix' })).toBeInTheDocument();

    // 1. Gostei
    fireEvent.click(screen.getByRole('button', { name: /^Gostei$/i }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(1, { isWatched: true, liked: true });
    });
    expect(screen.getByText('1 de 5 avaliados/interagidos')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Breaking Bad' })).toBeInTheDocument();

    // 2. Não gostei
    fireEvent.click(screen.getByRole('button', { name: /Não gostei/i }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(2, { isWatched: true, liked: false });
    });
    expect(screen.getByText('2 de 5 avaliados/interagidos')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'A Origem' })).toBeInTheDocument();

    // 3. Watchlist
    fireEvent.click(screen.getByRole('button', { name: /Watchlist/i }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(3, { inWishlist: true });
    });
    expect(screen.getByText('3 de 5 avaliados/interagidos')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Batman: O Cavaleiro das Trevas' }),
    ).toBeInTheDocument();

    // 4. Avaliação de 1 a 6 baldes (5 baldes)
    fireEvent.click(screen.getByRole('button', { name: '5 baldes' }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(4, { rating: 5 });
    });
    expect(screen.getByText('4 de 5 avaliados/interagidos')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Stranger Things' })).toBeInTheDocument();

    // 5. Pular cartão sem salvar
    const callsBeforeSkip = updateLibraryItemMock.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /^Pular$/i }));
    expect(updateLibraryItemMock).toHaveBeenCalledTimes(callsBeforeSkip);
    expect(screen.getByText('4 de 5 avaliados/interagidos')).toBeInTheDocument();
  });

  it('permite concluir antecipadamente (COMPLETED), recalcula perfil e redireciona para /descoberta', async () => {
    render(<OnboardingPage />);

    await screen.findByRole('heading', { name: 'Matrix' });

    // Avalia apenas 1 item (sem exigir mínimo) e conclui antecipadamente
    fireEvent.click(screen.getByRole('button', { name: /^Gostei$/i }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(1, { isWatched: true, liked: true });
    });

    fireEvent.click(
      screen.getByRole('button', { name: /Concluir agora e ir para Descoberta/i }),
    );

    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({ onboardingStatus: 'COMPLETED' });
      expect(setSettingsStateMock).toHaveBeenCalledWith(
        expect.objectContaining({ onboardingStatus: 'COMPLETED' }),
      );
      expect(pushMock).toHaveBeenCalledWith('/descoberta');
    });

    await waitFor(() => {
      expect(getTasteProfilesMock).toHaveBeenCalled();
      expect(recomputeTasteProfileMock).toHaveBeenCalledWith('profile-general-uuid');
    });
  });

  it('permite pular personalização por enquanto (SKIPPED) e redireciona para /descoberta', async () => {
    render(<OnboardingPage />);

    await screen.findByRole('heading', { name: 'Matrix' });

    fireEvent.click(
      screen.getByRole('button', { name: /Pular personalização por enquanto/i }),
    );

    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({ onboardingStatus: 'SKIPPED' });
      expect(setSettingsStateMock).toHaveBeenCalledWith(
        expect.objectContaining({ onboardingStatus: 'SKIPPED' }),
      );
      expect(pushMock).toHaveBeenCalledWith('/descoberta');
    });
  });

  it('não reapresenta o deck quando onboardingStatus já é COMPLETED ou SKIPPED', () => {
    mockSettings = { onboardingStatus: 'COMPLETED' };
    render(<OnboardingPage />);

    expect(
      screen.getByRole('heading', { name: /Seu onboarding já foi concluído/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ir para Descoberta/i })).toHaveAttribute(
      'href',
      '/descoberta',
    );
    expect(getPopularContentsMock).not.toHaveBeenCalled();

    // Permite refazer se o usuário clicar explicitamente
    fireEvent.click(screen.getByRole('button', { name: /Refazer personalização/i }));
    expect(getPopularContentsMock).toHaveBeenCalled();
  });

  it('convida visitante não autenticado para /cadastro ou /login', () => {
    mockIsAuthenticated = false;
    render(<OnboardingPage />);

    expect(
      screen.getByRole('heading', { name: /Entre ou crie uma conta para personalizar seu perfil/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Criar conta grátis' })).toHaveAttribute(
      'href',
      '/cadastro',
    );
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');
  });
});
