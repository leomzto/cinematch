import { z } from 'zod';

export const ACTIVITY_TYPES = [
  'MOVIE_WATCHED',
  'MOVIE_SESSION',
  'EPISODE_WATCHED',
  'SEASON_WATCHED',
  'SERIES_STATUS_CHANGED',
  'RATING_CHANGED',
  'FAVORITE_ADDED',
  'FAVORITE_REMOVED',
  'WISHLIST_ADDED',
  'WISHLIST_REMOVED',
  'WATCHED_REMOVED',
  'COLLECTION_CHANGED',
  'COOP_CHOICE',
  'OTHER',
] as const;

export function parseFlexibleDate(
  raw: string,
  boundary: 'start' | 'end' = 'start',
): Date {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const suffix = boundary === 'end' ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
    return new Date(`${trimmed}${suffix}`);
  }
  return new Date(trimmed);
}

function dateSchema(boundary: 'start' | 'end') {
  return z
    .string()
    .trim()
    .refine((s) => !Number.isNaN(parseFlexibleDate(s, boundary).getTime()), {
      message: 'Data inválida.',
    })
    .transform((s) => parseFlexibleDate(s, boundary));
}

export const timelineQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  order: z.enum(['desc', 'asc']).default('desc'),
  type: z.enum(ACTIVITY_TYPES).optional(),
  platform: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  contentId: z.coerce.number().int().positive().optional(),
  dateFrom: dateSchema('start').optional(),
  dateTo: dateSchema('end').optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  includeDeleted: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
});

export const diaryQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  contentId: z.coerce.number().int().positive().optional(),
  dateFrom: dateSchema('start').optional(),
  dateTo: dateSchema('end').optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createDiaryEntrySchema = z.object({
  body: z.string().trim().min(1).max(10000),
  entryDate: dateSchema('start').optional(),
  contentId: z.number().int().positive().nullable().optional(),
  sessionId: z.string().uuid().nullable().optional(),
  activityId: z.string().uuid().nullable().optional(),
});

export const updateDiaryEntrySchema = z
  .object({
    body: z.string().trim().min(1).max(10000).optional(),
    entryDate: dateSchema('start').optional(),
    contentId: z.number().int().positive().nullable().optional(),
  })
  .refine(
    (data) =>
      data.body !== undefined ||
      data.entryDate !== undefined ||
      data.contentId !== undefined,
    { message: 'Informe ao menos um campo para atualizar.' },
  );

export const uuidParamSchema = z.string().uuid();

export type TimelineQueryDto = z.infer<typeof timelineQuerySchema>;
export type DiaryQueryDto = z.infer<typeof diaryQuerySchema>;
export type CreateDiaryEntryDto = z.infer<typeof createDiaryEntrySchema>;
export type UpdateDiaryEntryDto = z.infer<typeof updateDiaryEntrySchema>;
