import type { PrismaService } from '../../prisma/prisma.service';
import { ConfiguredMediaAdapter } from './adapters/configured-media.adapter';
import { OfficialAvailabilityAdapter } from './adapters/official-availability.adapter';
import { CinestreamService } from './cinestream.service';
import type {
  StreamingMediaQuery,
  StreamingProvider,
  StreamingProviderHealth,
  StreamingProviderSearchQuery,
  StreamingProviderSearchResult,
  StreamingSeasonInfo,
  StreamingSource,
} from './contracts/streaming-provider.contract';
import { ProviderManagerService } from './provider-manager.service';

describe('CineStream Extensibility & ProviderManager', () => {
  const originalManifestEnv = process.env.CINESTREAM_MEDIA_MANIFEST_JSON;

  afterEach(() => {
    if (originalManifestEnv === undefined) {
      delete process.env.CINESTREAM_MEDIA_MANIFEST_JSON;
    } else {
      process.env.CINESTREAM_MEDIA_MANIFEST_JSON = originalManifestEnv;
    }
  });

  it('permite registrar dinamicamente um novo provedor sem alterar núcleo nem adaptadores existentes', async () => {
    const prismaMock = {
      content: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue({
          id: 1,
          availability: [
            {
              providerId: 8,
              country: 'BR',
              kind: 'SUBSCRIPTION',
              webUrl: 'https://www.netflix.com/br/title/60000',
              format: 'HD',
              price: null,
              provider: { name: 'Netflix' },
            },
          ],
        }),
      },
      season: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const configuredAdapter = new ConfiguredMediaAdapter();
    const officialAdapter = new OfficialAvailabilityAdapter(prismaMock);
    const manager = new ProviderManagerService([configuredAdapter, officialAdapter]);

    // Registra um novo adaptador externo em tempo de execução sem alterar os anteriores
    const customDynamicProvider: StreamingProvider = {
      id: 'partner-hls-br',
      name: 'Parceiro HLS Brasil',
      kind: 'DIRECT_PLAYBACK',
      priority: 90,
      isConfigured: () => true,
      getConfigStatus: (): StreamingProviderHealth => ({
        id: 'partner-hls-br',
        name: 'Parceiro HLS Brasil',
        kind: 'DIRECT_PLAYBACK',
        priority: 90,
        configured: true,
        formats: ['HLS', 'MP4', 'DASH', 'IFRAME'],
      }),
      searchCatalog: async (_q: StreamingProviderSearchQuery): Promise<StreamingProviderSearchResult> => ({
        providerId: 'partner-hls-br',
        items: [
          {
            tmdbId: 550,
            type: 'MOVIE',
            title: 'Clube da Luta',
            providerId: 'partner-hls-br',
            providerName: 'Parceiro HLS Brasil',
            hasDirectPlayback: true,
            hasPtBrAudio: false,
            hasPtBrSubtitles: true,
            formats: ['HLS'],
          },
        ],
      }),
      getPlaybackSources: async (_q: StreamingMediaQuery): Promise<StreamingSource[]> => [
        {
          providerId: 'partner-hls-br',
          providerName: 'Parceiro HLS Brasil',
          kind: 'DIRECT_PLAYBACK',
          format: 'HLS',
          url: 'https://cdn.example.com/550/master.m3u8',
          quality: '1080p',
          audioTracks: [{ code: 'en', label: 'Inglês (Original)', isDubbed: false, isDefault: true }],
          subtitleTracks: [
            {
              code: 'pt-BR',
              label: 'Português (Brasil)',
              format: 'vtt',
              url: 'https://cdn.example.com/550/pt-br.vtt',
              isDefault: true,
            },
          ],
        },
      ],
      getSeasonsAndEpisodes: async (): Promise<StreamingSeasonInfo[]> => [],
    };

    manager.registerProvider(customDynamicProvider);

    const search = await manager.searchAcrossProviders({ query: 'Clube' });
    expect(search.items).toHaveLength(1);
    expect(search.items[0].providerId).toBe('partner-hls-br');

    const sources = await manager.getAggregatedSources({
      tmdbId: 550,
      type: 'MOVIE',
      country: 'BR',
    });

    // Separação estrita: link oficial da Netflix fica em officialLinks, nunca em directSources
    expect(sources.directSources).toHaveLength(1);
    expect(sources.directSources[0].providerId).toBe('partner-hls-br');
    expect(sources.directSources[0].format).toBe('HLS');
    expect(sources.officialLinks).toHaveLength(1);
    expect(sources.officialLinks[0].kind).toBe('OFFICIAL_LINK');
    expect(sources.officialLinks[0].url).toContain('netflix.com');

    // Confirma legendas PT-BR e informa honestamente ausência de dublagem PT-BR
    expect(sources.hasDirectPlayback).toBe(true);
    expect(sources.hasPtBrSubtitles).toBe(true);
    expect(sources.hasPtBrAudio).toBe(false);
    expect(sources.audioNotice).toMatch(/Áudio dublado em português \(PT-BR\) não confirmado/i);
  });

  it('isola falhas individuais de um provedor e garante fallback para outros adaptadores', async () => {
    const failingProvider: StreamingProvider = {
      id: 'failing-adapter',
      name: 'Provedor Instável',
      kind: 'DIRECT_PLAYBACK',
      priority: 120,
      isConfigured: () => true,
      getConfigStatus: () => ({
        id: 'failing-adapter',
        name: 'Provedor Instável',
        kind: 'DIRECT_PLAYBACK',
        priority: 120,
        configured: true,
        formats: ['MP4'],
      }),
      searchCatalog: async () => {
        throw new Error('Timeout remoto');
      },
      getPlaybackSources: async () => {
        throw new Error('HTTP 503');
      },
      getSeasonsAndEpisodes: async () => {
        throw new Error('Indisponível');
      },
    };

    process.env.CINESTREAM_MEDIA_MANIFEST_JSON = JSON.stringify([
      {
        tmdbId: 27205,
        type: 'MOVIE',
        title: 'A Origem',
        sources: [
          {
            format: 'MP4',
            url: 'https://cdn.example.com/27205/movie.mp4',
            quality: '1080p',
            audioTracks: [
              { code: 'pt-BR', label: 'Português (Brasil)', isDubbed: true, isDefault: true },
            ],
            subtitleTracks: [
              {
                code: 'pt-BR',
                label: 'Português (Brasil)',
                format: 'vtt',
                url: 'https://cdn.example.com/27205/pt-br.vtt',
                isDefault: true,
              },
            ],
          },
        ],
      },
    ]);

    const configuredAdapter = new ConfiguredMediaAdapter();
    const manager = new ProviderManagerService([failingProvider, configuredAdapter]);

    const result = await manager.getAggregatedSources({ tmdbId: 27205, type: 'MOVIE' });

    expect(result.hasDirectPlayback).toBe(true);
    expect(result.hasPtBrAudio).toBe(true);
    expect(result.hasPtBrSubtitles).toBe(true);
    expect(result.directSources).toHaveLength(1);
    expect(result.directSources[0].providerId).toBe('configured-media');
    expect(result.providerErrors).toEqual([
      {
        providerId: 'failing-adapter',
        providerName: 'Provedor Instável',
        message: 'HTTP 503',
      },
    ]);
  });

  it('não fabrica reprodução direta quando apenas Watchmode/TMDB oficial está disponível', async () => {
    const prismaMock = {
      content: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue({
          id: 99,
          availability: [
            {
              providerId: 119,
              country: 'BR',
              kind: 'SUBSCRIPTION',
              webUrl: 'https://www.primevideo.com/detail/xyz',
              format: '4K',
              price: null,
              provider: { name: 'Prime Video' },
            },
          ],
        }),
      },
      season: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const configuredAdapter = new ConfiguredMediaAdapter();
    const officialAdapter = new OfficialAvailabilityAdapter(prismaMock);
    const manager = new ProviderManagerService([configuredAdapter, officialAdapter]);

    expect(configuredAdapter.isConfigured()).toBe(false);

    const sources = await manager.getAggregatedSources({ tmdbId: 12345, type: 'MOVIE' });
    expect(sources.hasDirectPlayback).toBe(false);
    expect(sources.directSources).toHaveLength(0);
    expect(sources.officialLinks).toHaveLength(1);
    expect(sources.officialLinks[0].kind).toBe('OFFICIAL_LINK');
  });

  it('filtra catálogo do CineStream apenas para títulos disponíveis no provedor selecionado e oculta indisponíveis', async () => {
    const sampleRow = {
      id: 101,
      tmdbId: 550,
      type: 'MOVIE',
      originalTitle: 'Fight Club',
      releaseDate: new Date('1999-10-15T00:00:00.000Z'),
      runtimeMinutes: 139,
      posterPath: '/p1.jpg',
      backdropPath: '/b1.jpg',
      tmdbRating: 8.4,
      imdbRating: 8.8,
      brAgeRating: 18,
      brAgeOverride: null,
      tmdbPopularity: 95,
      translations: [{ language: 'pt-BR', title: 'Clube da Luta', overview: 'Sinopse.' }],
      genres: [{ genreId: 18, genre: { id: 18, name: 'Drama' } }],
      _count: { availability: 1 },
    };

    const findManyMock = jest.fn().mockResolvedValue([sampleRow]);
    const prismaMock = {
      content: { findMany: findManyMock },
      genre: { findMany: jest.fn().mockResolvedValue([{ id: 18, name: 'Drama' }]) },
      tasteWeight: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const configuredAdapter = new ConfiguredMediaAdapter();
    const officialAdapter = new OfficialAvailabilityAdapter(prismaMock);
    const manager = new ProviderManagerService([configuredAdapter, officialAdapter]);
    const service = new CinestreamService(prismaMock, manager);

    // 1. Sem provedor direto habilitado, não exibe títulos indisponíveis
    delete process.env.CINESTREAM_MEDIA_MANIFEST_JSON;
    const emptyCatalog = await service.getCatalog(null, { type: 'ALL', limit: 14, onlyPtBrSubtitles: false });
    expect(emptyCatalog.hero).toBeNull();
    expect(emptyCatalog.shelves).toEqual([]);
    expect(emptyCatalog.selectedProviderId).toBeNull();
    expect(findManyMock).not.toHaveBeenCalled();

    // 2. Com provedor LISTED configurado, consulta apenas os tmdbIds desse provedor
    process.env.CINESTREAM_MEDIA_MANIFEST_JSON = JSON.stringify([
      {
        tmdbId: 550,
        type: 'MOVIE',
        title: 'Clube da Luta',
        sources: [
          {
            format: 'MP4',
            url: 'https://cdn.example.com/550.mp4',
            audioTracks: [{ code: 'pt-BR', label: 'Português (Brasil)', isDubbed: true }],
            subtitleTracks: [
              { code: 'pt-BR', label: 'Português (Brasil)', format: 'vtt', url: 'https://cdn.example.com/550.vtt' },
            ],
          },
        ],
      },
    ]);

    const listedCatalog = await service.getCatalog(null, {
      type: 'ALL',
      limit: 14,
      onlyPtBrSubtitles: false,
      providerId: 'configured-media',
    });
    expect(listedCatalog.selectedProviderId).toBe('configured-media');
    expect(listedCatalog.hero?.tmdbId).toBe(550);
    expect(listedCatalog.shelves.length).toBeGreaterThan(0);

    // 3. Com provedor TMDB_ON_DEMAND ativo e selecionado, itens aparecem com hasDirectPlayback: true
    const onDemandProvider: StreamingProvider = {
      id: 'custom-on-demand',
      name: 'On-Demand Custom',
      kind: 'DIRECT_PLAYBACK',
      priority: 50,
      catalogMode: 'TMDB_ON_DEMAND',
      isConfigured: () => true,
      getConfigStatus: () => ({
        id: 'custom-on-demand',
        name: 'On-Demand Custom',
        kind: 'DIRECT_PLAYBACK',
        priority: 50,
        configured: true,
        formats: ['IFRAME'],
      }),
      searchCatalog: async () => ({ providerId: 'custom-on-demand', items: [] }),
      getPlaybackSources: async () => [],
      getSeasonsAndEpisodes: async () => [],
    };
    manager.registerProvider(onDemandProvider);

    const onDemandCatalog = await service.getCatalog(null, {
      type: 'ALL',
      limit: 14,
      onlyPtBrSubtitles: false,
      providerId: 'custom-on-demand',
    });
    expect(onDemandCatalog.selectedProviderId).toBe('custom-on-demand');
    expect(onDemandCatalog.hero?.hasDirectPlayback).toBe(true);
    expect(onDemandCatalog.hero?.hasPtBrAudio).toBe(false);
  });

  it('ordena prateleiras do catálogo TMDB em Tudo, Filmes e Séries com Watchlist, Tendências, Populares e Recomendações', async () => {
    delete process.env.CINESTREAM_MEDIA_MANIFEST_JSON;

    const makeRow = (id: number, type: 'MOVIE' | 'SERIES', title: string) => ({
      id,
      tmdbId: 1000 + id,
      type,
      originalTitle: title,
      releaseDate: new Date('2024-01-01T00:00:00.000Z'),
      runtimeMinutes: 120,
      posterPath: `/p${id}.jpg`,
      backdropPath: `/b${id}.jpg`,
      tmdbRating: 8.2,
      imdbRating: 8.0,
      brAgeRating: 14,
      brAgeOverride: null,
      tmdbPopularity: 90,
      translations: [{ language: 'pt-BR', title, overview: 'Sinopse.' }],
      genres: [],
      _count: { availability: 1 },
    });

    const movieRow = makeRow(1, 'MOVIE', 'Filme Teste');
    const seriesRow = makeRow(2, 'SERIES', 'Série Teste');

    const prismaMock = {
      content: {
        findMany: jest.fn(async (args?: { where?: { type?: string } }) => {
          const t = args?.where?.type;
          if (t === 'MOVIE') return [movieRow];
          if (t === 'SERIES') return [seriesRow];
          return [movieRow, seriesRow];
        }),
      },
      genre: { findMany: jest.fn().mockResolvedValue([]) },
      tasteWeight: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const manager = new ProviderManagerService([
      new ConfiguredMediaAdapter(),
      new OfficialAvailabilityAdapter(prismaMock),
    ]);
    const service = new CinestreamService(prismaMock, manager);

    const allRes = await service.getCatalog('user-1', {
      type: 'ALL',
      source: 'tmdb',
      limit: 14,
      onlyPtBrSubtitles: false,
    });
    expect(allRes.selectedProviderId).toBe('tmdb');
    expect(allRes.shelves.map((s) => `${s.id}:${s.title}`)).toEqual([
      'watchlist:Minha Lista',
      'top10:Top 10 · Tendências Hoje',
      'recent:Lançamentos Recentes',
      'popular-movies:Filmes Populares',
      'popular-series:Séries Aclamadas',
      'action-scifi:Ação e Ficção Científica',
      'recommended:Recomendados para Você',
    ]);
    expect(allRes.shelves[0].subtitle).toBe('Filmes e séries salvos na sua conta Claquet');

    const movieRes = await service.getCatalog('user-1', {
      type: 'MOVIE',
      source: 'tmdb',
      limit: 14,
      onlyPtBrSubtitles: false,
    });
    expect(movieRes.shelves.map((s) => `${s.id}:${s.title}`)).toEqual([
      'watchlist:Minha Lista',
      'top10:Top 10 · Tendências Hoje',
      'recent:Lançamentos Recentes',
      'popular-movies:Filmes Populares',
      'action-scifi:Ação e Ficção Científica',
      'recommended:Recomendados para Você',
    ]);
    expect(movieRes.shelves[0].subtitle).toBe('Filmes salvos na sua conta Claquet');

    const seriesRes = await service.getCatalog('user-1', {
      type: 'SERIES',
      source: 'tmdb',
      limit: 14,
      onlyPtBrSubtitles: false,
    });
    expect(seriesRes.shelves.map((s) => `${s.id}:${s.title}`)).toEqual([
      'watchlist:Minha Lista',
      'top10:Top 10 · Tendências Hoje',
      'recent:Lançamentos Recentes',
      'popular-series:Séries Aclamadas',
      'action-scifi:Ação e Ficção Científica',
      'recommended:Recomendados para Você',
    ]);
    expect(seriesRes.shelves[0].subtitle).toBe('Séries salvas na sua conta Claquet');
  });
});
