import { Injectable } from '@nestjs/common';
import type { StremioMeta } from '@cinematch/cinestream-addon-types';
import { AddonCacheService } from './addon-cache.service';
import { AddonManagerService } from './addon-manager.service';
import { AddonSecurityService } from './addon-security.service';
import { StremioCompatibilityService } from './stremio-compatibility.service';

const META_CACHE_TTL_MS = 15 * 60_000;

@Injectable()
export class AddonMetadataService {
  constructor(
    private readonly addonManager: AddonManagerService,
    private readonly stremio: StremioCompatibilityService,
    private readonly security: AddonSecurityService,
    private readonly cache: AddonCacheService,
  ) {}

  async getMetaFromAddons(
    userId: string | null,
    stremioType: 'movie' | 'series',
    externalId: string,
  ): Promise<{ addonKey: string; addonName: string; meta: StremioMeta } | null> {
    const addons = await this.addonManager.getActiveAddonsForExecution(userId);

    for (const addon of addons) {
      if (!this.stremio.supportsResource(addon.manifest, 'meta', stremioType, externalId)) {
        continue;
      }

      const cacheKey = `${stremioType}:${externalId}`;
      const cached = this.cache.get<StremioMeta>(addon.id, 'meta', cacheKey);
      if (cached) {
        return { addonKey: addon.addonKey, addonName: addon.name, meta: cached };
      }

      try {
        let meta: StremioMeta | null = null;
        if (addon.protocol === 'CINESTREAM_NATIVE' && addon.nativeHandler?.getMeta) {
          meta = await addon.nativeHandler.getMeta(
            { type: stremioType, id: externalId },
            { userId, country: 'BR' },
          );
        } else if (addon.manifestUrl) {
          const url = this.stremio.buildResourceUrl(
            addon.manifestUrl,
            'meta',
            stremioType,
            externalId,
          );
          const raw = await this.security.fetchJsonSafely<unknown>(url);
          meta = this.stremio.sanitizeMeta(raw);
        }

        if (meta) {
          this.cache.set(addon.id, 'meta', cacheKey, meta, META_CACHE_TTL_MS);
          return { addonKey: addon.addonKey, addonName: addon.name, meta };
        }
      } catch {
        // Isolamento de falhas entre add-ons
      }
    }

    return null;
  }
}
