import { z } from 'zod';

function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const TMDB_COVER_URL_REGEX =
  /^https:\/\/image\.tmdb\.org\/t\/p\/(original|w[0-9]{2,4})(\/[A-Za-z0-9_.-]+\.(?:jpg|jpeg|png|webp))$/;

const DICEBEAR_AVATAR_REGEX =
  /^https:\/\/api\.dicebear\.com\/9\.x\/[a-z0-9-]+\/(?:svg|png|webp)(?:\?[A-Za-z0-9_=&%.-]+)?$/i;

const LOCAL_AVATAR_REGEX = /^\/avatars\/[a-z0-9-]+\.svg$/i;

const SAFE_RASTER_DATA_IMAGE_REGEX =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export const usernameSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/^@+/, '').toLowerCase())
  .pipe(
    z
      .string()
      .min(3, 'O @username deve ter pelo menos 3 caracteres.')
      .max(24, 'O @username deve ter no máximo 24 caracteres.')
      .regex(/^[a-z0-9_]+$/, 'Use apenas letras, números e underline (_) no @username.'),
  );

export const checkUsernameQuerySchema = z.object({
  username: usernameSchema,
});

export function isValidAvatarUrl(value: string): boolean {
  return (
    DICEBEAR_AVATAR_REGEX.test(value) ||
    LOCAL_AVATAR_REGEX.test(value) ||
    SAFE_RASTER_DATA_IMAGE_REGEX.test(value)
  );
}

export function isValidCoverUrl(value: string): boolean {
  return TMDB_COVER_URL_REGEX.test(value);
}

export function extractTmdbCoverPath(value: string): string | null {
  const match = value.match(TMDB_COVER_URL_REGEX);
  return match?.[2] ?? null;
}

const SAFE_SOCIAL_LINK_REGEX = /^(?!javascript:|data:|vbscript:).{1,120}$/i;

export const socialLinksSchema = z
  .object({
    instagram: z
      .string()
      .trim()
      .max(120)
      .refine((v) => v === '' || SAFE_SOCIAL_LINK_REGEX.test(v), 'Link do Instagram inválido.')
      .optional(),
    x: z
      .string()
      .trim()
      .max(120)
      .refine((v) => v === '' || SAFE_SOCIAL_LINK_REGEX.test(v), 'Link do X inválido.')
      .optional(),
    tiktok: z
      .string()
      .trim()
      .max(120)
      .refine((v) => v === '' || SAFE_SOCIAL_LINK_REGEX.test(v), 'Link do TikTok inválido.')
      .optional(),
    letterboxd: z
      .string()
      .trim()
      .max(120)
      .refine((v) => v === '' || SAFE_SOCIAL_LINK_REGEX.test(v), 'Link do Letterboxd inválido.')
      .optional(),
    website: z
      .string()
      .trim()
      .max(120)
      .refine(
        (v) => v === '' || /^https?:\/\/.+/i.test(v),
        'O site pessoal deve começar com http:// ou https://.',
      )
      .optional(),
  })
  .strict();

export const updateProfileSchema = z
  .object({
    username: usernameSchema.optional(),
    displayName: z.string().trim().min(1).max(100).nullable().optional(),
    bio: z.string().trim().max(160, 'A biografia deve ter no máximo 160 caracteres.').nullable().optional(),
    socialLinks: socialLinksSchema.nullable().optional(),
    isPrivateProfile: z.boolean().optional(),
    shareActivity: z.boolean().optional(),
    avatarUrl: z
      .string()
      .trim()
      .max(2_500_000, 'Imagem de perfil excede o tamanho máximo permitido.')
      .refine(isValidAvatarUrl, 'Formato de imagem de perfil inválido.')
      .nullable()
      .optional(),
    coverUrl: z
      .string()
      .trim()
      .max(512, 'URL de capa excede o tamanho máximo permitido.')
      .refine(isValidCoverUrl, 'A capa do perfil deve ser uma URL válida do TMDB.')
      .nullable()
      .optional(),
    coverPositionX: z.number().int().min(0).max(100).optional(),
    coverPositionY: z.number().int().min(0).max(100).optional(),
    timeZone: z
      .string()
      .trim()
      .refine(isValidTimeZone, 'Fuso horário IANA inválido.')
      .optional(),
    emailNotificationsEnabled: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.username !== undefined ||
      data.displayName !== undefined ||
      data.bio !== undefined ||
      data.socialLinks !== undefined ||
      data.isPrivateProfile !== undefined ||
      data.shareActivity !== undefined ||
      data.timeZone !== undefined ||
      data.avatarUrl !== undefined ||
      data.coverUrl !== undefined ||
      data.coverPositionX !== undefined ||
      data.coverPositionY !== undefined ||
      data.emailNotificationsEnabled !== undefined,
    {
      message: 'Informe ao menos um campo para atualizar.',
    },
  );

export type CheckUsernameQueryDto = z.infer<typeof checkUsernameQuerySchema>;
export type UpdateProfileDto = z.infer<typeof updateProfileSchema>;
