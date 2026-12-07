import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { ConfiguredMediaAdapter } from './adapters/configured-media.adapter';
import { OfficialAvailabilityAdapter } from './adapters/official-availability.adapter';
import { PomfyAdapter } from './adapters/pomfy.adapter';
import { StreamBetterAdapter } from './adapters/streambetter.adapter';
import { VidoraAdapter } from './adapters/vidora.adapter';
import { CinestreamController } from './cinestream.controller';
import { CinestreamService } from './cinestream.service';
import { CINESTREAM_PROVIDERS } from './contracts/streaming-provider.contract';
import { ProviderManagerService } from './provider-manager.service';

@Module({
  imports: [CatalogModule],
  controllers: [CinestreamController],
  providers: [
    ConfiguredMediaAdapter,
    VidoraAdapter,
    PomfyAdapter,
    StreamBetterAdapter,
    OfficialAvailabilityAdapter,
    {
      provide: CINESTREAM_PROVIDERS,
      inject: [
        ConfiguredMediaAdapter,
        VidoraAdapter,
        PomfyAdapter,
        StreamBetterAdapter,
        OfficialAvailabilityAdapter,
      ],
      useFactory: (
        configuredMedia: ConfiguredMediaAdapter,
        vidora: VidoraAdapter,
        pomfy: PomfyAdapter,
        streamBetter: StreamBetterAdapter,
        officialAvailability: OfficialAvailabilityAdapter,
      ) => [configuredMedia, vidora, pomfy, streamBetter, officialAvailability],
    },
    ProviderManagerService,
    CinestreamService,
  ],
  exports: [ProviderManagerService, CinestreamService],
})
export class CinestreamModule {}
