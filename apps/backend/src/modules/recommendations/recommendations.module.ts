import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import {
  RecommendationsController,
  TasteController,
} from './recommendations.controller';
import { RecommendationsService } from './recommendations.service';

@Module({
  imports: [CatalogModule],
  controllers: [TasteController, RecommendationsController],
  providers: [RecommendationsService],
  exports: [RecommendationsService],
})
export class RecommendationsModule {}
