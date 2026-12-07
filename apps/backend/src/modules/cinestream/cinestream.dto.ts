import { z } from 'zod';

export const cinestreamCatalogQuerySchema = z.object({
  type: z.enum(['ALL', 'MOVIE', 'SERIES']).optional().default('ALL'),
  q: z.string().trim().max(120).optional(),
  genreId: z.coerce.number().int().positive().optional(),
  providerId: z.string().trim().min(1).max(64).optional(),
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
