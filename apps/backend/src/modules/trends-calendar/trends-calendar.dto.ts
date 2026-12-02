import { z } from 'zod';

const optionalBooleanParam = z.preprocess((val) => {
  if (val === 'true' || val === true) return true;
  if (val === 'false' || val === false) return false;
  return undefined;
}, z.boolean().optional());

export const trendsQuerySchema = z.object({
  type: z.enum(['ALL', 'MOVIE', 'SERIES']).default('ALL'),
  category: z
    .enum(['ALL', 'TRENDING', 'POPULAR', 'ANTICIPATED', 'NOW_PLAYING', 'COMMUNITY_LISTS'])
    .default('ALL'),
  limit: z.coerce.number().int().min(1).max(24).default(12),
});

export type TrendsQueryDto = z.infer<typeof trendsQuerySchema>;

export const calendarQuerySchema = z.object({
  type: z.enum(['ALL', 'MOVIE', 'SERIES']).default('ALL'),
  period: z.enum(['WEEK', 'MONTH', 'QUARTER', 'RECENT', 'UPCOMING', 'ALL']).default('MONTH'),
  onlyTracked: optionalBooleanParam.default(false),
  onlyCompatible: optionalBooleanParam.default(false),
  limit: z.coerce.number().int().min(1).max(100).default(60),
});

export type CalendarQueryDto = Omit<z.infer<typeof calendarQuerySchema>, 'onlyCompatible'> & {
  onlyCompatible?: boolean;
};
