import path from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { RATE_LIMIT_POLICIES } from '@claquet/shared';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AppEnv, validateEnv } from './config/env.schema';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './common/redis.module';
import { AuthModule } from './modules/auth/auth.module';
import { SettingsModule } from './modules/settings/settings.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { DiscoveryModule } from './modules/discovery/discovery.module';
import { LibraryModule } from './modules/library/library.module';
import { SearchModule } from './modules/search/search.module';
import { SeriesModule } from './modules/series/series.module';
import { TimelineModule } from './modules/timeline/timeline.module';
import { CollectionsModule } from './modules/collections/collections.module';
import { RecommendationsModule } from './modules/recommendations/recommendations.module';
import { StatsModule } from './modules/stats/stats.module';
import { CoopModule } from './modules/coop/coop.module';
import { MailModule } from './modules/mail/mail.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { TraktModule } from './modules/trakt/trakt.module';
import { TrendsCalendarModule } from './modules/trends-calendar/trends-calendar.module';
import { RatingsModule } from './modules/ratings/ratings.module';
import { CinestreamModule } from './modules/cinestream/cinestream.module';
import { SocialModule } from './modules/social/social.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: process.env.NODE_ENV === 'test',
      envFilePath: [
        path.resolve(process.cwd(), '.env'),
        path.resolve(__dirname, '../../../.env'),
        path.resolve(__dirname, '../../../../.env'),
        path.resolve(process.cwd(), '../../.env'),
      ],
      validate: validateEnv,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => ({
        pinoHttp: {
          level: config.get('LOG_LEVEL', { infer: true }),
          serializers: {
            req(req: { id?: unknown; method?: string; url?: string }) {
              let safeUrl = req.url;
              if (typeof safeUrl === 'string' && safeUrl.includes('?')) {
                const [pathPart, queryPart] = safeUrl.split('?', 2);
                const params = new URLSearchParams(queryPart);
                for (const sensitiveKey of [
                  'deviceSecret',
                  'token',
                  'tvToken',
                  'secret',
                  'apiKey',
                  'apikey',
                  'password',
                  'code',
                ]) {
                  if (params.has(sensitiveKey)) {
                    params.set(sensitiveKey, '[REDACTED]');
                  }
                }
                safeUrl = `${pathPart}?${params.toString()}`;
              }
              return {
                id: req.id,
                method: req.method,
                url: safeUrl,
              };
            },
          },
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'req.headers["x-claquet-tv-token"]',
              'req.headers["svix-signature"]',
              '*.password',
              '*.newPassword',
              '*.currentPassword',
              '*.confirmPassword',
              'req.body.password',
              'req.body.newPassword',
              'req.body.currentPassword',
              'req.body.confirmPassword',
              '*.passwordHash',
              '*.token',
              '*.refreshToken',
              '*.deviceSecret',
              '*.tvToken',
              '*.apiKey',
              '*.secret',
            ],
            remove: true,
          },
        },
      }),
    }),
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: RATE_LIMIT_POLICIES.default.ttlMs,
        limit: RATE_LIMIT_POLICIES.default.limit,
      },
    ]),
    PrismaModule,
    RedisModule,
    MailModule,
    HealthModule,
    AuthModule,
    SettingsModule,
    CatalogModule,
    DiscoveryModule,
    LibraryModule,
    SearchModule,
    SeriesModule,
    TimelineModule,
    CollectionsModule,
    RecommendationsModule,
    StatsModule,
    CoopModule,
    NotificationsModule,
    TraktModule,
    TrendsCalendarModule,
    RatingsModule,
    CinestreamModule,
    SocialModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_FILTER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) =>
        new AllExceptionsFilter(config.get('NODE_ENV', { infer: true }) === 'production'),
    },
  ],
})
export class AppModule {}
