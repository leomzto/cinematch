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
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { signTvSessionToken } from '../../common/tv-token.util';
import { PrismaService } from '../../prisma/prisma.service';

interface TvPairRow {
  code: string;
  status: string;
  sign_in_token: string | null;
  user_id: string | null;
  display_name: string | null;
  email: string | null;
  expires_at: Date;
}

const TV_PAIR_TTL_MS = 5 * 60_000;

@Controller('auth/tv-pair')
export class TvPairingController {
  private readonly logger = new Logger(TvPairingController.name);
  private tableReady = false;
  private readonly approveFailures = new Map<string, { count: number; lockedUntil: number }>();

  constructor(private readonly prisma: PrismaService) {}

  private async ensureTable(): Promise<void> {
    if (this.tableReady) return;
    await this.prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS tv_pair_sessions (
        code VARCHAR(6) PRIMARY KEY,
        status VARCHAR(16) NOT NULL DEFAULT 'pending',
        sign_in_token TEXT,
        user_id TEXT,
        display_name TEXT,
        email TEXT,
        expires_at TIMESTAMPTZ NOT NULL
      )
    `);
    this.tableReady = true;
  }

  private async pruneExpired(force = false): Promise<void> {
    await this.ensureTable();
    if (!force && Math.random() > 0.1) return;
    await this.prisma.$executeRawUnsafe(
      `DELETE FROM tv_pair_sessions WHERE expires_at <= NOW()`,
    );
  }

  @Post('start')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async startPairing() {
    await this.pruneExpired(true);
    const expiresAt = new Date(Date.now() + TV_PAIR_TTL_MS);
    let code = String(randomInt(100000, 1000000));

    for (let attempt = 0; attempt < 3; attempt++) {
      const candidate = String(randomInt(100000, 1000000));
      const inserted = await this.prisma.$executeRawUnsafe(
        `INSERT INTO tv_pair_sessions (code, status, expires_at) VALUES ($1, 'pending', $2)
         ON CONFLICT (code) DO NOTHING`,
        candidate,
        expiresAt,
      );
      if (inserted > 0) {
        code = candidate;
        break;
      }
      if (attempt === 2) {
        code = candidate;
        await this.prisma.$executeRawUnsafe(
          `INSERT INTO tv_pair_sessions (code, status, expires_at) VALUES ($1, 'pending', $2)
           ON CONFLICT (code) DO UPDATE SET status = 'pending', sign_in_token = NULL, user_id = NULL, display_name = NULL, email = NULL, expires_at = $2
           WHERE tv_pair_sessions.expires_at <= NOW()`,
          code,
          expiresAt,
        );
      }
    }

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
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async getStatus(@Query('code') rawCode?: string) {
    await this.pruneExpired(false);
    const code = (rawCode ?? '').replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      return { status: 'expired' as const };
    }

    const rows = await this.prisma.$queryRawUnsafe<TvPairRow[]>(
      `SELECT code, status, sign_in_token, user_id, display_name, email, expires_at
       FROM tv_pair_sessions WHERE code = $1 AND expires_at > NOW() LIMIT 1`,
      code,
    );
    const session = rows[0];
    if (!session) {
      return { status: 'expired' as const };
    }

    if (session.status === 'approved' && session.sign_in_token) {
      await this.prisma.$executeRawUnsafe(
        `DELETE FROM tv_pair_sessions WHERE code = $1`,
        code,
      );
      return {
        status: 'approved' as const,
        signInToken: session.sign_in_token,
        tvSessionToken: session.user_id ? signTvSessionToken(session.user_id) : undefined,
        user: {
          id: session.user_id || '',
          displayName: session.display_name || session.email || 'Usuário Claquet',
          email: session.email || '',
        },
      };
    }

    return { status: 'pending' as const };
  }

  @Post('approve')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async approvePairing(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: { code?: string },
  ) {
    const userId = user?.id;
    if (!userId) {
      throw new BadRequestException('Usuário não autenticado.');
    }

    const now = Date.now();
    const failEntry = this.approveFailures.get(userId);
    if (failEntry && failEntry.lockedUntil > now) {
      throw new BadRequestException('Muitas tentativas inválidas. Aguarde 1 minuto.');
    }

    await this.pruneExpired();
    const code = (body?.code ?? '').replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      throw new BadRequestException('Informe um código de 6 dígitos válido.');
    }

    const rows = await this.prisma.$queryRawUnsafe<TvPairRow[]>(
      `SELECT code, status, expires_at FROM tv_pair_sessions WHERE code = $1 AND expires_at > NOW() LIMIT 1`,
      code,
    );
    if (!rows[0]) {
      const nextCount = (failEntry?.count ?? 0) + 1;
      this.approveFailures.set(userId, {
        count: nextCount,
        lockedUntil: nextCount >= 5 ? now + 60_000 : 0,
      });
      throw new BadRequestException('Código expirado ou inválido. Gere um novo código na TV.');
    }
    this.approveFailures.delete(userId);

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
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch('https://api.clerk.com/v1/sign_in_tokens', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${clerkSecret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          user_id: clerkUserId,
          expires_in_seconds: 120,
        }),
      }).finally(() => clearTimeout(timeout));
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        this.logger.warn(`Clerk sign_in_tokens falhou: HTTP ${res.status} ${errText}`);
        throw new ServiceUnavailableException('Não foi possível autorizar a TV no momento.');
      }
      const data = (await res.json()) as { token?: string };
      if (!data.token) {
        throw new ServiceUnavailableException('Token de acesso da TV não retornado.');
      }

      const displayName = dbUser?.displayName || dbUser?.email || 'Usuário Claquet';
      const email = dbUser?.email || '';

      await this.prisma.$executeRawUnsafe(
        `UPDATE tv_pair_sessions
         SET status = 'approved', sign_in_token = $2, user_id = $3, display_name = $4, email = $5
         WHERE code = $1`,
        code,
        data.token,
        userId,
        displayName,
        email,
      );

      return { ok: true, code };
    } catch (err) {
      if (err instanceof ServiceUnavailableException || err instanceof BadRequestException) {
        throw err;
      }
      this.logger.warn(`Erro ao aprovar pareamento TV: ${err instanceof Error ? err.message : String(err)}`);
      throw new ServiceUnavailableException('Falha ao conectar a TV. Tente novamente.');
    }
  }

  @Post('password-login')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async passwordLogin(@Body() body: { identifier?: string; password?: string }) {
    const identifier = (body?.identifier ?? '').trim();
    const password = body?.password ?? '';
    if (!identifier || !password) {
      throw new BadRequestException('Informe usuário/e-mail e senha.');
    }

    const clerkSecret = process.env.CLERK_SECRET_KEY?.trim();
    if (!clerkSecret) {
      throw new ServiceUnavailableException('Autenticação indisponível no momento.');
    }

    const dbUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: identifier, mode: 'insensitive' } },
          { email: { equals: identifier, mode: 'insensitive' } },
        ],
      },
      select: {
        id: true,
        email: true,
        displayName: true,
        avatarUrl: true,
        clerkUserId: true,
      },
    });

    if (!dbUser?.clerkUserId) {
      throw new UnauthorizedException('Usuário ou senha inválidos.');
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const clerkRes = await fetch(
        `https://api.clerk.com/v1/users/${encodeURIComponent(dbUser.clerkUserId)}/verify_password`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${clerkSecret}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ password }),
        },
      ).finally(() => clearTimeout(timeout));
      if (!clerkRes.ok) {
        throw new UnauthorizedException('Usuário ou senha inválidos.');
      }
      const data = (await clerkRes.json()) as { verified?: boolean };
      if (!data.verified) {
        throw new UnauthorizedException('Usuário ou senha inválidos.');
      }
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      this.logger.warn(`Erro ao verificar senha na Clerk: ${err instanceof Error ? err.message : String(err)}`);
      throw new ServiceUnavailableException('Não foi possível validar suas credenciais agora.');
    }

    return {
      tvSessionToken: signTvSessionToken(dbUser.id),
      user: {
        id: dbUser.id,
        displayName: dbUser.displayName || dbUser.email || 'Usuário Claquet',
        email: dbUser.email || '',
        avatarUrl: dbUser.avatarUrl ?? null,
      },
    };
  }
}
