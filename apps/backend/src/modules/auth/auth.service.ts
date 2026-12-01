import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type CoopRoundEndReason,
  NotificationCategory,
  Prisma,
} from '@cinematch/database';
import type { AuthResponseDto, UserProfileDto } from '@cinematch/shared';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { parseDurationToMs } from '../../common/content-helpers';
import type { AppEnv } from '../../config/env.schema';
import { PrismaService } from '../../prisma/prisma.service';
import { CoopGateway } from '../coop/coop.gateway';
import type {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  LogoutDto,
  RefreshDto,
  RegisterDto,
  ResetPasswordDto,
  UpdateProfileDto,
} from './auth.dto';

const BCRYPT_COST = 10;
// Precomputed valid bcrypt hash (cost 10) for constant-time verification when user doesn't exist
const DUMMY_BCRYPT_HASH =
  '$2b$10$CwTycUXWue0Thq9StjUM0uJ8uW0Q3Y6xW9aKzJ1H6s/1vQ2c7K2K2';

const ALL_NOTIFICATION_CATEGORIES: NotificationCategory[] = [
  NotificationCategory.NEW_EPISODE,
  NotificationCategory.NEW_SEASON,
  NotificationCategory.RECOMMENDATION,
  NotificationCategory.UPCOMING_RELEASE,
  NotificationCategory.COOP,
  NotificationCategory.SYSTEM,
];

interface LockedRoomRow {
  id: string;
  code: string;
  ownerId: string | null;
  status: 'OPEN' | 'CLOSED';
}

interface DeleteMeCoopNotification {
  roomCode: string;
  participantLeftId: string | null;
  newOwnerId: string | null;
  roomClosed: boolean;
  endedRound: { roundId: string; endReason: CoopRoundEndReason; matchCount: number } | null;
}

interface LockedRoundRow {
  id: string;
  roomId: string;
  participantCount: number;
  requiredVotes: number;
  targetMatches: number;
  matchCount: number;
}

const LEGACY_AVATAR_PATHS = new Set([
  '/avatars/clapperboard.svg',
  '/avatars/popcorn-king.svg',
  '/avatars/film-reel.svg',
  '/avatars/projector-beam.svg',
  '/avatars/neon-director.svg',
  '/avatars/scifi-visor.svg',
  '/avatars/noir-detective.svg',
  '/avatars/space-astronaut.svg',
  '/avatars/retro-vhs.svg',
  '/avatars/cinema-glasses-3d.svg',
  '/avatars/golden-ticket.svg',
  '/avatars/anime-star.svg',
]);

const DEFAULT_LEGACY_AVATAR_FALLBACK = '/avatars/notionists-noir.svg';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppEnv, true>,
    @Optional() @Inject(CoopGateway) private readonly coopGateway?: CoopGateway,
  ) {}

  private sha256(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  }

  private normalizeAvatarUrl(avatarUrl?: string | null): string | null {
    if (!avatarUrl) return null;
    return LEGACY_AVATAR_PATHS.has(avatarUrl) ? DEFAULT_LEGACY_AVATAR_FALLBACK : avatarUrl;
  }

  private toUserProfileDto(user: {
    id: string;
    email: string;
    username: string;
    displayName: string | null;
    avatarUrl?: string | null;
    coverUrl?: string | null;
    coverPositionX?: number | null;
    coverPositionY?: number | null;
    timeZone: string;
    createdAt: Date;
  }): UserProfileDto {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: this.normalizeAvatarUrl(user.avatarUrl),
      coverUrl: user.coverUrl ?? null,
      coverPositionX: user.coverPositionX ?? 50,
      coverPositionY: user.coverPositionY ?? 50,
      timeZone: user.timeZone,
      createdAt: user.createdAt.toISOString(),
    };
  }

  private issueAccessToken(userId: string, email: string): string {
    const secret = this.config.get('JWT_ACCESS_SECRET', { infer: true });
    const expiresIn = this.config.get('JWT_ACCESS_EXPIRES_IN', {
      infer: true,
    }) as jwt.SignOptions['expiresIn'];
    return jwt.sign(
      { sub: userId, email, type: 'access', jti: randomUUID() },
      secret,
      { expiresIn, algorithm: 'HS256' },
    );
  }

  private issueRefreshToken(userId: string): { rawToken: string; tokenHash: string; expiresAt: Date } {
    const secret = this.config.get('JWT_REFRESH_SECRET', { infer: true });
    const expiresInStr = this.config.get('JWT_REFRESH_EXPIRES_IN', { infer: true });
    const rawToken = jwt.sign(
      { sub: userId, type: 'refresh', jti: randomUUID() },
      secret,
      { expiresIn: expiresInStr as jwt.SignOptions['expiresIn'], algorithm: 'HS256' },
    );
    const expiresAt = new Date(Date.now() + parseDurationToMs(expiresInStr));
    return {
      rawToken,
      tokenHash: this.sha256(rawToken),
      expiresAt,
    };
  }

  async register(dto: RegisterDto, userAgent?: string): Promise<AuthResponseDto> {
    const [existingEmail, existingUsername] = await Promise.all([
      this.prisma.user.findUnique({
        where: { email: dto.email },
        select: { id: true },
      }),
      this.prisma.user.findFirst({
        where: { username: { equals: dto.username, mode: 'insensitive' } },
        select: { id: true },
      }),
    ]);
    if (existingEmail) {
      throw new ConflictException('E-mail já cadastrado.');
    }
    if (existingUsername) {
      throw new ConflictException('Este @username já está em uso.');
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_COST);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: dto.email,
            username: dto.username,
            passwordHash,
            displayName: dto.displayName ?? null,
            timeZone: dto.timeZone,
          },
          select: {
            id: true,
            email: true,
            username: true,
            displayName: true,
            avatarUrl: true,
            coverUrl: true,
            coverPositionX: true,
            coverPositionY: true,
            timeZone: true,
            createdAt: true,
          },
        });

        await tx.userSettings.create({
          data: {
            userId: user.id,
          },
        });

        await tx.tasteProfile.create({
          data: {
            userId: user.id,
            kind: 'GENERAL',
            name: 'Perfil Geral',
            isActive: true,
          },
        });

        await tx.notificationPreference.createMany({
          data: ALL_NOTIFICATION_CATEGORIES.map((category) => ({
            userId: user.id,
            category,
            enabled: false,
            frequency: 'INSTANT',
          })),
        });

        const accessToken = this.issueAccessToken(user.id, user.email);
        const refresh = this.issueRefreshToken(user.id);

        await tx.refreshToken.create({
          data: {
            userId: user.id,
            tokenHash: refresh.tokenHash,
            userAgent: userAgent ?? null,
            expiresAt: refresh.expiresAt,
          },
        });

        return {
          accessToken,
          refreshToken: refresh.rawToken,
          user: this.toUserProfileDto(user),
        };
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const target = Array.isArray(err.meta?.target) ? err.meta.target.join(',') : String(err.meta?.target ?? '');
        if (target.toLowerCase().includes('username')) {
          throw new ConflictException('Este @username já está em uso.');
        }
        throw new ConflictException('E-mail já cadastrado.');
      }
      throw err;
    }
  }

  async login(dto: LoginDto, userAgent?: string): Promise<AuthResponseDto> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: {
        id: true,
        email: true,
        username: true,
        passwordHash: true,
        displayName: true,
        avatarUrl: true,
        coverUrl: true,
        coverPositionX: true,
        coverPositionY: true,
        timeZone: true,
        createdAt: true,
      },
    });

    const hashToCompare = user?.passwordHash ?? DUMMY_BCRYPT_HASH;
    const isPasswordValid = await bcrypt.compare(dto.password, hashToCompare);

    if (!user || !user.passwordHash || !isPasswordValid) {
      throw new UnauthorizedException('Credenciais inválidas.');
    }

    const accessToken = this.issueAccessToken(user.id, user.email);
    const refresh = this.issueRefreshToken(user.id);

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: refresh.tokenHash,
        userAgent: userAgent ?? null,
        expiresAt: refresh.expiresAt,
      },
    });

    return {
      accessToken,
      refreshToken: refresh.rawToken,
      user: this.toUserProfileDto(user),
    };
  }

  async refresh(dto: RefreshDto, userAgent?: string): Promise<AuthResponseDto> {
    const refreshSecret = this.config.get('JWT_REFRESH_SECRET', { infer: true });
    let decodedSub: string;
    try {
      const payload = jwt.verify(dto.refreshToken, refreshSecret, {
        algorithms: ['HS256'],
      }) as {
        sub?: string;
        type?: string;
      };
      if (payload.type !== 'refresh' || typeof payload.sub !== 'string' || !payload.sub) {
        throw new UnauthorizedException('Refresh token inválido.');
      }
      decodedSub = payload.sub;
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      throw new UnauthorizedException('Refresh token inválido ou expirado.');
    }

    const tokenHash = this.sha256(dto.refreshToken);

    const result = await this.prisma.$transaction(async (tx) => {
      const revoked = await tx.$queryRaw<Array<{ id: string; userId: string }>>`
        UPDATE "RefreshToken"
        SET "revokedAt" = now()
        WHERE "tokenHash" = ${tokenHash}
          AND "revokedAt" IS NULL
          AND "expiresAt" > now()
        RETURNING "id"::text AS "id", "userId"::text AS "userId"
      `;

      if (revoked.length === 0) {
        // Detect potential replay of an already-revoked token and revoke active family
        const existingToken = await tx.refreshToken.findUnique({
          where: { tokenHash },
          select: { userId: true, revokedAt: true, expiresAt: true },
        });
        if (existingToken && existingToken.revokedAt && existingToken.expiresAt > new Date()) {
          await tx.refreshToken.updateMany({
            where: { userId: existingToken.userId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
        return null;
      }

      const userId = revoked[0].userId;
      if (userId !== decodedSub) {
        return null;
      }

      const user = await tx.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          username: true,
          displayName: true,
          avatarUrl: true,
          coverUrl: true,
          coverPositionX: true,
          coverPositionY: true,
          timeZone: true,
          createdAt: true,
        },
      });
      if (!user) {
        return null;
      }

      const accessToken = this.issueAccessToken(user.id, user.email);
      const nextRefresh = this.issueRefreshToken(user.id);

      await tx.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: nextRefresh.tokenHash,
          userAgent: userAgent ?? null,
          expiresAt: nextRefresh.expiresAt,
        },
      });

      return {
        accessToken,
        refreshToken: nextRefresh.rawToken,
        user: this.toUserProfileDto(user),
      };
    });

    if (!result) {
      throw new UnauthorizedException('Refresh token inválido, expirado ou reutilizado.');
    }

    return result;
  }

  async logout(dto: LogoutDto): Promise<{ ok: true }> {
    const tokenHash = this.sha256(dto.refreshToken);
    await this.prisma.refreshToken.updateMany({
      where: {
        tokenHash,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
    return { ok: true };
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<{ ok: true; message: string }> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true },
    });

    if (user) {
      const rawToken = randomBytes(32).toString('hex');
      const tokenHash = this.sha256(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 60_000);

      await this.prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });

      await this.dispatchPasswordResetEmail(dto.email, rawToken);
    }

    return {
      ok: true,
      message:
        'Se o e-mail estiver cadastrado, enviaremos instruções para redefinir sua senha.',
    };
  }

  private async dispatchPasswordResetEmail(email: string, rawToken: string): Promise<void> {
    const appUrl =
      this.config.get('APP_URL', { infer: true }) ??
      this.config.get('CORS_ORIGIN', { infer: true }).split(',')[0]?.trim() ??
      'http://localhost:3000';
    const resetUrl = `${appUrl.replace(/\/+$/, '')}/redefinir-senha?token=${encodeURIComponent(rawToken)}`;
    const webhookUrl = this.config.get('PASSWORD_RESET_WEBHOOK_URL', { infer: true });

    if (webhookUrl) {
      try {
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: email,
            subject: 'CineMatch — Redefinição de senha',
            resetUrl,
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) {
          this.logger.warn(`Webhook de recuperação retornou status ${res.status}.`);
        }
        return;
      } catch (err) {
        this.logger.warn(
          `Falha ao enviar e-mail de recuperação via webhook: ${err instanceof Error ? err.message : String(err)}`,
        );
        return;
      }
    }

    const nodeEnv = this.config.get('NODE_ENV', { infer: true });
    if (nodeEnv === 'development') {
      this.logger.log(`[DEV] Link de recuperação para ${email}: ${resetUrl}`);
    } else if (nodeEnv === 'production') {
      this.logger.warn(
        'PASSWORD_RESET_WEBHOOK_URL não configurada; fluxo de recuperação de e-mail externo indisponível.',
      );
    }
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ ok: true }> {
    const tokenHash = this.sha256(dto.token);
    const passwordHash = await bcrypt.hash(dto.newPassword, BCRYPT_COST);

    const updatedUserId = await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.$queryRaw<Array<{ userId: string }>>`
        UPDATE "PasswordResetToken"
        SET "usedAt" = now()
        WHERE "tokenHash" = ${tokenHash}
          AND "usedAt" IS NULL
          AND "expiresAt" > now()
        RETURNING "userId"::text AS "userId"
      `;

      if (consumed.length === 0) {
        return null;
      }

      const userId = consumed[0].userId;

      await tx.user.update({
        where: { id: userId },
        data: { passwordHash },
      });

      await tx.refreshToken.updateMany({
        where: {
          userId,
          revokedAt: null,
        },
        data: {
          revokedAt: new Date(),
        },
      });

      return userId;
    });

    if (!updatedUserId) {
      throw new BadRequestException('Token de redefinição inválido, já utilizado ou expirado.');
    }

    return { ok: true };
  }

  async changePassword(userId: string, dto: ChangePasswordDto): Promise<{ ok: true }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, passwordHash: true },
    });

    if (!user) {
      throw new NotFoundException('Usuário não encontrado.');
    }

    if (!user.passwordHash) {
      throw new BadRequestException('Esta conta não possui senha local configurada.');
    }

    const isCurrentValid = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!isCurrentValid) {
      throw new BadRequestException('Senha atual incorreta.');
    }

    if (dto.newPassword !== dto.confirmPassword) {
      throw new BadRequestException('A confirmação da nova senha não confere.');
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, BCRYPT_COST);
    const currentRefreshTokenHash = dto.refreshToken ? this.sha256(dto.refreshToken) : null;
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash },
      });

      await tx.refreshToken.updateMany({
        where: {
          userId,
          revokedAt: null,
          ...(currentRefreshTokenHash ? { tokenHash: { not: currentRefreshTokenHash } } : {}),
        },
        data: {
          revokedAt: now,
        },
      });
    });

    return { ok: true };
  }

  async checkUsernameAvailability(username: string, currentUserId?: string) {
    const normalized = username.replace(/^@+/, '').trim().toLowerCase();
    const existing = await this.prisma.user.findFirst({
      where: { username: { equals: normalized, mode: 'insensitive' } },
      select: { id: true },
    });
    return {
      username: normalized,
      available: !existing || existing.id === currentUserId,
      own: Boolean(existing && existing.id === currentUserId),
    };
  }

  async getFavoriteCovers(userId: string) {
    const favorites = await this.prisma.userContent.findMany({
      where: { userId, isFavorite: true },
      orderBy: [{ favoriteAddedAt: 'desc' }, { updatedAt: 'desc' }],
      take: 100,
      include: {
        content: {
          select: {
            id: true,
            type: true,
            originalTitle: true,
            releaseYear: true,
            backdropPath: true,
            posterPath: true,
            translations: {
              where: { language: 'pt-BR' },
              select: { title: true },
              take: 1,
            },
          },
        },
      },
    });

    const items = favorites
      .filter((row) => Boolean(row.content.backdropPath || row.content.posterPath))
      .map((row) => {
        const title = row.content.translations[0]?.title || row.content.originalTitle;
        const backdropPath = row.content.backdropPath ?? null;
        const posterPath = row.content.posterPath ?? null;
        const imageUrl = backdropPath
          ? `https://image.tmdb.org/t/p/w1280${backdropPath}`
          : `https://image.tmdb.org/t/p/w780${posterPath}`;
        return {
          contentId: row.content.id,
          title,
          type: row.content.type,
          releaseYear: row.content.releaseYear ?? null,
          backdropPath,
          posterPath,
          imageUrl,
        };
      });

    return { items };
  }

  async getMe(userId: string): Promise<UserProfileDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        username: true,
        displayName: true,
        avatarUrl: true,
        coverUrl: true,
        coverPositionX: true,
        coverPositionY: true,
        timeZone: true,
        createdAt: true,
      },
    });
    if (!user) {
      throw new NotFoundException('Usuário não encontrado.');
    }
    return this.toUserProfileDto(user);
  }

  async updateMe(userId: string, dto: UpdateProfileDto): Promise<UserProfileDto> {
    if ('email' in (dto as Record<string, unknown>)) {
      throw new BadRequestException('O e-mail da conta não pode ser alterado.');
    }

    if (dto.username !== undefined) {
      const conflict = await this.prisma.user.findFirst({
        where: {
          username: { equals: dto.username, mode: 'insensitive' },
          id: { not: userId },
        },
        select: { id: true },
      });
      if (conflict) {
        throw new ConflictException('Este @username já está em uso.');
      }
    }

    if (typeof dto.coverUrl === 'string' && dto.coverUrl.length > 0) {
      const favorites = await this.prisma.userContent.findMany({
        where: { userId, isFavorite: true },
        select: {
          content: {
            select: {
              backdropPath: true,
              posterPath: true,
            },
          },
        },
      });
      const requestedCover = dto.coverUrl.trim();
      const allowed = favorites.some((fav) => {
        const b = fav.content.backdropPath;
        const p = fav.content.posterPath;
        return (
          (b && requestedCover.endsWith(b)) ||
          (p && requestedCover.endsWith(p))
        );
      });
      if (!allowed) {
        throw new BadRequestException(
          'A capa do perfil deve ser escolhida entre os seus filmes e séries favoritos.',
        );
      }
    }

    const nextPositionX =
      dto.coverPositionX !== undefined
        ? dto.coverPositionX
        : dto.coverUrl === null
          ? 50
          : undefined;
    const nextPositionY =
      dto.coverPositionY !== undefined
        ? dto.coverPositionY
        : dto.coverUrl === null
          ? 50
          : undefined;

    try {
      const user = await this.prisma.user.update({
        where: { id: userId },
        data: {
          ...(dto.username !== undefined ? { username: dto.username } : {}),
          ...(dto.displayName !== undefined ? { displayName: dto.displayName } : {}),
          ...(dto.avatarUrl !== undefined
            ? { avatarUrl: this.normalizeAvatarUrl(dto.avatarUrl) }
            : {}),
          ...(dto.coverUrl !== undefined ? { coverUrl: dto.coverUrl } : {}),
          ...(nextPositionX !== undefined ? { coverPositionX: nextPositionX } : {}),
          ...(nextPositionY !== undefined ? { coverPositionY: nextPositionY } : {}),
          ...(dto.timeZone !== undefined ? { timeZone: dto.timeZone } : {}),
        },
        select: {
          id: true,
          email: true,
          username: true,
          displayName: true,
          avatarUrl: true,
          coverUrl: true,
          coverPositionX: true,
          coverPositionY: true,
          timeZone: true,
          createdAt: true,
        },
      });
      return this.toUserProfileDto(user);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Este @username já está em uso.');
      }
      throw err;
    }
  }

  private async evaluateRoundAfterParticipantExit(
    tx: Prisma.TransactionClient,
    round: LockedRoundRow,
    roomStatus: 'OPEN' | 'CLOSED',
  ): Promise<CoopRoundEndReason | null> {
    // End-reason priority:
    // TARGET_REACHED -> ROOM_CLOSED -> INSUFFICIENT_PARTICIPANTS -> viability -> CATALOG_EXHAUSTED/QUORUM_UNREACHABLE
    if (round.matchCount >= round.targetMatches) {
      return 'TARGET_REACHED';
    }
    if (roomStatus === 'CLOSED') {
      return 'ROOM_CLOSED';
    }

    const activeRoundParticipants = await tx.coopRoundParticipant.findMany({
      where: {
        roundId: round.id,
        exitedAt: null,
        participant: {
          leftAt: null,
          anonymizedAt: null,
        },
      },
      select: { participantId: true },
    });

    if (activeRoundParticipants.length < 2) {
      return 'INSUFFICIENT_PARTICIPANTS';
    }

    const activeIds = new Set(activeRoundParticipants.map((p) => p.participantId));
    const unmatchedContents = await tx.coopRoundContent.findMany({
      where: {
        roundId: round.id,
        matchedAt: null,
      },
      select: {
        contentId: true,
        likeCount: true,
        votes: {
          select: { participantId: true },
        },
      },
    });

    let totalActiveUnvotedPairs = 0;
    let hasViableContent = false;

    for (const content of unmatchedContents) {
      const votedSet = new Set(content.votes.map((v) => v.participantId));
      let activeUnvoted = 0;
      for (const participantId of activeIds) {
        if (!votedSet.has(participantId)) {
          activeUnvoted += 1;
        }
      }
      totalActiveUnvotedPairs += activeUnvoted;
      if (content.likeCount + activeUnvoted >= round.requiredVotes) {
        hasViableContent = true;
      }
    }

    if (hasViableContent) {
      return null;
    }

    return totalActiveUnvotedPairs === 0 ? 'CATALOG_EXHAUSTED' : 'QUORUM_UNREACHABLE';
  }

  async deleteMe(userId: string): Promise<{ ok: true; deleted: true }> {
    const [customCovers, retrospectives, exportsRows] = await Promise.all([
      this.prisma.collection.findMany({
        where: { userId, coverImageKey: { not: null } },
        select: { coverImageKey: true },
      }),
      this.prisma.yearlyRetrospective.findMany({
        where: { userId },
        select: { imageKey: true, pdfKey: true },
      }),
      this.prisma.dataExport.findMany({
        where: { userId, objectKey: { not: null } },
        select: { objectKey: true },
      }),
    ]);

    const coopNotifications = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const events: DeleteMeCoopNotification[] = [];

      // 1. Discover all CoopRooms where user is owner or participant
      const involvedRooms = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT DISTINCT r."id"::text AS "id"
        FROM "CoopRoom" r
        LEFT JOIN "CoopParticipant" p ON p."roomId" = r."id"
        WHERE r."ownerId" = ${userId}::uuid
           OR p."userId" = ${userId}::uuid
        ORDER BY "id" ASC
      `;

      if (involvedRooms.length > 0) {
        const roomIds = involvedRooms.map((r) => r.id);

        // 2. Canonical lock order: CoopRoom (ORDER BY id ASC FOR UPDATE) -> active CoopRound (FOR UPDATE)
        const lockedRooms = await tx.$queryRaw<LockedRoomRow[]>`
          SELECT "id"::text AS "id", "code", "ownerId"::text AS "ownerId", "status"::text AS "status"
          FROM "CoopRoom"
          WHERE "id" = ANY(${roomIds}::uuid[])
          ORDER BY "id" ASC
          FOR UPDATE
        `;

        const lockedActiveRounds = await tx.$queryRaw<LockedRoundRow[]>`
          SELECT
            "id"::text AS "id",
            "roomId"::text AS "roomId",
            "participantCount",
            "requiredVotes",
            "targetMatches",
            "matchCount"
          FROM "CoopRound"
          WHERE "roomId" = ANY(${roomIds}::uuid[])
            AND "status" = 'ACTIVE'
          ORDER BY "id" ASC
          FOR UPDATE
        `;

        const activeRoundByRoom = new Map<string, LockedRoundRow>(
          lockedActiveRounds.map((round) => [round.roomId, round]),
        );

        for (const room of lockedRooms) {
          const activeRound = activeRoundByRoom.get(room.id) ?? null;

          // Anonymize participant row if user participated in this room
          const participant = await tx.coopParticipant.findFirst({
            where: { roomId: room.id, userId },
            select: { id: true, leftAt: true },
          });

          if (participant) {
            if (activeRound) {
              await tx.coopRoundParticipant.updateMany({
                where: {
                  roundId: activeRound.id,
                  participantId: participant.id,
                  exitedAt: null,
                },
                data: { exitedAt: now },
              });
            }

            await tx.coopParticipant.update({
              where: { id: participant.id },
              data: {
                userId: null,
                alias: 'Participante removido',
                anonymizedAt: now,
                leftAt: participant.leftAt ?? now,
              },
            });
          }

          let effectiveRoomStatus: 'OPEN' | 'CLOSED' = room.status;
          let newOwnerId: string | null = null;
          let roomClosed = false;

          // If user was owner of an OPEN room, transfer to oldest active participant or close room
          if (room.ownerId === userId && room.status === 'OPEN') {
            const nextOwner = await tx.coopParticipant.findFirst({
              where: {
                roomId: room.id,
                userId: { not: null },
                leftAt: null,
                anonymizedAt: null,
              },
              orderBy: { joinedAt: 'asc' },
              select: { userId: true },
            });

            if (nextOwner?.userId) {
              newOwnerId = nextOwner.userId;
              await tx.coopRoom.update({
                where: { id: room.id },
                data: { ownerId: nextOwner.userId },
              });
            } else {
              effectiveRoomStatus = 'CLOSED';
              roomClosed = true;
              await tx.coopRoom.update({
                where: { id: room.id },
                data: {
                  ownerId: null,
                  status: 'CLOSED',
                  closedAt: now,
                },
              });
            }
          }

          let endedRound: DeleteMeCoopNotification['endedRound'] = null;
          if (activeRound) {
            const endReason = await this.evaluateRoundAfterParticipantExit(
              tx,
              activeRound,
              effectiveRoomStatus,
            );
            if (endReason) {
              endedRound = {
                roundId: activeRound.id,
                endReason,
                matchCount: activeRound.matchCount,
              };
              await tx.coopRound.update({
                where: { id: activeRound.id },
                data: {
                  status: 'FINISHED',
                  endReason,
                  endedAt: now,
                },
              });
            }
          }

          events.push({
            roomCode: room.code,
            participantLeftId: participant && !participant.leftAt ? participant.id : null,
            newOwnerId,
            roomClosed,
            endedRound,
          });
        }
      }

      // 3. Delete User (all personal data cascades; anonymized Coop votes/matches remain intact)
      await tx.user.delete({
        where: { id: userId },
      });

      return events;
    });

    if (this.coopGateway) {
      for (const ev of coopNotifications) {
        await this.coopGateway.evictUserFromRoom(ev.roomCode, userId);
        if (ev.participantLeftId) {
          this.coopGateway.emitToRoom(ev.roomCode, 'participant_left', {
            roomCode: ev.roomCode,
            participantId: ev.participantLeftId,
            userId,
          });
        }
        if (ev.newOwnerId) {
          this.coopGateway.emitToRoom(ev.roomCode, 'owner_transferred', {
            roomCode: ev.roomCode,
            newOwnerId: ev.newOwnerId,
          });
        }
        if (ev.endedRound) {
          this.coopGateway.emitToRoom(ev.roomCode, 'round_ended', {
            roomCode: ev.roomCode,
            roundId: ev.endedRound.roundId,
            endReason: ev.endedRound.endReason,
            matchCount: ev.endedRound.matchCount,
          });
        }
        if (ev.roomClosed) {
          this.coopGateway.emitToRoom(ev.roomCode, 'room_closed', {
            roomCode: ev.roomCode,
          });
        }
      }
    }

    const safeUuidFile = /^[0-9a-f-]+\.(png|jpe?g|webp|pdf|csv|json)$/i;
    const coversDir = path.resolve(process.cwd(), 'uploads', 'covers');
    for (const row of customCovers) {
      if (row.coverImageKey && safeUuidFile.test(row.coverImageKey)) {
        await fs.unlink(path.join(coversDir, row.coverImageKey)).catch(() => undefined);
      }
    }

    const retrospectivesDir = path.resolve(process.cwd(), 'uploads', 'retrospectives');
    for (const row of retrospectives) {
      if (row.imageKey && safeUuidFile.test(row.imageKey)) {
        await fs.unlink(path.join(retrospectivesDir, row.imageKey)).catch(() => undefined);
      }
      if (row.pdfKey && safeUuidFile.test(row.pdfKey)) {
        await fs.unlink(path.join(retrospectivesDir, row.pdfKey)).catch(() => undefined);
      }
    }

    const exportsDir = path.resolve(process.cwd(), 'uploads', 'exports');
    for (const row of exportsRows) {
      if (row.objectKey && safeUuidFile.test(row.objectKey)) {
        await fs.unlink(path.join(exportsDir, row.objectKey)).catch(() => undefined);
      }
    }

    return { ok: true, deleted: true };
  }
}
