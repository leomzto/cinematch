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

function parseIdList(val: string | Array<string | number> | undefined): number[] | undefined {
  if (!val) return undefined;
  const parts = Array.isArray(val) ? val : val.split(',');
  const nums = parts
    .map((p) => Number(String(p).trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
  return nums.length > 0 ? [...new Set(nums)] : undefined;
}

export const searchQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  type: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum(['ALL', 'MOVIE', 'SERIES']))
    .default('ALL'),
  genreIds: z
    .union([z.string(), z.array(z.union([z.string(), z.number()]))])
    .optional()
    .transform(parseIdList),
  yearFrom: z.coerce.number().int().min(1880).max(2100).optional(),
  yearTo: z.coerce.number().int().min(1880).max(2100).optional(),
  country: z.string().trim().toUpperCase().length(2).optional(),
  language: z.string().trim().min(2).max(16).optional(),
  minTmdbRating: z.coerce.number().min(0).max(10).optional(),
  minImdbRating: z.coerce.number().min(0).max(10).optional(),
  maxBrAge: z.coerce
    .number()
    .int()
    .refine((v) => isValidBrAge(v), {
      message: 'maxBrAge deve seguir a escala brasileira (0, 10, 12, 14, 16 ou 18).',
    })
    .optional(),
  providerIds: z
    .union([z.string(), z.array(z.union([z.string(), z.number()]))])
    .optional()
    .transform(parseIdList),
  status: z.enum(PRODUCTION_STATUSES).optional(),
  sort: z
    .enum(['relevance', 'popularity', 'rating', 'releaseDate', 'title'])
    .default('relevance'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  saveHistory: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => {
      if (v === undefined) return true;
      return v === true || v === 'true';
    }),
});

export const suggestionsQuerySchema = z.object({
  q: z.string().trim().max(200).optional().default(''),
  maxBrAge: z.coerce
    .number()
    .int()
    .refine((v) => isValidBrAge(v), {
      message: 'maxBrAge deve seguir a escala brasileira (0, 10, 12, 14, 16 ou 18).',
    })
    .optional(),
});

export const createSavedSearchSchema = z.object({
  name: z.string().trim().min(1).max(100),
  query: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => (v && v.length > 0 ? v : null)),
  filters: z.record(z.string(), z.unknown()).nullish(),
});

export const positiveIntParamSchema = z.coerce.number().int().positive();
export const uuidParamSchema = z.string().uuid();

export type SearchQueryDto = z.infer<typeof searchQuerySchema>;
export type SuggestionsQueryDto = z.infer<typeof suggestionsQuerySchema>;
export type CreateSavedSearchDto = z.infer<typeof createSavedSearchSchema>;
