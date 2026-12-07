import { Injectable } from '@nestjs/common';
import type {
  NormalizedAddonSubtitle,
  StremioSubtitle,
} from '@cinematch/cinestream-addon-types';
import { AddonCacheService } from './addon-cache.service';
import type { ResolvedActiveAddon } from './addon-manager.service';
import { AddonSecurityService } from './addon-security.service';
import { StremioCompatibilityService } from './stremio-compatibility.service';

const SUBTITLES_CACHE_TTL_MS = 10 * 60_000;
const SUBTITLE_PROXY_CACHE_TTL_MS = 30 * 60_000;

function normalizeSubtitleTextToVtt(rawText: string): string {
  const clean = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (/^WEBVTT\b/i.test(clean)) {
    return `${clean}\n`;
  }
  const converted = clean
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')
    .replace(/(^|\n)(\d+)\n(\d{2}:\d{2}:\d{2}\.\d{3}\s+-->)/g, '$1$3');
  return `WEBVTT\n\n${converted}\n`;
}

@Injectable()
export class AddonSubtitleService {
  constructor(
    private readonly stremio: StremioCompatibilityService,
    private readonly security: AddonSecurityService,
    private readonly cache: AddonCacheService,
  ) {}

  async fetchSubtitleAsVtt(rawUrl: string): Promise<string> {
    const cacheKey = rawUrl.trim();
    const cached = this.cache.get<string>('subtitle-proxy', 'vtt', cacheKey);
    if (cached) return cached;

    const rawText = await this.security.fetchTextSafely(
      cacheKey,
      'text/vtt, application/x-subrip, text/plain, */*',
    );
    const vtt = normalizeSubtitleTextToVtt(rawText);
    this.cache.set('subtitle-proxy', 'vtt', cacheKey, vtt, SUBTITLE_PROXY_CACHE_TTL_MS);
    return vtt;
  }

  async fetchSubtitlesFromAddon(
    addon: ResolvedActiveAddon,
    stremioType: 'movie' | 'series',
    requestId: string,
    userId: string | null,
  ): Promise<NormalizedAddonSubtitle[]> {
    const baseId = requestId.split(':')[0] ?? requestId;
    if (!this.stremio.supportsResource(addon.manifest, 'subtitles', stremioType, baseId)) {
      return [];
    }

    const cacheKey = `${stremioType}:${requestId}`;
    const cached = this.cache.get<NormalizedAddonSubtitle[]>(addon.id, 'subtitles', cacheKey);
    if (cached) return cached;

    let rawSubs: StremioSubtitle[] = [];
    if (addon.protocol === 'CINESTREAM_NATIVE' && addon.nativeHandler?.getSubtitles) {
      rawSubs = await addon.nativeHandler.getSubtitles(
        { type: stremioType, id: requestId },
        { userId, country: 'BR' },
      );
    } else if (addon.manifestUrl) {
      const url = this.stremio.buildResourceUrl(
        addon.manifestUrl,
        'subtitles',
        stremioType,
        requestId,
      );
      const data = await this.security.fetchJsonSafely<{ subtitles?: StremioSubtitle[] }>(url);
      rawSubs = Array.isArray(data?.subtitles) ? data.subtitles : [];
    }

    const normalized = this.stremio.normalizeSubtitles(addon.addonKey, addon.name, rawSubs);
    this.cache.set(addon.id, 'subtitles', cacheKey, normalized, SUBTITLES_CACHE_TTL_MS);
    return normalized;
  }
}
