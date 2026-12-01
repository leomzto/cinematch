import { z } from 'zod';

const optionalBooleanQuery = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((val) => val === true || val === 'true' || val === '1')
  .optional();

export const listNotificationsQuerySchema = z.object({
  unreadOnly: optionalBooleanQuery,
  category: z
    .enum([
      'NEW_EPISODE',
      'NEW_SEASON',
      'RECOMMENDATION',
      'UPCOMING_RELEASE',
      'COOP',
      'SYSTEM',
    ])
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListNotificationsQueryDto = z.infer<typeof listNotificationsQuerySchema>;

export const notificationIdParamSchema = z.string().uuid('ID de notificação inválido.');
export const contentIdParamSchema = z.coerce.number().int().positive('contentId inválido.');

export const registerPushDeviceSchema = z.object({
  fcmToken: z.string().trim().min(8).max(512),
  platform: z.enum(['WEB', 'ANDROID', 'IOS']),
  userAgent: z.string().trim().max(512).optional(),
});

export type RegisterPushDeviceDto = z.infer<typeof registerPushDeviceSchema>;

export const deviceTokenParamSchema = z.string().trim().min(8).max(512);
