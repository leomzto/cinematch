import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import type { Prisma } from '@claquet/database';
import type {
  CineStreamNativeAddonHandler,
  StremioManifest,
} from '@claquet/tv-addon-types';
import { PrismaService } from '../../../prisma/prisma.service';
import { AddonCacheService } from './addon-cache.service';
import { AddonConfigurationService } from './addon-configuration.service';
import { AddonManifestService } from './addon-manifest.service';
import { AddonSecurityService } from './addon-security.service';
import { AddonStreamService } from './addon-stream.service';
import { DefaultAddonsService } from './default-addons.service';

export interface CineStreamAddonViewDto {
  id: string;
  addonKey: string;
  manifestId: string;
  name: string;
  version: string;
  description: string | null;
  logoUrl: string | null;
  protocol: 'STREMIO' | 'CINESTREAM_NATIVE';
  trustLevel: string;
  status: string;
  isGlobalDefault: boolean;
  isBlocked: boolean;
  blockReason: string | null;
  enabledForUser: boolean;
  priority: number;
  canUninstall: boolean;
  configurable: boolean;
  resources: string[];
  types: string[];
  catalogsCount: number;
  lastError: string | null;
}

export interface ResolvedActiveAddon {
  id: string;
  addonKey: string;
  name: string;
  isGlobalDefault: boolean;
  protocol: 'STREMIO' | 'CINESTREAM_NATIVE';
  manifestUrl: string | null;
  manifest: StremioManifest;
  nativeHandler?: CineStreamNativeAddonHandler;
  priority: number;
}

@Injectable()
export class AddonManagerService {
  private readonly nativeHandlers = new Map<string, CineStreamNativeAddonHandler>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly defaultAddons: DefaultAddonsService,
    private readonly manifestService: AddonManifestService,
    private readonly configService: AddonConfigurationService,
    private readonly security: AddonSecurityService,
    private readonly cache: AddonCacheService,
    @Optional()
    @Inject(forwardRef(() => AddonStreamService))
    private readonly addonStreams?: AddonStreamService,
  ) {}

  registerNativeAddon(handler: CineStreamNativeAddonHandler): void {
    this.nativeHandlers.set(handler.manifest.id, handler);
  }

  private extractResourceNames(manifest: StremioManifest | null): string[] {
    if (!manifest || !Array.isArray(manifest.resources)) return [];
    return manifest.resources
      .map((r) => (typeof r === 'string' ? r : r?.name))
      .filter((name): name is string => Boolean(name));
  }

  private toViewDto(
    row: {
      id: string;
      addonKey: string;
      manifestId: string;
      name: string;
      version: string;
      description: string | null;
      logoUrl: string | null;
      protocol: 'STREMIO' | 'CINESTREAM_NATIVE';
      trustLevel: string;
      status: string;
      isGlobalDefault: boolean;
      isBlocked: boolean;
      blockReason: string | null;
      ownerUserId: string | null;
      manifestCache: unknown;
      lastError: string | null;
    },
    pref: { enabled: boolean; priority: number } | undefined,
    userId: string | null,
  ): CineStreamAddonViewDto {
    const manifest = this.manifestService.parseCachedManifest(row.manifestCache);
    const enabledForUser = !row.isBlocked && (pref ? pref.enabled : true);

    return {
      id: row.id,
      addonKey: row.addonKey,
      manifestId: row.manifestId,
      name: row.name,
      version: row.version,
      description: row.description,
      logoUrl: row.logoUrl,
      protocol: row.protocol,
      trustLevel: row.trustLevel,
      status: row.status,
      isGlobalDefault: row.isGlobalDefault,
      isBlocked: row.isBlocked,
      blockReason: row.blockReason,
      enabledForUser,
      priority: pref?.priority ?? (row.isGlobalDefault ? 200 : 100),
      canUninstall: Boolean(userId && !row.isGlobalDefault && row.ownerUserId === userId),
      configurable: Boolean(manifest?.behaviorHints?.configurable),
      resources: this.extractResourceNames(manifest),
      types: manifest?.types ?? [],
      catalogsCount: manifest?.catalogs?.length ?? 0,
      lastError: row.lastError,
    };
  }

  async listUserAddons(userId: string | null): Promise<CineStreamAddonViewDto[]> {
    if (!this.defaultAddons.isSynced()) {
      await this.defaultAddons.ensureSynced();
    }

    const [rows, prefsMap] = await Promise.all([
      this.prisma.cineStreamAddon.findMany({
        where: userId
          ? {
              OR: [{ isGlobalDefault: true }, { ownerUserId: userId }],
            }
          : { isGlobalDefault: true },
        orderBy: [{ isGlobalDefault: 'desc' }, { createdAt: 'asc' }],
      }),
      this.configService.getUserPreferencesMap(userId),
    ]);

    return rows.map((row) => this.toViewDto(row, prefsMap.get(row.id), userId));
  }

  async getActiveAddonsForExecution(userId: string | null): Promise<ResolvedActiveAddon[]> {
    if (!this.defaultAddons.isSynced()) {
      await this.defaultAddons.ensureSynced();
    }

    const [rows, prefsMap] = await Promise.all([
      this.prisma.cineStreamAddon.findMany({
        where: {
          isBlocked: false,
          status: 'ACTIVE',
          ...(userId
            ? { OR: [{ isGlobalDefault: true }, { ownerUserId: userId }] }
            : { isGlobalDefault: true }),
        },
      }),
      this.configService.getUserPreferencesMap(userId),
    ]);

    const resolved: ResolvedActiveAddon[] = [];
    for (const row of rows) {
      const pref = prefsMap.get(row.id);
      if (pref && !pref.enabled) continue;

      const manifest = this.manifestService.parseCachedManifest(row.manifestCache);
      if (!manifest) continue;

      let manifestUrl: string | null = null;
      if (row.manifestUrlEnc) {
        try {
          manifestUrl = this.security.decryptSecret(row.manifestUrlEnc);
        } catch {
          continue;
        }
      }

      if (row.protocol === 'STREMIO' && !manifestUrl) continue;

      resolved.push({
        id: row.id,
        addonKey: row.addonKey,
        name: row.name,
        isGlobalDefault: row.isGlobalDefault,
        protocol: row.protocol,
        manifestUrl,
        manifest,
        nativeHandler:
          row.protocol === 'CINESTREAM_NATIVE'
            ? this.nativeHandlers.get(row.manifestId)
            : undefined,
        priority: pref?.priority ?? (row.isGlobalDefault ? 200 : 100),
      });
    }

    return resolved.sort((a, b) => b.priority - a.priority);
  }

  async importStremioAddon(userId: string, manifestUrl: string): Promise<CineStreamAddonViewDto> {
    this.security.enforceRateLimit(userId, 'import');

    const normalizedUrl = manifestUrl.trim();
    const parsedUrl = await this.security.validateExternalUrl(normalizedUrl);
    if (!parsedUrl.pathname.toLowerCase().endsWith('/manifest.json')) {
      throw new BadRequestException('A URL informada deve terminar em /manifest.json.');
    }

    const manifest = await this.manifestService.fetchAndValidateManifest(normalizedUrl);
    const addonKey = `user:${userId}:${manifest.id}`;
    const manifestUrlEnc = this.security.encryptSecret(normalizedUrl);

    const existing = await this.prisma.cineStreamAddon.findUnique({ where: { addonKey } });
    if (existing?.isBlocked) {
      throw new ForbiddenException('Este add-on foi bloqueado pela administração.');
    }

    let safeLogoUrl: string | null = null;
    if (typeof manifest.logo === 'string' && manifest.logo.trim()) {
      try {
        const parsedLogo = new URL(manifest.logo.trim());
        if (parsedLogo.protocol === 'https:') {
          safeLogoUrl = parsedLogo.toString();
        }
      } catch {
        safeLogoUrl = null;
      }
    }

    const saved = await this.prisma.cineStreamAddon.upsert({
      where: { addonKey },
      create: {
        addonKey,
        manifestId: manifest.id,
        name: manifest.name,
        version: manifest.version,
        description: manifest.description ?? null,
        logoUrl: safeLogoUrl,
        protocol: 'STREMIO',
        trustLevel: 'COMMUNITY',
        status: 'ACTIVE',
        isGlobalDefault: false,
        ownerUserId: userId,
        manifestUrlEnc,
        manifestHost: parsedUrl.hostname,
        manifestCache: manifest as unknown as Prisma.InputJsonValue,
        lastSyncedAt: new Date(),
        lastError: null,
      },
      update: {
        name: manifest.name,
        version: manifest.version,
        description: manifest.description ?? null,
        logoUrl: safeLogoUrl,
        status: 'ACTIVE',
        manifestUrlEnc,
        manifestHost: parsedUrl.hostname,
        manifestCache: manifest as unknown as Prisma.InputJsonValue,
        lastSyncedAt: new Date(),
        lastError: null,
      },
    });

    const pref = await this.configService.upsertUserPreference(userId, saved.id, { enabled: true });
    this.cache.invalidateAddon(saved.id);
    this.addonStreams?.invalidateUserCache(userId);
    return this.toViewDto(saved, { enabled: pref.enabled, priority: pref.priority }, userId);
  }

  async updateUserAddonPreference(
    userId: string,
    addonId: string,
    input: { enabled?: boolean; priority?: number; config?: Record<string, string> },
  ): Promise<CineStreamAddonViewDto> {
    this.security.enforceRateLimit(userId, 'pref');

    const addon = await this.prisma.cineStreamAddon.findUnique({ where: { id: addonId } });
    if (!addon || (!addon.isGlobalDefault && addon.ownerUserId !== userId)) {
      throw new NotFoundException('Add-on não encontrado.');
    }

    const pref = await this.configService.upsertUserPreference(userId, addon.id, input);
    this.addonStreams?.invalidateUserCache(userId);
    return this.toViewDto(addon, { enabled: pref.enabled, priority: pref.priority }, userId);
  }

  async removeUserAddon(userId: string, addonId: string): Promise<{ removed: true }> {
    this.security.enforceRateLimit(userId, 'delete');

    const addon = await this.prisma.cineStreamAddon.findUnique({ where: { id: addonId } });
    if (!addon || addon.ownerUserId !== userId || addon.isGlobalDefault) {
      throw new ForbiddenException('Apenas add-ons instalados por você podem ser removidos.');
    }

    await this.prisma.cineStreamAddon.delete({ where: { id: addon.id } });
    this.cache.invalidateAddon(addon.id);
    this.addonStreams?.invalidateUserCache(userId);
    return { removed: true };
  }

  async adminSetBlocked(
    adminUserId: string,
    clerkUserId: string | undefined,
    addonId: string,
    blocked: boolean,
    reason?: string,
  ) {
    this.security.assertAdmin(adminUserId, clerkUserId);
    const addon = await this.prisma.cineStreamAddon.findUnique({ where: { id: addonId } });
    if (!addon) {
      throw new NotFoundException('Add-on não encontrado.');
    }

    const updated = await this.prisma.cineStreamAddon.update({
      where: { id: addonId },
      data: {
        isBlocked: blocked,
        blockReason: blocked ? reason || 'Bloqueado pela administração.' : null,
        status: blocked ? 'BLOCKED' : addon.manifestUrlEnc ? 'ACTIVE' : 'PENDING_CONFIGURATION',
        trustLevel: blocked
          ? 'BLOCKED'
          : addon.isGlobalDefault
            ? 'GLOBAL_DEFAULT'
            : 'COMMUNITY',
      },
    });
    this.cache.invalidateAddon(addonId);
    this.addonStreams?.invalidateAll();
    return updated;
  }

  async adminSyncDefaults(adminUserId: string, clerkUserId: string | undefined) {
    this.security.assertAdmin(adminUserId, clerkUserId);
    const res = await this.defaultAddons.syncDefaults();
    this.addonStreams?.invalidateAll();
    return res;
  }
}
