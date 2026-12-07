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

const CATALOG_CACHE_TTL_MS = 15 * 60_000;
const CATALOG_FETCH_TIMEOUT_MS = 18_000;

const STREAMING_CATALOG_LOGOS: Readonly<Record<string, { name: string; logoUrl: string; order: number }>> = {
  'streaming.nfx': {
    name: 'Netflix',
    logoUrl: 'https://image.tmdb.org/t/p/w92/pbpMk2JmcoNnQwx5JGpXngfoWtp.jpg',
    order: 1,
  },
  'streaming.amp': {
    name: 'Prime Video',
    logoUrl: 'https://image.tmdb.org/t/p/w92/pvske1MyAoymrs5bguRfVqYiM9a.jpg',
    order: 2,
  },
  'streaming.dnp': {
    name: 'Disney+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/97yvRBw1GzX7fXprcF80er19ot.jpg',
    order: 3,
  },
  'streaming.hbm': {
    name: 'HBO Max',
    logoUrl: 'https://image.tmdb.org/t/p/w92/jbe4gVSfRlbPTdESXhEKpornsfu.jpg',
    order: 4,
  },
  'streaming.atp': {
    name: 'Apple TV+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/2E03IAZsX4ZaUqM7tXlctEPMGWS.jpg',
    order: 5,
  },
  'streaming.pmp': {
    name: 'Paramount+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/h5DcR0J2EESLitnhR8xLG1QymTE.jpg',
    order: 6,
  },
  'streaming.gop': {
    name: 'Globoplay',
    logoUrl: 'https://image.tmdb.org/t/p/w92/7rwgEs15tFwyR9NPQ5vpzxTj19Q.jpg',
    order: 7,
  },
  'streaming.cru': {
    name: 'Crunchyroll',
    logoUrl: 'https://image.tmdb.org/t/p/w92/fzN5Jok5Ig1eJ7gyNGoMhnLSCfh.jpg',
    order: 8,
  },
};

export interface AddonStreamingServiceOption {
  catalogId: string;
  name: string;
  addonId: string;
  logoUrl: string | null;
  types: Array<'MOVIE' | 'SERIES'>;
}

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

  private isTransientCatalogError(err: unknown): boolean {
    const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
    return (
      msg.includes('timeout') ||
      msg.includes('aborted') ||
      msg.includes('http 502') ||
      msg.includes('http 503') ||
      msg.includes('http 504')
    );
  }

  private formatCatalogErrorMessage(err: unknown): string {
    const raw = err instanceof Error ? err.message : 'Falha ao consultar catálogo.';
    const lower = raw.toLowerCase();
    if (lower.includes('aborted') || lower.includes('timeout')) {
      return 'Tempo limite esgotado ao consultar o add-on. Tente novamente.';
    }
    return raw;
  }

  private async fetchSingleCatalog(
    addon: ResolvedActiveAddon,
    catalogType: string,
    catalogId: string,
    extra: Record<string, string>,
    userId: string | null,
    retryOnTransient = false,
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
      let data: { metas?: StremioMetaPreview[] } | undefined;
      try {
        data = await this.security.fetchJsonSafely<{ metas?: StremioMetaPreview[] }>(
          url,
          CATALOG_FETCH_TIMEOUT_MS,
        );
      } catch (firstErr) {
        if (!retryOnTransient || !this.isTransientCatalogError(firstErr)) {
          throw firstErr;
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
        data = await this.security.fetchJsonSafely<{ metas?: StremioMetaPreview[] }>(
          url,
          CATALOG_FETCH_TIMEOUT_MS,
        );
      }
      metas = Array.isArray(data?.metas) ? data.metas : [];
    }

    const normalized = this.stremio.normalizeCatalogItems(addon.addonKey, addon.name, metas);
    this.cache.set(addon.id, 'catalog', cacheKey, normalized, CATALOG_CACHE_TTL_MS);
    return normalized;
  }

  private extractStreamingServices(
    addons: ResolvedActiveAddon[],
    typeFilter?: 'ALL' | 'MOVIE' | 'SERIES',
  ): AddonStreamingServiceOption[] {
    const byId = new Map<
      string,
      {
        catalogId: string;
        name: string;
        addonId: string;
        logoUrl: string | null;
        order: number;
        types: Set<'MOVIE' | 'SERIES'>;
      }
    >();

    for (const addon of addons) {
      const catalogs = Array.isArray(addon.manifest.catalogs) ? addon.manifest.catalogs : [];
      for (const cat of catalogs) {
        if (cat.type !== 'movie' && cat.type !== 'series') continue;
        if (!cat.id.startsWith('streaming.')) continue;

        const known = STREAMING_CATALOG_LOGOS[cat.id];
        const mappedType: 'MOVIE' | 'SERIES' = cat.type === 'movie' ? 'MOVIE' : 'SERIES';
        const existing = byId.get(cat.id);
        if (existing) {
          existing.types.add(mappedType);
          continue;
        }

        byId.set(cat.id, {
          catalogId: cat.id,
          name: known?.name || cat.name?.trim() || cat.id.replace(/^streaming\./, '').toUpperCase(),
          addonId: addon.id,
          logoUrl: known?.logoUrl ?? null,
          order: known?.order ?? 999,
          types: new Set([mappedType]),
        });
      }
    }

    const result: Array<AddonStreamingServiceOption & { order: number }> = [];
    for (const entry of byId.values()) {
      if (typeFilter === 'MOVIE' && !entry.types.has('MOVIE')) continue;
      if (typeFilter === 'SERIES' && !entry.types.has('SERIES')) continue;
      result.push({
        catalogId: entry.catalogId,
        name: entry.name,
        addonId: entry.addonId,
        logoUrl: entry.logoUrl,
        types: Array.from(entry.types),
        order: entry.order,
      });
    }

    result.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'pt-BR'));
    return result.map(({ order: _order, ...rest }) => rest);
  }

  async getAggregatedCatalogs(
    userId: string | null,
    params: { type?: 'ALL' | 'MOVIE' | 'SERIES'; q?: string; addonId?: string; catalogId?: string },
  ): Promise<{
    shelves: AggregatedAddonCatalogShelf[];
    streamingServices: AddonStreamingServiceOption[];
    searchResults?: AggregatedAddonCatalogShelf['items'];
    errors: Array<{ addonId: string; addonName: string; message: string }>;
  }> {
    const activeAddons = await this.addonManager.getActiveAddonsForExecution(userId);
    const filteredAddons = params.addonId
      ? activeAddons.filter((a) => a.id === params.addonId)
      : activeAddons;

    const streamingServices = this.extractStreamingServices(filteredAddons, params.type);

    const targetStremioType =
      params.type === 'MOVIE' ? 'movie' : params.type === 'SERIES' ? 'series' : null;
    const searchQuery = params.q?.trim();
    const requestedCatalogId = params.catalogId?.trim() || undefined;

    const tasks: Array<{
      addon: ResolvedActiveAddon;
      catalogType: string;
      catalogId: string;
      catalogTitle: string;
      promise: Promise<NormalizedAddonCatalogItem[]>;
    }> = [];

    for (const addon of filteredAddons) {
      const catalogs = Array.isArray(addon.manifest.catalogs) ? addon.manifest.catalogs : [];
      const matchingCatalogs = catalogs.filter((cat) => {
        if (cat.type !== 'movie' && cat.type !== 'series') return false;
        if (targetStremioType && cat.type !== targetStremioType) return false;

        const supportsSearch = Boolean(
          cat.extra?.some((e) => e.name === 'search') || cat.extraSupported?.includes('search'),
        );
        const requiresSearch = Boolean(
          cat.extra?.some((e) => e.name === 'search' && e.isRequired) ||
            cat.extraRequired?.includes('search'),
        );

        if (searchQuery) {
          return supportsSearch;
        }
        if (requiresSearch) return false;
        if (requestedCatalogId) {
          return cat.id === requestedCatalogId;
        }
        return !cat.id.startsWith('streaming.');
      });

      const nameCounts = new Map<string, number>();
      for (const cat of matchingCatalogs) {
        const key = (cat.name ?? cat.id).trim().toLowerCase();
        nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
      }

      let selectedCatalogs = matchingCatalogs;
      if (!requestedCatalogId && !searchQuery) {
        if (targetStremioType) {
          selectedCatalogs = matchingCatalogs.slice(0, 2);
        } else {
          const pickedMovie = matchingCatalogs.find((c) => c.type === 'movie');
          const pickedSeries = matchingCatalogs.find((c) => c.type === 'series');
          selectedCatalogs = [pickedMovie, pickedSeries].filter(
            (c): c is NonNullable<typeof c> => Boolean(c),
          );
        }
      } else if (searchQuery) {
        selectedCatalogs = matchingCatalogs.slice(0, 2);
      }

      for (const cat of selectedCatalogs) {
        const extra: Record<string, string> = {};
        if (searchQuery) extra.search = searchQuery;

        const baseName =
          cat.id.startsWith('streaming.') && STREAMING_CATALOG_LOGOS[cat.id]?.name
            ? STREAMING_CATALOG_LOGOS[cat.id].name
            : cat.name;
        const dupName = baseName
          ? (nameCounts.get((cat.name ?? cat.id).trim().toLowerCase()) ?? 0) > 1
          : false;
        const typeSuffix = cat.type === 'movie' ? 'Filmes' : 'Séries';
        const catalogTitle = baseName
          ? dupName
            ? `${baseName} (${typeSuffix}) · ${addon.name}`
            : `${baseName} · ${addon.name}`
          : addon.name;

        tasks.push({
          addon,
          catalogType: cat.type,
          catalogId: cat.id,
          catalogTitle,
          promise: this.fetchSingleCatalog(
            addon,
            cat.type,
            cat.id,
            extra,
            userId,
            Boolean(requestedCatalogId),
          ),
        });
      }
    }

    const settled = await Promise.allSettled(tasks.map((t) => t.promise));
    const rawItemsAll: NormalizedAddonCatalogItem[] = [];
    const succeededAddonIds = new Set<string>();
    const rawErrorsByAddon = new Map<string, { addonId: string; addonName: string; message: string }>();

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
        succeededAddonIds.add(meta.addon.id);
        const typeFilteredItems =
          params.type === 'MOVIE'
            ? res.value.filter((item) => item.type === 'MOVIE')
            : params.type === 'SERIES'
              ? res.value.filter((item) => item.type === 'SERIES')
              : res.value;
        if (typeFilteredItems.length > 0) {
          rawItemsAll.push(...typeFilteredItems);
          rawShelves.push({
            id: `${meta.addon.id}:${meta.catalogType}:${meta.catalogId}`,
            addonId: meta.addon.id,
            addonKey: meta.addon.addonKey,
            addonName: meta.addon.name,
            title: meta.catalogTitle,
            items: typeFilteredItems.slice(0, 20),
          });
        }
      } else {
        const msg = this.formatCatalogErrorMessage(res.reason);
        this.logger.warn(`Catálogo ${meta.addon.addonKey} (${meta.catalogId}) falhou: ${msg}`);
        if (!rawErrorsByAddon.has(meta.addon.id)) {
          rawErrorsByAddon.set(meta.addon.id, {
            addonId: meta.addon.id,
            addonName: meta.addon.name,
            message: msg,
          });
        }
      }
    });

    const errors = Array.from(rawErrorsByAddon.values()).filter(
      (err) => !succeededAddonIds.has(err.addonId),
    );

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
      return { shelves, streamingServices, searchResults: dedupedSearch, errors };
    }

    return { shelves, streamingServices, errors };
  }
}
