import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ContentType, Prisma, ProductionStatus, ProviderKind } from '@cinematch/database';
import {
  computeEffectiveRating,
  normalizeCertificationToBrAge,
} from '@cinematch/shared';
import {
  resolveLocalizedTranslation,
  toContentCardDto,
} from '../../common/content-helpers';
import { RedisService } from '../../common/redis.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { PopularContentsQueryDto } from './catalog.dto';
import { OmdbClient, type OmdbEnrichment } from './omdb.client';
import {
  TmdbClient,
  type TmdbMovieDetails,
  type TmdbSeriesDetails,
  type TmdbWatchProviderCountry,
} from './tmdb.client';

const PROVIDER_KIND_MAP: Array<[keyof TmdbWatchProviderCountry, ProviderKind]> = [
  ['flatrate', 'SUBSCRIPTION'],
  ['free', 'FREE'],
  ['ads', 'ADS'],
  ['rent', 'RENT'],
  ['buy', 'BUY'],
];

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
    private readonly omdb: OmdbClient,
    private readonly redis: RedisService,
  ) {}

  async getGenres() {
    const cached = await this.redis.getJson<Array<{ id: number; name: string }>>('catalog:genres');
    if (cached && cached.length > 0) {
      return cached;
    }

    let genres = await this.prisma.genre.findMany({ orderBy: { name: 'asc' } });
    if (genres.length === 0 && this.tmdb.isConfigured()) {
      const [movieGenres, seriesGenres] = await Promise.all([
        this.tmdb.getGenres('MOVIE'),
        this.tmdb.getGenres('SERIES'),
      ]);
      const combined = [...(movieGenres ?? []), ...(seriesGenres ?? [])];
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
        genres = await this.prisma.genre.findMany({ orderBy: { name: 'asc' } });
      }
    }

    if (genres.length > 0) {
      await this.redis.setJson('catalog:genres', genres, 3600);
    }
    return genres;
  }

  async getProviders() {
    const cached = await this.redis.getJson<
      Array<{ id: number; name: string; logoPath: string | null }>
    >('catalog:providers');
    if (cached && cached.length > 0) {
      return cached;
    }

    let providers = await this.prisma.streamingProvider.findMany({ orderBy: { name: 'asc' } });
    if (providers.length === 0 && this.tmdb.isConfigured()) {
      const [movieProviders, seriesProviders] = await Promise.all([
        this.tmdb.getWatchProviders('MOVIE', 'BR'),
        this.tmdb.getWatchProviders('SERIES', 'BR'),
      ]);
      const combined = [...(movieProviders ?? []), ...(seriesProviders ?? [])];
      if (combined.length > 0) {
        const unique = new Map<number, { name: string; logoPath: string | null }>();
        for (const p of combined) {
          unique.set(p.provider_id, {
            name: p.provider_name,
            logoPath: p.logo_path ?? null,
          });
        }
        for (const [id, data] of unique.entries()) {
          await this.prisma.streamingProvider.upsert({
            where: { id },
            update: data,
            create: { id, ...data },
          });
        }
        providers = await this.prisma.streamingProvider.findMany({ orderBy: { name: 'asc' } });
      }
    }

    if (providers.length > 0) {
      await this.redis.setJson('catalog:providers', providers, 3600);
    }
    return providers;
  }

  async syncFromTmdb(
    type: ContentType,
    tmdbId: number,
    options?: { skipEpisodes?: boolean; skipOmdb?: boolean },
  ) {
    if (this.tmdb.isConfigured()) {
      if (type === 'MOVIE') {
        const details = await this.tmdb.getMovieDetails(tmdbId, 'pt-BR');
        if (details) {
          const imdbId = details.external_ids?.imdb_id ?? details.imdb_id ?? null;
          const omdbData =
            !options?.skipOmdb && imdbId && this.omdb.isConfigured()
              ? await this.omdb.getByImdbId(imdbId)
              : null;
          const saved = await this.upsertMovieFromTmdb(details, omdbData);
          return this.getContentById(saved.id);
        }
      } else {
        const details = await this.tmdb.getSeriesDetails(tmdbId, 'pt-BR');
        if (details) {
          const imdbId = details.external_ids?.imdb_id ?? null;
          const omdbData =
            !options?.skipOmdb && imdbId && this.omdb.isConfigured()
              ? await this.omdb.getByImdbId(imdbId)
              : null;
          const saved = await this.upsertSeriesFromTmdb(
            details,
            omdbData,
            options?.skipEpisodes ?? false,
          );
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
      const detail = await this.getContentById(existing.id);
      return { ...detail, syncSource: 'DB_CACHE_FALLBACK' as const };
    }

    throw new ServiceUnavailableException(
      'Catálogo externo TMDB indisponível e conteúdo não encontrado em cache local.',
    );
  }

  private async upsertMovieFromTmdb(details: TmdbMovieDetails, omdb: OmdbEnrichment | null) {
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
          ...(omdb
            ? {
                imdbRating: omdb.imdbRating,
                imdbVoteCount: omdb.imdbVoteCount,
                metascore: omdb.metascore,
                rottenTomatoes: omdb.rottenTomatoes,
                awardsText: omdb.awardsText,
                omdbFetchedAt: now,
              }
            : {}),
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
          ...(omdb
            ? {
                imdbRating: omdb.imdbRating,
                imdbVoteCount: omdb.imdbVoteCount,
                metascore: omdb.metascore,
                rottenTomatoes: omdb.rottenTomatoes,
                awardsText: omdb.awardsText,
                omdbFetchedAt: now,
              }
            : {}),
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
      await this.upsertAvailability(
        tx,
        content.id,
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
    omdb: OmdbEnrichment | null,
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
          ...(omdb
            ? {
                imdbRating: omdb.imdbRating,
                imdbVoteCount: omdb.imdbVoteCount,
                metascore: omdb.metascore,
                rottenTomatoes: omdb.rottenTomatoes,
                awardsText: omdb.awardsText,
                omdbFetchedAt: now,
              }
            : {}),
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
          ...(omdb
            ? {
                imdbRating: omdb.imdbRating,
                imdbVoteCount: omdb.imdbVoteCount,
                metascore: omdb.metascore,
                rottenTomatoes: omdb.rottenTomatoes,
                awardsText: omdb.awardsText,
                omdbFetchedAt: now,
              }
            : {}),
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
      await this.upsertAvailability(tx, saved.id, details['watch/providers']?.results?.BR);

      for (const s of details.seasons ?? []) {
        await tx.season.upsert({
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
        });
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

    for (const season of seasons) {
      const seasonDetails = await this.tmdb.getSeasonDetails(details.id, season.seasonNumber);
      if (!seasonDetails?.episodes?.length) continue;

      for (const ep of seasonDetails.episodes) {
        await this.prisma.episode.upsert({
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
        });
      }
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
    for (const g of genres) {
      await tx.genre.upsert({
        where: { id: g.id },
        update: { name: g.name },
        create: { id: g.id, name: g.name },
      });
      await tx.contentGenre.upsert({
        where: { contentId_genreId: { contentId, genreId: g.id } },
        update: {},
        create: { contentId, genreId: g.id },
      });
    }
  }

  private async upsertKeywords(
    tx: Prisma.TransactionClient,
    contentId: number,
    keywords: Array<{ id: number; name: string }>,
  ) {
    for (const kw of keywords.slice(0, 30)) {
      await tx.keyword.upsert({
        where: { id: kw.id },
        update: { name: kw.name },
        create: { id: kw.id, name: kw.name },
      });
      await tx.contentKeyword.upsert({
        where: { contentId_keywordId: { contentId, keywordId: kw.id } },
        update: {},
        create: { contentId, keywordId: kw.id },
      });
    }
  }

  private async upsertCertifications(
    tx: Prisma.TransactionClient,
    contentId: number,
    certs: Array<{ country: string; certification: string; brEquivalentAge: number | null }>,
  ) {
    for (const c of certs) {
      await tx.contentCertification.upsert({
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
      });
    }
  }

  private async upsertVideos(
    tx: Prisma.TransactionClient,
    contentId: number,
    videos: Array<{ site?: string; key?: string; name?: string; type?: string; iso_639_1?: string }>,
  ) {
    for (const v of videos.slice(0, 15)) {
      if (!v.site || !v.key) continue;
      await tx.contentVideo.upsert({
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
      });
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

    const seenCreditIds = new Set<string>();

    for (const actor of cast.slice(0, 30)) {
      await tx.person.upsert({
        where: { tmdbId: actor.id },
        update: { name: actor.name, profilePath: actor.profile_path ?? null },
        create: { tmdbId: actor.id, name: actor.name, profilePath: actor.profile_path ?? null },
      });
      const person = await tx.person.findUniqueOrThrow({ where: { tmdbId: actor.id } });
      const creditId =
        actor.credit_id && !seenCreditIds.has(actor.credit_id) ? actor.credit_id : null;
      if (creditId) seenCreditIds.add(creditId);

      await tx.personOnContent.create({
        data: {
          contentId,
          personId: person.id,
          role: 'ACTOR',
          character: actor.character ?? null,
          castOrder: actor.order ?? null,
          tmdbCreditId: creditId,
        },
      });
    }

    for (const creator of creators) {
      await tx.person.upsert({
        where: { tmdbId: creator.id },
        update: { name: creator.name, profilePath: creator.profile_path ?? null },
        create: {
          tmdbId: creator.id,
          name: creator.name,
          profilePath: creator.profile_path ?? null,
        },
      });
      const person = await tx.person.findUniqueOrThrow({ where: { tmdbId: creator.id } });
      await tx.personOnContent.create({
        data: {
          contentId,
          personId: person.id,
          role: 'CREATOR',
        },
      });
    }

    const relevantJobs: Record<string, 'DIRECTOR' | 'WRITER' | 'PRODUCER'> = {
      Director: 'DIRECTOR',
      Writer: 'WRITER',
      Screenplay: 'WRITER',
      Producer: 'PRODUCER',
    };

    for (const member of crew) {
      const role = member.job ? relevantJobs[member.job] : undefined;
      if (!role) continue;
      await tx.person.upsert({
        where: { tmdbId: member.id },
        update: { name: member.name, profilePath: member.profile_path ?? null },
        create: { tmdbId: member.id, name: member.name, profilePath: member.profile_path ?? null },
      });
      const person = await tx.person.findUniqueOrThrow({ where: { tmdbId: member.id } });
      const creditId =
        member.credit_id && !seenCreditIds.has(member.credit_id) ? member.credit_id : null;
      if (creditId) seenCreditIds.add(creditId);

      await tx.personOnContent.create({
        data: {
          contentId,
          personId: person.id,
          role,
          tmdbCreditId: creditId,
        },
      });
    }
  }

  private async upsertAvailability(
    tx: Prisma.TransactionClient,
    contentId: number,
    brData: TmdbWatchProviderCountry | undefined,
  ) {
    if (!brData) return;
    const now = new Date();
    await tx.contentAvailability.deleteMany({
      where: { contentId, country: 'BR' },
    });

    for (const [field, kind] of PROVIDER_KIND_MAP) {
      const items = brData[field] ?? [];
      for (const p of items) {
        await tx.streamingProvider.upsert({
          where: { id: p.provider_id },
          update: { name: p.provider_name, logoPath: p.logo_path ?? null },
          create: {
            id: p.provider_id,
            name: p.provider_name,
            logoPath: p.logo_path ?? null,
          },
        });
        await tx.contentAvailability.upsert({
          where: {
            contentId_providerId_country_kind: {
              contentId,
              providerId: p.provider_id,
              country: 'BR',
              kind,
            },
          },
          update: { checkedAt: now },
          create: {
            contentId,
            providerId: p.provider_id,
            country: 'BR',
            kind,
            checkedAt: now,
          },
        });
      }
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

    let userContent: {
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
    } | null = null;
    let sessionRows: Array<{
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
    }> = [];
    let releaseAlertActive = false;

    let preferredLanguage = 'pt-BR';
    let seriesDerivedRating: number | null = null;

    if (userId) {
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
      userContent = uc;
      sessionRows = sessions;
      releaseAlertActive = Boolean(releaseAlert);
      preferredLanguage = userSettings?.languageContent ?? 'pt-BR';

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
          seriesDerivedRating = Number(
            (source.reduce((acc, r) => acc + r, 0) / source.length).toFixed(2),
          );
        }
      }
    }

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
      imdbRating: content.imdbRating,
      imdbVoteCount: content.imdbVoteCount,
      metascore: content.metascore,
      rottenTomatoes: content.rottenTomatoes,
      awardsText: content.awardsText,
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
      availability: content.availability.map((a) => ({
        providerId: a.providerId,
        providerName: a.provider.name,
        logoPath: a.provider.logoPath,
        country: a.country,
        kind: a.kind,
        checkedAt: a.checkedAt.toISOString(),
      })),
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

  async compareContents(ids: number[], userId?: string) {
    const uniqueIds = [...new Set(ids)];
    const items = await Promise.all(uniqueIds.map((id) => this.getContentById(id, userId)));
    return { items };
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
        AND: [exclusionFilter, { OR: orConditions }],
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

        for (const tmdbId of toSync) {
          await this.syncFromTmdb(targetType, tmdbId, {
            skipEpisodes: true,
            skipOmdb: true,
          }).catch(() => null);
        }
      } catch {
        // Keep popular endpoint resilient when TMDB is unavailable
      }
    }
  }

  async getPopularContents(query: PopularContentsQueryDto, userId?: string) {
    const and: Prisma.ContentWhereInput[] = [];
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
