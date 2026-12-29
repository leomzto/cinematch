import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { ContentType, Prisma, ProviderKind } from '@claquet/database';
import { RedisService } from '../../common/redis.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  WatchmodeClient,
  type WatchmodeSourceItem,
  type WatchmodeTitleSourceItem,
} from './watchmode.client';

export const WATCHMODE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SOURCES_CACHE_KEY = 'sources:BR';
const REDIS_SOURCES_KEY = 'watchmode:sources:BR';

export interface WatchmodeProviderDto {
  id: number;
  name: string;
  logoPath: string | null;
  sourceType: string | null;
  regions: string[];
}

export interface WatchmodeAvailabilityItemDto {
  providerId: number;
  providerName: string;
  logoPath: string | null;
  country: string;
  kind: ProviderKind;
  webUrl: string | null;
  format: string | null;
  price: number | null;
  checkedAt: string;
}

const FORMAT_RANK: Record<string, number> = {
  '4K': 4,
  HD: 3,
  SD: 2,
};

const SOURCE_TYPE_SORT_ORDER: Record<string, number> = {
  sub: 1,
  free: 2,
  tve: 3,
  purchase: 4,
};

const FAMOUS_STANDALONE_ORDER: ReadonlyArray<{ id?: number; pattern: RegExp }> = [
  { id: 203, pattern: /^netflix$/i },
  { id: 26, pattern: /^(?:amazon\s+)?prime\s*video$/i },
  { id: 387, pattern: /^(?:hbo\s*)?max$/i },
  { id: 444, pattern: /^paramount\s*(?:\+|plus)$/i },
  { id: 371, pattern: /^apple\s*tv\s*(?:\+|plus)$/i },
  { id: 372, pattern: /^disney\s*(?:\+|plus)$/i },
  { id: 448, pattern: /^globo\s*play$/i },
  { id: 80, pattern: /^crunchyroll(?:\s+premium)?$/i },
  { id: 181, pattern: /^mubi$/i },
  { id: 391, pattern: /^pluto\s*tv$/i },
  { id: 549, pattern: /^claro\s*tv\+?$/i },
  { id: 510, pattern: /^mercado\s*play$/i },
];

export function isWatchmodeVariantSource(name: string): boolean {
  const trimmed = name.trim();
  return (
    /\(\s*via\s+/i.test(trimmed) ||
    /\bamazon\s+channel\b/i.test(trimmed) ||
    /\bchannel\b/i.test(trimmed) ||
    /\bfree$/i.test(trimmed)
  );
}

function getWatchmodeFameRank(provider: { id: number; name: string; sourceType: string | null }): number {
  const sourceType = (provider.sourceType ?? '').trim().toLowerCase();
  if (sourceType === 'purchase') return 900;
  if (isWatchmodeVariantSource(provider.name)) return 500;
  const trimmed = provider.name.trim();
  const idx = FAMOUS_STANDALONE_ORDER.findIndex(
    (entry) => (entry.id !== undefined && entry.id === provider.id) || entry.pattern.test(trimmed),
  );
  if (idx >= 0) return idx;
  return 200;
}

const KIND_SORT_ORDER: Record<ProviderKind, number> = {
  SUBSCRIPTION: 1,
  FREE: 2,
  ADS: 3,
  RENT: 4,
  BUY: 5,
};

function isCacheFresh(updatedAt: Date | null | undefined, now = Date.now()): boolean {
  if (!updatedAt) return false;
  return now - updatedAt.getTime() < WATCHMODE_CACHE_TTL_MS;
}

function sanitizeWatchUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function mapWatchmodeTypeToProviderKind(rawType: string | null | undefined): ProviderKind {
  switch ((rawType ?? '').trim().toLowerCase()) {
    case 'sub':
    case 'tve':
      return 'SUBSCRIPTION';
    case 'free':
      return 'FREE';
    case 'ads':
      return 'ADS';
    case 'rent':
      return 'RENT';
    case 'buy':
    case 'purchase':
      return 'BUY';
    default:
      return 'SUBSCRIPTION';
  }
}

@Injectable()
export class WatchmodeService {
  private readonly logger = new Logger(WatchmodeService.name);
  private readonly inflightTitles = new Map<number, Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly watchmode: WatchmodeClient,
  ) {}

  isConfigured(): boolean {
    return this.watchmode.isConfigured();
  }

  private sortSources(items: WatchmodeProviderDto[]): WatchmodeProviderDto[] {
    return [...items].sort((a, b) => {
      const fameA = getWatchmodeFameRank(a);
      const fameB = getWatchmodeFameRank(b);
      if (fameA !== fameB) return fameA - fameB;
      const rankA = SOURCE_TYPE_SORT_ORDER[(a.sourceType ?? '').toLowerCase()] ?? 99;
      const rankB = SOURCE_TYPE_SORT_ORDER[(b.sourceType ?? '').toLowerCase()] ?? 99;
      if (rankA !== rankB) return rankA - rankB;
      return a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
    });
  }

  async getOfficialSources(): Promise<WatchmodeProviderDto[]> {
    const redisHit = await this.redis.getJson<WatchmodeProviderDto[]>(REDIS_SOURCES_KEY);
    if (redisHit && redisHit.length > 0) {
      return this.sortSources(redisHit);
    }

    const cacheRow = this.prisma.watchmodeCache
      ? await this.prisma.watchmodeCache.findUnique({ where: { key: SOURCES_CACHE_KEY } })
      : null;

    const existingDbProviders = await this.prisma.streamingProvider.findMany({
      where: { isWatchmode: true },
      orderBy: { name: 'asc' },
    });

    if (cacheRow && isCacheFresh(cacheRow.updatedAt) && existingDbProviders.length > 0) {
      const mapped = this.sortSources(
        existingDbProviders.map((p) => ({
          id: p.id,
          name: p.name,
          logoPath: p.logoPath ?? null,
          sourceType: p.sourceType ?? null,
          regions: p.regions ?? [],
        })),
      );
      await this.redis.setJson(REDIS_SOURCES_KEY, mapped, 21600);
      return mapped;
    }

    if (this.watchmode.isConfigured()) {
      const fetched = await this.watchmode.getSources('BR');
      if (fetched && fetched.length > 0) {
        const now = new Date();
        for (const src of fetched) {
          await this.prisma.streamingProvider.upsert({
            where: { id: src.id },
            update: {
              name: src.name,
              logoPath: src.logo_100px ?? null,
              sourceType: src.type ?? null,
              regions: Array.isArray(src.regions) ? src.regions : [],
              isWatchmode: true,
            },
            create: {
              id: src.id,
              name: src.name,
              logoPath: src.logo_100px ?? null,
              sourceType: src.type ?? null,
              regions: Array.isArray(src.regions) ? src.regions : [],
              isWatchmode: true,
            },
          });
        }

        const fetchedIds = new Set(fetched.map((s) => s.id));
        const mappedFetched: WatchmodeProviderDto[] = this.sortSources(
          fetched.map((src) => ({
            id: src.id,
            name: src.name,
            logoPath: src.logo_100px ?? null,
            sourceType: src.type ?? null,
            regions: Array.isArray(src.regions) ? src.regions : [],
          })),
        );

        // Marca eventuais registros legados que não pertencem mais à lista Watchmode (preservando FKs do usuário)
        await this.prisma.streamingProvider.updateMany({
          where: { id: { notIn: [...fetchedIds] } },
          data: { isWatchmode: false },
        });

        if (this.prisma.watchmodeCache) {
          await this.prisma.watchmodeCache.upsert({
            where: { key: SOURCES_CACHE_KEY },
            update: {
              kind: 'SOURCES',
              payload: fetched as unknown as Prisma.InputJsonValue,
              updatedAt: now,
            },
            create: {
              key: SOURCES_CACHE_KEY,
              kind: 'SOURCES',
              payload: fetched as unknown as Prisma.InputJsonValue,
              updatedAt: now,
            },
          });
        }

        await this.redis.setJson(REDIS_SOURCES_KEY, mappedFetched, 21600);
        return mappedFetched;
      }
    }

    return this.sortSources(
      existingDbProviders.map((p) => ({
        id: p.id,
        name: p.name,
        logoPath: p.logoPath ?? null,
        sourceType: p.sourceType ?? null,
        regions: p.regions ?? [],
      })),
    );
  }

  private deduplicateTitleSources(items: WatchmodeTitleSourceItem[]) {
    const dedup = new Map<
      string,
      {
        sourceId: number;
        name: string;
        sourceType: string;
        country: string;
        kind: ProviderKind;
        webUrl: string | null;
        format: string | null;
        price: number | null;
      }
    >();

    for (const item of items) {
      if (!item || typeof item.source_id !== 'number') continue;
      const country = (item.region || 'BR').trim().toUpperCase();
      const kind = mapWatchmodeTypeToProviderKind(item.type);
      const key = `${item.source_id}:${country}:${kind}`;
      const cleanUrl = sanitizeWatchUrl(item.web_url);
      const format = item.format ? item.format.trim().toUpperCase() : null;
      const price =
        typeof item.price === 'number' && Number.isFinite(item.price) ? item.price : null;

      const existing = dedup.get(key);
      if (!existing) {
        dedup.set(key, {
          sourceId: item.source_id,
          name: item.name,
          sourceType: item.type,
          country,
          kind,
          webUrl: cleanUrl,
          format,
          price,
        });
        continue;
      }

      const currentRank = FORMAT_RANK[existing.format ?? ''] ?? 0;
      const candidateRank = FORMAT_RANK[format ?? ''] ?? 0;
      const shouldReplaceUrl = !existing.webUrl && Boolean(cleanUrl);
      if (candidateRank > currentRank || shouldReplaceUrl) {
        dedup.set(key, {
          ...existing,
          webUrl: cleanUrl ?? existing.webUrl,
          format: candidateRank >= currentRank ? (format ?? existing.format) : existing.format,
          price: price ?? existing.price,
        });
      }
    }

    return [...dedup.values()];
  }

  async ensureTitleAvailability(content: {
    id: number;
    type: ContentType;
    tmdbId: number;
    imdbId: string | null;
    watchmodeId: number | null;
    watchmodeCheckedAt: Date | null;
  }): Promise<void> {
    if (isCacheFresh(content.watchmodeCheckedAt)) {
      return;
    }

    const cacheKey = `title_sources:${content.id}`;
    const cacheRow = this.prisma.watchmodeCache
      ? await this.prisma.watchmodeCache.findUnique({ where: { key: cacheKey } })
      : null;
    if (cacheRow && isCacheFresh(cacheRow.updatedAt)) {
      return;
    }

    if (!this.watchmode.isConfigured()) {
      return;
    }

    const inflight = this.inflightTitles.get(content.id);
    if (inflight) {
      await inflight;
      return;
    }

    const task = this.syncTitleAvailabilityFromApi(content, cacheKey).finally(() => {
      this.inflightTitles.delete(content.id);
    });
    this.inflightTitles.set(content.id, task);
    await task;
  }

  private async syncTitleAvailabilityFromApi(
    content: {
      id: number;
      type: ContentType;
      tmdbId: number;
      imdbId: string | null;
      watchmodeId: number | null;
    },
    cacheKey: string,
  ): Promise<void> {
    const now = new Date();
    let watchmodeId = content.watchmodeId;

    if (!watchmodeId) {
      watchmodeId = await this.watchmode.searchTitleByExternalId({
        type: content.type,
        tmdbId: content.tmdbId,
        imdbId: content.imdbId,
      });
    }

    if (!watchmodeId) {
      await this.prisma.content.update({
        where: { id: content.id },
        data: { watchmodeCheckedAt: now },
      });
      if (this.prisma.watchmodeCache) {
        await this.prisma.watchmodeCache.upsert({
          where: { key: cacheKey },
          update: { kind: 'TITLE_SOURCES', payload: [], updatedAt: now },
          create: { key: cacheKey, kind: 'TITLE_SOURCES', payload: [], updatedAt: now },
        });
      }
      return;
    }

    // Garante que os metadados/logos das fontes oficiais estejam populados sem gastar chamada se em cache
    let sourceLogoById = new Map<number, WatchmodeSourceItem>();
    try {
      const knownSources = await this.getOfficialSources();
      sourceLogoById = new Map(
        knownSources.map((s) => [
          s.id,
          { id: s.id, name: s.name, type: s.sourceType ?? 'sub', logo_100px: s.logoPath },
        ]),
      );
    } catch {
      // fallback seguro abaixo
    }

    const rawSources = await this.watchmode.getTitleSources(watchmodeId, 'BR');
    if (rawSources === null) {
      return;
    }

    const normalized = this.deduplicateTitleSources(rawSources);

    await this.prisma.$transaction(
      async (tx) => {
        await tx.contentAvailability.deleteMany({
          where: { contentId: content.id },
        });

        for (let i = 0; i < normalized.length; i += 10) {
          const chunk = normalized.slice(i, i + 10);
          await Promise.all(
            chunk.map(async (item) => {
              const known = sourceLogoById.get(item.sourceId);
              await tx.streamingProvider.upsert({
                where: { id: item.sourceId },
                update: {
                  name: known?.name ?? item.name,
                  ...(known?.logo_100px ? { logoPath: known.logo_100px } : {}),
                  isWatchmode: true,
                },
                create: {
                  id: item.sourceId,
                  name: known?.name ?? item.name,
                  logoPath: known?.logo_100px ?? null,
                  sourceType: known?.type ?? item.sourceType,
                  isWatchmode: true,
                },
              });

              await tx.contentAvailability.upsert({
                where: {
                  contentId_providerId_country_kind: {
                    contentId: content.id,
                    providerId: item.sourceId,
                    country: item.country,
                    kind: item.kind,
                  },
                },
                update: {
                  webUrl: item.webUrl,
                  format: item.format,
                  price: item.price,
                  checkedAt: now,
                },
                create: {
                  contentId: content.id,
                  providerId: item.sourceId,
                  country: item.country,
                  kind: item.kind,
                  webUrl: item.webUrl,
                  format: item.format,
                  price: item.price,
                  checkedAt: now,
                },
              });
            }),
          );
        }

        await tx.content.update({
          where: { id: content.id },
          data: {
            watchmodeId,
            watchmodeCheckedAt: now,
          },
        });
      },
      { timeout: 15000, maxWait: 5000 },
    );

    if (this.prisma.watchmodeCache) {
      await this.prisma.watchmodeCache.upsert({
        where: { key: cacheKey },
        update: {
          kind: 'TITLE_SOURCES',
          payload: rawSources as unknown as Prisma.InputJsonValue,
          updatedAt: now,
        },
        create: {
          key: cacheKey,
          kind: 'TITLE_SOURCES',
          payload: rawSources as unknown as Prisma.InputJsonValue,
          updatedAt: now,
        },
      });
    }
  }

  sortAvailability<T extends { country: string; kind: ProviderKind; providerName: string }>(
    items: T[],
  ): T[] {
    return [...items].sort((a, b) => {
      const aBr = a.country.toUpperCase() === 'BR' ? 0 : 1;
      const bBr = b.country.toUpperCase() === 'BR' ? 0 : 1;
      if (aBr !== bBr) return aBr - bBr;
      const kindDiff = KIND_SORT_ORDER[a.kind] - KIND_SORT_ORDER[b.kind];
      if (kindDiff !== 0) return kindDiff;
      return a.providerName.localeCompare(b.providerName, 'pt-BR', { sensitivity: 'base' });
    });
  }

  async getTitleAvailability(contentId: number): Promise<{
    contentId: number;
    watchmodeId: number | null;
    checkedAt: string | null;
    items: WatchmodeAvailabilityItemDto[];
  }> {
    const content = await this.prisma.content.findUnique({
      where: { id: contentId },
      select: {
        id: true,
        type: true,
        tmdbId: true,
        imdbId: true,
        watchmodeId: true,
        watchmodeCheckedAt: true,
      },
    });

    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }

    try {
      await this.ensureTitleAvailability(content);
    } catch (err) {
      this.logger.warn(
        `Falha não-bloqueante ao sincronizar Watchmode para conteúdo ${contentId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }

    const [refreshed, rows] = await Promise.all([
      this.prisma.content.findUnique({
        where: { id: contentId },
        select: { watchmodeId: true, watchmodeCheckedAt: true },
      }),
      this.prisma.contentAvailability.findMany({
        where: { contentId },
        include: { provider: true },
      }),
    ]);

    const mapped = this.sortAvailability(
      rows.map((a) => ({
        providerId: a.providerId,
        providerName: a.provider.name,
        logoPath: a.provider.logoPath,
        country: a.country,
        kind: a.kind,
        webUrl: a.webUrl ?? null,
        format: a.format ?? null,
        price: a.price ?? null,
        checkedAt: a.checkedAt.toISOString(),
      })),
    );

    return {
      contentId,
      watchmodeId: refreshed?.watchmodeId ?? content.watchmodeId ?? null,
      checkedAt: (refreshed?.watchmodeCheckedAt ?? content.watchmodeCheckedAt)?.toISOString() ?? null,
      items: mapped,
    };
  }

  async getTmdbIdsForSources(type: ContentType, sourceIds: number[]): Promise<number[]> {
    const normalizedIds = [...new Set(sourceIds)].sort((a, b) => a - b);
    if (normalizedIds.length === 0) return [];

    const cacheKey = `list_titles:${type}:${normalizedIds.join(',')}`;
    const cacheRow = this.prisma.watchmodeCache
      ? await this.prisma.watchmodeCache.findUnique({ where: { key: cacheKey } })
      : null;

    if (cacheRow && isCacheFresh(cacheRow.updatedAt) && Array.isArray(cacheRow.payload)) {
      return cacheRow.payload.filter((id): id is number => typeof id === 'number' && id > 0);
    }

    if (!this.watchmode.isConfigured()) {
      return [];
    }

    const titles = await this.watchmode.listTitlesBySource({
      type,
      sourceIds: normalizedIds,
      regions: 'BR',
      limit: 40,
    });
    if (!titles) return [];

    const tmdbIds = [...new Set(titles.map((t) => t.tmdbId).filter((id): id is number => typeof id === 'number' && id > 0))];

    if (this.prisma.watchmodeCache) {
      await this.prisma.watchmodeCache.upsert({
        where: { key: cacheKey },
        update: {
          kind: 'LIST_TITLES',
          payload: tmdbIds as unknown as Prisma.InputJsonValue,
          updatedAt: new Date(),
        },
        create: {
          key: cacheKey,
          kind: 'LIST_TITLES',
          payload: tmdbIds as unknown as Prisma.InputJsonValue,
          updatedAt: new Date(),
        },
      });
    }

    return tmdbIds;
  }
}
