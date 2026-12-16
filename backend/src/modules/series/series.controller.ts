import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  contentIdParamSchema,
  episodeIdParamSchema,
  putEpisodeProgressSchema,
  putSeasonRatingSchema,
  seasonNumberParamSchema,
  seriesListQuerySchema,
  upcomingSeriesQuerySchema,
  updateSeriesStatusSchema,
  type PutEpisodeProgressDto,
  type PutSeasonRatingDto,
  type SeriesListQueryDto,
  type UpcomingSeriesQueryDto,
  type UpdateSeriesStatusDto,
} from './series.dto';
import { SeriesService } from './series.service';

@Controller('series')
@UseGuards(JwtAuthGuard)
export class SeriesController {
  constructor(private readonly seriesService: SeriesService) {}

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(seriesListQuerySchema)) query: SeriesListQueryDto,
  ) {
    return this.seriesService.listUserSeries(user.id, query);
  }

  @Get('upcoming')
  async upcoming(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(upcomingSeriesQuerySchema)) query: UpcomingSeriesQueryDto,
  ) {
    return this.seriesService.getUpcomingEpisodes(user.id, query.days);
  }

  @Get(':contentId/progress')
  async getProgress(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
  ) {
    return this.seriesService.getSeriesProgress(user.id, contentId);
  }

  @Post(':contentId/mark-all-watched')
  @HttpCode(HttpStatus.OK)
  async markAllWatched(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
  ) {
    return this.seriesService.markAllSeriesWatched(user.id, contentId);
  }

  @Patch(':contentId/status')
  async updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
    @Body(new ZodValidationPipe(updateSeriesStatusSchema)) dto: UpdateSeriesStatusDto,
  ) {
    return this.seriesService.updateSeriesStatus(user.id, contentId, dto);
  }

  @Put(':contentId/seasons/:seasonNumber/rating')
  async putSeasonRating(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
    @Param('seasonNumber', new ZodValidationPipe(seasonNumberParamSchema)) seasonNumber: number,
    @Body(new ZodValidationPipe(putSeasonRatingSchema)) dto: PutSeasonRatingDto,
  ) {
    return this.seriesService.putSeasonRating(user.id, contentId, seasonNumber, dto);
  }

  @Put(':contentId/episodes/:episodeId')
  async putEpisodeProgress(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
    @Param('episodeId', new ZodValidationPipe(episodeIdParamSchema)) episodeId: number,
    @Body(new ZodValidationPipe(putEpisodeProgressSchema)) dto: PutEpisodeProgressDto,
  ) {
    return this.seriesService.putEpisodeProgress(user.id, contentId, episodeId, dto);
  }

  @Post(':contentId/seasons/:seasonNumber/mark-watched')
  @HttpCode(HttpStatus.OK)
  async markSeasonWatched(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
    @Param('seasonNumber', new ZodValidationPipe(seasonNumberParamSchema)) seasonNumber: number,
  ) {
    return this.seriesService.markSeasonWatched(user.id, contentId, seasonNumber);
  }

  @Delete(':contentId/seasons/:seasonNumber/mark-watched')
  async unmarkSeasonWatched(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
    @Param('seasonNumber', new ZodValidationPipe(seasonNumberParamSchema)) seasonNumber: number,
  ) {
    return this.seriesService.unmarkSeasonWatched(user.id, contentId, seasonNumber);
  }

  @Post(':contentId/episodes/:episodeId/mark-up-to')
  @HttpCode(HttpStatus.OK)
  async markUpToEpisode(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
    @Param('episodeId', new ZodValidationPipe(episodeIdParamSchema)) episodeId: number,
  ) {
    return this.seriesService.markUpToEpisode(user.id, contentId, episodeId);
  }
}
