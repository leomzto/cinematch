import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@cinematch/database';

const globalForNestPrisma = globalThis as unknown as {
  __cinematchNestPrismaService?: PrismaService;
};

function ensureDirectUrlFallback(): void {
  if (!process.env.DIRECT_URL) {
    const fallback = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
    if (fallback) {
      process.env.DIRECT_URL = fallback;
    }
  }
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    ensureDirectUrlFallback();
    super({
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });

    if (process.env.NODE_ENV !== 'test') {
      if (globalForNestPrisma.__cinematchNestPrismaService) {
        return globalForNestPrisma.__cinematchNestPrismaService;
      }
      globalForNestPrisma.__cinematchNestPrismaService = this;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (process.env.VERCEL === '1') {
      return;
    }
    await this.$disconnect();
  }
}
