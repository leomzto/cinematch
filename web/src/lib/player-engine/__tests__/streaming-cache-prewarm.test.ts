import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HlsRollingCache,
  TizenAvPlayAdapter,
  clearPrewarmedEpisodes,
  clearSharedHlsRollingCache,
  createRollingCacheHlsConfig,
  getPrewarmedEpisode,
  getSharedHlsRollingCache,
  launchAndroidNativePlayer,
  parseHlsMediaPlaylistSegments,
  prewarmNextEpisode,
  type TizenAvPlayApi,
} from '../index';
import {
  cancelNativePreDownload,
  cancelOfflineDownload,
  clearNativePreDownloadCache,
  deleteOfflineDownload,
  evictNativePreDownload,
  getNativeCacheStats,
  isNativeDownloadPluginAvailable,
  isOfflineDownloadSupported,
  listOfflineDownloads,
  pauseOfflineDownload,
  playOfflineDownload,
  startNativePreDownload,
  startOfflineDownload,
  subscribeOfflineDownloadProgress,
} from '../../native-downloads';

describe('TizenAvPlayAdapter buffering tuning', () => {
  afterEach(() => {
    delete (window as unknown as { webapis?: unknown }).webapis;
  });

  it('configures PLAYER_BUFFER_FOR_PLAY, PLAYER_BUFFER_FOR_RESUME, and PREBUFFER_MODE before prepareAsync', async () => {
    const callOrder: string[] = [];
    const setBufferingParam = vi.fn((opt: string) => {
      callOrder.push(`buffer:${opt}`);
    });
    const setStreamingProperty = vi.fn((prop: string) => {
      callOrder.push(`prop:${prop}`);
    });
    const prepareAsync = vi.fn((onSuccess: () => void) => {
      callOrder.push('prepareAsync');
      onSuccess();
    });

    const mockAvPlay = {
      open: vi.fn(),
      close: vi.fn(),
      prepareAsync,
      play: vi.fn(),
      pause: vi.fn(),
      stop: vi.fn(),
      seekTo: vi.fn(),
      getCurrentTime: vi.fn(() => 0),
      getDuration: vi.fn(() => 300_000),
      setDisplayRect: vi.fn(),
      setDisplayMethod: vi.fn(() => callOrder.push('setDisplayMethod')),
      setListener: vi.fn(),
      getTotalTrackInfo: vi.fn(() => []),
      setBufferingParam,
      setStreamingProperty,
    };

    (window as unknown as { webapis?: { avplay?: TizenAvPlayApi } }).webapis = {
      avplay: mockAvPlay as unknown as TizenAvPlayApi,
    };

    const adapter = new TizenAvPlayAdapter();
    await adapter.load({ url: 'https://cdn.example.com/movie.m3u8' });

    expect(setBufferingParam).toHaveBeenCalledWith(
      'PLAYER_BUFFER_FOR_PLAY',
      'PLAYER_BUFFER_SIZE_IN_SECOND',
      6,
    );
    expect(setBufferingParam).toHaveBeenCalledWith(
      'PLAYER_BUFFER_FOR_RESUME',
      'PLAYER_BUFFER_SIZE_IN_SECOND',
      5,
    );
    expect(setStreamingProperty).toHaveBeenCalledWith('PREBUFFER_MODE', '4000');
    expect(callOrder.indexOf('setDisplayMethod')).toBeLessThan(
      callOrder.indexOf('buffer:PLAYER_BUFFER_FOR_PLAY'),
    );
    expect(callOrder.indexOf('prop:PREBUFFER_MODE')).toBeLessThan(
      callOrder.indexOf('prepareAsync'),
    );

    adapter.destroy();
  });

  it('tolerates setBufferingParam and setStreamingProperty errors on older Tizen models', async () => {
    const mockAvPlay = {
      open: vi.fn(),
      close: vi.fn(),
      prepareAsync: vi.fn((onSuccess: () => void) => onSuccess()),
      play: vi.fn(),
      pause: vi.fn(),
      stop: vi.fn(),
      seekTo: vi.fn(),
      getCurrentTime: vi.fn(() => 0),
      getDuration: vi.fn(() => 180_000),
      setDisplayRect: vi.fn(),
      setDisplayMethod: vi.fn(),
      setListener: vi.fn(),
      getTotalTrackInfo: vi.fn(() => []),
      setBufferingParam: vi.fn(() => {
        throw new Error('Unsupported on Tizen 3.0');
      }),
      setStreamingProperty: vi.fn(() => {
        throw new Error('PREBUFFER_MODE unsupported');
      }),
    };

    (window as unknown as { webapis?: { avplay?: TizenAvPlayApi } }).webapis = {
      avplay: mockAvPlay as unknown as TizenAvPlayApi,
    };

    const adapter = new TizenAvPlayAdapter();
    await expect(
      adapter.load({ url: 'https://cdn.example.com/older-tv.mp4' }),
    ).resolves.toBeUndefined();
    expect(mockAvPlay.play).toHaveBeenCalledTimes(1);

    adapter.destroy();
  });
});

describe('HlsRollingCache & playlist parsing', () => {
  it('evicts oldest entries circularly when byte budget is exceeded and resets on clear()', async () => {
    // 3 KB circular budget
    const cache = new HlsRollingCache({
      maxBytes: 3072,
      enableCacheStorage: false,
    });

    const seg1 = new ArrayBuffer(1024);
    const seg2 = new ArrayBuffer(1024);
    const seg3 = new ArrayBuffer(1024);
    const seg4 = new ArrayBuffer(1536);

    cache.set('https://cdn.example.com/seg1.ts', seg1);
    cache.set('https://cdn.example.com/seg2.ts', seg2);
    cache.set('https://cdn.example.com/seg3.ts', seg3);

    expect(cache.getStats().usedBytes).toBe(3072);
    expect(cache.has('https://cdn.example.com/seg1.ts')).toBe(true);

    // Adding 1536 bytes requires evicting seg1 + seg2 (2048 bytes freed)
    cache.set('https://cdn.example.com/seg4.ts', seg4);

    expect(cache.has('https://cdn.example.com/seg1.ts')).toBe(false);
    expect(cache.has('https://cdn.example.com/seg2.ts')).toBe(false);
    expect(cache.has('https://cdn.example.com/seg3.ts')).toBe(true);
    expect(cache.has('https://cdn.example.com/seg4.ts')).toBe(true);
    expect(cache.getStats().usedBytes).toBe(2560);
    expect(cache.getStats().evictions).toBe(2);

    await cache.clear();
    expect(cache.getStats().entryCount).toBe(0);
    expect(cache.getStats().usedBytes).toBe(0);
    expect(cache.has('https://cdn.example.com/seg3.ts')).toBe(false);
  });

  it('parses relative and absolute segment URLs from HLS media playlists', () => {
    const playlist = [
      '#EXTM3U',
      '#EXT-X-VERSION:3',
      '#EXT-X-TARGETDURATION:6',
      '#EXTINF:6.0,',
      'segments/seg-001.ts',
      '#EXTINF:6.0,',
      '/abs/path/seg-002.ts?token=abc',
      '#EXTINF:6.0,',
      'https://other-cdn.example.com/seg-003.ts',
      '#EXT-X-ENDLIST',
    ].join('\n');

    const segments = parseHlsMediaPlaylistSegments(
      playlist,
      'https://cdn.example.com/hls/1080p/index.m3u8',
    );

    expect(segments).toEqual([
      'https://cdn.example.com/hls/1080p/segments/seg-001.ts',
      'https://cdn.example.com/abs/path/seg-002.ts?token=abc',
      'https://other-cdn.example.com/seg-003.ts',
    ]);
  });

  it('produces optimized lowSpec and standard hls.js configs', () => {
    const lowSpecCfg = createRollingCacheHlsConfig({
      lowSpec: true,
      startPosition: 42,
      isFileProtocol: true,
    });
    expect(lowSpecCfg.enableWorker).toBe(false);
    expect(lowSpecCfg.startPosition).toBe(42);
    expect(lowSpecCfg.maxBufferLength).toBe(30);
    expect(lowSpecCfg.maxMaxBufferLength).toBe(45);
    expect(lowSpecCfg.backBufferLength).toBe(15);
    expect(lowSpecCfg.maxBufferSize).toBe(30 * 1024 * 1024);
    expect(lowSpecCfg.startFragPrefetch).toBe(true);

    const stdCfg = createRollingCacheHlsConfig({
      lowSpec: false,
      isFileProtocol: false,
    });
    expect(stdCfg.enableWorker).toBe(true);
    expect(stdCfg.maxBufferLength).toBe(60);
    expect(stdCfg.maxMaxBufferLength).toBe(90);
    expect(stdCfg.maxBufferSize).toBe(75 * 1024 * 1024);
  });
});

describe('next-episode-prewarmer', () => {
  beforeEach(async () => {
    clearPrewarmedEpisodes();
    await clearSharedHlsRollingCache();
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
  });

  afterEach(async () => {
    clearPrewarmedEpisodes();
    await clearSharedHlsRollingCache();
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    vi.restoreAllMocks();
  });

  it('deduplicates concurrent and repeated prewarm calls by key and returns cached entry', async () => {
    const startPreDownloadMock = vi.fn().mockResolvedValue({
      started: true,
      flavor: 'tv',
    });
    (window as unknown as { Capacitor?: unknown }).Capacitor = {
      Plugins: {
        ClaquetDownload: {
          startPreDownload: startPreDownloadMock,
        },
      },
    };

    const resolveStreams = vi.fn(async () => [
      {
        url: 'https://cdn.example.com/s01e02.mp4',
        format: 'MP4',
        headers: { Authorization: 'Bearer xyz' },
      },
    ]);

    const key = 'tt12345:S1:E2';
    const [first, second] = await Promise.all([
      prewarmNextEpisode({ key, resolveStreams }),
      prewarmNextEpisode({ key, resolveStreams }),
    ]);
    const third = await prewarmNextEpisode({ key, resolveStreams });

    expect(resolveStreams).toHaveBeenCalledTimes(1);
    expect(startPreDownloadMock).toHaveBeenCalledTimes(1);
    expect(startPreDownloadMock).toHaveBeenCalledWith({
      url: 'https://cdn.example.com/s01e02.mp4',
      headers: { Authorization: 'Bearer xyz' },
      maxBytes: 45 * 1024 * 1024,
    });

    expect(first?.strategy).toBe('native-android');
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(getPrewarmedEpisode(key)?.bestStream?.url).toBe(
      'https://cdn.example.com/s01e02.mp4',
    );
  });

  it('resolves master HLS playlist and prefetches first 3 segments into shared rolling cache', async () => {
    const masterPlaylist = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1920x1080',
      '1080p/playlist.m3u8',
    ].join('\n');

    const mediaPlaylist = [
      '#EXTM3U',
      '#EXTINF:6.0,',
      'seg1.ts',
      '#EXTINF:6.0,',
      'seg2.ts',
      '#EXTINF:6.0,',
      'seg3.ts',
      '#EXTINF:6.0,',
      'seg4.ts',
    ].join('\n');

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/master.m3u8')) {
        return new Response(masterPlaylist, { status: 200 });
      }
      if (url.endsWith('/1080p/playlist.m3u8')) {
        return new Response(mediaPlaylist, { status: 200 });
      }
      return new Response(new Uint8Array(2048), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const entry = await prewarmNextEpisode({
      key: 'tt99999:S2:E5',
      resolveStreams: async () => [
        { url: 'https://cdn.example.com/ep5/master.m3u8', format: 'HLS' },
      ],
    });

    expect(entry?.strategy).toBe('hls-rolling-cache');

    const cache = getSharedHlsRollingCache();
    expect(cache.has('https://cdn.example.com/ep5/1080p/seg1.ts')).toBe(true);
    expect(cache.has('https://cdn.example.com/ep5/1080p/seg2.ts')).toBe(true);
    expect(cache.has('https://cdn.example.com/ep5/1080p/seg3.ts')).toBe(true);
    // Only first 3 segments should be pre-fetched
    expect(cache.has('https://cdn.example.com/ep5/1080p/seg4.ts')).toBe(false);
  });
});

describe('android-native-adapter playNative support', () => {
  afterEach(() => {
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
  });

  it('invokes Capacitor.Plugins.ClaquetPlayer.playNative when exposed', async () => {
    const playNativeMock = vi.fn().mockResolvedValue({
      positionMs: 120_000,
      durationMs: 2_400_000,
      completed: false,
      engineUsed: 'exoplayer',
      returnedProgress: true,
    });

    (window as unknown as { Capacitor?: unknown }).Capacitor = {
      Plugins: {
        ClaquetPlayer: {
          playNative: playNativeMock,
        },
      },
    };

    const res = await launchAndroidNativePlayer({
      url: 'https://cdn.example.com/movie.mkv',
      engine: 'exoplayer',
      startPositionMs: 15_000,
    });

    expect(playNativeMock).toHaveBeenCalledTimes(1);
    expect(res.positionMs).toBe(120_000);
    expect(res.durationMs).toBe(2_400_000);
    expect(res.engineUsed).toBe('exoplayer');
    expect(res.returnedProgress).toBe(true);
  });
});

describe('native-downloads graceful fallback', () => {
  afterEach(() => {
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    delete (window as unknown as { ClaquetNativeApp?: unknown }).ClaquetNativeApp;
  });

  it('fails gracefully without throwing when Capacitor ClaquetDownload plugin is absent', async () => {
    expect(isNativeDownloadPluginAvailable()).toBe(false);
    await expect(isOfflineDownloadSupported()).resolves.toBe(false);
    await expect(
      startNativePreDownload({ url: 'https://cdn.example.com/a.mp4' }),
    ).resolves.toEqual({ started: false });
    await expect(cancelNativePreDownload()).resolves.toBeUndefined();
    await expect(
      evictNativePreDownload('https://cdn.example.com/a.mp4'),
    ).resolves.toBeUndefined();
    await expect(clearNativePreDownloadCache()).resolves.toBeUndefined();
    await expect(getNativeCacheStats()).resolves.toEqual({
      usedBytes: 0,
      maxBytes: 0,
      entryCount: 0,
      supported: false,
    });

    const dl = await startOfflineDownload({
      url: 'https://cdn.example.com/a.mp4',
      title: 'Filme Offline',
    });
    expect(dl.status).toBe('failed');
    expect(dl.title).toBe('Filme Offline');

    await expect(pauseOfflineDownload('dl-1')).resolves.toBeUndefined();
    await expect(cancelOfflineDownload('dl-1')).resolves.toBeUndefined();
    await expect(deleteOfflineDownload('dl-1')).resolves.toBeUndefined();
    await expect(listOfflineDownloads()).resolves.toEqual([]);
    await expect(playOfflineDownload('dl-1', 5000)).resolves.toEqual({
      positionMs: 5000,
      durationMs: 0,
      completed: false,
      returnedProgress: false,
    });

    const unsub = subscribeOfflineDownloadProgress(() => {});
    expect(() => unsub()).not.toThrow();
  });

  it('reports offline downloads unsupported on Android TV flavor even when plugin is present', async () => {
    (window as unknown as { Capacitor?: unknown }).Capacitor = {
      getPlatform: () => 'android',
      Plugins: {
        ClaquetDownload: {
          isOfflineDownloadSupported: vi.fn().mockResolvedValue({
            supported: true,
            flavor: 'tv',
          }),
        },
      },
    };
    (window as unknown as { ClaquetNativeApp?: unknown }).ClaquetNativeApp = {
      getFlavor: () => 'tv',
      isTv: () => true,
    };

    expect(isNativeDownloadPluginAvailable()).toBe(true);
    await expect(isOfflineDownloadSupported()).resolves.toBe(false);
  });
});
