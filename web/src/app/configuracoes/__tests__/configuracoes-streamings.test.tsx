import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ConfiguracoesPage from '../page';

const getSettingsMock = vi.fn();
const getGenresMock = vi.fn();
const getProvidersMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({
    isLoaded: true,
    isSignedIn: true,
    user: {
      id: 'user_clerk_1',
      passwordEnabled: true,
      verifiedExternalAccounts: [],
      createExternalAccount: vi.fn(),
      reload: vi.fn(),
    },
  }),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      email: 'leo@cinematch.local',
      displayName: 'Leonardo Manzato',
      timeZone: 'America/Sao_Paulo',
    },
    isAuthenticated: true,
    isLoading: false,
    updateProfile: vi.fn(),
    deleteAccount: vi.fn(),
    applyTheme: vi.fn(),
    setSettingsState: vi.fn(),
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getSettings: (...args: unknown[]) => getSettingsMock(...args),
    getGenres: (...args: unknown[]) => getGenresMock(...args),
    getProviders: (...args: unknown[]) => getProvidersMock(...args),
  };
});

describe('ConfiguracoesPage - Meus streamings (Watchmode)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getGenresMock.mockResolvedValue([]);
    getSettingsMock.mockResolvedValue({
      languageUi: 'pt-BR',
      languageContent: 'pt-BR',
      theme: 'DARK',
      preferredCountries: [],
      preferredLanguages: [],
      smartEnabled: true,
      learningEnabled: true,
      personalizationLevel: 'MEDIUM',
      skipReappearDays: 7,
      promptRatingAfterWatched: true,
      smartCollectionsAutomation: true,
      abandonAfterDays: 90,
      maxCertificationMovie: 14,
      maxCertificationSeries: null,
      strictSpoilerProtection: true,
      contentMix: 'BALANCED',
      moviePopularity: 'BALANCED',
      seriesPopularity: 'BALANCED',
      eraPreference: 'BALANCED',
      boldness: 'MEDIUM',
      externalRatingInfluence: 'MEDIUM',
      externalRatingSources: ['tmdb'],
      minExternalRating: null,
      listViewMode: 'GRID',
      searchViewMode: 'GRID',
      collectionViewMode: 'GRID',
      genrePreferences: [],
      streamingProviders: [],
      notificationPreferences: [],
      blockedEntities: [],
    });
    getProvidersMock.mockResolvedValue([
      {
        id: 203,
        name: 'Netflix',
        logoPath: 'https://cdn.watchmode.com/provider_logos/netflix_100px.png',
        sourceType: 'sub',
      },
      {
        id: 26,
        name: 'Prime Video',
        logoPath: 'https://cdn.watchmode.com/provider_logos/prime_video_100px.png',
        sourceType: 'sub',
      },
      {
        id: 372,
        name: 'Disney+',
        logoPath: 'https://cdn.watchmode.com/provider_logos/disneyPlus_100px.png',
        sourceType: 'sub',
      },
      {
        id: 300,
        name: 'Pluto TV',
        logoPath: 'https://cdn.watchmode.com/provider_logos/plutotv_100px.png',
        sourceType: 'free',
      },
      {
        id: 349,
        name: 'AppleTV',
        logoPath: 'https://cdn.watchmode.com/provider_logos/appletv_100px.png',
        sourceType: 'purchase',
      },
      {
        id: 3,
        name: 'Google Play',
        logoPath: 'https://cdn.watchmode.com/provider_logos/google_play_100px.png',
        sourceType: 'purchase',
      },
    ]);
  });

  it('exibe serviços oficiais da Watchmode com logos e agrupa compra/aluguel atrás de Ver mais', async () => {
    const { container } = render(<ConfiguracoesPage />);

    expect(await screen.findByRole('heading', { name: 'Meus streamings' })).toBeInTheDocument();

    const netflixBtn = screen.getByRole('button', { name: 'Netflix' });
    const primeBtn = screen.getByRole('button', { name: 'Prime Video' });
    const disneyBtn = screen.getByRole('button', { name: 'Disney+' });
    const plutoBtn = screen.getByRole('button', { name: 'Pluto TV' });

    expect(netflixBtn).toBeInTheDocument();
    expect(primeBtn).toBeInTheDocument();
    expect(disneyBtn).toBeInTheDocument();
    expect(plutoBtn).toBeInTheDocument();
    expect(
      container.querySelector('img[src="https://cdn.watchmode.com/provider_logos/netflix_100px.png"]'),
    ).toBeInTheDocument();

    // Fontes purchase ocultas inicialmente atrás de "Ver mais"
    expect(screen.queryByRole('button', { name: 'AppleTV' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Google Play' })).not.toBeInTheDocument();

    const showMoreBtn = screen.getByRole('button', { name: /Ver mais \(\+2\)/i });
    expect(showMoreBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(showMoreBtn);

    expect(screen.getByRole('button', { name: 'AppleTV' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Google Play' })).toBeInTheDocument();

    const showLessBtn = screen.getByRole('button', { name: /Ver menos/i });
    fireEvent.click(showLessBtn);

    expect(screen.queryByRole('button', { name: 'AppleTV' })).not.toBeInTheDocument();
  });
});
