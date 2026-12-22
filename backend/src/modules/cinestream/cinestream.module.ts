import { Module } from '@nestjs/common';
import { RedisModule } from '../../common/redis.module';
import { CatalogModule } from '../catalog/catalog.module';
import { ConfiguredMediaAdapter } from './adapters/configured-media.adapter';
import { OfficialAvailabilityAdapter } from './adapters/official-availability.adapter';
import { AddonCacheService } from './addons/addon-cache.service';
import { AddonCatalogService } from './addons/addon-catalog.service';
import { AddonConfigurationService } from './addons/addon-configuration.service';
import { AddonDirectoryController } from './addons/addon-directory.controller';
import { AddonDirectoryService } from './addons/addon-directory.service';
import { AddonManagerService } from './addons/addon-manager.service';
import { AddonManifestService } from './addons/addon-manifest.service';
import { AddonMetadataService } from './addons/addon-metadata.service';
import { AddonSecurityService } from './addons/addon-security.service';
import { AddonStreamService } from './addons/addon-stream.service';
import { AddonSubtitleService } from './addons/addon-subtitle.service';
import { CinestreamAddonsController } from './addons/cinestream-addons.controller';
import { DefaultAddonsService } from './addons/default-addons.service';
import { StremioCompatibilityService } from './addons/stremio-compatibility.service';
import { CinestreamController } from './cinestream.controller';
import { CinestreamService } from './cinestream.service';
import { CINESTREAM_PROVIDERS } from './contracts/streaming-provider.contract';
import { DlnaController } from './dlna/dlna.controller';
import { CastMediaService } from './dlna/cast-media.service';
import { DlnaService } from './dlna/dlna.service';
import { ProviderManagerService } from './provider-manager.service';

@Module({
  imports: [CatalogModule, RedisModule],
  controllers: [
    CinestreamController,
    AddonDirectoryController,
    CinestreamAddonsController,
    DlnaController,
  ],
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
    AddonSecurityService,
    AddonCacheService,
    StremioCompatibilityService,
    AddonManifestService,
    AddonConfigurationService,
    DefaultAddonsService,
    AddonManagerService,
    AddonCatalogService,
    AddonMetadataService,
    AddonSubtitleService,
    AddonStreamService,
    AddonDirectoryService,
    CastMediaService,
    DlnaService,
  ],
  exports: [
    ProviderManagerService,
    CinestreamService,
    AddonManagerService,
    AddonCatalogService,
    AddonStreamService,
    AddonDirectoryService,
    CastMediaService,
    DlnaService,
  ],
})
export class CinestreamModule {}
