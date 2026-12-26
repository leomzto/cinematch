import type { ContentType, Prisma, ProductionStatus } from '@claquet/database';
import { computeEffectiveRating, type ContentCardDto } from '@claquet/shared';

/** TMDB TV Genre IDs para reality shows (10764) e talk/variedades (10767). */
export const EXCLUDED_TV_GENRE_IDS = [10764, 10767] as const;
export const EXCLUDED_TV_GENRES_PARAM = '10764,10767';
export const EXCLUDED_TV_TYPES = new Set(['reality', 'talk show']);

const EXCLUDED_TV_GENRE_SET = new Set<number>(EXCLUDED_TV_GENRE_IDS);

export const EXCLUDED_REALITY_VARIETY_WHERE: Prisma.ContentWhereInput = {
  genres: {
    none: {
      genreId: { in: [...EXCLUDED_TV_GENRE_IDS] },
    },
  },
};

export function hasExcludedRealityGenre(genreIds?: ReadonlyArray<number> | null): boolean {
  if (!genreIds || genreIds.length === 0) return false;
  return genreIds.some((id) => EXCLUDED_TV_GENRE_SET.has(id));
}

export function isExcludedRealitySeriesMeta(meta: {
  genre_ids?: ReadonlyArray<number> | null;
  genres?: ReadonlyArray<{ id: number }> | null;
  type?: string | null;
}): boolean {
  if (hasExcludedRealityGenre(meta.genre_ids)) return true;
  if (meta.genres?.some((g) => EXCLUDED_TV_GENRE_SET.has(g.id))) return true;
  if (meta.type && EXCLUDED_TV_TYPES.has(meta.type.trim().toLowerCase())) return true;
  return false;
}

const UNRELEASED_STATUSES = new Set<ProductionStatus>([
  'RUMORED',
  'PLANNED',
  'IN_PRODUCTION',
  'POST_PRODUCTION',
]);

export function isContentUnreleased(
  status: ProductionStatus,
  releaseDate: Date | null | undefined,
): boolean {
  if (releaseDate instanceof Date && !Number.isNaN(releaseDate.getTime())) {
    const todayUtc = new Date().toISOString().slice(0, 10);
    const releaseUtc = releaseDate.toISOString().slice(0, 10);
    return releaseUtc > todayUtc;
  }
  return UNRELEASED_STATUSES.has(status);
}

export interface TranslationLike {
  language: string;
  title: string;
  overview: string | null;
  tagline?: string | null;
}

export function resolveLocalizedTranslation(
  translations: TranslationLike[],
  originalTitle: string,
  preferredLanguage = 'pt-BR',
): { title: string; overview: string | null; tagline: string | null } {
  const preferred =
    translations.find((t) => t.language.toLowerCase() === preferredLanguage.toLowerCase()) ??
    translations.find((t) => t.language.toLowerCase() === 'pt-br') ??
    translations.find((t) => t.language.toLowerCase().startsWith('en')) ??
    translations[0];

  return {
    title: preferred?.title?.trim() ? preferred.title : originalTitle,
    overview: preferred?.overview ?? null,
    tagline: preferred?.tagline ?? null,
  };
}

export interface ContentCardInput {
  id: number;
  type: ContentType;
  tmdbId: number;
  originalTitle: string;
  releaseYear: number | null;
  releaseDate: Date | null;
  status: ProductionStatus;
  runtimeMinutes: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  tmdbRating: number | null;
  tmdbVoteCount: number | null;
  imdbRating: number | null;
  effectiveBrAge: number | null;
  translations: TranslationLike[];
  genres: Array<{ genre: { id: number; name: string } }>;
}

export interface UserContentLike {
  isWatched: boolean;
  inWishlist: boolean;
  isFavorite: boolean;
  liked: boolean | null;
  rating: number | null;
}

export function toContentCardDto(
  content: ContentCardInput,
  userContent?: UserContentLike | null,
  sessionRatings: Array<number | null | undefined> = [],
  preferredLanguage = 'pt-BR',
): ContentCardDto {
  const localized = resolveLocalizedTranslation(
    content.translations,
    content.originalTitle,
    preferredLanguage,
  );
  const { effectiveRating } = computeEffectiveRating(userContent?.rating ?? null, sessionRatings);

  return {
    id: content.id,
    type: content.type,
    tmdbId: content.tmdbId,
    title: localized.title,
    originalTitle: content.originalTitle,
    overview: localized.overview,
    releaseYear: content.releaseYear,
    releaseDate: content.releaseDate ? content.releaseDate.toISOString().slice(0, 10) : null,
    status: content.status,
    runtimeMinutes: content.runtimeMinutes,
    posterPath: content.posterPath,
    backdropPath: content.backdropPath,
    tmdbRating: content.tmdbRating,
    tmdbVoteCount: content.tmdbVoteCount,
    imdbRating: content.imdbRating,
    effectiveBrAge: content.effectiveBrAge,
    genres: content.genres.map((g) => ({ id: g.genre.id, name: g.genre.name })),
    userState:
      userContent !== undefined
        ? userContent
          ? {
              isWatched: userContent.isWatched,
              inWishlist: userContent.inWishlist,
              isFavorite: userContent.isFavorite,
              liked: userContent.liked,
              rating: userContent.rating,
              effectiveRating,
            }
          : null
        : undefined,
  };
}

export function parseDurationToMs(expr: string, fallbackMs = 7 * 24 * 60 * 60 * 1000): number {
  const match = /^(\d+)\s*([smhd])$/i.exec(expr.trim());
  if (!match) {
    return fallbackMs;
  }
  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
  };
  return value * (multipliers[unit] ?? 1000);
}
