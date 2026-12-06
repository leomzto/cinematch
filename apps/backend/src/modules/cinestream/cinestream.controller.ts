import { Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { OptionalJwtAuthGuard } from '../../common/optional-jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  cinestreamCatalogQuerySchema,
  cinestreamTitleParamsSchema,
  cinestreamTitleQuerySchema,
  type CinestreamCatalogQueryDto,
  type CinestreamTitleQueryDto,
} from './cinestream.dto';
import { CinestreamService } from './cinestream.service';
import { ProviderManagerService } from './provider-manager.service';

@Controller('cinestream')
export class CinestreamController {
  constructor(
    private readonly cinestreamService: CinestreamService,
    private readonly providerManager: ProviderManagerService,
  ) {}

  @Get('providers')
  listProviders() {
    return { items: this.providerManager.listProviders() };
  }

  @Get('catalog')
  @UseGuards(OptionalJwtAuthGuard)
  async getCatalog(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query(new ZodValidationPipe(cinestreamCatalogQuerySchema)) query: CinestreamCatalogQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader(
      'Cache-Control',
      user?.id ? 'private, no-store' : 'public, s-maxage=120, stale-while-revalidate=300',
    );
    return this.cinestreamService.getCatalog(user?.id ?? null, query);
  }

  @Get('titles/:contentId')
  @UseGuards(OptionalJwtAuthGuard)
  async getTitleDetails(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param(new ZodValidationPipe(cinestreamTitleParamsSchema)) params: { contentId: number },
    @Query(new ZodValidationPipe(cinestreamTitleQuerySchema)) query: CinestreamTitleQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader(
      'Cache-Control',
      user?.id ? 'private, no-store' : 'public, s-maxage=120, stale-while-revalidate=300',
    );
    return this.cinestreamService.getTitleDetails(params.contentId, user?.id ?? null, query);
  }
}
