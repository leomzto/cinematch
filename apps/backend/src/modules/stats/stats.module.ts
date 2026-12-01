import { Module } from '@nestjs/common';
import { ExportsController, StatsController } from './stats.controller';
import { StatsService } from './stats.service';

@Module({
  controllers: [StatsController, ExportsController],
  providers: [StatsService],
  exports: [StatsService],
})
export class StatsModule {}
