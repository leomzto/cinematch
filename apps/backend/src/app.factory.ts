import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import type { Express } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppModule } from './app.module';
import { createCorsOriginValidator } from './common/cors.util';
import type { AppEnv } from './config/env.schema';

export async function createNestApp(expressInstance?: Express): Promise<NestExpressApplication> {
  const options = {
    bufferLogs: true,
    rawBody: true,
  };

  const app = expressInstance
    ? await NestFactory.create<NestExpressApplication>(
        AppModule,
        new ExpressAdapter(expressInstance),
        options,
      )
    : await NestFactory.create<NestExpressApplication>(AppModule, options);

  app.set('trust proxy', 1);
  const logger = app.get(Logger);
  app.useLogger(logger);

  app.useBodyParser('json', {
    limit: '5mb',
    verify: (
      req: IncomingMessage & { rawBody?: Buffer },
      _res: ServerResponse,
      buf: Buffer,
    ) => {
      req.rawBody = buf;
    },
  });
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

  return app;
}
