import { z } from 'zod';

export const statsOverviewQuerySchema = z.object({
  year: z.coerce.number().int().min(1900).max(2100).optional(),
});

export type StatsOverviewQueryDto = z.infer<typeof statsOverviewQuerySchema>;

export const retrospectiveYearParamSchema = z.coerce.number().int().min(1900).max(2100);

export const shareTokenParamSchema = z
  .string()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, 'Token de compartilhamento inválido.');

export const createExportSchema = z
  .object({
    kind: z.enum(['MY_LIST', 'HISTORY_DIARY', 'FULL_ACCOUNT', 'RETROSPECTIVE']),
    format: z.enum(['CSV', 'JSON', 'PDF', 'PNG']),
    year: z.coerce.number().int().min(1900).max(2100).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.format === 'PNG' && val.kind !== 'RETROSPECTIVE') {
      ctx.addIssue({
        code: 'custom',
        path: ['format'],
        message: 'O formato PNG só é permitido para exportação de retrospectiva.',
      });
    }
  });

export type CreateExportDto = z.infer<typeof createExportSchema>;

export const exportIdParamSchema = z.string().uuid('ID de exportação inválido.');
