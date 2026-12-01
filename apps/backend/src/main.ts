import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { createCorsOriginValidator } from './common/cors.util';
import type { AppEnv } from './config/env.schema';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  const logger = app.get(Logger);
  app.useLogger(logger);

  app.useBodyParser('json', { limit: '5mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '5mb' });

  const config = app.get(ConfigService<AppEnv, true>);
  const corsOriginsRaw = config.get('CORS_ORIGIN', { infer: true });
  const isProd = config.get('NODE_ENV', { infer: true }) === 'production';

  app.use(helmet());
  app.enableCors({
    origin: createCorsOriginValidator(corsOriginsRaw, isProd),
    credentials: true,
  });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();

  const port = config.get('PORT', { infer: true });
  await app.listen(port, '0.0.0.0');
  logger.log(`CineMatch backend ouvindo em 0.0.0.0:${port}`, 'Bootstrap');
}

void bootstrap();
