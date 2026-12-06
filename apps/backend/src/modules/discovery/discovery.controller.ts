import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { RATE_LIMIT_POLICIES } from '@cinematch/shared';
import {
  CurrentUser,
  type AuthenticatedRequest,
  type AuthenticatedUser,
} from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/optional-jwt-auth.guard';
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
export class DiscoveryController {
  constructor(private readonly discoveryService: DiscoveryService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(OptionalJwtAuthGuard)
  async getCards(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(discoveryQuerySchema)) query: DiscoveryQueryDto,
  ) {
    if (req?.headers?.authorization && !user) {
      throw new UnauthorizedException('Sessão expirada. Atualizando credenciais...');
    }
    return this.discoveryService.getDiscoveryCards(user?.id ?? null, query);
  }

  @Post('swipe')
  @UseGuards(JwtAuthGuard)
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
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async undo(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(undoBodySchema)) dto: UndoBodyDto,
  ) {
    return this.discoveryService.undo(user.id, dto);
  }
}
