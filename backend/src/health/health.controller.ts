import { Controller, Get, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { HealthResponse } from '@claquet/shared';
import type { AppEnv } from '../config/env.schema';
import { PrismaService } from '../prisma/prisma.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  @Get()
  async getHealth(): Promise<
    Omit<HealthResponse, 'status'> & {
      status: 'ok' | 'degraded';
      database: 'ok' | 'degraded' | 'skipped';
    }
  > {
    let database: 'ok' | 'degraded' | 'skipped' = 'skipped';
    if (this.prisma) {
      try {
        await this.prisma.$queryRaw`SELECT 1`;
        database = 'ok';
      } catch {
        database = 'degraded';
      }
    }

    return {
      status: database === 'degraded' ? 'degraded' : 'ok',
      service: 'cinematch-backend',
      env: this.config.get('NODE_ENV', { infer: true }),
      timestamp: new Date().toISOString(),
      database,
    };
  }
}
