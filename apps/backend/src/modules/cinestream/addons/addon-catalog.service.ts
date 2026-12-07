import { Injectable, Logger } from '@nestjs/common';
import type {
  NormalizedAddonCatalogItem,
  StremioMetaPreview,
} from '@cinematch/cinestream-addon-types';
import { PrismaService } from '../../../prisma/prisma.service';
import { AddonCacheService } from './addon-cache.service';
import { AddonManagerService, type ResolvedActiveAddon } from './addon-manager.service';
import { AddonSecurityService } from './addon-security.service';
import { StremioCompatibilityService } from './stremio-compatibility.service';

const CATALOG_CACHE_TTL_MS = 5 * 60_000;

export interface AggregatedAddonCatalogShelf {
  id: string;
  addonId: string;
  addonKey: string;
  addonName: string;
  title: string;
  items: Array<
    NormalizedAddonCatalogItem & {
      contentId: number | null;
      tmdbRating: number | null;
      effectiveBrAge: number | null;
    }
  >;
}

@Injectable()
export class AddonCatalogService {
  private readonly logger = new Logger(AddonCatalogService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly addonManager: AddonManagerService,
    private readonly stremio: StremioCompatibilityService,
    private readonly security: AddonSecurityService,
    private readonly cache: AddonCacheService,
  ) {}

  private async fetchSingleCatalog(
    addon: ResolvedActiveAddon,
    catalogType: string,
    catalogId: string,
    extra: Record<string, string>,
    userId: string | null,
  ): Promise<NormalizedAddonCatalogItem[]> {
    const cacheKey = `${catalogType}:${catalogId}:${JSON.stringify(extra)}`;
    const cached = this.cache.get<NormalizedAddonCatalogItem[]>(addon.id, 'catalog', cacheKey);
    if (cached) return cached;

    let metas: StremioMetaPreview[] = [];

    if (addon.protocol === 'CINESTREAM_NATIVE' && addon.nativeHandler?.getCatalog) {
      metas = await addon.nativeHandler.getCatalog(
        { type: catalogType, id: catalogId, extra },
        { userId, country: 'BR' },
      );
    } else if (addon.manifestUrl) {
      const url = this.stremio.buildResourceUrl(
        addon.manifestUrl,
        'catalog',
        catalogType,
        catalogId,
        extra,
      );
      const data = await this.security.fetchJsonSafely<{ metas?: StremioMetaPreview[] }>(url);
      metas = Array.isArray(data?.metas) ? data.metas : [];
    }

    const normalized = this.stremio.normalizeCatalogItems(addon.addonKey, addon.name, metas);
    this.cache.set(addon.id, 'catalog', cacheKey, normalized, CATALOG_CACHE_TTL_MS);
    return normalized;
  }

  async getAggregatedCatalogs(
    userId: string | null,
    params: { type?: 'ALL' | 'MOVIE' | 'SERIES'; q?: string; addonId?: string },
  ): Promise<{
    shelves: AggregatedAddonCatalogShelf[];
    searchResults?: AggregatedAddonCatalogShelf['items'];
    errors: Array<{ addonId: string; addonName: string; message: string }>;
  }> {
    const activeAddons = await this.addonManager.getActiveAddonsForExecution(userId);
    const filteredAddons = params.addonId
      ? activeAddons.filter((a) => a.id === params.addonId)
      : activeAddons;

    const targetStremioType =
      params.type === 'MOVIE' ? 'movie' : params.type === 'SERIES' ? 'series' : null;
    const searchQuery = params.q?.trim();

    const tasks: Array<{
      addon: ResolvedActiveAddon;
      catalogType: string;
      catalogId: string;
      catalogTitle: string;
      promise: Promise<NormalizedAddonCatalogItem[]>;
    }> = [];

    for (const addon of filteredAddons) {
      const catalogs = Array.isArray(addon.manifest.catalogs) ? addon.manifest.catalogs : [];
      for (const cat of catalogs.slice(0, 4)) {
        if (cat.type !== 'movie' && cat.type !== 'series') continue;
        if (targetStremioType && cat.type !== targetStremioType) continue;

        const supportsSearch = Boolean(
          cat.extra?.some((e) => e.name === 'search') || cat.extraSupported?.includes('search'),
        );
        const requiresSearch = Boolean(
          cat.extra?.some((e) => e.name === 'search' && e.isRequired) ||
            cat.extraRequired?.includes('search'),
        );

        if (requiresSearch && !searchQuery) continue;
        if (searchQuery && !supportsSearch) continue;

        const extra: Record<string, string> = {};
        if (searchQuery) extra.search = searchQuery;

        tasks.push({
          addon,
          catalogType: cat.type,
          catalogId: cat.id,
          catalogTitle: cat.name ? `${cat.name} · ${addon.name}` : addon.name,
          promise: this.fetchSingleCatalog(addon, cat.type, cat.id, extra, userId),
        });
      }
    }

    const settled = await Promise.allSettled(tasks.map((t) => t.promise));
    const rawItemsAll: NormalizedAddonCatalogItem[] = [];
    const errors: Array<{ addonId: string; addonName: string; message: string }> = [];

    const rawShelves: Array<{
      id: string;
      addonId: string;
      addonKey: string;
      addonName: string;
      title: string;
      items: NormalizedAddonCatalogItem[];
    }> = [];

    settled.forEach((res, idx) => {
      const meta = tasks[idx];
      if (res.status === 'fulfilled') {
        if (res.value.length > 0) {
          rawItemsAll.push(...res.value);
          rawShelves.push({
            id: `${meta.addon.id}:${meta.catalogType}:${meta.catalogId}`,
            addonId: meta.addon.id,
            addonKey: meta.addon.addonKey,
            addonName: meta.addon.name,
            title: meta.catalogTitle,
            items: res.value.slice(0, 20),
          });
        }
      } else {
        const msg =
          res.reason instanceof Error ? res.reason.message : 'Falha ao consultar catálogo.';
        this.logger.warn(`Catálogo ${meta.addon.addonKey} falhou: ${msg}`);
        errors.push({
          addonId: meta.addon.id,
          addonName: meta.addon.name,
          message: msg,
        });
      }
    });

    // Correspondência com catálogo oficial do CineMatch (preservando metadados oficiais)
    const imdbIds = [...new Set(rawItemsAll.map((i) => i.imdbId).filter((v): v is string => Boolean(v)))];
    const tmdbIds = [...new Set(rawItemsAll.map((i) => i.tmdbId).filter((v): v is number => Boolean(v)))];

    const matchedContents =
      imdbIds.length > 0 || tmdbIds.length > 0
        ? await this.prisma.content.findMany({
            where: {
              OR: [
                ...(imdbIds.length > 0 ? [{ imdbId: { in: imdbIds } }] : []),
                ...(tmdbIds.length > 0 ? [{ tmdbId: { in: tmdbIds } }] : []),
              ],
            },
            select: {
              id: true,
              tmdbId: true,
              imdbId: true,
              type: true,
              originalTitle: true,
              posterPath: true,
              backdropPath: true,
              tmdbRating: true,
              effectiveBrAge: true,
              translations: {
                where: { language: { in: ['pt-BR', 'pt'] } },
                select: { language: true, title: true, overview: true },
              },
            },
          })
        : [];

    const byImdb = new Map<string, (typeof matchedContents)[number]>();
    const byTmdb = new Map<string, (typeof matchedContents)[number]>();
    for (const c of matchedContents) {
      if (c.imdbId) byImdb.set(c.imdbId.toLowerCase(), c);
      byTmdb.set(`${c.type}:${c.tmdbId}`, c);
    }

    const enrichItem = (item: NormalizedAddonCatalogItem) => {
      const match =
        (item.imdbId ? byImdb.get(item.imdbId.toLowerCase()) : undefined) ??
        (item.tmdbId ? byTmdb.get(`${item.type}:${item.tmdbId}`) : undefined);
      const ptTr =
        match?.translations.find((t) => t.language === 'pt-BR') ?? match?.translations[0];

      return {
        ...item,
        title: ptTr?.title || match?.originalTitle || item.title,
        overview: ptTr?.overview || item.overview,
        contentId: match?.id ?? null,
        tmdbRating: match?.tmdbRating ?? null,
        effectiveBrAge: match?.effectiveBrAge ?? null,
      };
    };

    const shelves: AggregatedAddonCatalogShelf[] = rawShelves.map((shelf) => ({
      ...shelf,
      items: shelf.items.map(enrichItem),
    }));

    if (searchQuery) {
      const seen = new Set<string>();
      const dedupedSearch: AggregatedAddonCatalogShelf['items'] = [];
      for (const shelf of shelves) {
        for (const item of shelf.items) {
          const dedupeKey = item.contentId
            ? `c:${item.contentId}`
            : `${item.type}:${item.externalId}`;
          if (seen.has(dedupeKey)) continue;
          seen.add(dedupeKey);
          dedupedSearch.push(item);
        }
      }
      return { shelves, searchResults: dedupedSearch, errors };
    }

    return { shelves, errors };
  }
}
