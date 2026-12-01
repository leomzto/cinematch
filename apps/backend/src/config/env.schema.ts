import { z } from 'zod';

const DEV_ACCESS_FALLBACK = 'dev-only-jwt-access-secret-do-not-use-in-prod-32chars';
const DEV_REFRESH_FALLBACK = 'dev-only-jwt-refresh-secret-do-not-use-in-prod-32chars';

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    CORS_ORIGIN: z.string().min(1).default('http://localhost:3000'),
    APP_URL: z.string().url().optional(),
    PASSWORD_RESET_WEBHOOK_URL: z.string().url().optional(),
    DATABASE_URL: z
      .string()
      .min(1)
      .default('postgresql://cinematch:cinematch@localhost:5432/cinematch?schema=public'),
    REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
    JWT_ACCESS_SECRET: z.string().min(16).default(DEV_ACCESS_FALLBACK),
    JWT_REFRESH_SECRET: z.string().min(16).default(DEV_REFRESH_FALLBACK),
    JWT_ACCESS_EXPIRES_IN: z.string().min(2).default('15m'),
    JWT_REFRESH_EXPIRES_IN: z.string().min(2).default('7d'),
    TMDB_API_KEY: z.string().optional(),
    OMDB_API_KEY: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (env.CORS_ORIGIN.trim() === '*') {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGIN'],
          message: 'CORS_ORIGIN não pode ser "*" em produção.',
        });
      }
      for (const field of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'] as const) {
        const val = env[field];
        if (val.length < 32 || val.startsWith('change-me') || val.startsWith('dev-only')) {
          ctx.addIssue({
            code: 'custom',
            path: [field],
            message: `${field} deve ser um segredo forte com pelo menos 32 caracteres em produção.`,
          });
        }
      }
    }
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
