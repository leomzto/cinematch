import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CineStreamPlayer } from '../CineStreamPlayer';
import { convertSrtToVtt } from '@/lib/cinestream-player-utils';
import {
  detectPlaybackPlatform,
  flushProgressOutbox,
  getOrCreateDeviceId,
  syncPlaybackProgressToServer,
  type CinestreamSource,
} from '@/lib/cinestream-api';
import { buildAndroidDlnaIntentUrl, buildM3uPlaylist } from '@/lib/dlna-cast';

const hlsMockState = vi.hoisted(() => ({
  isSupported: true,
  lastConfig: null as null | Record<string, unknown>,
  handlers: new Map<string, (...args: unknown[]) => void>(),
  instance: null as null | {
    audioTrack: number;
    audioTracks: Array<{ id: number; name: string; lang: string; default?: boolean }>;
    loadSource: ReturnType<typeof vi.fn>;
    attachMedia: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    recoverMediaError: ReturnType<typeof vi.fn>;
    on: (event: string, cb: (...args: unknown[]) => void) => void;
    emit: (event: string, ...args: unknown[]) => void;
  },
}));

const dashMockState = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => void>(),
  currentTrack: null as unknown,
  tracks: [] as Array<{ id: string; lang: string | null; labels: Array<{ text: string }> }>,
  player: null as null | {
    initialize: ReturnType<typeof vi.fn>;
    getTracksFor: ReturnType<typeof vi.fn>;
    getCurrentTrackFor: ReturnType<typeof vi.fn>;
    setCurrentTrack: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    reset: ReturnType<typeof vi.fn>;
    on: (event: string, cb: (...args: unknown[]) => void) => void;
    emit: (event: string, ...args: unknown[]) => void;
  },
}));

vi.mock('hls.js', () => {
  class MockHls {
    static Events = {
      AUDIO_TRACKS_UPDATED: 'hlsAudioTracksUpdated',
      AUDIO_TRACK_SWITCHED: 'hlsAudioTrackSwitched',
      ERROR: 'hlsError',
    };

    static ErrorTypes = {
      NETWORK_ERROR: 'networkError',
      MEDIA_ERROR: 'mediaError',
      OTHER_ERROR: 'otherError',
    };

    static isSupported() {
      return hlsMockState.isSupported;
    }

    audioTrack = 0;
    audioTracks: Array<{ id: number; name: string; lang: string; default?: boolean }> = [];
    loadSource = vi.fn();
    attachMedia = vi.fn();
    destroy = vi.fn();
    recoverMediaError = vi.fn();

    constructor(config?: Record<string, unknown>) {
      hlsMockState.lastConfig = config ?? null;
      hlsMockState.handlers.clear();
      hlsMockState.instance = this;
    }

    on(event: string, cb: (...args: unknown[]) => void) {
      hlsMockState.handlers.set(event, cb);
    }

    emit(event: string, ...args: unknown[]) {
      hlsMockState.handlers.get(event)?.(...args);
    }
  }

  return { default: MockHls };
});

const socialApiMock = vi.hoisted(() => ({
  getCinePartyState: vi.fn(),
  updateCinePartyState: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/lib/social-api', () => socialApiMock);

vi.mock('dashjs', () => ({
  MediaPlayer: () => ({
    create: () => {
      dashMockState.handlers.clear();
      const player = {
        initialize: vi.fn(),
        getTracksFor: vi.fn(() => dashMockState.tracks),
        getCurrentTrackFor: vi.fn(() => dashMockState.currentTrack),
        setCurrentTrack: vi.fn((track: unknown) => {
          dashMockState.currentTrack = track;
        }),
        destroy: vi.fn(),
        reset: vi.fn(),
        on: (event: string, cb: (...args: unknown[]) => void) => {
          dashMockState.handlers.set(event, cb);
        },
        emit: (event: string, ...args: unknown[]) => {
          dashMockState.handlers.get(event)?.(...args);
        },
      };
      dashMockState.player = player;
      return player;
    },
  }),
}));

describe('CineStreamPlayer', () => {
  const originalMediaSource = window.MediaSource;

  beforeEach(() => {
    vi.restoreAllMocks();
    hlsMockState.isSupported = true;
    hlsMockState.lastConfig = null;
    hlsMockState.instance = null;
    dashMockState.tracks = [];
    dashMockState.currentTrack = null;
    dashMockState.player = null;
    socialApiMock.getCinePartyState.mockReset();
    socialApiMock.updateCinePartyState.mockReset();
    socialApiMock.updateCinePartyState.mockResolvedValue({});
    Object.defineProperty(HTMLMediaElement.prototype, 'load', {
      configurable: true,
      value: vi.fn(),
    });
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:http://localhost/converted-subtitle.vtt'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'MediaSource', {
      configurable: true,
      value: originalMediaSource,
    });
  });

  it('converte legendas SRT com BOM UTF-8 e CRLF para WebVTT válido', () => {
    const srt = '\uFEFF1\r\n00:00:01,250 --> 00:00:04,500\r\nOlá, mundo!\r\n';
    const vtt = convertSrtToVtt(srt);
    expect(vtt.startsWith('WEBVTT\n\n')).toBe(true);
    expect(vtt).toContain('00:00:01.250 --> 00:00:04.500');
    expect(vtt).toContain('Olá, mundo!');
  });

  it('inicializa HLS com hls.js, permite trocar faixas de áudio internas e faz fallback para MP4 em erro fatal', async () => {
    const sources: CinestreamSource[] = [
      {
        providerId: 'hls-provider',
        providerName: 'Provedor HLS',
        kind: 'DIRECT_PLAYBACK',
        format: 'HLS',
        url: 'https://cdn.example.com/550/master.m3u8',
        audioTracks: [{ code: 'pt-BR', label: 'Português (Brasil)', isDubbed: true }],
        subtitleTracks: [
          {
            code: 'pt-BR',
            label: 'Português (Brasil)',
            format: 'vtt',
            url: 'https://cdn.example.com/550/pt-br.vtt',
          },
        ],
      },
      {
        providerId: 'mp4-backup',
        providerName: 'Backup MP4',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/550/backup.mp4',
        audioTracks: [{ code: 'en', label: 'Inglês (Original)', isDubbed: false }],
        subtitleTracks: [],
      },
    ];

    render(<CineStreamPlayer title="Clube da Luta" sources={sources} />);

    await waitFor(() => {
      expect(hlsMockState.instance?.loadSource).toHaveBeenCalledWith(
        'https://cdn.example.com/550/master.m3u8',
      );
    });

    await act(async () => {
      hlsMockState.instance!.audioTracks = [
        { id: 0, name: 'English Original', lang: 'en' },
        { id: 1, name: 'Português (Brasil)', lang: 'pt_br' },
      ];
      hlsMockState.instance!.audioTrack = 0;
      hlsMockState.instance!.emit('hlsAudioTracksUpdated');
    });

    // Preferência automática por pt-BR na faixa interna do hls.js
    expect(hlsMockState.instance!.audioTrack).toBe(1);

    const audioSelect = screen.getByLabelText('Selecionar idioma de áudio') as HTMLSelectElement;
    expect(audioSelect.value).toBe('internal:1');

    fireEvent.change(audioSelect, { target: { value: 'internal:0' } });
    expect(hlsMockState.instance!.audioTrack).toBe(0);

    // Erro fatal no HLS aciona fallback para a segunda fonte MP4
    await act(async () => {
      hlsMockState.instance!.emit('hlsError', 'hlsError', {
        fatal: true,
        type: 'networkError',
      });
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('Backup MP4 (MP4)');
    expect(document.querySelector('video')?.getAttribute('src')).toBe(
      'https://cdn.example.com/550/backup.mp4',
    );
  });

  it('usa HLS nativo como fallback quando hls.js não é suportado pelo navegador', async () => {
    hlsMockState.isSupported = false;
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((mime) =>
      mime === 'application/vnd.apple.mpegurl' ? 'maybe' : '',
    );

    const sources: CinestreamSource[] = [
      {
        providerId: 'hls-safari',
        providerName: 'HLS Nativo',
        kind: 'DIRECT_PLAYBACK',
        format: 'HLS',
        url: 'https://cdn.example.com/safari/master.m3u8',
        audioTracks: [{ code: 'pt-BR', label: 'Português (Brasil)', isDubbed: true }],
        subtitleTracks: [],
      },
    ];

    render(<CineStreamPlayer title="Safari HLS" sources={sources} />);

    await waitFor(() => {
      expect(document.querySelector('video')?.getAttribute('src')).toBe(
        'https://cdn.example.com/safari/master.m3u8',
      );
    });
  });

  it('inicializa DASH com dash.js, permite trocar faixa interna e faz fallback em erro', async () => {
    Object.defineProperty(window, 'MediaSource', {
      configurable: true,
      value: function MockMediaSource() {},
    });

    const dashTracks = [
      { id: 'a-en', lang: 'en', labels: [{ text: 'English' }] },
      { id: 'a-pt', lang: 'pt-BR', labels: [{ text: 'Português (Brasil)' }] },
    ];
    dashMockState.tracks = dashTracks;
    dashMockState.currentTrack = dashTracks[0];

    const sources: CinestreamSource[] = [
      {
        providerId: 'dash-provider',
        providerName: 'Provedor DASH',
        kind: 'DIRECT_PLAYBACK',
        format: 'DASH',
        url: 'https://cdn.example.com/manifest.mpd',
        audioTracks: [{ code: 'pt-BR', label: 'Português (Brasil)', isDubbed: true }],
        subtitleTracks: [],
      },
      {
        providerId: 'mp4-fallback',
        providerName: 'MP4 Reserva',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/fallback.mp4',
        audioTracks: [],
        subtitleTracks: [],
      },
    ];

    render(<CineStreamPlayer title="Teste DASH" sources={sources} />);

    await waitFor(() => {
      expect(dashMockState.player?.initialize).toHaveBeenCalled();
    });

    await act(async () => {
      dashMockState.player!.emit('streamInitialized');
    });

    expect(dashMockState.player!.setCurrentTrack).toHaveBeenCalledWith(dashTracks[1]);

    const audioSelect = screen.getByLabelText('Selecionar idioma de áudio') as HTMLSelectElement;
    fireEvent.change(audioSelect, { target: { value: 'internal:0' } });
    expect(dashMockState.player!.setCurrentTrack).toHaveBeenCalledWith(dashTracks[0]);

    await act(async () => {
      dashMockState.player!.emit('error');
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('MP4 Reserva (MP4)');
  });

  it('converte legendas SRT externas para Blob WebVTT e exibe aviso não-fatal quando falha por CORS', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response('1\n00:00:00,500 --> 00:00:02,000\nLegenda SRT convertida', {
          status: 200,
        }),
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch (CORS)'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch (Proxy fallback)'));

    const sources: CinestreamSource[] = [
      {
        providerId: 'mp4-srt',
        providerName: 'MP4 + SRT',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/movie.mp4',
        audioTracks: [{ code: 'en', label: 'Inglês (Original)', isDubbed: false }],
        subtitleTracks: [
          {
            code: 'por_br',
            label: 'Português (Brasil)',
            format: 'srt',
            url: 'https://cdn.example.com/movie-pt-br.srt',
          },
          {
            code: 'es',
            label: 'Espanhol',
            format: 'srt',
            url: 'https://blocked.example.com/movie-es.srt',
          },
        ],
      },
    ];

    render(<CineStreamPlayer title="Filme com SRT" sources={sources} />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
      const trackEl = document.querySelector('track');
      expect(trackEl).not.toBeNull();
      expect(trackEl?.getAttribute('src')).toBe('blob:http://localhost/converted-subtitle.vtt');
      expect(trackEl?.getAttribute('srclang')).toBe('pt-BR');
    });

    expect(screen.getByText(/Não foi possível converter uma ou mais legendas SRT/i)).toBeInTheDocument();
  });

  it('troca para fonte alternativa ao selecionar outro idioma de áudio quando há múltiplas fontes', async () => {
    const sources: CinestreamSource[] = [
      {
        providerId: 'srv-dub',
        providerName: 'Servidor Dublado',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/dub.mp4',
        audioTracks: [{ code: 'pt-BR', label: 'Português (Brasil)', isDubbed: true }],
        subtitleTracks: [],
      },
      {
        providerId: 'srv-orig',
        providerName: 'Servidor Original',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/orig.mp4',
        audioTracks: [{ code: 'en', label: 'Inglês (Original)', isDubbed: false }],
        subtitleTracks: [],
      },
    ];

    render(<CineStreamPlayer title="Troca de Áudio por Fonte" sources={sources} />);

    const audioSelect = screen.getByLabelText('Selecionar idioma de áudio');
    fireEvent.change(audioSelect, { target: { value: 'source:1' } });

    await waitFor(() => {
      expect(document.querySelector('video')?.getAttribute('src')).toBe(
        'https://cdn.example.com/orig.mp4',
      );
    });
  });

  it('documenta limitações de IFRAME e não registra conclusão automaticamente sem clique manual', () => {
    const onComplete = vi.fn();
    const sources: CinestreamSource[] = [
      {
        providerId: 'embed-srv',
        providerName: 'Embed Externo',
        kind: 'DIRECT_PLAYBACK',
        format: 'IFRAME',
        url: 'https://embed.example.com/player/550',
        audioTracks: [{ code: 'pt-BR', label: 'Português (Brasil)', isDubbed: true }],
        subtitleTracks: [],
      },
    ];

    render(
      <CineStreamPlayer
        title="Embed Teste"
        sources={sources}
        onPlaybackComplete={onComplete}
      />,
    );

    expect(screen.getByText(/o progresso e a conclusão não são detectados automaticamente/i)).toBeInTheDocument();
    expect(onComplete).not.toHaveBeenCalled();

    // Em IFRAME sem fontes alternativas, apenas o seletor de fonte é exibido
    expect(screen.getByLabelText('Selecionar fonte de reprodução')).toBeInTheDocument();
    expect(screen.queryByLabelText('Selecionar idioma de áudio')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Selecionar legenda')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Marcar como concluído' }));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('valida origin, contentWindow, estrutura, limites plausíveis e não conclui por autoplay/MEDIA_DATA/progresso em IFRAME', () => {
    const onProgress = vi.fn();
    const onComplete = vi.fn();
    const sources: CinestreamSource[] = [
      {
        providerId: 'embed-player',
        providerName: 'Embed Externo',
        kind: 'DIRECT_PLAYBACK',
        format: 'IFRAME',
        url: 'https://embed.example.com/tv/1396/2/5?autoplay=false',
        audioTracks: [],
        subtitleTracks: [],
      },
      {
        providerId: 'other-embed',
        providerName: 'Outro Embed',
        kind: 'DIRECT_PLAYBACK',
        format: 'IFRAME',
        url: 'https://example.org/embed/1396',
        audioTracks: [],
        subtitleTracks: [],
      },
    ];

    const { unmount } = render(
      <CineStreamPlayer
        title="Breaking Bad"
        sources={sources}
        initialPositionSeconds={42}
        expectedMedia={{ tmdbId: 1396, type: 'SERIES', seasonNumber: 2, episodeNumber: 5 }}
        onProgress={onProgress}
        onPlaybackComplete={onComplete}
      />,
    );

    const iframe = document.querySelector('iframe') as HTMLIFrameElement;
    expect(iframe.getAttribute('src')).toBe('https://embed.example.com/tv/1396/2/5?autoplay=false');

    const fakeIframeWindow = {} as Window;
    Object.defineProperty(iframe, 'contentWindow', {
      configurable: true,
      value: fakeIframeWindow,
    });

    // 1. Origem diferente deve ser rejeitada
    fireEvent(
      window,
      new MessageEvent('message', {
        origin: 'https://malicious.example.com',
        source: fakeIframeWindow,
        data: { type: 'PLAYER_EVENT', data: { event: 'timeupdate', currentTime: 100, duration: 2800 } },
      }),
    );

    // 2. Mesma origem, porém event.source !== iframe.contentWindow deve ser rejeitada
    fireEvent(
      window,
      new MessageEvent('message', {
        origin: 'https://embed.example.com',
        source: window,
        data: { type: 'PLAYER_EVENT', data: { event: 'timeupdate', currentTime: 100, duration: 2800 } },
      }),
    );

    // 3. MEDIA_DATA, valores não-finitos ou fora dos limites, ou tmdbId/episódio divergente devem ser rejeitados
    fireEvent(
      window,
      new MessageEvent('message', {
        origin: 'https://embed.example.com',
        source: fakeIframeWindow,
        data: { type: 'MEDIA_DATA', data: { progress: { watched: 2790, duration: 2800 } } },
      }),
    );
    fireEvent(
      window,
      new MessageEvent('message', {
        origin: 'https://embed.example.com',
        source: fakeIframeWindow,
        data: { type: 'PLAYER_EVENT', data: { event: 'timeupdate', currentTime: -5, duration: 2800 } },
      }),
    );
    fireEvent(
      window,
      new MessageEvent('message', {
        origin: 'https://embed.example.com',
        source: fakeIframeWindow,
        data: { type: 'PLAYER_EVENT', data: { event: 'timeupdate', currentTime: Number.NaN, duration: 2800 } },
      }),
    );
    fireEvent(
      window,
      new MessageEvent('message', {
        origin: 'https://embed.example.com',
        source: fakeIframeWindow,
        data: {
          type: 'PLAYER_EVENT',
          data: { event: 'timeupdate', currentTime: 120, duration: 2800, tmdbId: 9999 },
        },
      }),
    );

    expect(onProgress).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();

    // 4. Progresso legítimo (mesmo >= 90%) atualiza progresso mas NÃO conclui automaticamente
    fireEvent(
      window,
      new MessageEvent('message', {
        origin: 'https://embed.example.com',
        source: fakeIframeWindow,
        data: {
          type: 'PLAYER_EVENT',
          data: {
            event: 'timeupdate',
            currentTime: 2600,
            duration: 2800,
            tmdbId: 1396,
            season: 2,
            episode: 5,
          },
        },
      }),
    );
    expect(onProgress).toHaveBeenCalledWith(
      2600,
      2800,
      expect.objectContaining({
        platform: expect.any(String),
        watchedAt: expect.any(String),
      }),
    );
    expect(onComplete).not.toHaveBeenCalled();

    // 5. `ended` com allowIframeAutoComplete=false (padrão) mantém conclusão automática desabilitada
    fireEvent(
      window,
      new MessageEvent('message', {
        origin: 'https://embed.example.com',
        source: fakeIframeWindow,
        data: { type: 'PLAYER_EVENT', data: { event: 'ended', currentTime: 2800, duration: 2800 } },
      }),
    );
    expect(onComplete).not.toHaveBeenCalled();

    // 6. Limpeza de listener ao desmontar
    unmount();
    fireEvent(
      window,
      new MessageEvent('message', {
        origin: 'https://embed.example.com',
        source: fakeIframeWindow,
        data: { type: 'PLAYER_EVENT', data: { event: 'timeupdate', currentTime: 300, duration: 2800 } },
      }),
    );
    expect(onProgress).toHaveBeenCalledTimes(1);
  });

  it('exibe botão DLNA no player, abre modal com opções para PC e Mobile e gera links/playlist válidos', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          mode: 'cloud',
          lanDiscoveryAvailable: false,
          devices: [],
          message: 'Servidor em nuvem: use DLNA Mobile ou PC.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const sources: CinestreamSource[] = [
      {
        providerId: 'fenixflix',
        providerName: 'FenixFlix',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/movie-1080p.mp4',
        quality: '1080p',
        audioTracks: [{ code: 'pt-BR', label: 'Português (Brasil)', isDubbed: true }],
        subtitleTracks: [
          {
            code: 'pt-BR',
            label: 'Português (Brasil)',
            format: 'vtt',
            url: 'https://cdn.example.com/sub-pt.vtt',
            isDefault: true,
          },
        ],
      },
    ];

    render(<CineStreamPlayer title="Interestelar" sources={sources} />);

    const dlnaBtn = screen.getByRole('button', { name: /Transmitir via DLNA ou TV/i });
    expect(dlnaBtn).toBeInTheDocument();
    fireEvent.click(dlnaBtn);

    expect(await screen.findByText(/Transmitir para TV \(Claquet Cast\)/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Selecionar TV \(Google Cast\)/i })).toBeInTheDocument();
    expect(screen.getByText(/Abrir em app DLNA \(Android\)/i)).toBeInTheDocument();
    expect(screen.getByText(/VLC Mobile/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Fechar$/i })).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: /Transmitir pelo navegador/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Buscar TVs DLNA/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Baixar playlist \.m3u/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Abrir no VLC/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Web Video Caster \(DLNA\)/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/BubbleUPnP \(DLNA\)/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Copiar link do vídeo/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Copiar link da legenda/i })).not.toBeInTheDocument();

    const intent = buildAndroidDlnaIntentUrl({
      streamUrl: 'https://cdn.example.com/movie-1080p.mp4',
      title: 'Interestelar',
      mimeType: 'video/mp4',
      packageName: 'com.instantbits.cast.webvideo',
      subtitleUrl: 'https://cdn.example.com/sub-pt.vtt',
    });
    expect(intent).toContain('intent://cdn.example.com/movie-1080p.mp4#Intent');
    expect(intent).toContain('package=com.instantbits.cast.webvideo');
    expect(intent).toContain('S.subtitles_location=');

    const m3u = buildM3uPlaylist({
      title: 'Interestelar',
      streamUrl: 'https://cdn.example.com/movie-1080p.mp4',
    });
    expect(m3u).toBe('#EXTM3U\n#EXTINF:-1,Interestelar\nhttps://cdn.example.com/movie-1080p.mp4\n');
  });

  it('detectPlaybackPlatform identifica Android TV, LG webOS e Samsung Tizen corretamente sem cair em Android Mobile', () => {
    const win = window as unknown as {
      ClaquetNativeApp?: { isTv?: () => boolean; getFlavor?: () => string };
      webOS?: unknown;
      tizen?: unknown;
    };
    const prevNative = win.ClaquetNativeApp;
    const prevWebOS = win.webOS;
    const prevTizen = win.tizen;

    win.ClaquetNativeApp = { isTv: () => true };
    expect(detectPlaybackPlatform()).toBe('Claquet TV+ (Android TV)');

    // LG webOS com polyfill ClaquetNativeApp (mesmo sem isTv) nunca pode cair em Android Mobile
    win.webOS = {};
    win.ClaquetNativeApp = { getFlavor: () => 'tv' };
    expect(detectPlaybackPlatform()).toBe('Claquet TV+ (webOS)');
    delete win.webOS;

    // Samsung Tizen
    win.tizen = {};
    expect(detectPlaybackPlatform()).toBe('Claquet TV+ (Tizen)');
    delete win.tizen;

    win.ClaquetNativeApp = prevNative;
    if (prevWebOS !== undefined) win.webOS = prevWebOS;
    if (prevTizen !== undefined) win.tizen = prevTizen;
  });

  it('exibe botão Pular Abertura (+85s) entre 30s e 180s e avança o tempo ao clicar', () => {
    const sources: CinestreamSource[] = [
      {
        providerId: 'fenixflix',
        providerName: 'FenixFlix',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/ep1.mp4',
        quality: '1080p',
        audioTracks: [{ code: 'pt-BR', label: 'Português (Brasil)', isDubbed: true }],
        subtitleTracks: [],
      },
    ];

    const { container } = render(<CineStreamPlayer title="Série Teste" sources={sources} />);
    const video = container.querySelector('video') as HTMLVideoElement;
    expect(video).not.toBeNull();

    Object.defineProperty(video, 'duration', { configurable: true, value: 1800 });
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: 45 });
    fireEvent.timeUpdate(video);

    const skipBtn = screen.getByRole('button', { name: /Pular abertura em 85 segundos/i });
    expect(skipBtn).toBeInTheDocument();

    fireEvent.click(skipBtn);
    expect(video.currentTime).toBe(130);
    expect(screen.queryByRole('button', { name: /Pular abertura em 85 segundos/i })).not.toBeInTheDocument();
  });

  it('ativa Sleep Timer, exibe badge regressivo e pausa o vídeo ao expirar', () => {
    vi.useFakeTimers();
    const onProgress = vi.fn();
    const sources: CinestreamSource[] = [
      {
        providerId: 'fenixflix',
        providerName: 'FenixFlix',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/movie.mp4',
        quality: '1080p',
        audioTracks: [],
        subtitleTracks: [],
      },
    ];

    const { container } = render(
      <CineStreamPlayer title="Filme Sleep" sources={sources} onProgress={onProgress} />,
    );
    const video = container.querySelector('video') as HTMLVideoElement;
    const pauseSpy = vi.spyOn(video, 'pause').mockImplementation(() => {});
    Object.defineProperty(video, 'duration', { configurable: true, value: 3600 });
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: 120 });

    fireEvent.play(video);

    const sleepSelect = screen.getByLabelText(/Timer de sono/i);
    fireEvent.change(sleepSelect, { target: { value: '15' } });

    const badge = screen.getByLabelText(/Contagem do timer de sono/i);
    expect(badge).toHaveTextContent('15:00');

    act(() => {
      vi.advanceTimersByTime(15 * 60 * 1000 + 1000);
    });

    expect(pauseSpy).toHaveBeenCalled();
    expect(onProgress).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('exibe botão Tentar novamente quando ocorre erro fatal sem outra fonte alternativa', () => {
    const sources: CinestreamSource[] = [
      {
        providerId: 'fenixflix',
        providerName: 'FenixFlix',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/broken.mp4',
        quality: '1080p',
        audioTracks: [],
        subtitleTracks: [],
      },
    ];

    const { container } = render(<CineStreamPlayer title="Filme Erro" sources={sources} />);
    const video = container.querySelector('video') as HTMLVideoElement;

    fireEvent.error(video);

    const retryBtn = screen.getByRole('button', { name: /Tentar novamente/i });
    expect(retryBtn).toBeInTheDocument();

    fireEvent.click(retryBtn);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('abre drawer Claquet X-Ray (Elenco) sem perder currentTime e fecha ao clicar em fechar', () => {
    const sources: CinestreamSource[] = [
      {
        providerId: 'mp4-xray',
        providerName: 'MP4 X-Ray',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/xray.mp4',
        audioTracks: [],
        subtitleTracks: [],
      },
    ];

    const { container } = render(
      <CineStreamPlayer
        title="Clube da Luta"
        sources={sources}
        cast={[
          { id: 1, name: 'Brad Pitt', character: 'Tyler Durden', profilePath: null },
          { id: 2, name: 'Edward Norton', character: 'Narrator', profilePath: null },
        ]}
      />,
    );

    const video = container.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: 320 });
    fireEvent.timeUpdate(video);

    const elencoBtn = screen.getByRole('button', { name: /^Elenco$/i });
    fireEvent.click(elencoBtn);

    expect(screen.getByLabelText(/Elenco — Claquet X-Ray/i)).toBeInTheDocument();
    expect(screen.getByText('Brad Pitt')).toBeInTheDocument();
    expect(screen.getByText('Tyler Durden')).toBeInTheDocument();
    expect(video.currentTime).toBe(320);

    fireEvent.click(screen.getByRole('button', { name: /Fechar elenco/i }));
    expect(screen.queryByLabelText(/Elenco — Claquet X-Ray/i)).not.toBeInTheDocument();
  });

  it('alterna Zoom Cinematográfico (Original -> Sem Tarjas -> Zoom 110%) e persiste em localStorage', () => {
    window.localStorage.removeItem('claquet_player_zoom');
    const sources: CinestreamSource[] = [
      {
        providerId: 'mp4-zoom',
        providerName: 'MP4 Zoom',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/zoom.mp4',
        audioTracks: [],
        subtitleTracks: [],
      },
    ];

    const { container } = render(<CineStreamPlayer title="Zoom Teste" sources={sources} />);
    const video = container.querySelector('video') as HTMLVideoElement;
    expect(video.className).toContain('object-contain');

    const zoomBtn = screen.getByRole('button', { name: /Zoom cinematográfico: Original/i });
    fireEvent.click(zoomBtn);
    expect(window.localStorage.getItem('claquet_player_zoom')).toBe('cover');
    expect(video.className).toContain('object-cover');

    fireEvent.click(screen.getByRole('button', { name: /Zoom cinematográfico: Sem Tarjas/i }));
    expect(window.localStorage.getItem('claquet_player_zoom')).toBe('zoom110');
    expect(video.className).toContain('scale-110');

    fireEvent.click(screen.getByRole('button', { name: /Zoom cinematográfico: Zoom 110%/i }));
    expect(window.localStorage.getItem('claquet_player_zoom')).toBe('contain');
    expect(video.className).toContain('object-contain');
    window.localStorage.removeItem('claquet_player_zoom');
  });

  it('exibe Overlay Pós-Play com 1–6 baldes e títulos relacionados ao terminar sem próximo episódio', () => {
    const onQuickRate = vi.fn();
    const onSelectRelatedTitle = vi.fn();
    const sources: CinestreamSource[] = [
      {
        providerId: 'mp4-postplay',
        providerName: 'MP4 PostPlay',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/movie-end.mp4',
        audioTracks: [],
        subtitleTracks: [],
      },
    ];

    const { container } = render(
      <CineStreamPlayer
        title="Interestelar"
        sources={sources}
        hasNextEpisode={false}
        onQuickRate={onQuickRate}
        relatedTitles={[{ id: 777, title: 'A Origem', posterPath: null, type: 'MOVIE' }]}
        onSelectRelatedTitle={onSelectRelatedTitle}
      />,
    );

    const video = container.querySelector('video') as HTMLVideoElement;
    fireEvent.ended(video);

    expect(screen.getByRole('dialog', { name: /Fim da reprodução/i })).toBeInTheDocument();

    const rate5Btn = screen.getByRole('button', { name: /Avaliar com 5 baldes/i });
    fireEvent.click(rate5Btn);
    expect(onQuickRate).toHaveBeenCalledWith(5);
    expect(screen.getByText(/Sua nota: 5\/6 baldes/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /A Origem/i }));
    expect(onSelectRelatedTitle).toHaveBeenCalledWith(777);
  });

  it('reseta introDismissed quando sources / episódio muda', () => {
    const ep1Sources: CinestreamSource[] = [
      {
        providerId: 'ep1',
        providerName: 'Ep 1',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/ep1.mp4',
        audioTracks: [],
        subtitleTracks: [],
      },
    ];
    const ep2Sources: CinestreamSource[] = [
      {
        providerId: 'ep2',
        providerName: 'Ep 2',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/ep2.mp4',
        audioTracks: [],
        subtitleTracks: [],
      },
    ];

    const { container, rerender } = render(
      <CineStreamPlayer title="Série Reset" sources={ep1Sources} />,
    );
    const video = container.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'duration', { configurable: true, value: 1800 });
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: 50 });
    fireEvent.timeUpdate(video);

    fireEvent.click(screen.getByRole('button', { name: /Dispensar botão pular abertura/i }));
    expect(screen.queryByRole('button', { name: /Pular abertura em 85 segundos/i })).not.toBeInTheDocument();

    rerender(<CineStreamPlayer title="Série Reset" sources={ep2Sources} />);
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: 50 });
    fireEvent.timeUpdate(video);

    expect(screen.getByRole('button', { name: /Pular abertura em 85 segundos/i })).toBeInTheDocument();
  });

  it('bloqueia gestos verticais de brilho/volume fora de fullscreen', () => {
    const sources: CinestreamSource[] = [
      {
        providerId: 'mp4-gesture',
        providerName: 'MP4 Gesture',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/gesture.mp4',
        audioTracks: [],
        subtitleTracks: [],
      },
    ];

    const { container } = render(<CineStreamPlayer title="Gestos Teste" sources={sources} />);
    const video = container.querySelector('video') as HTMLVideoElement;
    vi.spyOn(video, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 400,
      height: 225,
      right: 400,
      bottom: 225,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    expect(video.style.touchAction).toBe('pan-y');

    fireEvent.touchStart(video, { touches: [{ clientX: 40, clientY: 180 }] });
    fireEvent.touchMove(video, { touches: [{ clientX: 40, clientY: 60 }] });
    fireEvent.touchEnd(video, { changedTouches: [{ clientX: 40, clientY: 60 }] });

    expect(screen.queryByText(/Brilho:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Volume:/i)).not.toBeInTheDocument();
  });

  it('envia clientUpdatedAt e deviceId em syncPlaybackProgressToServer e enfileira no outbox offline', async () => {
    window.localStorage.removeItem('claquet_device_id');
    window.localStorage.removeItem('claquet_progress_outbox');

    const deviceId = getOrCreateDeviceId();
    expect(deviceId).toBeTruthy();
    expect(window.localStorage.getItem('claquet_device_id')).toBe(deviceId);

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('Network offline'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ item: { contentId: 42 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const entry = {
      userId: 'u1',
      contentId: 42,
      type: 'MOVIE' as const,
      title: 'Matrix',
      posterPath: null,
      backdropPath: null,
      positionSeconds: 120,
      durationSeconds: 7200,
      completed: false,
      updatedAt: new Date().toISOString(),
    };

    // 1. Falha de rede -> enfileira no outbox local
    const failedRes = await syncPlaybackProgressToServer(entry);
    expect(failedRes).toBeNull();
    const outboxRaw = window.localStorage.getItem('claquet_progress_outbox');
    expect(outboxRaw).toBeTruthy();
    expect(outboxRaw).toContain('"contentId":42');

    // Verifica que o payload enviado continha clientUpdatedAt e deviceId
    const firstCallInit = fetchSpy.mock.calls[0]?.[1] as RequestInit | undefined;
    const firstBody = JSON.parse(String(firstCallInit?.body ?? '{}')) as Record<string, unknown>;
    expect(typeof firstBody.clientUpdatedAt).toBe('number');
    expect(firstBody.deviceId).toBe(deviceId);

    // 2. Flush do outbox quando volta online -> sincroniza e limpa fila
    const flushed = await flushProgressOutbox();
    expect(flushed).toBe(1);
    expect(window.localStorage.getItem('claquet_progress_outbox')).toBeNull();
  });

  it('não viola Rules of Hooks quando monta com sources=[] e recebe fontes após carregamento', () => {
    const { rerender } = render(<CineStreamPlayer title="Série Teste" sources={[]} />);
    expect(
      screen.getByText(/Nenhuma fonte disponível para reprodução direta neste título/i),
    ).toBeTruthy();

    const loadedSources: CinestreamSource[] = [
      {
        providerId: 'fenixflix',
        providerName: 'FenixFlix',
        kind: 'DIRECT_PLAYBACK',
        format: 'MP4',
        url: 'https://cdn.example.com/ep1.mp4',
        quality: '1080p',
        audioTracks: [],
        subtitleTracks: [],
      },
    ];

    expect(() =>
      rerender(<CineStreamPlayer title="Série Teste" sources={loadedSources} />),
    ).not.toThrow();
    expect(screen.getByText('Série Teste')).toBeTruthy();
  });

  it('reaplica seek para initialPositionSeconds em canplay/playing quando o primeiro loadedmetadata ignora currentTime e passa startPosition ao HLS.js', async () => {
    const sources: CinestreamSource[] = [
      {
        providerId: 'hls-resume',
        providerName: 'HLS Resume',
        kind: 'DIRECT_PLAYBACK',
        format: 'HLS',
        url: 'https://cdn.example.com/resume/master.m3u8',
        audioTracks: [],
        subtitleTracks: [],
      },
    ];

    const { container } = render(
      <CineStreamPlayer
        title="Filme Retomada"
        sources={sources}
        initialPositionSeconds={600}
      />,
    );

    await waitFor(() => {
      expect(hlsMockState.lastConfig?.startPosition).toBe(600);
    });

    const video = container.querySelector('video') as HTMLVideoElement;
    expect(video).not.toBeNull();
    expect(video.getAttribute('data-claquet-active-player')).toBe('true');

    let acceptSeek = false;
    let internalTime = 0;
    Object.defineProperty(video, 'duration', { configurable: true, value: 3600 });
    Object.defineProperty(video, 'currentTime', {
      configurable: true,
      get: () => internalTime,
      set: (val: number) => {
        if (acceptSeek) {
          internalTime = val;
        }
      },
    });

    // Primeiro loadedmetadata ignora o seek (simulando HLS/WebView antes do buffer ficar pronto)
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(0);

    // Quando canplay/playing dispara com seek liberado, o player retenta e posiciona em 600s
    acceptSeek = true;
    fireEvent.canPlay(video);
    expect(video.currentTime).toBe(600);

    // Confirma que após o seek colar, novos eventos playing não resetam nem reescrevem indevidamente
    internalTime = 605;
    fireEvent.playing(video);
    expect(video.currentTime).toBe(605);
  });

  it('sincroniza CineParty (barra, reações, eventos locais e polling a cada 2.5s)', async () => {
    vi.useFakeTimers();
    try {
      const sources: CinestreamSource[] = [
        {
          providerId: 'mp4-party',
          providerName: 'MP4 Party',
          kind: 'DIRECT_PLAYBACK',
          format: 'MP4',
          url: 'https://cdn.example.com/party/movie.mp4',
          audioTracks: [],
          subtitleTracks: [],
        },
      ];

      socialApiMock.getCinePartyState.mockResolvedValue({
        code: 'PARTY123',
        isPlaying: true,
        positionSeconds: 120,
        lastReaction: '🔥',
        updatedAt: '2026-12-29T02:25:00.000Z',
      });

      const { container } = render(
        <CineStreamPlayer
          title="Filme em Grupo"
          sources={sources}
          cinePartyCode="PARTY123"
        />,
      );

      expect(screen.getByTestId('cineparty-bar')).toHaveTextContent('CineParty: PARTY123');
      expect(screen.getByTestId('cineparty-copy-btn')).toBeInTheDocument();

      // Reação rápida
      fireEvent.click(screen.getByTestId('cineparty-react-🍿'));
      expect(socialApiMock.updateCinePartyState).toHaveBeenCalledWith('PARTY123', {
        lastReaction: '🍿',
      });

      const video = container.querySelector('video') as HTMLVideoElement;
      expect(video).not.toBeNull();

      let currentTimeVal = 10;
      let pausedVal = true;
      Object.defineProperty(video, 'currentTime', {
        configurable: true,
        get: () => currentTimeVal,
        set: (v: number) => {
          currentTimeVal = v;
        },
      });
      Object.defineProperty(video, 'paused', {
        configurable: true,
        get: () => pausedVal,
      });
      const playSpy = vi.fn().mockImplementation(() => {
        pausedVal = false;
        return Promise.resolve();
      });
      const pauseSpy = vi.fn().mockImplementation(() => {
        pausedVal = true;
      });
      Object.defineProperty(video, 'play', { configurable: true, value: playSpy });
      Object.defineProperty(video, 'pause', { configurable: true, value: pauseSpy });

      // Eventos locais de play/pause/seeked
      pausedVal = false;
      fireEvent.play(video);
      expect(socialApiMock.updateCinePartyState).toHaveBeenCalledWith('PARTY123', {
        isPlaying: true,
        positionSeconds: 10,
      });

      currentTimeVal = 45;
      fireEvent.seeked(video);
      expect(socialApiMock.updateCinePartyState).toHaveBeenCalledWith('PARTY123', {
        positionSeconds: 45,
      });

      pausedVal = true;
      fireEvent.pause(video);
      expect(socialApiMock.updateCinePartyState).toHaveBeenCalledWith('PARTY123', {
        isPlaying: false,
        positionSeconds: 45,
      });

      // Polling a cada 2.5s aplica estado remoto (drift > 2.5s, play e toast de reação)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500);
      });

      expect(socialApiMock.getCinePartyState).toHaveBeenCalledWith('PARTY123');
      expect(currentTimeVal).toBe(120);
      expect(playSpy).toHaveBeenCalled();
      expect(screen.getByTestId('cinestream-player-toast')).toHaveTextContent('CineParty: 🔥');

      // Pausa polling quando document.hidden === true
      const hiddenDescriptor = Object.getOwnPropertyDescriptor(document, 'hidden');
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      const callsBeforeHidden = socialApiMock.getCinePartyState.mock.calls.length;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500);
      });
      expect(socialApiMock.getCinePartyState).toHaveBeenCalledTimes(callsBeforeHidden);

      if (hiddenDescriptor) {
        Object.defineProperty(document, 'hidden', hiddenDescriptor);
      } else {
        Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
