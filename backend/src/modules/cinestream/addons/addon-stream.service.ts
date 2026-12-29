import { Inject, Injectable, Logger, NotFoundException, Optional, forwardRef } from '@nestjs/common';
import type {
  NormalizedAddonStream,
  NormalizedAddonSubtitle,
  StremioStream,
} from '@claquet/tv-addon-types';
import { buildStremioExternalIds } from '@claquet/tv-addon-utils';
import { RedisService } from '../../../common/redis.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { AddonCacheService } from './addon-cache.service';
import { AddonManagerService, type ResolvedActiveAddon } from './addon-manager.service';
import { AddonSecurityService } from './addon-security.service';
import { AddonSubtitleService } from './addon-subtitle.service';
import { StremioCompatibilityService } from './stremio-compatibility.service';

const STREAM_CACHE_TTL_MS = 3 * 60_000;
const ADDON_STREAM_TIMEOUT_MS = 3500;
const AGGREGATED_STREAM_CACHE_TTL_MS = 60_000;
const AGGREGATED_STREAM_CACHE_MAX_ENTRIES = 300;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const IP_BOUND_ADDON_HOST_PATTERNS: RegExp[] = [
  /(?:\.|^)elfhosted\.com$/i,
  /^comet\./i,
  /^mediafusion\./i,
  /^stremthru\./i,
  /^torrentio\./i,
  /^aiostreams\./i,
  /^debridio\./i,
  /^jackettio\./i,
  /^annatar\./i,
  /^knightcrawler\./i,
];

const IP_BOUND_URL_HINT_PATTERN = /(?:realdebrid|alldebrid|torbox|premiumize|easydebrid|debrid)/i;

export interface AddonStreamsResult {
  playableSources: Array<{
    providerId: string;
    providerName: string;
    addonName: string;
    kind: 'DIRECT_PLAYBACK';
    format: 'HLS' | 'DASH' | 'MP4' | 'IFRAME';
    url: string;
    quality?: string;
    label: string;
    hasPtBrAudio: boolean;
    audioTracks: Array<{ code: string; label: string; isDubbed: boolean }>;
    subtitleTracks: Array<{
      code: string;
      label: string;
      format: 'vtt' | 'srt';
      url: string;
    }>;
  }>;
  externalLinks: Array<{
    addonKey: string;
    addonName: string;
    title: string;
    url: string;
  }>;
  subtitles: NormalizedAddonSubtitle[];
  hasPtBrAudio: boolean;
  hasPtBrSubtitles: boolean;
  audioNotice: string;
  errors: Array<{ addonId: string; addonName: string; message: string }>;
  clientStreamRequests: Array<{
    addonId: string;
    addonKey: string;
    addonName: string;
    requestUrls: string[];
  }>;
}

@Injectable()
export class AddonStreamService {
  private readonly logger = new Logger(AddonStreamService.name);
  private readonly inFlight = new Map<string, Promise<AddonStreamsResult>>();
  private readonly responseCache = new Map<
    string,
    { value: AddonStreamsResult; expiresAt: number }
  >();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => AddonManagerService))
    private readonly addonManager: AddonManagerService,
    private readonly subtitleService: AddonSubtitleService,
    private readonly stremio: StremioCompatibilityService,
    private readonly security: AddonSecurityService,
    private readonly cache: AddonCacheService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  invalidateAll(): void {
    this.responseCache.clear();
    this.inFlight.clear();
    void this.redis?.set('addon:streams:global_ver', String(Date.now()), 3600).catch(() => {});
  }

  invalidateUserCache(userId: string): void {
    const marker = `:${userId}:`;
    for (const key of this.responseCache.keys()) {
      if (key.includes(marker)) {
        this.responseCache.delete(key);
      }
    }
    for (const key of this.inFlight.keys()) {
      if (key.includes(marker)) {
        this.inFlight.delete(key);
      }
    }
    void this.redis?.set(`addon:streams:ver:${userId}`, String(Date.now()), 3600).catch(() => {});
  }

  private isClientSideIpBoundAddon(addon: ResolvedActiveAddon): boolean {
    if (addon.protocol !== 'STREMIO' || !addon.manifestUrl || addon.isGlobalDefault) {
      return false;
    }
    try {
      const parsed = new URL(addon.manifestUrl);
      const hostname = parsed.hostname.toLowerCase();
      if (IP_BOUND_ADDON_HOST_PATTERNS.some((pattern) => pattern.test(hostname))) {
        return true;
      }
      return IP_BOUND_URL_HINT_PATTERN.test(addon.manifestUrl);
    } catch {
      return false;
    }
  }

  private async fetchStreamsFromAddon(
    addon: ResolvedActiveAddon,
    stremioType: 'movie' | 'series',
    requestId: string,
    userId: string | null,
  ): Promise<NormalizedAddonStream[]> {
    const baseId = requestId.split(':')[0] ?? requestId;
    if (!this.stremio.supportsResource(addon.manifest, 'stream', stremioType, baseId)) {
      return [];
    }

    const cacheKey = `${stremioType}:${requestId}`;
    const cached = this.cache.get<NormalizedAddonStream[]>(addon.id, 'stream', cacheKey);
    if (cached) return cached;

    let rawStreams: StremioStream[] = [];
    if (addon.protocol === 'CINESTREAM_NATIVE' && addon.nativeHandler?.getStreams) {
      rawStreams = await addon.nativeHandler.getStreams(
        { type: stremioType, id: requestId },
        { userId, country: 'BR' },
      );
    } else if (addon.manifestUrl) {
      const url = this.stremio.buildResourceUrl(
        addon.manifestUrl,
        'stream',
        stremioType,
        requestId,
      );
      const data = await this.security.fetchJsonSafely<{ streams?: StremioStream[] }>(
        url,
        ADDON_STREAM_TIMEOUT_MS,
      );
      rawStreams = Array.isArray(data?.streams) ? data.streams : [];
    }

    const displayName = addon.isGlobalDefault ? `${addon.name} (Padrão)` : addon.name;
    const normalized = this.stremio.normalizeStreams(addon.addonKey, displayName, rawStreams);
    this.cache.set(addon.id, 'stream', cacheKey, normalized, STREAM_CACHE_TTL_MS);
    return normalized;
  }

  async getStreamsForContent(
    contentId: number,
    userId: string | null,
    params: { season?: number; episode?: number },
  ): Promise<AddonStreamsResult> {
    const content = await this.prisma.content.findUnique({
      where: { id: contentId },
      select: { id: true, tmdbId: true, imdbId: true, type: true },
    });
    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }

    const mediaType = content.type === 'SERIES' ? 'SERIES' : 'MOVIE';
    const stremioType = mediaType === 'SERIES' ? 'series' : 'movie';

    if (
      mediaType === 'SERIES' &&
      (typeof params.season !== 'number' || typeof params.episode !== 'number')
    ) {
      return {
        playableSources: [],
        externalLinks: [],
        subtitles: [],
        hasPtBrAudio: false,
        hasPtBrSubtitles: false,
        audioNotice: 'Selecione temporada e episódio para consultar os add-ons.',
        errors: [],
        clientStreamRequests: [],
      };
    }

    const candidateIds = buildStremioExternalIds({
      imdbId: content.imdbId,
      tmdbId: content.tmdbId,
      type: mediaType,
      seasonNumber: params.season,
      episodeNumber: params.episode,
    });

    if (candidateIds.length === 0) {
      return {
        playableSources: [],
        externalLinks: [],
        subtitles: [],
        hasPtBrAudio: false,
        hasPtBrSubtitles: false,
        audioNotice: 'Identificador IMDb/TMDB indisponível para consulta em add-ons.',
        errors: [],
        clientStreamRequests: [],
      };
    }

    const [globalVer, cacheVer] = await Promise.all([
      this.redis?.get('addon:streams:global_ver').then((v) => v ?? '0') ?? Promise.resolve('0'),
      userId
        ? this.redis?.get(`addon:streams:ver:${userId}`).then((v) => v ?? '0') ?? Promise.resolve('0')
        : Promise.resolve('0'),
    ]);
    const cacheKey = `v${globalVer}:v${cacheVer}:${userId ?? 'anon'}:${stremioType}:${contentId}:${params.season ?? 0}:${params.episode ?? 0}`;
    const redisCacheKey = `addon:streams:${cacheKey}`;
    const cached = this.responseCache.get(cacheKey);
    if (cached) {
      if (cached.expiresAt > Date.now()) {
        return cached.value;
      }
      this.responseCache.delete(cacheKey);
    }
    const remoteCached = await this.redis?.getJson<AddonStreamsResult>(redisCacheKey);
    if (remoteCached) {
      this.responseCache.set(cacheKey, {
        value: remoteCached,
        expiresAt: Date.now() + AGGREGATED_STREAM_CACHE_TTL_MS,
      });
      return remoteCached;
    }

    const existingFlight = this.inFlight.get(cacheKey);
    if (existingFlight) {
      return existingFlight;
    }

    const flightPromise = (async (): Promise<AddonStreamsResult> => {
      const addons = await this.addonManager.getActiveAddonsForExecution(userId);
      const errors: Array<{ addonId: string; addonName: string; message: string }> = [];
      const collectedStreams: NormalizedAddonStream[] = [];
      const collectedSubs: NormalizedAddonSubtitle[] = [];
      const clientStreamRequests: Array<{
        addonId: string;
        addonKey: string;
        addonName: string;
        requestUrls: string[];
      }> = [];

      await Promise.allSettled(
        addons.map(async (addon) => {
          try {
            await withTimeout(
              (async () => {
                if (userId && this.isClientSideIpBoundAddon(addon) && addon.manifestUrl) {
                  const requestUrls: string[] = [];
                  for (const candidate of candidateIds) {
                    const baseId = candidate.requestId.split(':')[0] ?? candidate.requestId;
                    if (this.stremio.supportsResource(addon.manifest, 'stream', stremioType, baseId)) {
                      requestUrls.push(
                        this.stremio.buildResourceUrl(
                          addon.manifestUrl,
                          'stream',
                          stremioType,
                          candidate.requestId,
                        ),
                      );
                    }
                  }
                  const subLists = await Promise.all(
                    candidateIds.map((candidate) =>
                      this.subtitleService.fetchSubtitlesFromAddon(
                        addon,
                        stremioType,
                        candidate.requestId,
                        userId,
                      ),
                    ),
                  );
                  for (const subs of subLists) {
                    collectedSubs.push(...subs);
                  }
                  if (requestUrls.length > 0) {
                    clientStreamRequests.push({
                      addonId: addon.id,
                      addonKey: addon.addonKey,
                      addonName: addon.name,
                      requestUrls,
                    });
                  }
                  return;
                }

                const candidateResults = await Promise.all(
                  candidateIds.map((candidate) =>
                    Promise.all([
                      this.fetchStreamsFromAddon(addon, stremioType, candidate.requestId, userId),
                      this.subtitleService.fetchSubtitlesFromAddon(
                        addon,
                        stremioType,
                        candidate.requestId,
                        userId,
                      ),
                    ]),
                  ),
                );
                for (const [streams, subs] of candidateResults) {
                  collectedStreams.push(...streams);
                  collectedSubs.push(...subs);
                }
              })(),
              ADDON_STREAM_TIMEOUT_MS,
              `Timeout (${ADDON_STREAM_TIMEOUT_MS}ms) ao consultar add-on ${addon.name}.`,
            );
          } catch (err) {
            const message =
              err instanceof Error ? err.message : 'Falha ao consultar fontes do add-on.';
            this.logger.warn(
              `Add-on ${addon.addonKey} falhou para contentId=${contentId}: ${message}`,
            );
            errors.push({ addonId: addon.id, addonName: addon.name, message });
          }
        }),
      );

    const externalLinks: Array<{
      addonKey: string;
      addonName: string;
      title: string;
      url: string;
    }> = [];

    const rankQuality = (q?: string | null): number => {
      if (!q) return 0;
      const upper = q.toUpperCase();
      if (upper === '4K' || upper === '2160P') return 4;
      if (upper === '1080P') return 3;
      if (upper === '720P') return 2;
      if (upper === '480P') return 1;
      return 0;
    };

    const sortedStreams = [...collectedStreams].sort((a, b) => {
      if (a.notWebReady !== b.notWebReady) return a.notWebReady ? 1 : -1;
      const aPt = a.audioTracks.some((t) => t.confirmedPtBr) ? 1 : 0;
      const bPt = b.audioTracks.some((t) => t.confirmedPtBr) ? 1 : 0;
      if (aPt !== bPt) return bPt - aPt;
      return rankQuality(b.quality) - rankQuality(a.quality);
    });

    const playableSources = sortedStreams
      .filter((stream) => {
        if (stream.format === 'EXTERNAL_LINK') {
          externalLinks.push({
            addonKey: stream.addonKey,
            addonName: stream.addonName,
            title: stream.title,
            url: stream.url,
          });
          return false;
        }
        return stream.format === 'HLS' || stream.format === 'DASH' || stream.format === 'MP4' || stream.format === 'IFRAME';
      })
      .map((stream) => {
        const mergedSubs = [...stream.subtitles, ...collectedSubs];
        const uniqueSubs = new Map<
          string,
          { code: string; label: string; format: 'vtt' | 'srt'; url: string }
        >();
        const countByCode = new Map<string, number>();

        for (const sub of mergedSubs) {
          const dedupKey = `${sub.code}:${sub.url}`;
          if (uniqueSubs.has(dedupKey)) continue;
          const prevCount = countByCode.get(sub.code) ?? 0;
          if (prevCount >= 3) continue;
          const nextCount = prevCount + 1;
          countByCode.set(sub.code, nextCount);
          const cleanLabel =
            nextCount > 1 ? `${sub.label} #${nextCount}` : sub.label;
          uniqueSubs.set(dedupKey, {
            code: sub.code,
            label: cleanLabel,
            format: sub.format,
            url: sub.url,
          });
        }

        return {
          providerId: `addon:${stream.addonKey}`,
          providerName: stream.addonName,
          addonName: stream.addonName,
          kind: 'DIRECT_PLAYBACK' as const,
          format: stream.format as 'HLS' | 'DASH' | 'MP4' | 'IFRAME',
          url: stream.url,
          ...(stream.quality ? { quality: stream.quality } : {}),
          label: `${stream.addonName} · ${stream.title}`,
          hasPtBrAudio: stream.audioTracks.some((a) => a.confirmedPtBr),
          audioTracks: stream.audioTracks.map((a) => ({
            code: a.code,
            label: a.label,
            isDubbed: a.isDubbed,
          })),
          subtitleTracks: [...uniqueSubs.values()],
        };
      });

    const hasPtBrAudio = collectedStreams.some((s) =>
      s.audioTracks.some((a) => a.confirmedPtBr),
    );
    const hasPtBrSubtitles =
      collectedSubs.some((s) => s.confirmedPtBr) ||
      collectedStreams.some((s) => s.subtitles.some((sub) => sub.confirmedPtBr));

    let audioNotice: string;
    if (playableSources.length === 0) {
      audioNotice =
        'Nenhuma fonte reproduzível retornada pelos add-ons ativos para este título no momento.';
    } else if (hasPtBrAudio) {
      audioNotice = 'Áudio dublado em português (PT-BR) identificado nos add-ons ativos.';
    } else if (hasPtBrSubtitles) {
      audioNotice =
        'Áudio dublado em português (PT-BR) não confirmado nos add-ons ativos; legendas PT-BR disponíveis.';
    } else {
      audioNotice =
        'Áudio dublado e legendas em português (PT-BR) não confirmados para estas fontes de add-ons.';
    }

      const result: AddonStreamsResult = {
        playableSources,
        externalLinks,
        subtitles: collectedSubs,
        hasPtBrAudio,
        hasPtBrSubtitles,
        audioNotice,
        errors,
        clientStreamRequests,
      };

      const hasAnyResult =
        playableSources.length > 0 ||
        externalLinks.length > 0 ||
        clientStreamRequests.length > 0 ||
        errors.length === 0;
      if (hasAnyResult) {
        if (
          this.responseCache.size >= AGGREGATED_STREAM_CACHE_MAX_ENTRIES &&
          !this.responseCache.has(cacheKey)
        ) {
          const oldestKey = this.responseCache.keys().next().value;
          if (oldestKey) this.responseCache.delete(oldestKey);
        }
        this.responseCache.set(cacheKey, {
          value: result,
          expiresAt: Date.now() + AGGREGATED_STREAM_CACHE_TTL_MS,
        });
        void this.redis?.setJson(
          redisCacheKey,
          result,
          Math.ceil(AGGREGATED_STREAM_CACHE_TTL_MS / 1000),
        );
      }

      return result;
    })();

    this.inFlight.set(cacheKey, flightPromise);
    try {
      return await flightPromise;
    } finally {
      this.inFlight.delete(cacheKey);
    }
  }
}
