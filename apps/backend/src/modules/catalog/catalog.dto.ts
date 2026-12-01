import { z } from 'zod';

export const contentIdParamSchema = z.coerce.number().int().positive();

export const tmdbTypeParamSchema = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.enum(['MOVIE', 'SERIES']));

export const tmdbIdParamSchema = z.coerce.number().int().positive();

export const compareIdsQuerySchema = z.object({
  ids: z
    .string()
    .trim()
    .min(1, 'Informe ao menos um id em ids.')
    .transform((raw) =>
      raw
        .split(',')
        .map((part) => Number(part.trim()))
        .filter((n) => Number.isInteger(n) && n > 0),
    )
    .refine((arr) => arr.length >= 1 && arr.length <= 4, {
      message: 'Informe entre 1 e 4 IDs numéricos válidos separados por vírgula.',
    }),
});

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

export type CompareIdsQueryDto = z.infer<typeof compareIdsQuerySchema>;
export type PopularContentsQueryDto = z.infer<typeof popularContentsQuerySchema>;
