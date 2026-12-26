import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TVHeroBanner } from '../TVHeroBanner';
import { TVNavigationSidebar } from '../TVNavigationSidebar';
import { TVProfileView } from '../TVProfileView';
import { TVSettingsView } from '../TVSettingsView';
import { DEFAULT_TV_PREFERENCES, type TVCatalogRailItem } from '../tv-types';

vi.mock('@/lib/api', () => ({
  getApiBaseUrl: () => 'http://localhost:3001/api/v1',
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

vi.mock('@/lib/cinestream-addons-api', () => ({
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
});
