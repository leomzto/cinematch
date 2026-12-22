import { z } from 'zod';

export const uuidParamSchema = z.string().uuid();
export const contentIdParamSchema = z.coerce.number().int().positive();

export const createTasteProfileSchema = z.object({
  kind: z.enum(['GENERAL', 'CLUSTER']).default('CLUSTER'),
  name: z.string().trim().min(1).max(80),
  activate: z.boolean().default(false),
});

export type CreateTasteProfileDto = z.infer<typeof createTasteProfileSchema>;

export const updateTasteProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => v.name !== undefined || v.isActive !== undefined, {
    message: 'Informe ao menos name ou isActive.',
  });

export type UpdateTasteProfileDto = z.infer<typeof updateTasteProfileSchema>;

export const putTasteWeightsSchema = z.object({
  weights: z
    .array(
      z.object({
        dimension: z.enum([
          'GENRE',
          'PERSON',
          'FRANCHISE',
          'KEYWORD',
          'COUNTRY',
          'LANGUAGE',
          'DECADE',
          'STYLE',
        ]),
        refKey: z.string().trim().min(1).max(100),
        manualWeight: z.number().finite().min(-10).max(10).nullable(),
      }),
    )
    .min(1)
    .max(200),
});

export type PutTasteWeightsDto = z.infer<typeof putTasteWeightsSchema>;

export const updateLearningSchema = z.object({
  learningEnabled: z.boolean(),
});

export type UpdateLearningDto = z.infer<typeof updateLearningSchema>;

export const generateRecommendationsSchema = z.object({
  profileId: z.string().uuid().optional(),
  type: z.enum(['ALL', 'MOVIE', 'SERIES']).default('ALL'),
  limit: z.number().int().min(1).max(60).default(24),
});

export type GenerateRecommendationsDto = z.infer<typeof generateRecommendationsSchema>;

export const recommendationFeedbackSchema = z.object({
  contentId: z.number().int().positive(),
  recommendationId: z.string().uuid().nullable().optional(),
  value: z.enum(['RELEVANT', 'IRRELEVANT']),
});

export type RecommendationFeedbackDto = z.infer<typeof recommendationFeedbackSchema>;

export const drawRecommendationSchema = z.object({
  type: z.enum(['ALL', 'MOVIE', 'SERIES']).default('ALL'),
  genreIds: z.array(z.number().int().positive()).max(20).optional(),
  maxBrAge: z
    .union([z.literal(0), z.literal(10), z.literal(12), z.literal(14), z.literal(16), z.literal(18)])
    .optional(),
  maxRuntimeMinutes: z.number().int().positive().max(600).optional(),
  excludeContentIds: z.array(z.number().int().positive()).max(100).optional(),
});

export type DrawRecommendationDto = z.infer<typeof drawRecommendationSchema>;
