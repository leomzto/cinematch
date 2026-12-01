import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { OmdbClient } from './omdb.client';
import { TmdbClient } from './tmdb.client';

@Module({
  controllers: [CatalogController],
  providers: [TmdbClient, OmdbClient, CatalogService],
  exports: [TmdbClient, OmdbClient, CatalogService],
})
export class CatalogModule {}
