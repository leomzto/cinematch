import { Controller, Get, HttpStatus, Optional, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import type { HealthResponse } from '@claquet/shared';
import type { AppEnv } from '../config/env.schema';
import { PrismaService } from '../prisma/prisma.service';

@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  @Get()
  async getHealth(
    @Res({ passthrough: true }) res?: Response,
  ): Promise<
    Omit<HealthResponse, 'status'> & {
      status: 'ok' | 'degraded';
      database: 'ok' | 'degraded' | 'skipped';
    }
  > {
    let database: 'ok' | 'degraded' | 'skipped' = 'skipped';
    if (this.prisma) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          this.prisma.$queryRaw`SELECT 1`,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('DB health timeout')), 2000);
          }),
        ]);
        database = 'ok';
      } catch {
        database = 'degraded';
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    if (database === 'degraded' && res) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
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
