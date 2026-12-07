import { Injectable } from '@nestjs/common';
import type { StremioManifest } from '@cinematch/cinestream-addon-types';
import { AddonCacheService } from './addon-cache.service';
import { AddonSecurityService } from './addon-security.service';
import { StremioCompatibilityService } from './stremio-compatibility.service';

const MANIFEST_TTL_MS = 10 * 60_000;

@Injectable()
export class AddonManifestService {
  constructor(
    private readonly security: AddonSecurityService,
    private readonly cache: AddonCacheService,
    private readonly stremio: StremioCompatibilityService,
  ) {}

  async fetchAndValidateManifest(
    manifestUrl: string,
    cacheAddonId?: string,
  ): Promise<StremioManifest> {
    if (cacheAddonId) {
      const cached = this.cache.get<StremioManifest>(cacheAddonId, 'manifest', 'root');
      if (cached) return cached;
    }

    const raw = await this.security.fetchJsonSafely<unknown>(manifestUrl);
    const validated = this.stremio.validateManifest(raw);

    if (cacheAddonId) {
      this.cache.set(cacheAddonId, 'manifest', 'root', validated, MANIFEST_TTL_MS);
    }

    return validated;
  }

  parseCachedManifest(rawCache: unknown): StremioManifest | null {
    if (!rawCache || typeof rawCache !== 'object') return null;
    try {
      return this.stremio.validateManifest(rawCache);
    } catch {
      return null;
    }
  }
}
