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
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  contentIdParamSchema,
  createTasteProfileSchema,
  drawRecommendationSchema,
  generateRecommendationsSchema,
  putTasteWeightsSchema,
  recommendationFeedbackSchema,
  updateLearningSchema,
  updateTasteProfileSchema,
  uuidParamSchema,
  type CreateTasteProfileDto,
  type DrawRecommendationDto,
  type GenerateRecommendationsDto,
  type PutTasteWeightsDto,
  type RecommendationFeedbackDto,
  type UpdateLearningDto,
  type UpdateTasteProfileDto,
} from './recommendations.dto';
import { RecommendationsService } from './recommendations.service';

@Controller('taste')
@UseGuards(JwtAuthGuard)
export class TasteController {
  constructor(private readonly recommendationsService: RecommendationsService) {}

  @Get('profiles')
  async getProfiles(@CurrentUser() user: AuthenticatedUser) {
    return this.recommendationsService.getTasteProfiles(user.id);
  }

  @Post('profiles')
  async createProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createTasteProfileSchema)) dto: CreateTasteProfileDto,
  ) {
    return this.recommendationsService.createTasteProfile(user.id, dto);
  }

  @Patch('profiles/:id')
  async updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
    @Body(new ZodValidationPipe(updateTasteProfileSchema)) dto: UpdateTasteProfileDto,
  ) {
    return this.recommendationsService.updateTasteProfile(user.id, id, dto);
  }

  @Delete('profiles/:id')
  async deleteProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
  ) {
    return this.recommendationsService.deleteTasteProfile(user.id, id);
  }

  @Put('profiles/:id/weights')
  async putWeights(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
    @Body(new ZodValidationPipe(putTasteWeightsSchema)) dto: PutTasteWeightsDto,
  ) {
    return this.recommendationsService.putTasteWeights(user.id, id, dto);
  }

  @Post('profiles/:id/reset')
  @HttpCode(HttpStatus.OK)
  async resetProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
  ) {
    return this.recommendationsService.resetTasteProfile(user.id, id);
  }

  @Patch('learning')
  async updateLearning(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateLearningSchema)) dto: UpdateLearningDto,
  ) {
    return this.recommendationsService.updateLearning(user.id, dto);
  }

  @Post('profiles/:id/recompute')
  @HttpCode(HttpStatus.OK)
  async recomputeProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
  ) {
    return this.recommendationsService.recomputeTasteProfile(user.id, id);
  }
}

@Controller('recommendations')
@UseGuards(JwtAuthGuard)
export class RecommendationsController {
  constructor(private readonly recommendationsService: RecommendationsService) {}

  @Get()
  async getCurrent(@CurrentUser() user: AuthenticatedUser) {
    return this.recommendationsService.getRecommendations(user.id);
  }

  @Post('generate')
  @HttpCode(HttpStatus.OK)
  async generate(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(generateRecommendationsSchema)) dto: GenerateRecommendationsDto,
  ) {
    return this.recommendationsService.generateRecommendations(user.id, dto);
  }

  @Post('draw')
  @HttpCode(HttpStatus.OK)
  async draw(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(drawRecommendationSchema)) dto: DrawRecommendationDto,
  ) {
    return this.recommendationsService.drawRecommendation(user.id, dto);
  }

  @Post('feedback')
  @HttpCode(HttpStatus.OK)
  async submitFeedback(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(recommendationFeedbackSchema)) dto: RecommendationFeedbackDto,
  ) {
    return this.recommendationsService.submitFeedback(user.id, dto);
  }

  @Delete('feedback/:contentId')
  async deleteFeedback(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
  ) {
    return this.recommendationsService.deleteFeedback(user.id, contentId);
  }

  @Get('history')
  async history(@CurrentUser() user: AuthenticatedUser) {
    return this.recommendationsService.getHistory(user.id);
  }

  @Delete('history/:batchId')
  async deleteHistoryBatch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('batchId', new ZodValidationPipe(uuidParamSchema)) batchId: string,
  ) {
    return this.recommendationsService.deleteHistoryBatch(user.id, batchId);
  }

  @Delete('history')
  async clearHistory(@CurrentUser() user: AuthenticatedUser) {
    return this.recommendationsService.clearHistory(user.id);
  }
}
