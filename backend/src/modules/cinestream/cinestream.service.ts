import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { ContentType, Prisma } from '@claquet/database';
import {
  EXCLUDED_REALITY_VARIETY_WHERE,
  hasExcludedRealityGenre,
  isContentUnreleased,
  toContentCardDto,
} from '../../common/content-helpers';
import { RedisService } from '../../common/redis.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { AddonManagerService } from './addons/addon-manager.service';
import { AddonSecurityService } from './addons/addon-security.service';
import { StremioCompatibilityService } from './addons/stremio-compatibility.service';
import { ProviderManagerService } from './provider-manager.service';
import type {
  StreamingMediaType,
  StreamingProviderCatalogMatch,
  StreamingSeasonInfo,
} from './contracts/streaming-provider.contract';
import type {
  CinestreamCatalogQueryDto,
  CinestreamTitleQueryDto,
  UpsertCinestreamProgressDto,
} from './cinestream.dto';

export interface CinestreamPlaybackProgressItemDto {
  userId: string;
  contentId: number;
  type: ContentType;
  title: string;
  posterPath: string | null;
  backdropPath: string | null;
  seasonNumber?: number;
  episodeNumber?: number;
  positionSeconds: number;
  durationSeconds: number;
  completed: boolean;
  dismissedAt?: string | null;
  updatedAt: string;
  seriesCompletionPercent?: number;
  watchedEpisodesCount?: number;
  totalAiredEpisodes?: number;
  seriesStatus?: 'WATCHING' | 'WANT_TO_WATCH' | 'PAUSED' | 'COMPLETED' | 'ABANDONED' | null;
}

export interface CinestreamCatalogItemDto {
  id: number;
  tmdbId: number;
  type: ContentType;
  title: string;
  originalTitle: string;
  overview: string | null;
  releaseYear: number | null;
  releaseDate: string | null;
  runtimeMinutes: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  tmdbRating: number | null;
  imdbRating: number | null;
  effectiveBrAge: number | null;
  genres: Array<{ id: number; name: string }>;
  hasDirectPlayback: boolean;
  hasPtBrSubtitles: boolean;
  hasPtBrAudio: boolean;
  officialLinksCount: number;
  trailerKey?: string | null;
}

interface RawVideoCandidate {
  site?: string | null;
  key?: string | null;
  name?: string | null;
  kind?: string | null;
  type?: string | null;
  language?: string | null;
  iso_639_1?: string | null;
  iso_3166_1?: string | null;
}

function pickBestYoutubeTrailer(videos: RawVideoCandidate[]): {
  key: string;
  name: string | null;
  language: string | null;
  kind: string | null;
} | null {
  const yt = videos.filter(
    (v) => v && v.key && (!v.site || String(v.site).toLowerCase() === 'youtube'),
  );
  if (yt.length === 0) return null;

  const scoreVideo = (v: RawVideoCandidate): number => {
    const lang = String(
      v.language ?? (v.iso_639_1 && v.iso_3166_1 ? `${v.iso_639_1}-${v.iso_3166_1}` : v.iso_639_1 ?? ''),
    ).toLowerCase();
    const kind = String(v.kind ?? v.type ?? '').toLowerCase();
    const isPt = lang === 'pt-br' || lang === 'pt';
    const isEn = lang === 'en-us' || lang === 'en';
    const isTrailer = kind.includes('trailer');
    const isTeaser = kind.includes('teaser');
    if (isPt && isTrailer) return 100;
    if (isPt && isTeaser) return 90;
    if (isPt) return 80;
    if (isEn && isTrailer) return 70;
    if (isEn && isTeaser) return 60;
    if (isEn) return 50;
    if (isTrailer) return 40;
    return 10;
  };

  const sorted = [...yt].sort((a, b) => scoreVideo(b) - scoreVideo(a));
  const best = sorted[0];
  if (!best?.key) return null;
  const langVal =
    best.language ??
    (best.iso_639_1 && best.iso_3166_1
      ? `${best.iso_639_1}-${best.iso_3166_1}`
      : best.iso_639_1 ?? null);
  return {
    key: String(best.key),
    name: best.name ?? null,
    language: langVal ?? null,
    kind: (best.kind ?? best.type ?? null) as string | null,
  };
}

export interface CinestreamCatalogShelfDto {
  id: string;
  title: string;
  subtitle?: string;
  items: CinestreamCatalogItemDto[];
}

const TMDB_STREAMING_SERVICES: Readonly<
  Record<string, { name: string; providerId: number }>
> = {
  'streaming.nfx': { name: 'Netflix', providerId: 8 },
  'streaming.amp': { name: 'Prime Video', providerId: 119 },
  'streaming.dnp': { name: 'Disney+', providerId: 337 },
  'streaming.hbm': { name: 'HBO Max', providerId: 1899 },
  'streaming.atp': { name: 'Apple TV+', providerId: 350 },
  'streaming.pmp': { name: 'Paramount+', providerId: 531 },
  'streaming.gop': { name: 'Globoplay', providerId: 307 },
  'streaming.cru': { name: 'Crunchyroll', providerId: 283 },
};

export type CinestreamTitleTrailerResponse =
  | {
      kind: 'stream';
      url: string;
      title: string;
      source: 'streailer';
      youtubeFallbackKeys: string[];
    }
  | {
      kind: 'youtube';
      youtubeFallbackKeys: string[];
      tmdbTrailer: {
        key: string;
        name: string | null;
        language: string | null;
        kind: string | null;
      } | null;
    };

const STREAILER_TIMEOUT_MS = 3000;

function isYoutubeWatchUrl(rawUrl: string): boolean {
  return /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(rawUrl.trim());
}

function collectYoutubeKeys(videos: RawVideoCandidate[]): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const v of videos) {
    if (!v || !v.key) continue;
    if (v.site && String(v.site).toLowerCase() !== 'youtube') continue;
    const key = String(v.key).trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

@Injectable()
export class CinestreamService {
  private readonly streamingCatalogCache = new Map<
    string,
    { expiresAt: number; shelves: CinestreamCatalogShelfDto[]; hero: CinestreamCatalogItemDto | null }
  >();
  private readonly streamingCatalogInFlight = new Map<
    string,
    Promise<{ shelves: CinestreamCatalogShelfDto[]; hero: CinestreamCatalogItemDto | null }>
  >();
  private static readonly MAX_STREAMING_CATALOG_CACHE = 80;

  constructor(
    private readonly prisma: PrismaService,
    private readonly providerManager: ProviderManagerService,
    @Optional() private readonly catalogService?: CatalogService,
    @Optional() private readonly addonManager?: AddonManagerService,
    @Optional() private readonly addonSecurity?: AddonSecurityService,
    @Optional() private readonly stremio?: StremioCompatibilityService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private buildDirectMatchMap(matches: StreamingProviderCatalogMatch[]) {
    const map = new Map<
      string,
      { hasDirectPlayback: boolean; hasPtBrSubtitles: boolean; hasPtBrAudio: boolean }
    >();
    for (const match of matches) {
      if (!match.hasDirectPlayback) continue;
      const key = `${match.type}:${match.tmdbId}`;
      const prev = map.get(key);
      map.set(key, {
        hasDirectPlayback: true,
        hasPtBrSubtitles: Boolean(prev?.hasPtBrSubtitles || match.hasPtBrSubtitles),
        hasPtBrAudio: Boolean(prev?.hasPtBrAudio || match.hasPtBrAudio),
      });
    }
    return map;
  }

  private toCatalogItem(
    content: Parameters<typeof toContentCardDto>[0] & {
      backdropPath?: string | null;
      _count?: { availability: number };
    },
    directMap: Map<
      string,
      { hasDirectPlayback: boolean; hasPtBrSubtitles: boolean; hasPtBrAudio: boolean }
    >,
  ): CinestreamCatalogItemDto {
    const card = toContentCardDto(content, null, [], 'pt-BR');
    const directInfo = directMap.get(`${card.type}:${card.tmdbId}`);
    return {
      id: card.id,
      tmdbId: card.tmdbId,
      type: card.type,
      title: card.title,
      originalTitle: card.originalTitle,
      overview: card.overview,
      releaseYear: card.releaseYear,
      releaseDate: card.releaseDate,
      runtimeMinutes: card.runtimeMinutes,
      posterPath: card.posterPath,
      backdropPath: content.backdropPath ?? null,
      tmdbRating: card.tmdbRating,
      imdbRating: card.imdbRating,
      effectiveBrAge: card.effectiveBrAge,
      genres: card.genres,
      hasDirectPlayback: directInfo?.hasDirectPlayback ?? false,
      hasPtBrSubtitles: directInfo?.hasPtBrSubtitles ?? false,
      hasPtBrAudio: directInfo?.hasPtBrAudio ?? false,
      officialLinksCount: content._count?.availability ?? 0,
    };
  }

  private prioritizeDirectPtBr(items: CinestreamCatalogItemDto[]): CinestreamCatalogItemDto[] {
    return [...items].sort((a, b) => {
      const aDirectPt = Number(a.hasDirectPlayback && a.hasPtBrSubtitles);
      const bDirectPt = Number(b.hasDirectPlayback && b.hasPtBrSubtitles);
      if (bDirectPt !== aDirectPt) return bDirectPt - aDirectPt;

      const aDirect = Number(a.hasDirectPlayback);
      const bDirect = Number(b.hasDirectPlayback);
      if (bDirect !== aDirect) return bDirect - aDirect;

      return 0;
    });
  }

  private async fetchTmdbStreamingShelves(
    streamingCatalogId: string,
    typeFilter: 'MOVIE' | 'SERIES' | undefined,
    limit: number,
  ): Promise<{ shelves: CinestreamCatalogShelfDto[]; hero: CinestreamCatalogItemDto | null }> {
    const cacheKey = `${streamingCatalogId}:${typeFilter ?? 'ALL'}:${limit}`;
    const redisKey = `cinestream:streaming:${cacheKey}`;
    const cached = this.streamingCatalogCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { shelves: cached.shelves, hero: cached.hero };
    }
    const remoteCached = await this.redis?.getJson<{
      shelves: CinestreamCatalogShelfDto[];
      hero: CinestreamCatalogItemDto | null;
    }>(redisKey);
    if (remoteCached) {
      this.streamingCatalogCache.set(cacheKey, {
        expiresAt: Date.now() + 15 * 60_000,
        shelves: remoteCached.shelves,
        hero: remoteCached.hero,
      });
      return remoteCached;
    }

    const existingFlight = this.streamingCatalogInFlight.get(cacheKey);
    if (existingFlight) {
      return existingFlight;
    }

    const service = TMDB_STREAMING_SERVICES[streamingCatalogId];
    const apiKey = process.env.TMDB_API_KEY?.trim();
    if (!service || !apiKey) {
      return { shelves: [], hero: null };
    }

    const flight = (async () => {

    const fetchType = async (
      kind: 'MOVIE' | 'SERIES',
    ): Promise<CinestreamCatalogItemDto[]> => {
      const mediaPath = kind === 'MOVIE' ? 'movie' : 'tv';
      const isBearer = apiKey.startsWith('eyJ');
      const authParam = isBearer ? '' : `api_key=${encodeURIComponent(apiKey)}&`;
      const url = `https://api.themoviedb.org/3/discover/${mediaPath}?${authParam}language=pt-BR&watch_region=BR&with_watch_providers=${service.providerId}&without_genres=10764,10767&sort_by=popularity.desc&page=1`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5_000);
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: isBearer ? { Authorization: `Bearer ${apiKey}` } : undefined,
        });
        if (!res.ok) return [];
        const data = (await res.json()) as {
          results?: Array<{
            id?: number;
            title?: string;
            name?: string;
            overview?: string;
            poster_path?: string | null;
            backdrop_path?: string | null;
            release_date?: string;
            first_air_date?: string;
            vote_average?: number;
            popularity?: number;
            genre_ids?: number[];
          }>;
        };
        const rows = (data.results ?? []).filter((r) => {
          if (typeof r.id !== 'number') return false;
          const gids = Array.isArray(r.genre_ids) ? r.genre_ids : [];
          return !gids.includes(10764) && !gids.includes(10767);
        });
        const slicedRows = rows.slice(0, limit);
        const tmdbIds = slicedRows.map((r) => r.id as number);
        const existing = await this.prisma.content.findMany({
          where: { tmdbId: { in: tmdbIds }, type: kind },
          select: { id: true, tmdbId: true, effectiveBrAge: true },
        });
        const byTmdbId = new Map(existing.map((c) => [c.tmdbId, c]));

        const missingIds = tmdbIds.filter((tid) => !byTmdbId.has(tid));
        if (missingIds.length > 0 && this.catalogService) {
          for (let i = 0; i < missingIds.length; i += 4) {
            const chunk = missingIds.slice(i, i + 4);
            await Promise.all(
              chunk.map((tid) =>
                this.catalogService!.syncFromTmdb(kind, tid, {
                  skipEpisodes: true,
                  skipDetailReturn: true,
                }).catch(() => null),
              ),
            );
          }
          const refreshed = await this.prisma.content.findMany({
            where: { tmdbId: { in: missingIds }, type: kind },
            select: { id: true, tmdbId: true, effectiveBrAge: true },
          });
          for (const c of refreshed) {
            byTmdbId.set(c.tmdbId, c);
          }
        }

        return slicedRows
          .map((r): CinestreamCatalogItemDto | null => {
            const matched = byTmdbId.get(r.id as number);
            if (!matched) return null;
            const dateStr = kind === 'MOVIE' ? r.release_date : r.first_air_date;
            return {
              id: matched.id,
              tmdbId: r.id as number,
              type: kind,
              title: (kind === 'MOVIE' ? r.title : r.name) || 'Sem título',
              originalTitle: (kind === 'MOVIE' ? r.title : r.name) || 'Sem título',
              overview: r.overview || null,
              posterPath: r.poster_path || null,
              backdropPath: r.backdrop_path || null,
              releaseDate: dateStr || null,
              releaseYear: dateStr ? Number(dateStr.slice(0, 4)) || null : null,
              runtimeMinutes: null,
              tmdbRating: typeof r.vote_average === 'number' ? r.vote_average : null,
              imdbRating: null,
              effectiveBrAge: matched.effectiveBrAge ?? null,
              genres: [],
              hasDirectPlayback: true,
              hasPtBrAudio: false,
              hasPtBrSubtitles: false,
              officialLinksCount: 0,
            };
          })
          .filter((item): item is CinestreamCatalogItemDto => item !== null);
      } catch {
        return [];
      } finally {
        clearTimeout(timer);
      }
    };

    const shelves: CinestreamCatalogShelfDto[] = [];
    const [movies, series] = await Promise.all([
      typeFilter !== 'SERIES' ? fetchType('MOVIE') : Promise.resolve([]),
      typeFilter !== 'MOVIE' ? fetchType('SERIES') : Promise.resolve([]),
    ]);

    const todayUtc = new Date().toISOString().slice(0, 10);
    const isItemUnreleased = (item: CinestreamCatalogItemDto): boolean =>
      Boolean(item.releaseDate && item.releaseDate.slice(0, 10) > todayUtc);

    const releasedMovies = movies.filter((m) => !isItemUnreleased(m));
    const releasedSeries = series.filter((s) => !isItemUnreleased(s));
    const upcomingStreaming = [
      ...movies.filter(isItemUnreleased),
      ...series.filter(isItemUnreleased),
    ];

    if (releasedMovies.length > 0) {
      shelves.push({
        id: `${streamingCatalogId}-movies`,
        title: `${service.name} · Filmes`,
        subtitle: `Catálogo ${service.name} no Brasil`,
        items: releasedMovies,
      });
    }
    if (releasedSeries.length > 0) {
      shelves.push({
        id: `${streamingCatalogId}-series`,
        title: `${service.name} · Séries`,
        subtitle: `Catálogo ${service.name} no Brasil`,
        items: releasedSeries,
      });
    }
    if (upcomingStreaming.length > 0) {
      shelves.push({
        id: 'upcoming',
        title: 'Em Breve',
        subtitle: `Próximas estreias ${service.name} no Brasil`,
        items: upcomingStreaming,
      });
    }

    const hero = releasedMovies[0] ?? releasedSeries[0] ?? null;
    if (this.streamingCatalogCache.size >= CinestreamService.MAX_STREAMING_CATALOG_CACHE) {
      const oldestKey = this.streamingCatalogCache.keys().next().value;
      if (oldestKey !== undefined) this.streamingCatalogCache.delete(oldestKey);
    }
    this.streamingCatalogCache.set(cacheKey, {
      expiresAt: Date.now() + 15 * 60_000,
      shelves,
      hero,
    });
    void this.redis?.setJson(redisKey, { shelves, hero }, 15 * 60);
    return { shelves, hero };
    })();

    this.streamingCatalogInFlight.set(cacheKey, flight);
    try {
      return await flight;
    } finally {
      this.streamingCatalogInFlight.delete(cacheKey);
    }
  }

  async getCatalog(userId: string | null, query: CinestreamCatalogQueryDto) {
    const typeFilter = query.type && query.type !== 'ALL' ? query.type : undefined;
    const allProviders = this.providerManager.listProviders();
    const activeDirectProviders = allProviders.filter(
      (p) => p.kind === 'DIRECT_PLAYBACK' && p.configured,
    );
    const searchQ = query.q?.trim();
    const forceTmdbCatalog = query.source === 'tmdb';

    if (forceTmdbCatalog && query.streamingCatalogId && !searchQ) {
      const [streamingResult, genresRaw] = await Promise.all([
        this.fetchTmdbStreamingShelves(query.streamingCatalogId, typeFilter, query.limit ?? 14),
        this.prisma.genre.findMany({ orderBy: { name: 'asc' } }),
      ]);
      return {
        hero: streamingResult.hero,
        shelves: streamingResult.shelves,
        searchResults: undefined,
        genres: genresRaw.filter((g) => !hasExcludedRealityGenre([g.id])),
        providers: allProviders,
        selectedProviderId: 'tmdb',
        providerErrors: [],
      };
    }

    if (activeDirectProviders.length === 0 && !forceTmdbCatalog) {
      const genresRaw = await this.prisma.genre.findMany({ orderBy: { name: 'asc' } });
      return {
        hero: null,
        shelves: [],
        searchResults: searchQ ? [] : undefined,
        genres: genresRaw.filter((g) => !hasExcludedRealityGenre([g.id])),
        providers: allProviders,
        selectedProviderId: null,
        providerErrors: [],
      };
    }

    const selectedProviderHealth =
      (query.providerId
        ? activeDirectProviders.find((p) => p.id === query.providerId)
        : undefined) ?? activeDirectProviders[0];
    const selectedProvider = selectedProviderHealth
      ? this.providerManager.getProvider(selectedProviderHealth.id)
      : undefined;
    const catalogMode = forceTmdbCatalog
      ? 'TMDB_ON_DEMAND'
      : (selectedProvider?.catalogMode ?? 'LISTED');

    let availableTmdbIds: number[] = [];
    let providerSearch: {
      items: StreamingProviderCatalogMatch[];
      providerErrors: Array<{ providerId: string; providerName: string; message: string }>;
    } = { items: [], providerErrors: [] };

    if (catalogMode === 'LISTED') {
      providerSearch = await this.providerManager.searchAcrossProviders({
        query: searchQ,
        type: typeFilter,
        limit: 200,
        providerId: selectedProviderHealth.id,
      });

      availableTmdbIds = [
        ...new Set(
          providerSearch.items
            .filter((m) => m.hasDirectPlayback && Number.isInteger(m.tmdbId) && m.tmdbId > 0)
            .map((m) => m.tmdbId),
        ),
      ];

      if (availableTmdbIds.length === 0) {
        const genresRaw = await this.prisma.genre.findMany({ orderBy: { name: 'asc' } });
        return {
          hero: null,
          shelves: [],
          searchResults: searchQ ? [] : undefined,
          genres: genresRaw.filter((g) => !hasExcludedRealityGenre([g.id])),
          providers: allProviders,
          selectedProviderId: selectedProviderHealth?.id ?? (forceTmdbCatalog ? 'tmdb' : null),
          providerErrors: providerSearch.providerErrors,
        };
      }
    }

    const baseWhere = {
      ...EXCLUDED_REALITY_VARIETY_WHERE,
      ...(typeFilter ? { type: typeFilter } : {}),
      ...(query.genreId ? { genres: { some: { genreId: query.genreId } } } : {}),
      ...(catalogMode === 'LISTED'
        ? { tmdbId: { in: availableTmdbIds } }
        : { tmdbId: { gt: 0 } }),
    };

    const catalogSelect = {
      id: true,
      type: true,
      tmdbId: true,
      originalTitle: true,
      releaseYear: true,
      releaseDate: true,
      status: true,
      runtimeMinutes: true,
      posterPath: true,
      backdropPath: true,
      tmdbRating: true,
      tmdbVoteCount: true,
      imdbRating: true,
      effectiveBrAge: true,
      translations: {
        where: { language: { in: ['pt-BR', 'pt', 'en-US', 'en'] } },
        select: { language: true, title: true, overview: true },
      },
      genres: { select: { genre: { select: { id: true, name: true } } } },
      _count: {
        select: {
          availability: {
            where: { country: 'BR', webUrl: { not: null } },
          },
        },
      },
    };

    const page = Math.max(1, query.page ?? 1);
    const skipOffset = (page - 1) * query.limit;
    const todayEndUtc = new Date();
    todayEndUtc.setUTCHours(23, 59, 59, 999);

    const [
      trendingRows,
      popularMoviesRows,
      popularSeriesRows,
      recentRows,
      upcomingRows,
      actionScifiRows,
      searchRows,
      genresRaw,
      userWatchedGenreWeights,
      watchlistRows,
    ] = await Promise.all([
      this.prisma.content.findMany({
        where: baseWhere,
        select: catalogSelect,
        skip: skipOffset,
        take: query.limit,
        orderBy: [{ tmdbPopularity: 'desc' }, { id: 'asc' }],
      }),
      typeFilter === 'SERIES'
        ? Promise.resolve([])
        : this.prisma.content.findMany({
            where: {
              ...EXCLUDED_REALITY_VARIETY_WHERE,
              type: 'MOVIE',
              ...(query.genreId ? { genres: { some: { genreId: query.genreId } } } : {}),
              ...(catalogMode === 'LISTED'
                ? { tmdbId: { in: availableTmdbIds } }
                : { tmdbId: { gt: 0 } }),
            },
            select: catalogSelect,
            skip: skipOffset,
            take: query.limit,
            orderBy: [{ tmdbPopularity: 'desc' }, { tmdbRating: 'desc' }],
          }),
      typeFilter === 'MOVIE'
        ? Promise.resolve([])
        : this.prisma.content.findMany({
            where: {
              ...EXCLUDED_REALITY_VARIETY_WHERE,
              type: 'SERIES',
              ...(query.genreId ? { genres: { some: { genreId: query.genreId } } } : {}),
              ...(catalogMode === 'LISTED'
                ? { tmdbId: { in: availableTmdbIds } }
                : { tmdbId: { gt: 0 } }),
            },
            select: catalogSelect,
            skip: skipOffset,
            take: query.limit,
            orderBy: [{ tmdbRating: 'desc' }, { tmdbPopularity: 'desc' }],
          }),
      this.prisma.content.findMany({
        where: {
          ...baseWhere,
          releaseDate: { not: null, lte: todayEndUtc },
        },
        select: catalogSelect,
        skip: skipOffset,
        take: query.limit,
        orderBy: [{ releaseDate: 'desc' }, { tmdbPopularity: 'desc' }],
      }),
      this.prisma.content.findMany({
        where: {
          ...baseWhere,
          releaseDate: { gt: todayEndUtc },
        },
        select: catalogSelect,
        skip: skipOffset,
        take: query.limit,
        orderBy: [{ releaseDate: 'asc' }, { tmdbPopularity: 'desc' }],
      }),
      forceTmdbCatalog && !query.genreId
        ? this.prisma.content.findMany({
            where: {
              ...baseWhere,
              genres: { some: { genreId: { in: [28, 878, 10759] } } },
            },
            select: catalogSelect,
            skip: skipOffset,
            take: query.limit,
            orderBy: [{ tmdbPopularity: 'desc' }, { tmdbRating: 'desc' }],
          })
        : Promise.resolve([]),
      searchQ
        ? this.prisma.content.findMany({
            where: {
              ...baseWhere,
              OR: [
                { originalTitle: { contains: searchQ, mode: 'insensitive' } },
                { translations: { some: { title: { contains: searchQ, mode: 'insensitive' } } } },
              ],
            },
            select: catalogSelect,
            take: 24,
            orderBy: [{ tmdbPopularity: 'desc' }, { id: 'asc' }],
          })
        : Promise.resolve([]),
      this.prisma.genre.findMany({ orderBy: { name: 'asc' } }),
      userId
        ? this.prisma.tasteWeight.findMany({
            where: {
              dimension: 'GENRE',
              profile: { userId, isActive: true },
            },
            orderBy: { learnedWeight: 'desc' },
            take: 5,
            select: { refKey: true },
          })
        : Promise.resolve([]),
      userId && forceTmdbCatalog
        ? this.prisma.content.findMany({
            where: {
              ...baseWhere,
              userContents: {
                some: {
                  userId,
                  inWishlist: true,
                  isWatched: false,
                },
              },
            },
            select: catalogSelect,
            skip: skipOffset,
            take: query.limit,
            orderBy: [{ updatedAt: 'desc' }, { tmdbPopularity: 'desc' }],
          })
        : Promise.resolve([]),
    ]);

    const directMap = this.buildDirectMatchMap(providerSearch.items);

    const directTmdbIds = providerSearch.items
      .filter((m) => m.hasDirectPlayback && m.hasPtBrSubtitles)
      .map((m) => m.tmdbId);

    const directCatalogRows =
      directTmdbIds.length > 0
        ? await this.prisma.content.findMany({
            where: {
              ...baseWhere,
              tmdbId: { in: directTmdbIds },
            },
            select: catalogSelect,
            take: query.limit,
          })
        : [];

    let recommendedRows: typeof trendingRows = [];
    if (userId) {
      const preferredGenreIds = userWatchedGenreWeights
        .map((w) => Number(w.refKey))
        .filter((n) => Number.isFinite(n) && !hasExcludedRealityGenre([n]));

      recommendedRows = await this.prisma.content.findMany({
        where: {
          ...baseWhere,
          ...(preferredGenreIds.length > 0
            ? { genres: { some: { genreId: { in: preferredGenreIds } } } }
            : {}),
          userContents: { none: { userId, isWatched: true } },
        },
        select: catalogSelect,
        take: query.limit,
        orderBy: [{ tmdbRating: 'desc' }, { tmdbPopularity: 'desc' }],
      });
    }

    const unreleasedById = new Map<number, (typeof trendingRows)[number]>();
    const mapAndFilter = (
      rows: typeof trendingRows,
      options?: { allowUnreleased?: boolean; collectUnreleased?: boolean },
    ) => {
      const allowUnreleased = options?.allowUnreleased ?? false;
      const collectUnreleased = options?.collectUnreleased ?? !allowUnreleased;
      const eligibleRows = allowUnreleased
        ? rows
        : rows.filter((r) => {
            if (isContentUnreleased(r.status, r.releaseDate)) {
              if (collectUnreleased && !unreleasedById.has(r.id)) {
                unreleasedById.set(r.id, r);
              }
              return false;
            }
            return true;
          });
      const mapped = eligibleRows
        .map((r) => {
          const item = this.toCatalogItem(r, directMap);
          if (catalogMode === 'TMDB_ON_DEMAND' && !item.hasDirectPlayback) {
            return { ...item, hasDirectPlayback: true };
          }
          return item;
        })
        .filter((item) =>
          catalogMode === 'LISTED'
            ? directMap.has(`${item.type}:${item.tmdbId}`) && item.hasDirectPlayback
            : item.hasDirectPlayback,
        );
      const sorted = this.prioritizeDirectPtBr(mapped);
      return query.onlyPtBrSubtitles
        ? sorted.filter((item) => item.hasDirectPlayback && item.hasPtBrSubtitles)
        : sorted;
    };

    const directPtBrItems = mapAndFilter(directCatalogRows);
    const trendingItems = mapAndFilter(trendingRows);
    const popularMovies = mapAndFilter(popularMoviesRows);
    const popularSeries = mapAndFilter(popularSeriesRows);
    const recommendedItems = mapAndFilter(recommendedRows);
    const recentItems = mapAndFilter(recentRows);
    const actionScifiItems = mapAndFilter(actionScifiRows);
    const searchItems = mapAndFilter(searchRows, { allowUnreleased: true });
    const watchlistItems = mapAndFilter(watchlistRows, { allowUnreleased: true });

    for (const row of upcomingRows) {
      if (isContentUnreleased(row.status, row.releaseDate) && !unreleasedById.has(row.id)) {
        unreleasedById.set(row.id, row);
      }
    }
    const upcomingItems = mapAndFilter([...unreleasedById.values()], { allowUnreleased: true });

    const heroPool = [
      ...directPtBrItems,
      ...trendingItems.filter((i) => i.backdropPath),
      ...trendingItems,
    ];
    const hero = heroPool[0] ?? null;

    const shelves: CinestreamCatalogShelfDto[] = [];
    if (forceTmdbCatalog) {
      if (watchlistItems.length > 0) {
        const watchlistSubtitle =
          typeFilter === 'MOVIE'
            ? 'Filmes salvos na sua conta Claquet'
            : typeFilter === 'SERIES'
              ? 'Séries salvas na sua conta Claquet'
              : 'Filmes e séries salvos na sua conta Claquet';
        shelves.push({
          id: 'watchlist',
          title: 'Minha Lista',
          subtitle: watchlistSubtitle,
          items: watchlistItems,
        });
      }
      if (trendingItems.length > 0) {
        shelves.push({
          id: 'top10',
          title: page === 1 ? 'Top 10 · Tendências Hoje' : 'Tendências Hoje',
          items: page === 1 ? trendingItems.slice(0, 10) : trendingItems,
        });
      }
      if (recentItems.length > 0) {
        shelves.push({
          id: 'recent',
          title: 'Lançamentos Recentes',
          items: recentItems,
        });
      }
      if (!typeFilter) {
        if (popularMovies.length > 0) {
          shelves.push({
            id: 'popular-movies',
            title: 'Filmes Populares',
            items: popularMovies,
          });
        }
        if (popularSeries.length > 0) {
          shelves.push({
            id: 'popular-series',
            title: 'Séries Aclamadas',
            items: popularSeries,
          });
        }
      } else if (typeFilter === 'MOVIE') {
        if (popularMovies.length > 0) {
          shelves.push({
            id: 'popular-movies',
            title: 'Filmes Populares',
            items: popularMovies,
          });
        }
      } else {
        if (popularSeries.length > 0) {
          shelves.push({
            id: 'popular-series',
            title: 'Séries Aclamadas',
            items: popularSeries,
          });
        }
      }
      if (actionScifiItems.length > 0) {
        shelves.push({
          id: 'action-scifi',
          title: 'Ação e Ficção Científica',
          items: actionScifiItems,
        });
      }
      if (recommendedItems.length > 0) {
        shelves.push({
          id: 'recommended',
          title: 'Recomendados para Você',
          subtitle: 'Seleção personalizada com base no seu perfil de gosto no Claquet',
          items: recommendedItems,
        });
      }
      if (upcomingItems.length > 0) {
        shelves.push({
          id: 'upcoming',
          title: 'Em Breve',
          subtitle: 'Próximas estreias que chegam em breve ao catálogo',
          items: upcomingItems,
        });
      }
    } else {
      if (directPtBrItems.length > 0) {
        shelves.push({
          id: 'direct-ptbr',
          title: 'Pronto para assistir em PT-BR',
          subtitle: 'Títulos disponíveis neste provedor com legenda em português brasileiro confirmada',
          items: directPtBrItems,
        });
      }
      if (recommendedItems.length > 0) {
        shelves.push({
          id: 'recommended',
          title: 'Recomendados para você',
          subtitle: 'Seleção personalizada com base no seu perfil de gosto no Claquet',
          items: recommendedItems,
        });
      }
      if (trendingItems.length > 0) {
        shelves.push({
          id: 'trending',
          title: 'Em alta neste provedor',
          items: trendingItems,
        });
      }
      if (popularMovies.length > 0) {
        shelves.push({
          id: 'popular-movies',
          title: 'Filmes populares',
          items: popularMovies,
        });
      }
      if (popularSeries.length > 0) {
        shelves.push({
          id: 'popular-series',
          title: 'Séries populares',
          items: popularSeries,
        });
      }
      if (recentItems.length > 0) {
        shelves.push({
          id: 'recent',
          title: 'Adicionados recentemente',
          items: recentItems,
        });
      }
      if (upcomingItems.length > 0) {
        shelves.push({
          id: 'upcoming',
          title: 'Em Breve',
          subtitle: 'Próximas estreias que chegam em breve ao catálogo',
          items: upcomingItems,
        });
      }
    }

    let enrichedHero = hero;
    if (hero) {
      try {
        const dbVideos = await this.prisma.contentVideo.findMany({
          where: { contentId: hero.id },
          take: 10,
        });
        let best = pickBestYoutubeTrailer(dbVideos);
        if (!best && hero.tmdbId > 0) {
          const tmdbVideos = await this.fetchTmdbVideos(hero.tmdbId, hero.type);
          best = pickBestYoutubeTrailer(tmdbVideos);
        }
        if (best) {
          enrichedHero = { ...hero, trailerKey: best.key };
        }
      } catch {
        // Ignora falha não-crítica ao buscar trailer do Hero
      }
    }

    return {
      hero: enrichedHero,
      shelves,
      searchResults: searchQ ? searchItems : undefined,
      genres: genresRaw.filter((g) => !hasExcludedRealityGenre([g.id])),
      providers: allProviders,
      selectedProviderId: selectedProviderHealth?.id ?? (forceTmdbCatalog ? 'tmdb' : null),
      providerErrors: providerSearch.providerErrors,
    };
  }

  private async fetchTmdbVideos(tmdbId: number, type: StreamingMediaType | ContentType) {
    const apiKey = process.env.TMDB_API_KEY?.trim();
    if (!apiKey || tmdbId <= 0) return [];
    const mediaPath = type === 'SERIES' ? 'tv' : 'movie';
    const isBearer = apiKey.startsWith('eyJ');
    const authParam = isBearer ? '' : `api_key=${encodeURIComponent(apiKey)}&`;
    const url = `https://api.themoviedb.org/3/${mediaPath}/${tmdbId}/videos?${authParam}include_video_language=pt-BR,pt,en-US,en`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: isBearer ? { Authorization: `Bearer ${apiKey}` } : undefined,
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { results?: RawVideoCandidate[] };
      return Array.isArray(data.results) ? data.results : [];
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  async getTitleDetails(
    contentId: number,
    userId: string | null,
    query: CinestreamTitleQueryDto,
  ) {
    let detail: Record<string, unknown> & {
      id: number;
      tmdbId: number;
      type: StreamingMediaType;
      title: string;
      originalTitle: string;
    };

    if (this.catalogService) {
      detail = (await this.catalogService.getContentById(contentId, userId ?? undefined)) as never;
    } else {
      const content = await this.prisma.content.findUnique({
        where: { id: contentId },
        include: {
          translations: true,
          genres: { include: { genre: true } },
          videos: true,
        },
      });
      if (!content) {
        throw new NotFoundException('Conteúdo não encontrado.');
      }
      const card = toContentCardDto(content, null, [], 'pt-BR');
      detail = {
        ...card,
        backdropPath: content.backdropPath,
        videos: content.videos,
        credits: [],
      } as never;
    }

    const mediaQuery = {
      contentId: detail.id,
      tmdbId: detail.tmdbId,
      type: detail.type,
      title: detail.title,
      seasonNumber: query.season,
      episodeNumber: query.episode,
      country: 'BR',
    };

    const existingVideos = Array.isArray((detail as { videos?: RawVideoCandidate[] }).videos)
      ? ((detail as { videos?: RawVideoCandidate[] }).videos ?? [])
      : [];

    const [sourcesResult, seasonsResult, trailerStream] = await Promise.all([
      this.providerManager.getAggregatedSources(mediaQuery, {
        preferredProviderId: query.providerId,
        requirePtBrSubtitles: query.requirePtBrSubtitles,
      }),
      detail.type === 'SERIES'
        ? this.providerManager.getSeasonsAndEpisodes(mediaQuery)
        : Promise.resolve({ seasons: [] as StreamingSeasonInfo[], providerErrors: [] }),
      this.resolveStreailerTrailerStream(
        detail.type,
        (detail as { imdbId?: string | null }).imdbId ?? null,
        userId,
        collectYoutubeKeys(existingVideos),
      ),
    ]);

    let seasons = seasonsResult.seasons;
    const needsCatalogSeasons =
      detail.type === 'SERIES' &&
      (seasons.length === 0 ||
        seasons.some((s) => (s.episodeCount ?? 0) > 0 && s.episodes.length === 0));
    if (needsCatalogSeasons && this.catalogService) {
      try {
        const catalogSeasons = (await this.catalogService.getPublicSeasons(
          contentId,
          userId ?? undefined,
        )) as {
          seasons?: Array<{
            seasonNumber: number;
            name: string | null;
            airDate: string | null;
            episodeCount: number | null;
            posterPath: string | null;
            episodes: Array<{
              id?: number;
              episodeNumber: number;
              name: string | null;
              overview: string | null;
              airDate: string | null;
              runtimeMinutes: number | null;
              stillPath: string | null;
              tmdbRating: number | null;
            }>;
          }>;
        };
        if ((catalogSeasons.seasons?.length ?? 0) > 0) {
          seasons = (catalogSeasons.seasons ?? []).map((s) => ({
            seasonNumber: s.seasonNumber,
            name: s.name,
            airDate: s.airDate,
            episodeCount: s.episodeCount ?? s.episodes.length,
            posterPath: s.posterPath,
            episodes: s.episodes.map((ep) => ({
              id: ep.id,
              episodeNumber: ep.episodeNumber,
              name: ep.name ?? `Episódio ${ep.episodeNumber}`,
              overview: ep.overview,
              airDate: ep.airDate,
              runtimeMinutes: ep.runtimeMinutes,
              stillPath: ep.stillPath,
              tmdbRating: ep.tmdbRating,
            })),
          }));
        }
      } catch {
        // Mantém seasons atuais e aplica fallback numérico abaixo quando necessário
      }
    }

    if (detail.type === 'SERIES') {
      seasons = seasons.map((s) => {
        if (s.episodes.length === 0 && (s.episodeCount ?? 0) > 0) {
          const count = Math.min(Number(s.episodeCount), 200);
          return {
            ...s,
            episodes: Array.from({ length: count }, (_, idx) => ({
              episodeNumber: idx + 1,
              name: `Episódio ${idx + 1}`,
              overview: null,
              airDate: null,
              runtimeMinutes: null,
              stillPath: null,
              tmdbRating: null,
            })),
          };
        }
        return s;
      });
    }

    let bestTrailer = pickBestYoutubeTrailer(existingVideos);
    if (!bestTrailer && detail.tmdbId > 0) {
      const tmdbVideos = await this.fetchTmdbVideos(detail.tmdbId, detail.type);
      bestTrailer = pickBestYoutubeTrailer(tmdbVideos);
      if (bestTrailer && existingVideos.length === 0) {
        (detail as { videos?: unknown[] }).videos = tmdbVideos.map((v) => ({
          site: v.site ?? 'YouTube',
          key: v.key ?? '',
          name: v.name ?? null,
          kind: v.type ?? v.kind ?? null,
          language:
            v.iso_639_1 && v.iso_3166_1
              ? `${v.iso_639_1}-${v.iso_3166_1}`
              : (v.iso_639_1 ?? null),
        }));
      }
    }

    return {
      content: detail,
      trailer: bestTrailer,
      trailerStream: trailerStream?.kind === 'stream' ? trailerStream : null,
      seasons,
      sources: sourcesResult,
      providers: this.providerManager.listProviders(),
      providerErrors: [
        ...sourcesResult.providerErrors,
        ...seasonsResult.providerErrors,
      ],
    };
  }

  private async resolveStreailerTrailerStream(
    type: StreamingMediaType,
    imdbId: string | null,
    userId: string | null,
    youtubeFallbackKeys: string[],
  ): Promise<Extract<CinestreamTitleTrailerResponse, { kind: 'stream' }> | null> {
    if (!imdbId || !this.addonManager || !this.addonSecurity || !this.stremio) {
      return null;
    }

    try {
      const activeAddons = await this.addonManager.getActiveAddonsForExecution(userId);
      const streailer = activeAddons.find(
        (addon) =>
          addon.addonKey === 'global:streailer.ptbr' ||
          addon.manifest.id.toLowerCase().includes('streailer') ||
          addon.name.toLowerCase().includes('streailer'),
      );
      if (!streailer?.manifestUrl) return null;

      const stremioType = type === 'SERIES' ? 'series' : 'movie';
      const streamUrl = this.stremio.buildResourceUrl(
        streailer.manifestUrl,
        'stream',
        stremioType,
        imdbId,
      );
      const payload = await this.addonSecurity.fetchJsonSafely<{
        streams?: Array<{
          name?: string;
          title?: string;
          description?: string;
          url?: string;
          externalUrl?: string;
          ytId?: string;
        }>;
      }>(streamUrl, STREAILER_TIMEOUT_MS);

      const streams = Array.isArray(payload?.streams) ? payload.streams : [];
      const fallbackSet = new Set(youtubeFallbackKeys);
      for (const item of streams) {
        if (item?.ytId?.trim()) {
          fallbackSet.add(item.ytId.trim());
        }
      }
      const mergedFallbackKeys = Array.from(fallbackSet);

      for (const item of streams) {
        const rawUrl = item?.url?.trim();
        if (!rawUrl || !/^https?:\/\//i.test(rawUrl) || isYoutubeWatchUrl(rawUrl)) {
          continue;
        }
        return {
          kind: 'stream',
          url: rawUrl,
          title: (item.title || item.name || 'Trailer').trim(),
          source: 'streailer',
          youtubeFallbackKeys: mergedFallbackKeys,
        };
      }

      youtubeFallbackKeys.splice(0, youtubeFallbackKeys.length, ...mergedFallbackKeys);
      return null;
    } catch {
      return null;
    }
  }

  async getTitleTrailers(
    contentId: number,
    userId: string | null,
  ): Promise<CinestreamTitleTrailerResponse> {
    const content = await this.prisma.content.findUnique({
      where: { id: contentId },
      select: {
        id: true,
        tmdbId: true,
        imdbId: true,
        type: true,
        videos: true,
      },
    });
    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }

    let videoCandidates: RawVideoCandidate[] = Array.isArray(content.videos)
      ? (content.videos as RawVideoCandidate[])
      : [];
    if (videoCandidates.length === 0 && content.tmdbId > 0) {
      videoCandidates = await this.fetchTmdbVideos(content.tmdbId, content.type);
    }

    const tmdbTrailer = pickBestYoutubeTrailer(videoCandidates);
    const youtubeFallbackKeys = collectYoutubeKeys(videoCandidates);
    if (tmdbTrailer?.key && !youtubeFallbackKeys.includes(tmdbTrailer.key)) {
      youtubeFallbackKeys.unshift(tmdbTrailer.key);
    }

    const streailerStream = await this.resolveStreailerTrailerStream(
      content.type,
      content.imdbId ?? null,
      userId,
      youtubeFallbackKeys,
    );
    if (streailerStream) {
      return streailerStream;
    }

    return {
      kind: 'youtube',
      youtubeFallbackKeys,
      tmdbTrailer,
    };
  }

  private async findNextEpisodeForSeries(
    seriesId: number,
    seasonNumber: number,
    episodeNumber: number,
  ): Promise<{
    nextEpisode: { seasonNumber: number; episodeNumber: number } | null;
    hasCatalogEpisodes: boolean;
  }> {
    if (!this.prisma.season?.findMany) {
      return { nextEpisode: null, hasCatalogEpisodes: false };
    }

    const seasons = await this.prisma.season.findMany({
      where: { seriesId, seasonNumber: { gt: 0 } },
      orderBy: { seasonNumber: 'asc' },
      select: {
        seasonNumber: true,
        episodes: {
          orderBy: { episodeNumber: 'asc' },
          select: { episodeNumber: true, airDate: true },
        },
      },
    });

    const now = new Date();
    const airedEpisodes: Array<{ seasonNumber: number; episodeNumber: number }> = [];
    for (const season of seasons) {
      for (const ep of season.episodes) {
        if (!ep.airDate || ep.airDate > now) continue;
        airedEpisodes.push({
          seasonNumber: season.seasonNumber,
          episodeNumber: ep.episodeNumber,
        });
      }
    }

    if (airedEpisodes.length === 0) {
      return { nextEpisode: null, hasCatalogEpisodes: false };
    }

    const found = airedEpisodes.find(
      (ep) =>
        (ep.seasonNumber === seasonNumber && ep.episodeNumber > episodeNumber) ||
        ep.seasonNumber > seasonNumber,
    );

    return { nextEpisode: found ?? null, hasCatalogEpisodes: true };
  }

  private async findNextUnwatchedEpisodeForSeries(
    userId: string,
    seriesId: number,
    seasonNumber: number,
    episodeNumber: number,
  ): Promise<{
    nextEpisode: { seasonNumber: number; episodeNumber: number } | null;
    hasCatalogEpisodes: boolean;
  }> {
    if (!this.prisma.season?.findMany || !this.prisma.userEpisodeProgress?.findMany) {
      return this.findNextEpisodeForSeries(seriesId, seasonNumber, episodeNumber);
    }

    const seasons = await this.prisma.season.findMany({
      where: { seriesId, seasonNumber: { gt: 0 } },
      orderBy: { seasonNumber: 'asc' },
      select: {
        seasonNumber: true,
        episodes: {
          orderBy: { episodeNumber: 'asc' },
          select: { id: true, episodeNumber: true, airDate: true },
        },
      },
    });

    const now = new Date();
    const airedEpisodes: Array<{ id: number; seasonNumber: number; episodeNumber: number }> = [];
    for (const season of seasons) {
      for (const ep of season.episodes) {
        if (!ep.airDate || ep.airDate > now) continue;
        airedEpisodes.push({
          id: ep.id,
          seasonNumber: season.seasonNumber,
          episodeNumber: ep.episodeNumber,
        });
      }
    }

    if (airedEpisodes.length === 0) {
      return { nextEpisode: null, hasCatalogEpisodes: false };
    }

    const watchedRows = await this.prisma.userEpisodeProgress.findMany({
      where: {
        userId,
        episodeId: { in: airedEpisodes.map((e) => e.id) },
        watched: true,
      },
      select: { episodeId: true },
    });
    const watchedIds = new Set(watchedRows.map((r) => r.episodeId));

    const unwatchedAfter = airedEpisodes.find(
      (ep) =>
        !watchedIds.has(ep.id) &&
        ((ep.seasonNumber === seasonNumber && ep.episodeNumber > episodeNumber) ||
          ep.seasonNumber > seasonNumber),
    );
    const firstUnwatched = unwatchedAfter ?? airedEpisodes.find((ep) => !watchedIds.has(ep.id));

    return {
      nextEpisode: firstUnwatched
        ? {
            seasonNumber: firstUnwatched.seasonNumber,
            episodeNumber: firstUnwatched.episodeNumber,
          }
        : null,
      hasCatalogEpisodes: true,
    };
  }

  private toPlaybackProgressDto(row: {
    userId: string;
    contentId: number;
    mediaType: ContentType;
    title: string;
    posterPath: string | null;
    backdropPath: string | null;
    seasonNumber: number;
    episodeNumber: number;
    positionSeconds: number;
    durationSeconds: number;
    completed: boolean;
    dismissedAt?: Date | null;
    updatedAt: Date;
  }): CinestreamPlaybackProgressItemDto {
    return {
      userId: row.userId,
      contentId: row.contentId,
      type: row.mediaType,
      title: row.title,
      posterPath: row.posterPath ?? null,
      backdropPath: row.backdropPath ?? null,
      seasonNumber: row.seasonNumber > 0 ? row.seasonNumber : undefined,
      episodeNumber: row.episodeNumber > 0 ? row.episodeNumber : undefined,
      positionSeconds: row.positionSeconds,
      durationSeconds: row.durationSeconds,
      completed: row.completed,
      dismissedAt: row.dismissedAt ? row.dismissedAt.toISOString() : null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private compareProgressDesc(
    a: CinestreamPlaybackProgressItemDto,
    b: CinestreamPlaybackProgressItemDto,
  ): number {
    const diff = new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    if (diff !== 0) return diff;
    if (b.contentId !== a.contentId) return b.contentId - a.contentId;
    const seasonDiff = (b.seasonNumber ?? 0) - (a.seasonNumber ?? 0);
    if (seasonDiff !== 0) return seasonDiff;
    return (b.episodeNumber ?? 0) - (a.episodeNumber ?? 0);
  }

  async listPlaybackProgress(userId: string): Promise<{
    items: CinestreamPlaybackProgressItemDto[];
    continueWatching: CinestreamPlaybackProgressItemDto[];
    dismissedContentIds: number[];
  }> {
    const rows = await this.prisma.cineStreamPlaybackProgress.findMany({
      where: { userId },
      orderBy: [{ updatedAt: 'desc' }, { contentId: 'desc' }, { id: 'desc' }],
      take: 80,
    });

    const dismissedAtByContentId = new Map<number, Date>();
    for (const row of rows) {
      if (row.dismissedAt) {
        const prev = dismissedAtByContentId.get(row.contentId);
        if (!prev || row.dismissedAt > prev) {
          dismissedAtByContentId.set(row.contentId, row.dismissedAt);
        }
      }
    }

    const activeRows = rows.filter((row) => !row.dismissedAt && !dismissedAtByContentId.has(row.contentId));
    const items = activeRows
      .map((row) => this.toPlaybackProgressDto(row))
      .sort((a, b) => this.compareProgressDesc(a, b));
    const seenContentIds = new Set<number>();
    const continueWatching: CinestreamPlaybackProgressItemDto[] = [];

    for (const item of items) {
      if (seenContentIds.has(item.contentId)) continue;
      seenContentIds.add(item.contentId);
      if (item.type === 'MOVIE' && item.completed) continue;
      continueWatching.push(item);
      if (continueWatching.length >= 24) break;
    }

    if (typeof this.prisma.userSeries?.findMany === 'function') {
      const userSeriesRows = await this.prisma.userSeries.findMany({
        where: { userId },
        orderBy: { lastInteractionAt: 'desc' },
        take: 30,
        select: {
          seriesId: true,
          status: true,
          lastInteractionAt: true,
          series: {
            select: {
              content: {
                select: {
                  id: true,
                  originalTitle: true,
                  posterPath: true,
                  backdropPath: true,
                  translations: {
                    where: { language: { in: ['pt-BR', 'pt', 'en-US', 'en'] } },
                    select: { language: true, title: true },
                  },
                },
              },
              seasons: {
                where: { seasonNumber: { gt: 0 } },
                orderBy: { seasonNumber: 'asc' },
                select: {
                  seasonNumber: true,
                  episodes: {
                    orderBy: { episodeNumber: 'asc' },
                    select: {
                      id: true,
                      episodeNumber: true,
                      airDate: true,
                      userProgress: {
                        where: { userId, watched: true },
                        select: { episodeId: true },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      });

      const now = new Date();
      type SeriesSyncState = {
        status: 'WATCHING' | 'WANT_TO_WATCH' | 'PAUSED' | 'COMPLETED' | 'ABANDONED';
        watchedEpisodesCount: number;
        totalAiredEpisodes: number;
        completionPercent: number;
        nextEpisode: { seasonNumber: number; episodeNumber: number } | null;
        nextEpisodeAirDate: Date | null;
        title: string;
        posterPath: string | null;
        backdropPath: string | null;
        lastInteractionAt: Date;
      };
      const seriesStateMap = new Map<number, SeriesSyncState>();

      for (const us of userSeriesRows) {
        let watchedCount = 0;
        let totalAired = 0;
        let nextEpisode: { seasonNumber: number; episodeNumber: number } | null = null;
        let nextEpisodeAirDate: Date | null = null;

        for (const s of us.series?.seasons ?? []) {
          for (const ep of s.episodes ?? []) {
            if (!ep.airDate || ep.airDate > now) continue;
            totalAired += 1;
            const isWatched = (ep.userProgress?.length ?? 0) > 0;
            if (isWatched) {
              watchedCount += 1;
            } else if (!nextEpisode) {
              nextEpisode = { seasonNumber: s.seasonNumber, episodeNumber: ep.episodeNumber };
              nextEpisodeAirDate = ep.airDate;
            }
          }
        }

        const completionPercent =
          totalAired > 0 ? Math.round((watchedCount / totalAired) * 100) : 0;

        const c = us.series?.content;
        const ptTitle =
          c?.translations?.find((t) => t.language === 'pt-BR')?.title ??
          c?.translations?.[0]?.title ??
          c?.originalTitle ??
          '';

        seriesStateMap.set(us.seriesId, {
          status: us.status,
          watchedEpisodesCount: watchedCount,
          totalAiredEpisodes: totalAired,
          completionPercent,
          nextEpisode,
          nextEpisodeAirDate,
          title: ptTitle,
          posterPath: c?.posterPath ?? null,
          backdropPath: c?.backdropPath ?? null,
          lastInteractionAt: us.lastInteractionAt,
        });
      }

      const reconciled: CinestreamPlaybackProgressItemDto[] = [];
      const seenSeriesIds = new Set<number>();

      const pendingNextLookups = new Map<string, Promise<{ nextEpisode: { seasonNumber: number; episodeNumber: number } | null }>>();
      for (const item of continueWatching) {
        if (item.type === 'SERIES' && !seriesStateMap.has(item.contentId) && item.completed && item.seasonNumber && item.episodeNumber) {
          const key = `${item.contentId}:${item.seasonNumber}:${item.episodeNumber}`;
          if (!pendingNextLookups.has(key)) {
            pendingNextLookups.set(
              key,
              this.findNextEpisodeForSeries(item.contentId, item.seasonNumber, item.episodeNumber),
            );
          }
        }
      }
      const resolvedNextMap = new Map<string, { seasonNumber: number; episodeNumber: number } | null>();
      if (pendingNextLookups.size > 0) {
        const entries = Array.from(pendingNextLookups.entries());
        const results = await Promise.all(entries.map(([, p]) => p));
        entries.forEach(([k], idx) => {
          resolvedNextMap.set(k, results[idx]?.nextEpisode ?? null);
        });
      }

      for (const item of continueWatching) {
        if (item.type !== 'SERIES') {
          reconciled.push(item);
          continue;
        }
        seenSeriesIds.add(item.contentId);
        const state = seriesStateMap.get(item.contentId);
        if (!state) {
          if (item.completed && item.seasonNumber && item.episodeNumber) {
            const nextEpisode = resolvedNextMap.get(`${item.contentId}:${item.seasonNumber}:${item.episodeNumber}`) ?? null;
            if (nextEpisode) {
              reconciled.push({
                ...item,
                seasonNumber: nextEpisode.seasonNumber,
                episodeNumber: nextEpisode.episodeNumber,
                positionSeconds: 0,
                durationSeconds: 0,
                completed: false,
              });
            }
            continue;
          }
          reconciled.push(item);
          continue;
        }

        if (
          state.status === 'COMPLETED' ||
          state.status === 'ABANDONED' ||
          state.status === 'WANT_TO_WATCH'
        ) {
          continue;
        }

        if (!state.nextEpisode) {
          continue;
        }

        const baseWithMetrics: CinestreamPlaybackProgressItemDto = {
          ...item,
          seriesCompletionPercent: state.completionPercent,
          watchedEpisodesCount: state.watchedEpisodesCount,
          totalAiredEpisodes: state.totalAiredEpisodes,
          seriesStatus: state.status,
        };

        const curS = item.seasonNumber ?? 0;
        const curE = item.episodeNumber ?? 0;
        const isBehindNext =
          item.completed ||
          curS === 0 ||
          curS < state.nextEpisode.seasonNumber ||
          (curS === state.nextEpisode.seasonNumber && curE < state.nextEpisode.episodeNumber);
        if (isBehindNext) {
          reconciled.push({
            ...baseWithMetrics,
            seasonNumber: state.nextEpisode.seasonNumber,
            episodeNumber: state.nextEpisode.episodeNumber,
            positionSeconds: 0,
            durationSeconds: 0,
            completed: false,
          });
        } else {
          reconciled.push(baseWithMetrics);
        }
      }

      for (const [seriesId, state] of seriesStateMap.entries()) {
        if (seenSeriesIds.has(seriesId)) continue;
        if (state.status !== 'WATCHING' || !state.nextEpisode || !state.title) continue;
        const dismissedAt = dismissedAtByContentId.get(seriesId);
        if (dismissedAt && (!state.nextEpisodeAirDate || state.nextEpisodeAirDate <= dismissedAt)) {
          continue;
        }
        reconciled.push({
          userId,
          contentId: seriesId,
          type: 'SERIES',
          title: state.title,
          posterPath: state.posterPath,
          backdropPath: state.backdropPath,
          seasonNumber: state.nextEpisode.seasonNumber,
          episodeNumber: state.nextEpisode.episodeNumber,
          positionSeconds: 0,
          durationSeconds: 0,
          completed: false,
          updatedAt: state.lastInteractionAt.toISOString(),
          seriesCompletionPercent: state.completionPercent,
          watchedEpisodesCount: state.watchedEpisodesCount,
          totalAiredEpisodes: state.totalAiredEpisodes,
          seriesStatus: state.status,
        });
      }

      reconciled.sort((a, b) => this.compareProgressDesc(a, b));

      return {
        items,
        continueWatching: reconciled.slice(0, 24),
        dismissedContentIds: Array.from(dismissedAtByContentId.keys()),
      };
    }

    const fallbackFiltered: CinestreamPlaybackProgressItemDto[] = [];
    for (let i = 0; i < continueWatching.length; i += 1) {
      const item = continueWatching[i];
      if (
        item.type === 'SERIES' &&
        item.completed &&
        item.seasonNumber &&
        item.episodeNumber
      ) {
        const { nextEpisode } = await this.findNextEpisodeForSeries(
          item.contentId,
          item.seasonNumber,
          item.episodeNumber,
        );
        if (nextEpisode) {
          fallbackFiltered.push({
            ...item,
            seasonNumber: nextEpisode.seasonNumber,
            episodeNumber: nextEpisode.episodeNumber,
            positionSeconds: 0,
            durationSeconds: 0,
            completed: false,
          });
        }
        continue;
      }
      fallbackFiltered.push(item);
    }

    fallbackFiltered.sort((a, b) => this.compareProgressDesc(a, b));
    return {
      items,
      continueWatching: fallbackFiltered.slice(0, 24),
      dismissedContentIds: Array.from(dismissedAtByContentId.keys()),
    };
  }

  async upsertPlaybackProgress(
    userId: string,
    dto: UpsertCinestreamProgressDto,
  ): Promise<{ item: CinestreamPlaybackProgressItemDto }> {
    const exists = await this.prisma.content.findUnique({
      where: { id: dto.contentId },
      select: { id: true },
    });
    if (!exists) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }

    const seasonNumber = dto.type === 'SERIES' ? dto.seasonNumber : 0;
    const episodeNumber = dto.type === 'SERIES' ? dto.episodeNumber : 0;
    const isFinished =
      Boolean(dto.completed) ||
      (dto.durationSeconds > 0 && dto.positionSeconds / dto.durationSeconds >= 0.9);

    if (typeof this.prisma.cineStreamPlaybackProgress?.findUnique === 'function') {
      const existingProgress = await this.prisma.cineStreamPlaybackProgress.findUnique({
        where: {
          userId_contentId_seasonNumber_episodeNumber: {
            userId,
            contentId: dto.contentId,
            seasonNumber,
            episodeNumber,
          },
        },
      });
      if (existingProgress) {
        if (
          existingProgress.dismissedAt &&
          typeof dto.clientUpdatedAt === 'number' &&
          Number.isFinite(dto.clientUpdatedAt) &&
          dto.clientUpdatedAt <= existingProgress.dismissedAt.getTime()
        ) {
          return { item: this.toPlaybackProgressDto(existingProgress) };
        }
        if (
          typeof dto.clientUpdatedAt === 'number' &&
          Number.isFinite(dto.clientUpdatedAt) &&
          existingProgress.updatedAt.getTime() > dto.clientUpdatedAt + 2000
        ) {
          return { item: this.toPlaybackProgressDto(existingProgress) };
        }
        if (
          !dto.completed &&
          dto.positionSeconds <= 3 &&
          existingProgress.positionSeconds > 10 &&
          (existingProgress.completed || dto.durationSeconds === 0)
        ) {
          return { item: this.toPlaybackProgressDto(existingProgress) };
        }
      }
    }

    if (typeof this.prisma.cineStreamPlaybackProgress?.updateMany === 'function') {
      await this.prisma.cineStreamPlaybackProgress.updateMany({
        where: { userId, contentId: dto.contentId, dismissedAt: { not: null } },
        data: { dismissedAt: null },
      });
    }

    const saved = await this.prisma.cineStreamPlaybackProgress.upsert({
      where: {
        userId_contentId_seasonNumber_episodeNumber: {
          userId,
          contentId: dto.contentId,
          seasonNumber,
          episodeNumber,
        },
      },
      create: {
        userId,
        contentId: dto.contentId,
        mediaType: dto.type,
        title: dto.title,
        posterPath: dto.posterPath ?? null,
        backdropPath: dto.backdropPath ?? null,
        seasonNumber,
        episodeNumber,
        positionSeconds: dto.positionSeconds,
        durationSeconds: dto.durationSeconds,
        completed: isFinished,
        dismissedAt: null,
      },
      update: {
        mediaType: dto.type,
        title: dto.title,
        posterPath: dto.posterPath ?? null,
        backdropPath: dto.backdropPath ?? null,
        positionSeconds: dto.positionSeconds,
        durationSeconds: dto.durationSeconds,
        completed: isFinished,
        dismissedAt: null,
      },
    });

    const now = new Date();
    const parsedWatchedAt = dto.watchedAt ? new Date(dto.watchedAt) : null;
    const effectiveWatchedAt =
      parsedWatchedAt && !Number.isNaN(parsedWatchedAt.getTime()) ? parsedWatchedAt : now;
    const platformLabel = dto.platform?.trim() || 'Claquet TV+';

    if (dto.type === 'MOVIE' && isFinished) {
      if (
        typeof this.prisma.activity?.findFirst === 'function' &&
        typeof this.prisma.watchSession?.create === 'function' &&
        typeof this.prisma.activity?.create === 'function'
      ) {
        const windowStart = new Date(effectiveWatchedAt.getTime() - 30 * 60_000);
        const windowEnd = new Date(effectiveWatchedAt.getTime() + 30 * 60_000);
        const runCreate = async (tx: Prisma.TransactionClient | PrismaService) => {
          if ('$executeRaw' in tx && typeof tx.$executeRaw === 'function') {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cinestream:movie:${userId}:${dto.contentId}`}))`;
          }
          const existingActivity = await tx.activity.findFirst({
            where: {
              userId,
              contentId: dto.contentId,
              type: 'MOVIE_WATCHED',
              deletedAt: null,
              occurredAt: {
                gte: windowStart,
                lte: windowEnd,
              },
            },
            select: { id: true },
          });
          if (!existingActivity) {
            const session = await tx.watchSession.create({
              data: {
                userId,
                contentId: dto.contentId,
                status: 'FINISHED',
                watchedAt: effectiveWatchedAt,
                hasTime: true,
                note: platformLabel,
              },
              select: { id: true },
            });
            await tx.activity.create({
              data: {
                userId,
                type: 'MOVIE_WATCHED',
                contentId: dto.contentId,
                sessionId: session.id,
                occurredAt: effectiveWatchedAt,
                hasTime: true,
                note: platformLabel,
                metadata: {
                  platform: platformLabel,
                  source: 'cinestream',
                },
              },
            });
          }
        };
        if (typeof this.prisma.$transaction === 'function') {
          await this.prisma.$transaction((tx) => runCreate(tx));
        } else {
          await runCreate(this.prisma);
        }
      }

      if (this.prisma.userContent?.upsert) {
        await this.prisma.userContent.upsert({
          where: {
            userId_contentId: { userId, contentId: dto.contentId },
          },
          create: {
            userId,
            contentId: dto.contentId,
            isWatched: true,
            watchedAddedAt: now,
          },
          update: {
            isWatched: true,
          },
        });
      }
    }

    if (dto.type === 'SERIES' && isFinished && seasonNumber > 0 && episodeNumber > 0) {
      if (this.prisma.episode?.findFirst && this.prisma.userEpisodeProgress?.upsert) {
        const epRow = await this.prisma.episode.findFirst({
          where: {
            episodeNumber,
            season: {
              seriesId: dto.contentId,
              seasonNumber,
            },
          },
          select: { id: true, name: true },
        });
        if (epRow) {
          const epCode = `T${String(seasonNumber).padStart(2, '0')}E${String(episodeNumber).padStart(2, '0')}`;
          const epNote = epRow.name
            ? `${epCode} — ${epRow.name} · ${platformLabel}`
            : `${epCode} · ${platformLabel}`;
          await this.prisma.userEpisodeProgress.upsert({
            where: {
              userId_episodeId: { userId, episodeId: epRow.id },
            },
            create: {
              userId,
              episodeId: epRow.id,
              watched: true,
              watchedAt: effectiveWatchedAt,
            },
            update: {
              watched: true,
              watchedAt: effectiveWatchedAt,
            },
          });

          if (
            typeof this.prisma.activity?.findFirst === 'function' &&
            typeof this.prisma.watchSession?.create === 'function' &&
            typeof this.prisma.activity?.create === 'function'
          ) {
            const windowStart = new Date(effectiveWatchedAt.getTime() - 30 * 60_000);
            const windowEnd = new Date(effectiveWatchedAt.getTime() + 30 * 60_000);
            const runEpisodeCreate = async (tx: Prisma.TransactionClient | PrismaService) => {
              if ('$executeRaw' in tx && typeof tx.$executeRaw === 'function') {
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cinestream:ep:${userId}:${epRow.id}`}))`;
              }
              const existingActivity = await tx.activity.findFirst({
                where: {
                  userId,
                  episodeId: epRow.id,
                  type: 'EPISODE_WATCHED',
                  deletedAt: null,
                  occurredAt: {
                    gte: windowStart,
                    lte: windowEnd,
                  },
                },
                select: { id: true },
              });
              if (!existingActivity) {
                const session = await tx.watchSession.create({
                  data: {
                    userId,
                    contentId: dto.contentId,
                    status: 'FINISHED',
                    watchedAt: effectiveWatchedAt,
                    hasTime: true,
                    note: epNote,
                  },
                  select: { id: true },
                });
                await tx.activity.create({
                  data: {
                    userId,
                    type: 'EPISODE_WATCHED',
                    contentId: dto.contentId,
                    episodeId: epRow.id,
                    sessionId: session.id,
                    occurredAt: effectiveWatchedAt,
                    hasTime: true,
                    note: epNote,
                    metadata: {
                      platform: platformLabel,
                      seasonNumber,
                      episodeNumber,
                      episodeCode: epCode,
                      episodeTitle: epRow.name ?? null,
                      source: 'cinestream',
                    },
                  },
                });
              }
            };
            if (typeof this.prisma.$transaction === 'function') {
              await this.prisma.$transaction((tx) => runEpisodeCreate(tx));
            } else {
              await runEpisodeCreate(this.prisma);
            }
          }
        }
      }

      const { nextEpisode, hasCatalogEpisodes } = await this.findNextUnwatchedEpisodeForSeries(
        userId,
        dto.contentId,
        seasonNumber,
        episodeNumber,
      );

      if (nextEpisode) {
        const nextUpdatedAt = new Date(Math.max(now.getTime(), saved.updatedAt.getTime() + 10));
        const nextSaved = await this.prisma.cineStreamPlaybackProgress.upsert({
          where: {
            userId_contentId_seasonNumber_episodeNumber: {
              userId,
              contentId: dto.contentId,
              seasonNumber: nextEpisode.seasonNumber,
              episodeNumber: nextEpisode.episodeNumber,
            },
          },
          create: {
            userId,
            contentId: dto.contentId,
            mediaType: 'SERIES',
            title: dto.title,
            posterPath: dto.posterPath ?? null,
            backdropPath: dto.backdropPath ?? null,
            seasonNumber: nextEpisode.seasonNumber,
            episodeNumber: nextEpisode.episodeNumber,
            positionSeconds: 0,
            durationSeconds: 0,
            completed: false,
            dismissedAt: null,
            updatedAt: nextUpdatedAt,
          },
          update: {
            mediaType: 'SERIES',
            title: dto.title,
            posterPath: dto.posterPath ?? null,
            backdropPath: dto.backdropPath ?? null,
            dismissedAt: null,
            updatedAt: nextUpdatedAt,
          },
        });

        if (this.prisma.userSeries?.upsert) {
          await this.prisma.userSeries.upsert({
            where: {
              userId_seriesId: { userId, seriesId: dto.contentId },
            },
            create: {
              userId,
              seriesId: dto.contentId,
              status: 'WATCHING',
              statusSource: 'USER',
              lastInteractionAt: now,
              completedAt: null,
            },
            update: {
              status: 'WATCHING',
              completedAt: null,
              lastInteractionAt: now,
            },
          });
        }

        return { item: this.toPlaybackProgressDto(nextSaved) };
      }

      if (hasCatalogEpisodes) {
        if (this.prisma.userSeries?.upsert) {
          await this.prisma.userSeries.upsert({
            where: {
              userId_seriesId: { userId, seriesId: dto.contentId },
            },
            create: {
              userId,
              seriesId: dto.contentId,
              status: 'COMPLETED',
              statusSource: 'USER',
              lastInteractionAt: now,
              completedAt: now,
            },
            update: {
              status: 'COMPLETED',
              completedAt: now,
              lastInteractionAt: now,
            },
          });
        }
        if (this.prisma.userContent?.upsert) {
          await this.prisma.userContent.upsert({
            where: {
              userId_contentId: { userId, contentId: dto.contentId },
            },
            create: {
              userId,
              contentId: dto.contentId,
              isWatched: true,
              watchedAddedAt: now,
            },
            update: {
              isWatched: true,
            },
          });
        }
      }
    } else if (
      dto.type === 'SERIES' &&
      !isFinished &&
      dto.positionSeconds > 0 &&
      this.prisma.userSeries?.findUnique &&
      this.prisma.userSeries?.create
    ) {
      const existingUs = await this.prisma.userSeries.findUnique({
        where: { userId_seriesId: { userId, seriesId: dto.contentId } },
        select: { status: true },
      });
      if (!existingUs) {
        await this.prisma.userSeries.create({
          data: {
            userId,
            seriesId: dto.contentId,
            status: 'WATCHING',
            statusSource: 'USER',
            lastInteractionAt: now,
          },
        });
      }
    }

    return { item: this.toPlaybackProgressDto(saved) };
  }

  async deletePlaybackProgress(
    userId: string,
    contentId: number,
  ): Promise<{ removed: true; contentId: number; dismissedAt: string }> {
    const now = new Date();
    let updatedCount = 0;

    if (typeof this.prisma.cineStreamPlaybackProgress?.updateMany === 'function') {
      const updated = await this.prisma.cineStreamPlaybackProgress.updateMany({
        where: { userId, contentId },
        data: { dismissedAt: now },
      });
      updatedCount = updated?.count ?? 0;
    }

    if (
      updatedCount === 0 &&
      typeof this.prisma.cineStreamPlaybackProgress?.upsert === 'function' &&
      typeof this.prisma.content?.findUnique === 'function'
    ) {
      const content = await this.prisma.content.findUnique({
        where: { id: contentId },
        select: { id: true, type: true, originalTitle: true, posterPath: true, backdropPath: true },
      });
      if (content) {
        await this.prisma.cineStreamPlaybackProgress.upsert({
          where: {
            userId_contentId_seasonNumber_episodeNumber: {
              userId,
              contentId,
              seasonNumber: 0,
              episodeNumber: 0,
            },
          },
          create: {
            userId,
            contentId,
            mediaType: content.type,
            title: content.originalTitle,
            posterPath: content.posterPath ?? null,
            backdropPath: content.backdropPath ?? null,
            seasonNumber: 0,
            episodeNumber: 0,
            positionSeconds: 0,
            durationSeconds: 0,
            completed: false,
            dismissedAt: now,
          },
          update: {
            dismissedAt: now,
          },
        });
      }
    }

    // Evita que a reconciliação com userSeries ressuscite a série em Continuar Assistindo após remoção explícita
    if (typeof this.prisma.userSeries?.updateMany === 'function') {
      await this.prisma.userSeries.updateMany({
        where: { userId, seriesId: contentId, status: 'WATCHING' },
        data: { status: 'PAUSED' },
      });
    }
    return { removed: true, contentId, dismissedAt: now.toISOString() };
  }

  async getIntroMarkers(
    contentId: number,
    season = 0,
    episode = 0,
  ): Promise<{ introStartSec: number | null; introEndSec: number | null; sampleCount: number }> {
    const key = `cinestream:intro:${contentId}:${season}:${episode}`;
    const stored = await this.redis?.getJson<{
      introStartSec?: number;
      introEndSec?: number;
      sampleCount?: number;
    }>(key);

    if (
      !stored ||
      typeof stored.introStartSec !== 'number' ||
      typeof stored.introEndSec !== 'number'
    ) {
      return { introStartSec: null, introEndSec: null, sampleCount: 0 };
    }

    return {
      introStartSec: stored.introStartSec,
      introEndSec: stored.introEndSec,
      sampleCount: typeof stored.sampleCount === 'number' ? stored.sampleCount : 1,
    };
  }

  async upsertIntroMarkers(
    contentId: number,
    dto: {
      seasonNumber?: number;
      episodeNumber?: number;
      introStartSec: number;
      introEndSec: number;
    },
  ): Promise<{ introStartSec: number; introEndSec: number; sampleCount: number }> {
    if (
      dto.introStartSec < 0 ||
      dto.introEndSec > 600 ||
      dto.introStartSec >= dto.introEndSec
    ) {
      throw new BadRequestException('Intervalo de abertura inválido (0 <= início < fim <= 600).');
    }

    const season = dto.seasonNumber ?? 0;
    const episode = dto.episodeNumber ?? 0;
    const key = `cinestream:intro:${contentId}:${season}:${episode}`;

    const existing = await this.redis?.getJson<{
      starts?: number[];
      ends?: number[];
    }>(key);

    const starts = [...(Array.isArray(existing?.starts) ? existing.starts : []), dto.introStartSec].slice(-50);
    const ends = [...(Array.isArray(existing?.ends) ? existing.ends : []), dto.introEndSec].slice(-50);

    const median = (nums: number[]) => {
      const sorted = [...nums].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const val = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
      return Math.round(val * 10) / 10;
    };

    const introStartSec = median(starts);
    const introEndSec = median(ends);
    const sampleCount = starts.length;

    await this.redis?.setJson(
      key,
      { starts, ends, introStartSec, introEndSec, sampleCount },
      30 * 24 * 60 * 60,
    );

    return { introStartSec, introEndSec, sampleCount };
  }
}
