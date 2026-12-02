import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import { createNestApp } from './app.factory';
import type { AppEnv } from './config/env.schema';

async function bootstrap(): Promise<void> {
  const app = await createNestApp();
  const logger = app.get(Logger);
  const config = app.get(ConfigService<AppEnv, true>);

  app.enableShutdownHooks();

  const port = config.get('PORT', { infer: true });
  await app.listen(port, '0.0.0.0');
  logger.log(`CineMatch backend ouvindo em 0.0.0.0:${port}`, 'Bootstrap');
}

if (process.env.VERCEL !== '1') {
  void bootstrap();
}
