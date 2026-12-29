import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TizenAvPlayAdapter,
  buildExternalWebPlayerUrl,
  getAvailableEnginesForPlatform,
  getEngineDisplayLabel,
  getFallbackEngine,
  launchAndroidExternalPlayer,
  launchAndroidNativePlayer,
  resolveEffectiveEngine,
  switchPlayerEngineSeamlessly,
  type PlayerEngine,
  type PlayerSource,
  type PlayerTrack,
  type TizenAvPlayApi,
} from '../index';

describe('player-engine platform selection & fallback', () => {
  it('returns only valid engines per platform', () => {
    expect(getAvailableEnginesForPlatform('android-mobile').map((e) => e.id)).toEqual([
      'exoplayer',
      'libvlc',
      'html5',
      'external',
    ]);
    expect(getAvailableEnginesForPlatform('android-tv').map((e) => e.id)).toEqual([
      'exoplayer',
      'libvlc',
      'html5',
      'external',
    ]);
    expect(getAvailableEnginesForPlatform('tizen').map((e) => e.id)).toEqual([
      'avplay',
      'html5',
    ]);
    expect(getAvailableEnginesForPlatform('webos').map((e) => e.id)).toEqual([
      'html5',
    ]);
    expect(getAvailableEnginesForPlatform('web').map((e) => e.id)).toEqual([
      'html5',
    ]);
  });

  it('resolves effective engine for auto and explicit preferences', () => {
    expect(resolveEffectiveEngine('auto', 'android-tv')).toBe('exoplayer');
    expect(resolveEffectiveEngine(undefined, 'android-mobile')).toBe('exoplayer');
    expect(resolveEffectiveEngine('libvlc', 'android-tv')).toBe('libvlc');
    expect(resolveEffectiveEngine('auto', 'tizen')).toBe('avplay');
    expect(resolveEffectiveEngine('html5', 'tizen')).toBe('html5');
    expect(resolveEffectiveEngine('auto', 'webos')).toBe('html5');
    expect(resolveEffectiveEngine('exoplayer', 'web')).toBe('html5');
    expect(resolveEffectiveEngine('avplay', 'webos')).toBe('html5');
  });

  it('computes fallback chain accurately (exoplayer -> libvlc -> html5, avplay -> html5, html5 -> null)', () => {
    expect(getFallbackEngine('exoplayer', 'android-tv')).toBe('libvlc');
    expect(getFallbackEngine('libvlc', 'android-tv')).toBe('html5');
    expect(getFallbackEngine('html5', 'android-tv')).toBeNull();

    expect(getFallbackEngine('avplay', 'tizen')).toBe('html5');
    expect(getFallbackEngine('html5', 'tizen')).toBeNull();

    expect(getFallbackEngine('html5', 'web')).toBeNull();
  });

  it('returns display labels for all engine ids', () => {
    expect(getEngineDisplayLabel('exoplayer')).toContain('ExoPlayer');
    expect(getEngineDisplayLabel('libvlc')).toContain('libVLC');
    expect(getEngineDisplayLabel('avplay')).toContain('AVPlay');
    expect(getEngineDisplayLabel('html5')).toBe('HTML5');
    expect(getEngineDisplayLabel('external')).toContain('Externo');
  });

  it('builds external web player deep-link URLs', () => {
    const stream = 'https://cdn.example.com/video/master.m3u8?token=abc&x=1';
    expect(buildExternalWebPlayerUrl('vlc', stream)).toBe(`vlc://${stream}`);
    expect(buildExternalWebPlayerUrl('mpv', stream)).toBe(`mpv://${stream}`);
    expect(buildExternalWebPlayerUrl('iina', stream)).toBe(
      `iina://weblink?url=${encodeURIComponent(stream)}`,
    );
    expect(buildExternalWebPlayerUrl('vlc', '   ')).toBe('');
  });
});

describe('switchPlayerEngineSeamlessly', () => {
  it('preserves position, audio/subtitle tracks, and destroys old engine', async () => {
    const oldDestroy = vi.fn();
    const audioTracks: PlayerTrack[] = [
      { id: 'a0', index: 0, label: 'English', language: 'en', active: false },
      { id: 'a1', index: 1, label: 'Português', language: 'pt-BR', active: true },
    ];
    const subTracks: PlayerTrack[] = [
      { id: 's0', index: 0, label: 'Português', language: 'pt-BR', active: true },
    ];

    const oldEngine: PlayerEngine = {
      id: 'avplay',
      label: 'Samsung AVPlay',
      load: vi.fn(),
      play: vi.fn(),
      pause: vi.fn(),
      seekTo: vi.fn(),
      getCurrentPosition: () => 125_400,
      getDuration: () => 3_600_000,
      getAudioTracks: () => audioTracks,
      setAudioTrack: vi.fn(),
      getSubtitleTracks: () => subTracks,
      setSubtitleTrack: vi.fn(),
      destroy: oldDestroy,
    };

    const nextLoad = vi.fn().mockResolvedValue(undefined);
    const nextSetAudio = vi.fn();
    const nextSetSubtitle = vi.fn();
    const nextEngine: PlayerEngine = {
      id: 'html5',
      label: 'HTML5',
      load: nextLoad,
      play: vi.fn(),
      pause: vi.fn(),
      seekTo: vi.fn(),
      getCurrentPosition: () => 125_400,
      getDuration: () => 3_600_000,
      getAudioTracks: () => [
        { id: 'hls-0', index: 0, label: 'English', language: 'en', active: true },
        { id: 'hls-1', index: 1, label: 'Português', language: 'pt-BR', active: false },
      ],
      setAudioTrack: nextSetAudio,
      getSubtitleTracks: () => [
        { id: 'sub-0-pt-BR', index: 0, label: 'Português', language: 'pt-BR', active: false },
      ],
      setSubtitleTrack: nextSetSubtitle,
      destroy: vi.fn(),
    };

    const source: PlayerSource = {
      url: 'https://cdn.example.com/movie.m3u8',
      format: 'HLS',
    };

    const result = await switchPlayerEngineSeamlessly(
      oldEngine,
      () => nextEngine,
      source,
    );

    expect(oldDestroy).toHaveBeenCalledTimes(1);
    expect(nextLoad).toHaveBeenCalledWith(source, 125_400);
    expect(nextSetAudio).toHaveBeenCalledWith('hls-1');
    expect(nextSetSubtitle).toHaveBeenCalledWith('sub-0-pt-BR');
    expect(result.engine).toBe(nextEngine);
    expect(result.restoredPositionMs).toBe(125_400);
  });
});

describe('TizenAvPlayAdapter', () => {
  let mockAvPlay: {
    open: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    prepareAsync: ReturnType<typeof vi.fn>;
    play: ReturnType<typeof vi.fn>;
    pause: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    seekTo: ReturnType<typeof vi.fn>;
    getCurrentTime: ReturnType<typeof vi.fn>;
    getDuration: ReturnType<typeof vi.fn>;
    setDisplayRect: ReturnType<typeof vi.fn>;
    setDisplayMethod: ReturnType<typeof vi.fn>;
    setListener: ReturnType<typeof vi.fn>;
    getTotalTrackInfo: ReturnType<typeof vi.fn>;
    setSelectTrack: ReturnType<typeof vi.fn>;
    setSilentSubtitle: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockAvPlay = {
      open: vi.fn(),
      close: vi.fn(),
      prepareAsync: vi.fn((onSuccess: () => void) => onSuccess()),
      play: vi.fn(),
      pause: vi.fn(),
      stop: vi.fn(),
      seekTo: vi.fn(),
      getCurrentTime: vi.fn(() => 45_000),
      getDuration: vi.fn(() => 600_000),
      setDisplayRect: vi.fn(),
      setDisplayMethod: vi.fn(),
      setListener: vi.fn(),
      getTotalTrackInfo: vi.fn(() => [
        { type: 'AUDIO', index: 0, extra_info: JSON.stringify({ language: 'pt-BR', label: 'Português' }) },
        { type: 'TEXT', index: 1, extra_info: JSON.stringify({ language: 'en', label: 'English' }) },
      ]),
      setSelectTrack: vi.fn(),
      setSilentSubtitle: vi.fn(),
    };

    (window as unknown as { webapis?: { avplay?: TizenAvPlayApi } }).webapis = {
      avplay: mockAvPlay as unknown as TizenAvPlayApi,
    };
  });

  afterEach(() => {
    delete (window as unknown as { webapis?: unknown }).webapis;
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => false,
    });
  });

  it('loads, prepares, seeks, plays, and calls avplay.close() on destroy()', async () => {
    const onReady = vi.fn();
    const adapter = new TizenAvPlayAdapter({ onReady });

    await adapter.load(
      { url: 'https://cdn.example.com/stream.mp4', format: 'MP4' },
      30_000,
    );

    expect(mockAvPlay.open).toHaveBeenCalledWith('https://cdn.example.com/stream.mp4');
    expect(mockAvPlay.setDisplayRect).toHaveBeenCalledWith(0, 0, 1920, 1080);
    expect(mockAvPlay.setDisplayMethod).toHaveBeenCalledWith(
      'PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO',
    );
    expect(mockAvPlay.seekTo).toHaveBeenCalledWith(
      30_000,
      expect.any(Function),
      expect.any(Function),
    );
    expect(mockAvPlay.play).toHaveBeenCalledTimes(1);
    expect(onReady).toHaveBeenCalledWith(600_000);

    adapter.destroy();
    expect(mockAvPlay.stop).toHaveBeenCalled();
    expect(mockAvPlay.close).toHaveBeenCalled();
  });

  it('calls avplay.close() on visibilitychange when document becomes hidden', async () => {
    const adapter = new TizenAvPlayAdapter();
    await adapter.load({ url: 'https://cdn.example.com/stream.mp4' });

    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => true,
    });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(mockAvPlay.stop).toHaveBeenCalled();
    expect(mockAvPlay.close).toHaveBeenCalled();

    // Subsequent destroy should clean up listeners without crashing
    adapter.destroy();
  });
});

describe('android-native-adapter', () => {
  afterEach(() => {
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    delete (window as unknown as { ClaquetNativePlayer?: unknown }).ClaquetNativePlayer;
  });

  it('calls Capacitor.Plugins.ClaquetPlayer.play and normalizes progress result', async () => {
    const playMock = vi.fn().mockResolvedValue({
      positionMs: 92_000,
      durationMs: 1_800_000,
      completed: false,
      engineUsed: 'exoplayer',
      returnedProgress: true,
    });

    (window as unknown as { Capacitor?: unknown }).Capacitor = {
      Plugins: {
        ClaquetPlayer: { play: playMock },
      },
    };

    const res = await launchAndroidNativePlayer({
      url: 'https://cdn.example.com/video.mp4',
      engine: 'exoplayer',
      startPositionMs: 10_000,
    });

    expect(playMock).toHaveBeenCalledTimes(1);
    expect(res).toEqual({
      positionMs: 92_000,
      durationMs: 1_800_000,
      completed: false,
      engineUsed: 'exoplayer',
      returnedProgress: true,
      launched: true,
    });
  });

  it('calls ClaquetNativePlayer.openExternal when Capacitor plugin is absent', async () => {
    const openExternalMock = vi.fn(() =>
      JSON.stringify({
        positionMs: 0,
        durationMs: 0,
        completed: false,
        engineUsed: 'external',
        returnedProgress: false,
      }),
    );

    (window as unknown as { ClaquetNativePlayer?: unknown }).ClaquetNativePlayer = {
      openExternal: openExternalMock,
    };

    const res = await launchAndroidExternalPlayer({
      url: 'https://cdn.example.com/video.mkv',
      title: 'Filme Teste',
    });

    expect(openExternalMock).toHaveBeenCalledTimes(1);
    expect(res.engineUsed).toBe('external');
    expect(res.returnedProgress).toBe(false);
  });
});
