import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { TraktClient } from './trakt.client';
import { TraktController } from './trakt.controller';
import { TraktService } from './trakt.service';

@Module({
  imports: [CatalogModule],
  controllers: [TraktController],
  providers: [TraktClient, TraktService],
  exports: [TraktClient, TraktService],
})
export class TraktModule {}
