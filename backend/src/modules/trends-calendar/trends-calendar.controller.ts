import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { OptionalJwtAuthGuard } from '../../common/optional-jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  calendarQuerySchema,
  trendsQuerySchema,
  type CalendarQueryDto,
  type TrendsQueryDto,
} from './trends-calendar.dto';
import { TrendsCalendarService } from './trends-calendar.service';

@Controller()
export class TrendsCalendarController {
  constructor(private readonly service: TrendsCalendarService) {}

  @Get('trends')
  @UseGuards(OptionalJwtAuthGuard)
  async getTrends(
    @Query(new ZodValidationPipe(trendsQuerySchema)) query: TrendsQueryDto,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.service.getTrends(query, user?.id);
  }

  @Get('calendar')
  @UseGuards(OptionalJwtAuthGuard)
  async getCalendar(
    @Query(new ZodValidationPipe(calendarQuerySchema)) query: CalendarQueryDto,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.service.getCalendar(query, user?.id);
  }
}
