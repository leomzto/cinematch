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
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  createDiaryEntrySchema,
  diaryQuerySchema,
  timelineQuerySchema,
  updateDiaryEntrySchema,
  uuidParamSchema,
  type CreateDiaryEntryDto,
  type DiaryQueryDto,
  type TimelineQueryDto,
  type UpdateDiaryEntryDto,
} from './timeline.dto';
import { TimelineService } from './timeline.service';

@Controller('timeline')
@UseGuards(JwtAuthGuard)
export class TimelineController {
  constructor(private readonly timelineService: TimelineService) {}

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(timelineQuerySchema)) query: TimelineQueryDto,
  ) {
    return this.timelineService.listTimeline(user.id, query);
  }

  @Delete(':activityId')
  async softDelete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('activityId', new ZodValidationPipe(uuidParamSchema)) activityId: string,
  ) {
    return this.timelineService.softDeleteActivity(user.id, activityId);
  }

  @Post(':activityId/restore')
  @HttpCode(HttpStatus.OK)
  async restore(
    @CurrentUser() user: AuthenticatedUser,
    @Param('activityId', new ZodValidationPipe(uuidParamSchema)) activityId: string,
  ) {
    return this.timelineService.restoreActivity(user.id, activityId);
  }
}

@Controller('diary')
@UseGuards(JwtAuthGuard)
export class DiaryController {
  constructor(private readonly timelineService: TimelineService) {}

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(diaryQuerySchema)) query: DiaryQueryDto,
  ) {
    return this.timelineService.listDiary(user.id, query);
  }

  @Post()
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createDiaryEntrySchema)) dto: CreateDiaryEntryDto,
  ) {
    return this.timelineService.createDiaryEntry(user.id, dto);
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
    @Body(new ZodValidationPipe(updateDiaryEntrySchema)) dto: UpdateDiaryEntryDto,
  ) {
    return this.timelineService.updateDiaryEntry(user.id, id, dto);
  }

  @Delete(':id')
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
  ) {
    return this.timelineService.deleteDiaryEntry(user.id, id);
  }
}
