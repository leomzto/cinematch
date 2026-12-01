import { Module } from '@nestjs/common';
import {
  RecommendationsController,
  TasteController,
} from './recommendations.controller';
import { RecommendationsService } from './recommendations.service';

@Module({
  controllers: [TasteController, RecommendationsController],
  providers: [RecommendationsService],
  exports: [RecommendationsService],
})
export class RecommendationsModule {}
