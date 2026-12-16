import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { TraktModule } from '../trakt/trakt.module';
import { TrendsCalendarController } from './trends-calendar.controller';
import { TrendsCalendarService } from './trends-calendar.service';

@Module({
  imports: [CatalogModule, TraktModule],
  controllers: [TrendsCalendarController],
  providers: [TrendsCalendarService],
  exports: [TrendsCalendarService],
})
export class TrendsCalendarModule {}
