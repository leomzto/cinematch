import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Query,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { PrismaService } from '../../prisma/prisma.service';

interface TvPairSession {
  code: string;
  status: 'pending' | 'approved';
  signInToken?: string;
  user?: { id: string; displayName: string; email: string };
  expiresAt: number;
}

const TV_PAIR_TTL_MS = 5 * 60_000;

@Controller('auth/tv-pair')
export class TvPairingController {
  private readonly logger = new Logger(TvPairingController.name);
  private readonly sessions = new Map<string, TvPairSession>();

  constructor(private readonly prisma: PrismaService) {}

  private pruneExpired(): void {
    const now = Date.now();
    for (const [code, session] of this.sessions.entries()) {
      if (session.expiresAt <= now) {
        this.sessions.delete(code);
      }
    }
  }

  private generateCode(): string {
    for (let i = 0; i < 10; i += 1) {
      const code = String(randomInt(100000, 1000000));
      if (!this.sessions.has(code)) return code;
    }
    return String(randomInt(100000, 1000000));
  }

  @Post('start')
  @HttpCode(HttpStatus.OK)
  startPairing() {
    this.pruneExpired();
    const code = this.generateCode();
    const expiresAt = Date.now() + TV_PAIR_TTL_MS;
    this.sessions.set(code, {
      code,
      status: 'pending',
      expiresAt,
    });

    const frontendBase =
      process.env.FRONTEND_URL?.trim().replace(/\/+$/, '') ||
      'https://cinematch-azure.vercel.app';

    return {
      code,
      expiresInSeconds: Math.floor(TV_PAIR_TTL_MS / 1000),
      pairUrl: `${frontendBase}/tv/pair?code=${code}`,
    };
  }

  @Get('status')
  getStatus(@Query('code') rawCode?: string) {
    this.pruneExpired();
    const code = (rawCode ?? '').replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      return { status: 'expired' as const };
    }

    const session = this.sessions.get(code);
    if (!session || session.expiresAt <= Date.now()) {
      this.sessions.delete(code);
      return { status: 'expired' as const };
    }

    if (session.status === 'approved' && session.signInToken) {
      const token = session.signInToken;
      const pairedUser = session.user;
      // Consome o token de uso único imediatamente
      this.sessions.delete(code);
      return {
        status: 'approved' as const,
        signInToken: token,
        user: pairedUser,
      };
    }

    return { status: 'pending' as const };
  }

  @Post('approve')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async approvePairing(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: { code?: string },
  ) {
    this.pruneExpired();
    const code = (body?.code ?? '').replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      throw new BadRequestException('Informe um código de 6 dígitos válido.');
    }

    const session = this.sessions.get(code);
    if (!session || session.expiresAt <= Date.now()) {
      this.sessions.delete(code);
      throw new BadRequestException('Código expirado ou inválido. Gere um novo código na TV.');
    }

    const userId = user?.id;
    if (!userId) {
      throw new BadRequestException('Usuário não autenticado.');
    }

    const dbUser = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { clerkUserId: true, displayName: true, email: true },
    });
    const clerkUserId = dbUser?.clerkUserId;
    const clerkSecret = process.env.CLERK_SECRET_KEY?.trim();

    if (!clerkUserId || !clerkSecret) {
      throw new ServiceUnavailableException(
        'Pareamento de TV indisponível: configuração de autenticação incompleta.',
      );
    }

    try {
      const res = await fetch('https://api.clerk.com/v1/sign_in_tokens', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${clerkSecret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          user_id: clerkUserId,
          expires_in_seconds: 120,
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        this.logger.warn(`Clerk sign_in_tokens falhou: HTTP ${res.status} ${errText}`);
        throw new ServiceUnavailableException('Não foi possível autorizar a TV no momento.');
      }
      const data = (await res.json()) as { token?: string };
      if (!data.token) {
        throw new ServiceUnavailableException('Token de acesso da TV não retornado.');
      }

      session.status = 'approved';
      session.signInToken = data.token;
      session.user = {
        id: userId,
        displayName: dbUser?.displayName || dbUser?.email || 'Usuário Claquet',
        email: dbUser?.email || '',
      };
      this.sessions.set(code, session);

      return { ok: true, code };
    } catch (err) {
      if (err instanceof ServiceUnavailableException || err instanceof BadRequestException) {
        throw err;
      }
      this.logger.warn(`Erro ao aprovar pareamento TV: ${err instanceof Error ? err.message : String(err)}`);
      throw new ServiceUnavailableException('Falha ao conectar a TV. Tente novamente.');
    }
  }
}
