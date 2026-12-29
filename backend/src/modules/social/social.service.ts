import crypto from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export interface CreateProfileInput {
  name: string;
  avatarKey?: string;
  isKids?: boolean;
  maxBrAge?: number | null;
  pin?: string | null;
}

export interface UpdateProfileInput {
  name?: string;
  avatarKey?: string;
  isKids?: boolean;
  maxBrAge?: number | null;
  pin?: string | null;
  isDefault?: boolean;
}

export interface UpsertReviewInput {
  rating?: number | null;
  body: string;
  hasSpoiler?: boolean;
}

export interface CreateCinePartyInput {
  contentId: number;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
}

export interface UpdateCinePartyStateInput {
  isPlaying?: boolean;
  positionSeconds?: number;
  lastReaction?: string | null;
}

const MAX_PROFILES_PER_USER = 4;
const CINEPARTY_TTL_MS = 12 * 60 * 60 * 1000;

@Injectable()
export class SocialService {
  constructor(private readonly prisma: PrismaService) {}

  private hashPin(pin: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
    return `${salt}:${derived}`;
  }

  private verifyPinHash(pin: string, storedHash: string): boolean {
    const parts = storedHash.split(':');
    if (parts.length !== 2) return false;
    const [salt, derivedHex] = parts;
    if (!salt || !derivedHex) return false;
    const expected = Buffer.from(derivedHex, 'hex');
    const actual = crypto.scryptSync(pin, salt, 32);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  }

  private validatePinFormat(pin: string): void {
    if (!/^\d{4}$/.test(pin)) {
      throw new BadRequestException('O PIN deve conter exatamente 4 dígitos numéricos.');
    }
  }

  private sanitizeProfile(profile: {
    id: string;
    name: string;
    avatarKey: string;
    isKids: boolean;
    maxBrAge: number | null;
    pinHash: string | null;
    isDefault: boolean;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: profile.id,
      name: profile.name,
      avatarKey: profile.avatarKey,
      isKids: profile.isKids,
      maxBrAge: profile.maxBrAge,
      hasPin: Boolean(profile.pinHash),
      isDefault: profile.isDefault,
      createdAt: profile.createdAt.toISOString(),
      updatedAt: profile.updatedAt.toISOString(),
    };
  }

  async listProfiles(userId: string) {
    let profiles = await this.prisma.householdProfile.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });

    if (profiles.length === 0) {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { displayName: true, username: true },
      });
      const defaultName = (user?.displayName?.trim() || user?.username || 'Principal').slice(0, 40);
      const created = await this.prisma.householdProfile.create({
        data: {
          userId,
          name: defaultName,
          avatarKey: 'classic',
          isKids: false,
          isDefault: true,
        },
      });
      profiles = [created];
    }

    return profiles.map((p) => this.sanitizeProfile(p));
  }

  async createProfile(userId: string, input: CreateProfileInput) {
    const existingCount = await this.prisma.householdProfile.count({
      where: { userId },
    });
    if (existingCount >= MAX_PROFILES_PER_USER) {
      throw new BadRequestException(
        `Limite máximo de ${MAX_PROFILES_PER_USER} perfis por conta atingido.`,
      );
    }

    const name = input.name.trim();
    if (!name || name.length > 40) {
      throw new BadRequestException('Nome do perfil inválido (1 a 40 caracteres).');
    }

    let pinHash: string | null = null;
    if (typeof input.pin === 'string' && input.pin.length > 0) {
      this.validatePinFormat(input.pin);
      pinHash = this.hashPin(input.pin);
    }

    const isKids = Boolean(input.isKids);
    const maxBrAge =
      input.maxBrAge !== undefined ? input.maxBrAge : isKids ? 12 : null;

    const created = await this.prisma.householdProfile.create({
      data: {
        userId,
        name,
        avatarKey: (input.avatarKey?.trim() || (isKids ? 'kids' : 'classic')).slice(0, 32),
        isKids,
        maxBrAge,
        pinHash,
        isDefault: existingCount === 0,
      },
    });

    return this.sanitizeProfile(created);
  }

  async updateProfile(userId: string, profileId: string, input: UpdateProfileInput) {
    const existing = await this.prisma.householdProfile.findFirst({
      where: { id: profileId, userId },
    });
    if (!existing) {
      throw new NotFoundException('Perfil não encontrado.');
    }

    const data: {
      name?: string;
      avatarKey?: string;
      isKids?: boolean;
      maxBrAge?: number | null;
      pinHash?: string | null;
      isDefault?: boolean;
    } = {};

    if (input.name !== undefined) {
      const trimmed = input.name.trim();
      if (!trimmed || trimmed.length > 40) {
        throw new BadRequestException('Nome do perfil inválido (1 a 40 caracteres).');
      }
      data.name = trimmed;
    }
    if (input.avatarKey !== undefined) {
      data.avatarKey = (input.avatarKey.trim() || 'classic').slice(0, 32);
    }
    if (input.isKids !== undefined) {
      data.isKids = Boolean(input.isKids);
    }
    if (input.maxBrAge !== undefined) {
      data.maxBrAge = input.maxBrAge;
    }
    if (input.pin !== undefined) {
      if (input.pin === null || input.pin === '') {
        data.pinHash = null;
      } else {
        this.validatePinFormat(input.pin);
        data.pinHash = this.hashPin(input.pin);
      }
    }
    if (input.isDefault === true) {
      await this.prisma.householdProfile.updateMany({
        where: { userId, id: { not: profileId } },
        data: { isDefault: false },
      });
      data.isDefault = true;
    }

    const updated = await this.prisma.householdProfile.update({
      where: { id: profileId },
      data,
    });

    return this.sanitizeProfile(updated);
  }

  async deleteProfile(userId: string, profileId: string) {
    const profiles = await this.prisma.householdProfile.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'asc' }],
    });
    const target = profiles.find((p) => p.id === profileId);
    if (!target) {
      throw new NotFoundException('Perfil não encontrado.');
    }
    if (profiles.length <= 1) {
      throw new BadRequestException('Não é possível excluir o último perfil da conta.');
    }

    await this.prisma.householdProfile.delete({ where: { id: profileId } });

    if (target.isDefault) {
      const fallback = profiles.find((p) => p.id !== profileId);
      if (fallback) {
        await this.prisma.householdProfile.update({
          where: { id: fallback.id },
          data: { isDefault: true },
        });
      }
    }

    return { deleted: true, id: profileId };
  }

  async verifyProfilePin(userId: string, profileId: string, pin: string) {
    const profile = await this.prisma.householdProfile.findFirst({
      where: { id: profileId, userId },
    });
    if (!profile) {
      throw new NotFoundException('Perfil não encontrado.');
    }
    if (!profile.pinHash) {
      return { valid: true, ok: true };
    }
    const valid = this.verifyPinHash(pin ?? '', profile.pinHash);
    return { valid, ok: valid };
  }

  async followUser(userId: string, username: string) {
    const target = await this.prisma.user.findFirst({
      where: { username: { equals: username.trim(), mode: 'insensitive' } },
      select: { id: true, username: true },
    });
    if (!target) {
      throw new NotFoundException('Usuário não encontrado.');
    }
    if (target.id === userId) {
      throw new BadRequestException('Você não pode seguir a si mesmo.');
    }

    await this.prisma.userFollow.upsert({
      where: {
        followerId_followingId: {
          followerId: userId,
          followingId: target.id,
        },
      },
      create: {
        followerId: userId,
        followingId: target.id,
      },
      update: {},
    });

    return { following: true, username: target.username };
  }

  async unfollowUser(userId: string, username: string) {
    const target = await this.prisma.user.findFirst({
      where: { username: { equals: username.trim(), mode: 'insensitive' } },
      select: { id: true, username: true },
    });
    if (!target) {
      throw new NotFoundException('Usuário não encontrado.');
    }

    await this.prisma.userFollow.deleteMany({
      where: { followerId: userId, followingId: target.id },
    });

    return { following: false, username: target.username };
  }

  async getFeed(userId: string, limit = 20) {
    const safeLimit = Math.min(Math.max(limit, 1), 50);
    const follows = await this.prisma.userFollow.findMany({
      where: { followerId: userId },
      select: { followingId: true },
    });

    const followingIds = follows.map((f) => f.followingId);
    if (followingIds.length === 0) {
      return { items: [] };
    }

    const [reviews, activities] = await Promise.all([
      this.prisma.titleReview.findMany({
        where: { userId: { in: followingIds } },
        orderBy: { createdAt: 'desc' },
        take: safeLimit,
        include: {
          user: {
            select: { id: true, username: true, displayName: true, avatarUrl: true },
          },
          content: {
            select: {
              id: true,
              type: true,
              originalTitle: true,
              posterPath: true,
              releaseYear: true,
              translations: {
                where: { language: 'pt-BR' },
                take: 1,
                select: { title: true },
              },
            },
          },
        },
      }),
      this.prisma.activity.findMany({
        where: { userId: { in: followingIds }, deletedAt: null },
        orderBy: { occurredAt: 'desc' },
        take: safeLimit,
        include: {
          user: {
            select: { id: true, username: true, displayName: true, avatarUrl: true },
          },
          content: {
            select: {
              id: true,
              type: true,
              originalTitle: true,
              posterPath: true,
              releaseYear: true,
              translations: {
                where: { language: 'pt-BR' },
                take: 1,
                select: { title: true },
              },
            },
          },
        },
      }),
    ]);

    const mappedReviews = reviews.map((r) => ({
      id: `review:${r.id}`,
      kind: 'review' as const,
      activityType: 'REVIEW',
      createdAt: r.createdAt.toISOString(),
      user: r.user,
      content: {
        id: r.content.id,
        type: r.content.type,
        title: r.content.translations[0]?.title || r.content.originalTitle,
        posterPath: r.content.posterPath,
        releaseYear: r.content.releaseYear,
      },
      rating: r.rating,
      text: r.body,
      hasSpoiler: r.hasSpoiler,
    }));

    const mappedActivities = activities.map((a) => ({
      id: `activity:${a.id}`,
      kind: 'activity' as const,
      activityType: a.type,
      createdAt: a.occurredAt.toISOString(),
      user: a.user,
      content: a.content
        ? {
            id: a.content.id,
            type: a.content.type,
            title: a.content.translations[0]?.title || a.content.originalTitle,
            posterPath: a.content.posterPath,
            releaseYear: a.content.releaseYear,
          }
        : null,
      rating: a.rating,
      text: a.note,
      hasSpoiler: false,
    }));

    const items = [...mappedReviews, ...mappedActivities]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, safeLimit);

    return { items };
  }

  async getTitleReviews(contentId: number, viewerUserId?: string) {
    const [reviews, viewerContent, viewerSession] = await Promise.all([
      this.prisma.titleReview.findMany({
        where: { contentId },
        orderBy: { updatedAt: 'desc' },
        take: 50,
        include: {
          user: {
            select: { id: true, username: true, displayName: true, avatarUrl: true },
          },
        },
      }),
      viewerUserId
        ? this.prisma.userContent.findUnique({
            where: { userId_contentId: { userId: viewerUserId, contentId } },
            select: { isWatched: true },
          })
        : Promise.resolve(null),
      viewerUserId
        ? this.prisma.watchSession.findFirst({
            where: { userId: viewerUserId, contentId },
            select: { id: true },
          })
        : Promise.resolve(null),
    ]);

    const viewerHasWatched = Boolean(viewerContent?.isWatched || viewerSession);
    const rated = reviews
      .map((r) => r.rating)
      .filter((r): r is number => typeof r === 'number');
    const averageRating =
      rated.length > 0
        ? Math.round((rated.reduce((sum, n) => sum + n, 0) / rated.length) * 10) / 10
        : null;

    return {
      summary: {
        count: reviews.length,
        averageRating,
      },
      viewerHasWatched,
      items: reviews.map((r) => ({
        id: r.id,
        userId: r.userId,
        contentId: r.contentId,
        rating: r.rating,
        body: r.body,
        hasSpoiler: r.hasSpoiler,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        user: r.user,
      })),
    };
  }

  async upsertTitleReview(
    userId: string,
    contentId: number,
    input: UpsertReviewInput,
  ) {
    const body = input.body?.trim();
    if (!body || body.length < 2) {
      throw new BadRequestException('A resenha precisa ter pelo menos 2 caracteres.');
    }
    if (
      input.rating !== undefined &&
      input.rating !== null &&
      (input.rating < 1 || input.rating > 6)
    ) {
      throw new BadRequestException('A nota deve ser entre 1 e 6.');
    }

    const content = await this.prisma.content.findUnique({
      where: { id: contentId },
      select: { id: true },
    });
    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }

    const saved = await this.prisma.titleReview.upsert({
      where: { userId_contentId: { userId, contentId } },
      create: {
        userId,
        contentId,
        rating: input.rating ?? null,
        body: body.slice(0, 2000),
        hasSpoiler: Boolean(input.hasSpoiler),
      },
      update: {
        rating: input.rating ?? null,
        body: body.slice(0, 2000),
        hasSpoiler: Boolean(input.hasSpoiler),
      },
      include: {
        user: {
          select: { id: true, username: true, displayName: true, avatarUrl: true },
        },
      },
    });

    return {
      id: saved.id,
      userId: saved.userId,
      contentId: saved.contentId,
      rating: saved.rating,
      body: saved.body,
      hasSpoiler: saved.hasSpoiler,
      createdAt: saved.createdAt.toISOString(),
      updatedAt: saved.updatedAt.toISOString(),
      user: saved.user,
    };
  }

  async createCineParty(userId: string, input: CreateCinePartyInput) {
    const content = await this.prisma.content.findUnique({
      where: { id: input.contentId },
      select: { id: true },
    });
    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado para CineParty.');
    }

    const code = crypto.randomBytes(4).toString('hex').toUpperCase();
    const expiresAt = new Date(Date.now() + CINEPARTY_TTL_MS);

    const session = await this.prisma.cinePartySession.create({
      data: {
        code,
        hostUserId: userId,
        contentId: input.contentId,
        seasonNumber: input.seasonNumber ?? null,
        episodeNumber: input.episodeNumber ?? null,
        isPlaying: false,
        positionSeconds: 0,
        expiresAt,
      },
    });

    return this.formatCineParty(session);
  }

  async getCineParty(code: string) {
    const normalized = code.trim().toUpperCase();
    const session = await this.prisma.cinePartySession.findUnique({
      where: { code: normalized },
    });
    if (!session || session.expiresAt.getTime() < Date.now()) {
      throw new NotFoundException('Sessão CineParty não encontrada ou expirada.');
    }
    return this.formatCineParty(session);
  }

  async updateCinePartyState(
    _userId: string,
    code: string,
    input: UpdateCinePartyStateInput,
  ) {
    const normalized = code.trim().toUpperCase();
    const existing = await this.prisma.cinePartySession.findUnique({
      where: { code: normalized },
    });
    if (!existing || existing.expiresAt.getTime() < Date.now()) {
      throw new NotFoundException('Sessão CineParty não encontrada ou expirada.');
    }

    const updated = await this.prisma.cinePartySession.update({
      where: { code: normalized },
      data: {
        isPlaying: input.isPlaying ?? existing.isPlaying,
        positionSeconds:
          typeof input.positionSeconds === 'number' && Number.isFinite(input.positionSeconds)
            ? Math.max(0, input.positionSeconds)
            : existing.positionSeconds,
        lastReaction:
          input.lastReaction !== undefined
            ? input.lastReaction?.trim().slice(0, 32) || null
            : existing.lastReaction,
      },
    });

    return this.formatCineParty(updated);
  }

  private formatCineParty(session: {
    code: string;
    hostUserId: string;
    contentId: number;
    seasonNumber: number | null;
    episodeNumber: number | null;
    isPlaying: boolean;
    positionSeconds: number;
    lastReaction: string | null;
    updatedAt: Date;
    expiresAt: Date;
  }) {
    return {
      code: session.code,
      hostUserId: session.hostUserId,
      contentId: session.contentId,
      seasonNumber: session.seasonNumber,
      episodeNumber: session.episodeNumber,
      isPlaying: session.isPlaying,
      positionSeconds: session.positionSeconds,
      lastReaction: session.lastReaction,
      updatedAt: session.updatedAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
    };
  }
}
