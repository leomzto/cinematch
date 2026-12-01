import { z } from 'zod';

function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('E-mail inválido.').max(255),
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

function isValidProfileImageUrl(value: string): boolean {
  if (/^https?:\/\/\S+$/i.test(value)) {
    return true;
  }
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(value);
}

export const updateProfileSchema = z
  .object({
    displayName: z.string().trim().min(1).max(100).nullable().optional(),
    avatarUrl: z
      .string()
      .trim()
      .max(2_500_000, 'Imagem de perfil excede o tamanho máximo permitido.')
      .refine(isValidProfileImageUrl, 'Formato de imagem de perfil inválido.')
      .nullable()
      .optional(),
    coverUrl: z
      .string()
      .trim()
      .max(2_500_000, 'Imagem de capa excede o tamanho máximo permitido.')
      .refine(isValidProfileImageUrl, 'Formato de imagem de capa inválido.')
      .nullable()
      .optional(),
    timeZone: z
      .string()
      .trim()
      .refine(isValidTimeZone, 'Fuso horário IANA inválido.')
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.displayName !== undefined ||
      data.timeZone !== undefined ||
      data.avatarUrl !== undefined ||
      data.coverUrl !== undefined,
    {
      message: 'Informe ao menos um campo para atualizar.',
    },
  );

export type RegisterDto = z.infer<typeof registerSchema>;
export type LoginDto = z.infer<typeof loginSchema>;
export type RefreshDto = z.infer<typeof refreshSchema>;
export type LogoutDto = z.infer<typeof logoutSchema>;
export type ForgotPasswordDto = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordDto = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordDto = z.infer<typeof changePasswordSchema>;
export type UpdateProfileDto = z.infer<typeof updateProfileSchema>;
