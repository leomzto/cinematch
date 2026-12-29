import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { TVHeroBanner } from '../TVHeroBanner';
import { TVNavigationSidebar } from '../TVNavigationSidebar';
import { MobileBottomNav, MobileTopBar } from '../MobileBottomNav';
import { initNativeTvAdapters } from '../../../../../tv/core/src/native-tv-adapters';
import { MediaCard } from '../MediaCard';
import { MediaRail } from '../MediaRail';
import { RatingPopcornSelector } from '../RatingPopcornSelector';
import { TVPlayerOverlay } from '../TVPlayerOverlay';
import { TVSearchView } from '../TVSearchView';
import { TVSettingsView } from '../TVSettingsView';
import { useTVGridNavigation } from '../useTVGridNavigation';
import {
  mergeRemotePlaybackProgress,
  removePlaybackProgress,
  savePlaybackProgress,
} from '@/lib/cinestream-api';
import {
  CLAQUET_APP_VERSION,
  DEFAULT_TV_PREFERENCES,
  type TVCatalogRailItem,
} from '../tv-types';

vi.mock('@/lib/api', () => ({
  getApiBaseUrl: () => 'http://localhost:3001/api/v1',
  getProviders: vi.fn().mockResolvedValue([
    { id: 203, name: 'Netflix' },
    { id: 26, name: 'Amazon Prime Video' },
  ]),
  apiRequest: vi.fn().mockResolvedValue({
    items: [],
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  }),
}));

const sampleItem: TVCatalogRailItem = {
  id: 101,
  tmdbId: 101,
  type: 'MOVIE',
  title: 'Filme Destaque',
  originalTitle: 'Featured Movie',
  overview: 'Sinopse do filme destaque para teste de scroll.',
  posterPath: '/poster.jpg',
  backdropPath: '/backdrop.jpg',
  releaseYear: 2025,
  releaseDate: '2025-01-15',
  runtimeMinutes: 120,
  tmdbRating: 8.4,
  imdbRating: 8.1,
  effectiveBrAge: 14,
  genres: [{ id: 28, name: 'Ação' }],
  hasDirectPlayback: true,
  hasPtBrSubtitles: true,
  hasPtBrAudio: true,
  officialLinksCount: 0,
};

function HeroAndRailsHarness() {
  const [sidebarExpanded, setSidebarExpanded] = useState(false);

  useTVGridNavigation({
    enabled: true,
    sidebarExpanded,
    onOpenSidebar: () => setSidebarExpanded(true),
    onCloseSidebar: () => setSidebarExpanded(false),
  });

  return (
    <main data-tv-main="true">
      <TVHeroBanner
        items={[sampleItem]}
        watchlistIds={new Set()}
        onPlay={vi.fn()}
        onDetails={vi.fn()}
        onToggleWatchlist={vi.fn()}
      />
      <div data-tv-nav-row="rail-1" data-tv-rail="true">
        <button type="button">Card L1-1</button>
        <button type="button">Card L1-2</button>
      </div>
      <div data-tv-nav-row="rail-2" data-tv-rail="true">
        <button type="button">Card L2-1</button>
        <button type="button">Card L2-2</button>
      </div>
    </main>
  );
}

describe('P0.1 e P0.2 — Claquet TV+ Navegação e Busca sem IME', () => {
  const originalOffsetParent = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'offsetParent',
  );
  const originalIntersectionObserver = globalThis.IntersectionObserver;

  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      configurable: true,
      get() {
        return document.body;
      },
    });
    if (!globalThis.IntersectionObserver) {
      globalThis.IntersectionObserver = class MockIntersectionObserver {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
        takeRecords = vi.fn().mockReturnValue([]);
        root = null;
        rootMargin = '';
        thresholds = [];
      } as unknown as typeof IntersectionObserver;
    }
  });

  afterEach(() => {
    if (originalOffsetParent) {
      Object.defineProperty(HTMLElement.prototype, 'offsetParent', originalOffsetParent);
    }
    globalThis.IntersectionObserver = originalIntersectionObserver;
    vi.restoreAllMocks();
  });

  it('P0.2: rola integralmente até o topo (0) ao subir dos cards para o Hero Banner', () => {
    const scrollToSpy = vi.fn();
    const scrollBySpy = vi.fn();
    Object.defineProperty(window, 'scrollTo', {
      configurable: true,
      value: scrollToSpy,
      writable: true,
    });
    Object.defineProperty(window, 'scrollBy', {
      configurable: true,
      value: scrollBySpy,
      writable: true,
    });

    render(<HeroAndRailsHarness />);

    const heroPlayBtn = screen.getByRole('button', { name: /Assistir/i });
    const cardL1 = screen.getByRole('button', { name: 'Card L1-1' });
    const cardL2 = screen.getByRole('button', { name: 'Card L2-1' });

    // Simula Hero parcialmente rolado para cima, mas botão ainda em top >= 24 (cenário do bug!)
    vi.spyOn(heroPlayBtn, 'getBoundingClientRect').mockReturnValue({
      top: 40,
      bottom: 88,
      left: 40,
      right: 180,
      width: 140,
      height: 48,
      x: 40,
      y: 40,
      toJSON: () => ({}),
    });
    vi.spyOn(cardL1, 'getBoundingClientRect').mockReturnValue({
      top: 320,
      bottom: 520,
      left: 40,
      right: 180,
      width: 140,
      height: 200,
      x: 40,
      y: 320,
      toJSON: () => ({}),
    });
    vi.spyOn(cardL2, 'getBoundingClientRect').mockReturnValue({
      top: 620,
      bottom: 820,
      left: 40,
      right: 180,
      width: 140,
      height: 200,
      x: 40,
      y: 620,
      toJSON: () => ({}),
    });

    act(() => {
      heroPlayBtn.focus();
    });
    scrollToSpy.mockClear();

    // Hero -> Linha 1 -> Linha 2 -> Linha 1 -> Hero
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(cardL1);

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(cardL2);

    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(cardL1);

    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(heroPlayBtn);

    expect(scrollToSpy).toHaveBeenCalled();
    const lastCall = scrollToSpy.mock.calls[scrollToSpy.mock.calls.length - 1];
    expect(
      (lastCall[0] === 0 && lastCall[1] === 0) ||
        (typeof lastCall[0] === 'object' && lastCall[0]?.top === 0),
    ).toBe(true);
  });

  it('P0.1: TVSearchView suprime IME nativo, não usa <input>/textbox e responde a teclado 6x6 + Backspace', () => {
    const setSoftInputSuppressed = vi.fn();
    const hideSoftKeyboard = vi.fn();
    (
      window as Window & {
        ClaquetNativeApp?: {
          setSoftInputSuppressed?: (v: boolean) => void;
          hideSoftKeyboard?: () => void;
        };
      }
    ).ClaquetNativeApp = {
      setSoftInputSuppressed,
      hideSoftKeyboard,
    };

    const { container, unmount } = render(
      <TVSearchView
        genres={[{ id: 28, name: 'Ação' }]}
        watchlistIds={new Set()}
        initialSuggestions={[]}
        onSelectItem={vi.fn()}
      />,
    );

    expect(container.querySelector('input, textarea')).toBeNull();
    expect(container.querySelector('[role="textbox"]')).toBeNull();
    expect(setSoftInputSuppressed).toHaveBeenCalledWith(true);
    expect(hideSoftKeyboard).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'M' }));
    fireEvent.click(screen.getByRole('button', { name: 'A' }));
    fireEvent.click(screen.getByRole('button', { name: 'T' }));

    const visor = screen.getByLabelText('Texto da busca');
    expect(visor).toHaveTextContent('MAT');

    fireEvent.keyDown(window, { key: 'Backspace' });
    expect(visor).toHaveTextContent('MA');

    unmount();
    expect(setSoftInputSuppressed).toHaveBeenCalledWith(false);
    delete (window as Window & { ClaquetNativeApp?: unknown }).ClaquetNativeApp;
  });

  it('Fase 2: MediaRail dispara onLoadMore perto do fim e reseta quando items cresce', () => {
    const onLoadMore = vi.fn();
    const makeItems = (count: number): TVCatalogRailItem[] =>
      Array.from({ length: count }, (_, idx) => ({
        ...sampleItem,
        id: 1000 + idx,
        tmdbId: 1000 + idx,
        title: `Filme ${idx + 1}`,
      }));

    const { rerender } = render(
      <MediaRail
        id="popular"
        title="Populares"
        items={makeItems(5)}
        watchlistIds={new Set()}
        onSelectItem={vi.fn()}
        onLoadMore={onLoadMore}
      />,
    );

    fireEvent.focus(screen.getByRole('button', { name: /Filme 3/i }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    // Segundo foco antes de crescer não duplica chamada
    fireEvent.focus(screen.getByRole('button', { name: /Filme 4/i }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    // Quando novos itens chegam, loadedMoreRef reseta e permite nova página
    rerender(
      <MediaRail
        id="popular"
        title="Populares"
        items={makeItems(8)}
        watchlistIds={new Set()}
        onSelectItem={vi.fn()}
        onLoadMore={onLoadMore}
      />,
    );

    fireEvent.focus(screen.getByRole('button', { name: /Filme 7/i }));
    expect(onLoadMore).toHaveBeenCalledTimes(2);
  });

  it('Fase 2: MediaCard limpa timer de long-press ao desmontar sem disparar onOpenActions', () => {
    vi.useFakeTimers();
    const onOpenActions = vi.fn();

    const { container, unmount } = render(
      <MediaCard
        item={sampleItem}
        onSelect={vi.fn()}
        onOpenActions={onOpenActions}
      />,
    );

    const btn = container.querySelector('[data-tv-focusable="true"]') as HTMLButtonElement;
    fireEvent.keyDown(btn, { key: 'Enter' });
    unmount();

    act(() => {
      vi.advanceTimersByTime(700);
    });

    expect(onOpenActions).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('Fase 3: TVHeroBanner exibe data-tv-hero-banner, gêneros e badge Dublado PT-BR', () => {
    const { container } = render(
      <TVHeroBanner
        items={[sampleItem]}
        watchlistIds={new Set()}
        onPlay={vi.fn()}
        onDetails={vi.fn()}
        onToggleWatchlist={vi.fn()}
      />,
    );

    expect(container.querySelector('[data-tv-hero-banner="true"]')).not.toBeNull();
    expect(screen.getByText('Dublado PT-BR')).toBeInTheDocument();
    expect(screen.getByText('Ação')).toBeInTheDocument();
  });

  it('Fase 4: TVHeroBanner permite avançar manualmente para o próximo destaque via D-Pad', () => {
    const secondItem: TVCatalogRailItem = {
      ...sampleItem,
      id: 202,
      tmdbId: 202,
      title: 'Segundo Destaque',
    };

    render(
      <TVHeroBanner
        items={[sampleItem, secondItem]}
        watchlistIds={new Set()}
        onPlay={vi.fn()}
        onDetails={vi.fn()}
        onToggleWatchlist={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Filme Destaque' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Próximo destaque' }));
    expect(screen.getByRole('heading', { name: 'Segundo Destaque' })).toBeInTheDocument();
  });

  it('Fase 4: TVSearchView exibe e aciona Limpar busca e filtros no estado vazio', () => {
    render(
      <TVSearchView
        genres={[{ id: 28, name: 'Ação' }]}
        watchlistIds={new Set()}
        initialSuggestions={[]}
        onSelectItem={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'X' }));
    const visor = screen.getByLabelText('Texto da busca');
    expect(visor).toHaveTextContent('X');

    const resetBtn = screen.getByRole('button', { name: /Limpar busca e filtros/i });
    fireEvent.click(resetBtn);
    expect(visor).toHaveTextContent('Selecione as letras abaixo...');
  });

  it('Fase 4 Ciclo 2: TVSettingsView renderiza settings-theme com botões focáveis', () => {
    const { container } = render(
      <TVSettingsView
        preferences={DEFAULT_TV_PREFERENCES}
        onUpdatePreferences={vi.fn()}
        onClearLocalCache={vi.fn()}
      />,
    );

    const themeRow = container.querySelector('[data-tv-nav-row="settings-theme"]');
    expect(themeRow).not.toBeNull();
    expect(screen.getByRole('button', { name: /Tema:/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Verificar Atualizações/i })).toBeInTheDocument();
  });

  it('Fase 4 Ciclo 3: version.json está sincronizado com CLAQUET_APP_VERSION e URLs oficiais', () => {
    const versionPath = path.resolve(process.cwd(), 'public/tv/version.json');
    const raw = fs.readFileSync(versionPath, 'utf-8');
    const versionJson = JSON.parse(raw) as {
      version: string;
      versionCode: number;
      apkUrl: string;
      tv: { version: string; versionCode: number; apkUrl: string };
      mobile: { version: string; versionCode: number; apkUrl: string };
    };

    const expectedVersion = CLAQUET_APP_VERSION.replace(/^v/, '');
    expect(versionJson.version).toBe(expectedVersion);
    expect(versionJson.tv.version).toBe(expectedVersion);
    expect(versionJson.mobile.version).toBe(expectedVersion);
    expect(versionJson.tv.versionCode).toBe(versionJson.versionCode);
    expect(versionJson.mobile.versionCode).toBe(versionJson.versionCode);

    const prefix = `https://github.com/leomzto/cinematch/releases/download/v${expectedVersion}/`;
    for (const url of [versionJson.apkUrl, versionJson.tv.apkUrl, versionJson.mobile.apkUrl]) {
      expect(url.startsWith(prefix)).toBe(true);
      expect(url).not.toContain('/releases/latest/download/');
      expect(url).toContain(`v${expectedVersion}`);
    }

    const repoRoot = path.resolve(process.cwd(), '..');
    const gradleRaw = fs.readFileSync(
      path.join(repoRoot, 'mobile/android/app/build.gradle'),
      'utf-8',
    );
    expect(gradleRaw).toContain(`versionCode ${versionJson.versionCode}`);
    expect(gradleRaw).toContain(`versionName "${expectedVersion}"`);

    const tizenXml = fs.readFileSync(path.join(repoRoot, 'tv/tizen/config.xml'), 'utf-8');
    expect(tizenXml).toContain(`version="${expectedVersion}"`);

    const webosAppInfo = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'tv/webos/appinfo.json'), 'utf-8'),
    ) as { version: string };
    expect(webosAppInfo.version).toBe(expectedVersion);
  });

  it('Ciclo 2/5 (v1.8.8): RatingPopcornSelector expõe aria-pressed e aciona onRate e onToggleLike', () => {
    const onRate = vi.fn();
    const onToggleLike = vi.fn();

    render(
      <RatingPopcornSelector
        rating={4}
        liked={true}
        onRate={onRate}
        onToggleLike={onToggleLike}
      />,
    );

    const bucket4 = screen.getByRole('button', { name: 'Avaliar com 4 baldes de pipoca' });
    const bucket5 = screen.getByRole('button', { name: 'Avaliar com 5 baldes de pipoca' });
    expect(bucket4).toHaveAttribute('aria-pressed', 'true');
    expect(bucket5).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(bucket5);
    expect(onRate).toHaveBeenCalledWith(5);

    const gostei = screen.getByRole('button', { name: 'Gostei' });
    const naoGostei = screen.getByRole('button', { name: 'Não gostei' });
    expect(gostei).toHaveAttribute('aria-pressed', 'true');
    expect(naoGostei).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(gostei);
    fireEvent.click(naoGostei);
    expect(onToggleLike).toHaveBeenNthCalledWith(1, true);
    expect(onToggleLike).toHaveBeenNthCalledWith(2, false);
  });

  it('Sprint 3/5 (v1.8.11): TVHeroBanner navega entre destaques e TVNavigationSidebar expõe aria-current', () => {
    const secondItem: TVCatalogRailItem = {
      ...sampleItem,
      id: 202,
      tmdbId: 202,
      title: 'Segundo Destaque',
    };

    render(
      <TVHeroBanner
        items={[sampleItem, secondItem]}
        watchlistIds={new Set()}
        onPlay={vi.fn()}
        onDetails={vi.fn()}
        onToggleWatchlist={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Filme Destaque' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Destaque 1: Filme Destaque' })).toHaveAttribute(
      'aria-current',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Próximo destaque' }));
    expect(screen.getByRole('heading', { name: 'Segundo Destaque' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Destaque 2: Segundo Destaque' })).toHaveAttribute(
      'aria-current',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Destaque anterior' }));
    expect(screen.getByRole('heading', { name: 'Filme Destaque' })).toBeInTheDocument();

    render(
      <TVNavigationSidebar
        activeSection="movies"
        onSelectSection={vi.fn()}
        expanded={false}
        onExpandedChange={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Filmes' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Buscar' })).not.toHaveAttribute('aria-current');
  });

  it('Sprint 4/5 (v1.8.12): MobileTopBar e MobileBottomNav expõem aria-current="page" e acionam onSelectSection', () => {
    const onSelectSection = vi.fn();
    render(
      <>
        <MobileTopBar activeSection="movies" onSelectSection={onSelectSection} />
        <MobileBottomNav activeSection="watchlist" onSelectSection={onSelectSection} />
      </>,
    );

    expect(screen.getByRole('button', { name: 'Filmes' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Séries' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('button', { name: 'Minha Lista' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('button', { name: 'Buscar' })).not.toHaveAttribute('aria-current');

    fireEvent.click(screen.getByRole('button', { name: 'Séries' }));
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(onSelectSection).toHaveBeenNthCalledWith(1, 'series');
    expect(onSelectSection).toHaveBeenNthCalledWith(2, 'search');
  });

  it('Sprint 5/5 (v1.8.13): initNativeTvAdapters registra teclas Tizen e trata cursorStateChange do webOS', () => {
    const registerKey = vi.fn();
    (window as unknown as { tizen?: { tvinputdevice?: { registerKey: (k: string) => void } } }).tizen = {
      tvinputdevice: { registerKey },
    };

    const addDocListenerSpy = vi.spyOn(document, 'addEventListener');
    const addWinListenerSpy = vi.spyOn(window, 'addEventListener');
    initNativeTvAdapters();
    initNativeTvAdapters();

    const cursorListeners = addDocListenerSpy.mock.calls.filter(
      ([eventName]) => eventName === 'cursorStateChange',
    );
    expect(cursorListeners).toHaveLength(1);
    const focusListeners = addWinListenerSpy.mock.calls.filter(
      ([eventName]) => eventName === 'focus',
    );
    const pageshowListeners = addWinListenerSpy.mock.calls.filter(
      ([eventName]) => eventName === 'pageshow',
    );
    expect(focusListeners.length).toBeLessThanOrEqual(1);
    expect(pageshowListeners.length).toBeLessThanOrEqual(1);

    expect(registerKey).toHaveBeenCalledWith('MediaPlayPause');
    expect(registerKey).toHaveBeenCalledWith('MediaStop');
    expect(registerKey).toHaveBeenCalledWith('MediaTrackNext');
    expect(registerKey).toHaveBeenCalledWith('MediaTrackPrevious');
    expect(registerKey).toHaveBeenCalledWith('Search');
    expect(registerKey).toHaveBeenCalledWith('Info');
    expect(registerKey).toHaveBeenCalledWith('Caption');
    expect(registerKey).toHaveBeenCalledWith('Menu');
    expect(registerKey).toHaveBeenCalledWith('Tools');
    expect(registerKey).toHaveBeenCalledWith('Exit');

    document.dispatchEvent(new CustomEvent('cursorStateChange', { detail: { visibility: true } }));
    expect(document.documentElement.dataset.webosCursor).toBe('visible');

    document.dispatchEvent(new CustomEvent('cursorStateChange', { detail: { visibility: false } }));
    expect(document.documentElement.dataset.webosCursor).toBe('hidden');
  });

  it('v1.8.20 (P0): TVSearchView mantém layout lateral de 2 colunas em telas >= md (Android TV/Smart TV)', () => {
    const { container } = render(
      <TVSearchView
        genres={[]}
        watchlistIds={new Set()}
        userBadges={{}}
        initialSuggestions={[sampleItem]}
        onSelectItem={vi.fn()}
      />,
    );

    const split = container.querySelector('[data-tv-search-split="true"]');
    const leftPane = container.querySelector('[data-tv-split-pane="left"]');
    const rightPane = container.querySelector('[data-tv-split-pane="right"]');
    const searchCard = container.querySelector('[data-tv-search-card="true"]');
    expect(split).toHaveClass('md:flex-row');
    expect(leftPane).toHaveClass('md:w-[36%]');
    expect(rightPane).not.toBeNull();
    expect(searchCard).toHaveClass('sm:w-1/3');
  });

  it('v1.8.24: TVPlayerOverlay converte legenda SRT e exibe overlay customizado sincronizado com currentTime', async () => {
    const srtPayload = '1\n00:00:01,000 --> 00:00:05,000\nOlá Android TV\n';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      text: async () => srtPayload,
    } as Response);

    const { container } = render(
      <TVPlayerOverlay
        title="Matrix"
        sources={[
          {
            providerId: 'king-cine',
            providerName: 'King Cine',
            kind: 'DIRECT_PLAYBACK',
            url: 'https://cdn.example.com/movie.mp4',
            format: 'MP4',
            quality: '1080p',
            hasPtBrAudio: false,
            audioTracks: [],
            subtitleTracks: [
              {
                code: 'pt-BR',
                label: 'Português (BR)',
                url: 'https://subs.example.com/matrix.srt',
                format: 'srt',
                isDefault: true,
              },
            ],
          },
        ]}
        preferences={{ ...DEFAULT_TV_PREFERENCES, subtitleLanguage: 'pt-BR' }}
        screensaverBackdrops={[]}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://subs.example.com/matrix.srt',
        expect.any(Object),
      );
    });

    const video = container.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'currentTime', { value: 2.5, writable: true, configurable: true });
    Object.defineProperty(video, 'duration', { value: 120, writable: true, configurable: true });

    await act(async () => {
      fireEvent.timeUpdate(video);
    });

    await waitFor(() => {
      const overlay = container.querySelector('[data-tv-subtitle-overlay="true"]');
      expect(overlay).not.toBeNull();
      expect(overlay).toHaveTextContent('Olá Android TV');
    });

    fetchSpy.mockRestore();
  });

  it('v1.8.24: mergeRemotePlaybackProgress não ressuscita itens removidos do servidor', () => {
    window.localStorage.clear();
    savePlaybackProgress({
      userId: 'user-1',
      contentId: 999,
      type: 'MOVIE',
      title: 'Filme Removido',
      posterPath: null,
      backdropPath: null,
      positionSeconds: 120,
      durationSeconds: 3600,
      completed: false,
      updatedAt: '2026-12-22T03:00:00.000Z',
    });

    removePlaybackProgress(999, 'user-1');

    const merged = mergeRemotePlaybackProgress('user-1', [
      {
        userId: 'user-1',
        contentId: 999,
        type: 'MOVIE',
        title: 'Filme Removido',
        posterPath: null,
        backdropPath: null,
        positionSeconds: 120,
        durationSeconds: 3600,
        completed: false,
        updatedAt: '2026-12-22T03:00:00.000Z',
      },
    ]);
    expect(merged.continueWatching).toEqual([]);
    expect(merged.pendingSync).toEqual([]);
  });

  it('Sprint 1: grupo de botões com wrap (data-tv-nav-wrap) navega direto entre linhas visuais com ArrowDown/ArrowUp', () => {
    function WrappedButtonsHarness() {
      useTVGridNavigation({
        enabled: true,
        sidebarExpanded: false,
        onOpenSidebar: vi.fn(),
        onCloseSidebar: vi.fn(),
      });
      return (
        <main data-tv-main="true">
          <div data-tv-nav-row="wrapped-actions" data-tv-nav-wrap="true">
            <button type="button">Ação 1</button>
            <button type="button">Ação 2</button>
            <button type="button">Ação 3</button>
            <button type="button">Ação 4</button>
          </div>
        </main>
      );
    }

    render(<WrappedButtonsHarness />);
    const b1 = screen.getByRole('button', { name: 'Ação 1' });
    const b2 = screen.getByRole('button', { name: 'Ação 2' });
    const b3 = screen.getByRole('button', { name: 'Ação 3' });
    const b4 = screen.getByRole('button', { name: 'Ação 4' });

    const mockRect = (el: HTMLElement, top: number, left: number) => {
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
        top,
        bottom: top + 40,
        left,
        right: left + 120,
        width: 120,
        height: 40,
        x: left,
        y: top,
        toJSON: () => ({}),
      });
    };

    mockRect(b1, 100, 40);
    mockRect(b2, 100, 180);
    mockRect(b3, 160, 40);
    mockRect(b4, 160, 180);

    act(() => {
      b1.focus();
    });

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(b3);

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(b4);

    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(b2);
  });

  it('Sprint 1: grade de resultados de busca com leve variação de rect.top move 1 linha visual para baixo no ArrowDown', () => {
    function SearchGridHarness() {
      useTVGridNavigation({
        enabled: true,
        sidebarExpanded: false,
        onOpenSidebar: vi.fn(),
        onCloseSidebar: vi.fn(),
      });
      return (
        <main data-tv-main="true">
          <div data-tv-nav-row="search-results">
            <button type="button">Card 1</button>
            <button type="button">Card 2</button>
            <button type="button">Card 3</button>
            <button type="button">Card 4</button>
            <button type="button">Card 5</button>
            <button type="button">Card 6</button>
          </div>
        </main>
      );
    }

    render(<SearchGridHarness />);
    const cards = [1, 2, 3, 4, 5, 6].map((n) => screen.getByRole('button', { name: `Card ${n}` }));
    const mockCardRect = (el: HTMLElement, top: number, left: number, height = 200) => {
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
        top,
        bottom: top + height,
        left,
        right: left + 140,
        width: 140,
        height,
        x: left,
        y: top,
        toJSON: () => ({}),
      });
    };

    // Linha 1: Card 1 está com scale (top ligeiramente menor, height maior)
    mockCardRect(cards[0], 94, 40, 212);
    mockCardRect(cards[1], 100, 200, 200);
    mockCardRect(cards[2], 100, 360, 200);
    // Linha 2
    mockCardRect(cards[3], 340, 40, 200);
    mockCardRect(cards[4], 340, 200, 200);
    mockCardRect(cards[5], 340, 360, 200);

    act(() => {
      cards[0].focus();
    });

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(cards[3]);
  });

  it('Sprint 1: Next Episode no TVPlayerOverlay avança exatamente 1 episódio (ep 3 -> ep 4) sem cascata', async () => {
    const onSelectEpisode = vi.fn();
    const seasons = [
      {
        seasonNumber: 1,
        name: 'Temporada 1',
        airDate: null,
        episodeCount: 3,
        posterPath: null,
        episodes: [
          { id: 3, episodeNumber: 3, name: 'Ep 3', overview: null, airDate: null, runtimeMinutes: 45, stillPath: null, tmdbRating: null },
          { id: 4, episodeNumber: 4, name: 'Ep 4', overview: null, airDate: null, runtimeMinutes: 45, stillPath: null, tmdbRating: null },
          { id: 5, episodeNumber: 5, name: 'Ep 5', overview: null, airDate: null, runtimeMinutes: 45, stillPath: null, tmdbRating: null },
        ],
      },
    ];

    const { container } = render(
      <TVPlayerOverlay
        title="Série Teste"
        sources={[
          {
            providerId: 'p1',
            providerName: 'Fonte 1',
            kind: 'DIRECT_PLAYBACK',
            url: 'https://cdn.example.com/ep3.mp4',
            format: 'MP4',
            quality: '1080p',
            hasPtBrAudio: true,
            audioTracks: [],
            subtitleTracks: [],
          },
        ]}
        seasons={seasons}
        currentSeasonNumber={1}
        currentEpisodeNumber={3}
        onSelectEpisode={onSelectEpisode}
        preferences={{ ...DEFAULT_TV_PREFERENCES, autoplayNextEpisode: true }}
        screensaverBackdrops={[]}
        onClose={vi.fn()}
      />,
    );

    const nextBtn = screen.getByRole('button', { name: /Próximo episódio/i });
    fireEvent.click(nextBtn);

    expect(onSelectEpisode).toHaveBeenCalledTimes(1);
    expect(onSelectEpisode).toHaveBeenCalledWith(1, 4);

    // Disparos extras de timeUpdate após clicar não devem gerar cascata para ep 5
    const video = container.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'duration', { value: 1200, writable: true, configurable: true });
    Object.defineProperty(video, 'currentTime', { value: 1190, writable: true, configurable: true });
    await act(async () => {
      fireEvent.timeUpdate(video);
    });
    expect(onSelectEpisode).toHaveBeenCalledTimes(1);
  });

  it('Sprint 1: troca de fonte no TVPlayerOverlay preserva currentTime e restaura em loadedmetadata', async () => {
    const { container } = render(
      <TVPlayerOverlay
        title="Filme Troca Fonte"
        sources={[
          {
            providerId: 'p1',
            providerName: 'Fonte A',
            kind: 'DIRECT_PLAYBACK',
            url: 'https://cdn.example.com/a.mp4',
            format: 'MP4',
            quality: '1080p',
            hasPtBrAudio: true,
            audioTracks: [],
            subtitleTracks: [],
          },
          {
            providerId: 'p2',
            providerName: 'Fonte B',
            kind: 'DIRECT_PLAYBACK',
            url: 'https://cdn.example.com/b.mp4',
            format: 'MP4',
            quality: '720p',
            hasPtBrAudio: true,
            audioTracks: [],
            subtitleTracks: [],
          },
        ]}
        preferences={DEFAULT_TV_PREFERENCES}
        screensaverBackdrops={[]}
        onClose={vi.fn()}
      />,
    );

    const video = container.querySelector('video') as HTMLVideoElement;
    let timeVal = 325;
    Object.defineProperty(video, 'duration', { value: 3600, writable: true, configurable: true });
    Object.defineProperty(video, 'currentTime', {
      get: () => timeVal,
      set: (v: number) => {
        timeVal = v;
      },
      configurable: true,
    });

    await act(async () => {
      fireEvent.timeUpdate(video);
    });

    // Abrir seletor de fontes e trocar para Fonte B
    const sourceBtn = screen.getByRole('button', { name: /Fonte/i });
    fireEvent.click(sourceBtn);
    const fonteB = await screen.findByRole('button', { name: /Fonte B/i });
    fireEvent.click(fonteB);

    // Simula reset de currentTime para 0 pelo novo stream e disparo de loadedmetadata
    timeVal = 0;
    await act(async () => {
      fireEvent.loadedMetadata(video);
    });

    expect(timeVal).toBe(325);
  });

  it('P0.1: Backspace in TVSearchView works in left pane and closes genrePickerOpen restoring focus', () => {
    render(
      <TVSearchView
        genres={[{ id: 28, name: 'Ação' }]}
        watchlistIds={new Set()}
        initialSuggestions={[]}
        onSelectItem={vi.fn()}
      />,
    );

    const btnM = screen.getByRole('button', { name: 'M' });
    btnM.focus();
    fireEvent.click(btnM);
    const visor = screen.getByLabelText('Texto da busca');
    expect(visor).toHaveTextContent('M');

    fireEvent.keyDown(btnM, { key: 'Backspace' });
    expect(visor).toHaveTextContent('Selecione as letras abaixo...');

    const genreBtn = screen.getByRole('button', { name: /Gênero:/i });
    fireEvent.click(genreBtn);
    expect(screen.getByRole('button', { name: 'Todos os gêneros' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Backspace' });
    expect(screen.queryByRole('button', { name: 'Todos os gêneros' })).not.toBeInTheDocument();
  });

  it('TVSearchView toggles "Acentos (Á É Ç)" layer and types accented characters', () => {
    render(
      <TVSearchView
        genres={[{ id: 28, name: 'Ação' }]}
        watchlistIds={new Set()}
        initialSuggestions={[]}
        onSelectItem={vi.fn()}
      />,
    );

    const toggle = screen.getByTestId('tv-search-accents-toggle');
    expect(toggle).toHaveTextContent('Acentos (Á É Ç)');
    expect(screen.getByRole('button', { name: 'A' })).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveTextContent('A–Z / 0–9');
    expect(screen.getByRole('button', { name: 'Á' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ç' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Á' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ç' }));
    expect(screen.getByLabelText('Texto da busca')).toHaveTextContent('ÁÇ');

    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'A' })).toBeInTheDocument();
  });
});
