import type { ContentCardDto } from '@cinematch/shared';
import type { SmartCriteriaDto } from './collections.dto';

export const MAX_CUSTOM_COVER_BYTES = 2 * 1024 * 1024;
export const SAFE_COVER_KEY_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp)$/i;

export interface DetectedImageType {
  ext: 'png' | 'jpg' | 'webp';
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
}

export interface PublicContentCardDto {
  id: number;
  type: 'MOVIE' | 'SERIES';
  tmdbId: number;
  title: string;
  originalTitle: string;
  overview: string | null;
  releaseYear: number | null;
  releaseDate: string | null;
  status: string;
  runtimeMinutes: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  tmdbRating: number | null;
  tmdbVoteCount: number | null;
  imdbRating: number | null;
  effectiveBrAge: number | null;
  genres: Array<{ id: number; name: string }>;
}

/**
 * Validates image file bytes using magic signatures (never trusting client extension or MIME).
 */
export function detectImageMagicBytes(buffer: Buffer): DetectedImageType | null {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > MAX_CUSTOM_COVER_BYTES) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: 'png', mimeType: 'image/png' };
  }

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mimeType: 'image/jpeg' };
  }

  // WEBP: "RIFF" <4 bytes> "WEBP"
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mimeType: 'image/webp' };
  }

  return null;
}

export function isSafeCoverKey(key: string): boolean {
  return SAFE_COVER_KEY_REGEX.test(key);
}

export function mimeTypeForCoverKey(key: string): string | null {
  if (!isSafeCoverKey(key)) return null;
  const lower = key.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return null;
}

export function resolveCollectionCoverUrl(params: {
  coverMode: 'AUTO' | 'POSTER' | 'CUSTOM';
  coverImageKey: string | null;
  coverContentPosterPath?: string | null;
  previewPosters: Array<string | null>;
}): string | null {
  if (params.coverMode === 'CUSTOM' && params.coverImageKey) {
    return `/api/v1/collections/covers/${params.coverImageKey}`;
  }
  if (params.coverMode === 'POSTER') {
    return params.coverContentPosterPath ?? null;
  }
  return params.previewPosters.find((p) => Boolean(p)) ?? null;
}

/**
 * RF135: Strip all personal user state, notes, ratings, and taste/compatibility scores
 * when returning a shared collection view.
 */
export function sanitizePublicContentCard(card: ContentCardDto): PublicContentCardDto {
  return {
    id: card.id,
    type: card.type,
    tmdbId: card.tmdbId,
    title: card.title,
    originalTitle: card.originalTitle,
    overview: card.overview,
    releaseYear: card.releaseYear,
    releaseDate: card.releaseDate,
    status: card.status,
    runtimeMinutes: card.runtimeMinutes,
    posterPath: card.posterPath,
    backdropPath: card.backdropPath,
    tmdbRating: card.tmdbRating,
    tmdbVoteCount: card.tmdbVoteCount,
    imdbRating: card.imdbRating,
    effectiveBrAge: card.effectiveBrAge,
    genres: card.genres.map((g) => ({ id: g.id, name: g.name })),
  };
}

export interface ExistingCollectionItemState {
  contentId: number;
  state: 'INCLUDED' | 'EXCLUDED';
  source: 'USER' | 'SYSTEM';
  position: number | null;
}

export interface SmartRecalculationPlan {
  toAdd: number[];
  toRemove: number[];
  preservedUserCount: number;
  preservedExcludedCount: number;
}

/**
 * RF055: Pure recalculation planner for SMART collections.
 * Preserves all EXCLUDED items and USER-added INCLUDED items.
 */
export function planSmartCollectionRecalculation(
  existingItems: ExistingCollectionItemState[],
  matchedContentIds: number[],
): SmartRecalculationPlan {
  const matchedSet = new Set(matchedContentIds);
  const excludedSet = new Set(
    existingItems.filter((i) => i.state === 'EXCLUDED').map((i) => i.contentId),
  );
  const userIncludedSet = new Set(
    existingItems
      .filter((i) => i.state === 'INCLUDED' && i.source === 'USER')
      .map((i) => i.contentId),
  );
  const systemIncludedSet = new Set(
    existingItems
      .filter((i) => i.state === 'INCLUDED' && i.source === 'SYSTEM')
      .map((i) => i.contentId),
  );

  const toAdd: number[] = [];
  for (const id of matchedContentIds) {
    if (excludedSet.has(id)) continue;
    if (userIncludedSet.has(id)) continue;
    if (systemIncludedSet.has(id)) continue;
    toAdd.push(id);
  }

  const toRemove: number[] = [];
  for (const id of systemIncludedSet) {
    if (!matchedSet.has(id)) {
      toRemove.push(id);
    }
  }

  return {
    toAdd,
    toRemove,
    preservedUserCount: userIncludedSet.size,
    preservedExcludedCount: excludedSet.size,
  };
}

export function resolveEffectiveAgeCaps(params: {
  criteriaMaxBrAge?: number;
  settingsMaxMovie: number | null;
  settingsMaxSeries: number | null;
}): { movieCap: number | null; seriesCap: number | null } {
  const combine = (a: number | null | undefined, b: number | null | undefined): number | null => {
    const aValid = typeof a === 'number';
    const bValid = typeof b === 'number';
    if (aValid && bValid) return Math.min(a, b);
    if (aValid) return a;
    if (bValid) return b;
    return null;
  };
  return {
    movieCap: combine(params.criteriaMaxBrAge, params.settingsMaxMovie),
    seriesCap: combine(params.criteriaMaxBrAge, params.settingsMaxSeries),
  };
}

export function normalizeSmartCriteriaKey(criteria: SmartCriteriaDto): string {
  const sorted = Object.keys(criteria)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      const value = criteria[key as keyof SmartCriteriaDto];
      if (value !== undefined) {
        acc[key] = Array.isArray(value) ? [...value].sort((a, b) => a - b) : value;
      }
      return acc;
    }, {});
  return JSON.stringify(sorted);
}
