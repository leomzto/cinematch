import type { ProductionStatus } from '@cinematch/database';
import { MAX_RATING_BUCKETS } from '@cinematch/shared';

export interface EpisodeInput {
  id: number;
  episodeNumber: number;
  name: string | null;
  overview: string | null;
  airDate: Date | null;
  runtimeMinutes: number | null;
  stillPath: string | null;
  tmdbRating: number | null;
}

export interface SeasonInput {
  id: number;
  seasonNumber: number;
  name: string | null;
  airDate: Date | null;
  episodeCount: number | null;
  posterPath: string | null;
  episodes: EpisodeInput[];
}

export interface EpisodeProgressLike {
  watched: boolean;
  watchedAt: Date | null;
  rating: number | null;
  comment: string | null;
}

export interface NextEpisodeDto {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  name: string | null;
  airDate: string | null;
}

export interface EpisodeDto {
  id: number;
  episodeNumber: number;
  name: string | null;
  overview: string | null;
  airDate: string | null;
  isAired: boolean;
  runtimeMinutes: number | null;
  stillPath: string | null;
  tmdbRating: number | null;
  spoilerHidden: boolean;
  watched: boolean;
  watchedAt: string | null;
  rating: number | null;
  comment: string | null;
}

export interface SeasonProgressDto {
  id: number;
  seasonNumber: number;
  name: string | null;
  airDate: string | null;
  episodeCount: number | null;
  posterPath: string | null;
  watchedCount: number;
  totalAiredCount: number;
  userRating: number | null;
  effectiveRating: number | null;
  episodes: EpisodeDto[];
}

export function getTodayUtcDateString(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function isEpisodeAired(
  airDate: Date | null | undefined,
  todayUtc = getTodayUtcDateString(),
): boolean {
  if (!airDate) return false;
  return airDate.toISOString().slice(0, 10) <= todayUtc;
}

export function averageValidRatings(
  values: Array<number | null | undefined>,
): number | null {
  const valid = values.filter(
    (v): v is number =>
      typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= MAX_RATING_BUCKETS,
  );
  if (valid.length === 0) return null;
  const sum = valid.reduce((acc, r) => acc + r, 0);
  return Number((sum / valid.length).toFixed(2));
}

export function computeDerivedSeriesProgress(params: {
  seasons: SeasonInput[];
  progressByEpisodeId: Map<number, EpisodeProgressLike>;
  seasonRatingBySeasonId: Map<number, number>;
  seriesUserRating: number | null;
  sessionRatings?: Array<number | null | undefined>;
  strictSpoilerProtection: boolean;
  todayUtc?: string;
}): {
  watchedEpisodesCount: number;
  totalAiredEpisodes: number;
  completionPercent: number;
  nextEpisode: NextEpisodeDto | null;
  effectiveSeriesRating: number | null;
  seasons: SeasonProgressDto[];
} {
  const todayUtc = params.todayUtc ?? getTodayUtcDateString();
  const sortedSeasons = [...params.seasons].sort(
    (a, b) => a.seasonNumber - b.seasonNumber,
  );

  let watchedEpisodesCount = 0;
  let totalAiredEpisodes = 0;
  let nextEpisode: NextEpisodeDto | null = null;
  const seasonEffectiveRatings: number[] = [];

  const seasons: SeasonProgressDto[] = sortedSeasons.map((season) => {
    const sortedEpisodes = [...season.episodes].sort(
      (a, b) => a.episodeNumber - b.episodeNumber,
    );
    const isRegularSeason = season.seasonNumber > 0;

    let watchedCount = 0;
    let totalAiredCount = 0;
    const episodeRatings: Array<number | null> = [];

    const episodes: EpisodeDto[] = sortedEpisodes.map((ep) => {
      const prog = params.progressByEpisodeId.get(ep.id);
      const watched = prog?.watched ?? false;
      const aired = isEpisodeAired(ep.airDate, todayUtc);
      const spoilerHidden = params.strictSpoilerProtection && !watched;

      if (aired) {
        totalAiredCount += 1;
        if (watched) {
          watchedCount += 1;
        }
      }

      if (isRegularSeason && aired) {
        totalAiredEpisodes += 1;
        if (watched) {
          watchedEpisodesCount += 1;
        } else if (!nextEpisode) {
          nextEpisode = {
            id: ep.id,
            seasonNumber: season.seasonNumber,
            episodeNumber: ep.episodeNumber,
            name: ep.name,
            airDate: ep.airDate ? ep.airDate.toISOString().slice(0, 10) : null,
          };
        }
      }

      if (prog?.rating !== undefined && prog.rating !== null) {
        episodeRatings.push(prog.rating);
      }

      return {
        id: ep.id,
        episodeNumber: ep.episodeNumber,
        name: ep.name,
        overview: spoilerHidden ? null : ep.overview,
        airDate: ep.airDate ? ep.airDate.toISOString().slice(0, 10) : null,
        isAired: aired,
        runtimeMinutes: ep.runtimeMinutes,
        stillPath: spoilerHidden ? null : ep.stillPath,
        tmdbRating: ep.tmdbRating,
        spoilerHidden,
        watched,
        watchedAt: prog?.watchedAt ? prog.watchedAt.toISOString() : null,
        rating: prog?.rating ?? null,
        comment: prog?.comment ?? null,
      };
    });

    const userRating = params.seasonRatingBySeasonId.get(season.id) ?? null;
    const episodeAverage = averageValidRatings(episodeRatings);
    const effectiveRating = userRating ?? episodeAverage;

    if (isRegularSeason && effectiveRating !== null) {
      seasonEffectiveRatings.push(effectiveRating);
    }

    return {
      id: season.id,
      seasonNumber: season.seasonNumber,
      name: season.name,
      airDate: season.airDate ? season.airDate.toISOString().slice(0, 10) : null,
      episodeCount: season.episodeCount,
      posterPath: season.posterPath,
      watchedCount,
      totalAiredCount,
      userRating,
      effectiveRating,
      episodes,
    };
  });

  // Fallback to specials if no regular season had ratings
  const allSeasonEffectiveRatings =
    seasonEffectiveRatings.length > 0
      ? seasonEffectiveRatings
      : seasons
          .map((s) => s.effectiveRating)
          .filter((r): r is number => r !== null);

  const effectiveSeriesRating =
    params.seriesUserRating ??
    averageValidRatings(allSeasonEffectiveRatings) ??
    averageValidRatings(params.sessionRatings ?? []);

  const completionPercent =
    totalAiredEpisodes > 0
      ? Number(((watchedEpisodesCount / totalAiredEpisodes) * 100).toFixed(2))
      : 0;

  return {
    watchedEpisodesCount,
    totalAiredEpisodes,
    completionPercent,
    nextEpisode,
    effectiveSeriesRating,
    seasons,
  };
}

export function shouldSeriesAutoComplete(params: {
  watchedEpisodesCount: number;
  totalAiredEpisodes: number;
  contentStatus: ProductionStatus;
  nextEpisodeAirDate: Date | null | undefined;
  todayUtc?: string;
}): boolean {
  if (
    params.totalAiredEpisodes <= 0 ||
    params.watchedEpisodesCount < params.totalAiredEpisodes
  ) {
    return false;
  }
  const todayUtc = params.todayUtc ?? getTodayUtcDateString();
  const isEndedStatus =
    params.contentStatus === 'ENDED' || params.contentStatus === 'CANCELED';
  const hasUpcoming = Boolean(
    params.nextEpisodeAirDate &&
      params.nextEpisodeAirDate.toISOString().slice(0, 10) > todayUtc,
  );
  return isEndedStatus && !hasUpcoming;
}
