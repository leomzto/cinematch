import { isValidBrAge, MAX_RATING_BUCKETS } from '@claquet/shared';
import { z } from 'zod';

export const contentIdParamSchema = z.coerce.number().int().positive();
export const sessionIdParamSchema = z.string().uuid('sessionId inválido.');

export const libraryListQuerySchema = z.object({
  tab: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum(['WATCHED', 'WISHLIST', 'FAVORITES', 'RATED']))
    .default('WATCHED'),
  type: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum(['ALL', 'MOVIE', 'SERIES']))
    .default('ALL'),
  sort: z
    .enum(['addedAt', 'title', 'rating', 'popularity', 'releaseDate', 'runtime'])
    .default('addedAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  q: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  liked: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((val) => (val === undefined ? undefined : val === true || val === 'true')),
  minRating: z.preprocess(
    (val) => (val === '' || val === undefined || val === null ? undefined : val),
    z.coerce.number().min(1).max(MAX_RATING_BUCKETS).optional(),
  ),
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
});

export const updateLibraryItemSchema = z
  .object({
    isWatched: z.boolean().optional(),
    inWishlist: z.boolean().optional(),
    isFavorite: z.boolean().optional(),
    liked: z.boolean().nullable().optional(),
    rating: z
      .number()
      .int(`A nota deve ser um número inteiro de 1 a ${MAX_RATING_BUCKETS}.`)
      .min(1, 'A nota mínima é 1 balde (nunca 0).')
      .max(MAX_RATING_BUCKETS, `A nota máxima é ${MAX_RATING_BUCKETS} baldes.`)
      .nullable()
      .optional(),
    note: z.string().max(5000).nullable().optional(),
  })
  .refine(
    (data) =>
      data.isWatched !== undefined ||
      data.inWishlist !== undefined ||
      data.isFavorite !== undefined ||
      data.liked !== undefined ||
      data.rating !== undefined ||
      data.note !== undefined,
    {
      message: 'Informe ao menos um campo para atualizar.',
    },
  );

export const removeWatchedQuerySchema = z.object({
  removeFavorite: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
  removeRating: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
});

const optionalDateSchema = z
  .union([z.string().datetime({ offset: true }), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)])
  .transform((raw) => (raw.length === 10 ? new Date(`${raw}T00:00:00.000Z`) : new Date(raw)));

export const createSessionSchema = z
  .object({
    status: z.enum(['OPEN', 'FINISHED']).default('FINISHED'),
    watchedAt: optionalDateSchema.optional(),
    hasTime: z.boolean().default(false),
    startedAt: optionalDateSchema.nullable().optional(),
    endedAt: optionalDateSchema.nullable().optional(),
    rating: z
      .number()
      .int(`A nota deve ser um número inteiro de 1 a ${MAX_RATING_BUCKETS}.`)
      .min(1, 'A nota mínima é 1 balde.')
      .max(MAX_RATING_BUCKETS, `A nota máxima é ${MAX_RATING_BUCKETS} baldes.`)
      .nullable()
      .optional(),
    note: z.string().max(5000).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.status === 'OPEN' && data.endedAt !== undefined && data.endedAt !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['endedAt'],
        message: 'Sessões em aberto não podem possuir horário de término.',
      });
    }
    if (data.startedAt && data.endedAt && data.endedAt < data.startedAt) {
      ctx.addIssue({
        code: 'custom',
        path: ['endedAt'],
        message: 'O horário de término não pode ser anterior ao horário de início.',
      });
    }
  });

export const updateSessionSchema = z
  .object({
    status: z.enum(['OPEN', 'FINISHED']).optional(),
    watchedAt: optionalDateSchema.optional(),
    hasTime: z.boolean().optional(),
    startedAt: optionalDateSchema.nullable().optional(),
    endedAt: optionalDateSchema.nullable().optional(),
    rating: z
      .number()
      .int(`A nota deve ser um número inteiro de 1 a ${MAX_RATING_BUCKETS}.`)
      .min(1, 'A nota mínima é 1 balde.')
      .max(MAX_RATING_BUCKETS, `A nota máxima é ${MAX_RATING_BUCKETS} baldes.`)
      .nullable()
      .optional(),
    note: z.string().max(5000).nullable().optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'Informe ao menos um campo para atualizar a sessão.',
  })
  .superRefine((data, ctx) => {
    if (data.status === 'OPEN' && data.endedAt !== undefined && data.endedAt !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['endedAt'],
        message: 'Sessões em aberto não podem possuir horário de término.',
      });
    }
    if (data.startedAt && data.endedAt && data.endedAt < data.startedAt) {
      ctx.addIssue({
        code: 'custom',
        path: ['endedAt'],
        message: 'O horário de término não pode ser anterior ao horário de início.',
      });
    }
  });

export const drawWishlistQuerySchema = z.object({
  type: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum(['ALL', 'MOVIE', 'SERIES']))
    .default('ALL'),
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
  maxBrAge: z.coerce
    .number()
    .int()
    .refine((v) => isValidBrAge(v), {
      message: 'maxBrAge deve seguir a escala brasileira (0, 10, 12, 14, 16 ou 18).',
    })
    .optional(),
  maxRuntimeMinutes: z.coerce.number().int().positive().optional(),
  excludeContentIds: z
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
});

export const exportQuerySchema = z.object({
  format: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum(['CSV', 'JSON']))
    .default('JSON'),
});

export const importLibrarySchema = z.object({
  source: z
    .enum(['AUTO', 'LETTERBOXD', 'IMDB', 'TRAKT', 'TVTIME', 'NETFLIX', 'CINEMATCH_BACKUP'])
    .default('AUTO'),
  format: z.enum(['CSV', 'JSON']).default('CSV'),
  content: z.string().min(1, 'Arquivo vazio.').max(4_000_000, 'Arquivo excede o limite de 4MB.'),
  dryRun: z.boolean().default(false),
});

export type LibraryListQueryDto = z.infer<typeof libraryListQuerySchema>;
export type UpdateLibraryItemDto = z.infer<typeof updateLibraryItemSchema>;
export type RemoveWatchedQueryDto = z.infer<typeof removeWatchedQuerySchema>;
export type CreateSessionDto = z.infer<typeof createSessionSchema>;
export type UpdateSessionDto = z.infer<typeof updateSessionSchema>;
export type DrawWishlistQueryDto = z.infer<typeof drawWishlistQuerySchema>;
export type ExportQueryDto = z.infer<typeof exportQuerySchema>;
export type ImportLibraryDto = z.infer<typeof importLibrarySchema>;
