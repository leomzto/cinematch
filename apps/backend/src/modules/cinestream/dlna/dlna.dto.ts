import { z } from 'zod';

const httpUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((val) => {
    try {
      const u = new URL(val);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'URL deve usar HTTP ou HTTPS.');

export const dlnaCastSchema = z.object({
  deviceId: z.string().trim().min(1).max(160),
  streamUrl: httpUrlSchema,
  title: z.string().trim().min(1).max(300),
  mimeType: z.string().trim().min(3).max(120).optional(),
  subtitleUrl: httpUrlSchema.optional(),
});

export type DlnaCastDto = z.infer<typeof dlnaCastSchema>;

export const dlnaControlSchema = z.object({
  deviceId: z.string().trim().min(1).max(160),
  action: z.enum(['PLAY', 'PAUSE', 'STOP', 'SEEK']),
  positionSeconds: z.coerce.number().min(0).max(86400).optional(),
});

export type DlnaControlDto = z.infer<typeof dlnaControlSchema>;

export const prepareCastMediaSchema = z.object({
  streamUrl: httpUrlSchema,
  format: z.enum(['HLS', 'DASH', 'MP4', 'IFRAME']).optional(),
  title: z.string().trim().min(1).max(300),
  subtitleUrl: httpUrlSchema.optional(),
  targetProtocol: z.enum(['google_cast', 'dlna']).optional(),
  deviceId: z.string().trim().min(1).max(160).optional(),
  requestHeaders: z.record(z.string(), z.string()).optional(),
});

export type PrepareCastMediaDto = z.infer<typeof prepareCastMediaSchema>;
