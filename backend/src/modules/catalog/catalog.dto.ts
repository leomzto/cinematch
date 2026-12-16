import { z } from 'zod';

export const contentIdParamSchema = z.coerce.number().int().positive();

export const tmdbTypeParamSchema = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.enum(['MOVIE', 'SERIES']));

export const tmdbIdParamSchema = z.coerce.number().int().positive();

export const popularContentsQuerySchema = z.object({
  type: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum(['ALL', 'MOVIE', 'SERIES']))
    .default('ALL'),
  limit: z.coerce.number().int().min(1).max(40).default(12),
  excludeInteracted: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .optional()
    .transform((v) => v === true || v === 'true' || v === '1'),
});

export type PopularContentsQueryDto = z.infer<typeof popularContentsQuerySchema>;
