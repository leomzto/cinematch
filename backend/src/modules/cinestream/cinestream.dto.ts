import { z } from 'zod';

export const cinestreamCatalogQuerySchema = z.object({
  type: z.enum(['ALL', 'MOVIE', 'SERIES']).optional().default('ALL'),
  q: z.string().trim().max(120).optional(),
  genreId: z.coerce.number().int().positive().optional(),
  providerId: z.string().trim().min(1).max(64).optional(),
  streamingCatalogId: z.string().trim().min(1).max(64).optional(),
  source: z.enum(['providers', 'tmdb']).optional(),
  page: z.coerce.number().int().min(1).max(10).optional(),
  limit: z.coerce.number().int().min(4).max(30).optional().default(14),
  onlyPtBrSubtitles: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export type CinestreamCatalogQueryDto = z.infer<typeof cinestreamCatalogQuerySchema>;

export const cinestreamTitleParamsSchema = z.object({
  contentId: z.coerce.number().int().positive(),
});

export const cinestreamTitleQuerySchema = z.object({
  season: z.coerce.number().int().min(0).optional(),
  episode: z.coerce.number().int().min(1).optional(),
  providerId: z.string().trim().min(1).max(64).optional(),
  requirePtBrSubtitles: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export type CinestreamTitleQueryDto = z.infer<typeof cinestreamTitleQuerySchema>;

export const upsertCinestreamProgressSchema = z.object({
  contentId: z.coerce.number().int().positive(),
  type: z.enum(['MOVIE', 'SERIES']),
  title: z.string().trim().min(1).max(300),
  posterPath: z.string().trim().max(500).nullable().optional(),
  backdropPath: z.string().trim().max(500).nullable().optional(),
  seasonNumber: z.coerce.number().int().min(0).max(500).optional().default(0),
  episodeNumber: z.coerce.number().int().min(0).max(5000).optional().default(0),
  positionSeconds: z.coerce
    .number()
    .min(0)
    .max(86400)
    .transform((v) => Math.round(v)),
  durationSeconds: z.coerce
    .number()
    .min(0)
    .max(86400)
    .transform((v) => Math.round(v)),
  completed: z.boolean().optional().default(false),
  platform: z.string().trim().min(1).max(64).optional(),
  watchedAt: z.string().trim().max(64).optional(),
  clientUpdatedAt: z.coerce.number().int().positive().optional(),
  deviceId: z.string().trim().min(1).max(128).optional(),
});

export type UpsertCinestreamProgressDto = z.infer<typeof upsertCinestreamProgressSchema>;
