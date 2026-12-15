import { Injectable, Logger } from '@nestjs/common';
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
const SUBTITLE_FETCH_TIMEOUT_MS = 3500;

function getSubtitlePriorityScore(sub: NormalizedAddonSubtitle): number {
  const code = (sub.code || '').toLowerCase();
  const raw = (sub.rawLang || '').toLowerCase();
  const label = (sub.label || '').toLowerCase();
  if (sub.confirmedPtBr || code === 'pt-br' || raw === 'pob' || raw === 'pt-br' || raw === 'pb') {
    return 3;
  }
  if (
    code === 'pt' ||
    code.startsWith('pt-') ||
    raw === 'por' ||
    raw === 'pt' ||
    label.includes('portugu')
  ) {
    return 2;
  }
  return 1;
}

function sortSubtitlesPrioritizingPtBr(
  subtitles: NormalizedAddonSubtitle[],
): NormalizedAddonSubtitle[] {
  return [...subtitles].sort(
    (a, b) => getSubtitlePriorityScore(b) - getSubtitlePriorityScore(a),
  );
}

function cleanSubtitleCuePayload(text: string): string {
  return text
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<\/?font[^>]*>/gi, '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ');
}

function normalizeSubtitleTextToVtt(rawText: string): string {
  const clean = cleanSubtitleCuePayload(rawText.replace(/^\uFEFF/, ''))
    .replace(/\r\n?/g, '\n')
    .trim();
  if (/^WEBVTT\b/i.test(clean)) {
    return `${clean}\n`;
  }

  const lines = clean.split('\n');
  const outLines: string[] = [];
  const timeRegex =
    /^(\d{1,2}:\d{2}:\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2})[,.](\d{1,3})(.*)$/;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trimEnd();
    const match = line.match(timeRegex);
    if (match) {
      // Remove índice numérico isolado imediatamente anterior ao timecode SRT
      if (outLines.length > 0 && /^\d+$/.test(outLines[outLines.length - 1].trim())) {
        outLines.pop();
      }
      const startHms = match[1].padStart(8, '0');
      const startMs = match[2].padEnd(3, '0').slice(0, 3);
      const endHms = match[3].padStart(8, '0');
      const endMs = match[4].padEnd(3, '0').slice(0, 3);
      const settings = match[5] ?? '';
      outLines.push(`${startHms}.${startMs} --> ${endHms}.${endMs}${settings}`);
    } else {
      outLines.push(line);
    }
  }

  return `WEBVTT\n\n${outLines.join('\n')}\n`;
}

@Injectable()
export class AddonSubtitleService {
  private readonly logger = new Logger(AddonSubtitleService.name);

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
    try {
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
        const data = await this.security.fetchJsonSafely<{ subtitles?: StremioSubtitle[] }>(
          url,
          SUBTITLE_FETCH_TIMEOUT_MS,
        );
        rawSubs = Array.isArray(data?.subtitles) ? data.subtitles : [];
      }
    } catch (err) {
      this.logger.warn(
        `Falha ou timeout ao buscar legendas em ${addon.addonKey} (${requestId}): ${
          err instanceof Error ? err.message : 'erro desconhecido'
        }`,
      );
      return [];
    }

    const normalized = sortSubtitlesPrioritizingPtBr(
      this.stremio.normalizeSubtitles(addon.addonKey, addon.name, rawSubs),
    );
    this.cache.set(addon.id, 'subtitles', cacheKey, normalized, SUBTITLES_CACHE_TTL_MS);
    return normalized;
  }

  async fetchSubtitlesFromAddons(
    addons: ResolvedActiveAddon[],
    stremioType: 'movie' | 'series',
    requestId: string,
    userId: string | null,
  ): Promise<NormalizedAddonSubtitle[]> {
    const settled = await Promise.allSettled(
      addons.map((addon) =>
        this.fetchSubtitlesFromAddon(addon, stremioType, requestId, userId),
      ),
    );
    const merged: NormalizedAddonSubtitle[] = [];
    for (const result of settled) {
      if (result.status === 'fulfilled' && Array.isArray(result.value)) {
        merged.push(...result.value);
      }
    }
    return sortSubtitlesPrioritizingPtBr(merged);
  }
}
