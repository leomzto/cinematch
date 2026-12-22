import { z } from 'zod';

export const createCoopRoomSchema = z
  .object({
    alias: z.string().trim().min(1).max(60).optional(),
    inviteExpiresHours: z.coerce.number().int().min(1).max(168).default(24),
  })
  .default({ inviteExpiresHours: 24 });

export type CreateCoopRoomDto = z.infer<typeof createCoopRoomSchema>;

export const joinCoopRoomSchema = z.object({
  code: z
    .string()
    .trim()
    .min(4)
    .max(16)
    .transform((v) => v.toUpperCase()),
  alias: z.string().trim().min(1).max(60).optional(),
});

export type JoinCoopRoomDto = z.infer<typeof joinCoopRoomSchema>;

export const roomCodeParamSchema = z
  .string()
  .trim()
  .min(4)
  .max(16)
  .regex(/^[A-Za-z0-9_-]+$/, 'Código de sala inválido.')
  .transform((v) => v.toUpperCase());

export const coopUuidParamSchema = z.string().uuid('Identificador inválido.');

const brAgeSchema = z.union([
  z.literal(0),
  z.literal(10),
  z.literal(12),
  z.literal(14),
  z.literal(16),
  z.literal(18),
]);

export const coopRoundFiltersSchema = z
  .object({
    type: z.enum(['ALL', 'MOVIE', 'SERIES']).default('ALL'),
    genreIds: z.array(z.coerce.number().int().positive()).max(20).optional(),
    yearFrom: z.coerce.number().int().min(1880).max(2100).optional(),
    yearTo: z.coerce.number().int().min(1880).max(2100).optional(),
    maxBrAge: brAgeSchema.optional(),
    excludeWatched: z.boolean().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  })
  .strict()
  .refine(
    (v) => v.yearFrom === undefined || v.yearTo === undefined || v.yearFrom <= v.yearTo,
    { message: 'yearFrom não pode ser maior que yearTo' },
  );

export type CoopRoundFilters = z.infer<typeof coopRoundFiltersSchema>;

export const startCoopRoundSchema = z
  .object({
    targetMatches: z.coerce.number().int().min(1).max(10).default(3),
    filters: coopRoundFiltersSchema.optional(),
  })
  .default({ targetMatches: 3 });

export type StartCoopRoundDto = z.infer<typeof startCoopRoundSchema>;

export const voteCoopRoundSchema = z.object({
  contentId: z.coerce.number().int().positive(),
  liked: z.boolean(),
});

export type VoteCoopRoundDto = z.infer<typeof voteCoopRoundSchema>;

export const skipCoopRoundSchema = z.object({
  contentId: z.coerce.number().int().positive(),
});

export type SkipCoopRoundDto = z.infer<typeof skipCoopRoundSchema>;

export const chooseCoopRoundSchema = z
  .object({
    method: z.enum(['RANDOM', 'MANUAL']),
    contentId: z.coerce.number().int().positive().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.method === 'MANUAL' && val.contentId === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['contentId'],
        message: 'contentId é obrigatório quando method = MANUAL.',
      });
    }
  });

export type ChooseCoopRoundDto = z.infer<typeof chooseCoopRoundSchema>;

export const inviteCoopRoomSchema = z.object({
  email: z.string().trim().toLowerCase().email('E-mail de convite inválido.').max(255),
});

export type InviteCoopRoomDto = z.infer<typeof inviteCoopRoomSchema>;
