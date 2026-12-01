import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { HealthResponse } from '@cinematch/shared';
import type { AppEnv } from '../config/env.schema';

@Controller('health')
export class HealthController {
  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  @Get()
  getHealth(): HealthResponse {
    return {
      status: 'ok',
      service: 'cinematch-backend',
      env: this.config.get('NODE_ENV', { infer: true }),
      timestamp: new Date().toISOString(),
    };
  }
}
