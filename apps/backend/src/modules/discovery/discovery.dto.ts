import { isValidBrAge } from '@cinematch/shared';
import { z } from 'zod';

const PRODUCTION_STATUSES = [
  'RUMORED',
  'PLANNED',
  'IN_PRODUCTION',
  'POST_PRODUCTION',
  'RELEASED',
  'RETURNING',
  'ENDED',
  'CANCELED',
  'PILOT',
  'UNKNOWN',
] as const;

export const discoveryQuerySchema = z.object({
  type: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum(['MOVIE', 'SERIES']))
    .default('MOVIE'),
  genreIds: z
    .union([z.string(), z.array(z.union([z.string(), z.number()]))])
    .optional()
    .transform((val) => {
      if (!val) return undefined;
      const parts = Array.isArray(val) ? val : val.split(',');
      const nums = parts
        .map((p) => Number(String(p).trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
      return nums.length > 0 ? [...new Set(nums)] : undefined;
    }),
  providerIds: z
    .union([z.string(), z.array(z.union([z.string(), z.number()]))])
    .optional()
    .transform((val) => {
      if (!val) return undefined;
      const parts = Array.isArray(val) ? val : val.split(',');
      const nums = parts
        .map((p) => Number(String(p).trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
      return nums.length > 0 ? [...new Set(nums)] : undefined;
    }),
  yearFrom: z.coerce.number().int().min(1880).max(2100).optional(),
  yearTo: z.coerce.number().int().min(1880).max(2100).optional(),
  minTmdbRating: z.coerce.number().min(0).max(10).optional(),
  minImdbRating: z.coerce.number().min(0).max(10).optional(),
  country: z.string().trim().toUpperCase().length(2).optional(),
  maxBrAge: z.coerce
    .number()
    .int()
    .refine((v) => isValidBrAge(v), {
      message: 'maxBrAge deve seguir a escala brasileira (0, 10, 12, 14, 16 ou 18).',
    })
    .optional(),
  status: z.enum(PRODUCTION_STATUSES).optional(),
  smart: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      return v === true || v === 'true';
    }),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const swipeBodySchema = z.object({
  contentId: z.number().int().positive(),
  action: z.enum(['WATCHED_LIKED', 'WATCHED_DISLIKED', 'WISHLIST', 'SKIP']),
  rating: z.number().int().min(1).max(6).optional(),
});

export const undoBodySchema = z
  .object({
    swipeId: z.string().uuid().optional(),
  })
  .default({});

export type DiscoveryQueryDto = z.infer<typeof discoveryQuerySchema>;
export type SwipeBodyDto = z.infer<typeof swipeBodySchema>;
export type UndoBodyDto = z.infer<typeof undoBodySchema>;
