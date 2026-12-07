import { Body, Controller, Get, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, type AuthenticatedUser } from '../../../common/current-user.decorator';
import { JwtAuthGuard } from '../../../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../../common/optional-jwt-auth.guard';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe';
import {
  directoryAddonsQuerySchema,
  directoryIncludeCatalogsQuerySchema,
  directoryInstallSchema,
  directorySlugParamSchema,
  type DirectoryAddonsQueryDto,
  type DirectoryIncludeCatalogsQueryDto,
  type DirectoryInstallDto,
} from './addon-directory.dto';
import { AddonDirectoryService } from './addon-directory.service';

@Controller('cinestream/addons/store')
export class AddonDirectoryController {
  constructor(private readonly directoryService: AddonDirectoryService) {}

  @Get('categories')
  @UseGuards(OptionalJwtAuthGuard)
  async getCategories(
    @Query(new ZodValidationPipe(directoryIncludeCatalogsQuerySchema))
    query: DirectoryIncludeCatalogsQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=1800');
    return this.directoryService.getCategories(Boolean(query.includeCatalogs));
  }

  @Get('rising')
  @UseGuards(OptionalJwtAuthGuard)
  async getRising(
    @Query(new ZodValidationPipe(directoryIncludeCatalogsQuerySchema))
    query: DirectoryIncludeCatalogsQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    return this.directoryService.getRising(Boolean(query.includeCatalogs));
  }

  @Get('addons')
  @UseGuards(OptionalJwtAuthGuard)
  async listAddons(
    @Query(new ZodValidationPipe(directoryAddonsQuerySchema)) query: DirectoryAddonsQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'public, s-maxage=180, stale-while-revalidate=360');
    return this.directoryService.listAddons(query);
  }

  @Get('addons/:uuidOrSlug')
  @UseGuards(OptionalJwtAuthGuard)
  async getAddonDetail(
    @Param(new ZodValidationPipe(directorySlugParamSchema)) params: { uuidOrSlug: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    return this.directoryService.getAddonDetail(params.uuidOrSlug);
  }

  @Post('install')
  @UseGuards(JwtAuthGuard)
  async installFromDirectory(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(directoryInstallSchema)) body: DirectoryInstallDto,
  ) {
    return this.directoryService.installFromDirectory(user.id, body);
  }
}
