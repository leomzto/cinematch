import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { MailService } from './mail.service';

const TOKEN_PATTERN = /^[A-Za-z0-9._-]{8,256}$/;

export interface UnsubscribeResponse {
  success: boolean;
  alreadyUnsubscribed: boolean;
  message: string;
}

/**
 * Endpoints públicos de gerenciamento de e-mails transacionais.
 * Nota: JwtAuthGuard é opt-in no CineMatch, portanto esta rota sem guard é pública para links de descadastro.
 */
@Controller('mail')
export class MailController {
  constructor(private readonly mailService: MailService) {}

  @Get('unsubscribe')
  async unsubscribe(@Query('token') token?: string): Promise<UnsubscribeResponse> {
    const normalizedToken = typeof token === 'string' ? token.trim() : '';
    if (!normalizedToken || !TOKEN_PATTERN.test(normalizedToken)) {
      throw new BadRequestException('Token de descadastro ausente ou inválido.');
    }

    const result = await this.mailService.unsubscribeByToken(normalizedToken);

    return {
      success: result.success,
      alreadyUnsubscribed: result.alreadyUnsubscribed,
      message: result.alreadyUnsubscribed
        ? 'Você já havia cancelado o recebimento de notificações por e-mail.'
        : 'Inscrição em notificações por e-mail cancelada com sucesso.',
    };
  }
}
