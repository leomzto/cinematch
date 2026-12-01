import { z } from 'zod';

export const statsOverviewQuerySchema = z.object({
  year: z.coerce.number().int().min(1900).max(2100).optional(),
});

export type StatsOverviewQueryDto = z.infer<typeof statsOverviewQuerySchema>;

export const createExportSchema = z.object({
  kind: z.enum(['MY_LIST', 'HISTORY_DIARY', 'FULL_ACCOUNT']),
  format: z.enum(['CSV', 'JSON', 'PDF']),
  year: z.coerce.number().int().min(1900).max(2100).optional(),
});

export type CreateExportDto = z.infer<typeof createExportSchema>;

export const exportIdParamSchema = z.string().uuid('ID de exportação inválido.');
