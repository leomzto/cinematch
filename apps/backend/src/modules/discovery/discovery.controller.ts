import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { RATE_LIMIT_POLICIES } from '@cinematch/shared';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  discoveryQuerySchema,
  swipeBodySchema,
  undoBodySchema,
  type DiscoveryQueryDto,
  type SwipeBodyDto,
  type UndoBodyDto,
} from './discovery.dto';
import { DiscoveryService } from './discovery.service';

@Controller('discovery')
@UseGuards(JwtAuthGuard)
export class DiscoveryController {
  constructor(private readonly discoveryService: DiscoveryService) {}

  @Get()
  async getCards(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(discoveryQuerySchema)) query: DiscoveryQueryDto,
  ) {
    return this.discoveryService.getDiscoveryCards(user.id, query);
  }

  @Post('swipe')
  @Throttle({
    default: {
      limit: RATE_LIMIT_POLICIES.swipe.limit,
      ttl: RATE_LIMIT_POLICIES.swipe.ttlMs,
    },
  })
  async swipe(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(swipeBodySchema)) dto: SwipeBodyDto,
  ) {
    return this.discoveryService.swipe(user.id, dto);
  }

  @Post('undo')
  @HttpCode(HttpStatus.OK)
  async undo(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(undoBodySchema)) dto: UndoBodyDto,
  ) {
    return this.discoveryService.undo(user.id, dto);
  }
}
