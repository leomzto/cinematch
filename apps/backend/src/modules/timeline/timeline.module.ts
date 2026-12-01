import { Module } from '@nestjs/common';
import { DiaryController, TimelineController } from './timeline.controller';
import { TimelineService } from './timeline.service';

@Module({
  controllers: [TimelineController, DiaryController],
  providers: [TimelineService],
  exports: [TimelineService],
})
export class TimelineModule {}
