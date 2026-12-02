import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { TraktService } from './trakt.service';

@Controller('integrations/trakt')
export class TraktController {
  constructor(private readonly traktService: TraktService) {}

  @Get('status')
  @UseGuards(JwtAuthGuard)
  async getStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.traktService.getConnectionStatus(user.id);
  }

  @Get('connect')
  @UseGuards(JwtAuthGuard)
  async connect(@CurrentUser() user: AuthenticatedUser) {
    return this.traktService.createOAuthAuthorizeUrl(user.id);
  }

  @Get('callback')
  async callback(
    @Res() res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
  ) {
    const redirectTarget = await this.traktService.handleOAuthCallback(code, state);
    return res.redirect(redirectTarget);
  }

  @Post('import')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async importHistory(@CurrentUser() user: AuthenticatedUser) {
    return this.traktService.importWatchedHistory(user.id);
  }

  @Delete('disconnect')
  @UseGuards(JwtAuthGuard)
  async disconnect(@CurrentUser() user: AuthenticatedUser) {
    return this.traktService.disconnect(user.id);
  }
}
