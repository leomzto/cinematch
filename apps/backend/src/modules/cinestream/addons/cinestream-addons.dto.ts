import { z } from 'zod';

export const importAddonSchema = z.object({
  manifestUrl: z
    .string()
    .trim()
    .url('Informe uma URL válida para o manifest.json.')
    .max(16384, 'URL muito longa.'),
});

export type ImportAddonDto = z.infer<typeof importAddonSchema>;

export const updateAddonPreferenceSchema = z.object({
  enabled: z.boolean().optional(),
  priority: z.coerce.number().int().min(0).max(1000).optional(),
  config: z.record(z.string().max(64), z.string().max(512)).optional(),
});

export type UpdateAddonPreferenceDto = z.infer<typeof updateAddonPreferenceSchema>;

export const addonCatalogQuerySchema = z.object({
  type: z.enum(['ALL', 'MOVIE', 'SERIES']).optional().default('ALL'),
  q: z.string().trim().max(120).optional(),
  addonId: z.string().uuid().optional(),
  catalogId: z.string().trim().max(128).optional(),
});

export type AddonCatalogQueryDto = z.infer<typeof addonCatalogQuerySchema>;

export const addonMetaParamsSchema = z.object({
  type: z.enum(['movie', 'series']),
  externalId: z.string().trim().min(1).max(64),
});

export const addonStreamsQuerySchema = z.object({
  season: z.coerce.number().int().min(0).optional(),
  episode: z.coerce.number().int().min(1).optional(),
});

export const addonAdminBlockSchema = z.object({
  blocked: z.boolean(),
  reason: z.string().trim().max(240).optional(),
});

export const addonUuidParamSchema = z.object({
  addonId: z.string().uuid(),
});
