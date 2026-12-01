import { z } from 'zod';

function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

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

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('E-mail inválido.').max(255),
  username: usernameSchema,
  password: z
    .string()
    .min(8, 'A senha deve ter pelo menos 8 caracteres.')
    .max(128, 'A senha pode ter no máximo 128 caracteres.'),
  displayName: z.string().trim().min(1).max(100).optional(),
  timeZone: z
    .string()
    .trim()
    .refine(isValidTimeZone, 'Fuso horário IANA inválido.')
    .default('America/Sao_Paulo'),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('E-mail inválido.'),
  password: z.string().min(1, 'Senha obrigatória.'),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token obrigatório.'),
});

export const logoutSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token obrigatório.'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('E-mail inválido.'),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Token obrigatório.'),
  newPassword: z
    .string()
    .min(8, 'A nova senha deve ter pelo menos 8 caracteres.')
    .max(128, 'A nova senha pode ter no máximo 128 caracteres.'),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Senha atual obrigatória.'),
    newPassword: z
      .string()
      .min(8, 'A nova senha deve ter pelo menos 8 caracteres.')
      .max(128, 'A nova senha pode ter no máximo 128 caracteres.'),
    confirmPassword: z.string().min(1, 'Confirmação da nova senha obrigatória.'),
    refreshToken: z.string().min(1).optional(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'A confirmação da nova senha não confere.',
  });

function isValidAvatarUrl(value: string): boolean {
  if (/^https?:\/\/\S+$/i.test(value)) {
    return true;
  }
  if (/^\/avatars\/[a-z0-9-]+\.svg$/i.test(value)) {
    return true;
  }
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(value);
}

function isValidCoverUrl(value: string): boolean {
  return /^https?:\/\/\S+$/i.test(value);
}

export const updateProfileSchema = z
  .object({
    username: usernameSchema.optional(),
    displayName: z.string().trim().min(1).max(100).nullable().optional(),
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
      .max(2_500_000, 'Imagem de capa excede o tamanho máximo permitido.')
      .refine(isValidCoverUrl, 'A capa do perfil deve vir dos seus favoritos.')
      .nullable()
      .optional(),
    coverPositionX: z.number().int().min(0).max(100).optional(),
    coverPositionY: z.number().int().min(0).max(100).optional(),
    timeZone: z
      .string()
      .trim()
      .refine(isValidTimeZone, 'Fuso horário IANA inválido.')
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.username !== undefined ||
      data.displayName !== undefined ||
      data.timeZone !== undefined ||
      data.avatarUrl !== undefined ||
      data.coverUrl !== undefined ||
      data.coverPositionX !== undefined ||
      data.coverPositionY !== undefined,
    {
      message: 'Informe ao menos um campo para atualizar.',
    },
  );

export type RegisterDto = z.infer<typeof registerSchema>;
export type CheckUsernameQueryDto = z.infer<typeof checkUsernameQuerySchema>;
export type LoginDto = z.infer<typeof loginSchema>;
export type RefreshDto = z.infer<typeof refreshSchema>;
export type LogoutDto = z.infer<typeof logoutSchema>;
export type ForgotPasswordDto = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordDto = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordDto = z.infer<typeof changePasswordSchema>;
export type UpdateProfileDto = z.infer<typeof updateProfileSchema>;
