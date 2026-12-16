import {
  Body,
  Controller,
  Delete,
  Get,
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
  blockIdParamSchema,
  createBlockSchema,
  putGenrePreferencesSchema,
  putNotificationsSchema,
  putProvidersSchema,
  resetUserDataSchema,
  updateSettingsSchema,
  type CreateBlockDto,
  type PutGenrePreferencesDto,
  type PutNotificationsDto,
  type PutProvidersDto,
  type ResetUserDataDto,
  type UpdateSettingsDto,
} from './settings.dto';
import { SettingsService } from './settings.service';

@Controller('settings')
@UseGuards(JwtAuthGuard)
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  async getSettings(@CurrentUser() user: AuthenticatedUser) {
    return this.settingsService.getSettings(user.id);
  }

  @Patch()
  async updateSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateSettingsSchema)) dto: UpdateSettingsDto,
  ) {
    return this.settingsService.updateSettings(user.id, dto);
  }

  @Put('genres')
  async putGenres(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(putGenrePreferencesSchema)) dto: PutGenrePreferencesDto,
  ) {
    return this.settingsService.putGenres(user.id, dto);
  }

  @Put('providers')
  async putProviders(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(putProvidersSchema)) dto: PutProvidersDto,
  ) {
    return this.settingsService.putProviders(user.id, dto);
  }

  @Put('notifications')
  async putNotifications(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(putNotificationsSchema)) dto: PutNotificationsDto,
  ) {
    return this.settingsService.putNotifications(user.id, dto);
  }

  @Post('blocks')
  async createBlock(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createBlockSchema)) dto: CreateBlockDto,
  ) {
    return this.settingsService.createBlock(user.id, dto);
  }

  @Delete('blocks/:id')
  async deleteBlock(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(blockIdParamSchema)) id: string,
  ) {
    return this.settingsService.deleteBlock(user.id, id);
  }

  @Post('data/reset')
  async resetData(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(resetUserDataSchema)) dto: ResetUserDataDto,
  ) {
    return this.settingsService.resetUserData(user.id, dto);
  }
}
