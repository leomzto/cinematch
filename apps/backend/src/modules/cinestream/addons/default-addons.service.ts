import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@cinematch/database';
import type { StremioManifest } from '@cinematch/cinestream-addon-types';
import { PrismaService } from '../../../prisma/prisma.service';
import { AddonCacheService } from './addon-cache.service';
import { AddonManifestService } from './addon-manifest.service';
import { AddonSecurityService } from './addon-security.service';

interface GlobalAddonSeedSpec {
  addonKey: string;
  manifestId: string;
  defaultName: string;
  defaultDescription: string;
  envVar: string;
  defaultManifestUrl?: string;
  fallbackLogoUrl?: string;
}

const LEGACY_UNCONFIGURED_GLOBAL_ADDON_KEYS = [
  'global:com.penguplay',
  'global:org.flickystream.addon',
  'global:com.bxstreams',
];

const GLOBAL_DEFAULT_ADDONS: GlobalAddonSeedSpec[] = [
  {
    addonKey: 'global:com.fenixflix',
    manifestId: 'com.fenixflix',
    defaultName: 'FenixFlix',
    defaultDescription:
      'Add-on padrão global compatível com Stremio para catálogos e streams em Português do FenixFlix.',
    envVar: 'CINESTREAM_FENIXFLIX_MANIFEST_URL',
    defaultManifestUrl:
      'https://fenixflix.fenixhub.online/qualities=4k,1080p,720p,sd%7Caudio=dublado%7Ccatalogs=populares_movie,populares_series,recentes_movie,sazonal_movie,recentes_series,episodios_novos%7Cfallback=1/manifest.json',
  },
  {
    addonKey: 'global:tmdb-addon',
    manifestId: 'tmdb-addon',
    defaultName: 'The Movie Database Addon',
    defaultDescription:
      'Add-on padrão global de catálogo TMDB com lançamentos, tendências e catálogos por serviço de streaming (Netflix, Prime Video, Disney+, HBO Max, Apple TV+, Paramount+, Globoplay e Crunchyroll).',
    envVar: 'CINESTREAM_TMDB_ADDON_MANIFEST_URL',
    fallbackLogoUrl: 'https://94c8cb9f702d-tmdb-addon.baby-beamup.club/logo.png',
    defaultManifestUrl:
      'https://94c8cb9f702d-tmdb-addon.baby-beamup.club/N4IgTgDgJgRgsgUygSwIYBUCeEEGcQBcoEA9rgC4JiHlgCuCANCADYkDmJhAZqi7kxAxUAYwDWUMCQg8+AgL7Ny00hSq4xCTIRAglKspTC4AwiQB23ZO0LFDVLDh2qjAWigJedFuT0gKmCwIOgC2JB5g5n7kABZ0ITDmqMgsAEKoUOwIAApkyOTIFjrKEK5g1jG+SnEJSSnpmQgAysgAXsEE-iF8LNE1iclpLHTUBLz8CIog5CGwAIIQyADSWjrcAAwwACwAzLAIABxQIjAAbCKnp7uHZ7tbAKz3AIz36wCcW34QUgBuyB4ASVmMABUGK9GCzBi-wQAFFFrhwgh0P06vxwQw-CxUOZ2HRUFlnORXKkAEp+ChgBCoELIXGEADaIEsAA8-DEYCE-FBzDJmKhyHyQBAQkKRPQ-JwhTSZABdZgiAV8Dj4AgM0D-YrAgB02MoFGi2A6IDCf0hzJpxoAMgK8OQAASkhBBVACfDMXAxEgAdwB5gAEiQQh1aAxFBqwZ0ZrBdbaDUojToBOU8H4ksGdDb9Q6nS63RSvb6A0GQxDwyBNVGdbQEOYUPSE05OqbkOb08b0FS63SbB7C37AxmCKHJowI1qYzXuw3ponOsnW+6LUOQJ3a-Xe-5+8WhyPy5XptXpIamyaSGa05adLkIN5UNQ+z6ByWaGWxxXI4fJ8fG8aF6nmHba9pDvB8tyfHdSzDd8D2jGBtUwakwPIOczwvQCr06ABNJCCwgwcoNHccqxjRD7xPP8qEXS8Vxw8jHyLAjX2g4iv3g7FcXxQlf1Cc9Wxo60cTxAlzU9fCX2HN9WLg2NOJEiikyogDl0EuTuPAxiJL3GDP0palaVxbVWQU5s+LbTCQAAOQQchuBYZA2QY59dykj8kxrGkeyM7hHNnU9-yXIDOms2z7N8sTNJcli3PnDyDPYbUZRMtD+IwldsnKYN7QANRhLgnMg5iiJi-w4q8kUhRQ08W3M9L7xpEg6HMcgAGo8Miwj910srDI5LkeNM9CVJ0f1UgAeXtOBUHC7cmMk6KDz0zzDKSgb-CUwKLIy5Astyjx8o05zOp09yqWWhKKuSgKBOveqwia1r2qOoqutO-SvL6q6NpuzpRomqaZvEqLisWnqEp5SrUJqn6QAAEWQXBzC0NqCrm7TWKW+LtQhr6U02ld4cR5GnsK+aQe6s6sYFSHqrMmGFggIJ7XQbKUcO0n0ZKzGvOp3HqLS40GaZlm2Yi56yde2LKa8qVkuhgWdAAcTYGBpGxbRUa01zQelwzZbW66Fc6ZWSFVxnUA19m0e1in3sM8U6DlumjZAEx6HMEQYkwKQWF6TXgcl0rdYSh2+eUoLXfdz3vZIX2SetsN5RARUKDMB7CBeBi5iyUkBR7P1FdrKlVWmCE-FrVAYCCbOEFzgp6U6cYBHamu657AB1fIYiBWA24bkAm9E2hkBEcgnXYQpzAAMRSIw1jkc0UAn8g+FzakBBnnwqFkCZ5CAA/manifest.json',
  },
];

@Injectable()
export class DefaultAddonsService implements OnModuleInit {
  private readonly logger = new Logger(DefaultAddonsService.name);
  private syncPromise: Promise<void> | null = null;
  private syncedOnce = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly manifestService: AddonManifestService,
    private readonly security: AddonSecurityService,
    private readonly cache: AddonCacheService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    await this.ensureSynced();
  }

  async ensureSynced(): Promise<void> {
    if (this.syncedOnce) return;
    if (!this.syncPromise) {
      this.syncPromise = this.syncDefaults()
        .then(() => {
          this.syncedOnce = true;
        })
        .catch((err) => {
          this.logger.warn(
            `Sincronização inicial de add-ons padrão adiada: ${
              err instanceof Error ? err.message : 'erro desconhecido'
            }`,
          );
        })
        .finally(() => {
          this.syncPromise = null;
        });
    }
    await this.syncPromise;
  }

  private buildPlaceholderManifest(spec: GlobalAddonSeedSpec): StremioManifest {
    return {
      id: spec.manifestId,
      version: '0.0.0',
      name: spec.defaultName,
      description: spec.defaultDescription,
      ...(spec.fallbackLogoUrl ? { logo: spec.fallbackLogoUrl } : {}),
      types: ['movie', 'series'],
      resources: [],
      catalogs: [],
      idPrefixes: ['tt', 'tmdb'],
    };
  }

  async syncDefaults(): Promise<Array<{ addonKey: string; status: string }>> {
    const results: Array<{ addonKey: string; status: string }> = [];

    for (const spec of GLOBAL_DEFAULT_ADDONS) {
      try {
        const existing = await this.prisma.cineStreamAddon.findUnique({
          where: { addonKey: spec.addonKey },
        });

        const targetUrl = process.env[spec.envVar]?.trim() || spec.defaultManifestUrl || '';
        let manifest: StremioManifest = this.buildPlaceholderManifest(spec);
        let manifestUrlEnc: string | null = existing?.manifestUrlEnc ?? null;
        let manifestHost: string | null = existing?.manifestHost ?? null;
        let status: 'ACTIVE' | 'PENDING_CONFIGURATION' | 'UNAVAILABLE' | 'BLOCKED' =
          existing?.isBlocked ? 'BLOCKED' : 'PENDING_CONFIGURATION';
        let lastError: string | null = null;

        if (targetUrl) {
          try {
            const parsedUrl = await this.security.validateExternalUrl(targetUrl);
            manifest = await this.manifestService.fetchAndValidateManifest(targetUrl, existing?.id);
            manifestUrlEnc = this.security.encryptSecret(targetUrl);
            manifestHost = parsedUrl.hostname;
            if (!existing?.isBlocked) {
              status = 'ACTIVE';
            }
          } catch (err) {
            status = existing?.isBlocked ? 'BLOCKED' : 'UNAVAILABLE';
            lastError =
              err instanceof Error ? err.message : `Falha ao validar ${spec.envVar}.`;
          }
        } else if (!existing?.manifestUrlEnc) {
          status = existing?.isBlocked ? 'BLOCKED' : 'PENDING_CONFIGURATION';
          lastError = `Aguardando URL autorizada na variável ${spec.envVar}.`;
        } else {
          const cachedManifest = this.manifestService.parseCachedManifest(existing.manifestCache);
          if (cachedManifest) manifest = cachedManifest;
          status = existing.isBlocked ? 'BLOCKED' : 'ACTIVE';
        }

        const upserted = await this.prisma.cineStreamAddon.upsert({
          where: { addonKey: spec.addonKey },
          create: {
            addonKey: spec.addonKey,
            manifestId: manifest.id,
            name: manifest.name || spec.defaultName,
            version: manifest.version || '0.0.0',
            description: manifest.description ?? spec.defaultDescription,
            logoUrl: manifest.logo ?? spec.fallbackLogoUrl ?? null,
            protocol: 'STREMIO',
            trustLevel: existing?.isBlocked ? 'BLOCKED' : 'GLOBAL_DEFAULT',
            status,
            isGlobalDefault: true,
            isBlocked: existing?.isBlocked ?? false,
            manifestUrlEnc,
            manifestHost,
            manifestCache: manifest as unknown as Prisma.InputJsonValue,
            lastSyncedAt: new Date(),
            lastError,
          },
          update: {
            manifestId: manifest.id,
            name: manifest.name || spec.defaultName,
            version: manifest.version || '0.0.0',
            description: manifest.description ?? spec.defaultDescription,
            logoUrl: manifest.logo ?? spec.fallbackLogoUrl ?? null,
            trustLevel: existing?.isBlocked ? 'BLOCKED' : 'GLOBAL_DEFAULT',
            status,
            isGlobalDefault: true,
            ...(targetUrl ? { manifestUrlEnc, manifestHost } : {}),
            manifestCache: manifest as unknown as Prisma.InputJsonValue,
            lastSyncedAt: new Date(),
            lastError,
          },
        });

        this.cache.invalidateAddon(upserted.id);
        results.push({ addonKey: spec.addonKey, status: upserted.status });
      } catch (err) {
        this.logger.warn(
          `Erro isolado ao sincronizar add-on padrão ${spec.addonKey}: ${
            err instanceof Error ? err.message : 'erro desconhecido'
          }`,
        );
        results.push({ addonKey: spec.addonKey, status: 'UNAVAILABLE' });
      }
    }

    try {
      if (typeof this.prisma.cineStreamAddon.deleteMany === 'function') {
        await this.prisma.cineStreamAddon.deleteMany({
          where: {
            addonKey: { in: LEGACY_UNCONFIGURED_GLOBAL_ADDON_KEYS },
            isGlobalDefault: true,
          },
        });
      }
    } catch (err) {
      this.logger.warn(
        `Limpeza não crítica de placeholders antigos ignorada: ${
          err instanceof Error ? err.message : 'erro desconhecido'
        }`,
      );
    }

    this.syncedOnce = true;
    return results;
  }
}
