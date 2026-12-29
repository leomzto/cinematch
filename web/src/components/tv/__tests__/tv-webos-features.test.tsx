import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TVHeroBanner } from '../TVHeroBanner';
import { TVNavigationSidebar } from '../TVNavigationSidebar';
import { TVProfileView } from '../TVProfileView';
import { MediaCard } from '../MediaCard';
import { TVSettingsView } from '../TVSettingsView';
import { TVSeriesDownloadModal } from '../TVSeriesDownloadModal';
import { TVTitleDetailModal } from '../TVTitleDetailModal';
import { TVProfileSelectorModal } from '../TVProfileSelectorModal';
import { getTitleReviews, verifyHouseholdProfilePin } from '@/lib/social-api';
import { DEFAULT_TV_PREFERENCES, formatTVDurationHms, type TVCatalogRailItem } from '../tv-types';

vi.mock('@/lib/api', () => ({
  getApiBaseUrl: () => 'http://localhost:3001/api/v1',
  addCollectionItem: vi.fn().mockResolvedValue({}),
  apiRequest: vi.fn().mockResolvedValue({
    items: [],
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  }),
  createCoopRoom: vi.fn(),
  getCollectionDetail: vi.fn(),
  getCollections: vi.fn().mockResolvedValue([]),
  getCoopRoom: vi.fn(),
  getCoopRooms: vi.fn().mockResolvedValue([]),
  getLibrary: vi.fn().mockResolvedValue([]),
  getStatsOverview: vi.fn().mockResolvedValue({
    year: null,
    availableYears: [2026],
    totals: {
      watchedMovies: 12,
      watchedSeries: 4,
      watchedEpisodes: 40,
      wishlistCount: 5,
      favoritesCount: 3,
      totalSessions: 52,
      totalDiaryEntries: 16,
      totalWatchMinutes: 1800,
      completedSeries: 2,
    },
    yearTotals: {
      watchedMovies: 12,
      watchedSeries: 4,
      watchedEpisodes: 40,
      totalSessions: 52,
      totalWatchMinutes: 1800,
    },
    ratings: {
      averageEffectiveRating: 4.5,
      ratedCount: 14,
      distribution: [],
    },
    topGenres: [],
    byDecade: [],
    topCountries: [],
    topPeople: [],
    monthlyActivity: [],
    streakDays: { current: 3, longest: 7 },
    seriesCompletionRate: 0.5,
  }),
  getUpcomingSeriesEpisodes: vi.fn().mockResolvedValue({
    items: [
      {
        episodeId: 901,
        seriesId: 10,
        seriesTitle: 'Severance',
        posterPath: null,
        backdropPath: null,
        seasonNumber: 2,
        episodeNumber: 5,
        episodeName: 'Trojan Horse',
        overview: null,
        airDate: '2026-12-30',
        daysUntil: 1,
        watched: false,
      },
    ],
    total: 1,
  }),
  joinCoopRoom: vi.fn(),
  startCoopRound: vi.fn(),
  voteCoopRound: vi.fn(),
}));

vi.mock('@/lib/social-api', () => ({
  listHouseholdProfiles: vi.fn().mockResolvedValue([]),
  verifyHouseholdProfilePin: vi.fn().mockResolvedValue({ ok: true }),
  getActiveHouseholdProfileId: vi.fn().mockReturnValue(null),
  setActiveHouseholdProfileId: vi.fn(),
  getTitleReviews: vi.fn().mockResolvedValue({
    summary: { count: 3, averageRating: 4.5 },
    items: [],
  }),
}));

vi.mock('@/lib/cinestream-api', () => ({
  getCinestreamTitleDetail: vi.fn().mockResolvedValue({
    content: {
      id: 42,
      tmdbId: 42,
      type: 'MOVIE',
      title: 'Filme Teste EN',
      overview: 'Sinopse teste',
      credits: [{ personId: 1, name: 'Ator Teste', character: 'Herói', role: 'ACTOR', profilePath: null }],
      videos: [],
    },
    seasons: [],
    sources: [
      {
        url: 'https://example.com/en-stream.m3u8',
        label: '1080p English',
        quality: '1080p',
        audioLanguage: 'en',
        providerId: 'addon-en',
      },
    ],
  }),
  getSavedPlaybackProgress: vi.fn().mockReturnValue(null),
  partitionSourcesByPtBr: (sources: Array<{ audioLanguage?: string }>) => {
    const ptBrSources = sources.filter((s) => s.audioLanguage === 'pt-BR');
    const nonPtBrSources = sources.filter((s) => s.audioLanguage !== 'pt-BR');
    return { ptBrSources, nonPtBrSources, hasPtBrAudio: ptBrSources.length > 0 };
  },
  pickBestTrailer: vi.fn().mockReturnValue(null),
  listTrailerKeys: vi.fn().mockReturnValue([]),
}));

vi.mock('@/lib/cinestream-addons-api', () => ({
  getCinestreamAddonStreams: vi.fn().mockResolvedValue({
    playableSources: [
      {
        url: 'https://example.com/en-stream.m3u8',
        label: '1080p English',
        quality: '1080p',
        audioLanguage: 'en',
        providerId: 'addon-en',
      },
    ],
  }),
  importCinestreamAddon: vi.fn(),
  installStoreAddon: vi.fn(),
  listAddonStoreAddons: vi.fn().mockResolvedValue([]),
  listCinestreamAddons: vi.fn().mockResolvedValue([]),
  removeCinestreamAddon: vi.fn(),
  updateCinestreamAddonPreference: vi.fn(),
}));

const mockIsOfflineDownloadSupported = vi.fn().mockResolvedValue(false);
vi.mock('@/lib/native-downloads', () => ({
  isOfflineDownloadSupported: () => mockIsOfflineDownloadSupported(),
}));

const mockStartQuickMovieDownload = vi.fn().mockResolvedValue({ ok: true });
const mockStartQuickSeriesDownload = vi.fn().mockResolvedValue({ ok: true });
vi.mock('@/lib/quick-download', () => ({
  startQuickMovieDownload: (...args: unknown[]) => mockStartQuickMovieDownload(...args),
  startQuickSeriesDownload: (...args: unknown[]) => mockStartQuickSeriesDownload(...args),
}));

const makeItem = (id: number, title: string): TVCatalogRailItem => ({
  id,
  tmdbId: id,
  type: 'MOVIE',
  title,
  originalTitle: title,
  overview: `Sinopse de ${title}`,
  posterPath: `/poster-${id}.jpg`,
  backdropPath: `/backdrop-${id}.jpg`,
  releaseYear: 2025,
  releaseDate: '2025-01-15',
  runtimeMinutes: 115,
  tmdbRating: 8.2,
  imdbRating: 8.0,
  effectiveBrAge: 14,
  genres: [{ id: 28, name: 'Ação' }],
  hasDirectPlayback: true,
  hasPtBrSubtitles: true,
  hasPtBrAudio: true,
  officialLinksCount: 0,
});

describe('Squad 3 — LG webOS 10-Foot & Lifecycle Features', () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.tvHighContrast;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('TVSettingsView: alterna Alto Contraste 10-Foot, persiste em localStorage e sincroniza dataset.tvHighContrast', async () => {
    render(
      <TVSettingsView
        preferences={DEFAULT_TV_PREFERENCES}
        onUpdatePreferences={vi.fn()}
        onClearLocalCache={vi.fn()}
      />,
    );

    const toggleBtn = await screen.findByRole('button', {
      name: /Alto Contraste 10-Foot/i,
    });
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');
    expect(document.documentElement.dataset.tvHighContrast).toBe('false');

    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');
    expect(window.localStorage.getItem('claquet_tv_high_contrast')).toBe('true');
    expect(document.documentElement.dataset.tvHighContrast).toBe('true');

    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');
    expect(window.localStorage.getItem('claquet_tv_high_contrast')).toBe('false');
    expect(document.documentElement.dataset.tvHighContrast).toBe('false');
  });

  it('TVHeroBanner: pausa rotação automática quando document.hidden é true e retoma ao voltar visível', () => {
    vi.useFakeTimers();
    let hidden = false;
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hidden,
    });

    const items = [makeItem(1, 'Filme Alpha'), makeItem(2, 'Filme Beta')];

    render(
      <TVHeroBanner
        items={items}
        watchlistIds={new Set()}
        onPlay={vi.fn()}
        onDetails={vi.fn()}
        onToggleWatchlist={vi.fn()}
      />,
    );

    expect(screen.getByRole('region', { name: /Destaque: Filme Alpha/i })).toBeInTheDocument();

    // Pausa quando document.hidden = true
    hidden = true;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    act(() => {
      vi.advanceTimersByTime(10_500);
    });
    expect(screen.getByRole('region', { name: /Destaque: Filme Alpha/i })).toBeInTheDocument();

    // Retoma quando document.hidden = false
    hidden = false;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    act(() => {
      vi.advanceTimersByTime(10_100);
    });
    expect(screen.getByRole('region', { name: /Destaque: Filme Beta/i })).toBeInTheDocument();
  });

  it('TVNavigationSidebar: chama onReturnFocus no onMouseLeave quando foco estava preso dentro da sidebar', () => {
    const onExpandedChange = vi.fn();
    const onReturnFocus = vi.fn();

    const { container } = render(
      <TVNavigationSidebar
        activeSection="home"
        onSelectSection={vi.fn()}
        expanded={true}
        onExpandedChange={onExpandedChange}
        onReturnFocus={onReturnFocus}
      />,
    );

    const aside = container.querySelector('[data-tv-sidebar="true"]') as HTMLElement;
    const homeBtn = container.querySelector('[data-tv-nav="home"]') as HTMLButtonElement;
    homeBtn.focus();
    expect(document.activeElement).toBe(homeBtn);

    fireEvent.mouseLeave(aside);

    expect(onExpandedChange).toHaveBeenCalledWith(false);
    expect(onReturnFocus).toHaveBeenCalledTimes(1);
  });

  it('TVProfileView: restaura o foco no botão Sortear Título ao fechar o modal de sorteio', async () => {
    render(
      <TVProfileView
        watchlistItems={[makeItem(10, 'Filme Sorteado')]}
        onSelectItem={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );

    const triggerBtn = await screen.findByRole('button', {
      name: /Sortear título da Minha Lista com filtros/i,
    });
    triggerBtn.focus();
    expect(document.activeElement).toBe(triggerBtn);

    fireEvent.click(triggerBtn);
    expect(
      screen.getByRole('dialog', { name: /Sortear título da Watchlist/i }),
    ).toBeInTheDocument();

    const cancelBtn = screen.getByRole('button', { name: /Cancelar/i });
    fireEvent.click(cancelBtn);

    expect(
      screen.queryByRole('dialog', { name: /Sortear título da Watchlist/i }),
    ).not.toBeInTheDocument();
    expect(document.activeElement).toBe(triggerBtn);
  });

  it('TVNavigationSidebar: sincroniza foco no onMouseEnter (Magic Remote) e aplica hover Light Mode no Perfil', () => {
    const { container } = render(
      <TVNavigationSidebar
        activeSection="home"
        onSelectSection={vi.fn()}
        expanded={true}
        onExpandedChange={vi.fn()}
        isLightTheme={true}
      />,
    );

    const profileBtn = container.querySelector('[data-tv-nav="profile"]') as HTMLButtonElement;
    const moviesBtn = container.querySelector('[data-tv-nav="movies"]') as HTMLButtonElement;

    expect(profileBtn.className).toContain('hover:bg-slate-200/80');

    fireEvent.mouseEnter(moviesBtn);
    expect(document.activeElement).toBe(moviesBtn);
    expect(moviesBtn.className).toContain('bg-[#0064FF]');
  });

  it('TVTitleDetailModal: aplica contraste Light Mode no banner PT-BR e fecha englishConfirmModal pelo backdrop restaurando foco no Play', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(
      <TVTitleDetailModal
        item={makeItem(42, 'Filme Teste EN')}
        inWatchlist={false}
        isLightTheme={true}
        onClose={vi.fn()}
        onWatchlistChange={vi.fn()}
        onStartPlayback={vi.fn()}
      />,
    );

    const bannerCancelBtn = await screen.findByRole('button', { name: /^Cancelar$/i });
    expect(bannerCancelBtn.className).toContain('bg-slate-100');
    expect(bannerCancelBtn.className).toContain('text-slate-800');

    const playBtn = screen.getByRole('button', { name: /Assistir Agora/i });
    fireEvent.click(playBtn);

    const englishDialog = await screen.findByRole('dialog', {
      name: /Áudio em Português indisponível/i,
    });
    expect(englishDialog.firstElementChild?.className).toContain('bg-white');
    expect(englishDialog.firstElementChild?.className).toContain('text-slate-900');

    fireEvent.click(englishDialog);
    expect(
      screen.queryByRole('dialog', { name: /Áudio em Português indisponível/i }),
    ).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(document.activeElement).toBe(playBtn);
  });

  it('TVProfileView: aplica contraste Light Mode nos modais e navega confirmLogout via fallback keyCode 39/23', async () => {
    const onSignOut = vi.fn();
    render(
      <TVProfileView
        watchlistItems={[makeItem(11, 'Filme Light')]}
        isLightTheme={true}
        onSelectItem={vi.fn()}
        onSignOut={onSignOut}
      />,
    );

    const drawBtn = await screen.findByRole('button', {
      name: /Sortear título da Minha Lista com filtros/i,
    });
    fireEvent.click(drawBtn);
    const drawDialog = screen.getByRole('dialog', { name: /Sortear título da Watchlist/i });
    expect(drawDialog.querySelector('[data-tv-draw-modal="true"]')?.className).toContain('bg-white');
    fireEvent.click(screen.getByRole('button', { name: /Cancelar/i }));

    const logoutBtn = screen.getByRole('button', { name: /Trocar conta \/ Sair/i });
    fireEvent.click(logoutBtn);

    const logoutDialog = screen.getByRole('dialog', { name: /Confirmar saída da conta/i });
    expect(logoutDialog.firstElementChild?.className).toContain('bg-white');

    const cancelLogoutBtn = screen.getByRole('button', { name: /^Cancelar$/i });
    const confirmLogoutBtn = screen.getByRole('button', { name: /Sair da conta/i });
    cancelLogoutBtn.focus();
    expect(document.activeElement).toBe(cancelLogoutBtn);

    // Fallback keyCode 39 (ArrowRight sem e.key padrão em webOS antigo)
    fireEvent.keyDown(window, { key: 'Unidentified', keyCode: 39, which: 39 });
    expect(document.activeElement).toBe(confirmLogoutBtn);

    // Fallback keyCode 23 (DPadCenter)
    fireEvent.keyDown(window, { key: 'Unidentified', keyCode: 23, which: 23 });
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it('MediaCard: episódio novo (0%) não exibe progresso da série (77%) como barra ou percentual do episódio', () => {
    const { container } = render(
      <MediaCard
        variant="continue"
        item={{
          ...makeItem(99, 'Série Teste'),
          type: 'SERIES',
          seasonNumber: 1,
          episodeNumber: 9,
          progressSeconds: 0,
          durationSeconds: 0,
          seriesCompletionPercent: 77,
        }}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByText('Próximo: T1 · E9 · Série 77%')).toBeTruthy();
    expect(screen.queryByText('T1 · E9 · 77%')).toBeNull();
    // Sem barra de progresso quando o episódio ainda está em 0%
    expect(container.querySelector('.h-1\\.5')).toBeNull();
  });

  it('MediaCard: usa group/card e evita colisão entre BookmarkCheck e MoreVertical', () => {
    const { container } = render(
      <MediaCard
        item={makeItem(120, 'Filme Ações')}
        inWatchlist={true}
        onSelect={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain('group/card');
    const actionsBtn = screen.getByRole('button', { name: /Mais ações para Filme Ações/i });
    expect(actionsBtn.className).toContain('md:group-hover/card:opacity-100');
    const bookmarkBadge = container.querySelector('[title="Na Minha Lista"]');
    expect(bookmarkBadge?.className).toContain('sm:mr-8');
  });

  it('TVHeroBanner: reflete watchlistIds dinamicamente e dispara onMoveLeftToSidebar com keyCode 37', () => {
    const onMoveLeft = vi.fn();
    const item = { ...makeItem(55, 'Hero Filme'), inWatchlist: true };

    render(
      <TVHeroBanner
        items={[item]}
        watchlistIds={new Set()}
        onPlay={vi.fn()}
        onDetails={vi.fn()}
        onToggleWatchlist={vi.fn()}
        onMoveLeftToSidebar={onMoveLeft}
      />,
    );

    const watchlistBtn = screen.getByRole('button', { name: /Minha Lista/i });
    expect(watchlistBtn).toHaveAttribute('aria-pressed', 'false');

    const playBtn = screen.getByRole('button', { name: /Assistir/i });
    fireEvent.keyDown(playBtn, { key: 'Unidentified', keyCode: 37, which: 37 });
    expect(onMoveLeft).toHaveBeenCalledTimes(1);
  });

  it('TVTitleDetailModal: desabilita Play para Em Breve e exibe erro quando não há trailer', async () => {
    const futureItem = {
      ...makeItem(77, 'Filme Futuro'),
      releaseDate: '2099-12-31',
      releaseYear: 2099,
    };

    render(
      <TVTitleDetailModal
        item={futureItem}
        inWatchlist={false}
        onClose={vi.fn()}
        onWatchlistChange={vi.fn()}
        onStartPlayback={vi.fn()}
      />,
    );

    const playBtn = await screen.findByRole('button', { name: /Em Breve/i });
    expect(playBtn).toBeDisabled();

    const trailerBtn = screen.getByRole('button', { name: /Ver Trailer/i });
    fireEvent.click(trailerBtn);
    expect(await screen.findByText(/Trailer indisponível para este título\./i)).toBeInTheDocument();
  });

  it('TVProfileView & formatTVDurationHms: profile-shortcuts possui data-tv-nav-wrap="true" e formatTVDurationHms formata sem padStart', () => {
    expect(formatTVDurationHms(3661)).toBe('01:01:01');
    const { container } = render(
      <TVProfileView
        watchlistItems={[]}
        onSelectItem={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );
    const shortcuts = container.querySelector('[data-tv-nav-row="profile-shortcuts"]');
    expect(shortcuts).toHaveAttribute('data-tv-nav-wrap', 'true');
  });

  it('tv-types: DEFAULT_TV_PREFERENCES inclui subtitleBgOpacity, whatDidTheySayEnabled, secondarySubtitleLanguage e autoSkipIntro', () => {
    expect(DEFAULT_TV_PREFERENCES.subtitleBgOpacity).toBe('medium');
    expect(DEFAULT_TV_PREFERENCES.whatDidTheySayEnabled).toBe(true);
    expect(DEFAULT_TV_PREFERENCES.secondarySubtitleLanguage).toBe('off');
    expect(DEFAULT_TV_PREFERENCES.autoSkipIntro).toBe(false);
  });

  it('TVSettingsView: seção Avançado inicia recolhida, expande ao clicar e exibe Player Padrão, Fallback e Diagnóstico', async () => {
    render(
      <TVSettingsView
        preferences={DEFAULT_TV_PREFERENCES}
        onUpdatePreferences={vi.fn()}
        onClearLocalCache={vi.fn()}
      />,
    );

    expect(screen.queryByTestId('tv-settings-player-engine')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tv-settings-auto-fallback')).not.toBeInTheDocument();

    const toggle = screen.getByTestId('tv-settings-advanced-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('tv-settings-player-engine')).toBeInTheDocument();
    expect(screen.getByTestId('tv-settings-auto-fallback')).toBeInTheDocument();
    expect(screen.getByText('Diagnóstico Técnico')).toBeInTheDocument();
  });

  it('TVSettingsView: handleCheckUpdates em webOS consulta /api/app-version?platform=webos e informa atualização .ipk', async () => {
    document.documentElement.dataset.tvPlatform = 'webos';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ version: '9.9.9' }),
    } as Response);

    render(
      <TVSettingsView
        preferences={DEFAULT_TV_PREFERENCES}
        onUpdatePreferences={vi.fn()}
        onClearLocalCache={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Verificar Atualizações/i }));

    expect(await screen.findByText(/Nova versão v9\.9\.9 disponível/i)).toBeInTheDocument();
    expect(screen.getByText(/\.ipk/i)).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/app-version?platform=webos',
      expect.objectContaining({ cache: 'no-store' }),
    );
    delete document.documentElement.dataset.tvPlatform;
  });

  it('TVProfileView: atalho Estatísticas & Próximos Episódios exibe horas assistidas, títulos vistos, média de baldes e agenda', async () => {
    render(
      <TVProfileView
        watchlistItems={[]}
        onSelectItem={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId('tv-profile-stats-shortcut'));

    expect(await screen.findByTestId('tv-profile-stats-view')).toBeInTheDocument();
    expect(await screen.findByText('30h')).toBeInTheDocument();
    expect(screen.getByText('16')).toBeInTheDocument();
    expect(screen.getByText(/4\.5/)).toBeInTheDocument();
    expect(screen.getByText('Severance')).toBeInTheDocument();
    expect(screen.getByText('S02E05')).toBeInTheDocument();
  });

  it('TVSeriesDownloadModal: exibe aviso limpo quando offline não é suportado', async () => {
    mockIsOfflineDownloadSupported.mockResolvedValueOnce(false);
    const seriesItem: TVCatalogRailItem = { ...makeItem(301, 'Série Offline'), type: 'SERIES' };

    render(
      <TVSeriesDownloadModal
        item={seriesItem}
        seasons={[
          {
            seasonNumber: 1,
            name: 'Temporada 1',
            airDate: null,
            episodeCount: 1,
            posterPath: null,
            episodes: [{ episodeNumber: 1, name: 'Piloto', runtimeMinutes: 45, overview: null, airDate: null, stillPath: null, tmdbRating: null }],
          },
        ]}
        onClose={vi.fn()}
      />,
    );

    expect(
      await screen.findByText(/Downloads offline indisponíveis nesta plataforma/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Baixar Temporada 1 inteira/i)).toBeNull();
  });

  it('TVSeriesDownloadModal: permite baixar temporada inteira ou episódios selecionados e restaura foco no Back', async () => {
    mockIsOfflineDownloadSupported.mockResolvedValue(true);
    mockStartQuickSeriesDownload.mockClear();

    const returnBtn = document.createElement('button');
    returnBtn.textContent = 'Voltar Origem';
    document.body.appendChild(returnBtn);
    const focusSpy = vi.spyOn(returnBtn, 'focus');

    const onClose = vi.fn();
    const seriesItem: TVCatalogRailItem = { ...makeItem(302, 'Severance'), type: 'SERIES' };

    render(
      <TVSeriesDownloadModal
        item={seriesItem}
        seasons={[
          {
            seasonNumber: 1,
            name: 'Temporada 1',
            airDate: null,
            episodeCount: 2,
            posterPath: null,
            episodes: [
              { episodeNumber: 1, name: 'Good News About Hell', runtimeMinutes: 57, overview: null, airDate: null, stillPath: null, tmdbRating: null },
              { episodeNumber: 2, name: 'Half Loop', runtimeMinutes: 55, overview: null, airDate: null, stillPath: null, tmdbRating: null },
            ],
          },
          {
            seasonNumber: 2,
            name: 'Temporada 2',
            airDate: null,
            episodeCount: 1,
            posterPath: null,
            episodes: [{ episodeNumber: 1, name: 'Hello, Ms. Cobel', runtimeMinutes: 50, overview: null, airDate: null, stillPath: null, tmdbRating: null }],
          },
        ]}
        returnFocusEl={returnBtn}
        onClose={onClose}
      />,
    );

    const fullSeasonBtn = await screen.findByRole('button', {
      name: /Baixar Temporada 1 inteira/i,
    });
    await act(async () => {
      fireEvent.click(fullSeasonBtn);
    });
    expect(mockStartQuickSeriesDownload).toHaveBeenCalledWith(
      expect.objectContaining({
        contentId: 302,
        seasonNumber: 1,
        episodes: [
          { episodeNumber: 1, title: 'Good News About Hell' },
          { episodeNumber: 2, title: 'Half Loop' },
        ],
      }),
    );

    // Seleciona apenas E2 e baixa selecionados
    mockStartQuickSeriesDownload.mockClear();
    const ep2Checkbox = screen.getByRole('checkbox', { name: /E2 · Half Loop/i });
    fireEvent.click(ep2Checkbox);
    expect(ep2Checkbox).toHaveAttribute('aria-checked', 'true');

    const selectedBtn = screen.getByRole('button', { name: /Baixar Selecionados \(1\)/i });
    await act(async () => {
      fireEvent.click(selectedBtn);
    });
    expect(mockStartQuickSeriesDownload).toHaveBeenCalledWith(
      expect.objectContaining({
        contentId: 302,
        seasonNumber: 1,
        episodes: [{ episodeNumber: 2, title: 'Half Loop' }],
      }),
    );

    // Back (10009 Tizen/webOS) fecha e restaura foco
    vi.useFakeTimers();
    fireEvent.keyDown(window, { key: 'GoBack', keyCode: 10009, which: 10009 });
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(30);
    });
    expect(focusSpy).toHaveBeenCalled();
    vi.useRealTimers();
    returnBtn.remove();
  });

  it('MediaCard & TVHeroBanner: segurar Enter por 600ms dispara onOpenActions e toque curto dispara ação principal', () => {
    vi.useFakeTimers();
    const onSelect = vi.fn();
    const onCardActions = vi.fn();
    const onHeroPlay = vi.fn();
    const onHeroActions = vi.fn();
    const cardItem = makeItem(401, 'Filme Long Press');
    const heroItem = makeItem(402, 'Hero Long Press');

    const { container } = render(
      <div>
        <MediaCard item={cardItem} onSelect={onSelect} onOpenActions={onCardActions} />
        <TVHeroBanner
          items={[heroItem]}
          watchlistIds={new Set()}
          onPlay={onHeroPlay}
          onDetails={vi.fn()}
          onToggleWatchlist={vi.fn()}
          onOpenActions={onHeroActions}
        />
      </div>,
    );

    const cardBtn = container.querySelector('[data-tv-card-id="401"]') as HTMLButtonElement;
    // Segurar Enter por 600ms abre ações do card
    fireEvent.keyDown(cardBtn, { key: 'Enter', keyCode: 13, which: 13 });
    act(() => {
      vi.advanceTimersByTime(590);
    });
    expect(onCardActions).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(onCardActions).toHaveBeenCalledTimes(1);
    fireEvent.keyUp(cardBtn, { key: 'Enter', keyCode: 13, which: 13 });
    expect(onSelect).not.toHaveBeenCalled();

    // Segurar Enter por 600ms no Play do HeroBanner abre ações do Hero
    const heroPlayBtn = screen.getByRole('button', { name: /^Assistir$/i });
    fireEvent.keyDown(heroPlayBtn, { key: 'Enter', keyCode: 13, which: 13 });
    act(() => {
      vi.advanceTimersByTime(610);
    });
    expect(onHeroActions).toHaveBeenCalledTimes(1);
    fireEvent.keyUp(heroPlayBtn, { key: 'Enter', keyCode: 13, which: 13 });
    expect(onHeroPlay).not.toHaveBeenCalled();

    // Pressão curta no Hero Play dispara onPlay
    fireEvent.keyDown(heroPlayBtn, { key: 'Enter', keyCode: 13, which: 13 });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.keyUp(heroPlayBtn, { key: 'Enter', keyCode: 13, which: 13 });
    expect(onHeroPlay).toHaveBeenCalledTimes(1);

    vi.useRealTimers();
  });

  it('TVProfileSelectorModal: seleciona perfil diretamente e exige PIN de 4 dígitos ao sair do Modo Kids para adulto com PIN', async () => {
    const profiles = [
      { id: 'p-adult', name: 'Leo', isKids: false, maxBrAge: null, hasPin: true, isDefault: true },
      { id: 'p-kids', name: 'Bia', isKids: true, maxBrAge: 10, hasPin: false, isDefault: false },
    ];
    const onSelectProfile = vi.fn();
    const onClose = vi.fn();

    // 1) Saindo de adulto para Kids: seleciona direto sem PIN
    const { unmount } = render(
      <TVProfileSelectorModal
        profiles={profiles}
        currentProfileId="p-adult"
        onSelectProfile={onSelectProfile}
        onClose={onClose}
      />,
    );
    expect(screen.getByText('Quem está assistindo?')).toBeInTheDocument();
    expect(screen.getByText('KIDS')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Bia/i }));
    expect(onSelectProfile).toHaveBeenCalledWith(profiles[1]);
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();

    // 2) Saindo de Kids para adulto com PIN: exige PIN de 4 dígitos
    onSelectProfile.mockClear();
    onClose.mockClear();
    vi.mocked(verifyHouseholdProfilePin)
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true });

    render(
      <TVProfileSelectorModal
        profiles={profiles}
        currentProfileId="p-kids"
        onSelectProfile={onSelectProfile}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Leo/i }));
    expect(screen.getByText('PIN para Leo')).toBeInTheDocument();
    expect(onSelectProfile).not.toHaveBeenCalled();

    // Digita PIN errado (1234)
    for (const d of ['1', '2', '3', '4']) {
      fireEvent.click(screen.getByRole('button', { name: `Dígito ${d}` }));
    }
    expect(await screen.findByRole('alert')).toHaveTextContent('PIN incorreto');
    expect(verifyHouseholdProfilePin).toHaveBeenCalledWith('p-adult', '1234');
    expect(onSelectProfile).not.toHaveBeenCalled();

    // Digita PIN correto (9876)
    for (const d of ['9', '8', '7', '6']) {
      fireEvent.click(screen.getByRole('button', { name: `Dígito ${d}` }));
    }
    await vi.waitFor(() => {
      expect(verifyHouseholdProfilePin).toHaveBeenCalledWith('p-adult', '9876');
      expect(onSelectProfile).toHaveBeenCalledWith(profiles[0]);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('TVTitleDetailModal: exibe selo social compacto quando getTitleReviews retorna avaliações', async () => {
    vi.mocked(getTitleReviews).mockResolvedValueOnce({
      summary: { count: 4, averageRating: 4.8 },
      viewerHasWatched: true,
      items: [
        {
          id: 'rev-1',
          username: 'ana',
          rating: 5,
          body: 'Spoiler pesado aqui',
          hasSpoiler: true,
          createdAt: '2026-12-29T00:00:00.000Z',
          user: {
            id: 'u-1',
            username: 'ana',
            displayName: 'Ana',
            avatarUrl: null,
          },
        },
      ],
    });

    render(
      <TVTitleDetailModal
        item={makeItem(42, 'Filme Social')}
        inWatchlist={false}
        onClose={vi.fn()}
        onWatchlistChange={vi.fn()}
        onStartPlayback={vi.fn()}
      />,
    );

    expect(
      await screen.findByText(/4 amigo\(s\)\/avaliação\(ões\) · Média 4\.8/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Spoiler pesado aqui')).not.toBeInTheDocument();
  });
});
