import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Prisma } from '@claquet/database';
import type { ApiErrorResponse } from '@claquet/shared';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly isProduction: boolean) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request & { id?: string }>();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let error = 'Internal Server Error';
    let message: string | string[] = 'Erro interno inesperado.';

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
        error = exception.name;
      } else if (typeof res === 'object' && res !== null) {
        const body = res as Record<string, unknown>;
        message = (body.message as string | string[]) ?? exception.message;
        error = (body.error as string) ?? exception.name;
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        statusCode = HttpStatus.CONFLICT;
        error = 'Conflito';
        message = 'Conflito com registro existente.';
      } else if (exception.code === 'P2025') {
        statusCode = HttpStatus.NOT_FOUND;
        error = 'Não encontrado';
        message = 'Registro não encontrado.';
      } else if (exception.code === 'P2023') {
        statusCode = HttpStatus.BAD_REQUEST;
        error = 'Requisição inválida';
        message = 'Identificador informado é inválido.';
      } else if (exception.code === 'P1001' || exception.code === 'P2024') {
        statusCode = HttpStatus.SERVICE_UNAVAILABLE;
        error = 'Serviço indisponível';
        message = 'Banco de dados temporariamente indisponível. Tente novamente em instantes.';
      } else {
        statusCode = HttpStatus.BAD_REQUEST;
        error = 'Requisição inválida';
        message = 'Os dados informados violam uma regra de integridade.';
      }
    } else if (exception instanceof Error && exception.name === 'MulterError') {
      statusCode = HttpStatus.BAD_REQUEST;
      error = 'Arquivo inválido';
      const rawMsg = exception.message || '';
      if (/file too large/i.test(rawMsg)) {
        message = 'O arquivo enviado excede o tamanho máximo permitido.';
      } else if (/unexpected field/i.test(rawMsg)) {
        message = 'Campo de arquivo inesperado no envio.';
      } else {
        message = 'Falha ao processar o arquivo enviado.';
      }
    } else if (!this.isProduction && exception instanceof Error) {
      message = exception.message;
    }

    const cleanPath = (request.url || '/').split('?')[0];
    if (statusCode >= 500) {
      this.logger.error(
        {
          requestId: request.id,
          path: cleanPath,
          method: request.method,
          statusCode,
        },
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    const payload: ApiErrorResponse = {
      statusCode,
      error,
      message,
      path: cleanPath,
      timestamp: new Date().toISOString(),
      ...(request.id ? { requestId: String(request.id) } : {}),
    };

    response.status(statusCode).json(payload);
  }
}
