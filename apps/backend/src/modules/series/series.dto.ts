import { MAX_RATING_BUCKETS } from '@cinematch/shared';
import { z } from 'zod';

export const SERIES_STATUSES = [
  'WANT_TO_WATCH',
  'WATCHING',
  'PAUSED',
  'COMPLETED',
  'ABANDONED',
] as const;

export const seriesListQuerySchema = z.object({
  status: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum(['ALL', ...SERIES_STATUSES]))
    .default('ALL'),
});

export const updateSeriesStatusSchema = z.object({
  status: z.enum(SERIES_STATUSES),
  notifyNewEpisodes: z.boolean().nullable().optional(),
});

export const putSeasonRatingSchema = z.object({
  rating: z.number().int().min(1).max(MAX_RATING_BUCKETS).nullable(),
});

export const putEpisodeProgressSchema = z
  .object({
    watched: z.boolean().optional(),
    rating: z.number().int().min(1).max(MAX_RATING_BUCKETS).nullable().optional(),
    comment: z.string().trim().max(2000).nullable().optional(),
    watchedAt: z
      .string()
      .refine((s) => !Number.isNaN(new Date(s).getTime()), {
        message: 'watchedAt inválido.',
      })
      .transform((s) => new Date(s))
      .optional(),
  })
  .refine(
    (data) =>
      data.watched !== undefined ||
      data.rating !== undefined ||
      data.comment !== undefined,
    { message: 'Informe ao menos um campo (watched, rating ou comment).' },
  );

export const contentIdParamSchema = z.coerce.number().int().positive();
export const seasonNumberParamSchema = z.coerce.number().int().min(0);
export const episodeIdParamSchema = z.coerce.number().int().positive();

export const upcomingSeriesQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(180).default(60),
});

export type SeriesListQueryDto = z.infer<typeof seriesListQuerySchema>;
export type UpdateSeriesStatusDto = z.infer<typeof updateSeriesStatusSchema>;
export type PutSeasonRatingDto = z.infer<typeof putSeasonRatingSchema>;
export type PutEpisodeProgressDto = z.infer<typeof putEpisodeProgressSchema>;
export type UpcomingSeriesQueryDto = z.infer<typeof upcomingSeriesQuerySchema>;
