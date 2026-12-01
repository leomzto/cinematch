import { Module } from '@nestjs/common';
import { CoopController } from './coop.controller';
import { CoopGateway } from './coop.gateway';
import { CoopService } from './coop.service';

@Module({
  controllers: [CoopController],
  providers: [CoopGateway, CoopService],
  exports: [CoopService, CoopGateway],
})
export class CoopModule {}
