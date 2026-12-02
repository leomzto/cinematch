import { PrismaClient } from '@prisma/client';

export { PrismaClient, Prisma } from '@prisma/client';
export * from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  __cinematchPrisma?: PrismaClient;
};

/**
 * Reutiliza uma única instância global do PrismaClient para evitar exaustão
 * de conexões em ambientes Serverless (Vercel + Neon Pooler) e HMR em dev.
 */
export function getGlobalPrismaClient(): PrismaClient {
  if (!process.env.DIRECT_URL) {
    const fallback = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
    if (fallback) {
      process.env.DIRECT_URL = fallback;
    }
  }

  if (!globalForPrisma.__cinematchPrisma) {
    globalForPrisma.__cinematchPrisma = new PrismaClient({
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }

  return globalForPrisma.__cinematchPrisma;
}
