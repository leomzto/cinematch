import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TVPlayerOverlay } from '../TVPlayerOverlay';
import { TVSearchView } from '../TVSearchView';
import { DEFAULT_TV_PREFERENCES, type TVCatalogRailItem } from '../tv-types';
import * as apiModule from '@/lib/api';

vi.mock('@/lib/api', () => ({
  getApiBaseUrl: () => 'http://localhost:3001/api/v1',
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
  title: 'Filme Teste Tizen',
  originalTitle: 'Tizen Test Movie',
  overview: 'Sinopse teste.',
  posterPath: '/poster.jpg',
  backdropPath: '/backdrop.jpg',
  releaseYear: 2026,
  releaseDate: '2026-02-01',
  runtimeMinutes: 110,
  tmdbRating: 8.2,
  imdbRating: 8.0,
  effectiveBrAge: 10,
  genres: [{ id: 28, name: 'Ação' }],
  hasDirectPlayback: true,
  hasPtBrSubtitles: true,
  hasPtBrAudio: true,
  officialLinksCount: 0,
};

const sampleSources = [
  {
    providerId: 'mock-mp4',
    providerName: 'Fonte Direta',
    kind: 'DIRECT_PLAYBACK' as const,
    url: `${typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'}/video.mp4`,
    format: 'MP4' as const,
    quality: '1080p',
    language: 'pt-BR',
    audioTracks: [],
    subtitleTracks: [],
  },
];

describe('Tizen / TVPlayerOverlay & TVSearchView Features', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('Sleep Timer counts down, auto-pauses video, and flushes progress on expiry', () => {
    vi.useFakeTimers();
    const onProgress = vi.fn();
    const { container } = render(
      <TVPlayerOverlay
        title="Filme Sleep"
        sources={sampleSources}
        preferences={DEFAULT_TV_PREFERENCES}
        screensaverBackdrops={[]}
        onProgress={onProgress}
        onClose={vi.fn()}
      />,
    );

    const video = container.querySelector('video') as HTMLVideoElement;
    const pauseSpy = vi.spyOn(video, 'pause').mockImplementation(() => {});
    Object.defineProperty(video, 'paused', { configurable: true, value: false });
    Object.defineProperty(video, 'currentTime', { configurable: true, value: 120 });
    Object.defineProperty(video, 'duration', { configurable: true, value: 600 });

    const sleepBtn = screen.getByTestId('tv-sleep-timer-btn');
    expect(sleepBtn).toHaveTextContent('Sleep');

    // Cycle to 15 min (900s)
    fireEvent.click(sleepBtn);
    expect(screen.getByTestId('tv-sleep-timer-badge')).toHaveTextContent('Sleep 15:00');

    // Advance 2s -> 14:58 (HUD still visible before 3500ms auto-hide)
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(screen.getByTestId('tv-sleep-timer-badge')).toHaveTextContent('Sleep 14:58');

    // Advance remaining 898s -> expires, pauses & flushes progress
    act(() => {
      vi.advanceTimersByTime(898_000);
    });
    expect(pauseSpy).toHaveBeenCalled();
    expect(onProgress).toHaveBeenCalledWith(120, 600);
    expect(screen.queryByTestId('tv-sleep-timer-badge')).not.toBeInTheDocument();
  });

  it('responds to claquet:tv-shortcut color keys (red, green, yellow, blue)', () => {
    render(
      <TVPlayerOverlay
        title="Filme Atalhos"
        sources={sampleSources}
        preferences={DEFAULT_TV_PREFERENCES}
        screensaverBackdrops={[]}
        onClose={vi.fn()}
      />,
    );

    // Yellow -> cycles playbackRate 1x -> 1.25x
    const rateBtn = screen.getByLabelText('Alternar velocidade de reprodução');
    expect(rateBtn).toHaveTextContent('1x');
    act(() => {
      window.dispatchEvent(new CustomEvent('claquet:tv-shortcut', { detail: { color: 'yellow' } }));
    });
    expect(rateBtn).toHaveTextContent('1.25x');

    // Green -> toggles subtitles enabled state
    const subBtn = screen.getByText('Configurar Legenda').closest('button')!;
    const initialSubPressed = subBtn.getAttribute('aria-pressed');
    act(() => {
      window.dispatchEvent(new CustomEvent('claquet:tv-shortcut', { detail: { color: 'green' } }));
    });
    expect(subBtn.getAttribute('aria-pressed')).toBe(initialSubPressed === 'true' ? 'false' : 'true');

    // Blue -> opens Sources drawer
    act(() => {
      window.dispatchEvent(new CustomEvent('claquet:tv-shortcut', { detail: { color: 'blue' } }));
    });
    expect(screen.getByText('Trocar Fonte / Add-on')).toBeInTheDocument();

    // Red -> toggles Night Mode on same-origin source
    const nightBtn = screen.getByText('Modo Noturno').closest('button')!;
    expect(nightBtn).toHaveAttribute('aria-pressed', 'false');
    act(() => {
      window.dispatchEvent(new CustomEvent('claquet:tv-shortcut', { detail: { color: 'red' } }));
    });
    expect(nightBtn).toHaveAttribute('aria-pressed', 'true');
  });

  it('stops Back key propagation (10009) inside TVPlayerOverlay', () => {
    render(
      <TVPlayerOverlay
        title="Filme Back"
        sources={sampleSources}
        preferences={DEFAULT_TV_PREFERENCES}
        screensaverBackdrops={[]}
        onClose={vi.fn()}
      />,
    );

    const bubbleListener = vi.fn();
    window.addEventListener('keydown', bubbleListener);

    const ev = new KeyboardEvent('keydown', { key: 'Escape', keyCode: 10009, cancelable: true, bubbles: true });
    act(() => {
      window.dispatchEvent(ev);
    });

    expect(ev.defaultPrevented).toBe(true);
    expect(bubbleListener).not.toHaveBeenCalled();
    window.removeEventListener('keydown', bubbleListener);
  });

  it('TVSearchView supports 1-click presets and 1-click recent search removal', async () => {
    window.localStorage.setItem('claquet:tv:recent-searches:v1', JSON.stringify(['Matrix', 'Interestelar']));
    const apiSpy = vi.mocked(apiModule.apiRequest);

    render(
      <TVSearchView
        genres={[{ id: 28, name: 'Ação' }]}
        watchlistIds={new Set()}
        userBadges={{}}
        initialSuggestions={[sampleItem]}
        preferences={DEFAULT_TV_PREFERENCES}
        onUpdatePreferences={vi.fn()}
        onSelectItem={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );

    // 1-click presets
    const dubbedPreset = screen.getByRole('button', { name: 'Dublados PT-BR' });
    const ratingPreset = screen.getByRole('button', { name: 'Nota 7.5+' });
    const releasesPreset = screen.getByRole('button', { name: 'Lançamentos' });
    const familyPreset = screen.getByRole('button', { name: 'Família' });

    fireEvent.click(dubbedPreset);
    expect(dubbedPreset).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(ratingPreset);
    expect(ratingPreset).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(releasesPreset);
    expect(releasesPreset).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(familyPreset);
    expect(familyPreset).toHaveAttribute('aria-pressed', 'true');

    // Verify API request includes preset query params
    await waitFor(() => {
      const lastCallUrl = apiSpy.mock.calls.at(-1)?.[0] as string | undefined;
      expect(lastCallUrl).toBeDefined();
      expect(lastCallUrl).toContain('language=pt');
      expect(lastCallUrl).toContain('minTmdbRating=7.5');
      expect(lastCallUrl).toContain('yearFrom=2026');
      expect(lastCallUrl).toContain('maxBrAge=10');
    });

    // 1-click quick-clear on recent search chip
    expect(screen.getByRole('button', { name: 'Matrix' })).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Remover busca recente Matrix'));
    expect(screen.queryByRole('button', { name: 'Matrix' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Interestelar' })).toBeInTheDocument();
  });
});
