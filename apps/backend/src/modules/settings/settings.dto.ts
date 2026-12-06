import { isValidBrAge } from '@cinematch/shared';
import { z } from 'zod';

const brAgeSchema = z
  .number()
  .int()
  .refine((val) => isValidBrAge(val), {
    message: 'Classificação indicativa deve seguir a escala brasileira (0, 10, 12, 14, 16 ou 18).',
  })
  .nullable();

const uuidSchema = z.string().uuid('Identificador UUID inválido.');

export const updateSettingsSchema = z.object({
  languageUi: z.string().trim().min(2).max(20).optional(),
  languageContent: z.string().trim().min(2).max(20).optional(),
  theme: z.enum(['LIGHT', 'DARK', 'SYSTEM']).optional(),
  preferredCountries: z.array(z.string().trim().toUpperCase().length(2)).max(50).optional(),
  preferredLanguages: z.array(z.string().trim().min(2).max(20)).max(50).optional(),
  smartEnabled: z.boolean().optional(),
  learningEnabled: z.boolean().optional(),
  personalizationLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  skipReappearDays: z.number().int().min(1, 'skipReappearDays deve ser >= 1.').max(3650).optional(),
  promptRatingAfterWatched: z.boolean().optional(),
  smartCollectionsAutomation: z.boolean().optional(),
  abandonAfterDays: z
    .number()
    .int()
    .min(1, 'abandonAfterDays deve ser >= 1.')
    .max(3650)
    .nullable()
    .optional(),
  maxCertificationMovie: brAgeSchema.optional(),
  maxCertificationSeries: brAgeSchema.optional(),
  strictSpoilerProtection: z.boolean().optional(),
  contentMix: z.enum(['BALANCED', 'PRIORITIZE_MOVIES', 'PRIORITIZE_SERIES']).optional(),
  moviePopularity: z.enum(['POPULAR', 'BALANCED', 'OBSCURE']).optional(),
  seriesPopularity: z.enum(['POPULAR', 'BALANCED', 'OBSCURE']).optional(),
  eraPreference: z.enum(['RECENT', 'BALANCED', 'CLASSIC']).optional(),
  boldness: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  externalRatingInfluence: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  externalRatingSources: z
    .array(z.enum(['tmdb', 'trakt', 'imdb', 'metascore', 'rt']))
    .max(5)
    .transform((sources) =>
      sources.filter((s): s is 'tmdb' | 'trakt' | 'imdb' => s === 'tmdb' || s === 'trakt' || s === 'imdb'),
    )
    .optional(),
  minExternalRating: z
    .number()
    .min(0, 'minExternalRating deve estar entre 0 e 10.')
    .max(10, 'minExternalRating deve estar entre 0 e 10.')
    .nullable()
    .optional(),
  recommendationSectionLayout: z.record(z.string(), z.unknown()).nullable().optional(),
  listViewMode: z.enum(['GRID', 'LIST']).optional(),
  searchViewMode: z.enum(['GRID', 'LIST']).optional(),
  collectionViewMode: z.enum(['GRID', 'LIST']).optional(),
  reducedMotion: z.boolean().optional(),
  collectionDensity: z.enum(['COMFORTABLE', 'COMPACT']).optional(),
  onboardingStatus: z.enum(['PENDING', 'COMPLETED', 'SKIPPED']).optional(),
});

export const putGenrePreferencesSchema = z.object({
  items: z
    .array(
      z.object({
        genreId: z.number().int().positive(),
        mode: z.enum(['EXPLORE', 'AVOID']),
      }),
    )
    .superRefine((items, ctx) => {
      const seen = new Set<number>();
      for (const item of items) {
        if (seen.has(item.genreId)) {
          ctx.addIssue({
            code: 'custom',
            message: `Gênero duplicado: ${item.genreId}.`,
          });
          return;
        }
        seen.add(item.genreId);
      }
    }),
});

export const putProvidersSchema = z.object({
  providerIds: z.array(z.number().int().positive()),
});

export const putNotificationsSchema = z.object({
  preferences: z.array(
    z.object({
      category: z.enum([
        'NEW_EPISODE',
        'NEW_SEASON',
        'RECOMMENDATION',
        'UPCOMING_RELEASE',
        'COOP',
        'SYSTEM',
      ]),
      enabled: z.boolean(),
      frequency: z.enum(['INSTANT', 'DAILY', 'WEEKLY', 'OFF']),
    }),
  ),
});

export const createBlockSchema = z
  .object({
    target: z.enum(['CONTENT', 'PERSON', 'FRANCHISE']),
    targetId: z.number().int().positive().optional(),
    contentId: z.number().int().positive().optional(),
    personId: z.number().int().positive().optional(),
    franchiseId: z.number().int().positive().optional(),
  })
  .superRefine((data, ctx) => {
    const id =
      data.targetId ??
      (data.target === 'CONTENT'
        ? data.contentId
        : data.target === 'PERSON'
          ? data.personId
          : data.franchiseId);
    if (!id) {
      ctx.addIssue({
        code: 'custom',
        path: ['targetId'],
        message: 'Informe targetId (ou o campo específico correspondente ao target).',
      });
    }
  });

export const blockIdParamSchema = uuidSchema;

export const resetUserDataSchema = z.object({
  scope: z.enum(['HISTORY', 'WISHLIST', 'COLLECTIONS', 'ALL']),
  confirm: z.literal('CONFIRMAR'),
});

export type UpdateSettingsDto = z.infer<typeof updateSettingsSchema>;
export type PutGenrePreferencesDto = z.infer<typeof putGenrePreferencesSchema>;
export type PutProvidersDto = z.infer<typeof putProvidersSchema>;
export type PutNotificationsDto = z.infer<typeof putNotificationsSchema>;
export type CreateBlockDto = z.infer<typeof createBlockSchema>;
export type ResetUserDataDto = z.infer<typeof resetUserDataSchema>;
