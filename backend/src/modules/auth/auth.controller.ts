import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/optional-jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  checkUsernameQuerySchema,
  updateProfileSchema,
  type CheckUsernameQueryDto,
  type UpdateProfileDto,
} from './auth.dto';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Get('username-availability')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseGuards(OptionalJwtAuthGuard)
  async checkUsernameAvailability(
    @Query(new ZodValidationPipe(checkUsernameQuerySchema)) query: CheckUsernameQueryDto,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.authService.checkUsernameAvailability(query.username, user?.id);
  }

  @Post('sync')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  async syncCurrentUser(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.syncCurrentUser(user.id);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async getMe(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getMe(user.id);
  }

  @Get('linked-accounts')
  @UseGuards(JwtAuthGuard)
  async getLinkedAccounts(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getLinkedAuthMethods(user.id);
  }

  @Get('me/favorite-covers')
  @UseGuards(JwtAuthGuard)
  async getFavoriteCovers(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getFavoriteCovers(user.id);
  }

  @Patch('me')
  @UseGuards(JwtAuthGuard)
  async updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateProfileSchema)) dto: UpdateProfileDto,
  ) {
    return this.authService.updateMe(user.id, dto);
  }

  @Delete('me')
  @UseGuards(JwtAuthGuard)
  async deleteMe(
    @CurrentUser() user: AuthenticatedUser,
    @Query('immediate') immediate?: string,
  ) {
    if (user.authMethod === 'tv') {
      throw new ForbiddenException(
        'Exclusão de conta não é permitida a partir de uma sessão de Smart TV.',
      );
    }
    return this.authService.deleteMe(user.id, {
      immediate: immediate === 'true' || immediate === '1',
    });
  }

  @Post('me/cancel-deletion')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  async cancelDeletion(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.cancelDeletion(user.id);
  }
}
