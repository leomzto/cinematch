import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { CoopController } from './coop.controller';
import { CoopGateway } from './coop.gateway';
import { CoopService } from './coop.service';

@Module({
  imports: [CatalogModule],
  controllers: [CoopController],
  providers: [CoopGateway, CoopService],
  exports: [CoopService, CoopGateway],
})
export class CoopModule {}
