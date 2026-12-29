import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Optional,
  Post,
  Query,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';

const approvePairingSchema = z.object({
  code: z.string().trim().min(1).max(16),
});

const passwordLoginSchema = z.object({
  identifier: z.string().trim().min(1).max(200),
  password: z.string().min(1).max(500),
});

const tvRemoteCommandSchema = z.object({
  action: z.enum(['PLAY_TITLE', 'PLAY_PAUSE', 'SEEK_DELTA', 'TOGGLE_SUBTITLES', 'NEXT_EPISODE']),
  contentId: z.coerce.number().int().positive().optional(),
  mediaType: z.enum(['MOVIE', 'SERIES']).optional(),
  seasonNumber: z.coerce.number().int().min(0).max(500).optional(),
  episodeNumber: z.coerce.number().int().min(0).max(5000).optional(),
  positionSeconds: z.coerce.number().min(0).max(86400).optional(),
  deltaSeconds: z.coerce.number().min(-3600).max(3600).optional(),
});

type TvRemoteCommand = z.infer<typeof tvRemoteCommandSchema> & {
  id: string;
  createdAt: string;
};
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { signTvSessionToken } from '../../common/tv-token.util';
import { RedisService } from '../../common/redis.service';
import { PrismaService } from '../../prisma/prisma.service';

const TV_PAIR_TTL_MS = 5 * 60_000;
const TV_REMOTE_TTL_SEC = 30;
const TV_REMOTE_MAX_COMMANDS = 10;

@Controller('auth')
export class TvPairingController {
  private readonly logger = new Logger(TvPairingController.name);
  private readonly approveFailures = new Map<string, { count: number; lockedUntil: number }>();
  private readonly deviceSecrets = new Map<string, { secretHash: string; expiresAt: number }>();
  private readonly remoteFallback = new Map<string, { commands: TvRemoteCommand[]; expiresAt: number }>();

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private async pruneExpired(force = false): Promise<void> {
    const nowMs = Date.now();
    for (const [k, entry] of this.deviceSecrets.entries()) {
      if (entry.expiresAt <= nowMs) this.deviceSecrets.delete(k);
    }
    for (const [k, entry] of this.approveFailures.entries()) {
      if (entry.lockedUntil > 0 && entry.lockedUntil <= nowMs) this.approveFailures.delete(k);
    }
    if (this.deviceSecrets.size > 2000) this.deviceSecrets.clear();
    if (this.approveFailures.size > 2000) this.approveFailures.clear();

    if (!force && Math.random() > 0.1) return;
    await this.prisma.tvPairSession.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    });
  }

  private parseStoredSignInToken(raw: string | null | undefined): {
    secretHash: string | null;
    signInToken: string | null;
  } {
    if (!raw) return { secretHash: null, signInToken: null };
    if (raw.startsWith('secret:')) {
      return { secretHash: raw.slice('secret:'.length) || null, signInToken: null };
    }
    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as { h?: unknown; t?: unknown };
        if (typeof parsed.h === 'string' && typeof parsed.t === 'string') {
          return { secretHash: parsed.h, signInToken: parsed.t };
        }
      } catch {
        // Fallback to raw signInToken
      }
    }
    return { secretHash: null, signInToken: raw };
  }

  @Post('tv-pair/start')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async startPairing() {
    await this.pruneExpired(true);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + TV_PAIR_TTL_MS);
    const deviceSecret = randomBytes(24).toString('hex');
    const secretHash = createHash('sha256').update(deviceSecret).digest('hex');
    const initialTokenPayload = `secret:${secretHash}`;
    let code: string | null = null;

    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate = String(randomInt(100000, 1000000));
      const existing = await this.prisma.tvPairSession.findUnique({
        where: { code: candidate },
        select: { expiresAt: true },
      });
      if (!existing) {
        await this.prisma.tvPairSession.create({
          data: {
            code: candidate,
            status: 'pending',
            signInToken: initialTokenPayload,
            expiresAt,
          },
        });
        code = candidate;
        break;
      }
      if (existing.expiresAt <= now) {
        await this.prisma.tvPairSession.update({
          where: { code: candidate },
          data: {
            status: 'pending',
            signInToken: initialTokenPayload,
            userId: null,
            displayName: null,
            email: null,
            expiresAt,
          },
        });
        code = candidate;
        break;
      }
    }

    if (!code) {
      throw new ServiceUnavailableException(
        'Não foi possível gerar código de pareamento agora. Tente novamente.',
      );
    }

    const secretEntry = { secretHash, expiresAt: expiresAt.getTime() };
    this.deviceSecrets.set(code, secretEntry);
    await this.redis?.setJson(
      `tvpair:secret:${code}`,
      secretEntry,
      Math.ceil(TV_PAIR_TTL_MS / 1000),
    );

    const frontendBase =
      process.env.FRONTEND_URL?.trim().replace(/\/+$/, '') ||
      'https://cinematch-azure.vercel.app';

    return {
      code,
      deviceSecret,
      expiresInSeconds: Math.floor(TV_PAIR_TTL_MS / 1000),
      pairUrl: `${frontendBase}/tv/pair?code=${code}`,
    };
  }

  @Get('tv-pair/status')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async getStatus(
    @Query('code') rawCode?: string,
    @Query('deviceSecret') rawDeviceSecret?: string,
    @Headers('x-device-secret') headerDeviceSecret?: string,
  ) {
    await this.pruneExpired(false);
    const code = (rawCode ?? '').replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      return { status: 'expired' as const };
    }

    const providedSecret = (headerDeviceSecret ?? rawDeviceSecret ?? '').trim();
    if (!providedSecret) {
      throw new UnauthorizedException('deviceSecret ausente.');
    }

    const session = await this.prisma.tvPairSession.findFirst({
      where: { code, expiresAt: { gt: new Date() } },
    });
    if (!session) {
      return { status: 'expired' as const };
    }

    const secretKey = `tvpair:secret:${code}`;
    const parsedToken = this.parseStoredSignInToken(session.signInToken);
    let expectedSecretHash = parsedToken.secretHash;

    if (!expectedSecretHash) {
      const storedSecret =
        (await this.redis?.getJson<{ secretHash: string; expiresAt: number }>(secretKey)) ??
        this.deviceSecrets.get(code);
      if (!storedSecret || storedSecret.expiresAt <= Date.now()) {
        this.deviceSecrets.delete(code);
        return { status: 'expired' as const };
      }
      expectedSecretHash = storedSecret.secretHash;
    }

    const providedHash = createHash('sha256').update(providedSecret).digest('hex');
    const expectedBuf = Buffer.from(expectedSecretHash, 'hex');
    const providedBuf = Buffer.from(providedHash, 'hex');
    if (
      expectedBuf.length !== providedBuf.length ||
      !timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new UnauthorizedException('deviceSecret inválido.');
    }

    if (session.status === 'approved' && parsedToken.signInToken) {
      const deleted = await this.prisma.tvPairSession.deleteMany({
        where: { code, status: 'approved' },
      });
      this.deviceSecrets.delete(code);
      await this.redis?.del(secretKey);
      if (deleted.count !== 1) {
        return { status: 'expired' as const };
      }
      return {
        status: 'approved' as const,
        signInToken: parsedToken.signInToken,
        tvSessionToken: session.userId ? signTvSessionToken(session.userId) : undefined,
        user: {
          id: session.userId || '',
          displayName: session.displayName || session.email || 'Usuário Claquet',
          email: session.email || '',
        },
      };
    }

    return { status: 'pending' as const };
  }

  @Post('tv-pair/approve')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async approvePairing(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(approvePairingSchema)) body: { code: string },
  ) {
    const userId = user?.id;
    if (!userId) {
      throw new BadRequestException('Usuário não autenticado.');
    }

    const now = Date.now();
    const failKey = `tvpair:fail:${userId}`;
    const failEntry =
      (await this.redis?.getJson<{ count: number; lockedUntil: number }>(failKey)) ??
      this.approveFailures.get(userId);
    if (failEntry && failEntry.lockedUntil > now) {
      throw new BadRequestException('Muitas tentativas inválidas. Aguarde 1 minuto.');
    }

    await this.pruneExpired();
    const code = (body?.code ?? '').replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      throw new BadRequestException('Informe um código de 6 dígitos válido.');
    }

    const existingSession = await this.prisma.tvPairSession.findFirst({
      where: { code, status: 'pending', expiresAt: { gt: new Date() } },
      select: { code: true, signInToken: true },
    });
    if (!existingSession) {
      const nextCount = (failEntry?.count ?? 0) + 1;
      const nextFail = {
        count: nextCount,
        lockedUntil: nextCount >= 5 ? now + 60_000 : 0,
      };
      this.approveFailures.set(userId, nextFail);
      await this.redis?.setJson(failKey, nextFail, 60);
      throw new BadRequestException('Código expirado ou inválido. Gere um novo código na TV.');
    }
    this.approveFailures.delete(userId);
    await this.redis?.del(failKey);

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

      const existingParsed = this.parseStoredSignInToken(existingSession.signInToken);
      let preservedSecretHash = existingParsed.secretHash;
      if (!preservedSecretHash) {
        const fallbackSecret =
          (await this.redis?.getJson<{ secretHash: string; expiresAt: number }>(
            `tvpair:secret:${code}`,
          )) ?? this.deviceSecrets.get(code);
        preservedSecretHash = fallbackSecret?.secretHash ?? null;
      }

      const storedSignInToken = preservedSecretHash
        ? JSON.stringify({ h: preservedSecretHash, t: data.token })
        : data.token;

      const updated = await this.prisma.tvPairSession.updateMany({
        where: { code, status: 'pending', expiresAt: { gt: new Date() } },
        data: {
          status: 'approved',
          signInToken: storedSignInToken,
          userId,
          displayName,
          email,
        },
      });
      if (updated.count === 0) {
        throw new BadRequestException('Código expirado ou já utilizado. Gere um novo código na TV.');
      }

      return { ok: true, code };
    } catch (err) {
      if (err instanceof ServiceUnavailableException || err instanceof BadRequestException) {
        throw err;
      }
      this.logger.warn(`Erro ao aprovar pareamento TV: ${err instanceof Error ? err.message : String(err)}`);
      throw new ServiceUnavailableException('Falha ao conectar a TV. Tente novamente.');
    }
  }

  @Post('tv-pair/password-login')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async passwordLogin(
    @Body(new ZodValidationPipe(passwordLoginSchema)) body: { identifier: string; password: string },
  ) {
    const identifier = (body?.identifier ?? '').trim();
    const password = body?.password ?? '';
    if (!identifier || !password) {
      throw new BadRequestException('Informe usuário/e-mail e senha.');
    }

    const clerkSecret = process.env.CLERK_SECRET_KEY?.trim();
    if (!clerkSecret) {
      throw new ServiceUnavailableException('Autenticação indisponível no momento.');
    }

    const lockKey = `tv:pwlock:${identifier.toLowerCase()}`;
    const currentLockRaw = await this.redis?.get(lockKey);
    const currentFailures = currentLockRaw ? Number(currentLockRaw) : 0;
    if (Number.isFinite(currentFailures) && currentFailures >= 5) {
      throw new UnauthorizedException(
        'Muitas tentativas inválidas. Aguarde 15 minutos antes de tentar novamente.',
      );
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
      await this.redis?.set(lockKey, String(currentFailures + 1), 15 * 60);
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
        await this.redis?.set(lockKey, String(currentFailures + 1), 15 * 60);
        throw new UnauthorizedException('Usuário ou senha inválidos.');
      }
      const data = (await clerkRes.json()) as { verified?: boolean };
      if (!data.verified) {
        await this.redis?.set(lockKey, String(currentFailures + 1), 15 * 60);
        throw new UnauthorizedException('Usuário ou senha inválidos.');
      }
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      this.logger.warn(`Erro ao verificar senha na Clerk: ${err instanceof Error ? err.message : String(err)}`);
      throw new ServiceUnavailableException('Não foi possível validar suas credenciais agora.');
    }

    await this.redis?.del(lockKey);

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

  @Post('tv-remote/command')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async sendRemoteCommand(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(tvRemoteCommandSchema)) body: z.infer<typeof tvRemoteCommandSchema>,
  ) {
    const userId = user?.id;
    if (!userId) {
      throw new BadRequestException('Usuário não autenticado.');
    }

    const key = `tv:remote:${userId}`;
    const command: TvRemoteCommand = {
      ...body,
      id: randomBytes(8).toString('hex'),
      createdAt: new Date().toISOString(),
    };

    const existing = this.redis
      ? await this.redis.getJson<TvRemoteCommand[]>(key)
      : (() => {
          const entry = this.remoteFallback.get(key);
          if (!entry || entry.expiresAt <= Date.now()) return null;
          return entry.commands;
        })();

    const next = [...(Array.isArray(existing) ? existing : []), command].slice(
      -TV_REMOTE_MAX_COMMANDS,
    );

    if (this.redis) {
      await this.redis.setJson(key, next, TV_REMOTE_TTL_SEC);
    } else {
      this.remoteFallback.set(key, {
        commands: next,
        expiresAt: Date.now() + TV_REMOTE_TTL_SEC * 1000,
      });
    }

    return { ok: true, queued: next.length, command };
  }

  @Get('tv-remote/poll')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  async pollRemoteCommands(@CurrentUser() user: AuthenticatedUser) {
    const userId = user?.id;
    if (!userId) {
      throw new BadRequestException('Usuário não autenticado.');
    }

    const key = `tv:remote:${userId}`;
    let commands: TvRemoteCommand[] = [];

    if (this.redis) {
      const stored = await this.redis.getJson<TvRemoteCommand[]>(key);
      if (Array.isArray(stored) && stored.length > 0) {
        commands = stored;
        await this.redis.del(key);
      }
    } else {
      const entry = this.remoteFallback.get(key);
      if (entry && entry.expiresAt > Date.now() && entry.commands.length > 0) {
        commands = entry.commands;
      }
      this.remoteFallback.delete(key);
    }

    return { commands };
  }
}
