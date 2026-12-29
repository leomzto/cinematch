import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@claquet/database';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  CreateBlockDto,
  PutGenrePreferencesDto,
  PutNotificationsDto,
  PutProvidersDto,
  ResetUserDataDto,
  UpdateSettingsDto,
} from './settings.dto';

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getSettings(userId: string) {
    const [settings, genrePreferences, streamingProviders, notificationPreferences, blockedEntities] =
      await Promise.all([
        this.prisma.userSettings.upsert({
          where: { userId },
          update: {},
          create: { userId },
        }),
        this.prisma.userGenrePreference.findMany({
          where: { userId },
          include: { genre: true },
          orderBy: { genreId: 'asc' },
        }),
        this.prisma.userStreamingProvider.findMany({
          where: { userId },
          include: { provider: true },
          orderBy: { providerId: 'asc' },
        }),
        this.prisma.notificationPreference.findMany({
          where: { userId },
          orderBy: { category: 'asc' },
        }),
        this.prisma.blockedEntity.findMany({
          where: { userId },
          include: {
            content: {
              select: {
                id: true,
                type: true,
                originalTitle: true,
                posterPath: true,
              },
            },
            person: {
              select: {
                id: true,
                name: true,
                profilePath: true,
              },
            },
            franchise: {
              select: {
                id: true,
                name: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
      ]);

    return {
      settings,
      genrePreferences: genrePreferences.map((gp) => ({
        genreId: gp.genreId,
        name: gp.genre.name,
        mode: gp.mode,
      })),
      streamingProviders: streamingProviders.map((sp) => ({
        providerId: sp.providerId,
        name: sp.provider.name,
        logoPath: sp.provider.logoPath,
      })),
      notificationPreferences,
      blockedEntities,
    };
  }

  async updateSettings(userId: string, dto: UpdateSettingsDto) {
    const data: Prisma.UserSettingsUpdateInput = {
      ...(dto.languageUi !== undefined ? { languageUi: dto.languageUi } : {}),
      ...(dto.languageContent !== undefined ? { languageContent: dto.languageContent } : {}),
      ...(dto.theme !== undefined ? { theme: dto.theme } : {}),
      ...(dto.preferredCountries !== undefined
        ? { preferredCountries: dto.preferredCountries }
        : {}),
      ...(dto.preferredLanguages !== undefined
        ? { preferredLanguages: dto.preferredLanguages }
        : {}),
      ...(dto.smartEnabled !== undefined ? { smartEnabled: dto.smartEnabled } : {}),
      ...(dto.learningEnabled !== undefined ? { learningEnabled: dto.learningEnabled } : {}),
      ...(dto.personalizationLevel !== undefined
        ? { personalizationLevel: dto.personalizationLevel }
        : {}),
      ...(dto.skipReappearDays !== undefined ? { skipReappearDays: dto.skipReappearDays } : {}),
      ...(dto.promptRatingAfterWatched !== undefined
        ? { promptRatingAfterWatched: dto.promptRatingAfterWatched }
        : {}),
      ...(dto.smartCollectionsAutomation !== undefined
        ? { smartCollectionsAutomation: dto.smartCollectionsAutomation }
        : {}),
      ...(dto.abandonAfterDays !== undefined ? { abandonAfterDays: dto.abandonAfterDays } : {}),
      ...(dto.maxCertificationMovie !== undefined
        ? { maxCertificationMovie: dto.maxCertificationMovie }
        : {}),
      ...(dto.maxCertificationSeries !== undefined
        ? { maxCertificationSeries: dto.maxCertificationSeries }
        : {}),
      ...(dto.strictSpoilerProtection !== undefined
        ? { strictSpoilerProtection: dto.strictSpoilerProtection }
        : {}),
      ...(dto.contentMix !== undefined ? { contentMix: dto.contentMix } : {}),
      ...(dto.moviePopularity !== undefined ? { moviePopularity: dto.moviePopularity } : {}),
      ...(dto.seriesPopularity !== undefined ? { seriesPopularity: dto.seriesPopularity } : {}),
      ...(dto.eraPreference !== undefined ? { eraPreference: dto.eraPreference } : {}),
      ...(dto.boldness !== undefined ? { boldness: dto.boldness } : {}),
      ...(dto.externalRatingInfluence !== undefined
        ? { externalRatingInfluence: dto.externalRatingInfluence }
        : {}),
      ...(dto.externalRatingSources !== undefined
        ? { externalRatingSources: dto.externalRatingSources }
        : {}),
      ...(dto.minExternalRating !== undefined
        ? { minExternalRating: dto.minExternalRating }
        : {}),
      ...(dto.recommendationSectionLayout !== undefined
        ? {
            recommendationSectionLayout:
              dto.recommendationSectionLayout === null
                ? Prisma.JsonNull
                : (dto.recommendationSectionLayout as Prisma.InputJsonValue),
          }
        : {}),
      ...(dto.listViewMode !== undefined ? { listViewMode: dto.listViewMode } : {}),
      ...(dto.searchViewMode !== undefined ? { searchViewMode: dto.searchViewMode } : {}),
      ...(dto.collectionViewMode !== undefined
        ? { collectionViewMode: dto.collectionViewMode }
        : {}),
      ...(dto.reducedMotion !== undefined ? { reducedMotion: dto.reducedMotion } : {}),
      ...(dto.collectionDensity !== undefined
        ? { collectionDensity: dto.collectionDensity }
        : {}),
      ...(dto.onboardingStatus !== undefined
        ? {
            onboardingStatus: dto.onboardingStatus,
            onboardingCompletedAt: dto.onboardingStatus === 'PENDING' ? null : new Date(),
          }
        : {}),
    };

    const settings = await this.prisma.userSettings.upsert({
      where: { userId },
      update: data,
      create: {
        userId,
        ...(data as Omit<Prisma.UserSettingsUncheckedCreateInput, 'userId'>),
      },
    });

    return settings;
  }

  async putGenres(userId: string, dto: PutGenrePreferencesDto) {
    if (dto.items.length > 0) {
      const genreIds = dto.items.map((item) => item.genreId);
      const foundGenres = await this.prisma.genre.findMany({
        where: { id: { in: genreIds } },
        select: { id: true },
      });
      if (foundGenres.length !== genreIds.length) {
        throw new BadRequestException('Um ou mais gêneros informados não existem no catálogo.');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.userGenrePreference.deleteMany({ where: { userId } });
      if (dto.items.length > 0) {
        await tx.userGenrePreference.createMany({
          data: dto.items.map((item) => ({
            userId,
            genreId: item.genreId,
            mode: item.mode,
          })),
        });
      }
    });

    const updated = await this.prisma.userGenrePreference.findMany({
      where: { userId },
      include: { genre: true },
      orderBy: { genreId: 'asc' },
    });

    return updated.map((gp) => ({
      genreId: gp.genreId,
      name: gp.genre.name,
      mode: gp.mode,
    }));
  }

  async putProviders(userId: string, dto: PutProvidersDto) {
    const uniqueIds = [...new Set(dto.providerIds)];
    if (uniqueIds.length > 0) {
      const found = await this.prisma.streamingProvider.findMany({
        where: { id: { in: uniqueIds } },
        select: { id: true },
      });
      if (found.length !== uniqueIds.length) {
        throw new BadRequestException('Um ou mais provedores informados não existem no catálogo.');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.userStreamingProvider.deleteMany({ where: { userId } });
      if (uniqueIds.length > 0) {
        await tx.userStreamingProvider.createMany({
          data: uniqueIds.map((providerId) => ({
            userId,
            providerId,
          })),
        });
      }
    });

    const updated = await this.prisma.userStreamingProvider.findMany({
      where: { userId },
      include: { provider: true },
      orderBy: { providerId: 'asc' },
    });

    return updated.map((sp) => ({
      providerId: sp.providerId,
      name: sp.provider.name,
      logoPath: sp.provider.logoPath,
    }));
  }

  async putNotifications(userId: string, dto: PutNotificationsDto) {
    await this.prisma.$transaction(async (tx) => {
      for (const pref of dto.preferences) {
        await tx.notificationPreference.upsert({
          where: {
            userId_category: {
              userId,
              category: pref.category,
            },
          },
          update: {
            enabled: pref.enabled,
            frequency: pref.frequency,
          },
          create: {
            userId,
            category: pref.category,
            enabled: pref.enabled,
            frequency: pref.frequency,
          },
        });
      }
    });

    return this.prisma.notificationPreference.findMany({
      where: { userId },
      orderBy: { category: 'asc' },
    });
  }

  async createBlock(userId: string, dto: CreateBlockDto) {
    const targetId =
      dto.targetId ??
      (dto.target === 'CONTENT'
        ? dto.contentId
        : dto.target === 'PERSON'
          ? dto.personId
          : dto.franchiseId)!;

    if (dto.target === 'CONTENT') {
      const exists = await this.prisma.content.findUnique({
        where: { id: targetId },
        select: { id: true },
      });
      if (!exists) {
        throw new NotFoundException('Conteúdo não encontrado para bloqueio.');
      }
      const existing = await this.prisma.blockedEntity.findUnique({
        where: { userId_contentId: { userId, contentId: targetId } },
      });
      if (existing) return existing;

      return this.prisma.blockedEntity.create({
        data: {
          userId,
          target: 'CONTENT',
          contentId: targetId,
        },
      });
    }

    if (dto.target === 'PERSON') {
      const exists = await this.prisma.person.findUnique({
        where: { id: targetId },
        select: { id: true },
      });
      if (!exists) {
        throw new NotFoundException('Pessoa não encontrada para bloqueio.');
      }
      const existing = await this.prisma.blockedEntity.findUnique({
        where: { userId_personId: { userId, personId: targetId } },
      });
      if (existing) return existing;

      return this.prisma.blockedEntity.create({
        data: {
          userId,
          target: 'PERSON',
          personId: targetId,
        },
      });
    }

    const exists = await this.prisma.franchise.findUnique({
      where: { id: targetId },
      select: { id: true },
    });
    if (!exists) {
      throw new NotFoundException('Franquia não encontrada para bloqueio.');
    }
    const existing = await this.prisma.blockedEntity.findUnique({
      where: { userId_franchiseId: { userId, franchiseId: targetId } },
    });
    if (existing) return existing;

    return this.prisma.blockedEntity.create({
      data: {
        userId,
        target: 'FRANCHISE',
        franchiseId: targetId,
      },
    });
  }

  async deleteBlock(userId: string, blockId: string): Promise<{ ok: true }> {
    const res = await this.prisma.blockedEntity.deleteMany({
      where: {
        id: blockId,
        userId,
      },
    });
    if (res.count === 0) {
      throw new NotFoundException('Bloqueio não encontrado.');
    }
    return { ok: true };
  }

  async resetUserData(
    userId: string,
    dto: ResetUserDataDto,
  ): Promise<{ scope: ResetUserDataDto['scope']; cleared: true; timestamp: string }> {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const clearHistory = dto.scope === 'HISTORY' || dto.scope === 'ALL';
      const clearWishlist = dto.scope === 'WISHLIST' || dto.scope === 'ALL';
      const clearCollections = dto.scope === 'COLLECTIONS' || dto.scope === 'ALL';

      if (clearHistory) {
        await tx.watchSession.deleteMany({ where: { userId } });
        await tx.diaryEntry.deleteMany({ where: { userId } });
        await tx.userEpisodeProgress.deleteMany({ where: { userId } });
        await tx.userSeries.deleteMany({ where: { userId } });
        await tx.userSeasonRating.deleteMany({ where: { userId } });
        await tx.cineStreamPlaybackProgress?.deleteMany({ where: { userId } });
        await tx.activity.deleteMany({ where: { userId } });
        await tx.swipe.deleteMany({ where: { userId } });
        await tx.userContent.updateMany({
          where: { userId },
          data: {
            isWatched: false,
            watchedAddedAt: null,
            liked: null,
            rating: null,
            ratedAt: null,
          },
        });
      }

      if (clearWishlist) {
        await tx.userContent.updateMany({
          where: { userId },
          data: {
            inWishlist: false,
            wishlistAddedAt: null,
          },
        });
      }

      if (clearCollections) {
        const userCollections = await tx.collection.findMany({
          where: { userId },
          select: { coverImageKey: true },
        });
        const coverKeys = userCollections
          .map((c) => c.coverImageKey ?? null)
          .filter((k): k is string => Boolean(k));
        await tx.collection.deleteMany({ where: { userId } });
        if (coverKeys.length > 0 && tx.collectionCoverBlob?.deleteMany) {
          await tx.collectionCoverBlob.deleteMany({
            where: { key: { in: coverKeys } },
          });
        }
      }

      if (dto.scope === 'ALL') {
        await tx.userContent.deleteMany({ where: { userId } });
        await tx.userReleaseAlert.deleteMany({ where: { userId } });
        await tx.blockedEntity.deleteMany({ where: { userId } });
        await tx.savedSearch.deleteMany({ where: { userId } });
        await tx.searchHistory.deleteMany({ where: { userId } });
        await tx.activity.deleteMany({ where: { userId } });
        await tx.swipe.deleteMany({ where: { userId } });
      }
    });

    return {
      scope: dto.scope,
      cleared: true,
      timestamp: now.toISOString(),
    };
  }
}
