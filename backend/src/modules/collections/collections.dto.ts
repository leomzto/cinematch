import { MAX_RATING_BUCKETS } from '@claquet/shared';
import { z } from 'zod';

const booleanQueryParam = z.preprocess((value) => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return value;
}, z.boolean().optional());

export const uuidParamSchema = z.string().uuid();

export const contentIdParamSchema = z.coerce.number().int().positive();

export const shareTokenParamSchema = z
  .string()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, 'Token de compartilhamento inválido.');

export const smartCriteriaSchema = z
  .object({
    type: z.enum(['ALL', 'MOVIE', 'SERIES']).optional(),
    genreIds: z.array(z.number().int().positive()).max(50).optional(),
    yearFrom: z.number().int().min(1870).max(2100).optional(),
    yearTo: z.number().int().min(1870).max(2100).optional(),
    minTmdbRating: z.number().min(0).max(10).optional(),
    minUserRating: z.number().int().min(1).max(MAX_RATING_BUCKETS).optional(),
    inList: z.enum(['ANY', 'WATCHED', 'WISHLIST', 'FAVORITES']).optional(),
    maxBrAge: z
      .number()
      .int()
      .refine((v) => v === 0 || v === 10 || v === 12 || v === 14 || v === 16 || v === 18, {
        message: 'maxBrAge deve ser 0, 10, 12, 14, 16 ou 18',
      })
      .optional(),
    personId: z.number().int().positive().optional(),
    franchiseId: z.number().int().positive().optional(),
    maxRuntimeMinutes: z.number().int().positive().max(600).optional(),
    onlyMyProviders: z.boolean().optional(),
    excludeWatched: z.boolean().optional(),
  })
  .strict()
  .refine(
    (val) => val.yearFrom === undefined || val.yearTo === undefined || val.yearFrom <= val.yearTo,
    { message: 'yearFrom não pode ser maior que yearTo' },
  )
  .refine((val) => !(val.inList === 'WATCHED' && val.excludeWatched === true), {
    message: 'Não é possível combinar inList="WATCHED" com excludeWatched=true',
  });

export type SmartCriteriaDto = z.infer<typeof smartCriteriaSchema>;

export const listCollectionsQuerySchema = z.object({
  includeDeleted: booleanQueryParam.default(false),
  kind: z.enum(['MANUAL', 'SMART']).optional(),
});

export type ListCollectionsQueryDto = z.infer<typeof listCollectionsQuerySchema>;

export const collectionDetailQuerySchema = z.object({
  includeExcluded: booleanQueryParam.default(false),
});

export type CollectionDetailQueryDto = z.infer<typeof collectionDetailQuerySchema>;

export const createCollectionSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1000).nullable().optional(),
    kind: z.enum(['MANUAL', 'SMART']).default('MANUAL'),
    smartCriteria: smartCriteriaSchema.nullable().optional(),
    pinned: z.boolean().default(false),
    sortOrder: z.number().int().min(0).max(1_000_000).default(0),
    initialContentIds: z.array(z.number().int().positive()).max(200).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.kind === 'SMART' && !val.smartCriteria) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['smartCriteria'],
        message: 'Coleção inteligente exige smartCriteria.',
      });
    }
    if (val.kind === 'MANUAL' && val.smartCriteria !== undefined && val.smartCriteria !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['smartCriteria'],
        message: 'Coleção manual não aceita smartCriteria.',
      });
    }
  });

export type CreateCollectionDto = z.infer<typeof createCollectionSchema>;

export const updateCollectionSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    smartCriteria: smartCriteriaSchema.nullable().optional(),
    coverMode: z.enum(['AUTO', 'POSTER', 'CUSTOM']).optional(),
    coverContentId: z.number().int().positive().nullable().optional(),
    pinned: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(1_000_000).optional(),
  })
  .strict();

export const duplicateCollectionSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
  })
  .strict()
  .default({});

export type UpdateCollectionDto = z.infer<typeof updateCollectionSchema>;

export const deleteCollectionQuerySchema = z.object({
  permanent: booleanQueryParam.default(false),
});

export type DeleteCollectionQueryDto = z.infer<typeof deleteCollectionQuerySchema>;

export const addCollectionItemSchema = z.object({
  contentId: z.number().int().positive(),
});

export type AddCollectionItemDto = z.infer<typeof addCollectionItemSchema>;

export const reorderCollectionItemsSchema = z.object({
  orderedContentIds: z.array(z.number().int().positive()).max(500),
});

export type ReorderCollectionItemsDto = z.infer<typeof reorderCollectionItemsSchema>;
