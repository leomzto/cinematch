import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TVPlayerOverlay } from '../TVPlayerOverlay';
import { TVSearchView } from '../TVSearchView';
import { TVTrailerModal } from '../TVTrailerModal';
import { TVIntroSplash } from '../TVIntroSplash';
import { DEFAULT_TV_PREFERENCES, type TVCatalogRailItem } from '../tv-types';
import * as apiModule from '@/lib/api';
import * as socialApiModule from '@/lib/social-api';

vi.mock('@/lib/social-api', () => ({
  getCinePartyState: vi.fn().mockResolvedValue({
    code: 'PARTY1',
    isPlaying: true,
    positionSeconds: 0,
    lastReaction: null,
    updatedAt: '2026-01-01T00:00:00.000Z',
  }),
  updateCinePartyState: vi.fn().mockResolvedValue({ ok: true }),
}));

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

    fireEvent.click(screen.getByTestId('tv-more-options-btn'));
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

    // Open Mais drawer to inspect secondary controls (rate & night mode)
    fireEvent.click(screen.getByTestId('tv-more-options-btn'));

    // Yellow -> cycles playbackRate 1x -> 1.25x
    const rateBtn = screen.getByLabelText('Alternar velocidade de reprodução');
    expect(rateBtn).toHaveTextContent('1x');
    act(() => {
      window.dispatchEvent(new CustomEvent('claquet:tv-shortcut', { detail: { color: 'yellow' } }));
    });
    expect(rateBtn).toHaveTextContent('1.25x');

    // Green -> toggles subtitles enabled state
    const subBtn = screen.getByText('Legendas').closest('button')!;
    const initialSubPressed = subBtn.getAttribute('aria-pressed');
    act(() => {
      window.dispatchEvent(new CustomEvent('claquet:tv-shortcut', { detail: { color: 'green' } }));
    });
    expect(subBtn.getAttribute('aria-pressed')).toBe(initialSubPressed === 'true' ? 'false' : 'true');

    // Red -> toggles Night Mode on same-origin source
    const nightBtn = screen.getByText('Modo Noturno').closest('button')!;
    expect(nightBtn).toHaveAttribute('aria-pressed', 'false');
    act(() => {
      window.dispatchEvent(new CustomEvent('claquet:tv-shortcut', { detail: { color: 'red' } }));
    });
    expect(nightBtn).toHaveAttribute('aria-pressed', 'true');

    // Blue -> opens Sources drawer
    act(() => {
      window.dispatchEvent(new CustomEvent('claquet:tv-shortcut', { detail: { color: 'blue' } }));
    });
    expect(screen.getByText('Trocar Fonte / Add-on')).toBeInTheDocument();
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
    const nationalPreset = screen.getByRole('button', { name: 'Nacionais (PT)' });
    const ratingPreset = screen.getByRole('button', { name: 'Nota 7.5+' });
    const releasesPreset = screen.getByRole('button', { name: 'Lançamentos' });
    const familyPreset = screen.getByRole('button', { name: 'Família' });

    fireEvent.click(nationalPreset);
    expect(nationalPreset).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(ratingPreset);
    expect(ratingPreset).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(releasesPreset);
    expect(releasesPreset).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(familyPreset);
    expect(familyPreset).toHaveAttribute('aria-pressed', 'true');

    // 1-click streaming provider picker uses real database provider IDs (Watchmode)
    await waitFor(() => {
      expect(apiModule.getProviders).toHaveBeenCalled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Streaming:/i }));
    const netflixBtn = await screen.findByRole('button', { name: 'Netflix' });
    fireEvent.click(netflixBtn);

    // Verify API request includes preset & real provider query params
    await waitFor(() => {
      const lastCallUrl = apiSpy.mock.calls.at(-1)?.[0] as string | undefined;
      expect(lastCallUrl).toBeDefined();
      expect(lastCallUrl).toContain('language=pt');
      expect(lastCallUrl).toContain('providerIds=203');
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

  it('suppresses next-episode autoplay countdown when Sleep Timer is set to "episode"', () => {
    const onSelectEpisode = vi.fn();
    const seasons = [
      {
        seasonNumber: 1,
        name: 'Temporada 1',
        airDate: '2026-01-01',
        episodeCount: 2,
        posterPath: null,
        episodes: [
          {
            episodeNumber: 1,
            name: 'Piloto',
            overview: null,
            airDate: '2026-01-01',
            runtimeMinutes: 45,
            stillPath: null,
            tmdbRating: 8.1,
          },
          {
            episodeNumber: 2,
            name: 'Segundo Ep',
            overview: null,
            airDate: '2026-01-08',
            runtimeMinutes: 45,
            stillPath: null,
            tmdbRating: 8.3,
          },
        ],
      },
    ];
    const { container } = render(
      <TVPlayerOverlay
        title="Série Teste"
        sources={sampleSources}
        seasons={seasons}
        currentSeasonNumber={1}
        currentEpisodeNumber={1}
        preferences={{ ...DEFAULT_TV_PREFERENCES, autoplayNextEpisode: true }}
        screensaverBackdrops={[]}
        onSelectEpisode={onSelectEpisode}
        onClose={vi.fn()}
      />,
    );

    const video = container.querySelector('video') as HTMLVideoElement;
    const pauseSpy = vi.spyOn(video, 'pause').mockImplementation(() => {});
    Object.defineProperty(video, 'duration', { configurable: true, value: 1200 });
    Object.defineProperty(video, 'currentTime', { configurable: true, value: 1185 });

    // Cycle Sleep Timer: off -> 15 -> 30 -> 60 -> episode (via Mais drawer)
    fireEvent.click(screen.getByTestId('tv-more-options-btn'));
    const sleepBtn = screen.getByTestId('tv-sleep-timer-btn');
    fireEvent.click(sleepBtn);
    fireEvent.click(sleepBtn);
    fireEvent.click(sleepBtn);
    fireEvent.click(sleepBtn);
    expect(screen.getByTestId('tv-sleep-timer-badge')).toHaveTextContent('Sleep: Fim do ep.');

    // Time update inside last 20s must NOT show next episode countdown
    fireEvent.timeUpdate(video);
    expect(screen.queryByText(/Próximo episódio em/)).not.toBeInTheDocument();

    // Ended must pause cleanly without advancing or opening Post-Play
    fireEvent.ended(video);
    expect(pauseSpy).toHaveBeenCalled();
    expect(onSelectEpisode).not.toHaveBeenCalled();
    expect(screen.queryByTestId('tv-post-play-overlay')).not.toBeInTheDocument();
  });

  it('applies CORS-safe gentle volume attenuation (0.65) and toast on cross-origin Night Mode toggle', () => {
    const crossOriginSources = [
      {
        ...sampleSources[0],
        url: 'https://cdn.example-external.org/stream/movie.mp4',
      },
    ];
    const { container } = render(
      <TVPlayerOverlay
        title="Filme Cross-Origin"
        sources={crossOriginSources}
        preferences={DEFAULT_TV_PREFERENCES}
        screensaverBackdrops={[]}
        onClose={vi.fn()}
      />,
    );

    const video = container.querySelector('video') as HTMLVideoElement;
    video.volume = 0.9;

    fireEvent.click(screen.getByTestId('tv-more-options-btn'));
    const nightBtn = screen.getByText('Modo Noturno').closest('button')!;
    expect(nightBtn).toHaveAttribute('aria-pressed', 'false');

    // Toggle ON -> attenuates volume to 0.65 and shows toast
    fireEvent.click(nightBtn);
    expect(nightBtn).toHaveAttribute('aria-pressed', 'true');
    expect(video.volume).toBeCloseTo(0.65, 2);
    expect(screen.getByTestId('tv-player-toast')).toHaveTextContent('Modo Noturno suave ativado');

    // Toggle OFF -> restores original volume (0.9)
    fireEvent.click(nightBtn);
    expect(nightBtn).toHaveAttribute('aria-pressed', 'false');
    expect(video.volume).toBeCloseTo(0.9, 2);
  });

  it('opens Claquet X-Ray cast drawer without closing player or losing currentTime', () => {
    const onClose = vi.fn();
    const { container } = render(
      <TVPlayerOverlay
        title="Filme Elenco"
        sources={sampleSources}
        cast={[
          { id: 1, name: 'Keanu Reeves', character: 'Neo', profilePath: '/keanu.jpg' },
          { id: 2, name: 'Carrie-Anne Moss', character: 'Trinity', profilePath: null },
        ]}
        preferences={DEFAULT_TV_PREFERENCES}
        screensaverBackdrops={[]}
        onClose={onClose}
      />,
    );

    const video = container.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: 345 });

    fireEvent.click(screen.getByTestId('tv-more-options-btn'));
    const castBtn = screen.getByTestId('tv-xray-btn');
    fireEvent.click(castBtn);

    expect(screen.getByTestId('tv-xray-cast-drawer')).toBeInTheDocument();
    expect(screen.getByText('Keanu Reeves')).toBeInTheDocument();
    expect(screen.getByText('Neo')).toBeInTheDocument();
    expect(screen.getByText('Carrie-Anne Moss')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(video.currentTime).toBe(345);
  });

  it('cycles Zoom Cinematográfico (Original -> Sem Tarjas -> Zoom 110%) and persists in localStorage', () => {
    const { container } = render(
      <TVPlayerOverlay
        title="Filme Zoom"
        sources={sampleSources}
        preferences={DEFAULT_TV_PREFERENCES}
        screensaverBackdrops={[]}
        onClose={vi.fn()}
      />,
    );

    const video = container.querySelector('video') as HTMLVideoElement;
    fireEvent.click(screen.getByTestId('tv-more-options-btn'));
    const zoomBtn = screen.getByTestId('tv-zoom-btn');

    expect(zoomBtn).toHaveTextContent('Original');
    expect(video.className).toContain('object-contain');

    // Original -> Sem Tarjas (object-cover)
    fireEvent.click(zoomBtn);
    expect(zoomBtn).toHaveTextContent('Sem Tarjas');
    expect(video.className).toContain('object-cover');
    expect(window.localStorage.getItem('claquet_tv_player_zoom')).toBe('cover');

    // Sem Tarjas -> Zoom 110% (scale(1.1))
    fireEvent.click(zoomBtn);
    expect(zoomBtn).toHaveTextContent('Zoom 110%');
    expect(video.style.transform).toBe('scale(1.1)');
    expect(window.localStorage.getItem('claquet_tv_player_zoom')).toBe('zoom110');

    // Zoom 110% -> Original
    fireEvent.click(zoomBtn);
    expect(zoomBtn).toHaveTextContent('Original');
    expect(video.style.transform).toBe('');
    expect(window.localStorage.getItem('claquet_tv_player_zoom')).toBe('original');
  });

  it('shows Post-Play 1-6 baldes overlay on ended when no nextEpisode and calls onQuickRate', () => {
    const onQuickRate = vi.fn();
    const { container } = render(
      <TVPlayerOverlay
        title="Filme Finalizado"
        sources={sampleSources}
        onQuickRate={onQuickRate}
        relatedTitles={[{ id: 202, title: 'Sequência Épica', posterPath: '/seq.jpg', type: 'MOVIE' }]}
        preferences={DEFAULT_TV_PREFERENCES}
        screensaverBackdrops={[]}
        onClose={vi.fn()}
      />,
    );

    const video = container.querySelector('video') as HTMLVideoElement;
    fireEvent.ended(video);

    expect(screen.getByTestId('tv-post-play-overlay')).toBeInTheDocument();
    expect(screen.getByText('Sequência Épica')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('tv-post-play-rate-6'));
    expect(onQuickRate).toHaveBeenCalledWith(6);
    expect(screen.getByTestId('tv-post-play-rated-msg')).toHaveTextContent('6/6 baldes');
  });

  it('stops propagation on Caption (10221/460), Info (457), and MediaStop (413) keys in TVPlayerOverlay', () => {
    render(
      <TVPlayerOverlay
        title="Filme Teclas Tizen"
        sources={sampleSources}
        preferences={DEFAULT_TV_PREFERENCES}
        screensaverBackdrops={[]}
        onClose={vi.fn()}
      />,
    );

    const bubbleListener = vi.fn();
    window.addEventListener('keydown', bubbleListener);

    const keys = [
      new KeyboardEvent('keydown', { key: 'Caption', keyCode: 10221, cancelable: true, bubbles: true }),
      new KeyboardEvent('keydown', { key: 'Subtitle', keyCode: 460, cancelable: true, bubbles: true }),
      new KeyboardEvent('keydown', { key: 'Info', keyCode: 457, cancelable: true, bubbles: true }),
      new KeyboardEvent('keydown', { key: 'MediaStop', keyCode: 413, cancelable: true, bubbles: true }),
    ];

    for (const ev of keys) {
      act(() => {
        window.dispatchEvent(ev);
      });
      expect(ev.defaultPrevented).toBe(true);
    }

    expect(bubbleListener).not.toHaveBeenCalled();
    window.removeEventListener('keydown', bubbleListener);
  });

  it('retries seeking to initialPositionSeconds=480 on canplay/playing if loadedmetadata left currentTime=0', () => {
    const origCurrentTimeDesc = Object.getOwnPropertyDescriptor(
      HTMLMediaElement.prototype,
      'currentTime',
    );
    let acceptSeek = false;
    let internalTime = 0;
    const setCalls: number[] = [];
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
      configurable: true,
      get: () => internalTime,
      set: (val: number) => {
        setCalls.push(val);
        if (acceptSeek) {
          internalTime = val;
        }
      },
    });
    try {
      const { container } = render(
        <TVPlayerOverlay
          title="Filme Retomada"
          sources={sampleSources}
          initialPositionSeconds={480}
          preferences={DEFAULT_TV_PREFERENCES}
          screensaverBackdrops={[]}
          onClose={vi.fn()}
        />,
      );

      const video = container.querySelector('video') as HTMLVideoElement;
      expect(video.getAttribute('data-claquet-active-player')).toBe('true');
      Object.defineProperty(video, 'duration', { configurable: true, value: 3600 });

      // loadedmetadata fires before stream is seekable -> currentTime remains 0
      fireEvent.loadedMetadata(video);
      expect(setCalls).toContain(480);
      expect(video.currentTime).toBe(0);

      // canplay fires once stream becomes seekable -> retries and seeks to 480
      acceptSeek = true;
      fireEvent.canPlay(video);
      expect(video.currentTime).toBe(480);

      // Subsequent playing event does not override user position once target was reached
      internalTime = 495;
      fireEvent.playing(video);
      expect(video.currentTime).toBe(495);
    } finally {
      if (origCurrentTimeDesc) {
        Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', origCurrentTimeDesc);
      }
    }
  });

  it('TVSeekBar uses GPU-composited scaleX(...) transform for scrubbing', () => {
    const { container } = render(
      <TVPlayerOverlay
        title="Filme Seekbar GPU"
        sources={sampleSources}
        preferences={DEFAULT_TV_PREFERENCES}
        screensaverBackdrops={[]}
        onClose={vi.fn()}
      />,
    );

    const video = container.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'duration', { configurable: true, value: 1000 });
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: 250 });

    fireEvent.loadedMetadata(video);
    fireEvent.timeUpdate(video);

    const fill = screen.getByTestId('tv-seekbar-fill');
    expect(fill.style.transform).toBe('scaleX(0.25)');
    expect(fill.style.transformOrigin).toBe('left center');
    expect(fill.style.width).toBe('');
  });

  it('TVTrailerModal normalizes legacy arrow keyCodes (37/39) and resets paused/muted on trailer switch', () => {
    render(
      <TVTrailerModal
        videoKey="abc123456"
        fallbackKeys={['def789012']}
        title="Filme Trailer"
        onClose={vi.fn()}
      />,
    );

    const pauseBtn = screen.getByRole('button', { name: 'Pausar' });
    pauseBtn.focus();
    fireEvent.click(pauseBtn);
    expect(screen.getByRole('button', { name: 'Reproduzir' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: '', keyCode: 39 });
    expect(document.activeElement).toHaveTextContent('Silenciar');

    const switchBtn = screen.getByRole('button', { name: /Trocar Trailer/i });
    fireEvent.click(switchBtn);
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeInTheDocument();
  });

  it('TVIntroSplash blocks arrow keys in capture phase while visible', () => {
    const parentSpy = vi.fn();
    window.addEventListener('keydown', parentSpy);
    try {
      render(<TVIntroSplash enabled onFinish={vi.fn()} />);
      fireEvent.keyDown(window, { key: 'ArrowRight', keyCode: 39 });
      expect(parentSpy).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', parentSpy);
    }
  });

  it('displays "Termina às HH:MM" in HUD when duration > 0', () => {
    const { container } = render(
      <TVPlayerOverlay
        title="Filme Duração"
        sources={sampleSources}
        preferences={DEFAULT_TV_PREFERENCES}
        screensaverBackdrops={[]}
        onClose={vi.fn()}
      />,
    );

    expect(screen.queryByTestId('tv-ends-at')).not.toBeInTheDocument();

    const video = container.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'duration', { configurable: true, value: 3600 });
    Object.defineProperty(video, 'currentTime', { configurable: true, value: 600 });
    act(() => {
      fireEvent.loadedMetadata(video);
      fireEvent.timeUpdate(video);
    });

    const endsAt = screen.getByTestId('tv-ends-at');
    expect(endsAt).toHaveTextContent(/^Termina às \d{2}:\d{2}$/);
  });

  it('configures subtitle background opacity (Sem fundo / Médio / Sólido) and applies to overlay', async () => {
    const srtPayload = '1\n00:00:01,000 --> 00:00:10,000\nLegenda Teste\n';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      text: async () => srtPayload,
    } as Response);

    const { container } = render(
      <TVPlayerOverlay
        title="Filme Legenda"
        sources={[
          {
            ...sampleSources[0],
            subtitleTracks: [
              {
                code: 'pt-BR',
                label: 'Português (BR)',
                url: 'https://subs.example.com/sub-bg.srt',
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

    const video = container.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'currentTime', { configurable: true, value: 3 });
    Object.defineProperty(video, 'duration', { configurable: true, value: 120 });

    await waitFor(() => {
      act(() => {
        fireEvent.timeUpdate(video);
      });
      expect(container.querySelector('[data-tv-subtitle-overlay="true"]')).toBeInTheDocument();
    });

    const getOverlayBox = () =>
      container.querySelector('[data-tv-subtitle-overlay="true"] > div') as HTMLElement;

    expect(getOverlayBox().className).toContain('bg-black/60');

    fireEvent.click(screen.getByRole('button', { name: /Legendas/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Sem fundo' }));
    expect(getOverlayBox().className).toContain('bg-transparent');

    fireEvent.click(screen.getByRole('button', { name: 'Sólido' }));
    expect(getOverlayBox().className).toContain('bg-black/90');
  });

  it('activates temporary PT-BR subtitle for 15s on rewind when "O Que Ele Disse?" is active and subtitles are off', async () => {
    const srtPayload = '1\n00:00:01,000 --> 00:01:00,000\nO que ele disse agora\n';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      text: async () => srtPayload,
    } as Response);

    const { container } = render(
      <TVPlayerOverlay
        title="Filme Rewind"
        sources={[
          {
            ...sampleSources[0],
            subtitleTracks: [
              {
                code: 'pt-BR',
                label: 'Português (BR)',
                url: 'https://subs.example.com/what.srt',
                format: 'srt',
              },
            ],
          },
        ]}
        preferences={{ ...DEFAULT_TV_PREFERENCES, subtitleLanguage: 'off' }}
        screensaverBackdrops={[]}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://subs.example.com/what.srt',
        expect.any(Object),
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    vi.useFakeTimers();

    const video = container.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: 30 });
    Object.defineProperty(video, 'duration', { configurable: true, value: 120 });

    // Enable "O Que Ele Disse?" in subtitle drawer while subtitles remain off
    fireEvent.click(screen.getByRole('button', { name: /Legendas/i }));
    fireEvent.click(screen.getByTestId('tv-what-did-he-say-toggle'));

    // Rewind 15s
    fireEvent.click(screen.getByRole('button', { name: 'Voltar 15 segundos' }));
    act(() => {
      fireEvent.timeUpdate(video);
    });

    expect(container.querySelector('[data-tv-subtitle-overlay="true"]')).toHaveTextContent(
      'O que ele disse agora',
    );

    // After 15s, temporary subtitle hides
    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(container.querySelector('[data-tv-subtitle-overlay="true"]')).not.toBeInTheDocument();
  });

  it('executes claquet:remote-command events (PLAY_PAUSE, SEEK_DELTA, TOGGLE_SUBTITLES, NEXT_EPISODE)', () => {
    const onSelectEpisode = vi.fn();
    const { container } = render(
      <TVPlayerOverlay
        contentId={777}
        title="Série Remota"
        sources={sampleSources}
        seasons={[
          {
            seasonNumber: 1,
            name: 'Temporada 1',
            airDate: null,
            posterPath: null,
            episodeCount: 2,
            episodes: [
              { episodeNumber: 1, name: 'Ep 1', overview: '', airDate: null, runtimeMinutes: null, stillPath: null, tmdbRating: null },
              { episodeNumber: 2, name: 'Ep 2', overview: '', airDate: null, runtimeMinutes: null, stillPath: null, tmdbRating: null },
            ],
          },
        ]}
        currentSeasonNumber={1}
        currentEpisodeNumber={1}
        onSelectEpisode={onSelectEpisode}
        preferences={{ ...DEFAULT_TV_PREFERENCES, subtitleLanguage: 'off' }}
        screensaverBackdrops={[]}
        onClose={vi.fn()}
      />,
    );

    const video = container.querySelector('video') as HTMLVideoElement;
    let paused = false;
    Object.defineProperty(video, 'paused', {
      configurable: true,
      get: () => paused,
    });
    Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
    Object.defineProperty(video, 'duration', { configurable: true, value: 600 });
    let currentTime = 50;
    Object.defineProperty(video, 'currentTime', {
      configurable: true,
      get: () => currentTime,
      set: (v: number) => {
        currentTime = v;
      },
    });
    const pauseSpy = vi.spyOn(video, 'pause').mockImplementation(() => {
      paused = true;
    });
    const playSpy = vi.spyOn(video, 'play').mockImplementation(async () => {
      paused = false;
    });

    act(() => {
      fireEvent.timeUpdate(video);
    });

    act(() => {
      window.dispatchEvent(
        new CustomEvent('claquet:remote-command', { detail: { action: 'PLAY_PAUSE' } }),
      );
    });
    expect(pauseSpy).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(
        new CustomEvent('claquet:remote-command', { detail: { action: 'PLAY_PAUSE' } }),
      );
    });
    expect(playSpy).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(
        new CustomEvent('claquet:remote-command', {
          detail: { action: 'SEEK_DELTA', deltaSeconds: 30 },
        }),
      );
    });
    expect(currentTime).toBe(80);

    fireEvent.click(screen.getByRole('button', { name: /Legendas/i }));
    expect(screen.getByText('Desativadas')).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(
        new CustomEvent('claquet:remote-command', { detail: { action: 'TOGGLE_SUBTITLES' } }),
      );
    });
    expect(screen.getByText('Ativadas')).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(
        new CustomEvent('claquet:remote-command', { detail: { action: 'NEXT_EPISODE' } }),
      );
    });
    expect(onSelectEpisode).toHaveBeenCalledWith(1, 2);
  });

  it('uses fetchIntroMarkers and autoSkipIntro to skip intro automatically with toast', async () => {
    const apiRequestMock = vi.mocked(apiModule.apiRequest);
    apiRequestMock.mockResolvedValueOnce({
      marker: {
        contentId: 555,
        seasonNumber: 1,
        episodeNumber: 1,
        introStartSec: 12,
        introEndSec: 95,
      },
    });

    const { container } = render(
      <TVPlayerOverlay
        contentId={555}
        title="Série Smart Intro"
        sources={sampleSources}
        seasons={[
          {
            seasonNumber: 1,
            name: 'Temporada 1',
            airDate: null,
            posterPath: null,
            episodeCount: 2,
            episodes: [
              { episodeNumber: 1, name: 'Ep 1', overview: '', airDate: null, runtimeMinutes: null, stillPath: null, tmdbRating: null },
              { episodeNumber: 2, name: 'Ep 2', overview: '', airDate: null, runtimeMinutes: null, stillPath: null, tmdbRating: null },
            ],
          },
        ]}
        currentSeasonNumber={1}
        currentEpisodeNumber={1}
        preferences={{ ...DEFAULT_TV_PREFERENCES, autoSkipIntro: true }}
        screensaverBackdrops={[]}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(apiRequestMock).toHaveBeenCalledWith(
        '/cinestream/titles/555/intro-markers?seasonNumber=1&episodeNumber=1',
        expect.objectContaining({ cache: 'no-store' }),
      );
    });

    const video = container.querySelector('video') as HTMLVideoElement;
    let currentTime = 20;
    Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
    Object.defineProperty(video, 'duration', { configurable: true, value: 600 });
    Object.defineProperty(video, 'currentTime', {
      configurable: true,
      get: () => currentTime,
      set: (v: number) => {
        currentTime = v;
      },
    });

    await act(async () => {
      await Promise.resolve();
      fireEvent.timeUpdate(video);
    });

    await waitFor(() => {
      fireEvent.timeUpdate(video);
      expect(currentTime).toBe(95);
    });
    expect(screen.getByText('Abertura pulada automaticamente')).toBeInTheDocument();
  });

  it('displays CineParty badge, polls remote state to sync position/play-pause/reaction toast, and sends local updates', async () => {
    vi.useFakeTimers();
    try {
      const getStateMock = vi.mocked(socialApiModule.getCinePartyState);
      const updateStateMock = vi.mocked(socialApiModule.updateCinePartyState);
      getStateMock.mockResolvedValue({
        code: 'CINE42',
        isPlaying: false,
        positionSeconds: 120,
        lastReaction: '🍿 Pipoca pronta!',
        updatedAt: '2026-01-01T00:00:05.000Z',
      });

      const { container } = render(
        <TVPlayerOverlay
          contentId={777}
          title="Filme CineParty"
          sources={sampleSources}
          preferences={DEFAULT_TV_PREFERENCES}
          screensaverBackdrops={[]}
          cinePartyCode="CINE42"
          onClose={vi.fn()}
        />,
      );

      expect(screen.getByTestId('tv-cineparty-badge')).toHaveTextContent('CineParty · CINE42');

      const video = container.querySelector('video') as HTMLVideoElement;
      let currentTime = 10;
      let paused = false;
      Object.defineProperty(video, 'currentTime', {
        configurable: true,
        get: () => currentTime,
        set: (v: number) => {
          currentTime = v;
        },
      });
      Object.defineProperty(video, 'paused', {
        configurable: true,
        get: () => paused,
      });
      video.pause = vi.fn(() => {
        paused = true;
      });
      video.play = vi.fn(() => {
        paused = false;
        return Promise.resolve();
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500);
      });

      expect(getStateMock).toHaveBeenCalledWith('CINE42');
      expect(currentTime).toBe(120);
      expect(video.pause).toHaveBeenCalled();
      expect(screen.getByTestId('tv-player-toast')).toHaveTextContent('🍿 Pipoca pronta!');

      // Local togglePlayPause should send updateCinePartyState without blocking UI
      const playBtn = screen.getByRole('button', { name: /Pausar|Reproduzir/i });
      fireEvent.click(playBtn);
      expect(updateStateMock).toHaveBeenCalledWith('CINE42', {
        isPlaying: true,
        positionSeconds: 120,
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
