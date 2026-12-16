import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { ClerkWebhookService } from './clerk-webhook.service';

type RawBodyRequest = Request & { rawBody?: Buffer };

@Controller('webhooks')
export class ClerkWebhookController {
  constructor(private readonly webhookService: ClerkWebhookService) {}

  @Post('clerk')
  @HttpCode(HttpStatus.OK)
  async handleClerkWebhook(
    @Req() req: RawBodyRequest,
    @Headers('svix-id') svixId?: string,
    @Headers('svix-timestamp') svixTimestamp?: string,
    @Headers('svix-signature') svixSignature?: string,
  ) {
    const rawPayload =
      req.rawBody ??
      (typeof req.body === 'string'
        ? req.body
        : req.body && Object.keys(req.body as object).length > 0
          ? JSON.stringify(req.body)
          : '');

    if (!rawPayload) {
      throw new BadRequestException('Corpo do webhook ausente.');
    }

    return this.webhookService.processWebhook(rawPayload, {
      'svix-id': svixId,
      'svix-timestamp': svixTimestamp,
      'svix-signature': svixSignature,
    });
  }
}
