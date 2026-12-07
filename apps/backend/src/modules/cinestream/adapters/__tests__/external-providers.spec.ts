import { ProviderManagerService } from '../../provider-manager.service';
import { PomfyAdapter } from '../pomfy.adapter';
import { StreamBetterAdapter } from '../streambetter.adapter';
import { VidoraAdapter } from '../vidora.adapter';

describe('CineStream External Providers (Vidora, Pomfy, StreamBetter)', () => {
  const envBackup = { ...process.env };
  const originalFetch = global.fetch;

  afterEach(() => {
    process.env = { ...envBackup };
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('mantém todos os três adaptadores desabilitados por padrão (opt-in seguro)', async () => {
    delete process.env.CINESTREAM_VIDORA_ENABLED;
    delete process.env.CINESTREAM_POMFY_ENABLED;
    delete process.env.CINESTREAM_POMFY_ALLOW_UNVERIFIED;
    delete process.env.CINESTREAM_STREAMBETTER_ENABLED;
    delete process.env.CINESTREAM_STREAMBETTER_API_KEY;
    delete process.env.CINESTREAM_STREAMBETTER_EMBED_KEY;

    const vidora = new VidoraAdapter();
    const pomfy = new PomfyAdapter();
    const streambetter = new StreamBetterAdapter();

    expect(vidora.isConfigured()).toBe(false);
    expect(pomfy.isConfigured()).toBe(false);
    expect(streambetter.isConfigured()).toBe(false);

    expect(await vidora.getPlaybackSources({ tmdbId: 550, type: 'MOVIE' })).toEqual([]);
    expect(await pomfy.getPlaybackSources({ tmdbId: 550, type: 'MOVIE' })).toEqual([]);
    expect(await streambetter.getPlaybackSources({ tmdbId: 550, type: 'MOVIE' })).toEqual([]);
  });

  it('gera URLs IFRAME corretas para filme e série no Vidora sem inventar idiomas', async () => {
    process.env.CINESTREAM_VIDORA_ENABLED = 'true';
    const vidora = new VidoraAdapter();

    expect(vidora.isConfigured()).toBe(true);

    const movieSources = await vidora.getPlaybackSources({ tmdbId: 550, type: 'MOVIE' });
    expect(movieSources).toHaveLength(1);
    expect(movieSources[0]).toMatchObject({
      providerId: 'vidora',
      format: 'IFRAME',
      url: 'https://vidora.ac/movie/550?autoplay=false&title=true&poster=true',
      audioTracks: [],
      subtitleTracks: [],
    });

    const seriesSources = await vidora.getPlaybackSources({
      tmdbId: 1396,
      type: 'SERIES',
      seasonNumber: 2,
      episodeNumber: 5,
    });
    expect(seriesSources).toHaveLength(1);
    expect(seriesSources[0]).toMatchObject({
      providerId: 'vidora',
      format: 'IFRAME',
      url: 'https://vidora.ac/tv/1396/2/5?autoplay=false&title=true&poster=true',
      audioTracks: [],
      subtitleTracks: [],
    });
  });

  it('mantém Pomfy desabilitado mesmo com CINESTREAM_POMFY_ENABLED=true sem flag de risco', async () => {
    process.env.CINESTREAM_POMFY_ENABLED = 'true';
    delete process.env.CINESTREAM_POMFY_ALLOW_UNVERIFIED;

    const pomfy = new PomfyAdapter();
    expect(pomfy.isConfigured()).toBe(false);
    expect(pomfy.getConfigStatus().reason).toMatch(/Supabase 522/i);

    process.env.CINESTREAM_POMFY_ALLOW_UNVERIFIED = 'true';
    expect(pomfy.isConfigured()).toBe(true);

    const seriesSources = await pomfy.getPlaybackSources({
      tmdbId: 1396,
      type: 'SERIES',
      seasonNumber: 2,
      episodeNumber: 5,
    });
    expect(seriesSources[0]?.url).toBe('https://api.pomfy.stream/serie/1396/2/5');
    expect(seriesSources[0]?.audioTracks).toEqual([]);
    expect(seriesSources[0]?.subtitleTracks).toEqual([]);
  });

  it('usa apenas URLs canônicas no StreamBetter (sem contorno 451) e isola falhas HTTP', async () => {
    process.env.CINESTREAM_STREAMBETTER_ENABLED = 'true';

    global.fetch = jest.fn().mockImplementation(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('/api/titles?tmdb_id=550')) {
        return new Response(JSON.stringify({ success: true, exists: true }), { status: 200 });
      }
      return new Response('Unavailable', { status: 451 });
    }) as typeof fetch;

    const streambetter = new StreamBetterAdapter();
    const sources = await streambetter.getPlaybackSources({ tmdbId: 550, type: 'MOVIE' });

    expect(sources).toHaveLength(1);
    expect(sources[0].format).toBe('IFRAME');
    expect(sources[0].url).toBe('https://streambetter.me/filme/550');
    expect(sources[0].url).not.toContain('/v/');
    expect(sources[0].url).not.toContain('/550/');
    expect(sources[0].audioTracks).toEqual([]);
    expect(sources[0].subtitleTracks).toEqual([]);

    // Erro 500/451/timeout nunca derruba o ProviderManagerService
    global.fetch = jest.fn().mockRejectedValue(new Error('Network timeout')) as typeof fetch;
    const vidora = new VidoraAdapter();
    process.env.CINESTREAM_VIDORA_ENABLED = 'true';
    const manager = new ProviderManagerService([streambetter, vidora]);

    const aggregated = await manager.getAggregatedSources({ tmdbId: 550, type: 'MOVIE' });
    expect(aggregated.hasDirectPlayback).toBe(true);
    expect(aggregated.directSources.some((s) => s.providerId === 'vidora')).toBe(true);
    expect(aggregated.directSources.some((s) => s.providerId === 'streambetter')).toBe(false);
  });
});
