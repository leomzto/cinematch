import { Body, Controller, Delete, Get, Param, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/optional-jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  cinestreamCatalogQuerySchema,
  cinestreamTitleParamsSchema,
  cinestreamTitleQuerySchema,
  upsertCinestreamProgressSchema,
  type CinestreamCatalogQueryDto,
  type CinestreamTitleQueryDto,
  type UpsertCinestreamProgressDto,
} from './cinestream.dto';
import { CinestreamService } from './cinestream.service';
import { ProviderManagerService } from './provider-manager.service';

const introMarkersQuerySchema = z.object({
  season: z.coerce.number().int().min(0).max(500).optional().default(0),
  episode: z.coerce.number().int().min(0).max(5000).optional().default(0),
});

const upsertIntroMarkersSchema = z
  .object({
    seasonNumber: z.coerce.number().int().min(0).max(500).optional().default(0),
    episodeNumber: z.coerce.number().int().min(0).max(5000).optional().default(0),
    introStartSec: z.coerce.number().min(0).max(600),
    introEndSec: z.coerce.number().min(0).max(600),
  })
  .refine((v) => v.introStartSec < v.introEndSec, {
    message: 'introStartSec deve ser menor que introEndSec.',
  });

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

  @Get('titles/:contentId/trailers')
  @UseGuards(OptionalJwtAuthGuard)
  async getTitleTrailers(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param(new ZodValidationPipe(cinestreamTitleParamsSchema)) params: { contentId: number },
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader(
      'Cache-Control',
      user?.id ? 'private, no-store' : 'public, s-maxage=300, stale-while-revalidate=600',
    );
    return this.cinestreamService.getTitleTrailers(params.contentId, user?.id ?? null);
  }

  @Get('progress')
  @UseGuards(JwtAuthGuard)
  async listPlaybackProgress(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    return this.cinestreamService.listPlaybackProgress(user.id);
  }

  @Put('progress')
  @UseGuards(JwtAuthGuard)
  async upsertPlaybackProgress(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(upsertCinestreamProgressSchema)) body: UpsertCinestreamProgressDto,
  ) {
    return this.cinestreamService.upsertPlaybackProgress(user.id, body);
  }

  @Delete('progress/:contentId')
  @UseGuards(JwtAuthGuard)
  async deletePlaybackProgress(
    @CurrentUser() user: AuthenticatedUser,
    @Param(new ZodValidationPipe(cinestreamTitleParamsSchema)) params: { contentId: number },
  ) {
    return this.cinestreamService.deletePlaybackProgress(user.id, params.contentId);
  }

  @Get('intro-markers/:contentId')
  @UseGuards(OptionalJwtAuthGuard)
  async getIntroMarkers(
    @Param(new ZodValidationPipe(cinestreamTitleParamsSchema)) params: { contentId: number },
    @Query(new ZodValidationPipe(introMarkersQuerySchema))
    query: z.infer<typeof introMarkersQuerySchema>,
  ) {
    return this.cinestreamService.getIntroMarkers(params.contentId, query.season, query.episode);
  }

  @Post('intro-markers/:contentId')
  @UseGuards(JwtAuthGuard)
  async upsertIntroMarkers(
    @Param(new ZodValidationPipe(cinestreamTitleParamsSchema)) params: { contentId: number },
    @Body(new ZodValidationPipe(upsertIntroMarkersSchema))
    body: z.infer<typeof upsertIntroMarkersSchema>,
  ) {
    return this.cinestreamService.upsertIntroMarkers(params.contentId, body);
  }
}
