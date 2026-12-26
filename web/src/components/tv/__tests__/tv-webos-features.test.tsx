import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TVHeroBanner } from '../TVHeroBanner';
import { TVNavigationSidebar } from '../TVNavigationSidebar';
import { TVProfileView } from '../TVProfileView';
import { MediaCard } from '../MediaCard';
import { TVSettingsView } from '../TVSettingsView';
import { TVTitleDetailModal } from '../TVTitleDetailModal';
import { DEFAULT_TV_PREFERENCES, type TVCatalogRailItem } from '../tv-types';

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
  joinCoopRoom: vi.fn(),
  startCoopRound: vi.fn(),
  voteCoopRound: vi.fn(),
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
});
