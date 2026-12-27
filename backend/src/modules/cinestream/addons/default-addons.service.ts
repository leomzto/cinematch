import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@claquet/database';
import type { StremioManifest } from '@claquet/tv-addon-types';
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
  'global:tmdb-addon',
];

const GLOBAL_DEFAULT_ADDONS: GlobalAddonSeedSpec[] = [
  {
    addonKey: 'global:com.fenixflix',
    manifestId: 'com.fenixflix',
    defaultName: 'FenixFlix',
    defaultDescription:
      'Add-on padrão global compatível com Stremio para streams em Português (4K/1080p/720p/SD, dublado e legendado) do FenixFlix.',
    envVar: 'CINESTREAM_FENIXFLIX_MANIFEST_URL',
    defaultManifestUrl:
      'https://fenixflix.fenixhub.online/qualities=4k,1080p,720p,sd%7Caudio=dublado,legendado%7Ccatalogs=none%7Cfallback=1/manifest.json',
  },
  {
    addonKey: 'global:subdl.ptbr',
    manifestId: 'subdl.ptbr',
    defaultName: 'SubDL',
    defaultDescription:
      'Add-on padrão global compatível com Stremio para legendas em Português (PT-BR) via SubDL.',
    envVar: 'CINESTREAM_SUBDL_MANIFEST_URL',
    defaultManifestUrl:
      'https://subdl.strem.top/c3ViZGxfS2FDbUpVTmRBMElyMjY1TElyZUZRRUh5UG9CSm5LMWJobFdpNEhLOTV1by9CUl9QVC9oaUluY2x1ZGUv/manifest.json',
  },
  {
    addonKey: 'global:streailer.ptbr',
    manifestId: 'streailer.ptbr',
    defaultName: 'Streailer',
    defaultDescription:
      'Add-on padrão global compatível com Stremio para trailers e recaps em Português (PT-BR) via Streailer.',
    envVar: 'CINESTREAM_STREAILER_MANIFEST_URL',
    defaultManifestUrl:
      'https://streailer.elfhosted.com/%7B%22language%22%3A%22pt-BR%22%2C%22playerTarget%22%3A%22internal%22%2C%22externalLink%22%3Afalse%2C%22showRecap%22%3Atrue%2C%22onlyRecaps%22%3Afalse%7D/manifest.json',
  },
  {
    addonKey: 'global:com.kingcine',
    manifestId: 'com.kingcine',
    defaultName: 'King Cine',
    defaultDescription:
      'Add-on padrão global compatível com Stremio para streams de filmes e séries do King Cine.',
    envVar: 'CINESTREAM_KINGCINE_MANIFEST_URL',
    defaultManifestUrl: 'https://king-cine.onrender.com/manifest.json',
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
    try {
      if (typeof this.prisma.cineStreamAddon?.findMany === 'function') {
        const expectedKeys = GLOBAL_DEFAULT_ADDONS.map((spec) => spec.addonKey);
        const existingRows = await this.prisma.cineStreamAddon.findMany({
          where: { addonKey: { in: expectedKeys } },
          select: { addonKey: true },
        });
        if (existingRows.length >= expectedKeys.length) {
          this.syncedOnce = true;
          if (process.env.VERCEL !== '1') {
            void this.syncDefaults().catch((err) => {
              this.logger.warn(
                `Re-sincronização em segundo plano de add-ons padrão ignorada: ${
                  err instanceof Error ? err.message : 'erro desconhecido'
                }`,
              );
            });
          }
          return;
        }
      }
    } catch (err) {
      this.logger.warn(
        `Verificação inicial de add-ons padrão falhou, prosseguindo com sync curto: ${
          err instanceof Error ? err.message : 'erro desconhecido'
        }`,
      );
    }

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const bootCapPromise = new Promise<void>((resolve) => {
      timeoutHandle = setTimeout(() => {
        this.logger.warn('Tempo limite de boot (4s) atingido ao sincronizar add-ons padrão; continuando sem bloquear a API.');
        resolve();
      }, 4000);
      if (typeof timeoutHandle.unref === 'function') {
        timeoutHandle.unref();
      }
    });
    await Promise.race([this.ensureSynced(), bootCapPromise]);
    if (timeoutHandle) clearTimeout(timeoutHandle);
  }

  isSynced(): boolean {
    return this.syncedOnce;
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

  private async syncSingleDefault(
    spec: GlobalAddonSeedSpec,
  ): Promise<{ addonKey: string; status: string }> {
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
          manifestUrlEnc = this.security.encryptSecret(targetUrl);
          manifestHost = parsedUrl.hostname;
          manifest = await this.manifestService.fetchAndValidateManifest(targetUrl, existing?.id);
          if (!existing?.isBlocked) {
            status = 'ACTIVE';
          }
        } catch (err) {
          if (existing?.manifestCache) {
            const cachedManifest = this.manifestService.parseCachedManifest(existing.manifestCache);
            if (cachedManifest) manifest = cachedManifest;
          }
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
      return { addonKey: spec.addonKey, status: upserted.status };
    } catch (err) {
      this.logger.warn(
        `Erro isolado ao sincronizar add-on padrão ${spec.addonKey}: ${
          err instanceof Error ? err.message : 'erro desconhecido'
        }`,
      );
      return { addonKey: spec.addonKey, status: 'UNAVAILABLE' };
    }
  }

  async syncDefaults(): Promise<Array<{ addonKey: string; status: string }>> {
    const settled = await Promise.allSettled(
      GLOBAL_DEFAULT_ADDONS.map((spec) => this.syncSingleDefault(spec)),
    );
    const results: Array<{ addonKey: string; status: string }> = settled.map((item, idx) =>
      item.status === 'fulfilled'
        ? item.value
        : { addonKey: GLOBAL_DEFAULT_ADDONS[idx].addonKey, status: 'UNAVAILABLE' },
    );

    try {
      if (
        typeof this.prisma.cineStreamAddon.findMany === 'function' &&
        typeof this.prisma.userCineStreamAddonPreference?.deleteMany === 'function'
      ) {
        const legacyRows = await this.prisma.cineStreamAddon.findMany({
          where: {
            addonKey: { in: LEGACY_UNCONFIGURED_GLOBAL_ADDON_KEYS },
            isGlobalDefault: true,
            ownerUserId: null,
          },
          select: { id: true },
        });
        if (legacyRows.length > 0) {
          await this.prisma.userCineStreamAddonPreference.deleteMany({
            where: { addonId: { in: legacyRows.map((row) => row.id) } },
          });
        }
      }

      if (typeof this.prisma.cineStreamAddon.deleteMany === 'function') {
        await this.prisma.cineStreamAddon.deleteMany({
          where: {
            addonKey: { in: LEGACY_UNCONFIGURED_GLOBAL_ADDON_KEYS },
            isGlobalDefault: true,
            ownerUserId: null,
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
