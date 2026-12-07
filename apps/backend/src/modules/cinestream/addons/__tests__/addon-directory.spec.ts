import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AddonCacheService } from '../addon-cache.service';
import { AddonDirectoryService } from '../addon-directory.service';
import type { AddonManagerService } from '../addon-manager.service';
import { AddonSecurityService } from '../addon-security.service';

describe('AddonDirectoryService (Loja de Addons / stremio-addons.net)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function createHarness() {
    const security = new AddonSecurityService();
    const cache = new AddonCacheService();
    const addonManager = {
      listUserAddons: jest.fn().mockResolvedValue([]),
      importStremioAddon: jest.fn().mockResolvedValue({
        id: 'installed-1',
        addonKey: 'user:u1:com.example.addon',
        manifestId: 'com.example.addon',
        name: 'Example Addon',
        version: '1.0.0',
        description: 'Streaming add-on',
        logoUrl: null,
        protocol: 'STREMIO',
        trustLevel: 'COMMUNITY',
        status: 'ACTIVE',
        isGlobalDefault: false,
        isBlocked: false,
        blockReason: null,
        enabledForUser: true,
        priority: 100,
        canUninstall: true,
        configurable: false,
        resources: ['stream'],
        types: ['movie'],
        catalogsCount: 0,
        lastError: null,
      }),
    } as unknown as AddonManagerService;

    const service = new AddonDirectoryService(security, cache, addonManager);
    return { service, security, cache, addonManager };
  }

  it('consulta categorias e rising com cache em memória', async () => {
    const { service, security } = createHarness();
    const fetchSpy = jest.spyOn(security, 'fetchJsonSafely').mockImplementation(async (url) => {
      if (url.endsWith('/categories')) {
        return {
          categories: [
            { name: 'movies', slug: 'movies' },
            { name: 'tv shows', slug: 'tv+shows' },
            { name: 'subtitles', slug: 'subtitles' },
            { name: 'music', slug: 'music' },
            { name: 'metadata', slug: 'metadata' },
          ],
        };
      }
      return {
        addons: [
          {
            uuid: 'uuid-1',
            slug: 'bxstreams',
            url: 'https://stremio-addons.net/addons/bxstreams',
            manifestUrl: 'https://bxteam.cloud/manifest.json',
            stars: 17,
            recentStars: 14,
            nsfw: false,
            categories: [{ name: 'movies', slug: 'movies' }],
            manifest: {
              id: 'com.bxstreams',
              name: 'BXStreams',
              version: '1.0.3',
              types: ['movie', 'series'],
              resources: ['stream'],
              catalogs: [],
              description: 'Streams em PT-BR',
            },
          },
          {
            uuid: 'uuid-nsfw',
            slug: 'adult-addon',
            nsfw: true,
            manifest: { id: 'com.nsfw', name: 'NSFW', version: '1.0.0', types: ['movie'] },
          },
        ],
      };
    });

    const cat1 = await service.getCategories();
    const cat2 = await service.getCategories();
    expect(cat1.categories).toHaveLength(3);
    expect(cat2.categories.map((c) => c.slug)).toEqual(['movies', 'tv+shows', 'subtitles']);

    const rising1 = await service.getRising();
    const rising2 = await service.getRising();
    expect(rising1.addons).toHaveLength(1);
    expect(rising1.addons[0].recentStars).toBe(14);
    expect(rising2.addons[0].slug).toBe('bxstreams');

    // 1 chamada para categories + 1 chamada para rising graças ao cache
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('suporta pesquisa, filtro de categoria com slug multi-palavra e paginação', async () => {
    const { service, security } = createHarness();
    const fetchSpy = jest.spyOn(security, 'fetchJsonSafely').mockResolvedValue({
      addons: [
        {
          uuid: 'uuid-muft',
          slug: 'muft',
          manifestUrl: 'https://muft.example.org/manifest.json',
          stars: 25,
          nsfw: false,
          categories: [{ name: 'tv shows', slug: 'tv+shows' }],
          manifest: {
            id: 'community.muft',
            name: 'Muft',
            version: '1.2.0',
            types: ['movie', 'series'],
            resources: ['stream'],
            catalogs: [{ id: 'top', type: 'movie' }],
          },
        },
        {
          uuid: 'uuid-cat-only',
          slug: 'streaming-catalogs',
          manifestUrl: 'https://catalogs.example.org/manifest.json',
          stars: 99,
          nsfw: false,
          categories: [{ name: 'movies', slug: 'movies' }],
          manifest: {
            id: 'community.catalogs',
            name: 'Streaming Catalogs',
            version: '1.0.0',
            types: ['movie'],
            resources: ['catalog', 'meta'],
            catalogs: [{ id: 'netflix', type: 'movie' }],
          },
        },
      ],
      pagination: {
        page: 2,
        limit: 18,
        total: 40,
        totalPages: 3,
        hasNextPage: true,
        hasPreviousPage: true,
        nextCursor: 'cursor-abc',
      },
    });

    const result = await service.listAddons({
      page: 2,
      limit: 18,
      search: 'muft',
      category: 'tv+shows',
      sortBy: 'stars',
      order: 'desc',
      nsfw: 'exclude',
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('category=tv+shows'),
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('search=muft'),
    );
    expect(result.pagination.totalPages).toBe(3);
    expect(result.addons).toHaveLength(1);
    expect(result.addons[0].hasCatalogs).toBe(true);

    const withCatalogs = await service.listAddons({
      page: 1,
      limit: 18,
      sortBy: 'stars',
      order: 'desc',
      nsfw: 'exclude',
      includeCatalogs: true,
    });
    expect(withCatalogs.addons).toHaveLength(2);
    expect(withCatalogs.addons.map((a) => a.slug)).toContain('streaming-catalogs');
  });

  it('sanitiza HTML de descrição/documentação e URLs inseguras nos detalhes do add-on', async () => {
    const { service, security } = createHarness();
    jest.spyOn(security, 'fetchJsonSafely').mockResolvedValue({
      uuid: 'uuid-sec',
      slug: 'safe-addon',
      url: 'javascript:alert(1)',
      manifestUrl: 'http://insecure.example.com/manifest.json',
      configureUrl: 'https://safe.example.com/configure',
      stars: 10,
      nsfw: false,
      categories: [{ name: 'movies', slug: 'movies' }],
      documentation: '<script>alert("xss")</script><b>Guia seguro</b> para usuários.',
      manifest: {
        id: 'com.safe.addon',
        name: 'Safe Addon',
        version: '1.0.0',
        description: '<img src=x onerror=alert(1)>Catálogo limpo',
        logo: 'http://insecure-logo.test/icon.png',
        types: ['movie'],
        resources: ['stream'],
        idPrefixes: ['tt'],
      },
    });

    const { addon } = await service.getAddonDetail('safe-addon');
    expect(addon.manifestUrl).toBeNull();
    expect(addon.directoryUrl).toBeNull();
    expect(addon.logoUrl).toBeNull();
    expect(addon.configureUrl).toBe('https://safe.example.com/configure');
    expect(addon.description).toBe('Catálogo limpo');
    expect(addon.documentation).toBe('Guia seguro para usuários.');
    expect(addon.documentation).not.toContain('<script>');
  });

  it('instala add-on pelo diretório, previne duplicação, exige configuração quando necessário e bloqueia P2P/SSRF', async () => {
    const { service, security, addonManager } = createHarness();

    // 1) Instalação direta bem-sucedida
    jest.spyOn(security, 'fetchJsonSafely').mockResolvedValueOnce({
      uuid: 'u-ok',
      slug: 'example-addon',
      manifestUrl: 'https://addon.example.org/manifest.json',
      stars: 5,
      categories: [{ name: 'http streams', slug: 'http+streams' }],
      manifest: {
        id: 'com.example.addon',
        name: 'Example Addon',
        version: '1.0.0',
        types: ['movie'],
        resources: ['stream'],
      },
    });

    const installed = await service.installFromDirectory('u1', { uuidOrSlug: 'example-addon' });
    expect(installed.addon.manifestId).toBe('com.example.addon');
    expect(addonManager.importStremioAddon).toHaveBeenCalledWith(
      'u1',
      'https://addon.example.org/manifest.json',
    );

    // 2) Prevenção de duplicação quando já instalado
    (addonManager.listUserAddons as jest.Mock).mockResolvedValueOnce([
      { manifestId: 'com.example.addon' },
    ]);
    await expect(
      service.installFromDirectory('u1', { uuidOrSlug: 'example-addon' }),
    ).rejects.toThrow(ConflictException);

    // 3) Requer configuração prévia (sem URL customizada falha explicando o motivo)
    jest.spyOn(security, 'fetchJsonSafely').mockResolvedValueOnce({
      uuid: 'u-cfg',
      slug: 'cfg-addon',
      manifestUrl: 'https://cfg.example.org/manifest.json',
      configureUrl: 'https://cfg.example.org/configure',
      categories: [{ name: 'http streams', slug: 'http+streams' }],
      manifest: {
        id: 'com.cfg.addon',
        name: 'Config Addon',
        version: '1.0.0',
        types: ['movie'],
        behaviorHints: { configurationRequired: true },
      },
    });
    await expect(
      service.installFromDirectory('u1', { uuidOrSlug: 'cfg-addon' }),
    ).rejects.toThrow(BadRequestException);

    // Aceita quando usuário envia manifestUrl gerada pelo configurador
    await service.installFromDirectory('u1', {
      uuidOrSlug: 'cfg-addon',
      manifestUrl: 'https://cfg.example.org/user-token/manifest.json',
    });
    expect(addonManager.importStremioAddon).toHaveBeenCalledWith(
      'u1',
      'https://cfg.example.org/user-token/manifest.json',
    );

    // 4) Bloqueio de P2P exclusivo
    jest.spyOn(security, 'fetchJsonSafely').mockResolvedValueOnce({
      uuid: 'u-p2p',
      slug: 'p2p-addon',
      manifestUrl: 'https://p2p.example.org/manifest.json',
      categories: [{ name: 'torrents', slug: 'torrents' }],
      manifest: {
        id: 'com.p2p.addon',
        name: 'TorrentOnly',
        version: '1.0.0',
        types: ['movie'],
        behaviorHints: { p2p: true },
      },
    });
    await expect(
      service.installFromDirectory('u1', { uuidOrSlug: 'p2p-addon' }),
    ).rejects.toThrow(/P2P|BitTorrent/i);

    // 5) Propagação de erro SSRF/manifesto inválido do importStremioAddon
    (addonManager.importStremioAddon as jest.Mock).mockRejectedValueOnce(
      new BadRequestException('Destino local ou privado não permitido (SSRF).'),
    );
    await expect(
      service.installFromDirectory('u1', {
        uuidOrSlug: 'cfg-addon',
        manifestUrl: 'https://127.0.0.1/manifest.json',
      }),
    ).rejects.toThrow(/SSRF/i);
  });

  it('trata indisponibilidade da API externa, 404 e rate limit sem quebrar fluxo por URL', async () => {
    const { service, security } = createHarness();

    jest
      .spyOn(security, 'fetchJsonSafely')
      .mockRejectedValueOnce(new BadRequestException('Add-on respondeu HTTP 404.'));
    await expect(service.getAddonDetail('inexistente')).rejects.toThrow(NotFoundException);

    jest.spyOn(security, 'fetchJsonSafely').mockRejectedValueOnce(new Error('Network timeout'));
    await expect(service.getCategories()).rejects.toThrow(ServiceUnavailableException);
  });
});
