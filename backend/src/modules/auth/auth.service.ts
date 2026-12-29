import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type CoopRoundEndReason,
  NotificationCategory,
  Prisma,
} from '@claquet/database';
import type { UserProfileDto } from '@claquet/shared';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AppEnv } from '../../config/env.schema';
import { RedisService } from '../../common/redis.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CoopGateway } from '../coop/coop.gateway';
import { MailService } from '../mail/mail.service';
import {
  extractTmdbCoverPath,
  isValidAvatarUrl,
  type UpdateProfileDto,
} from './auth.dto';
import {
  ClerkTokenVerifierService,
  isApplePrivateRelayEmail,
  type ClerkExternalIdentitySummary,
  type VerifiedClerkClaims,
} from './clerk-token-verifier.service';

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

const USER_PROFILE_SELECT = {
  id: true,
  email: true,
  username: true,
  clerkUserId: true,
  externalAuthUnlinkedAt: true,
  emailVerified: true,
  emailNotificationsEnabled: true,
  emailUnsubscribeToken: true,
  welcomeEmailSentAt: true,
  deletionRequestedAt: true,
  displayName: true,
  bio: true,
  socialLinks: true,
  isPrivateProfile: true,
  shareActivity: true,
  avatarUrl: true,
  coverUrl: true,
  coverPositionX: true,
  coverPositionY: true,
  timeZone: true,
  createdAt: true,
} as const;

type UserRecord = {
  id: string;
  email: string;
  username: string;
  clerkUserId?: string | null;
  externalAuthUnlinkedAt?: Date | null;
  emailVerified?: boolean;
  emailNotificationsEnabled?: boolean;
  emailUnsubscribeToken?: string | null;
  welcomeEmailSentAt?: Date | null;
  deletionRequestedAt?: Date | null;
  displayName: string | null;
  bio?: string | null;
  socialLinks?: Prisma.JsonValue | null;
  isPrivateProfile?: boolean;
  shareActivity?: boolean;
  avatarUrl?: string | null;
  coverUrl?: string | null;
  coverPositionX?: number | null;
  coverPositionY?: number | null;
  timeZone: string;
  createdAt: Date;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_USERNAME_REGEX = /^[a-z0-9_]{3,24}$/;
const USERNAME_CHANGE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

export interface ClerkIdentityResolutionInput {
  clerkUserId: string;
  externalId?: string | null;
  email?: string | null;
  emailVerified?: boolean;
  username?: string | null;
  displayNameCandidate?: string | null;
  picture?: string | null;
  passwordEnabled?: boolean;
  externalAccounts?: ClerkExternalIdentitySummary[];
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly usernameChangedAtByUser = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppEnv, true>,
    @Optional() @Inject(CoopGateway) private readonly coopGateway?: CoopGateway,
    @Optional() @Inject(MailService) private readonly mailService?: MailService,
    @Optional()
    @Inject(ClerkTokenVerifierService)
    private readonly clerkTokenVerifier?: ClerkTokenVerifierService,
    @Optional() @Inject(RedisService) private readonly redis?: RedisService,
  ) {}

  private normalizeAvatarUrl(avatarUrl?: string | null): string | null {
    if (!avatarUrl) return null;
    return LEGACY_AVATAR_PATHS.has(avatarUrl) ? DEFAULT_LEGACY_AVATAR_FALLBACK : avatarUrl;
  }

  private sanitizeInitialAvatarUrl(picture?: string): string | null {
    if (!picture) return null;
    const trimmed = picture.trim();
    return isValidAvatarUrl(trimmed) ? trimmed : null;
  }

  private normalizeSocialLinks(
    raw: Prisma.JsonValue | Record<string, unknown> | null | undefined,
  ): UserProfileDto['socialLinks'] {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return null;
    }
    const obj = raw as Record<string, unknown>;
    const normalized: NonNullable<UserProfileDto['socialLinks']> = {};
    for (const key of ['instagram', 'x', 'tiktok', 'letterboxd', 'website'] as const) {
      const value = typeof obj[key] === 'string' ? obj[key].trim() : '';
      if (value) {
        normalized[key] = value;
      }
    }
    return Object.keys(normalized).length > 0 ? normalized : null;
  }

  private async getFollowCounts(userId: string): Promise<{ followersCount: number; followingCount: number }> {
    if (!this.prisma.userFollow?.count) {
      return { followersCount: 0, followingCount: 0 };
    }
    try {
      const [followersCount, followingCount] = await Promise.all([
        this.prisma.userFollow.count({ where: { followingId: userId } }),
        this.prisma.userFollow.count({ where: { followerId: userId } }),
      ]);
      return { followersCount, followingCount };
    } catch {
      return { followersCount: 0, followingCount: 0 };
    }
  }

  private toUserProfileDto(
    user: UserRecord,
    followCounts?: { followersCount: number; followingCount: number },
  ): UserProfileDto {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      clerkUserId: user.clerkUserId ?? null,
      emailVerified: Boolean(user.emailVerified),
      emailNotificationsEnabled: user.emailNotificationsEnabled ?? true,
      displayName: user.displayName,
      bio: user.bio ?? null,
      socialLinks: this.normalizeSocialLinks(user.socialLinks),
      isPrivateProfile: user.isPrivateProfile ?? false,
      shareActivity: user.shareActivity ?? true,
      followersCount: followCounts?.followersCount ?? 0,
      followingCount: followCounts?.followingCount ?? 0,
      avatarUrl: this.normalizeAvatarUrl(user.avatarUrl),
      coverUrl: user.coverUrl ?? null,
      coverPositionX: user.coverPositionX ?? 50,
      coverPositionY: user.coverPositionY ?? 50,
      timeZone: user.timeZone,
      createdAt: user.createdAt.toISOString(),
    };
  }

  private normalizeUsernameCandidate(raw: string | null | undefined, fallbackSeed: string): string {
    const source = raw?.trim() || fallbackSeed;
    const stripped = source.replace(/^@+/, '').toLowerCase();
    if (stripped.startsWith('user_') && raw === stripped) {
      // Nunca usar ID bruto do Clerk ("user_...") como username público
      return this.normalizeUsernameCandidate(fallbackSeed, 'cinematch_user');
    }
    const sanitized = stripped
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 19);

    if (sanitized.length >= 3) {
      return sanitized;
    }
    return `user_${sanitized || 'cine'}`.slice(0, 19);
  }

  private async generateUniqueClerkUsername(
    preferredUsername: string | null | undefined,
    fallbackSeed: string,
    attempt: number,
  ): Promise<string> {
    const exactNormalized = preferredUsername?.replace(/^@+/, '').trim().toLowerCase();
    if (
      attempt === 0 &&
      exactNormalized &&
      !exactNormalized.startsWith('user_') &&
      VALID_USERNAME_REGEX.test(exactNormalized)
    ) {
      const taken = await this.prisma.user.findFirst({
        where: { username: { equals: exactNormalized, mode: 'insensitive' } },
        select: { id: true },
      });
      if (!taken) {
        return exactNormalized;
      }
    }

    const base = this.normalizeUsernameCandidate(preferredUsername, fallbackSeed);
    const candidate =
      attempt === 0 ? base : `${base.slice(0, 19)}_${randomBytes(2).toString('hex')}`;

    const existing = await this.prisma.user.findFirst({
      where: { username: { equals: candidate, mode: 'insensitive' } },
      select: { id: true },
    });

    if (!existing) {
      return candidate;
    }
    return `${base.slice(0, 17)}_${randomBytes(3).toString('hex')}`.slice(0, 24);
  }

  private async upsertClerkIdentities(
    txOrPrisma: Prisma.TransactionClient | PrismaService,
    userId: string,
    clerkUserId: string,
    externalAccounts: ClerkExternalIdentitySummary[] = [],
    passwordEnabled?: boolean,
  ): Promise<void> {
    if (!txOrPrisma.userAuthIdentity) {
      return;
    }

    for (const account of externalAccounts) {
      const provider = account.provider.trim().toLowerCase() || 'oauth_unknown';
      await txOrPrisma.userAuthIdentity.upsert({
        where: {
          userId_provider: {
            userId,
            provider,
          },
        },
        create: {
          userId,
          clerkUserId,
          externalAccountId: account.id,
          provider,
          emailAddress: account.emailAddress ?? null,
          isPrivateRelay: account.isPrivateRelay,
        },
        update: {
          clerkUserId,
          externalAccountId: account.id,
          emailAddress: account.emailAddress ?? null,
          isPrivateRelay: account.isPrivateRelay,
        },
      });
    }

    if (passwordEnabled) {
      await txOrPrisma.userAuthIdentity.upsert({
        where: {
          userId_provider: {
            userId,
            provider: 'clerk_password',
          },
        },
        create: {
          userId,
          clerkUserId,
          provider: 'clerk_password',
        },
        update: {
          clerkUserId,
        },
      });
    }
  }

  private dispatchWelcomeEmailSafe(user: UserRecord): void {
    if (!this.mailService || user.welcomeEmailSentAt) {
      return;
    }
    void this.mailService
      .sendWelcomeEmail({
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        username: user.username,
        emailUnsubscribeToken: user.emailUnsubscribeToken,
        emailNotificationsEnabled: user.emailNotificationsEnabled,
      })
      .catch((err) => {
        this.logger.warn(
          `Falha ao enviar e-mail de boas-vindas para ${user.id}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      });
  }

  private async dispatchSecurityAlertSafe(params: {
    userId: string;
    email: string;
    displayName?: string | null;
    eventType: 'ACCOUNT_LINKED' | 'DELETION_REQUESTED' | 'DELETION_CANCELLED' | 'NEW_DEVICE_LOGIN';
    details?: string;
    dedupeKey?: string;
  }): Promise<void> {
    if (!this.mailService) {
      return;
    }
    try {
      await this.mailService.sendSecurityAlertEmail(params);
    } catch (err) {
      this.logger.warn(
        `Falha ao enviar alerta de segurança (${params.eventType}) para ${params.userId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  private resolveInitialClerkDisplayName(
    displayNameCandidate: string | null | undefined,
    normalizedEmail: string,
    fallbackUsername: string,
  ): string {
    const trimmed = displayNameCandidate?.trim();
    if (
      trimmed &&
      trimmed.toLowerCase() !== normalizedEmail &&
      !trimmed.includes('@')
    ) {
      return trimmed.slice(0, 100);
    }
    return fallbackUsername.slice(0, 100);
  }

  async resolveOrProvisionUserFromClerkClaims(
    claims: VerifiedClerkClaims,
  ): Promise<UserRecord> {
    return this.resolveOrProvisionClerkIdentity(
      {
        clerkUserId: claims.sub,
        externalId: claims.externalId ?? null,
        email: claims.email ?? null,
        emailVerified: claims.emailVerified,
        username: claims.username ?? null,
        displayNameCandidate:
          claims.name ??
          ([claims.firstName, claims.lastName].filter(Boolean).join(' ').trim() || null),
        picture: claims.picture ?? null,
      },
      { allowClerkApiLookup: true },
    );
  }

  async resolveOrProvisionClerkIdentity(
    input: ClerkIdentityResolutionInput,
    options: { allowClerkApiLookup: boolean } = { allowClerkApiLookup: false },
  ): Promise<UserRecord> {
    const { clerkUserId } = input;

    const existingByClerkId = await this.prisma.user.findUnique({
      where: { clerkUserId },
      select: USER_PROFILE_SELECT,
    });
    if (existingByClerkId) {
      const needsUnsub = !existingByClerkId.emailUnsubscribeToken;
      const needsVerified = input.emailVerified === true && !existingByClerkId.emailVerified;
      const needsRelinkTimestampClear = Boolean(existingByClerkId.externalAuthUnlinkedAt);

      if (input.externalAccounts?.length || input.passwordEnabled) {
        await this.upsertClerkIdentities(
          this.prisma,
          existingByClerkId.id,
          clerkUserId,
          input.externalAccounts,
          input.passwordEnabled,
        );
      }

      if (needsUnsub || needsVerified || needsRelinkTimestampClear) {
        return this.prisma.user.update({
          where: { id: existingByClerkId.id },
          data: {
            ...(needsUnsub ? { emailUnsubscribeToken: randomUUID() } : {}),
            ...(needsVerified ? { emailVerified: true } : {}),
            ...(needsRelinkTimestampClear ? { externalAuthUnlinkedAt: null } : {}),
          },
          select: USER_PROFILE_SELECT,
        });
      }
      return existingByClerkId;
    }

    if (this.prisma.userAuthIdentity?.findFirst) {
      const identityMatch = await this.prisma.userAuthIdentity.findFirst({
        where: { clerkUserId },
        select: { user: { select: USER_PROFILE_SELECT } },
      });
      if (identityMatch?.user) {
        if (!identityMatch.user.clerkUserId || identityMatch.user.externalAuthUnlinkedAt) {
          return this.prisma.user.update({
            where: { id: identityMatch.user.id },
            data: {
              clerkUserId,
              externalAuthUnlinkedAt: null,
              ...(input.emailVerified === true ? { emailVerified: true } : {}),
              emailUnsubscribeToken: identityMatch.user.emailUnsubscribeToken ?? randomUUID(),
            },
            select: USER_PROFILE_SELECT,
          });
        }
        return identityMatch.user;
      }
    }

    let resolvedExternalId = input.externalId ?? null;
    let resolvedEmail = input.email ?? null;
    let resolvedEmailVerified = input.emailVerified;
    let resolvedUsername = input.username ?? null;
    let resolvedDisplayName = input.displayNameCandidate ?? null;
    let resolvedPicture = input.picture ?? null;
    let resolvedPasswordEnabled = input.passwordEnabled;
    let resolvedExternalAccounts = input.externalAccounts ?? [];

    const needsProfileLookup =
      options.allowClerkApiLookup &&
      Boolean(this.clerkTokenVerifier) &&
      (!resolvedEmail || !resolvedExternalId || resolvedExternalAccounts.length === 0);

    if (needsProfileLookup && this.clerkTokenVerifier) {
      const clerkProfile = await this.clerkTokenVerifier.fetchClerkUserProfile(clerkUserId);
      if (clerkProfile) {
        resolvedExternalId = resolvedExternalId ?? clerkProfile.externalId;
        resolvedEmail = resolvedEmail ?? clerkProfile.email;
        resolvedEmailVerified =
          resolvedEmailVerified !== undefined ? resolvedEmailVerified : clerkProfile.emailVerified;
        resolvedUsername = resolvedUsername ?? clerkProfile.username;
        resolvedDisplayName = resolvedDisplayName ?? clerkProfile.fullName;
        resolvedPicture = resolvedPicture ?? clerkProfile.imageUrl;
        resolvedPasswordEnabled =
          resolvedPasswordEnabled !== undefined
            ? resolvedPasswordEnabled
            : clerkProfile.passwordEnabled;
        if (resolvedExternalAccounts.length === 0) {
          resolvedExternalAccounts = clerkProfile.externalAccounts;
        }
      }
    }

    if (resolvedExternalId && UUID_REGEX.test(resolvedExternalId)) {
      const existingByInternalId = await this.prisma.user.findUnique({
        where: { id: resolvedExternalId },
        select: USER_PROFILE_SELECT,
      });

      if (existingByInternalId) {
        if (
          existingByInternalId.clerkUserId &&
          existingByInternalId.clerkUserId !== clerkUserId
        ) {
          throw new ConflictException(
            'Esta conta Claquet já está vinculada a outro identificador Clerk.',
          );
        }

        const wasUnlinked = !existingByInternalId.clerkUserId;
        const linked = await this.prisma.user.update({
          where: { id: existingByInternalId.id },
          data: {
            clerkUserId,
            externalAuthUnlinkedAt: null,
            emailVerified:
              existingByInternalId.emailVerified || resolvedEmailVerified === true,
            emailUnsubscribeToken:
              existingByInternalId.emailUnsubscribeToken ?? randomUUID(),
          },
          select: USER_PROFILE_SELECT,
        });

        await this.upsertClerkIdentities(
          this.prisma,
          linked.id,
          clerkUserId,
          resolvedExternalAccounts,
          resolvedPasswordEnabled,
        );

        if (wasUnlinked) {
          void this.dispatchSecurityAlertSafe({
            userId: linked.id,
            email: linked.email,
            displayName: linked.displayName,
            eventType: 'ACCOUNT_LINKED',
            details: 'Sua conta Claquet foi vinculada com sucesso ao provedor Clerk.',
            dedupeKey: `clerk-account-linked:${linked.id}:${clerkUserId}`,
          });
        }

        return linked;
      }
    }

    const isSyntheticHiddenEmail = !resolvedEmail || resolvedEmail.trim().length === 0;
    const normalizedEmail = isSyntheticHiddenEmail
      ? `apple-${createHash('sha256').update(clerkUserId).digest('hex').slice(0, 16)}@private.cinematch.local`
      : resolvedEmail!.trim().toLowerCase();
    const isPrivateRelay = isSyntheticHiddenEmail || isApplePrivateRelayEmail(normalizedEmail);
    const emailVerifiedForAccount = isSyntheticHiddenEmail
      ? true
      : resolvedEmailVerified === true;

    const existingByEmail = await this.prisma.user.findFirst({
      where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
      select: USER_PROFILE_SELECT,
    });

    if (existingByEmail) {
      if (existingByEmail.clerkUserId === clerkUserId) {
        return existingByEmail;
      }
      if (!existingByEmail.clerkUserId && existingByEmail.externalAuthUnlinkedAt) {
        const archived = this.buildArchivedUnlinkedCredentials(existingByEmail.id);
        await this.prisma.user.update({
          where: { id: existingByEmail.id },
          data: {
            email: archived.email,
            username: archived.username,
          },
        });
      } else {
        // Segurança crítica: jamais vincular automaticamente contas apenas por coincidência de e-mail
        throw new ConflictException(
          'Já existe uma conta Claquet com este e-mail aguardando vínculo seguro. Utilize seu acesso migrado ou vincule o método dentro da conta autenticada.',
        );
      }
    }

    const fallbackSeed = isPrivateRelay ? 'cinefilo' : normalizedEmail.split('@')[0] || 'cinefilo';

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const username = await this.generateUniqueClerkUsername(
        resolvedUsername,
        fallbackSeed,
        attempt,
      );
      try {
        const created = await this.prisma.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              email: normalizedEmail,
              username,
              clerkUserId,
              emailVerified: emailVerifiedForAccount,
              emailUnsubscribeToken: randomUUID(),
              emailNotificationsEnabled: !isSyntheticHiddenEmail,
              displayName: this.resolveInitialClerkDisplayName(
                resolvedDisplayName,
                normalizedEmail,
                username,
              ),
              avatarUrl: this.sanitizeInitialAvatarUrl(resolvedPicture ?? undefined),
              timeZone: 'America/Sao_Paulo',
            },
            select: USER_PROFILE_SELECT,
          });

          await this.upsertClerkIdentities(
            tx,
            user.id,
            clerkUserId,
            resolvedExternalAccounts,
            resolvedPasswordEnabled,
          );

          await tx.userSettings.create({
            data: { userId: user.id },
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

          return user;
        });

        void this.clerkTokenVerifier?.setClerkExternalId(clerkUserId, created.id);
        if (!isSyntheticHiddenEmail && created.emailNotificationsEnabled !== false) {
          void this.mailService
            ?.sendWelcomeEmail({
              id: created.id,
              email: created.email,
              displayName: created.displayName,
              username: created.username,
              emailUnsubscribeToken: created.emailUnsubscribeToken,
              emailNotificationsEnabled: created.emailNotificationsEnabled,
            })
            .catch((err) => {
              this.logger.warn(
                `Falha ao enviar e-mail de boas-vindas para ${created.id}: ${
                  err instanceof Error ? err.message : String(err)
                }`,
              );
            });
        }
        return created;
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          const racedByClerk = await this.prisma.user.findUnique({
            where: { clerkUserId },
            select: USER_PROFILE_SELECT,
          });
          if (racedByClerk) {
            return racedByClerk;
          }
          const target = Array.isArray(err.meta?.target)
            ? err.meta.target.join(',')
            : String(err.meta?.target ?? '');
          if (target.toLowerCase().includes('username')) {
            continue;
          }
          throw new ConflictException(
            'Conflito ao provisionar usuário Clerk no Claquet.',
          );
        }
        throw err;
      }
    }

    throw new ConflictException('Não foi possível gerar um @username único para a nova conta.');
  }

  async syncUserFromClerkWebhook(input: ClerkIdentityResolutionInput): Promise<UserRecord> {
    const existing =
      (await this.prisma.user.findUnique({
        where: { clerkUserId: input.clerkUserId },
        select: USER_PROFILE_SELECT,
      })) ??
      (input.externalId && UUID_REGEX.test(input.externalId)
        ? await this.prisma.user.findUnique({
            where: { id: input.externalId },
            select: USER_PROFILE_SELECT,
          })
        : null);

    if (!existing) {
      return this.resolveOrProvisionClerkIdentity(input, { allowClerkApiLookup: false });
    }

    if (existing.clerkUserId && existing.clerkUserId !== input.clerkUserId) {
      throw new ConflictException(
        'Conflito de vínculo Clerk ao processar evento user.updated.',
      );
    }

    const updateData: Prisma.UserUpdateInput = {
      ...(existing.clerkUserId ? {} : { clerkUserId: input.clerkUserId }),
      ...(existing.externalAuthUnlinkedAt ? { externalAuthUnlinkedAt: null } : {}),
    };

    if (input.emailVerified === true && !existing.emailVerified) {
      updateData.emailVerified = true;
    }

    if (input.email && input.emailVerified === true) {
      const normalizedIncoming = input.email.trim().toLowerCase();
      if (
        normalizedIncoming !== existing.email.toLowerCase() &&
        !isApplePrivateRelayEmail(normalizedIncoming)
      ) {
        const emailConflict = await this.prisma.user.findFirst({
          where: {
            email: { equals: normalizedIncoming, mode: 'insensitive' },
            id: { not: existing.id },
          },
          select: { id: true },
        });
        if (!emailConflict) {
          updateData.email = normalizedIncoming;
          updateData.emailVerified = true;
        }
      }
    }

    if (input.username) {
      const normalizedUsername = input.username.replace(/^@+/, '').trim().toLowerCase();
      if (
        VALID_USERNAME_REGEX.test(normalizedUsername) &&
        normalizedUsername !== existing.username.toLowerCase() &&
        !normalizedUsername.startsWith('user_')
      ) {
        const usernameConflict = await this.prisma.user.findFirst({
          where: {
            username: { equals: normalizedUsername, mode: 'insensitive' },
            id: { not: existing.id },
          },
          select: { id: true },
        });
        if (!usernameConflict) {
          updateData.username = normalizedUsername;
        }
      }
    }

    const updated =
      Object.keys(updateData).length > 0
        ? await this.prisma.user.update({
            where: { id: existing.id },
            data: updateData,
            select: USER_PROFILE_SELECT,
          })
        : existing;

    await this.upsertClerkIdentities(
      this.prisma,
      updated.id,
      input.clerkUserId,
      input.externalAccounts ?? [],
      input.passwordEnabled,
    );

    this.clerkTokenVerifier?.invalidateUserCache(input.clerkUserId);
    return updated;
  }

  private buildArchivedUnlinkedCredentials(userId: string): { email: string; username: string } {
    const suffix = `${userId.replace(/-/g, '').slice(0, 8)}_${randomBytes(2).toString('hex')}`;
    return {
      email: `deleted+${suffix}@unlinked.cinematch.local`,
      username: `del_${suffix}`.slice(0, 24),
    };
  }

  async unlinkClerkUserFromWebhook(clerkUserId: string): Promise<{ unlinked: boolean; userId?: string }> {
    const existing = await this.prisma.user.findUnique({
      where: { clerkUserId },
      select: { id: true },
    });

    if (!existing) {
      if (this.prisma.userAuthIdentity?.deleteMany) {
        await this.prisma.userAuthIdentity.deleteMany({
          where: { clerkUserId },
        });
      }
      return { unlinked: false };
    }

    const archived = this.buildArchivedUnlinkedCredentials(existing.id);

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: existing.id },
        data: {
          clerkUserId: null,
          externalAuthUnlinkedAt: new Date(),
          email: archived.email,
          username: archived.username,
        },
      });
      if (tx.userAuthIdentity?.deleteMany) {
        await tx.userAuthIdentity.deleteMany({
          where: { clerkUserId },
        });
      }
    });

    this.clerkTokenVerifier?.invalidateUserCache(clerkUserId);
    return { unlinked: true, userId: existing.id };
  }

  async getLinkedAuthMethods(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        username: true,
        clerkUserId: true,
        passwordHash: true,
        authIdentities: {
          select: {
            id: true,
            provider: true,
            externalAccountId: true,
            emailAddress: true,
            isPrivateRelay: true,
            createdAt: true,
          },
        },
      },
    });
    if (!user) {
      throw new NotFoundException('Usuário não encontrado.');
    }

    const clerkProfile =
      user.clerkUserId && this.clerkTokenVerifier
        ? await this.clerkTokenVerifier.fetchClerkUserProfile(user.clerkUserId)
        : null;

    const externalAccounts =
      clerkProfile?.externalAccounts ??
      user.authIdentities
        .filter((item) => item.provider.startsWith('oauth_') || item.provider === 'google-oauth2' || item.provider === 'apple')
        .map((item) => ({
          id: item.externalAccountId ?? item.id,
          provider: item.provider,
          emailAddress: item.emailAddress ?? undefined,
          isPrivateRelay: item.isPrivateRelay,
        }));

    const hasPassword =
      clerkProfile?.passwordEnabled ??
      (Boolean(user.passwordHash) ||
        user.authIdentities.some((item) => item.provider === 'clerk_password'));

    const totalMethods = (hasPassword ? 1 : 0) + externalAccounts.length;

    return {
      clerkUserId: user.clerkUserId ?? null,
      username: user.username,
      email: clerkProfile?.email ?? user.email,
      hasPassword,
      canUnlinkExternal: totalMethods > 1,
      externalAccounts,
    };
  }

  async syncCurrentUser(userId: string): Promise<UserProfileDto> {
    return this.getMe(userId);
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
      where: {
        userId,
        OR: [{ isFavorite: true }, { isWatched: true }],
      },
      orderBy: [
        { isFavorite: 'desc' },
        { favoriteAddedAt: 'desc' },
        { watchedAddedAt: 'desc' },
        { updatedAt: 'desc' },
      ],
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
      select: USER_PROFILE_SELECT,
    });
    if (!user) {
      throw new NotFoundException('Usuário não encontrado.');
    }
    const followCounts = await this.getFollowCounts(userId);
    return this.toUserProfileDto(user, followCounts);
  }

  async updateMe(userId: string, dto: UpdateProfileDto): Promise<UserProfileDto> {
    if ('email' in (dto as Record<string, unknown>)) {
      throw new BadRequestException('O e-mail da conta não pode ser alterado.');
    }

    let isChangingUsername = false;
    if (dto.username !== undefined) {
      const currentUser = this.prisma.user.findUnique
        ? await this.prisma.user.findUnique({
            where: { id: userId },
            select: { username: true },
          })
        : null;
      isChangingUsername =
        !currentUser || currentUser.username.toLowerCase() !== dto.username.toLowerCase();

      if (isChangingUsername) {
        const cooldownKey = `auth:username_cooldown:${userId}`;
        const redisChangedRaw = await this.redis?.get(cooldownKey);
        const redisChangedAt = redisChangedRaw ? Number(redisChangedRaw) : undefined;
        const lastChangedAt =
          redisChangedAt && Number.isFinite(redisChangedAt)
            ? redisChangedAt
            : this.usernameChangedAtByUser.get(userId);
        if (lastChangedAt && Date.now() - lastChangedAt < USERNAME_CHANGE_COOLDOWN_MS) {
          throw new BadRequestException(
            'Você só pode alterar seu @username uma vez a cada 7 dias.',
          );
        }
      }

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
      const requestedCover = dto.coverUrl.trim();
      const requestedPath = extractTmdbCoverPath(requestedCover);
      if (!requestedPath) {
        throw new BadRequestException(
          'A capa do perfil deve usar uma URL oficial do TMDB.',
        );
      }

      const candidates = await this.prisma.userContent.findMany({
        where: {
          userId,
          OR: [{ isFavorite: true }, { isWatched: true }],
        },
        select: {
          content: {
            select: {
              backdropPath: true,
              posterPath: true,
            },
          },
        },
      });

      const allowed = candidates.some(
        (fav) =>
          fav.content.backdropPath === requestedPath ||
          fav.content.posterPath === requestedPath,
      );
      if (!allowed) {
        throw new BadRequestException(
          'A capa do perfil deve ser escolhida entre os seus filmes e séries favoritos ou assistidos.',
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

    const normalizedSocialLinks =
      dto.socialLinks === undefined
        ? undefined
        : dto.socialLinks === null
          ? Prisma.JsonNull
          : (() => {
              const cleaned = this.normalizeSocialLinks(dto.socialLinks);
              return cleaned ? (cleaned as Prisma.InputJsonValue) : Prisma.JsonNull;
            })();

    try {
      const user = await this.prisma.user.update({
        where: { id: userId },
        data: {
          ...(dto.username !== undefined ? { username: dto.username } : {}),
          ...(dto.displayName !== undefined ? { displayName: dto.displayName } : {}),
          ...(dto.bio !== undefined
            ? { bio: dto.bio && dto.bio.trim().length > 0 ? dto.bio.trim() : null }
            : {}),
          ...(normalizedSocialLinks !== undefined ? { socialLinks: normalizedSocialLinks } : {}),
          ...(dto.isPrivateProfile !== undefined
            ? { isPrivateProfile: dto.isPrivateProfile }
            : {}),
          ...(dto.shareActivity !== undefined ? { shareActivity: dto.shareActivity } : {}),
          ...(dto.avatarUrl !== undefined
            ? { avatarUrl: this.normalizeAvatarUrl(dto.avatarUrl) }
            : {}),
          ...(dto.coverUrl !== undefined ? { coverUrl: dto.coverUrl } : {}),
          ...(nextPositionX !== undefined ? { coverPositionX: nextPositionX } : {}),
          ...(nextPositionY !== undefined ? { coverPositionY: nextPositionY } : {}),
          ...(dto.timeZone !== undefined ? { timeZone: dto.timeZone } : {}),
          ...(dto.emailNotificationsEnabled !== undefined
            ? { emailNotificationsEnabled: dto.emailNotificationsEnabled }
            : {}),
        },
        select: USER_PROFILE_SELECT,
      });
      if (dto.username !== undefined && isChangingUsername) {
        const changedAt = Date.now();
        this.usernameChangedAtByUser.set(userId, changedAt);
        await this.redis?.set(
          `auth:username_cooldown:${userId}`,
          String(changedAt),
          Math.ceil(USERNAME_CHANGE_COOLDOWN_MS / 1000),
        );
      }
      if (dto.username !== undefined && user.clerkUserId) {
        void this.clerkTokenVerifier?.syncUsernameToClerk(user.clerkUserId, user.username);
      }
      const followCounts = await this.getFollowCounts(userId);
      return this.toUserProfileDto(user, followCounts);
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

  async deleteMe(
    userId: string,
    options?: { immediate?: boolean },
  ): Promise<{ ok: true; deleted: boolean; deletionRequestedAt?: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        displayName: true,
        deletionRequestedAt: true,
      },
    });
    if (!user) {
      throw new NotFoundException('Usuário não encontrado.');
    }

    const requestedAt = user.deletionRequestedAt ?? new Date();

    if (!options?.immediate) {
      if (!user.deletionRequestedAt) {
        await this.prisma.user.update({
          where: { id: userId },
          data: { deletionRequestedAt: requestedAt },
        });
      }

      await this.dispatchSecurityAlertSafe({
        userId: user.id,
        email: user.email,
        displayName: user.displayName,
        eventType: 'DELETION_REQUESTED',
        details: 'Recebemos sua solicitação de exclusão de conta. Você pode cancelá-la antes da remoção definitiva.',
        dedupeKey: `deletion-requested:${user.id}:${requestedAt.toISOString()}`,
      });

      return {
        ok: true,
        deleted: false,
        deletionRequestedAt: requestedAt.toISOString(),
      };
    }

    await this.dispatchSecurityAlertSafe({
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      eventType: 'DELETION_REQUESTED',
      details: 'Sua conta Claquet foi excluída imediatamente conforme solicitado.',
      dedupeKey: `deletion-immediate:${user.id}:${requestedAt.toISOString()}`,
    });

    await this.permanentlyDeleteUser(userId);
    return { ok: true, deleted: true };
  }

  async cancelDeletion(userId: string): Promise<{ ok: true; cancelled: boolean }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        displayName: true,
        deletionRequestedAt: true,
      },
    });
    if (!user) {
      throw new NotFoundException('Usuário não encontrado.');
    }

    if (!user.deletionRequestedAt) {
      return { ok: true, cancelled: false };
    }

    const previousRequestIso = user.deletionRequestedAt.toISOString();
    await this.prisma.user.update({
      where: { id: userId },
      data: { deletionRequestedAt: null },
    });

    await this.dispatchSecurityAlertSafe({
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      eventType: 'DELETION_CANCELLED',
      details: 'A solicitação de exclusão da sua conta Claquet foi cancelada.',
      dedupeKey: `deletion-cancelled:${user.id}:${previousRequestIso}`,
    });

    return { ok: true, cancelled: true };
  }

  async permanentlyDeleteUser(userId: string): Promise<void> {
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
    const coversDir = path.join(os.tmpdir(), 'claquet-uploads', 'covers');
    for (const row of customCovers) {
      if (row.coverImageKey && safeUuidFile.test(row.coverImageKey)) {
        await fs.unlink(path.join(coversDir, row.coverImageKey)).catch(() => undefined);
      }
    }

    const retrospectivesDir = path.join(os.tmpdir(), 'claquet-uploads', 'retrospectives');
    for (const row of retrospectives) {
      if (row.imageKey && safeUuidFile.test(row.imageKey)) {
        await fs.unlink(path.join(retrospectivesDir, row.imageKey)).catch(() => undefined);
      }
      if (row.pdfKey && safeUuidFile.test(row.pdfKey)) {
        await fs.unlink(path.join(retrospectivesDir, row.pdfKey)).catch(() => undefined);
      }
    }

    const exportsDir = path.join(os.tmpdir(), 'claquet-uploads', 'exports');
    for (const row of exportsRows) {
      if (row.objectKey && safeUuidFile.test(row.objectKey)) {
        await fs.unlink(path.join(exportsDir, row.objectKey)).catch(() => undefined);
      }
    }
  }
}
