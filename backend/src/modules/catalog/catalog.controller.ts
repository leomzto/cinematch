import {
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/optional-jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  contentIdParamSchema,
  popularContentsQuerySchema,
  tmdbIdParamSchema,
  tmdbTypeParamSchema,
  type PopularContentsQueryDto,
} from './catalog.dto';
import { CatalogService } from './catalog.service';
import { WatchmodeService } from './watchmode.service';

@Controller('contents')
export class CatalogController {
  constructor(
    private readonly catalogService: CatalogService,
    private readonly watchmodeService: WatchmodeService,
  ) {}

  @Get('genres')
  @Header('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
  async getGenres() {
    return { items: await this.catalogService.getGenres() };
  }

  @Get('providers')
  @Header('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
  async getProviders() {
    return { items: await this.catalogService.getProviders() };
  }

  @Post('sync/tmdb/:type/:tmdbId')
  @UseGuards(JwtAuthGuard)
  async syncFromTmdb(
    @Param('type', new ZodValidationPipe(tmdbTypeParamSchema)) type: 'MOVIE' | 'SERIES',
    @Param('tmdbId', new ZodValidationPipe(tmdbIdParamSchema)) tmdbId: number,
  ) {
    return this.catalogService.syncFromTmdb(type, tmdbId);
  }

  @Get('popular')
  @UseGuards(OptionalJwtAuthGuard)
  async getPopular(
    @Query(new ZodValidationPipe(popularContentsQuerySchema)) query: PopularContentsQueryDto,
    @Req() req: Request,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (req.headers.authorization && !user) {
      throw new UnauthorizedException('Sessão expirada. Faça login novamente.');
    }
    if (!user?.id) {
      res.setHeader('Cache-Control', 'public, s-maxage=180, stale-while-revalidate=600');
    } else {
      res.setHeader('Cache-Control', 'private, no-store');
    }
    return this.catalogService.getPopularContents(query, user?.id);
  }

  @Get(':id/availability')
  @UseGuards(OptionalJwtAuthGuard)
  @Header('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
  async getAvailability(
    @Param('id', new ZodValidationPipe(contentIdParamSchema)) id: number,
  ) {
    return this.watchmodeService.getTitleAvailability(id);
  }

  @Get(':id/related')
  @UseGuards(OptionalJwtAuthGuard)
  async getRelated(
    @Param('id', new ZodValidationPipe(contentIdParamSchema)) id: number,
    @Req() req: Request,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    if (req.headers.authorization && !user) {
      throw new UnauthorizedException('Sessão expirada. Faça login novamente.');
    }
    return this.catalogService.getRelatedContents(id, user?.id);
  }

  @Get(':id/seasons')
  @UseGuards(OptionalJwtAuthGuard)
  async getSeasons(
    @Param('id', new ZodValidationPipe(contentIdParamSchema)) id: number,
    @Req() req: Request,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (req.headers.authorization && !user) {
      throw new UnauthorizedException('Sessão expirada. Faça login novamente.');
    }
    if (!user?.id) {
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    } else {
      res.setHeader('Cache-Control', 'private, no-store');
    }
    return this.catalogService.getPublicSeasons(id, user?.id);
  }

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  async getById(
    @Param('id', new ZodValidationPipe(contentIdParamSchema)) id: number,
    @Req() req: Request,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (req.headers.authorization && !user) {
      throw new UnauthorizedException('Sessão expirada. Faça login novamente.');
    }
    if (!user?.id) {
      res.setHeader('Cache-Control', 'public, s-maxage=180, stale-while-revalidate=600');
    } else {
      res.setHeader('Cache-Control', 'private, no-store');
    }
    return this.catalogService.getContentById(id, user?.id);
  }
}
