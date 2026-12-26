import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CineStreamPlayer } from '../CineStreamPlayer';
import { convertSrtToVtt } from '@/lib/cinestream-player-utils';
import { detectPlaybackPlatform, type CinestreamSource } from '@/lib/cinestream-api';
import { buildAndroidDlnaIntentUrl, buildM3uPlaylist } from '@/lib/dlna-cast';

const hlsMockState = vi.hoisted(() => ({
  isSupported: true,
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

    constructor() {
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
    hlsMockState.instance = null;
    dashMockState.tracks = [];
    dashMockState.currentTrack = null;
    dashMockState.player = null;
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
      .mockRejectedValueOnce(new TypeError('Failed to fetch (CORS)'));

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
      expect(fetchMock).toHaveBeenCalledTimes(2);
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

  it('detectPlaybackPlatform retorna Android TV quando ClaquetNativeApp.isTv() é true', () => {
    const win = window as unknown as { ClaquetNativeApp?: { isTv?: () => boolean } };
    const prev = win.ClaquetNativeApp;
    win.ClaquetNativeApp = { isTv: () => true };
    expect(detectPlaybackPlatform()).toBe('Android TV');
    win.ClaquetNativeApp = prev;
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
});
