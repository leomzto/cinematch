import { Body, Controller, Get, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { OptionalJwtAuthGuard } from '../../../common/optional-jwt-auth.guard';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe';
import {
  dlnaCastSchema,
  dlnaControlSchema,
  type DlnaCastDto,
  type DlnaControlDto,
} from './dlna.dto';
import { DlnaService } from './dlna.service';

@Controller('cinestream/dlna')
export class DlnaController {
  constructor(private readonly dlnaService: DlnaService) {}

  @Get('devices')
  @UseGuards(OptionalJwtAuthGuard)
  async listDevices(@Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.dlnaService.discoverDevices();
  }

  @Post('cast')
  @UseGuards(OptionalJwtAuthGuard)
  async cast(
    @Body(new ZodValidationPipe(dlnaCastSchema)) body: DlnaCastDto,
  ) {
    return this.dlnaService.castToDevice(body);
  }

  @Post('control')
  @UseGuards(OptionalJwtAuthGuard)
  async control(
    @Body(new ZodValidationPipe(dlnaControlSchema)) body: DlnaControlDto,
  ) {
    return this.dlnaService.controlDevice(body);
  }
}
