import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { TmdbClient } from './tmdb.client';
import { WatchmodeClient } from './watchmode.client';
import { WatchmodeService } from './watchmode.service';

@Module({
  controllers: [CatalogController],
  providers: [TmdbClient, WatchmodeClient, WatchmodeService, CatalogService],
  exports: [TmdbClient, WatchmodeClient, WatchmodeService, CatalogService],
})
export class CatalogModule {}
