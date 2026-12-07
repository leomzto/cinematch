import { z } from 'zod';

export const directoryAddonsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(24),
  search: z.string().trim().max(100).optional(),
  category: z.string().trim().max(240).optional(),
  sortBy: z.enum(['stars', 'createdAt']).default('stars'),
  order: z.enum(['asc', 'desc']).default('desc'),
  nsfw: z.enum(['exclude', 'include', 'only']).default('exclude'),
  cursor: z.string().trim().max(500).optional(),
  includeCatalogs: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export type DirectoryAddonsQueryDto = z.infer<typeof directoryAddonsQuerySchema>;

export const directoryIncludeCatalogsQuerySchema = z.object({
  includeCatalogs: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export type DirectoryIncludeCatalogsQueryDto = z.infer<typeof directoryIncludeCatalogsQuerySchema>;

export const directorySlugParamSchema = z.object({
  uuidOrSlug: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]{1,120}$/, 'Identificador do add-on inválido.'),
});

export const directoryInstallSchema = z.object({
  uuidOrSlug: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]{1,120}$/, 'Identificador do add-on inválido.'),
  manifestUrl: z
    .string()
    .trim()
    .url('Informe uma URL válida terminando em /manifest.json.')
    .max(16384)
    .optional(),
});

export type DirectoryInstallDto = z.infer<typeof directoryInstallSchema>;
