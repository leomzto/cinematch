import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, type AuthenticatedUser } from '../../../common/current-user.decorator';
import { JwtAuthGuard } from '../../../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../../common/optional-jwt-auth.guard';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe';
import { verifyTvSessionToken } from '../../../common/tv-token.util';
import { cinestreamTitleParamsSchema } from '../cinestream.dto';
import { AddonCatalogService } from './addon-catalog.service';
import { AddonManagerService } from './addon-manager.service';
import { AddonMetadataService } from './addon-metadata.service';
import { AddonStreamService } from './addon-stream.service';
import { AddonSubtitleService } from './addon-subtitle.service';
import {
  addonAdminBlockSchema,
  addonCatalogQuerySchema,
  addonMetaParamsSchema,
  addonStreamsQuerySchema,
  addonUuidParamSchema,
  importAddonSchema,
  updateAddonPreferenceSchema,
  type AddonCatalogQueryDto,
  type ImportAddonDto,
  type UpdateAddonPreferenceDto,
} from './cinestream-addons.dto';

@Controller('cinestream/addons')
export class CinestreamAddonsController {
  constructor(
    private readonly addonManager: AddonManagerService,
    private readonly addonCatalog: AddonCatalogService,
    private readonly addonMetadata: AddonMetadataService,
    private readonly addonStreams: AddonStreamService,
    private readonly addonSubtitles: AddonSubtitleService,
  ) {}

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  async listAddons(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader(
      'Cache-Control',
      user?.id ? 'private, no-store' : 'public, s-maxage=60, stale-while-revalidate=120',
    );
    const items = await this.addonManager.listUserAddons(user?.id ?? null);
    return { items };
  }

  @Post('import')
  @UseGuards(JwtAuthGuard)
  async importAddon(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(importAddonSchema)) body: ImportAddonDto,
  ) {
    const addon = await this.addonManager.importStremioAddon(user.id, body.manifestUrl);
    return { addon };
  }

  @Patch(':addonId/preference')
  @UseGuards(JwtAuthGuard)
  async updatePreference(
    @CurrentUser() user: AuthenticatedUser,
    @Param(new ZodValidationPipe(addonUuidParamSchema)) params: { addonId: string },
    @Body(new ZodValidationPipe(updateAddonPreferenceSchema)) body: UpdateAddonPreferenceDto,
  ) {
    const addon = await this.addonManager.updateUserAddonPreference(user.id, params.addonId, body);
    return { addon };
  }

  @Delete(':addonId')
  @UseGuards(JwtAuthGuard)
  async removeAddon(
    @CurrentUser() user: AuthenticatedUser,
    @Param(new ZodValidationPipe(addonUuidParamSchema)) params: { addonId: string },
  ) {
    return this.addonManager.removeUserAddon(user.id, params.addonId);
  }

  @Get('catalog')
  @UseGuards(OptionalJwtAuthGuard)
  async getCatalogs(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query(new ZodValidationPipe(addonCatalogQuerySchema)) query: AddonCatalogQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader(
      'Cache-Control',
      user?.id ? 'private, no-store' : 'public, s-maxage=60, stale-while-revalidate=120',
    );
    return this.addonCatalog.getAggregatedCatalogs(user?.id ?? null, query);
  }

  @Get('subtitles/proxy')
  @UseGuards(JwtAuthGuard)
  async proxySubtitle(
    @Query('url') url: string | undefined,
    @Res() res: Response,
  ) {
    const trimmed = typeof url === 'string' ? url.trim() : '';
    if (!trimmed || trimmed.length > 2048 || !/^https?:\/\//i.test(trimmed)) {
      throw new BadRequestException('Informe uma URL http(s) válida da legenda.');
    }
    const vtt = await this.addonSubtitles.fetchSubtitleAsVtt(trimmed);
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Access-Control-Allow-Origin', '*');
    return res.send(vtt);
  }

  @Get('meta/:type/:externalId')
  @UseGuards(OptionalJwtAuthGuard)
  async getMeta(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param(new ZodValidationPipe(addonMetaParamsSchema))
    params: { type: 'movie' | 'series'; externalId: string },
  ) {
    const meta = await this.addonMetadata.getMetaFromAddons(
      user?.id ?? null,
      params.type,
      params.externalId,
    );
    return { item: meta };
  }

  @Get('streams/:contentId')
  @UseGuards(OptionalJwtAuthGuard)
  async getStreams(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param(new ZodValidationPipe(cinestreamTitleParamsSchema)) params: { contentId: number },
    @Query(new ZodValidationPipe(addonStreamsQuerySchema))
    query: { season?: number; episode?: number },
    @Res({ passthrough: true }) res: Response,
    @Headers('x-claquet-tv-token') tvToken?: string,
  ) {
    const resolvedUserId = user?.id ?? verifyTvSessionToken(tvToken) ?? null;
    res.setHeader(
      'Cache-Control',
      resolvedUserId ? 'private, no-store' : 'public, s-maxage=60, stale-while-revalidate=120',
    );
    return this.addonStreams.getStreamsForContent(params.contentId, resolvedUserId, query);
  }

  @Post('admin/:addonId/block')
  @UseGuards(JwtAuthGuard)
  async adminBlock(
    @CurrentUser() user: AuthenticatedUser,
    @Param(new ZodValidationPipe(addonUuidParamSchema)) params: { addonId: string },
    @Body(new ZodValidationPipe(addonAdminBlockSchema))
    body: { blocked: boolean; reason?: string },
  ) {
    return this.addonManager.adminSetBlocked(
      user.id,
      user.clerkUserId,
      params.addonId,
      body.blocked,
      body.reason,
    );
  }

  @Post('admin/sync-defaults')
  @UseGuards(JwtAuthGuard)
  async adminSyncDefaults(@CurrentUser() user: AuthenticatedUser) {
    const results = await this.addonManager.adminSyncDefaults(user.id, user.clerkUserId);
    return { results };
  }
}
