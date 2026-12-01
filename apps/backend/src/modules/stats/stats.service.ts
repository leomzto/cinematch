import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type ExportFormat, type ExportKind, Prisma } from '@cinematch/database';
import { computeEffectiveRating, MAX_RATING_BUCKETS } from '@cinematch/shared';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveLocalizedTranslation } from '../../common/content-helpers';
import { PrismaService } from '../../prisma/prisma.service';
import type { CreateExportDto } from './stats.dto';
import {
  buildTrailing12Months,
  buildYearMonths,
  computeStreaks,
  escapeCsvField,
  type MonthlyActivityDto,
  type PdfSection,
  renderPdfDocument,
  renderRetrospectivePng,
  type RetrospectiveSnapshot,
  type RetrospectiveTopTitle,
  SAFE_UUID_FILE_REGEX,
  sanitizeRetrospectiveSnapshot,
  type StatsTotalsDto,
  toUtcDateKey,
  toUtcMonthKey,
} from './stats.helpers';

interface LoadedUserActivityData {
  preferredLanguage: string;
  displayName: string | null;
  userContents: Array<{
    contentId: number;
    isWatched: boolean;
    watchedAddedAt: Date | null;
    inWishlist: boolean;
    wishlistAddedAt: Date | null;
    isFavorite: boolean;
    favoriteAddedAt: Date | null;
    liked: boolean | null;
    rating: number | null;
    ratedAt: Date | null;
    content: {
      id: number;
      type: 'MOVIE' | 'SERIES';
      originalTitle: string;
      releaseYear: number | null;
      runtimeMinutes: number | null;
      posterPath: string | null;
      originCountries: string[];
      translations: Array<{ language: string; title: string; overview: string | null }>;
      genres: Array<{ genre: { id: number; name: string } }>;
      credits: Array<{
        role: string;
        person: { id: number; name: string };
      }>;
    };
  }>;
  sessions: Array<{
    id: string;
    contentId: number;
    status: 'OPEN' | 'FINISHED';
    watchedAt: Date;
    rating: number | null;
    content: {
      id: number;
      type: 'MOVIE' | 'SERIES';
      originalTitle: string;
      releaseYear: number | null;
      runtimeMinutes: number | null;
      posterPath: string | null;
      originCountries: string[];
      translations: Array<{ language: string; title: string; overview: string | null }>;
      genres: Array<{ genre: { id: number; name: string } }>;
      credits: Array<{
        role: string;
        person: { id: number; name: string };
      }>;
    };
  }>;
  activities: Array<{
    id: string;
    type: string;
    contentId: number | null;
    occurredAt: Date;
    rating: number | null;
    content: {
      id: number;
      type: 'MOVIE' | 'SERIES';
      originalTitle: string;
      releaseYear: number | null;
      runtimeMinutes: number | null;
      posterPath: string | null;
      originCountries: string[];
      translations: Array<{ language: string; title: string; overview: string | null }>;
      genres: Array<{ genre: { id: number; name: string } }>;
      credits: Array<{
        role: string;
        person: { id: number; name: string };
      }>;
    } | null;
  }>;
  userSeries: Array<{
    seriesId: number;
    status: string;
    lastInteractionAt: Date;
    completedAt: Date | null;
    series: {
      content: {
        id: number;
        type: 'MOVIE' | 'SERIES';
        originalTitle: string;
        releaseYear: number | null;
        runtimeMinutes: number | null;
        posterPath: string | null;
        originCountries: string[];
        translations: Array<{ language: string; title: string; overview: string | null }>;
        genres: Array<{ genre: { id: number; name: string } }>;
        credits: Array<{
          role: string;
          person: { id: number; name: string };
        }>;
      };
    };
  }>;
  seasonRatings: Array<{
    seasonId: number;
    rating: number;
    season: { seriesId: number; seasonNumber: number };
  }>;
  episodeProgress: Array<{
    episodeId: number;
    watched: boolean;
    watchedAt: Date | null;
    rating: number | null;
    episode: {
      id: number;
      seasonId: number;
      runtimeMinutes: number | null;
      season: {
        seriesId: number;
        seasonNumber: number;
        series: {
          content: {
            id: number;
            type: 'MOVIE' | 'SERIES';
            originalTitle: string;
            releaseYear: number | null;
            runtimeMinutes: number | null;
            posterPath: string | null;
            originCountries: string[];
            translations: Array<{ language: string; title: string; overview: string | null }>;
            genres: Array<{ genre: { id: number; name: string } }>;
            credits: Array<{
              role: string;
              person: { id: number; name: string };
            }>;
          };
        };
      };
    };
  }>;
  diaryEntries: Array<{
    id: string;
    entryDate: Date;
  }>;
}

type CatalogMetadataContent = LoadedUserActivityData['userContents'][number]['content'];

const contentIncludeForStats = {
  translations: { select: { language: true, title: true, overview: true } },
  genres: { include: { genre: { select: { id: true, name: true } } } },
  credits: {
    select: {
      role: true,
      person: { select: { id: true, name: true } },
    },
  },
} as const;

@Injectable()
export class StatsService {
  private readonly retrospectivesDir = path.resolve(process.cwd(), 'uploads', 'retrospectives');
  private readonly exportsDir = path.resolve(process.cwd(), 'uploads', 'exports');

  constructor(private readonly prisma: PrismaService) {}

  private isInYear(date: Date | null | undefined, year: number): boolean {
    return Boolean(date && date.getUTCFullYear() === year);
  }

  private async loadUserStatsData(userId: string): Promise<LoadedUserActivityData> {
    const [
      user,
      settings,
      userContents,
      sessions,
      activities,
      userSeries,
      seasonRatings,
      episodeProgress,
      diaryEntries,
    ] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { displayName: true },
      }),
      this.prisma.userSettings.findUnique({
        where: { userId },
        select: { languageContent: true },
      }),
      this.prisma.userContent.findMany({
        where: { userId },
        include: { content: { include: contentIncludeForStats } },
      }),
      this.prisma.watchSession.findMany({
        where: { userId },
        include: { content: { include: contentIncludeForStats } },
        orderBy: { watchedAt: 'desc' },
      }),
      this.prisma.activity.findMany({
        where: { userId, deletedAt: null },
        include: { content: { include: contentIncludeForStats } },
        orderBy: { occurredAt: 'desc' },
      }),
      this.prisma.userSeries.findMany({
        where: { userId },
        include: {
          series: {
            include: {
              content: { include: contentIncludeForStats },
            },
          },
        },
      }),
      this.prisma.userSeasonRating.findMany({
        where: { userId },
        include: { season: { select: { seriesId: true, seasonNumber: true } } },
      }),
      this.prisma.userEpisodeProgress.findMany({
        where: { userId },
        include: {
          episode: {
            include: {
              season: {
                include: {
                  series: {
                    include: {
                      content: { include: contentIncludeForStats },
                    },
                  },
                },
              },
            },
          },
        },
      }),
      this.prisma.diaryEntry.findMany({
        where: { userId, deletedAt: null },
        select: { id: true, entryDate: true },
      }),
    ]);

    return {
      preferredLanguage: settings?.languageContent ?? 'pt-BR',
      displayName: user?.displayName ?? null,
      userContents,
      sessions,
      activities,
      userSeries,
      seasonRatings,
      episodeProgress,
      diaryEntries,
    };
  }

  private computeEffectiveRatingMap(data: LoadedUserActivityData): Map<number, number> {
    const ratingsByContent = new Map<number, number>();
    const ucByContent = new Map(data.userContents.map((uc) => [uc.contentId, uc]));
    const sessionsByContent = new Map<number, Array<number | null>>();
    const allContentTypes = new Map<number, 'MOVIE' | 'SERIES'>();

    for (const uc of data.userContents) {
      allContentTypes.set(uc.contentId, uc.content.type);
    }
    for (const s of data.sessions) {
      allContentTypes.set(s.contentId, s.content.type);
      const list = sessionsByContent.get(s.contentId) ?? [];
      list.push(s.rating);
      sessionsByContent.set(s.contentId, list);
    }

    // Series season/episode derived ratings (N2 fallback for series without UserContent.rating)
    const manualSeasonBySeries = new Map<number, Map<number, number>>();
    const seasonIsRegular = new Map<string, boolean>();
    for (const sr of data.seasonRatings) {
      const m = manualSeasonBySeries.get(sr.season.seriesId) ?? new Map<number, number>();
      m.set(sr.seasonId, sr.rating);
      manualSeasonBySeries.set(sr.season.seriesId, m);
      seasonIsRegular.set(`${sr.season.seriesId}:${sr.seasonId}`, sr.season.seasonNumber > 0);
    }

    const epRatingsBySeriesSeason = new Map<number, Map<number, number[]>>();
    for (const ep of data.episodeProgress) {
      allContentTypes.set(ep.episode.season.seriesId, 'SERIES');
      if (typeof ep.rating === 'number') {
        const seriesId = ep.episode.season.seriesId;
        const seasonId = ep.episode.seasonId;
        seasonIsRegular.set(`${seriesId}:${seasonId}`, ep.episode.season.seasonNumber > 0);
        const bySeason = epRatingsBySeriesSeason.get(seriesId) ?? new Map<number, number[]>();
        const list = bySeason.get(seasonId) ?? [];
        list.push(ep.rating);
        bySeason.set(seasonId, list);
        epRatingsBySeriesSeason.set(seriesId, bySeason);
      }
    }

    for (const [contentId, type] of allContentTypes.entries()) {
      const uc = ucByContent.get(contentId);
      if (type === 'MOVIE') {
        const { effectiveRating } = computeEffectiveRating(
          uc?.rating ?? null,
          sessionsByContent.get(contentId) ?? [],
        );
        if (effectiveRating !== null) {
          ratingsByContent.set(contentId, effectiveRating);
        }
      } else {
        if (typeof uc?.rating === 'number' && uc.rating >= 1 && uc.rating <= MAX_RATING_BUCKETS) {
          ratingsByContent.set(contentId, uc.rating);
          continue;
        }
        const manualMap = manualSeasonBySeries.get(contentId) ?? new Map<number, number>();
        const epMap = epRatingsBySeriesSeason.get(contentId) ?? new Map<number, number[]>();
        const seasonIds = new Set([...manualMap.keys(), ...epMap.keys()]);
        const regular: number[] = [];
        const all: number[] = [];
        for (const seasonId of seasonIds) {
          const manual = manualMap.get(seasonId) ?? null;
          const eps = epMap.get(seasonId) ?? [];
          const epAvg =
            eps.length > 0 ? eps.reduce((a, b) => a + b, 0) / eps.length : null;
          const eff = manual ?? epAvg;
          if (eff !== null) {
            all.push(eff);
            if (seasonIsRegular.get(`${contentId}:${seasonId}`)) {
              regular.push(eff);
            }
          }
        }
        const chosen = regular.length > 0 ? regular : all;
        if (chosen.length > 0) {
          ratingsByContent.set(
            contentId,
            Number((chosen.reduce((a, b) => a + b, 0) / chosen.length).toFixed(2)),
          );
        }
      }
    }

    return ratingsByContent;
  }

  private computeTotalsAndCatalog(
    data: LoadedUserActivityData,
    year?: number,
  ): {
    totals: StatsTotalsDto;
    watchedContentMap: Map<number, CatalogMetadataContent>;
  } {
    const watchedContentMap = new Map<number, CatalogMetadataContent>();
    const watchedMovieIds = new Set<number>();
    const watchedSeriesIds = new Set<number>();
    const movieIdsWithSession = new Set<number>();

    const finishedSessions = data.sessions.filter(
      (s) => s.status === 'FINISHED' && (year === undefined || this.isInYear(s.watchedAt, year)),
    );

    let totalWatchMinutes = 0;

    for (const s of finishedSessions) {
      if (s.content.type === 'MOVIE') {
        watchedMovieIds.add(s.contentId);
        movieIdsWithSession.add(s.contentId);
      } else {
        watchedSeriesIds.add(s.contentId);
      }
      watchedContentMap.set(s.contentId, s.content);
      totalWatchMinutes += s.content.runtimeMinutes ?? 0;
    }

    const ucByContent = new Map(data.userContents.map((uc) => [uc.contentId, uc]));

    for (const uc of data.userContents) {
      if (uc.isWatched && (year === undefined || this.isInYear(uc.watchedAddedAt, year))) {
        watchedContentMap.set(uc.contentId, uc.content);
        if (uc.content.type === 'MOVIE') {
          watchedMovieIds.add(uc.contentId);
        } else {
          watchedSeriesIds.add(uc.contentId);
        }
      }
    }

    for (const act of data.activities) {
      if (!act.content) continue;
      if (year !== undefined && !this.isInYear(act.occurredAt, year)) continue;

      if (act.type === 'MOVIE_SESSION') {
        watchedContentMap.set(act.content.id, act.content);
        if (act.content.type === 'MOVIE') {
          watchedMovieIds.add(act.content.id);
        }
      } else if (
        act.type === 'MOVIE_WATCHED' &&
        ucByContent.get(act.content.id)?.isWatched === true
      ) {
        // N5: Only count MOVIE_WATCHED if UserContent.isWatched is still active
        watchedContentMap.set(act.content.id, act.content);
        if (act.content.type === 'MOVIE') {
          watchedMovieIds.add(act.content.id);
        }
      }
    }

    // Add runtime once for watched movies that have no finished WatchSession in this scope
    for (const movieId of watchedMovieIds) {
      if (!movieIdsWithSession.has(movieId)) {
        totalWatchMinutes += watchedContentMap.get(movieId)?.runtimeMinutes ?? 0;
      }
    }

    const watchedEpisodes = data.episodeProgress.filter(
      (ep) => ep.watched && (year === undefined || this.isInYear(ep.watchedAt, year)),
    );
    for (const ep of watchedEpisodes) {
      const seriesContent = ep.episode.season.series.content;
      watchedSeriesIds.add(seriesContent.id);
      watchedContentMap.set(seriesContent.id, seriesContent);
      totalWatchMinutes += ep.episode.runtimeMinutes ?? seriesContent.runtimeMinutes ?? 0;
    }

    for (const us of data.userSeries) {
      const activeInScope =
        year === undefined
          ? us.status !== 'WANT_TO_WATCH'
          : this.isInYear(us.completedAt, year);
      if (activeInScope) {
        watchedSeriesIds.add(us.seriesId);
        watchedContentMap.set(us.seriesId, us.series.content);
      }
    }

    const wishlistCount = data.userContents.filter(
      (uc) => uc.inWishlist && (year === undefined || this.isInYear(uc.wishlistAddedAt, year)),
    ).length;

    const favoritesCount = data.userContents.filter(
      (uc) => uc.isFavorite && (year === undefined || this.isInYear(uc.favoriteAddedAt, year)),
    ).length;

    const totalDiaryEntries = data.diaryEntries.filter(
      (d) => year === undefined || this.isInYear(d.entryDate, year),
    ).length;

    const completedSeries = data.userSeries.filter(
      (us) =>
        us.status === 'COMPLETED' &&
        (year === undefined || this.isInYear(us.completedAt, year)),
    ).length;

    return {
      totals: {
        watchedMovies: watchedMovieIds.size,
        watchedSeries: watchedSeriesIds.size,
        watchedEpisodes: watchedEpisodes.length,
        wishlistCount,
        favoritesCount,
        totalSessions: finishedSessions.length,
        totalDiaryEntries,
        totalWatchMinutes,
        completedSeries,
      },
      watchedContentMap,
    };
  }

  private buildMonthlyActivity(
    data: LoadedUserActivityData,
    months: string[],
  ): MonthlyActivityDto[] {
    const map = new Map<string, MonthlyActivityDto>();
    const movieSeenInMonth = new Map<string, Set<number>>();

    for (const m of months) {
      map.set(m, { month: m, movies: 0, episodes: 0, sessions: 0 });
      movieSeenInMonth.set(m, new Set<number>());
    }

    for (const s of data.sessions) {
      if (s.status !== 'FINISHED') continue;
      const m = toUtcMonthKey(s.watchedAt);
      const bucket = map.get(m);
      if (!bucket) continue;
      bucket.sessions += 1;
      if (s.content.type === 'MOVIE') {
        const seen = movieSeenInMonth.get(m)!;
        if (!seen.has(s.contentId)) {
          seen.add(s.contentId);
          bucket.movies += 1;
        }
      }
    }

    for (const uc of data.userContents) {
      if (!uc.isWatched || !uc.watchedAddedAt || uc.content.type !== 'MOVIE') continue;
      const m = toUtcMonthKey(uc.watchedAddedAt);
      const bucket = map.get(m);
      if (!bucket) continue;
      const seen = movieSeenInMonth.get(m)!;
      if (!seen.has(uc.contentId)) {
        seen.add(uc.contentId);
        bucket.movies += 1;
      }
    }

    const ucByContent = new Map(data.userContents.map((uc) => [uc.contentId, uc]));

    for (const act of data.activities) {
      if (act.type !== 'MOVIE_WATCHED' && act.type !== 'MOVIE_SESSION') continue;
      if (!act.content || act.content.type !== 'MOVIE') continue;
      if (
        act.type === 'MOVIE_WATCHED' &&
        ucByContent.get(act.content.id)?.isWatched !== true
      ) {
        continue;
      }
      const m = toUtcMonthKey(act.occurredAt);
      const bucket = map.get(m);
      if (!bucket) continue;
      const seen = movieSeenInMonth.get(m)!;
      if (!seen.has(act.content.id)) {
        seen.add(act.content.id);
        bucket.movies += 1;
      }
    }

    for (const ep of data.episodeProgress) {
      if (!ep.watched || !ep.watchedAt) continue;
      const m = toUtcMonthKey(ep.watchedAt);
      const bucket = map.get(m);
      if (bucket) {
        bucket.episodes += 1;
      }
    }

    return months.map((m) => map.get(m)!);
  }

  private computeTopGenres(watchedContents: Iterable<CatalogMetadataContent>) {
    const counts = new Map<number, { genreId: number; name: string; count: number }>();
    for (const content of watchedContents) {
      for (const cg of content.genres) {
        const cur = counts.get(cg.genre.id) ?? {
          genreId: cg.genre.id,
          name: cg.genre.name,
          count: 0,
        };
        cur.count += 1;
        counts.set(cg.genre.id, cur);
      }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }

  async getOverview(userId: string, year?: number) {
    const data = await this.loadUserStatsData(userId);
    const { totals, watchedContentMap } = this.computeTotalsAndCatalog(data);
    const ratingMap = this.computeEffectiveRatingMap(data);

    // Ratings aggregation (N2)
    const ratingBuckets = Array.from({ length: MAX_RATING_BUCKETS }, (_, idx) => idx + 1);
    const distCounts = new Map<number, number>(ratingBuckets.map((r) => [r, 0]));
    let ratingSum = 0;
    let ratedCount = 0;
    for (const eff of ratingMap.values()) {
      ratingSum += eff;
      ratedCount += 1;
      const bucket = Math.min(MAX_RATING_BUCKETS, Math.max(1, Math.round(eff)));
      distCounts.set(bucket, (distCounts.get(bucket) ?? 0) + 1);
    }
    const averageEffectiveRating =
      ratedCount > 0 ? Number((ratingSum / ratedCount).toFixed(2)) : null;
    const distribution = ratingBuckets.map((rating) => ({
      rating,
      count: distCounts.get(rating) ?? 0,
    }));

    const watchedList = [...watchedContentMap.values()];
    const topGenres = this.computeTopGenres(watchedList);

    const decadeCounts = new Map<string, number>();
    const countryCounts = new Map<string, number>();
    const peopleCounts = new Map<string, { personId: number; name: string; role: string; count: number }>();

    for (const content of watchedList) {
      if (typeof content.releaseYear === 'number') {
        const decade = `${Math.floor(content.releaseYear / 10) * 10}s`;
        decadeCounts.set(decade, (decadeCounts.get(decade) ?? 0) + 1);
      }
      for (const country of content.originCountries) {
        if (country) {
          countryCounts.set(country, (countryCounts.get(country) ?? 0) + 1);
        }
      }
      const seenPersonRoles = new Set<string>();
      for (const cr of content.credits) {
        const key = `${cr.person.id}:${cr.role}`;
        if (seenPersonRoles.has(key)) continue;
        seenPersonRoles.add(key);
        const cur = peopleCounts.get(key) ?? {
          personId: cr.person.id,
          name: cr.person.name,
          role: cr.role,
          count: 0,
        };
        cur.count += 1;
        peopleCounts.set(key, cur);
      }
    }

    const byDecade = [...decadeCounts.entries()]
      .map(([decade, count]) => ({ decade, count }))
      .sort((a, b) => a.decade.localeCompare(b.decade));

    const topCountries = [...countryCounts.entries()]
      .map(([country, count]) => ({ country, count }))
      .sort((a, b) => b.count - a.count || a.country.localeCompare(b.country))
      .slice(0, 10);

    const topPeople = [...peopleCounts.values()]
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 10);

    const months = year !== undefined ? buildYearMonths(year) : buildTrailing12Months();
    const monthlyActivity = this.buildMonthlyActivity(data, months);

    // Streak dates + available years
    const dateKeys: string[] = [];
    const yearsSet = new Set<number>();

    for (const s of data.sessions) {
      if (s.status === 'FINISHED') {
        dateKeys.push(toUtcDateKey(s.watchedAt));
        yearsSet.add(s.watchedAt.getUTCFullYear());
      }
    }
    for (const ep of data.episodeProgress) {
      if (ep.watched && ep.watchedAt) {
        dateKeys.push(toUtcDateKey(ep.watchedAt));
        yearsSet.add(ep.watchedAt.getUTCFullYear());
      }
    }
    for (const uc of data.userContents) {
      if (uc.isWatched && uc.watchedAddedAt) {
        dateKeys.push(toUtcDateKey(uc.watchedAddedAt));
        yearsSet.add(uc.watchedAddedAt.getUTCFullYear());
      }
    }
    for (const act of data.activities) {
      if (act.type === 'MOVIE_WATCHED' || act.type === 'MOVIE_SESSION' || act.type === 'EPISODE_WATCHED') {
        dateKeys.push(toUtcDateKey(act.occurredAt));
      }
      yearsSet.add(act.occurredAt.getUTCFullYear());
    }
    for (const d of data.diaryEntries) {
      yearsSet.add(d.entryDate.getUTCFullYear());
    }

    const streakDays = computeStreaks(dateKeys);

    const seriesCompletionRate =
      data.userSeries.length > 0
        ? Number(((totals.completedSeries / data.userSeries.length) * 100).toFixed(2))
        : 0;

    const availableYears = [...yearsSet].sort((a, b) => b - a);

    const baseResponse = {
      totals,
      ratings: {
        averageEffectiveRating,
        ratedCount,
        distribution,
      },
      topGenres,
      byDecade,
      topCountries,
      topPeople,
      monthlyActivity,
      streakDays,
      seriesCompletionRate,
      availableYears,
    };

    const selectedYear = year ?? new Date().getUTCFullYear();
    const yearScoped = this.computeTotalsAndCatalog(data, selectedYear);

    return {
      ...baseResponse,
      year: selectedYear,
      yearTotals: yearScoped.totals,
    };
  }

  private buildRetrospectiveSnapshot(
    data: LoadedUserActivityData,
    year: number,
  ): RetrospectiveSnapshot {
    const yearScoped = this.computeTotalsAndCatalog(data, year);
    const ratingMap = this.computeEffectiveRatingMap(data);
    const watchedList = [...yearScoped.watchedContentMap.values()];
    const topGenres = this.computeTopGenres(watchedList).slice(0, 10);

    const ratedInYear: number[] = [];
    const topTitles: RetrospectiveTopTitle[] = watchedList
      .map((c) => {
        const eff = ratingMap.get(c.id) ?? null;
        if (eff !== null) ratedInYear.push(eff);
        const localized = resolveLocalizedTranslation(
          c.translations,
          c.originalTitle,
          data.preferredLanguage,
        );
        return {
          contentId: c.id,
          type: c.type,
          title: localized.title,
          releaseYear: c.releaseYear,
          posterPath: c.posterPath,
          effectiveRating: eff,
        };
      })
      .sort(
        (a, b) =>
          (b.effectiveRating ?? -1) - (a.effectiveRating ?? -1) ||
          a.title.localeCompare(b.title),
      )
      .slice(0, 5);

    const averageEffectiveRating =
      ratedInYear.length > 0
        ? Number((ratedInYear.reduce((a, b) => a + b, 0) / ratedInYear.length).toFixed(2))
        : null;

    const monthlyActivity = this.buildMonthlyActivity(data, buildYearMonths(year));

    return {
      year,
      watchedMovies: yearScoped.totals.watchedMovies,
      watchedSeries: yearScoped.totals.watchedSeries,
      watchedEpisodes: yearScoped.totals.watchedEpisodes,
      totalSessions: yearScoped.totals.totalSessions,
      totalWatchMinutes: yearScoped.totals.totalWatchMinutes,
      averageEffectiveRating,
      topGenres,
      topTitles,
      monthlyActivity,
    };
  }

  private toRetrospectiveDto(row: {
    id: string;
    year: number;
    status: string;
    snapshot: Prisma.JsonValue | null;
    imageKey: string | null;
    pdfKey: string | null;
    shareToken: string | null;
    generatedAt: Date | null;
    createdAt: Date;
  }) {
    return {
      id: row.id,
      year: row.year,
      status: row.status,
      snapshot: row.snapshot ? sanitizeRetrospectiveSnapshot(row.snapshot) : null,
      imageUrl: row.imageKey ? `/api/v1/retrospective/${row.year}/image` : null,
      pdfUrl: row.pdfKey ? `/api/v1/retrospective/${row.year}/pdf` : null,
      shareToken: row.shareToken,
      sharePath: row.shareToken ? `/compartilhar/retrospectiva/${row.shareToken}` : null,
      generatedAt: row.generatedAt ? row.generatedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async getRetrospective(userId: string, year: number) {
    const row = await this.prisma.yearlyRetrospective.findUnique({
      where: { userId_year: { userId, year } },
    });
    if (!row) {
      return {
        id: null,
        year,
        status: 'PENDING' as const,
        snapshot: null,
        imageUrl: null,
        pdfUrl: null,
        shareToken: null,
        sharePath: null,
        generatedAt: null,
        createdAt: null,
      };
    }
    return this.toRetrospectiveDto(row);
  }

  private buildRetrospectivePdfSections(snapshot: RetrospectiveSnapshot): PdfSection[] {
    return [
      {
        heading: 'Resumo do Ano',
        lines: [
          `Filmes assistidos: ${snapshot.watchedMovies}`,
          `Séries acompanhadas: ${snapshot.watchedSeries}`,
          `Episódios assistidos: ${snapshot.watchedEpisodes}`,
          `Sessões finalizadas: ${snapshot.totalSessions}`,
          `Tempo total assistido: ${snapshot.totalWatchMinutes} minutos`,
          `Nota média efetiva: ${snapshot.averageEffectiveRating !== null ? snapshot.averageEffectiveRating.toFixed(2) : 'Sem notas'}`,
        ],
      },
      {
        heading: 'Gêneros mais assistidos',
        lines: snapshot.topGenres.map((g, i) => `${i + 1}. ${g.name}: ${g.count}`),
      },
      {
        heading: 'Top 5 Títulos',
        lines: snapshot.topTitles.map((t, i) => {
          const yr = t.releaseYear ? ` (${t.releaseYear})` : '';
          const rt =
            t.effectiveRating !== null
              ? ` - Nota ${t.effectiveRating.toFixed(1)}/${MAX_RATING_BUCKETS}`
              : '';
          return `${i + 1}. ${t.title}${yr} [${t.type}]${rt}`;
        }),
      },
    ];
  }

  async generateRetrospective(userId: string, year: number) {
    const data = await this.loadUserStatsData(userId);
    const snapshot = this.buildRetrospectiveSnapshot(data, year);

    const pngBuffer = await renderRetrospectivePng(snapshot, data.displayName);
    const pdfBuffer = await renderPdfDocument(
      `CineMatch Retrospectiva ${year}`,
      data.displayName ? `Perfil: ${data.displayName}` : 'Resumo anual personalizado',
      this.buildRetrospectivePdfSections(snapshot),
    );

    await fs.mkdir(this.retrospectivesDir, { recursive: true });
    const imageKey = `${randomUUID()}.png`;
    const pdfKey = `${randomUUID()}.pdf`;

    await Promise.all([
      fs.writeFile(path.join(this.retrospectivesDir, imageKey), pngBuffer),
      fs.writeFile(path.join(this.retrospectivesDir, pdfKey), pdfBuffer),
    ]);

    const existing = await this.prisma.yearlyRetrospective.findUnique({
      where: { userId_year: { userId, year } },
      select: { imageKey: true, pdfKey: true },
    });

    const now = new Date();
    const saved = await this.prisma.yearlyRetrospective.upsert({
      where: { userId_year: { userId, year } },
      update: {
        status: 'DONE',
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
        imageKey,
        pdfKey,
        generatedAt: now,
      },
      create: {
        userId,
        year,
        status: 'DONE',
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
        imageKey,
        pdfKey,
        generatedAt: now,
      },
    });

    if (existing?.imageKey && SAFE_UUID_FILE_REGEX.test(existing.imageKey)) {
      await fs.unlink(path.join(this.retrospectivesDir, existing.imageKey)).catch(() => undefined);
    }
    if (existing?.pdfKey && SAFE_UUID_FILE_REGEX.test(existing.pdfKey)) {
      await fs.unlink(path.join(this.retrospectivesDir, existing.pdfKey)).catch(() => undefined);
    }

    return this.toRetrospectiveDto(saved);
  }

  private resolveSafeFilePath(baseDir: string, key: string): string {
    const safeName = path.basename(key);
    if (safeName !== key || !SAFE_UUID_FILE_REGEX.test(safeName)) {
      throw new NotFoundException('Arquivo não encontrado.');
    }
    const resolved = path.resolve(baseDir, safeName);
    if (!resolved.startsWith(`${baseDir}${path.sep}`)) {
      throw new NotFoundException('Arquivo não encontrado.');
    }
    return resolved;
  }

  async readRetrospectiveImage(userId: string, year: number): Promise<Buffer> {
    const row = await this.prisma.yearlyRetrospective.findUnique({
      where: { userId_year: { userId, year } },
      select: { imageKey: true, status: true },
    });
    if (!row || !row.imageKey || row.status !== 'DONE') {
      throw new NotFoundException('Imagem da retrospectiva ainda não foi gerada.');
    }
    const filePath = this.resolveSafeFilePath(this.retrospectivesDir, row.imageKey);
    try {
      return await fs.readFile(filePath);
    } catch {
      throw new NotFoundException('Arquivo da retrospectiva não encontrado.');
    }
  }

  async readRetrospectivePdf(userId: string, year: number): Promise<Buffer> {
    const row = await this.prisma.yearlyRetrospective.findUnique({
      where: { userId_year: { userId, year } },
      select: { pdfKey: true, status: true },
    });
    if (!row || !row.pdfKey || row.status !== 'DONE') {
      throw new NotFoundException('PDF da retrospectiva ainda não foi gerado.');
    }
    const filePath = this.resolveSafeFilePath(this.retrospectivesDir, row.pdfKey);
    try {
      return await fs.readFile(filePath);
    } catch {
      throw new NotFoundException('Arquivo PDF da retrospectiva não encontrado.');
    }
  }

  async shareRetrospective(userId: string, year: number) {
    const existing = await this.prisma.yearlyRetrospective.findUnique({
      where: { userId_year: { userId, year } },
      select: { id: true, status: true, shareToken: true },
    });
    if (!existing || existing.status !== 'DONE') {
      throw new NotFoundException('Gere a retrospectiva deste ano antes de compartilhar.');
    }
    const shareToken = existing.shareToken ?? randomBytes(24).toString('base64url');
    if (!existing.shareToken) {
      await this.prisma.yearlyRetrospective.update({
        where: { id: existing.id },
        data: { shareToken },
      });
    }
    return {
      shareToken,
      sharePath: `/compartilhar/retrospectiva/${shareToken}`,
    };
  }

  async revokeRetrospectiveShare(userId: string, year: number) {
    const existing = await this.prisma.yearlyRetrospective.findUnique({
      where: { userId_year: { userId, year } },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Retrospectiva não encontrada.');
    }
    await this.prisma.yearlyRetrospective.update({
      where: { id: existing.id },
      data: { shareToken: null },
    });
    return { ok: true };
  }

  async getSharedRetrospective(token: string) {
    const row = await this.prisma.yearlyRetrospective.findUnique({
      where: { shareToken: token },
      select: {
        year: true,
        status: true,
        snapshot: true,
        generatedAt: true,
        user: { select: { displayName: true } },
      },
    });
    if (!row || row.status !== 'DONE' || !row.snapshot) {
      throw new NotFoundException('Retrospectiva compartilhada não encontrada.');
    }
    return {
      year: row.year,
      displayName: row.user.displayName ?? null,
      snapshot: sanitizeRetrospectiveSnapshot(row.snapshot),
      generatedAt: row.generatedAt ? row.generatedAt.toISOString() : null,
    };
  }

  // ==================== DATA EXPORTS ====================

  private toExportDto(row: {
    id: string;
    kind: ExportKind;
    format: ExportFormat;
    status: string;
    objectKey: string | null;
    expiresAt: Date | null;
    createdAt: Date;
    completedAt: Date | null;
  }) {
    return {
      id: row.id,
      kind: row.kind,
      format: row.format,
      status: row.status,
      downloadUrl:
        row.objectKey && row.status === 'DONE' ? `/api/v1/exports/${row.id}/download` : null,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    };
  }

  async listExports(userId: string) {
    const rows = await this.prisma.dataExport.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return {
      items: rows.map((r) => this.toExportDto(r)),
    };
  }

  async createExport(userId: string, dto: CreateExportDto) {
    if (dto.format === 'PNG' && dto.kind !== 'RETROSPECTIVE') {
      throw new BadRequestException('O formato PNG só é permitido para exportação de retrospectiva.');
    }

    const ext = dto.format.toLowerCase();
    const objectKey = `${randomUUID()}.${ext}`;
    await fs.mkdir(this.exportsDir, { recursive: true });

    let fileBytes: Buffer;

    if (dto.kind === 'RETROSPECTIVE') {
      const targetYear = dto.year ?? new Date().getUTCFullYear();
      const data = await this.loadUserStatsData(userId);
      const snapshot = this.buildRetrospectiveSnapshot(data, targetYear);

      if (dto.format === 'PNG') {
        fileBytes = await renderRetrospectivePng(snapshot, data.displayName);
      } else if (dto.format === 'PDF') {
        fileBytes = await renderPdfDocument(
          `CineMatch Retrospectiva ${targetYear}`,
          data.displayName ? `Perfil: ${data.displayName}` : 'Resumo anual',
          this.buildRetrospectivePdfSections(snapshot),
        );
      } else if (dto.format === 'JSON') {
        fileBytes = Buffer.from(JSON.stringify(snapshot, null, 2), 'utf-8');
      } else {
        const header = ['year', 'watchedMovies', 'watchedSeries', 'watchedEpisodes', 'totalSessions', 'totalWatchMinutes', 'averageEffectiveRating'].join(',');
        const row = [
          snapshot.year,
          snapshot.watchedMovies,
          snapshot.watchedSeries,
          snapshot.watchedEpisodes,
          snapshot.totalSessions,
          snapshot.totalWatchMinutes,
          snapshot.averageEffectiveRating ?? '',
        ]
          .map(escapeCsvField)
          .join(',');
        fileBytes = Buffer.from([header, row].join('\r\n'), 'utf-8');
      }
    } else if (dto.kind === 'MY_LIST') {
      fileBytes = await this.buildMyListExportBytes(userId, dto.format);
    } else if (dto.kind === 'HISTORY_DIARY') {
      fileBytes = await this.buildHistoryDiaryExportBytes(userId, dto.format);
    } else {
      fileBytes = await this.buildFullAccountExportBytes(userId, dto.format);
    }

    await fs.writeFile(path.join(this.exportsDir, objectKey), fileBytes);

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const created = await this.prisma.dataExport.create({
      data: {
        userId,
        kind: dto.kind,
        format: dto.format,
        status: 'DONE',
        objectKey,
        completedAt: now,
        expiresAt,
      },
    });

    return this.toExportDto(created);
  }

  private async buildMyListExportBytes(
    userId: string,
    format: ExportFormat,
  ): Promise<Buffer> {
    const [items, sessions, settings] = await Promise.all([
      this.prisma.userContent.findMany({
        where: { userId },
        include: {
          content: {
            include: {
              translations: true,
              genres: { include: { genre: true } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.watchSession.findMany({
        where: { userId },
        orderBy: { watchedAt: 'desc' },
      }),
      this.prisma.userSettings.findUnique({
        where: { userId },
        select: { languageContent: true },
      }),
    ]);

    const lang = settings?.languageContent ?? 'pt-BR';
    const sessionsByContent = new Map<number, typeof sessions>();
    for (const s of sessions) {
      const list = sessionsByContent.get(s.contentId) ?? [];
      list.push(s);
      sessionsByContent.set(s.contentId, list);
    }

    const rows = items.map((uc) => {
      const contentSessions = sessionsByContent.get(uc.contentId) ?? [];
      const { effectiveRating } = computeEffectiveRating(
        uc.rating,
        contentSessions.map((s) => s.rating),
      );
      const localized = resolveLocalizedTranslation(
        uc.content.translations,
        uc.content.originalTitle,
        lang,
      );
      return {
        contentId: uc.contentId,
        type: uc.content.type,
        title: localized.title,
        releaseYear: uc.content.releaseYear,
        isWatched: uc.isWatched,
        inWishlist: uc.inWishlist,
        isFavorite: uc.isFavorite,
        liked: uc.liked,
        rating: uc.rating,
        effectiveRating,
        note: uc.note,
      };
    });

    if (format === 'JSON') {
      return Buffer.from(JSON.stringify({ kind: 'MY_LIST', items: rows }, null, 2), 'utf-8');
    }

    if (format === 'PDF') {
      return renderPdfDocument(
        'CineMatch — Minha Lista',
        `Total de títulos: ${rows.length}`,
        [
          {
            heading: 'Itens',
            lines: rows.map(
              (r) =>
                `[${r.type}] ${r.title}${r.releaseYear ? ` (${r.releaseYear})` : ''} | Assistido: ${r.isWatched ? 'Sim' : 'Não'} | Wishlist: ${r.inWishlist ? 'Sim' : 'Não'} | Nota: ${r.effectiveRating ?? '-'}`,
            ),
          },
        ],
      );
    }

    const header = [
      'contentId',
      'type',
      'title',
      'releaseYear',
      'isWatched',
      'inWishlist',
      'isFavorite',
      'liked',
      'rating',
      'effectiveRating',
      'note',
    ].join(',');
    const lines = rows.map((r) =>
      [
        r.contentId,
        r.type,
        r.title,
        r.releaseYear,
        r.isWatched,
        r.inWishlist,
        r.isFavorite,
        r.liked,
        r.rating,
        r.effectiveRating,
        r.note,
      ]
        .map(escapeCsvField)
        .join(','),
    );
    return Buffer.from([header, ...lines].join('\r\n'), 'utf-8');
  }

  private async buildHistoryDiaryExportBytes(
    userId: string,
    format: ExportFormat,
  ): Promise<Buffer> {
    const [activities, diaryEntries, settings] = await Promise.all([
      this.prisma.activity.findMany({
        where: { userId, deletedAt: null },
        include: { content: { include: { translations: true } } },
        orderBy: { occurredAt: 'desc' },
      }),
      this.prisma.diaryEntry.findMany({
        where: { userId, deletedAt: null },
        include: { content: { include: { translations: true } } },
        orderBy: { entryDate: 'desc' },
      }),
      this.prisma.userSettings.findUnique({
        where: { userId },
        select: { languageContent: true },
      }),
    ]);

    const lang = settings?.languageContent ?? 'pt-BR';

    const activityRows = activities.map((a) => ({
      id: a.id,
      type: a.type,
      occurredAt: a.occurredAt.toISOString(),
      contentTitle: a.content
        ? resolveLocalizedTranslation(a.content.translations, a.content.originalTitle, lang).title
        : null,
      rating: a.rating,
      note: a.note,
    }));

    const diaryRows = diaryEntries.map((d) => ({
      id: d.id,
      entryDate: d.entryDate.toISOString(),
      contentTitle: d.content
        ? resolveLocalizedTranslation(d.content.translations, d.content.originalTitle, lang).title
        : null,
      body: d.body,
    }));

    if (format === 'JSON') {
      return Buffer.from(
        JSON.stringify({ kind: 'HISTORY_DIARY', activities: activityRows, diaryEntries: diaryRows }, null, 2),
        'utf-8',
      );
    }

    if (format === 'PDF') {
      return renderPdfDocument(
        'CineMatch — Histórico e Diário',
        `Atividades: ${activityRows.length} | Entradas do diário: ${diaryRows.length}`,
        [
          {
            heading: 'Atividades recentes',
            lines: activityRows
              .slice(0, 100)
              .map(
                (a) =>
                  `${a.occurredAt.slice(0, 10)} [${a.type}] ${a.contentTitle ?? ''}${a.rating ? ` (Nota ${a.rating})` : ''}`,
              ),
          },
          {
            heading: 'Diário',
            lines: diaryRows
              .slice(0, 100)
              .map(
                (d) =>
                  `${d.entryDate.slice(0, 10)}${d.contentTitle ? ` — ${d.contentTitle}` : ''}: ${d.body}`,
              ),
          },
        ],
      );
    }

    const header = ['recordType', 'id', 'date', 'subType', 'contentTitle', 'rating', 'text'].join(',');
    const lines = [
      ...activityRows.map((a) =>
        ['ACTIVITY', a.id, a.occurredAt, a.type, a.contentTitle, a.rating, a.note]
          .map(escapeCsvField)
          .join(','),
      ),
      ...diaryRows.map((d) =>
        ['DIARY', d.id, d.entryDate, 'DIARY_ENTRY', d.contentTitle, '', d.body]
          .map(escapeCsvField)
          .join(','),
      ),
    ];
    return Buffer.from([header, ...lines].join('\r\n'), 'utf-8');
  }

  private async buildFullAccountExportBytes(
    userId: string,
    format: ExportFormat,
  ): Promise<Buffer> {
    const [
      user,
      settings,
      userContents,
      watchSessions,
      userSeries,
      activities,
      diaryEntries,
      collections,
      releaseAlerts,
    ] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          displayName: true,
          timeZone: true,
          createdAt: true,
        },
      }),
      this.prisma.userSettings.findUnique({ where: { userId } }),
      this.prisma.userContent.findMany({ where: { userId } }),
      this.prisma.watchSession.findMany({ where: { userId } }),
      this.prisma.userSeries.findMany({ where: { userId } }),
      this.prisma.activity.findMany({ where: { userId, deletedAt: null } }),
      this.prisma.diaryEntry.findMany({ where: { userId, deletedAt: null } }),
      this.prisma.collection.findMany({
        where: { userId, deletedAt: null },
        include: { items: true },
      }),
      this.prisma.userReleaseAlert.findMany({ where: { userId } }),
    ]);

    const payload = {
      kind: 'FULL_ACCOUNT',
      exportedAt: new Date().toISOString(),
      user,
      settings,
      userContents,
      watchSessions,
      userSeries,
      activities,
      diaryEntries,
      collections,
      releaseAlerts,
    };

    if (format === 'JSON') {
      return Buffer.from(JSON.stringify(payload, null, 2), 'utf-8');
    }

    if (format === 'PDF') {
      return renderPdfDocument(
        'CineMatch — Exportação Completa da Conta',
        user?.displayName ?? user?.email ?? userId,
        [
          {
            heading: 'Resumo da Conta',
            lines: [
              `E-mail: ${user?.email ?? ''}`,
              `Nome: ${user?.displayName ?? '-'}`,
              `Fuso horário: ${user?.timeZone ?? 'America/Sao_Paulo'}`,
              `Itens na biblioteca: ${userContents.length}`,
              `Sessões assistidas: ${watchSessions.length}`,
              `Séries acompanhadas: ${userSeries.length}`,
              `Atividades: ${activities.length}`,
              `Entradas de diário: ${diaryEntries.length}`,
              `Coleções: ${collections.length}`,
              `Alertas de lançamento: ${releaseAlerts.length}`,
            ],
          },
        ],
      );
    }

    const header = ['section', 'count', 'summary'].join(',');
    const rows = [
      ['USER', 1, user?.email ?? ''],
      ['LIBRARY', userContents.length, 'UserContent entries'],
      ['SESSIONS', watchSessions.length, 'WatchSession entries'],
      ['SERIES', userSeries.length, 'UserSeries entries'],
      ['ACTIVITIES', activities.length, 'Activity entries'],
      ['DIARY', diaryEntries.length, 'DiaryEntry entries'],
      ['COLLECTIONS', collections.length, 'Collection entries'],
      ['RELEASE_ALERTS', releaseAlerts.length, 'UserReleaseAlert entries'],
    ].map((r) => r.map(escapeCsvField).join(','));

    return Buffer.from([header, ...rows].join('\r\n'), 'utf-8');
  }

  async downloadExport(userId: string, exportId: string): Promise<{
    buffer: Buffer;
    mimeType: string;
    filename: string;
  }> {
    const row = await this.prisma.dataExport.findFirst({
      where: { id: exportId, userId },
    });
    if (!row) {
      throw new NotFoundException('Exportação não encontrada.');
    }
    if (row.expiresAt && row.expiresAt < new Date()) {
      throw new NotFoundException('Exportação expirada.');
    }
    if (!row.objectKey || row.status !== 'DONE') {
      throw new NotFoundException('Arquivo de exportação indisponível.');
    }

    const filePath = this.resolveSafeFilePath(this.exportsDir, row.objectKey);
    let buffer: Buffer;
    try {
      buffer = await fs.readFile(filePath);
    } catch {
      throw new NotFoundException('Arquivo de exportação não encontrado.');
    }

    const mimeMap: Record<ExportFormat, { mimeType: string; ext: string }> = {
      CSV: { mimeType: 'text/csv; charset=utf-8', ext: 'csv' },
      JSON: { mimeType: 'application/json; charset=utf-8', ext: 'json' },
      PDF: { mimeType: 'application/pdf', ext: 'pdf' },
      PNG: { mimeType: 'image/png', ext: 'png' },
    };
    const meta = mimeMap[row.format];
    return {
      buffer,
      mimeType: meta.mimeType,
      filename: `cinematch-${row.kind.toLowerCase()}-${row.id.slice(0, 8)}.${meta.ext}`,
    };
  }
}
