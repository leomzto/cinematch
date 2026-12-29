import {
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ContentType, Prisma, ProductionStatus } from '@claquet/database';
import {
  computeEffectiveRating,
  normalizeCertificationToBrAge,
} from '@claquet/shared';
import {
  EXCLUDED_REALITY_VARIETY_WHERE,
  EXCLUDED_TV_GENRE_IDS,
  hasExcludedRealityGenre,
  resolveLocalizedTranslation,
  toContentCardDto,
} from '../../common/content-helpers';
import { RedisService } from '../../common/redis.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { PopularContentsQueryDto } from './catalog.dto';
import {
  TmdbClient,
  type TmdbMovieDetails,
  type TmdbSeriesDetails,
  type TmdbWatchProviderCountry,
} from './tmdb.client';
import { WatchmodeService } from './watchmode.service';

export function mapTmdbProductionStatus(raw: string | null | undefined): ProductionStatus {
  if (!raw) return 'UNKNOWN';
  switch (raw.trim().toLowerCase()) {
    case 'rumored':
      return 'RUMORED';
    case 'planned':
      return 'PLANNED';
    case 'in production':
      return 'IN_PRODUCTION';
    case 'post production':
      return 'POST_PRODUCTION';
    case 'released':
      return 'RELEASED';
    case 'returning series':
      return 'RETURNING';
    case 'ended':
      return 'ENDED';
    case 'canceled':
    case 'cancelled':
      return 'CANCELED';
    case 'pilot':
      return 'PILOT';
    default:
      return 'UNKNOWN';
  }
}

export function computeEffectiveBrAge(
  originCountries: string[],
  certifications: Array<{ country: string; brEquivalentAge: number | null }>,
): number | null {
  const mapped = certifications.filter(
    (c): c is { country: string; brEquivalentAge: number } =>
      typeof c.brEquivalentAge === 'number',
  );
  if (mapped.length === 0) {
    return null;
  }

  // Priority 1: BR official certification
  const brCert = mapped.find((c) => c.country.toUpperCase() === 'BR');
  if (brCert) {
    return brCert.brEquivalentAge;
  }

  // Priority 2: Origin country certification
  for (const origin of originCountries) {
    const match = mapped.find((c) => c.country.toUpperCase() === origin.toUpperCase());
    if (match) {
      return match.brEquivalentAge;
    }
  }

  // Priority 3: US certification
  const usCert = mapped.find((c) => c.country.toUpperCase() === 'US');
  if (usCert) {
    return usCert.brEquivalentAge;
  }

  // Priority 4: Any other mapped certification (deterministic alphabetical order)
  const sorted = [...mapped].sort((a, b) => a.country.localeCompare(b.country));
  return sorted[0]?.brEquivalentAge ?? null;
}

function parseDateOnly(raw: string | null | undefined): Date | null {
  if (!raw || raw.trim().length < 10) return null;
  const parsed = new Date(`${raw.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tmdb: TmdbClient,
    private readonly redis: RedisService,
    @Optional() private readonly watchmodeService?: WatchmodeService,
  ) {}

  async getGenres() {
    const cached = await this.redis.getJson<Array<{ id: number; name: string }>>('catalog:genres:v2');
    if (cached && cached.length > 0) {
      return cached.filter((g) => !hasExcludedRealityGenre([g.id]));
    }

    let genres = await this.prisma.genre.findMany({
      where: { id: { notIn: [...EXCLUDED_TV_GENRE_IDS] } },
      orderBy: { name: 'asc' },
    });
    if (genres.length === 0 && this.tmdb.isConfigured()) {
      const [movieGenres, seriesGenres] = await Promise.all([
        this.tmdb.getGenres('MOVIE'),
        this.tmdb.getGenres('SERIES'),
      ]);
      const combined = [...(movieGenres ?? []), ...(seriesGenres ?? [])].filter(
        (g) => !hasExcludedRealityGenre([g.id]),
      );
      if (combined.length > 0) {
        const unique = new Map<number, string>();
        for (const g of combined) {
          unique.set(g.id, g.name);
        }
        for (const [id, name] of unique.entries()) {
          await this.prisma.genre.upsert({
            where: { id },
            update: { name },
            create: { id, name },
          });
        }
        genres = await this.prisma.genre.findMany({
          where: { id: { notIn: [...EXCLUDED_TV_GENRE_IDS] } },
          orderBy: { name: 'asc' },
        });
      }
    }

    const filtered = genres.filter((g) => !hasExcludedRealityGenre([g.id]));
    if (filtered.length > 0) {
      await this.redis.setJson('catalog:genres:v2', filtered, 3600);
    }
    return filtered;
  }

  async getProviders() {
    if (this.watchmodeService) {
      return this.watchmodeService.getOfficialSources();
    }

    return this.prisma.streamingProvider.findMany({
      where: { isWatchmode: true },
      orderBy: { name: 'asc' },
    });
  }

  async syncFromTmdb(
    type: ContentType,
    tmdbId: number,
    options?: { skipEpisodes?: boolean; skipDetailReturn?: boolean },
  ) {
    if (this.tmdb.isConfigured()) {
      if (type === 'MOVIE') {
        const details = await this.tmdb.getMovieDetails(tmdbId, 'pt-BR');
        if (details) {
          const saved = await this.upsertMovieFromTmdb(details);
          if (options?.skipDetailReturn) {
            return { id: saved.id } as Awaited<ReturnType<CatalogService['getContentById']>>;
          }
          return this.getContentById(saved.id);
        }
      } else {
        const details = await this.tmdb.getSeriesDetails(tmdbId, 'pt-BR');
        if (details) {
          const saved = await this.upsertSeriesFromTmdb(
            details,
            options?.skipEpisodes ?? false,
          );
          if (options?.skipDetailReturn) {
            return { id: saved.id } as Awaited<ReturnType<CatalogService['getContentById']>>;
          }
          return this.getContentById(saved.id);
        }
      }
    }

    // Graceful DB cache fallback when TMDB is unavailable or unconfigured
    const existing = await this.prisma.content.findUnique({
      where: { type_tmdbId: { type, tmdbId } },
      select: { id: true },
    });
    if (existing) {
      if (options?.skipDetailReturn) {
        return {
          id: existing.id,
          syncSource: 'DB_CACHE_FALLBACK' as const,
        } as unknown as Awaited<ReturnType<CatalogService['getContentById']>>;
      }
      const detail = await this.getContentById(existing.id);
      return { ...detail, syncSource: 'DB_CACHE_FALLBACK' as const };
    }

    throw new ServiceUnavailableException(
      'Catálogo externo TMDB indisponível e conteúdo não encontrado em cache local.',
    );
  }

  private async upsertMovieFromTmdb(details: TmdbMovieDetails) {
    const releaseDate = parseDateOnly(details.release_date);
    const releaseYear = releaseDate ? releaseDate.getUTCFullYear() : null;
    const originCountries =
      details.origin_country && details.origin_country.length > 0
        ? details.origin_country.map((c) => c.toUpperCase())
        : (details.production_countries ?? [])
            .map((c) => c.iso_3166_1?.toUpperCase())
            .filter((c): c is string => Boolean(c));
    const imdbId = (details.external_ids?.imdb_id ?? details.imdb_id)?.trim() || null;

    const certInputs: Array<{ country: string; certification: string; brEquivalentAge: number | null }> =
      [];
    for (const countryEntry of details.release_dates?.results ?? []) {
      const certStr = countryEntry.release_dates?.find(
        (rd) => rd.certification && rd.certification.trim().length > 0,
      )?.certification;
      if (certStr) {
        const country = countryEntry.iso_3166_1.toUpperCase();
        certInputs.push({
          country,
          certification: certStr.trim(),
          brEquivalentAge: normalizeCertificationToBrAge(country, certStr),
        });
      }
    }
    const effectiveBrAge = computeEffectiveBrAge(originCountries, certInputs);
    const now = new Date();

    return this.prisma.$transaction(
      async (tx) => {
      const content = await tx.content.upsert({
        where: { type_tmdbId: { type: 'MOVIE', tmdbId: details.id } },
        update: {
          imdbId,
          originalTitle: details.original_title ?? details.title ?? `Movie ${details.id}`,
          originalLanguage: details.original_language ?? null,
          originCountries,
          releaseDate,
          releaseYear,
          status: mapTmdbProductionStatus(details.status),
          statusRaw: details.status ?? null,
          runtimeMinutes: details.runtime ?? null,
          posterPath: details.poster_path ?? null,
          backdropPath: details.backdrop_path ?? null,
          tmdbRating: details.vote_average ?? null,
          tmdbVoteCount: details.vote_count ?? null,
          tmdbPopularity: details.popularity ?? null,
          effectiveBrAge,
          tmdbFetchedAt: now,
        },
        create: {
          type: 'MOVIE',
          tmdbId: details.id,
          imdbId,
          originalTitle: details.original_title ?? details.title ?? `Movie ${details.id}`,
          originalLanguage: details.original_language ?? null,
          originCountries,
          releaseDate,
          releaseYear,
          status: mapTmdbProductionStatus(details.status),
          statusRaw: details.status ?? null,
          runtimeMinutes: details.runtime ?? null,
          posterPath: details.poster_path ?? null,
          backdropPath: details.backdrop_path ?? null,
          tmdbRating: details.vote_average ?? null,
          tmdbVoteCount: details.vote_count ?? null,
          tmdbPopularity: details.popularity ?? null,
          effectiveBrAge,
          tmdbFetchedAt: now,
        },
      });

      await this.upsertTranslations(tx, content.id, {
        title: details.title ?? details.original_title ?? `Movie ${details.id}`,
        originalTitle: details.original_title ?? details.title ?? `Movie ${details.id}`,
        originalLanguage: details.original_language ?? null,
        overview: details.overview ?? null,
        tagline: details.tagline ?? null,
      });

      await this.upsertGenres(tx, content.id, details.genres ?? []);
      await this.upsertKeywords(tx, content.id, details.keywords?.keywords ?? []);
      await this.upsertCertifications(tx, content.id, certInputs);
      await this.upsertVideos(tx, content.id, details.videos?.results ?? []);
      await this.upsertCredits(
        tx,
        content.id,
        details.credits?.cast ?? [],
        details.credits?.crew ?? [],
        [],
      );
      await this.upsertTmdbBaselineAvailability(
        tx,
        content.id,
        content.watchmodeCheckedAt,
        details['watch/providers']?.results?.BR,
      );

      if (details.belongs_to_collection) {
        const franchise = await tx.franchise.upsert({
          where: { tmdbCollectionId: details.belongs_to_collection.id },
          update: { name: details.belongs_to_collection.name },
          create: {
            tmdbCollectionId: details.belongs_to_collection.id,
            name: details.belongs_to_collection.name,
          },
        });
        await tx.contentFranchise.upsert({
          where: {
            contentId_franchiseId: {
              contentId: content.id,
              franchiseId: franchise.id,
            },
          },
          update: {},
          create: {
            contentId: content.id,
            franchiseId: franchise.id,
            kind: 'MAIN',
          },
        });
      }

      return content;
    }, { timeout: 15000, maxWait: 5000 });
  }

  private async upsertSeriesFromTmdb(
    details: TmdbSeriesDetails,
    skipEpisodes = false,
  ) {
    const releaseDate = parseDateOnly(details.first_air_date);
    const releaseYear = releaseDate ? releaseDate.getUTCFullYear() : null;
    const originCountries = (details.origin_country ?? []).map((c) => c.toUpperCase());
    const imdbId = details.external_ids?.imdb_id?.trim() || null;
    const runtimeMinutes =
      details.episode_run_time && details.episode_run_time.length > 0
        ? details.episode_run_time[0]
        : null;

    const certInputs = (details.content_ratings?.results ?? [])
      .filter((r) => r.rating && r.rating.trim().length > 0)
      .map((r) => {
        const country = r.iso_3166_1.toUpperCase();
        const cert = r.rating!.trim();
        return {
          country,
          certification: cert,
          brEquivalentAge: normalizeCertificationToBrAge(country, cert),
        };
      });
    const effectiveBrAge = computeEffectiveBrAge(originCountries, certInputs);
    const now = new Date();

    const content = await this.prisma.$transaction(
      async (tx) => {
      const saved = await tx.content.upsert({
        where: { type_tmdbId: { type: 'SERIES', tmdbId: details.id } },
        update: {
          imdbId,
          originalTitle: details.original_name ?? details.name ?? `Series ${details.id}`,
          originalLanguage: details.original_language ?? null,
          originCountries,
          releaseDate,
          releaseYear,
          status: mapTmdbProductionStatus(details.status),
          statusRaw: details.status ?? null,
          runtimeMinutes,
          posterPath: details.poster_path ?? null,
          backdropPath: details.backdrop_path ?? null,
          tmdbRating: details.vote_average ?? null,
          tmdbVoteCount: details.vote_count ?? null,
          tmdbPopularity: details.popularity ?? null,
          effectiveBrAge,
          tmdbFetchedAt: now,
        },
        create: {
          type: 'SERIES',
          tmdbId: details.id,
          imdbId,
          originalTitle: details.original_name ?? details.name ?? `Series ${details.id}`,
          originalLanguage: details.original_language ?? null,
          originCountries,
          releaseDate,
          releaseYear,
          status: mapTmdbProductionStatus(details.status),
          statusRaw: details.status ?? null,
          runtimeMinutes,
          posterPath: details.poster_path ?? null,
          backdropPath: details.backdrop_path ?? null,
          tmdbRating: details.vote_average ?? null,
          tmdbVoteCount: details.vote_count ?? null,
          tmdbPopularity: details.popularity ?? null,
          effectiveBrAge,
          tmdbFetchedAt: now,
        },
      });

      await tx.series.upsert({
        where: { contentId: saved.id },
        update: {
          numberOfSeasons: details.number_of_seasons ?? null,
          numberOfEpisodes: details.number_of_episodes ?? null,
          inProduction: details.in_production ?? null,
          lastAirDate: parseDateOnly(details.last_air_date),
          nextEpisodeAirDate: parseDateOnly(details.next_episode_to_air?.air_date),
        },
        create: {
          contentId: saved.id,
          numberOfSeasons: details.number_of_seasons ?? null,
          numberOfEpisodes: details.number_of_episodes ?? null,
          inProduction: details.in_production ?? null,
          lastAirDate: parseDateOnly(details.last_air_date),
          nextEpisodeAirDate: parseDateOnly(details.next_episode_to_air?.air_date),
        },
      });

      await this.upsertTranslations(tx, saved.id, {
        title: details.name ?? details.original_name ?? `Series ${details.id}`,
        originalTitle: details.original_name ?? details.name ?? `Series ${details.id}`,
        originalLanguage: details.original_language ?? null,
        overview: details.overview ?? null,
        tagline: details.tagline ?? null,
      });

      await this.upsertGenres(tx, saved.id, details.genres ?? []);
      await this.upsertKeywords(tx, saved.id, details.keywords?.results ?? []);
      await this.upsertCertifications(tx, saved.id, certInputs);
      await this.upsertVideos(tx, saved.id, details.videos?.results ?? []);
      await this.upsertCredits(
        tx,
        saved.id,
        details.credits?.cast ?? [],
        details.credits?.crew ?? [],
        details.created_by ?? [],
      );
      await this.upsertTmdbBaselineAvailability(
        tx,
        saved.id,
        saved.watchmodeCheckedAt,
        details['watch/providers']?.results?.BR,
      );

      const seasonsList = details.seasons ?? [];
      for (let i = 0; i < seasonsList.length; i += 5) {
        await Promise.all(
          seasonsList.slice(i, i + 5).map((s) =>
            tx.season.upsert({
              where: {
                seriesId_seasonNumber: {
                  seriesId: saved.id,
                  seasonNumber: s.season_number,
                },
              },
              update: {
                tmdbId: s.id ?? null,
                name: s.name ?? null,
                airDate: parseDateOnly(s.air_date),
                episodeCount: s.episode_count ?? null,
                posterPath: s.poster_path ?? null,
              },
              create: {
                seriesId: saved.id,
                tmdbId: s.id ?? null,
                seasonNumber: s.season_number,
                name: s.name ?? null,
                airDate: parseDateOnly(s.air_date),
                episodeCount: s.episode_count ?? null,
                posterPath: s.poster_path ?? null,
              },
            }),
          ),
        );
      }

      return saved;
    }, { timeout: 15000, maxWait: 5000 });

    if (skipEpisodes) {
      return content;
    }

    // Fetch episodes for seasons outside main transaction (bounded to max 20 seasons to protect latency)
    const seasons = await this.prisma.season.findMany({
      where: { seriesId: content.id, seasonNumber: { gte: 0 } },
      orderBy: { seasonNumber: 'asc' },
      take: 20,
    });

    for (let sIdx = 0; sIdx < seasons.length; sIdx += 4) {
      const seasonBatch = seasons.slice(sIdx, sIdx + 4);
      await Promise.all(
        seasonBatch.map(async (season) => {
          const seasonDetails = await this.tmdb.getSeasonDetails(details.id, season.seasonNumber);
          const episodesList = seasonDetails?.episodes ?? [];
          if (!episodesList.length) return;

          for (let i = 0; i < episodesList.length; i += 10) {
            await Promise.all(
              episodesList.slice(i, i + 10).map((ep) =>
                this.prisma.episode.upsert({
                  where: {
                    seasonId_episodeNumber: {
                      seasonId: season.id,
                      episodeNumber: ep.episode_number,
                    },
                  },
                  update: {
                    tmdbId: ep.id ?? null,
                    name: ep.name ?? null,
                    overview: ep.overview ?? null,
                    airDate: parseDateOnly(ep.air_date),
                    runtimeMinutes: ep.runtime ?? null,
                    stillPath: ep.still_path ?? null,
                    tmdbRating: ep.vote_average ?? null,
                    tmdbVoteCount: ep.vote_count ?? null,
                  },
                  create: {
                    seasonId: season.id,
                    tmdbId: ep.id ?? null,
                    episodeNumber: ep.episode_number,
                    name: ep.name ?? null,
                    overview: ep.overview ?? null,
                    airDate: parseDateOnly(ep.air_date),
                    runtimeMinutes: ep.runtime ?? null,
                    stillPath: ep.still_path ?? null,
                    tmdbRating: ep.vote_average ?? null,
                    tmdbVoteCount: ep.vote_count ?? null,
                  },
                }),
              ),
            );
          }
        }),
      );
    }

    return content;
  }

  private async upsertTranslations(
    tx: Prisma.TransactionClient,
    contentId: number,
    data: {
      title: string;
      originalTitle: string;
      originalLanguage: string | null;
      overview: string | null;
      tagline: string | null;
    },
  ) {
    await tx.contentTranslation.upsert({
      where: { contentId_language: { contentId, language: 'pt-BR' } },
      update: {
        title: data.title,
        overview: data.overview,
        tagline: data.tagline,
      },
      create: {
        contentId,
        language: 'pt-BR',
        title: data.title,
        overview: data.overview,
        tagline: data.tagline,
      },
    });

    if (data.originalLanguage && data.originalLanguage.toLowerCase() !== 'pt') {
      await tx.contentTranslation.upsert({
        where: { contentId_language: { contentId, language: data.originalLanguage } },
        update: { title: data.originalTitle },
        create: {
          contentId,
          language: data.originalLanguage,
          title: data.originalTitle,
        },
      });
    }
  }

  private async upsertGenres(
    tx: Prisma.TransactionClient,
    contentId: number,
    genres: Array<{ id: number; name: string }>,
  ) {
    if (!genres.length) return;
    await tx.genre.createMany({
      data: genres.map((g) => ({ id: g.id, name: g.name })),
      skipDuplicates: true,
    });
    await tx.contentGenre.createMany({
      data: genres.map((g) => ({ contentId, genreId: g.id })),
      skipDuplicates: true,
    });
  }

  private async upsertKeywords(
    tx: Prisma.TransactionClient,
    contentId: number,
    keywords: Array<{ id: number; name: string }>,
  ) {
    const slice = keywords.slice(0, 30);
    if (!slice.length) return;
    await tx.keyword.createMany({
      data: slice.map((kw) => ({ id: kw.id, name: kw.name })),
      skipDuplicates: true,
    });
    await tx.contentKeyword.createMany({
      data: slice.map((kw) => ({ contentId, keywordId: kw.id })),
      skipDuplicates: true,
    });
  }

  private async upsertCertifications(
    tx: Prisma.TransactionClient,
    contentId: number,
    certs: Array<{ country: string; certification: string; brEquivalentAge: number | null }>,
  ) {
    if (!certs.length) return;
    await Promise.all(
      certs.map((c) =>
        tx.contentCertification.upsert({
          where: { contentId_country: { contentId, country: c.country } },
          update: {
            certification: c.certification,
            brEquivalentAge: c.brEquivalentAge,
          },
          create: {
            contentId,
            country: c.country,
            certification: c.certification,
            brEquivalentAge: c.brEquivalentAge,
          },
        }),
      ),
    );
  }

  private async upsertVideos(
    tx: Prisma.TransactionClient,
    contentId: number,
    videos: Array<{ site?: string; key?: string; name?: string; type?: string; iso_639_1?: string }>,
  ) {
    const validVideos = videos
      .slice(0, 15)
      .filter((v): v is { site: string; key: string; name?: string; type?: string; iso_639_1?: string } =>
        Boolean(v.site && v.key),
      );
    if (!validVideos.length) return;
    await Promise.all(
      validVideos.map((v) =>
        tx.contentVideo.upsert({
          where: {
            contentId_site_key: {
              contentId,
              site: v.site,
              key: v.key,
            },
          },
          update: {
            name: v.name ?? null,
            kind: v.type ?? null,
            language: v.iso_639_1 ?? null,
          },
          create: {
            contentId,
            site: v.site,
            key: v.key,
            name: v.name ?? null,
            kind: v.type ?? null,
            language: v.iso_639_1 ?? null,
          },
        }),
      ),
    );
  }

  private async upsertTmdbBaselineAvailability(
    tx: Prisma.TransactionClient,
    contentId: number,
    watchmodeCheckedAt: Date | null | undefined,
    brCountry: TmdbWatchProviderCountry | undefined,
  ) {
    // Nunca sobrescreve dados já enriquecidos pela Watchmode API dentro do TTL
    if (watchmodeCheckedAt || !brCountry || typeof tx.streamingProvider?.findMany !== 'function') {
      return;
    }

    const bucketMap: Array<{
      kind: 'SUBSCRIPTION' | 'FREE' | 'ADS' | 'RENT' | 'BUY';
      items: Array<{ provider_name: string }> | undefined;
    }> = [
      { kind: 'SUBSCRIPTION', items: brCountry.flatrate },
      { kind: 'FREE', items: brCountry.free },
      { kind: 'ADS', items: brCountry.ads },
      { kind: 'RENT', items: brCountry.rent },
      { kind: 'BUY', items: brCountry.buy },
    ];

    const watchmodeProviders = await tx.streamingProvider.findMany({
      where: { isWatchmode: true },
      select: { id: true, name: true },
    });
    if (watchmodeProviders.length === 0) {
      return;
    }

    const normalizeName = (raw: string) =>
      raw
        .toLowerCase()
        .replace(/plus/g, '+')
        .replace(/amazon prime video|amazon video/g, 'prime video')
        .replace(/^(?:hbo\s*)?max$/g, 'hbo max')
        .replace(/apple tv\+|appletv\+/g, 'appletv+')
        .replace(/\s+/g, '')
        .trim();

    const byNormName = new Map<string, number>();
    for (const wp of watchmodeProviders) {
      byNormName.set(normalizeName(wp.name), wp.id);
    }

    const now = new Date();
    const pendingUpserts: Array<{ providerId: number; kind: 'SUBSCRIPTION' | 'FREE' | 'ADS' | 'RENT' | 'BUY' }> = [];
    const seenKeys = new Set<string>();
    for (const bucket of bucketMap) {
      for (const item of bucket.items ?? []) {
        const providerId = byNormName.get(normalizeName(item.provider_name));
        if (!providerId) continue;
        const dedupKey = `${providerId}:${bucket.kind}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);
        pendingUpserts.push({ providerId, kind: bucket.kind });
      }
    }

    for (let i = 0; i < pendingUpserts.length; i += 10) {
      await Promise.all(
        pendingUpserts.slice(i, i + 10).map(({ providerId, kind }) =>
          tx.contentAvailability.upsert({
            where: {
              contentId_providerId_country_kind: {
                contentId,
                providerId,
                country: 'BR',
                kind,
              },
            },
            update: { checkedAt: now },
            create: {
              contentId,
              providerId,
              country: 'BR',
              kind,
              checkedAt: now,
            },
          }),
        ),
      );
    }
  }

  private async upsertCredits(
    tx: Prisma.TransactionClient,
    contentId: number,
    cast: Array<{
      id: number;
      name: string;
      profile_path?: string | null;
      character?: string | null;
      order?: number;
      credit_id?: string;
    }>,
    crew: Array<{
      id: number;
      name: string;
      profile_path?: string | null;
      job?: string;
      credit_id?: string;
    }>,
    creators: Array<{ id: number; name: string; profile_path?: string | null }>,
  ) {
    await tx.personOnContent.deleteMany({ where: { contentId } });

    const relevantJobs: Record<string, 'DIRECTOR' | 'WRITER' | 'PRODUCER'> = {
      Director: 'DIRECTOR',
      Writer: 'WRITER',
      Screenplay: 'WRITER',
      Producer: 'PRODUCER',
    };

    const castSlice = cast.slice(0, 30);
    const filteredCrew = crew.filter((member) => Boolean(member.job && relevantJobs[member.job]));

    const peopleMap = new Map<number, { tmdbId: number; name: string; profilePath: string | null }>();
    for (const actor of castSlice) {
      peopleMap.set(actor.id, { tmdbId: actor.id, name: actor.name, profilePath: actor.profile_path ?? null });
    }
    for (const creator of creators) {
      peopleMap.set(creator.id, { tmdbId: creator.id, name: creator.name, profilePath: creator.profile_path ?? null });
    }
    for (const member of filteredCrew) {
      peopleMap.set(member.id, { tmdbId: member.id, name: member.name, profilePath: member.profile_path ?? null });
    }

    const personIdByTmdbId = new Map<number, number>();
    const uniquePeople = Array.from(peopleMap.values());
    for (let i = 0; i < uniquePeople.length; i += 10) {
      const upserted = await Promise.all(
        uniquePeople.slice(i, i + 10).map((p) =>
          tx.person.upsert({
            where: { tmdbId: p.tmdbId },
            update: { name: p.name, profilePath: p.profilePath },
            create: { tmdbId: p.tmdbId, name: p.name, profilePath: p.profilePath },
            select: { id: true, tmdbId: true },
          }),
        ),
      );
      for (const person of upserted) {
        personIdByTmdbId.set(person.tmdbId, person.id);
      }
    }

    const seenCreditIds = new Set<string>();
    const creditRows: Prisma.PersonOnContentCreateManyInput[] = [];

    for (const actor of castSlice) {
      const personId = personIdByTmdbId.get(actor.id);
      if (!personId) continue;
      const creditId =
        actor.credit_id && !seenCreditIds.has(actor.credit_id) ? actor.credit_id : null;
      if (creditId) seenCreditIds.add(creditId);

      creditRows.push({
        contentId,
        personId,
        role: 'ACTOR',
        character: actor.character ?? null,
        castOrder: actor.order ?? null,
        tmdbCreditId: creditId,
      });
    }

    for (const creator of creators) {
      const personId = personIdByTmdbId.get(creator.id);
      if (!personId) continue;
      creditRows.push({
        contentId,
        personId,
        role: 'CREATOR',
      });
    }

    for (const member of filteredCrew) {
      const role = member.job ? relevantJobs[member.job] : undefined;
      const personId = personIdByTmdbId.get(member.id);
      if (!role || !personId) continue;
      const creditId =
        member.credit_id && !seenCreditIds.has(member.credit_id) ? member.credit_id : null;
      if (creditId) seenCreditIds.add(creditId);

      creditRows.push({
        contentId,
        personId,
        role,
        tmdbCreditId: creditId,
      });
    }

    if (creditRows.length > 0) {
      await tx.personOnContent.createMany({
        data: creditRows,
        skipDuplicates: true,
      });
    }
  }

  async getContentById(id: number, userId?: string) {
    const content = await this.prisma.content.findUnique({
      where: { id },
      include: {
        translations: true,
        genres: { include: { genre: true } },
        keywords: { include: { keyword: true } },
        certifications: { orderBy: { country: 'asc' } },
        videos: true,
        availability: {
          include: { provider: true },
          orderBy: [{ country: 'asc' }, { kind: 'asc' }],
        },
        credits: {
          include: { person: true },
          orderBy: [{ role: 'asc' }, { castOrder: 'asc' }],
        },
        franchises: { include: { franchise: true } },
        series: {
          select: {
            numberOfSeasons: true,
            numberOfEpisodes: true,
            inProduction: true,
            lastAirDate: true,
            nextEpisodeAirDate: true,
          },
        },
      },
    });

    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }

    let availabilityRows = content.availability;
    const ensureAvailabilityPromise = (async () => {
      if (!this.watchmodeService) return;
      const checkedBefore = content.watchmodeCheckedAt?.getTime() ?? null;
      const isStale = !checkedBefore || Date.now() - checkedBefore >= 7 * 24 * 60 * 60 * 1000;
      if (!isStale) return;

      // Se já existem provedores em cache local, atualiza em segundo plano sem bloquear a resposta
      if (availabilityRows.length > 0) {
        void this.watchmodeService
          .ensureTitleAvailability({
            id: content.id,
            type: content.type,
            tmdbId: content.tmdbId,
            imdbId: content.imdbId,
            watchmodeId: content.watchmodeId,
            watchmodeCheckedAt: content.watchmodeCheckedAt,
          })
          .catch(() => undefined);
        return;
      }

      // Sem cache prévio: aguarda no máximo 2,5s antes de seguir com catálogo local
      await Promise.race([
        this.watchmodeService
          .ensureTitleAvailability({
            id: content.id,
            type: content.type,
            tmdbId: content.tmdbId,
            imdbId: content.imdbId,
            watchmodeId: content.watchmodeId,
            watchmodeCheckedAt: content.watchmodeCheckedAt,
          })
          .then(async () => {
            availabilityRows = await this.prisma.contentAvailability.findMany({
              where: { contentId: id },
              include: { provider: true },
              orderBy: [{ country: 'asc' }, { kind: 'asc' }],
            });
          })
          .catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 2500)),
      ]);
    })();

    const extendedMetaPromise = Promise.race([
      this.resolveExtendedMeta({
        type: content.type,
        tmdbId: content.tmdbId,
        runtimeMinutes: content.runtimeMinutes,
        numberOfEpisodes: content.series?.numberOfEpisodes ?? null,
        posterPath: content.posterPath,
        backdropPath: content.backdropPath,
        franchises: content.franchises.map((f) => f.franchise),
        certifications: content.certifications.map((c) => ({
          country: c.country,
          certification: c.certification,
        })),
        releaseDate: content.releaseDate ? content.releaseDate.toISOString().slice(0, 10) : null,
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
    ]).catch(() => null);

    const [, resolvedExtendedMeta, userData] = await Promise.all([
      ensureAvailabilityPromise,
      extendedMetaPromise,
      (async () => {
        if (!userId) {
          return {
            userContent: null as {
              isWatched: boolean;
              watchedAddedAt: Date | null;
              inWishlist: boolean;
              wishlistAddedAt: Date | null;
              isFavorite: boolean;
              favoriteAddedAt: Date | null;
              liked: boolean | null;
              rating: number | null;
              ratedAt: Date | null;
              note: string | null;
            } | null,
            sessionRows: [] as Array<{
              id: string;
              status: string;
              watchedAt: Date;
              hasTime: boolean;
              startedAt: Date | null;
              endedAt: Date | null;
              rating: number | null;
              note: string | null;
              createdAt: Date;
              updatedAt: Date;
            }>,
            releaseAlertActive: false,
            preferredLanguage: 'pt-BR',
            seriesDerivedRating: null as number | null,
          };
        }
        const [uc, sessions, releaseAlert, userSettings, seriesSeasons] = await Promise.all([
          this.prisma.userContent.findUnique({
            where: { userId_contentId: { userId, contentId: id } },
          }),
          this.prisma.watchSession.findMany({
            where: { userId, contentId: id },
            orderBy: [{ watchedAt: 'desc' }, { createdAt: 'desc' }],
          }),
          this.prisma.userReleaseAlert.findUnique({
            where: { userId_contentId: { userId, contentId: id } },
            select: { contentId: true },
          }),
          this.prisma.userSettings.findUnique({
            where: { userId },
            select: { languageContent: true },
          }),
          content.type === 'SERIES'
            ? this.prisma.season.findMany({
                where: { seriesId: id },
                select: {
                  id: true,
                  seasonNumber: true,
                  userRatings: { where: { userId }, select: { rating: true } },
                  episodes: {
                    select: {
                      userProgress: { where: { userId }, select: { rating: true } },
                    },
                  },
                },
              })
            : Promise.resolve([]),
        ]);

        let derived: number | null = null;
        if (content.type === 'SERIES' && seriesSeasons.length > 0) {
          const regularRatings: number[] = [];
          const allRatings: number[] = [];
          for (const season of seriesSeasons) {
            const manualSeasonRating = season.userRatings[0]?.rating ?? null;
            const epRatings = season.episodes
              .map((ep) => ep.userProgress[0]?.rating ?? null)
              .filter((r): r is number => typeof r === 'number');
            const epAvg =
              epRatings.length > 0
                ? Number((epRatings.reduce((acc, r) => acc + r, 0) / epRatings.length).toFixed(2))
                : null;
            const seasonEff = manualSeasonRating ?? epAvg;
            if (seasonEff !== null) {
              allRatings.push(seasonEff);
              if (season.seasonNumber > 0) {
                regularRatings.push(seasonEff);
              }
            }
          }
          const source = regularRatings.length > 0 ? regularRatings : allRatings;
          if (source.length > 0) {
            derived = Number(
              (source.reduce((acc, r) => acc + r, 0) / source.length).toFixed(2),
            );
          }
        }

        return {
          userContent: uc,
          sessionRows: sessions,
          releaseAlertActive: Boolean(releaseAlert),
          preferredLanguage: userSettings?.languageContent ?? 'pt-BR',
          seriesDerivedRating: derived,
        };
      })(),
    ]);

    const { userContent, sessionRows, releaseAlertActive, preferredLanguage, seriesDerivedRating } =
      userData;

    const baseRating = computeEffectiveRating(
      userContent?.rating ?? null,
      sessionRows.map((s) => s.rating),
    );
    const effectiveRating =
      userContent?.rating ??
      (content.type === 'SERIES' ? (seriesDerivedRating ?? baseRating.sessionAverageRating) : baseRating.effectiveRating);
    const sessionAverageRating = baseRating.sessionAverageRating;
    const localized = resolveLocalizedTranslation(
      content.translations,
      content.originalTitle,
      preferredLanguage,
    );

    return {
      id: content.id,
      type: content.type,
      tmdbId: content.tmdbId,
      imdbId: content.imdbId,
      title: localized.title,
      originalTitle: content.originalTitle,
      overview: localized.overview,
      tagline: localized.tagline,
      originalLanguage: content.originalLanguage,
      originCountries: content.originCountries,
      releaseDate: content.releaseDate ? content.releaseDate.toISOString().slice(0, 10) : null,
      releaseYear: content.releaseYear,
      status: content.status,
      statusRaw: content.statusRaw,
      runtimeMinutes: content.runtimeMinutes,
      posterPath: content.posterPath,
      backdropPath: content.backdropPath,
      tmdbRating: content.tmdbRating,
      tmdbVoteCount: content.tmdbVoteCount,
      tmdbPopularity: content.tmdbPopularity,
      traktId: content.traktId ?? null,
      traktSlug: content.traktSlug ?? null,
      traktRating: content.traktRating ?? null,
      traktVotes: content.traktVotes ?? null,
      traktWatchers: content.traktWatchers ?? null,
      imdbRating: content.imdbRating,
      imdbVoteCount: content.imdbVoteCount,
      effectiveBrAge: content.effectiveBrAge,
      genres: content.genres.map((g) => g.genre),
      keywords: content.keywords.map((k) => k.keyword),
      certifications: content.certifications.map((c) => ({
        country: c.country,
        certification: c.certification,
        brEquivalentAge: c.brEquivalentAge,
      })),
      videos: content.videos.map((v) => ({
        id: v.id,
        site: v.site,
        key: v.key,
        name: v.name,
        kind: v.kind,
        language: v.language,
      })),
      availability: (this.watchmodeService
        ? this.watchmodeService.sortAvailability(
            availabilityRows.map((a) => ({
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
          )
        : availabilityRows.map((a) => ({
            providerId: a.providerId,
            providerName: a.provider.name,
            logoPath: a.provider.logoPath,
            country: a.country,
            kind: a.kind,
            webUrl: a.webUrl ?? null,
            format: a.format ?? null,
            price: a.price ?? null,
            checkedAt: a.checkedAt.toISOString(),
          }))),
      credits: content.credits.map((c) => ({
        personId: c.person.id,
        tmdbId: c.person.tmdbId,
        name: c.person.name,
        profilePath: c.person.profilePath,
        role: c.role,
        character: c.character,
        castOrder: c.castOrder,
      })),
      franchises: content.franchises.map((f) => ({
        id: f.franchise.id,
        name: f.franchise.name,
        kind: f.kind,
        releaseOrder: f.releaseOrder,
        chronologicalOrder: f.chronologicalOrder,
      })),
      series: content.series
        ? {
            numberOfSeasons: content.series.numberOfSeasons,
            numberOfEpisodes: content.series.numberOfEpisodes,
            inProduction: content.series.inProduction,
            lastAirDate: content.series.lastAirDate
              ? content.series.lastAirDate.toISOString().slice(0, 10)
              : null,
            nextEpisodeAirDate: content.series.nextEpisodeAirDate
              ? content.series.nextEpisodeAirDate.toISOString().slice(0, 10)
              : null,
          }
        : null,
      extendedMeta: resolvedExtendedMeta,
      userState: userId
        ? {
            isWatched: userContent?.isWatched ?? false,
            watchedAddedAt: userContent?.watchedAddedAt?.toISOString() ?? null,
            inWishlist: userContent?.inWishlist ?? false,
            wishlistAddedAt: userContent?.wishlistAddedAt?.toISOString() ?? null,
            isFavorite: userContent?.isFavorite ?? false,
            favoriteAddedAt: userContent?.favoriteAddedAt?.toISOString() ?? null,
            liked: userContent?.liked ?? null,
            rating: userContent?.rating ?? null,
            ratedAt: userContent?.ratedAt?.toISOString() ?? null,
            note: userContent?.note ?? null,
            effectiveRating,
            sessionAverageRating,
          }
        : null,
      effectiveRating: userId ? effectiveRating : null,
      sessionAverageRating: userId ? sessionAverageRating : null,
      releaseAlertActive: userId ? releaseAlertActive : false,
      sessions: sessionRows.map((s) => ({
        id: s.id,
        status: s.status,
        watchedAt: s.watchedAt.toISOString(),
        hasTime: s.hasTime,
        startedAt: s.startedAt ? s.startedAt.toISOString() : null,
        endedAt: s.endedAt ? s.endedAt.toISOString() : null,
        rating: s.rating,
        note: s.note,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
      })),
    };
  }

  private async resolveExtendedMeta(input: {
    type: ContentType;
    tmdbId: number;
    runtimeMinutes: number | null;
    numberOfEpisodes: number | null;
    posterPath: string | null;
    backdropPath: string | null;
    franchises: Array<{ id: number; name: string; tmdbCollectionId: number | null }>;
    certifications: Array<{ country: string; certification: string }>;
    releaseDate: string | null;
  }) {
    const cacheKey = `tmdb:extended:v1:${input.type}:${input.tmdbId}`;
    const totalDurationMinutes =
      input.type === 'SERIES' && input.runtimeMinutes && input.numberOfEpisodes
        ? input.runtimeMinutes * input.numberOfEpisodes
        : input.runtimeMinutes;

    const fallbackCollection = input.franchises[0]
      ? {
          id: input.franchises[0].tmdbCollectionId ?? input.franchises[0].id,
          name: input.franchises[0].name,
          posterPath: input.posterPath,
        }
      : null;

    const fallbackMeta = {
      budget: null as number | null,
      revenue: null as number | null,
      seriesType: null as string | null,
      episodeRunTime: input.type === 'SERIES' ? input.runtimeMinutes : null,
      totalDurationMinutes,
      studios: [] as Array<{ id: number; name: string }>,
      networks: [] as Array<{ id: number; name: string }>,
      collection: fallbackCollection,
      releases: input.releaseDate
        ? input.certifications.slice(0, 8).map((c) => ({
            country: c.country,
            date: input.releaseDate,
            type: 'Cinema',
            certification: c.certification,
          }))
        : ([] as Array<{
            country: string;
            date: string | null;
            type: string;
            certification?: string | null;
          }>),
      mediaSummary: {
        postersCount: input.posterPath ? 1 : 0,
        backdropsCount: input.backdropPath ? 1 : 0,
        samplePosters: input.posterPath ? [input.posterPath] : ([] as string[]),
        sampleBackdrops: input.backdropPath ? [input.backdropPath] : ([] as string[]),
      },
      seasonRatings: {} as Record<number, number>,
    };

    try {
      if (this.prisma.externalApiCache?.findUnique) {
        const cached = await this.prisma.externalApiCache.findUnique({
          where: { key: cacheKey },
        });
        if (cached && cached.expiresAt > new Date() && cached.payload && typeof cached.payload === 'object') {
          return cached.payload as typeof fallbackMeta;
        }
      }
    } catch {
      // Ignora cache ausente em mocks unitários
    }

    if (!this.tmdb || typeof this.tmdb.isConfigured !== 'function' || !this.tmdb.isConfigured()) {
      return fallbackMeta;
    }

    try {
      if (input.type === 'MOVIE') {
        const details = await this.tmdb.getMovieDetails(input.tmdbId, 'pt-BR');
        if (!details) return fallbackMeta;

        const releaseTypeLabel = (code?: number) => {
          switch (code) {
            case 1:
              return 'Estreia';
            case 2:
              return 'Cinema (limitado)';
            case 3:
              return 'Cinema';
            case 4:
              return 'Digital';
            case 5:
              return 'Mídia física';
            case 6:
              return 'TV';
            default:
              return 'Lançamento';
          }
        };

        const releases: typeof fallbackMeta.releases = [];
        for (const entry of details.release_dates?.results ?? []) {
          const country = entry.iso_3166_1?.toUpperCase();
          if (!country) continue;
          const best = entry.release_dates?.find((rd) => rd.type === 3) ?? entry.release_dates?.[0];
          if (!best) continue;
          releases.push({
            country,
            date: best.release_date ? best.release_date.slice(0, 10) : null,
            type: releaseTypeLabel(best.type),
            certification: best.certification?.trim() || null,
          });
        }
        releases.sort((a, b) => (a.country === 'BR' ? -1 : b.country === 'BR' ? 1 : a.country.localeCompare(b.country)));

        const posters = details.images?.posters ?? [];
        const backdrops = details.images?.backdrops ?? [];
        const built = {
          budget: typeof details.budget === 'number' && details.budget > 0 ? details.budget : null,
          revenue: typeof details.revenue === 'number' && details.revenue > 0 ? details.revenue : null,
          seriesType: null,
          episodeRunTime: null,
          totalDurationMinutes: details.runtime ?? input.runtimeMinutes,
          studios: (details.production_companies ?? []).slice(0, 8).map((c) => ({ id: c.id, name: c.name })),
          networks: [],
          collection: details.belongs_to_collection
            ? {
                id: details.belongs_to_collection.id,
                name: details.belongs_to_collection.name,
                posterPath: details.belongs_to_collection.poster_path ?? input.posterPath,
              }
            : fallbackCollection,
          releases: releases.slice(0, 12),
          mediaSummary: {
            postersCount: posters.length || (input.posterPath ? 1 : 0),
            backdropsCount: backdrops.length || (input.backdropPath ? 1 : 0),
            samplePosters: posters
              .slice(0, 12)
              .map((p) => p.file_path)
              .filter(Boolean),
            sampleBackdrops: backdrops
              .slice(0, 12)
              .map((b) => b.file_path)
              .filter(Boolean),
          },
          seasonRatings: {},
        };

        if (this.prisma.externalApiCache?.upsert) {
          const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
          await this.prisma.externalApiCache
            .upsert({
              where: { key: cacheKey },
              update: { payload: built as Prisma.InputJsonValue, fetchedAt: new Date(), expiresAt },
              create: {
                key: cacheKey,
                provider: 'tmdb',
                kind: 'extended_meta',
                payload: built as Prisma.InputJsonValue,
                expiresAt,
              },
            })
            .catch(() => undefined);
        }
        return built;
      }

      const details = await this.tmdb.getSeriesDetails(input.tmdbId, 'pt-BR');
      if (!details) return fallbackMeta;

      const posters = details.images?.posters ?? [];
      const backdrops = details.images?.backdrops ?? [];
      const seasonRatings: Record<number, number> = {};
      for (const s of details.seasons ?? []) {
        if (typeof s.vote_average === 'number' && s.vote_average > 0) {
          seasonRatings[s.season_number] = Number(s.vote_average.toFixed(1));
        }
      }
      const epRunTime =
        details.episode_run_time && details.episode_run_time.length > 0
          ? details.episode_run_time[0]
          : input.runtimeMinutes;
      const numEps = details.number_of_episodes ?? input.numberOfEpisodes;
      const built = {
        budget: null,
        revenue: null,
        seriesType: details.type ?? null,
        episodeRunTime: epRunTime,
        totalDurationMinutes:
          epRunTime && numEps ? epRunTime * numEps : totalDurationMinutes,
        studios: (details.production_companies ?? []).slice(0, 8).map((c) => ({ id: c.id, name: c.name })),
        networks: (details.networks ?? []).slice(0, 8).map((n) => ({ id: n.id, name: n.name })),
        collection: fallbackCollection,
        releases: [],
        mediaSummary: {
          postersCount: posters.length || (input.posterPath ? 1 : 0),
          backdropsCount: backdrops.length || (input.backdropPath ? 1 : 0),
          samplePosters: posters
            .slice(0, 12)
            .map((p) => p.file_path)
            .filter(Boolean),
          sampleBackdrops: backdrops
            .slice(0, 12)
            .map((b) => b.file_path)
            .filter(Boolean),
        },
        seasonRatings,
      };

      if (this.prisma.externalApiCache?.upsert) {
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        await this.prisma.externalApiCache
          .upsert({
            where: { key: cacheKey },
            update: { payload: built as Prisma.InputJsonValue, fetchedAt: new Date(), expiresAt },
            create: {
              key: cacheKey,
              provider: 'tmdb',
              kind: 'extended_meta',
              payload: built as Prisma.InputJsonValue,
              expiresAt,
            },
          })
          .catch(() => undefined);
      }
      return built;
    } catch {
      return fallbackMeta;
    }
  }

  async getPublicSeasons(contentId: number, userId?: string) {
    let content = await this.prisma.content.findUnique({
      where: { id: contentId },
      include: {
        series: {
          include: {
            seasons: {
              orderBy: { seasonNumber: 'asc' },
              include: {
                episodes: { orderBy: { episodeNumber: 'asc' } },
              },
            },
          },
        },
      },
    });
    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }
    if (content.type !== 'SERIES') {
      return { contentId, seasons: [] };
    }

    const hasAnyEpisode = Boolean(content.series?.seasons.some((s) => s.episodes.length > 0));
    if ((!content.series || content.series.seasons.length === 0 || !hasAnyEpisode) && this.tmdb.isConfigured()) {
      await this.syncFromTmdb('SERIES', content.tmdbId).catch(() => undefined);
      content = await this.prisma.content.findUnique({
        where: { id: contentId },
        include: {
          series: {
            include: {
              seasons: {
                orderBy: { seasonNumber: 'asc' },
                include: {
                  episodes: { orderBy: { episodeNumber: 'asc' } },
                },
              },
            },
          },
        },
      });
    }

    let watchedSet = new Set<number>();
    if (userId && content?.series) {
      const epIds = content.series.seasons.flatMap((s) => s.episodes.map((e) => e.id));
      if (epIds.length > 0) {
        const rows = await this.prisma.userEpisodeProgress.findMany({
          where: { userId, episodeId: { in: epIds }, watched: true },
          select: { episodeId: true },
        });
        watchedSet = new Set(rows.map((r) => r.episodeId));
      }
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    return {
      contentId,
      seasons: (content?.series?.seasons ?? []).map((season) => ({
        id: season.id,
        seasonNumber: season.seasonNumber,
        name: season.name,
        airDate: season.airDate ? season.airDate.toISOString().slice(0, 10) : null,
        episodeCount: season.episodeCount ?? season.episodes.length,
        posterPath: season.posterPath,
        episodes: season.episodes.map((ep) => ({
          id: ep.id,
          episodeNumber: ep.episodeNumber,
          name: ep.name,
          overview: ep.overview,
          airDate: ep.airDate ? ep.airDate.toISOString().slice(0, 10) : null,
          isAired: Boolean(ep.airDate && ep.airDate.toISOString().slice(0, 10) <= todayStr),
          runtimeMinutes: ep.runtimeMinutes,
          stillPath: ep.stillPath,
          tmdbRating: ep.tmdbRating,
          watched: watchedSet.has(ep.id),
        })),
      })),
    };
  }

  async getRelatedContents(id: number, userId?: string) {
    const target = await this.prisma.content.findUnique({
      where: { id },
      include: {
        franchises: { select: { franchiseId: true } },
        credits: { select: { personId: true, role: true } },
        genres: { select: { genreId: true } },
        keywords: { select: { keywordId: true } },
      },
    });
    if (!target) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }

    const franchiseIds = target.franchises.map((f) => f.franchiseId);
    const directorCreatorIds = target.credits
      .filter((c) => c.role === 'DIRECTOR' || c.role === 'CREATOR')
      .map((c) => c.personId);
    const castIds = target.credits
      .filter((c) => c.role === 'ACTOR')
      .slice(0, 10)
      .map((c) => c.personId);
    const genreIds = target.genres.map((g) => g.genreId);
    const keywordIds = target.keywords.map((k) => k.keywordId);

    const exclusionAnd: Prisma.ContentWhereInput[] = [{ id: { not: id } }];
    let languageContent: string | undefined;

    if (userId) {
      const [blocks, settings] = await Promise.all([
        this.prisma.blockedEntity.findMany({ where: { userId } }),
        this.prisma.userSettings.findUnique({ where: { userId } }),
      ]);
      languageContent = settings?.languageContent ?? undefined;
      const blockedContentIds = blocks
        .map((b) => b.contentId)
        .filter((v): v is number => v !== null);
      const blockedPersonIds = blocks
        .map((b) => b.personId)
        .filter((v): v is number => v !== null);
      const blockedFranchiseIds = blocks
        .map((b) => b.franchiseId)
        .filter((v): v is number => v !== null);

      if (blockedContentIds.length > 0) {
        exclusionAnd.push({ id: { notIn: [id, ...blockedContentIds] } });
      }
      if (blockedPersonIds.length > 0) {
        exclusionAnd.push({ credits: { none: { personId: { in: blockedPersonIds } } } });
      }
      if (blockedFranchiseIds.length > 0) {
        exclusionAnd.push({ franchises: { none: { franchiseId: { in: blockedFranchiseIds } } } });
      }

      const maxMovie = settings?.maxCertificationMovie ?? null;
      const maxSeries = settings?.maxCertificationSeries ?? null;
      if (maxMovie !== null || maxSeries !== null) {
        exclusionAnd.push({
          OR: [
            {
              type: 'MOVIE',
              ...(maxMovie !== null ? { effectiveBrAge: { not: null, lte: maxMovie } } : {}),
            },
            {
              type: 'SERIES',
              ...(maxSeries !== null ? { effectiveBrAge: { not: null, lte: maxSeries } } : {}),
            },
          ],
        });
      }
    }

    const exclusionFilter: Prisma.ContentWhereInput = { AND: exclusionAnd };

    const orConditions: Prisma.ContentWhereInput[] = [];
    if (franchiseIds.length > 0) {
      orConditions.push({ franchises: { some: { franchiseId: { in: franchiseIds } } } });
    }
    if (directorCreatorIds.length > 0) {
      orConditions.push({
        credits: {
          some: { personId: { in: directorCreatorIds }, role: { in: ['DIRECTOR', 'CREATOR'] } },
        },
      });
    }
    if (castIds.length > 0) {
      orConditions.push({
        credits: { some: { personId: { in: castIds }, role: 'ACTOR' } },
      });
    }
    if (keywordIds.length > 0) {
      orConditions.push({ keywords: { some: { keywordId: { in: keywordIds } } } });
    }
    if (genreIds.length > 0) {
      orConditions.push({ genres: { some: { genreId: { in: genreIds } } } });
    }

    if (orConditions.length === 0) {
      return {
        contentId: id,
        sections: {
          byFranchise: [],
          byDirectorOrCreator: [],
          byCast: [],
          byTheme: [],
        },
        items: [],
      };
    }

    const candidates = await this.prisma.content.findMany({
      where: {
        AND: [exclusionFilter, EXCLUDED_REALITY_VARIETY_WHERE, { OR: orConditions }],
      },
      include: {
        translations: true,
        genres: { include: { genre: true } },
        franchises: { select: { franchiseId: true } },
        credits: { select: { personId: true, role: true } },
        keywords: { select: { keywordId: true } },
      },
      orderBy: [{ tmdbPopularity: 'desc' }, { id: 'asc' }],
      take: 40,
    });

    const userContentMap = new Map<number, {
      isWatched: boolean;
      inWishlist: boolean;
      isFavorite: boolean;
      liked: boolean | null;
      rating: number | null;
    }>();
    const sessionRatingsMap = new Map<number, Array<number | null>>();

    if (userId && candidates.length > 0) {
      const candidateIds = candidates.map((c) => c.id);
      const [ucs, sessions] = await Promise.all([
        this.prisma.userContent.findMany({
          where: { userId, contentId: { in: candidateIds } },
        }),
        this.prisma.watchSession.findMany({
          where: { userId, contentId: { in: candidateIds } },
          select: { contentId: true, rating: true },
        }),
      ]);
      for (const uc of ucs) {
        userContentMap.set(uc.contentId, uc);
      }
      for (const s of sessions) {
        const arr = sessionRatingsMap.get(s.contentId) ?? [];
        arr.push(s.rating);
        sessionRatingsMap.set(s.contentId, arr);
      }
    }

    const byFranchise: ReturnType<typeof toContentCardDto>[] = [];
    const byDirectorOrCreator: ReturnType<typeof toContentCardDto>[] = [];
    const byCast: ReturnType<typeof toContentCardDto>[] = [];
    const byTheme: ReturnType<typeof toContentCardDto>[] = [];

    for (const candidate of candidates) {
      const card = toContentCardDto(
        candidate,
        userId ? userContentMap.get(candidate.id) ?? null : undefined,
        sessionRatingsMap.get(candidate.id) ?? [],
        languageContent,
      );

      const sameFranchise = candidate.franchises.some((f) => franchiseIds.includes(f.franchiseId));
      const sameDirector = candidate.credits.some(
        (c) =>
          (c.role === 'DIRECTOR' || c.role === 'CREATOR') &&
          directorCreatorIds.includes(c.personId),
      );
      const sameCast = candidate.credits.some(
        (c) => c.role === 'ACTOR' && castIds.includes(c.personId),
      );

      if (sameFranchise) {
        byFranchise.push(card);
      } else if (sameDirector) {
        byDirectorOrCreator.push(card);
      } else if (sameCast) {
        byCast.push(card);
      } else {
        byTheme.push(card);
      }
    }

    const items = [...byFranchise, ...byDirectorOrCreator, ...byCast, ...byTheme].slice(0, 20);

    return {
      contentId: id,
      sections: {
        byFranchise: byFranchise.slice(0, 10),
        byDirectorOrCreator: byDirectorOrCreator.slice(0, 10),
        byCast: byCast.slice(0, 10),
        byTheme: byTheme.slice(0, 10),
      },
      items,
    };
  }

  private async syncPopularFromTmdb(
    type: 'ALL' | 'MOVIE' | 'SERIES',
    missingCount: number,
  ): Promise<void> {
    const targetTypes: ContentType[] = type === 'ALL' ? ['MOVIE', 'SERIES'] : [type];
    const totalToSync = Math.min(Math.max(missingCount, 4), 12);
    const perType = type === 'ALL' ? Math.ceil(totalToSync / 2) : totalToSync;

    for (const targetType of targetTypes) {
      try {
        const discovered = await this.tmdb.discover(targetType, {
          sort_by: 'popularity.desc',
          page: 1,
          'vote_count.gte': 50,
        });
        const candidateTmdbIds = (discovered?.results ?? [])
          .map((r) => r.id)
          .filter((id) => Number.isInteger(id) && id > 0);
        if (candidateTmdbIds.length === 0) {
          continue;
        }

        const existing =
          (await this.prisma.content.findMany({
            where: { type: targetType, tmdbId: { in: candidateTmdbIds } },
            select: { tmdbId: true },
          })) ?? [];
        const existingSet = new Set(existing.map((e) => e.tmdbId));
        const toSync = candidateTmdbIds
          .filter((tmdbId) => !existingSet.has(tmdbId))
          .slice(0, perType);

        for (let i = 0; i < toSync.length; i += 4) {
          const chunk = toSync.slice(i, i + 4);
          await Promise.all(
            chunk.map((tmdbId) =>
              this.syncFromTmdb(targetType, tmdbId, {
                skipEpisodes: true,
                skipDetailReturn: true,
              }).catch(() => null),
            ),
          );
        }
      } catch {
        // Keep popular endpoint resilient when TMDB is unavailable
      }
    }
  }

  async getPopularContents(query: PopularContentsQueryDto, userId?: string) {
    const and: Prisma.ContentWhereInput[] = [EXCLUDED_REALITY_VARIETY_WHERE];
    if (query.type !== 'ALL') {
      and.push({ type: query.type });
    }

    let languageContent: string | undefined;

    if (userId) {
      const [blocks, settings, interacted] = await Promise.all([
        this.prisma.blockedEntity.findMany({ where: { userId } }),
        this.prisma.userSettings.findUnique({ where: { userId } }),
        query.excludeInteracted
          ? this.prisma.userContent.findMany({
              where: {
                userId,
                OR: [
                  { isWatched: true },
                  { inWishlist: true },
                  { isFavorite: true },
                  { rating: { not: null } },
                  { liked: { not: null } },
                ],
              },
              select: { contentId: true },
            })
          : Promise.resolve([]),
      ]);

      languageContent = settings?.languageContent ?? undefined;

      const excludedIds = new Set<number>();
      for (const b of blocks ?? []) {
        if (b.contentId !== null) excludedIds.add(b.contentId);
      }
      for (const uc of interacted ?? []) {
        excludedIds.add(uc.contentId);
      }
      if (excludedIds.size > 0) {
        and.push({ id: { notIn: [...excludedIds] } });
      }

      const blockedPersonIds = (blocks ?? [])
        .map((b) => b.personId)
        .filter((v): v is number => v !== null);
      if (blockedPersonIds.length > 0) {
        and.push({ credits: { none: { personId: { in: blockedPersonIds } } } });
      }

      const blockedFranchiseIds = (blocks ?? [])
        .map((b) => b.franchiseId)
        .filter((v): v is number => v !== null);
      if (blockedFranchiseIds.length > 0) {
        and.push({ franchises: { none: { franchiseId: { in: blockedFranchiseIds } } } });
      }

      const maxMovie = settings?.maxCertificationMovie ?? null;
      const maxSeries = settings?.maxCertificationSeries ?? null;
      if (maxMovie !== null || maxSeries !== null) {
        and.push({
          OR: [
            {
              type: 'MOVIE',
              ...(maxMovie !== null ? { effectiveBrAge: { not: null, lte: maxMovie } } : {}),
            },
            {
              type: 'SERIES',
              ...(maxSeries !== null ? { effectiveBrAge: { not: null, lte: maxSeries } } : {}),
            },
          ],
        });
      }
    }

    const where: Prisma.ContentWhereInput = and.length > 0 ? { AND: and } : {};
    const queryOptions = {
      where,
      include: {
        translations: true,
        genres: { include: { genre: true } },
      },
      orderBy: [
        { tmdbPopularity: 'desc' as const },
        { tmdbRating: 'desc' as const },
        { id: 'asc' as const },
      ],
      take: query.limit,
    };

    let candidates = await this.prisma.content.findMany(queryOptions);

    if (candidates.length < query.limit && this.tmdb.isConfigured()) {
      await this.syncPopularFromTmdb(query.type, query.limit - candidates.length);
      candidates = await this.prisma.content.findMany(queryOptions);
    }

    const userContentMap = new Map<
      number,
      {
        isWatched: boolean;
        inWishlist: boolean;
        isFavorite: boolean;
        liked: boolean | null;
        rating: number | null;
      }
    >();
    const sessionRatingsMap = new Map<number, Array<number | null>>();

    if (userId && candidates.length > 0) {
      const candidateIds = candidates.map((c) => c.id);
      const [ucs, sessions] = await Promise.all([
        this.prisma.userContent.findMany({
          where: { userId, contentId: { in: candidateIds } },
        }),
        this.prisma.watchSession.findMany({
          where: { userId, contentId: { in: candidateIds } },
          select: { contentId: true, rating: true },
        }),
      ]);
      for (const uc of ucs ?? []) {
        userContentMap.set(uc.contentId, uc);
      }
      for (const s of sessions ?? []) {
        const arr = sessionRatingsMap.get(s.contentId) ?? [];
        arr.push(s.rating);
        sessionRatingsMap.set(s.contentId, arr);
      }
    }

    const items = candidates.map((candidate) =>
      toContentCardDto(
        candidate,
        userId ? userContentMap.get(candidate.id) ?? null : null,
        sessionRatingsMap.get(candidate.id) ?? [],
        languageContent,
      ),
    );

    return {
      items,
      total: items.length,
    };
  }
}
