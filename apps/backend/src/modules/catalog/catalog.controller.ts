import {
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/optional-jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  compareIdsQuerySchema,
  contentIdParamSchema,
  popularContentsQuerySchema,
  tmdbIdParamSchema,
  tmdbTypeParamSchema,
  type CompareIdsQueryDto,
  type PopularContentsQueryDto,
} from './catalog.dto';
import { CatalogService } from './catalog.service';

@Controller('contents')
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get('genres')
  async getGenres() {
    return { items: await this.catalogService.getGenres() };
  }

  @Get('providers')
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

  @Get('compare')
  @UseGuards(OptionalJwtAuthGuard)
  async compare(
    @Query(new ZodValidationPipe(compareIdsQuerySchema)) query: CompareIdsQueryDto,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.catalogService.compareContents(query.ids, user?.id);
  }

  @Get('popular')
  @UseGuards(OptionalJwtAuthGuard)
  async getPopular(
    @Query(new ZodValidationPipe(popularContentsQuerySchema)) query: PopularContentsQueryDto,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.catalogService.getPopularContents(query, user?.id);
  }

  @Get(':id/related')
  @UseGuards(OptionalJwtAuthGuard)
  async getRelated(
    @Param('id', new ZodValidationPipe(contentIdParamSchema)) id: number,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.catalogService.getRelatedContents(id, user?.id);
  }

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  async getById(
    @Param('id', new ZodValidationPipe(contentIdParamSchema)) id: number,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.catalogService.getContentById(id, user?.id);
  }
}
