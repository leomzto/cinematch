import { Module } from '@nestjs/common';
import {
  ExportsController,
  RetrospectiveController,
  StatsController,
} from './stats.controller';
import { StatsService } from './stats.service';

@Module({
  controllers: [StatsController, RetrospectiveController, ExportsController],
  providers: [StatsService],
  exports: [StatsService],
})
export class StatsModule {}
