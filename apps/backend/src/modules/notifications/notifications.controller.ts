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
  contentIdParamSchema,
  deviceTokenParamSchema,
  listNotificationsQuerySchema,
  notificationIdParamSchema,
  registerPushDeviceSchema,
  type ListNotificationsQueryDto,
  type RegisterPushDeviceDto,
} from './notifications.dto';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listNotificationsQuerySchema)) query: ListNotificationsQueryDto,
  ) {
    return this.notificationsService.listNotifications(user.id, query);
  }

  @Get('unread-count')
  async unreadCount(@CurrentUser() user: AuthenticatedUser) {
    return this.notificationsService.getUnreadCount(user.id);
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  async readAll(@CurrentUser() user: AuthenticatedUser) {
    return this.notificationsService.markAllRead(user.id);
  }

  @Get('release-alerts')
  async listReleaseAlerts(@CurrentUser() user: AuthenticatedUser) {
    return this.notificationsService.listReleaseAlerts(user.id);
  }

  @Post('release-alerts/:contentId')
  @HttpCode(HttpStatus.OK)
  async createReleaseAlert(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
  ) {
    return this.notificationsService.createReleaseAlert(user.id, contentId);
  }

  @Delete('release-alerts/:contentId')
  async deleteReleaseAlert(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
  ) {
    return this.notificationsService.deleteReleaseAlert(user.id, contentId);
  }

  @Post('evaluate')
  @HttpCode(HttpStatus.OK)
  async evaluate(@CurrentUser() user: AuthenticatedUser) {
    return this.notificationsService.evaluateNotifications(user.id);
  }

  @Post('devices')
  async registerDevice(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(registerPushDeviceSchema)) dto: RegisterPushDeviceDto,
  ) {
    return this.notificationsService.registerPushDevice(user.id, dto);
  }

  @Delete('devices/:token')
  async revokeDevice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('token', new ZodValidationPipe(deviceTokenParamSchema)) token: string,
  ) {
    return this.notificationsService.revokePushDevice(user.id, token);
  }

  @Patch(':id/read')
  async markRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(notificationIdParamSchema)) id: string,
  ) {
    return this.notificationsService.markRead(user.id, id);
  }

  @Delete(':id')
  async deleteNotification(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(notificationIdParamSchema)) id: string,
  ) {
    return this.notificationsService.deleteNotification(user.id, id);
  }
}
