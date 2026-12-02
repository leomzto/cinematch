import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OnboardingPage from '../page';

const pushMock = vi.fn();
const getGenresMock = vi.fn();
const getTrendsMock = vi.fn();
const getPopularContentsMock = vi.fn();
const getProvidersMock = vi.fn();
const updateGenrePreferencesMock = vi.fn();
const updateLibraryItemMock = vi.fn();
const updateNotificationPreferencesMock = vi.fn();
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
    getGenres: (...args: unknown[]) => getGenresMock(...args),
    getTrends: (...args: unknown[]) => getTrendsMock(...args),
    getPopularContents: (...args: unknown[]) => getPopularContentsMock(...args),
    getProviders: (...args: unknown[]) => getProvidersMock(...args),
    updateGenrePreferences: (...args: unknown[]) => updateGenrePreferencesMock(...args),
    updateLibraryItem: (...args: unknown[]) => updateLibraryItemMock(...args),
    updateNotificationPreferences: (...args: unknown[]) =>
      updateNotificationPreferencesMock(...args),
    updateSettings: (...args: unknown[]) => updateSettingsMock(...args),
    getTasteProfiles: (...args: unknown[]) => getTasteProfilesMock(...args),
    recomputeTasteProfile: (...args: unknown[]) => recomputeTasteProfileMock(...args),
  };
});

const SAMPLE_ITEMS = [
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
];

describe('OnboardingPage (fluxo guiado de 3 etapas)', () => {
  beforeEach(() => {
    mockIsAuthenticated = true;
    mockSettings = { onboardingStatus: 'PENDING' };
    pushMock.mockReset();
    getGenresMock.mockReset();
    getTrendsMock.mockReset();
    getPopularContentsMock.mockReset();
    getProvidersMock.mockReset();
    updateGenrePreferencesMock.mockReset();
    updateLibraryItemMock.mockReset();
    updateNotificationPreferencesMock.mockReset();
    updateSettingsMock.mockReset();
    setSettingsStateMock.mockReset();
    getTasteProfilesMock.mockReset();
    recomputeTasteProfileMock.mockReset();

    getGenresMock.mockResolvedValue([
      { id: 18, name: 'Drama' },
      { id: 878, name: 'Ficção científica' },
    ]);
    getTrendsMock.mockResolvedValue({
      sections: {
        trending: { items: SAMPLE_ITEMS },
        popular: { items: [] },
      },
    });
    getPopularContentsMock.mockImplementation(async (params: { type?: string }) => {
      if (params?.type === 'MOVIE') return { items: [SAMPLE_ITEMS[0]], total: 1 };
      if (params?.type === 'SERIES') return { items: [SAMPLE_ITEMS[1]], total: 1 };
      return { items: SAMPLE_ITEMS, total: 2 };
    });
    getProvidersMock.mockResolvedValue([
      { id: 203, name: 'Netflix', logoPath: 'https://cdn.watchmode.com/netflix.png', sourceType: 'sub' },
    ]);
    updateGenrePreferencesMock.mockResolvedValue([]);
    updateLibraryItemMock.mockResolvedValue({});
    updateNotificationPreferencesMock.mockResolvedValue([]);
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

  it('executa as 3 etapas (gêneros, já assistidos e alertas + conclusão) persistindo na API', async () => {
    render(<OnboardingPage />);

    // Etapa 1: Gêneros favoritos
    expect(
      await screen.findByRole('heading', { name: /O que você adora assistir\?/i }),
    ).toBeInTheDocument();
    const scifiBtn = await screen.findByRole('button', { name: /Ficção científica/i });
    fireEvent.click(scifiBtn);
    expect(scifiBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }));
    await waitFor(() => {
      expect(updateGenrePreferencesMock).toHaveBeenCalledWith([
        { genreId: 878, mode: 'EXPLORE' },
      ]);
    });

    // Etapa 2: Seleção rápida de já assistidos
    expect(
      await screen.findByRole('heading', { name: /Selecione o que você já assistiu/i }),
    ).toBeInTheDocument();
    const matrixSelectBtn = await screen.findAllByRole('button', {
      name: /Selecionar Matrix/i,
    });
    fireEvent.click(matrixSelectBtn[0]);
    expect(screen.getByText('1 selecionado')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }));
    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(1, { isWatched: true });
    });
    await waitFor(() => {
      expect(recomputeTasteProfileMock).toHaveBeenCalledWith('profile-general-uuid');
    });

    // Etapa 3: Fique por dentro e ativação de alertas
    expect(
      await screen.findByRole('heading', { name: /Fique por dentro de cada lançamento/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Netflix')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Ativar notificações e finalizar/i }),
    );

    await waitFor(() => {
      expect(updateNotificationPreferencesMock).toHaveBeenCalled();
      expect(updateSettingsMock).toHaveBeenCalledWith({ onboardingStatus: 'COMPLETED' });
      expect(setSettingsStateMock).toHaveBeenCalledWith(
        expect.objectContaining({ onboardingStatus: 'COMPLETED' }),
      );
      expect(pushMock).toHaveBeenCalledWith('/descoberta');
    });
  });

  it('permite pular onboarding (SKIPPED) e redireciona para /descoberta', async () => {
    render(<OnboardingPage />);

    await screen.findByRole('heading', { name: /O que você adora assistir\?/i });
    fireEvent.click(screen.getByRole('button', { name: /^Pular$/i }));

    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({ onboardingStatus: 'SKIPPED' });
      expect(setSettingsStateMock).toHaveBeenCalledWith(
        expect.objectContaining({ onboardingStatus: 'SKIPPED' }),
      );
      expect(pushMock).toHaveBeenCalledWith('/descoberta');
    });
  });

  it('não reapresenta o fluxo quando já concluído e permite refazer ao clicar', async () => {
    mockSettings = { onboardingStatus: 'COMPLETED' };
    render(<OnboardingPage />);

    expect(
      screen.getByRole('heading', { name: /Seu onboarding já foi concluído/i }),
    ).toBeInTheDocument();
    expect(getGenresMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Refazer personalização/i }));
    await waitFor(() => {
      expect(getGenresMock).toHaveBeenCalled();
    });
  });

  it('convida visitante não autenticado para /cadastro ou /login', () => {
    mockIsAuthenticated = false;
    render(<OnboardingPage />);

    expect(
      screen.getByRole('heading', {
        name: /Entre ou crie uma conta para personalizar seu perfil/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Criar conta grátis' })).toHaveAttribute(
      'href',
      '/cadastro',
    );
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');
  });
});
