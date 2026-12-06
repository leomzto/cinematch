import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { ConfiguredMediaAdapter } from './adapters/configured-media.adapter';
import { OfficialAvailabilityAdapter } from './adapters/official-availability.adapter';
import { CinestreamController } from './cinestream.controller';
import { CinestreamService } from './cinestream.service';
import { CINESTREAM_PROVIDERS } from './contracts/streaming-provider.contract';
import { ProviderManagerService } from './provider-manager.service';

@Module({
  imports: [CatalogModule],
  controllers: [CinestreamController],
  providers: [
    ConfiguredMediaAdapter,
    OfficialAvailabilityAdapter,
    {
      provide: CINESTREAM_PROVIDERS,
      inject: [ConfiguredMediaAdapter, OfficialAvailabilityAdapter],
      useFactory: (
        configuredMedia: ConfiguredMediaAdapter,
        officialAvailability: OfficialAvailabilityAdapter,
      ) => [configuredMedia, officialAvailability],
    },
    ProviderManagerService,
    CinestreamService,
  ],
  exports: [ProviderManagerService, CinestreamService],
})
export class CinestreamModule {}
