import { z } from 'zod';

const emptyToUndefined = (val: unknown): unknown =>
  typeof val === 'string' && val.trim() === '' ? undefined : val;

export function deriveClerkIssuerFromPublishableKey(
  publishableKey: string | undefined,
): string | undefined {
  if (!publishableKey) return undefined;
  const trimmed = publishableKey.trim();
  const match = trimmed.match(/^pk_(?:test|live)_([A-Za-z0-9+/=_-]+)$/);
  if (!match?.[1]) return undefined;
  try {
    const decoded = Buffer.from(match[1], 'base64').toString('utf8').replace(/\$$/, '').trim();
    if (!decoded || !decoded.includes('.') || /\s/.test(decoded)) {
      return undefined;
    }
    return `https://${decoded}`;
  } catch {
    return undefined;
  }
}

function parseOriginsCsv(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    CORS_ORIGIN: z.string().min(1).default('http://localhost:3000'),
    FRONTEND_URL: z.preprocess(emptyToUndefined, z.string().trim().url().optional()),
    VERCEL: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    VERCEL_URL: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    VERCEL_PROJECT_PRODUCTION_URL: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    APP_URL: z.preprocess(emptyToUndefined, z.string().trim().url().optional()),
    APP_BASE_URL: z.preprocess(emptyToUndefined, z.string().trim().url().optional()),
    DATABASE_URL: z
      .string()
      .min(1)
      .default('postgresql://cinematch:cinematch@localhost:5432/cinematch?schema=public'),
    DATABASE_URL_UNPOOLED: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    DIRECT_URL: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    REDIS_URL: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
    TV_SESSION_SECRET: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    CLERK_PUBLISHABLE_KEY: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    CLERK_SECRET_KEY: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    CLERK_JWT_KEY: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    CLERK_ISSUER: z.preprocess(
      emptyToUndefined,
      z.string().trim().url('CLERK_ISSUER deve ser uma URL válida.').optional(),
    ),
    CLERK_AUDIENCE: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
    CLERK_AUTHORIZED_PARTIES: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    CLERK_WEBHOOK_SIGNING_SECRET: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    RESEND_API_KEY: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    EMAIL_FROM: z.preprocess(
      emptyToUndefined,
      z.string().trim().min(1).default('Claquet <onboarding@resend.dev>'),
    ),
    TMDB_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
    TRAKT_CLIENT_ID: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    TRAKT_CLIENT_SECRET: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    TRAKT_REDIRECT_URI: z.preprocess(
      emptyToUndefined,
      z.string().trim().url('TRAKT_REDIRECT_URI deve ser uma URL válida.').optional(),
    ),
    WATCHMODE_API_KEY: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    MDBLIST_API_KEY: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    CINESTREAM_FENIXFLIX_MANIFEST_URL: z.preprocess(
      emptyToUndefined,
      z.string().trim().url('CINESTREAM_FENIXFLIX_MANIFEST_URL deve ser uma URL válida.').optional(),
    ),
    CINESTREAM_KINGCINE_MANIFEST_URL: z.preprocess(
      emptyToUndefined,
      z.string().trim().url('CINESTREAM_KINGCINE_MANIFEST_URL deve ser uma URL válida.').optional(),
    ),
    CINESTREAM_BXSTREAMS_MANIFEST_URL: z.preprocess(
      emptyToUndefined,
      z.string().trim().url('CINESTREAM_BXSTREAMS_MANIFEST_URL deve ser uma URL válida.').optional(),
    ),
    CINESTREAM_PENGUPLAY_MANIFEST_URL: z.preprocess(
      emptyToUndefined,
      z.string().trim().url('CINESTREAM_PENGUPLAY_MANIFEST_URL deve ser uma URL válida.').optional(),
    ),
    CINESTREAM_FLIXSTREAMS_MANIFEST_URL: z.preprocess(
      emptyToUndefined,
      z.string().trim().url('CINESTREAM_FLIXSTREAMS_MANIFEST_URL deve ser uma URL válida.').optional(),
    ),
    CINESTREAM_SUBDL_MANIFEST_URL: z.preprocess(
      emptyToUndefined,
      z.string().trim().url('CINESTREAM_SUBDL_MANIFEST_URL deve ser uma URL válida.').optional(),
    ),
    CINESTREAM_STREAILER_MANIFEST_URL: z.preprocess(
      emptyToUndefined,
      z.string().trim().url('CINESTREAM_STREAILER_MANIFEST_URL deve ser uma URL válida.').optional(),
    ),
    CINESTREAM_ADDON_ENCRYPTION_KEY: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    CINESTREAM_ADMIN_USER_IDS: z.preprocess(emptyToUndefined, z.string().trim().optional()),
  })
  .superRefine((env, ctx) => {
    const pubKey = env.CLERK_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
    if (pubKey !== undefined && !pubKey.startsWith('pk_')) {
      ctx.addIssue({
        code: 'custom',
        path: ['CLERK_PUBLISHABLE_KEY'],
        message: 'Publishable key do Clerk deve iniciar com "pk_test_" ou "pk_live_".',
      });
    }

    if (env.CLERK_SECRET_KEY !== undefined && !env.CLERK_SECRET_KEY.startsWith('sk_')) {
      ctx.addIssue({
        code: 'custom',
        path: ['CLERK_SECRET_KEY'],
        message: 'CLERK_SECRET_KEY deve iniciar com "sk_test_" ou "sk_live_".',
      });
    }

    if (
      env.CLERK_WEBHOOK_SIGNING_SECRET !== undefined &&
      !env.CLERK_WEBHOOK_SIGNING_SECRET.startsWith('whsec_')
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['CLERK_WEBHOOK_SIGNING_SECRET'],
        message: 'CLERK_WEBHOOK_SIGNING_SECRET deve iniciar com "whsec_".',
      });
    }

    if (env.NODE_ENV === 'production') {
      if (env.CORS_ORIGIN.trim() === '*') {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGIN'],
          message: 'CORS_ORIGIN não pode ser "*" em produção.',
        });
      }
      if (!env.CLERK_SECRET_KEY) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLERK_SECRET_KEY'],
          message: 'CLERK_SECRET_KEY é obrigatória em produção.',
        });
      }
      if (!env.TV_SESSION_SECRET || env.TV_SESSION_SECRET.length < 16) {
        ctx.addIssue({
          code: 'custom',
          path: ['TV_SESSION_SECRET'],
          message: 'TV_SESSION_SECRET é obrigatória (mínimo 16 caracteres) em produção.',
        });
      }
      if (env.DATABASE_URL.includes('localhost:5432/cinematch')) {
        ctx.addIssue({
          code: 'custom',
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL padrão local não é permitida em produção.',
        });
      }
      if (
        !env.CINESTREAM_ADDON_ENCRYPTION_KEY ||
        env.CINESTREAM_ADDON_ENCRYPTION_KEY.length < 16
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['CINESTREAM_ADDON_ENCRYPTION_KEY'],
          message:
            'CINESTREAM_ADDON_ENCRYPTION_KEY é obrigatória (mínimo 16 caracteres) em produção.',
        });
      }
      if (env.RESEND_API_KEY && !env.RESEND_API_KEY.startsWith('re_')) {
        ctx.addIssue({
          code: 'custom',
          path: ['RESEND_API_KEY'],
          message: 'RESEND_API_KEY deve iniciar com "re_" quando configurada em produção.',
        });
      }
    }
  })
  .transform((env) => {
    const vercelProdUrl = env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL.replace(/^https?:\/\//, '')}`
      : undefined;
    const vercelPreviewUrl = env.VERCEL_URL
      ? `https://${env.VERCEL_URL.replace(/^https?:\/\//, '')}`
      : undefined;
    const resolvedAppUrl =
      env.APP_URL ??
      env.APP_BASE_URL ??
      env.FRONTEND_URL ??
      vercelProdUrl ??
      vercelPreviewUrl ??
      'http://localhost:3000';
    const resolvedAppBaseUrl = env.APP_BASE_URL ?? resolvedAppUrl;
    const resolvedDirectUrl =
      env.DIRECT_URL ?? env.DATABASE_URL_UNPOOLED ?? env.DATABASE_URL;
    if (!process.env.DIRECT_URL && resolvedDirectUrl) {
      process.env.DIRECT_URL = resolvedDirectUrl;
    }
    const resolvedPublishableKey =
      env.CLERK_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
    const derivedClerkIssuer =
      env.CLERK_ISSUER?.replace(/\/+$/, '') ??
      deriveClerkIssuerFromPublishableKey(resolvedPublishableKey);

    const authorizedPartiesSet = new Set<string>([
      ...parseOriginsCsv(env.CLERK_AUTHORIZED_PARTIES),
      ...parseOriginsCsv(env.CORS_ORIGIN),
      resolvedAppUrl.replace(/\/+$/, ''),
      resolvedAppBaseUrl.replace(/\/+$/, ''),
      ...(env.FRONTEND_URL ? [env.FRONTEND_URL.replace(/\/+$/, '')] : []),
      ...(vercelProdUrl ? [vercelProdUrl.replace(/\/+$/, '')] : []),
      ...(vercelPreviewUrl ? [vercelPreviewUrl.replace(/\/+$/, '')] : []),
    ]);
    if (env.NODE_ENV !== 'production') {
      authorizedPartiesSet.add('http://cinematch.localhost:3000');
      authorizedPartiesSet.add('http://localhost:3000');
      authorizedPartiesSet.add('http://127.0.0.1:3000');
    }

    return {
      ...env,
      APP_URL: resolvedAppUrl,
      APP_BASE_URL: resolvedAppBaseUrl,
      DIRECT_URL: resolvedDirectUrl,
      CLERK_PUBLISHABLE_KEY: resolvedPublishableKey,
      CLERK_ISSUER: derivedClerkIssuer,
      CLERK_AUTHORIZED_PARTIES: Array.from(authorizedPartiesSet).join(','),
    };
  });

export type AppEnv = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Variáveis de ambiente inválidas: ${details}`);
  }
  return parsed.data;
}
