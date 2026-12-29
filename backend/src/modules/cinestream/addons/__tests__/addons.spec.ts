import dns from 'node:dns';
import type { PrismaService } from '../../../../prisma/prisma.service';
import { importAddonSchema } from '../cinestream-addons.dto';
import { AddonCacheService } from '../addon-cache.service';
import { AddonCatalogService } from '../addon-catalog.service';
import { AddonManagerService } from '../addon-manager.service';
import { AddonManifestService } from '../addon-manifest.service';
import { AddonSecurityService } from '../addon-security.service';
import { AddonStreamService } from '../addon-stream.service';
import { AddonSubtitleService } from '../addon-subtitle.service';
import { DefaultAddonsService } from '../default-addons.service';
import { StremioCompatibilityService } from '../stremio-compatibility.service';

describe('CineStream Add-ons Platform', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  describe('AddonSecurityService', () => {
    it('bloqueia URLs HTTP, localhost, IPs privados, metadados de nuvem e DNS rebinding', async () => {
      const security = new AddonSecurityService();

      await expect(
        security.validateExternalUrl('http://example.com/manifest.json'),
      ).rejects.toThrow(/HTTPS/i);

      await expect(
        security.validateExternalUrl('https://localhost/manifest.json'),
      ).rejects.toThrow(/SSRF/i);

      await expect(
        security.validateExternalUrl('https://127.0.0.1/manifest.json'),
      ).rejects.toThrow(/SSRF/i);

      await expect(
        security.validateExternalUrl('https://169.254.169.254/latest/meta-data/'),
      ).rejects.toThrow(/SSRF/i);

      await expect(
        security.validateExternalUrl('https://10.0.0.15/manifest.json'),
      ).rejects.toThrow(/SSRF/i);

      await expect(
        security.validateExternalUrl('https://metadata.google.internal/computeMetadata/v1/'),
      ).rejects.toThrow(/SSRF/i);

      jest
        .spyOn(dns.promises, 'lookup')
        .mockResolvedValue([{ address: '192.168.1.50', family: 4 }] as never);

      await expect(
        security.validateExternalUrl('https://rebind.evil-addon.test/manifest.json'),
      ).rejects.toThrow(/SSRF/i);

      jest
        .spyOn(dns.promises, 'lookup')
        .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as never);

      const valid = await security.validateExternalUrl('https://addon.example.org/manifest.json');
      expect(valid.hostname).toBe('addon.example.org');
    });

    it('cifra e decifra credenciais com AES-256-GCM e mascara tokens em URLs', () => {
      process.env.CINESTREAM_ADDON_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      const security = new AddonSecurityService();

      const secretUrl = 'https://addon.example.org/u/secret-token-123/manifest.json?apikey=abc999';
      const encrypted = security.encryptSecret(secretUrl);

      expect(encrypted.startsWith('aes256:')).toBe(true);
      expect(encrypted).not.toContain('secret-token-123');
      expect(security.decryptSecret(encrypted)).toBe(secretUrl);

      const masked = security.maskUrl(secretUrl);
      expect(masked).not.toContain('secret-token-123');
      expect(masked).not.toContain('abc999');
    });

    it('restringe operações administrativas apenas aos IDs autorizados', () => {
      const security = new AddonSecurityService();
      delete process.env.CINESTREAM_ADMIN_USER_IDS;
      expect(() => security.assertAdmin('user-1', 'clerk-1')).toThrow(/administrativa/i);

      process.env.CINESTREAM_ADMIN_USER_IDS = 'admin-uuid,clerk_admin';
      expect(() => security.assertAdmin('other-user', 'clerk_other')).toThrow(/administrativo/i);
      expect(() => security.assertAdmin('admin-uuid', null)).not.toThrow();
      expect(() => security.assertAdmin(null, 'clerk_admin')).not.toThrow();
    });
  });

  describe('StremioCompatibilityService & Classificação Rigorosa', () => {
    it('valida manifesto Stremio, constrói URLs com extra e respeita idPrefixes e recursos', () => {
      const stremio = new StremioCompatibilityService();
      const manifest = stremio.validateManifest({
        id: 'org.flickystream.addon',
        version: '1.1.25',
        name: 'Flix-Streams',
        types: ['movie', 'series'],
        resources: [
          'stream',
          { name: 'subtitles', types: ['movie', 'series'], idPrefixes: ['tt'] },
        ],
        catalogs: [
          {
            type: 'movie',
            id: 'top',
            name: 'Top',
            extra: [{ name: 'search', isRequired: false }],
          },
        ],
        idPrefixes: ['tt', 'tmdb'],
      });

      expect(stremio.supportsResource(manifest, 'stream', 'movie', 'tt0137523')).toBe(true);
      expect(stremio.supportsResource(manifest, 'subtitles', 'movie', 'tt0137523')).toBe(true);
      expect(stremio.supportsResource(manifest, 'subtitles', 'movie', 'tmdb:550')).toBe(false);
      expect(stremio.supportsResource(manifest, 'meta', 'movie', 'tt0137523')).toBe(false);

      expect(
        stremio.buildResourceUrl(
          'https://flixnest.app/flix-streams/manifest.json',
          'catalog',
          'movie',
          'top',
          { search: 'Fight Club' },
        ),
      ).toBe('https://flixnest.app/flix-streams/catalog/movie/top/search=Fight%20Club.json');

      expect(
        stremio.buildResourceUrl(
          'https://flixnest.app/flix-streams/manifest.json',
          'stream',
          'series',
          'tt0944947:1:2',
        ),
      ).toBe('https://flixnest.app/flix-streams/stream/series/tt0944947%3A1%3A2.json');
    });

    it('classifica HLS/MP4/DASH/EXTERNAL_LINK, rejeita torrents e diferencia pt-BR de pt/pt-PT', async () => {
      const stremio = new StremioCompatibilityService();

      const streams = stremio.normalizeStreams('global:test', 'TestAddon', [
        { name: 'Fonte 1', title: '1080p Dublado PT-BR', url: 'https://cdn.example.org/video/master.m3u8' },
        { name: 'Fonte 2', title: '720p Português Portugal', url: 'https://cdn.example.org/video/pt.mp4' },
        { name: 'Fonte 3', title: 'DASH Português genérico', url: 'https://cdn.example.org/video/dash.mpd' },
        {
          name: 'Paywall',
          title: 'Try the paid tier',
          externalUrl: 'https://flixnest.app/flix-streams',
        },
        {
          name: 'BXStreams | 1080p',
          title: '🎬 Clube da Luta\n🇧🇷 Dublado',
          url: 'https://bxteam.cloud/play/sample-stream',
          behaviorHints: { notWebReady: true },
        },
        {
          name: 'FenixFlix 1080p',
          title: 'Clube da Luta\n🇧🇷 Dublado',
          url: 'https://stream.fenixhub.online/ff/r/sample-token',
          behaviorHints: { notWebReady: false },
        },
        { name: 'Torrent P2P', infoHash: '0123456789abcdef0123456789abcdef01234567' },
        { name: 'Magnet', url: 'magnet:?xt=urn:btih:0123456789abcdef' },
      ]);

      expect(streams).toHaveLength(6);
      expect(streams[0]).toMatchObject({
        format: 'HLS',
        quality: '1080p',
        audioTracks: [
          expect.objectContaining({
            code: 'pt-BR',
            confirmedPtBr: true,
            isDubbed: true,
          }),
        ],
      });
      expect(streams[1]).toMatchObject({
        format: 'MP4',
        quality: '720p',
        audioTracks: [
          expect.objectContaining({
            code: 'pt-PT',
            confirmedPtBr: false,
          }),
        ],
      });
      expect(streams[2]).toMatchObject({
        format: 'DASH',
        audioTracks: [
          expect.objectContaining({
            code: 'pt',
            confirmedPtBr: false,
          }),
        ],
      });
      expect(streams[3]).toMatchObject({
        format: 'EXTERNAL_LINK',
        url: 'https://flixnest.app/flix-streams',
      });
      expect(streams[4]).toMatchObject({
        format: 'MP4',
        quality: '1080p',
        audioTracks: [
          expect.objectContaining({
            code: 'pt-BR',
            confirmedPtBr: true,
            isDubbed: true,
          }),
        ],
      });
      expect(streams[5]).toMatchObject({
        format: 'MP4',
        quality: '1080p',
        audioTracks: [
          expect.objectContaining({
            code: 'pt-BR',
            confirmedPtBr: true,
            isDubbed: true,
          }),
        ],
      });

      const subs = stremio.normalizeSubtitles('global:test', 'TestAddon', [
        { id: '1', lang: 'pob', url: 'https://subs.example.org/br.srt' },
        { id: '2', lang: 'pt-PT', url: 'https://subs.example.org/pt.vtt' },
        { id: '3', lang: 'por', url: 'https://subs.example.org/gen.vtt' },
      ]);

      expect(subs[0]).toMatchObject({ code: 'pt-BR', confirmedPtBr: true, format: 'srt' });
      expect(subs[1]).toMatchObject({ code: 'pt-PT', confirmedPtBr: false, format: 'vtt' });
      expect(subs[2]).toMatchObject({ code: 'pt', confirmedPtBr: false, format: 'vtt' });

      const security = new AddonSecurityService();
      const cache = new AddonCacheService();
      const subtitleService = new AddonSubtitleService(stremio, security, cache);
      jest
        .spyOn(security, 'fetchTextSafely')
        .mockResolvedValueOnce(
          '\uFEFF1\r\n0:00:01,500 --> 0:00:04,250\r\n{\\an8}<font color="#fff">Olá mundo &amp; amigos</font>\r\n',
        );

      const vtt = await subtitleService.fetchSubtitleAsVtt('https://subs.example.org/subtitle/123');
      expect(vtt.startsWith('WEBVTT')).toBe(true);
      expect(vtt).toContain('00:00:01.500 --> 00:00:04.250');
      expect(vtt).toContain('Olá mundo & amigos');
      expect(vtt).not.toContain('{\\an8}');
      expect(vtt).not.toContain('<font');
      await expect(
        subtitleService.fetchSubtitleAsVtt('https://127.0.0.1/secret.srt'),
      ).rejects.toThrow(/SSRF/i);

      const streamsLongTitle = stremio.normalizeStreams('global:bx', 'BXStreams', [
        {
          name: 'BXStreams | 1080p',
          title: 'The Pitt S01E01 us Legendado Senju Kawaragi',
          url: 'https://bxteam.cloud/play/ep1',
          behaviorHints: { notWebReady: true },
        },
      ]);
      expect(streamsLongTitle[0].audioTracks).toEqual([]);
    });
  });

  describe('DefaultAddonsService & Isolamento de Falhas', () => {
    it('sincroniza FenixFlix, SubDL e Streailer como add-ons padrão idempotentes sem duplicação e remove legados', async () => {
      delete process.env.CINESTREAM_FENIXFLIX_MANIFEST_URL;
      process.env.CINESTREAM_SUBDL_MANIFEST_URL = 'https://subdl.example.test/fake-token/manifest.json';
      delete process.env.CINESTREAM_STREAILER_MANIFEST_URL;
      delete process.env.CINESTREAM_TMDB_ADDON_MANIFEST_URL;
      delete process.env.CINESTREAM_BXSTREAMS_MANIFEST_URL;

      const store = new Map<string, Record<string, unknown>>();
      const prismaMock = {
        cineStreamAddon: {
          findUnique: jest.fn(async ({ where }: { where: { addonKey: string } }) =>
            store.get(where.addonKey) ?? null,
          ),
          findMany: jest.fn().mockResolvedValue([]),
          upsert: jest.fn(
            async ({
              where,
              create,
              update,
            }: {
              where: { addonKey: string };
              create: Record<string, unknown>;
              update: Record<string, unknown>;
            }) => {
              const prev = store.get(where.addonKey);
              const next = prev
                ? { ...prev, ...update }
                : { id: `id-${where.addonKey}`, ...create };
              store.set(where.addonKey, next);
              return next;
            },
          ),
          deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        userCineStreamAddonPreference: {
          deleteMany: jest.fn(),
        },
      } as unknown as PrismaService;

      const security = new AddonSecurityService();
      const stremio = new StremioCompatibilityService();
      const cache = new AddonCacheService();
      const manifestService = new AddonManifestService(security, cache, stremio);

      jest
        .spyOn(security, 'validateExternalUrl')
        .mockImplementation(async (rawUrl: string) => new URL(rawUrl));
      jest.spyOn(manifestService, 'fetchAndValidateManifest').mockImplementation(async (url: string) => {
        if (url.includes('fenixhub')) {
          if (url.includes('king-cine')) {
          return {
            id: 'com.kingcine',
            version: '1.0.0',
            name: 'King Cine',
            types: ['movie', 'series'],
            resources: ['stream'],
            catalogs: [],
            idPrefixes: ['tt'],
          };
        }
        return {
            id: 'com.fenixflix',
            version: '1.3.2',
            name: 'FenixFlix',
            types: ['movie', 'series'],
            resources: ['stream'],
            catalogs: [],
            idPrefixes: ['tt', 'tmdb'],
          };
        }
        if (url.includes('subdl.example.test')) {
          if (url.includes('king-cine')) {
          return {
            id: 'com.kingcine',
            version: '1.0.0',
            name: 'King Cine',
            types: ['movie', 'series'],
            resources: ['stream'],
            catalogs: [],
            idPrefixes: ['tt'],
          };
        }
        return {
            id: 'subdl.ptbr',
            version: '1.0.0',
            name: 'SubDL',
            types: ['movie', 'series'],
            resources: ['subtitles'],
            catalogs: [],
            idPrefixes: ['tt'],
          };
        }
        if (url.includes('king-cine')) {
          return {
            id: 'com.kingcine',
            version: '1.0.0',
            name: 'King Cine',
            types: ['movie', 'series'],
            resources: ['stream'],
            catalogs: [],
            idPrefixes: ['tt'],
          };
        }
        return {
          id: 'streailer.ptbr',
          version: '1.0.0',
          name: 'Streailer',
          types: ['movie', 'series'],
          resources: ['stream'],
          catalogs: [],
          idPrefixes: ['tt'],
        };
      });

      const defaultAddons = new DefaultAddonsService(prismaMock, manifestService, security, cache);

      const firstRun = await defaultAddons.syncDefaults();
      const secondRun = await defaultAddons.syncDefaults();

      expect(firstRun).toHaveLength(4);
      expect(secondRun).toHaveLength(4);
      expect(store.size).toBe(4);
      expect(store.get('global:com.fenixflix')?.status).toBe('ACTIVE');
      expect(store.get('global:subdl.ptbr')?.status).toBe('ACTIVE');
      expect(store.get('global:streailer.ptbr')?.status).toBe('ACTIVE');
      expect(store.get('global:com.kingcine')?.status).toBe('ACTIVE');
      expect(store.get('global:tmdb-addon')).toBeUndefined();
      expect(store.get('global:com.bxstreams')).toBeUndefined();
      expect((prismaMock.cineStreamAddon.deleteMany as jest.Mock).mock.calls[0]?.[0]).toEqual(
        expect.objectContaining({
          where: expect.objectContaining({
            addonKey: {
              in: expect.arrayContaining(['global:tmdb-addon', 'global:com.bxstreams']),
            },
          }),
        }),
      );
      expect((prismaMock.cineStreamAddon.deleteMany as jest.Mock).mock.calls.length).toBe(2);
      expect(
        (prismaMock.userCineStreamAddonPreference.deleteMany as jest.Mock).mock.calls.length,
      ).toBe(0);
    });

    it('não usa URL SubDL hardcoded quando CINESTREAM_SUBDL_MANIFEST_URL está ausente e preserva linha já configurada', async () => {
      delete process.env.CINESTREAM_SUBDL_MANIFEST_URL;

      const store = new Map<string, Record<string, unknown>>();
      const prismaMock = {
        cineStreamAddon: {
          findUnique: jest.fn(async ({ where }: { where: { addonKey: string } }) =>
            store.get(where.addonKey) ?? null,
          ),
          findMany: jest.fn().mockResolvedValue([]),
          upsert: jest.fn(
            async ({
              where,
              create,
              update,
            }: {
              where: { addonKey: string };
              create: Record<string, unknown>;
              update: Record<string, unknown>;
            }) => {
              const prev = store.get(where.addonKey);
              const next = prev
                ? { ...prev, ...update }
                : { id: `id-${where.addonKey}`, ...create };
              store.set(where.addonKey, next);
              return next;
            },
          ),
          deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        userCineStreamAddonPreference: {
          deleteMany: jest.fn(),
        },
      } as unknown as PrismaService;

      const security = new AddonSecurityService();
      const stremio = new StremioCompatibilityService();
      const cache = new AddonCacheService();
      const manifestService = new AddonManifestService(security, cache, stremio);
      jest
        .spyOn(security, 'validateExternalUrl')
        .mockImplementation(async (rawUrl: string) => new URL(rawUrl));
      jest.spyOn(manifestService, 'fetchAndValidateManifest').mockResolvedValue({
        id: 'com.fenixflix',
        version: '1.0.0',
        name: 'FenixFlix',
        types: ['movie'],
        resources: ['stream'],
        catalogs: [],
      });

      const defaultAddons = new DefaultAddonsService(prismaMock, manifestService, security, cache);
      await defaultAddons.syncDefaults();
      expect(store.get('global:subdl.ptbr')?.status).toBe('PENDING_CONFIGURATION');
      expect(store.get('global:subdl.ptbr')?.manifestUrlEnc).toBeNull();

      // Se já houver URL configurada no banco, preserva sem sobrescrever
      store.set('global:subdl.ptbr', {
        id: 'id-global:subdl.ptbr',
        addonKey: 'global:subdl.ptbr',
        manifestUrlEnc: 'aes256:existing',
        manifestHost: 'subdl.example.test',
        manifestCache: { id: 'subdl.ptbr', version: '1.0.0', name: 'SubDL', types: ['movie'], resources: ['subtitles'], catalogs: [] },
        isBlocked: false,
      });
      await defaultAddons.syncDefaults();
      expect(store.get('global:subdl.ptbr')?.status).toBe('ACTIVE');
      expect(store.get('global:subdl.ptbr')?.manifestUrlEnc).toBe('aes256:existing');
    });

    it('isola falha de um add-on sem derrubar os catálogos ou streams dos demais', async () => {
      const security = new AddonSecurityService();
      const stremio = new StremioCompatibilityService();
      const cache = new AddonCacheService();

      const fakeManager = {
        getActiveAddonsForExecution: jest.fn().mockResolvedValue([
          {
            id: 'addon-ok',
            addonKey: 'global:ok',
            name: 'Addon Saudável',
            protocol: 'STREMIO',
            manifestUrl: 'https://ok.example.org/manifest.json',
            manifest: {
              id: 'org.ok',
              version: '1.0.0',
              name: 'Addon Saudável',
              types: ['movie'],
              resources: ['catalog', 'stream'],
              catalogs: [{ type: 'movie', id: 'top', name: 'Populares' }],
              idPrefixes: ['tt'],
            },
          },
          {
            id: 'addon-fail',
            addonKey: 'global:fail',
            name: 'Addon Offline',
            protocol: 'STREMIO',
            manifestUrl: 'https://fail.example.org/manifest.json',
            manifest: {
              id: 'org.fail',
              version: '1.0.0',
              name: 'Addon Offline',
              types: ['movie'],
              resources: ['catalog', 'stream'],
              catalogs: [{ type: 'movie', id: 'top', name: 'Falha' }],
              idPrefixes: ['tt'],
            },
          },
        ]),
      } as unknown as AddonManagerService;

      const prismaMock = {
        content: {
          findMany: jest.fn().mockResolvedValue([]),
          findUnique: jest.fn().mockResolvedValue({
            id: 42,
            tmdbId: 550,
            imdbId: 'tt0137523',
            type: 'MOVIE',
          }),
        },
      } as unknown as PrismaService;

      jest.spyOn(security, 'fetchJsonSafely').mockImplementation(async (url: string) => {
        if (url.includes('fail.example.org')) {
          throw new Error('Timeout remoto');
        }
        if (url.includes('/catalog/')) {
          if (url.includes('king-cine')) {
          return {
            id: 'com.kingcine',
            version: '1.0.0',
            name: 'King Cine',
            types: ['movie', 'series'],
            resources: ['stream'],
            catalogs: [],
            idPrefixes: ['tt'],
          };
        }
        return {
            metas: [{ id: 'tt0137523', type: 'movie', name: 'Fight Club', releaseInfo: '1999' }],
          };
        }
        if (url.includes('king-cine')) {
          return {
            id: 'com.kingcine',
            version: '1.0.0',
            name: 'King Cine',
            types: ['movie', 'series'],
            resources: ['stream'],
            catalogs: [],
            idPrefixes: ['tt'],
          };
        }
        return {
          streams: [
            {
              name: 'OK',
              title: '1080p Dublado PT-BR',
              url: 'https://cdn.ok.example.org/play.m3u8',
            },
          ],
        };
      });

      const catalogService = new AddonCatalogService(
        prismaMock,
        fakeManager,
        stremio,
        security,
        cache,
      );
      const subtitleService = new AddonSubtitleService(stremio, security, cache);
      const streamService = new AddonStreamService(
        prismaMock,
        fakeManager,
        subtitleService,
        stremio,
        security,
        cache,
      );

      const catResult = await catalogService.getAggregatedCatalogs('user-1', { type: 'ALL' });
      expect(catResult.shelves).toHaveLength(1);
      expect(catResult.shelves[0].items[0].title).toBe('Fight Club');
      expect(catResult.errors).toHaveLength(1);
      expect(catResult.errors[0].addonName).toBe('Addon Offline');

      const streamResult = await streamService.getStreamsForContent(42, 'user-1', {});
      expect(streamResult.playableSources).toHaveLength(1);
      expect(streamResult.playableSources[0].providerName).toBe('Addon Saudável');
      expect(streamResult.hasPtBrAudio).toBe(true);
      expect(streamResult.errors).toHaveLength(1);
      expect(streamResult.errors[0].addonName).toBe('Addon Offline');
    });

    it('aceita URLs longas de manifest.json configuradas (>2000 chars) e diferencia add-on Padrão de customizado', async () => {
      const longConfig = 'cfg=' + 'a'.repeat(2100);
      const longUrl = `https://addon.example.org/${longConfig}/manifest.json`;
      expect(() => importAddonSchema.parse({ manifestUrl: longUrl })).not.toThrow();

      const security = new AddonSecurityService();
      const stremio = new StremioCompatibilityService();
      const cache = new AddonCacheService();

      const fakeManager = {
        getActiveAddonsForExecution: jest.fn().mockResolvedValue([
          {
            id: 'default-ff',
            addonKey: 'global:com.fenixflix',
            name: 'FenixFlix',
            isGlobalDefault: true,
            protocol: 'STREMIO',
            manifestUrl: 'https://ff-default.example.org/manifest.json',
            manifest: {
              id: 'com.fenixflix',
              version: '1.3.2',
              name: 'FenixFlix',
              types: ['movie'],
              resources: ['stream'],
              catalogs: [],
              idPrefixes: ['tt'],
            },
          },
          {
            id: 'user-ff',
            addonKey: 'user:u1:com.fenixflix',
            name: 'FenixFlix',
            isGlobalDefault: false,
            protocol: 'STREMIO',
            manifestUrl: 'https://ff-custom.example.org/manifest.json',
            manifest: {
              id: 'com.fenixflix',
              version: '1.3.2',
              name: 'FenixFlix',
              types: ['movie'],
              resources: ['stream'],
              catalogs: [],
              idPrefixes: ['tt'],
            },
          },
        ]),
      } as unknown as AddonManagerService;

      const prismaMock = {
        content: {
          findUnique: jest.fn().mockResolvedValue({
            id: 42,
            tmdbId: 550,
            imdbId: 'tt0137523',
            type: 'MOVIE',
          }),
        },
      } as unknown as PrismaService;

      jest.spyOn(security, 'fetchJsonSafely').mockResolvedValue({
        streams: [{ name: 'FenixFlix', title: '1080p', url: 'https://cdn.example.org/v.mp4' }],
      });

      const subtitleService = new AddonSubtitleService(stremio, security, cache);
      const streamService = new AddonStreamService(
        prismaMock,
        fakeManager,
        subtitleService,
        stremio,
        security,
        cache,
      );

      const result = await streamService.getStreamsForContent(42, 'user-1', {});
      expect(result.playableSources).toHaveLength(2);
      expect(result.playableSources.map((s) => s.providerName).sort()).toEqual([
        'FenixFlix',
        'FenixFlix (Padrão)',
      ]);
    });

    it('extrai serviços de streaming com logos, filtra catálogo por catalogId/tipo e deduplica erros de timeout', async () => {
      const security = new AddonSecurityService();
      const stremio = new StremioCompatibilityService();
      const cache = new AddonCacheService();

      const fakeManager = {
        getActiveAddonsForExecution: jest.fn().mockResolvedValue([
          {
            id: 'addon-tmdb',
            addonKey: 'global:tmdb-addon',
            name: 'The Movie Database Addon',
            isGlobalDefault: true,
            protocol: 'STREMIO',
            manifestUrl: 'https://tmdb.example.org/manifest.json',
            manifest: {
              id: 'tmdb-addon',
              version: '3.1.7',
              name: 'The Movie Database Addon',
              types: ['movie', 'series'],
              resources: ['catalog', 'meta'],
              catalogs: [
                { type: 'movie', id: 'tmdb.latest', name: 'Últimos Lançamentos' },
                { type: 'series', id: 'tmdb.latest', name: 'Últimos Lançamentos' },
                { type: 'movie', id: 'streaming.nfx', name: 'Netflix' },
                { type: 'series', id: 'streaming.nfx', name: 'Netflix' },
                { type: 'movie', id: 'streaming.amp', name: 'Prime Video' },
              ],
              idPrefixes: ['tmdb'],
            },
          },
          {
            id: 'addon-timeout',
            addonKey: 'user:u1:slow',
            name: 'Addon Lento',
            isGlobalDefault: false,
            protocol: 'STREMIO',
            manifestUrl: 'https://slow.example.org/manifest.json',
            manifest: {
              id: 'org.slow',
              version: '1.0.0',
              name: 'Addon Lento',
              types: ['movie', 'series'],
              resources: ['catalog'],
              catalogs: [
                { type: 'movie', id: 'cat1', name: 'Cat 1' },
                { type: 'series', id: 'cat2', name: 'Cat 2' },
              ],
              idPrefixes: ['tt'],
            },
          },
        ]),
      } as unknown as AddonManagerService;

      const prismaMock = {
        content: {
          findMany: jest.fn().mockResolvedValue([]),
        },
      } as unknown as PrismaService;

      const fetchedUrls: string[] = [];
      jest.spyOn(security, 'fetchJsonSafely').mockImplementation(async (url: string) => {
        fetchedUrls.push(url);
        if (url.includes('slow.example.org')) {
          throw new Error('The operation was aborted due to timeout');
        }
        if (url.includes('/catalog/movie/streaming.nfx.json')) {
          if (url.includes('king-cine')) {
          return {
            id: 'com.kingcine',
            version: '1.0.0',
            name: 'King Cine',
            types: ['movie', 'series'],
            resources: ['stream'],
            catalogs: [],
            idPrefixes: ['tt'],
          };
        }
        return {
            metas: [
              { id: 'tmdb:550', type: 'movie', name: 'Clube da Luta' },
              { id: 'tmdb:1396', type: 'series', name: 'Série Infiltrada' },
            ],
          };
        }
        if (url.includes('/catalog/series/streaming.nfx.json')) {
          if (url.includes('king-cine')) {
          return {
            id: 'com.kingcine',
            version: '1.0.0',
            name: 'King Cine',
            types: ['movie', 'series'],
            resources: ['stream'],
            catalogs: [],
            idPrefixes: ['tt'],
          };
        }
        return {
            metas: [{ id: 'tmdb:1396', type: 'series', name: 'Breaking Bad' }],
          };
        }
        if (url.includes('/catalog/movie/tmdb.latest.json')) {
          if (url.includes('king-cine')) {
          return {
            id: 'com.kingcine',
            version: '1.0.0',
            name: 'King Cine',
            types: ['movie', 'series'],
            resources: ['stream'],
            catalogs: [],
            idPrefixes: ['tt'],
          };
        }
        return {
            metas: [{ id: 'tmdb:600', type: 'movie', name: 'Filme Recente' }],
          };
        }
        if (url.includes('king-cine')) {
          return {
            id: 'com.kingcine',
            version: '1.0.0',
            name: 'King Cine',
            types: ['movie', 'series'],
            resources: ['stream'],
            catalogs: [],
            idPrefixes: ['tt'],
          };
        }
        return {
          metas: [{ id: 'tmdb:700', type: 'series', name: 'Série Recente' }],
        };
      });

      const catalogService = new AddonCatalogService(
        prismaMock,
        fakeManager,
        stremio,
        security,
        cache,
      );

      // Na aba MOVIE: só retorna serviços com filmes, estritamente filmes no catálogo e 1 erro deduplicado
      const movieNfx = await catalogService.getAggregatedCatalogs('user-1', {
        type: 'MOVIE',
        catalogId: 'streaming.nfx',
      });
      expect(movieNfx.streamingServices.map((s) => s.catalogId)).toEqual([
        'streaming.nfx',
        'streaming.amp',
      ]);
      expect(movieNfx.streamingServices[0].logoUrl).toContain('image.tmdb.org');
      expect(movieNfx.shelves).toHaveLength(1);
      expect(movieNfx.shelves[0].items.map((i) => i.title)).toEqual(['Clube da Luta']);
      expect(movieNfx.errors).toEqual([]);

      // Na aba SERIES: Prime Video só tinha movie neste mock, logo não aparece; apenas séries retornam
      const seriesNfx = await catalogService.getAggregatedCatalogs('user-1', {
        type: 'SERIES',
        catalogId: 'streaming.nfx',
      });
      expect(seriesNfx.streamingServices.map((s) => s.catalogId)).toEqual(['streaming.nfx']);
      expect(seriesNfx.shelves).toHaveLength(1);
      expect(seriesNfx.shelves[0].items.map((i) => i.title)).toEqual(['Breaking Bad']);

      // Na consulta padrão: Addon Lento falha nos 2 catálogos mas gera apenas 1 erro amigável
      const homeRes = await catalogService.getAggregatedCatalogs('user-1', { type: 'ALL' });
      expect(homeRes.shelves.map((s) => s.title)).toEqual([
        'Últimos Lançamentos (Filmes) · The Movie Database Addon',
        'Últimos Lançamentos (Séries) · The Movie Database Addon',
      ]);
      expect(homeRes.errors).toHaveLength(1);
      expect(homeRes.errors[0].message).toContain('Tempo limite esgotado');
      expect(fetchedUrls.some((u) => u.includes('streaming.amp'))).toBe(false);
    });

    it('delega add-ons com vínculo de IP (como comet.elfhosted.com) para clientStreamRequests sem consultar no servidor', async () => {
      const security = new AddonSecurityService();
      const stremio = new StremioCompatibilityService();
      const cache = new AddonCacheService();

      const fakeManager = {
        getActiveAddonsForExecution: jest.fn().mockResolvedValue([
          {
            id: 'addon-comet',
            addonKey: 'user:u1:elfhosted.comet',
            name: 'Comet | ElfHosted',
            isGlobalDefault: false,
            protocol: 'STREMIO',
            manifestUrl: 'https://comet.elfhosted.com/cfg123/manifest.json',
            manifest: {
              id: 'elfhosted.comet',
              version: '1.0.0',
              name: 'Comet | ElfHosted',
              types: ['movie'],
              resources: ['stream'],
              catalogs: [],
              idPrefixes: ['tt'],
            },
          },
        ]),
      } as unknown as AddonManagerService;

      const prismaMock = {
        content: {
          findUnique: jest.fn().mockResolvedValue({
            id: 42,
            tmdbId: 550,
            imdbId: 'tt0137523',
            type: 'MOVIE',
          }),
        },
      } as unknown as PrismaService;

      const fetchSpy = jest.spyOn(security, 'fetchJsonSafely');
      const subtitleService = new AddonSubtitleService(stremio, security, cache);
      const streamService = new AddonStreamService(
        prismaMock,
        fakeManager,
        subtitleService,
        stremio,
        security,
        cache,
      );

      const result = await streamService.getStreamsForContent(42, 'user-1', {});
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(result.playableSources).toEqual([]);
      expect(result.clientStreamRequests).toEqual([
        {
          addonId: 'addon-comet',
          addonKey: 'user:u1:elfhosted.comet',
          addonName: 'Comet | ElfHosted',
          requestUrls: ['https://comet.elfhosted.com/cfg123/stream/movie/tt0137523.json'],
        },
      ]);
    });
  });
});
