import { Body, Controller, Get, Param, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../../common/optional-jwt-auth.guard';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe';
import { CastMediaService } from './cast-media.service';
import {
  dlnaCastSchema,
  dlnaControlSchema,
  prepareCastMediaSchema,
  type DlnaCastDto,
  type DlnaControlDto,
  type PrepareCastMediaDto,
} from './dlna.dto';
import { DlnaService } from './dlna.service';

@Controller('cinestream/dlna')
export class DlnaController {
  constructor(
    private readonly dlnaService: DlnaService,
    private readonly castMediaService: CastMediaService,
  ) {}

  @Get('devices')
  @UseGuards(OptionalJwtAuthGuard)
  async listDevices(@Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.dlnaService.discoverDevices();
  }

  @Post('prepare')
  @UseGuards(JwtAuthGuard)
  async prepareMedia(
    @Body(new ZodValidationPipe(prepareCastMediaSchema)) body: PrepareCastMediaDto,
  ) {
    const protocols = this.dlnaService.getDeviceSupportedProtocols(body.deviceId);
    return this.castMediaService.prepareMedia(body, protocols);
  }

  @Post('cast')
  @UseGuards(JwtAuthGuard)
  async cast(@Body(new ZodValidationPipe(dlnaCastSchema)) body: DlnaCastDto) {
    return this.dlnaService.castToDevice(body);
  }

  @Post('control')
  @UseGuards(JwtAuthGuard)
  async control(@Body(new ZodValidationPipe(dlnaControlSchema)) body: DlnaControlDto) {
    return this.dlnaService.controlDevice(body);
  }

  @Get('status/:deviceId')
  @UseGuards(OptionalJwtAuthGuard)
  async getStatus(
    @Param('deviceId') deviceId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return this.dlnaService.getDeviceStatus(deviceId);
  }
}
