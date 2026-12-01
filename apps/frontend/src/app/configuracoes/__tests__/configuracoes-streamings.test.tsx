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

describe('ConfiguracoesPage - Meus streamings', () => {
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
      { id: 1, name: 'Artiflix', logoPath: null },
      { id: 2, name: 'Bloodstream', logoPath: null },
      { id: 3, name: 'HBO Max Amazon Channel', logoPath: null },
      { id: 4, name: 'Paramount Plus', logoPath: null },
      { id: 5, name: 'Disney Plus', logoPath: null },
      { id: 6, name: 'Netflix', logoPath: null },
      { id: 7, name: 'Oldflix', logoPath: null },
      { id: 8, name: 'HBO Max', logoPath: null },
      { id: 9, name: 'Amazon Prime Video', logoPath: null },
      { id: 10, name: 'Globoplay', logoPath: null },
    ]);
  });

  it('mostra streamings famosos primeiro e oculta os demais atrás do botão Ver mais', async () => {
    render(<ConfiguracoesPage />);

    expect(await screen.findByRole('heading', { name: 'Meus streamings' })).toBeInTheDocument();

    const netflixBtn = screen.getByRole('button', { name: 'Netflix' });
    const amazonBtn = screen.getByRole('button', { name: 'Amazon Prime Video' });
    const disneyBtn = screen.getByRole('button', { name: 'Disney Plus' });
    const hboBtn = screen.getByRole('button', { name: 'HBO Max' });
    const paramountBtn = screen.getByRole('button', { name: 'Paramount Plus' });
    const globoplayBtn = screen.getByRole('button', { name: 'Globoplay' });

    expect(netflixBtn).toBeInTheDocument();
    expect(amazonBtn).toBeInTheDocument();
    expect(disneyBtn).toBeInTheDocument();
    expect(hboBtn).toBeInTheDocument();
    expect(paramountBtn).toBeInTheDocument();
    expect(globoplayBtn).toBeInTheDocument();

    // Ordem: Netflix antes de Amazon Prime Video, que vem antes de Disney Plus, etc.
    expect(netflixBtn.compareDocumentPosition(amazonBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(amazonBtn.compareDocumentPosition(disneyBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(disneyBtn.compareDocumentPosition(hboBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(hboBtn.compareDocumentPosition(paramountBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(paramountBtn.compareDocumentPosition(globoplayBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Secundários ocultos inicialmente
    expect(screen.queryByRole('button', { name: 'Artiflix' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bloodstream' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'HBO Max Amazon Channel' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Oldflix' })).not.toBeInTheDocument();

    // Clica em "Ver mais" para revelar os restantes
    const showMoreBtn = screen.getByRole('button', { name: /Ver mais \(\+4\)/i });
    expect(showMoreBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(showMoreBtn);

    expect(screen.getByRole('button', { name: 'Artiflix' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bloodstream' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'HBO Max Amazon Channel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Oldflix' })).toBeInTheDocument();

    // Clica em "Ver menos" para recolher novamente
    const showLessBtn = screen.getByRole('button', { name: /Ver menos/i });
    expect(showLessBtn).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(showLessBtn);

    expect(screen.queryByRole('button', { name: 'Artiflix' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Oldflix' })).not.toBeInTheDocument();
  });
});
