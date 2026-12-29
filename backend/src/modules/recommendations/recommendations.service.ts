import { randomInt } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  Prisma,
  type ContentType,
  type RecommendationBatch,
  type TasteDimension,
  type TasteProfile,
} from '@claquet/database';
import { loadContentCardMap } from '../../common/content-card-loader';
import {
  EXCLUDED_REALITY_VARIETY_WHERE,
  hasExcludedRealityGenre,
  isContentUnreleased,
} from '../../common/content-helpers';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { TmdbClient } from '../catalog/tmdb.client';
import { TraktService } from '../trakt/trakt.service';
import type {
  CreateTasteProfileDto,
  DrawRecommendationDto,
  GenerateRecommendationsDto,
  PutTasteWeightsDto,
  RecommendationFeedbackDto,
  UpdateLearningDto,
  UpdateTasteProfileDto,
} from './recommendations.dto';
import {
  isCandidateAllowedByBrAgeCap,
  scoreCandidatesDeterministically,
  SECTION_TITLES,
  type EngineCandidate,
  type EngineWeightEntry,
} from './recommendations.engine';

const RECENT_BATCH_LOOKBACK_COUNT = 3;
const RECENT_RECOMMENDATION_DAYS = 14;

@Injectable()
export class RecommendationsService {
  private readonly logger = new Logger(RecommendationsService.name);
  private readonly discoverPageCursor = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly tmdb: TmdbClient,
    private readonly catalogService: CatalogService,
    @Optional() private readonly traktService?: TraktService,
  ) {}

  private async computeSocialAffinityMap(
    userId: string,
    excludedIds: Set<number>,
  ): Promise<Map<number, { score: number; supporterCount: number }>> {
    const result = new Map<number, { score: number; supporterCount: number }>();
    try {
      if (typeof this.prisma.userContent?.findMany !== 'function') {
        return result;
      }

      const [myPositive, myRooms] = await Promise.all([
        this.prisma.userContent.findMany({
          where: {
            userId,
            OR: [{ isFavorite: true }, { liked: true }, { rating: { gte: 5 } }],
          },
          select: { contentId: true },
          take: 40,
        }),
        typeof this.prisma.coopParticipant?.findMany === 'function'
          ? this.prisma.coopParticipant.findMany({
              where: { userId, anonymizedAt: null },
              select: { roomId: true },
              take: 15,
            })
          : Promise.resolve([]),
      ]);
      const myPositiveIds = (myPositive ?? []).map((p) => p.contentId);

      const peerWeight = new Map<string, number>();

      const roomIds = (myRooms ?? []).map((r) => r.roomId);
      if (roomIds.length > 0 && typeof this.prisma.coopParticipant?.findMany === 'function') {
        const coParticipants = await this.prisma.coopParticipant.findMany({
          where: {
            roomId: { in: roomIds },
            userId: { not: null },
            anonymizedAt: null,
          },
          select: { userId: true },
        });
        for (const cp of coParticipants ?? []) {
          if (cp.userId && cp.userId !== userId) {
            peerWeight.set(cp.userId, (peerWeight.get(cp.userId) ?? 0) + 1.5);
          }
        }
      }

      if (myPositiveIds.length > 0) {
        const overlapping = await this.prisma.userContent.findMany({
          where: {
            userId: { not: userId },
            contentId: { in: myPositiveIds },
            OR: [{ isFavorite: true }, { liked: true }, { rating: { gte: 5 } }],
          },
          select: { userId: true },
          take: 120,
        });
        const overlapCount = new Map<string, number>();
        for (const row of overlapping ?? []) {
          overlapCount.set(row.userId, (overlapCount.get(row.userId) ?? 0) + 1);
        }
        for (const [peerId, count] of overlapCount.entries()) {
          if (count >= 2 || peerWeight.has(peerId)) {
            peerWeight.set(peerId, (peerWeight.get(peerId) ?? 0) + Math.min(3, count * 0.75));
          }
        }
      }

      const topPeers = [...peerWeight.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12);
      if (topPeers.length === 0) {
        return result;
      }

      const topPeerMap = new Map(topPeers);
      const peerRecommendations = await this.prisma.userContent.findMany({
        where: {
          userId: { in: topPeers.map(([id]) => id) },
          OR: [{ isFavorite: true }, { liked: true }, { rating: { gte: 5 } }],
        },
        select: { userId: true, contentId: true, rating: true, isFavorite: true },
        take: 150,
      });

      const supportersByContent = new Map<number, Set<string>>();
      for (const row of peerRecommendations ?? []) {
        if (excludedIds.has(row.contentId)) continue;
        const w = topPeerMap.get(row.userId) ?? 1;
        const qualityBoost = row.isFavorite ? 1.4 : (row.rating ?? 4) >= 5 ? 1.2 : 1.0;
        const prev = result.get(row.contentId) ?? { score: 0, supporterCount: 0 };
        const peersSet = supportersByContent.get(row.contentId) ?? new Set<string>();
        peersSet.add(row.userId);
        supportersByContent.set(row.contentId, peersSet);
        result.set(row.contentId, {
          score: Number((prev.score + w * qualityBoost).toFixed(2)),
          supporterCount: peersSet.size,
        });
      }
    } catch (err) {
      this.logger.debug(
        `Afinidade social ignorada: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return result;
  }

  private async collectTraktComplementaryCandidates(
    userId: string,
    excludedIds: Set<number>,
    requestedType: 'ALL' | 'MOVIE' | 'SERIES',
  ): Promise<Map<number, string>> {
    const relatedMap = new Map<number, string>();
    if (!this.traktService?.isConfigured()) {
      return relatedMap;
    }

    try {
      if (typeof this.prisma.userContent?.findMany !== 'function') {
        return relatedMap;
      }
      const likedSeeds = await this.prisma.userContent.findMany({
        where: {
          userId,
          OR: [{ isFavorite: true }, { liked: true }, { rating: { gte: 5 } }],
          ...(requestedType !== 'ALL' ? { content: { type: requestedType } } : {}),
        },
        orderBy: [{ isFavorite: 'desc' }, { rating: 'desc' }, { updatedAt: 'desc' }],
        take: 2,
        include: {
          content: {
            select: {
              type: true,
              tmdbId: true,
              originalTitle: true,
              translations: {
                where: { language: 'pt-BR' },
                select: { title: true },
                take: 1,
              },
            },
          },
        },
      });

      for (const seed of likedSeeds ?? []) {
        if (!seed.content?.tmdbId) continue;
        const anchorTitle = seed.content.translations?.[0]?.title ?? seed.content.originalTitle;
        const related = await this.traktService.getRelatedForContent(
          seed.content.type,
          seed.content.tmdbId,
          6,
        );
        for (const item of related) {
          if (excludedIds.has(item.contentId)) continue;
          if (!relatedMap.has(item.contentId)) {
            relatedMap.set(item.contentId, anchorTitle);
          }
        }
      }
    } catch (err) {
      this.logger.debug(
        `Recomendações complementares da Trakt ignoradas: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    return relatedMap;
  }

  private async ensureGeneralProfile(userId: string): Promise<TasteProfile> {
    const existing = await this.prisma.tasteProfile.findFirst({
      where: { userId, kind: 'GENERAL' },
    });
    if (existing) return existing;

    return this.prisma.tasteProfile.create({
      data: {
        userId,
        kind: 'GENERAL',
        name: 'Perfil Geral',
        isActive: true,
      },
    });
  }

  private async getOwnedProfileOrThrow(userId: string, profileId: string) {
    const profile = await this.prisma.tasteProfile.findFirst({
      where: { id: profileId, userId },
    });
    if (!profile) {
      throw new NotFoundException('Perfil de gosto não encontrado.');
    }
    return profile;
  }

  private async resolveWeightLabels(
    weights: Array<{ dimension: TasteDimension; refKey: string }>,
  ): Promise<{ labels: Map<string, string>; personRoles: Map<string, 'ACTOR' | 'DIRECTOR'> }> {
    const genreIds: number[] = [];
    const personIds: number[] = [];
    const franchiseIds: number[] = [];
    const keywordIds: number[] = [];

    for (const w of weights) {
      const num = Number(w.refKey);
      if (!Number.isInteger(num) || num <= 0) continue;
      if (w.dimension === 'GENRE') genreIds.push(num);
      else if (w.dimension === 'PERSON') personIds.push(num);
      else if (w.dimension === 'FRANCHISE') franchiseIds.push(num);
      else if (w.dimension === 'KEYWORD') keywordIds.push(num);
    }

    const [genres, persons, franchises, keywords] = await Promise.all([
      genreIds.length > 0
        ? this.prisma.genre.findMany({ where: { id: { in: [...new Set(genreIds)] } } })
        : Promise.resolve([]),
      personIds.length > 0
        ? this.prisma.person.findMany({
            where: { id: { in: [...new Set(personIds)] } },
            select: {
              id: true,
              name: true,
              credits: {
                where: { role: { in: ['DIRECTOR', 'CREATOR', 'ACTOR'] } },
                select: { role: true },
                take: 10,
              },
            },
          })
        : Promise.resolve([]),
      franchiseIds.length > 0
        ? this.prisma.franchise.findMany({
            where: { id: { in: [...new Set(franchiseIds)] } },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
      keywordIds.length > 0
        ? this.prisma.keyword.findMany({
            where: { id: { in: [...new Set(keywordIds)] } },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
    ]);

    const labels = new Map<string, string>();
    const personRoles = new Map<string, 'ACTOR' | 'DIRECTOR'>();
    for (const g of genres) labels.set(`GENRE:${g.id}`, g.name);
    for (const p of persons) {
      labels.set(`PERSON:${p.id}`, p.name);
      const credits = Array.isArray((p as { credits?: Array<{ role: string }> }).credits)
        ? (p as { credits: Array<{ role: string }> }).credits
        : [];
      let directorCount = 0;
      let actorCount = 0;
      for (const c of credits) {
        if (c.role === 'DIRECTOR' || c.role === 'CREATOR') directorCount += 1;
        else actorCount += 1;
      }
      personRoles.set(String(p.id), directorCount > actorCount ? 'DIRECTOR' : 'ACTOR');
    }
    for (const f of franchises) labels.set(`FRANCHISE:${f.id}`, f.name);
    for (const k of keywords) labels.set(`KEYWORD:${k.id}`, k.name);

    return { labels, personRoles };
  }

  private async hydrateProfileDetail(userId: string, profileId: string) {
    const profile = await this.prisma.tasteProfile.findFirst({
      where: { id: profileId, userId },
      include: {
        weights: {
          orderBy: [{ dimension: 'asc' }, { refKey: 'asc' }],
        },
        snapshots: {
          orderBy: { takenAt: 'desc' },
          take: 20,
        },
      },
    });
    if (!profile) {
      throw new NotFoundException('Perfil de gosto não encontrado.');
    }

    const { labels: labelMap, personRoles } = await this.resolveWeightLabels(profile.weights);

    return {
      id: profile.id,
      kind: profile.kind,
      name: profile.name,
      isActive: profile.isActive,
      learningSince: profile.learningSince ? profile.learningSince.toISOString() : null,
      weightCount: profile.weights.length,
      createdAt: profile.createdAt.toISOString(),
      updatedAt: profile.updatedAt.toISOString(),
      weights: profile.weights.map((w) => ({
        dimension: w.dimension,
        refKey: w.refKey,
        label: labelMap.get(`${w.dimension}:${w.refKey}`) ?? w.refKey,
        personRole: w.dimension === 'PERSON' ? (personRoles.get(w.refKey) ?? 'ACTOR') : null,
        learnedWeight: w.learnedWeight,
        manualWeight: w.manualWeight,
        effectiveWeight: w.manualWeight ?? w.learnedWeight,
        updatedAt: w.updatedAt.toISOString(),
      })),
      snapshots: profile.snapshots.map((s) => ({
        id: s.id,
        takenAt: s.takenAt.toISOString(),
        weights: s.weights,
      })),
    };
  }

  async getTasteProfiles(userId: string) {
    await this.ensureGeneralProfile(userId);

    const [settings, profiles] = await Promise.all([
      this.prisma.userSettings.upsert({
        where: { userId },
        update: {},
        create: { userId },
      }),
      this.prisma.tasteProfile.findMany({
        where: { userId },
        include: { _count: { select: { weights: true } } },
        orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

    const active =
      profiles.find((p) => p.isActive) ??
      profiles.find((p) => p.kind === 'GENERAL') ??
      profiles[0];

    const activeProfile = await this.hydrateProfileDetail(userId, active.id);

    return {
      learningEnabled: settings.learningEnabled,
      profiles: profiles.map((p) => ({
        id: p.id,
        kind: p.kind,
        name: p.name,
        isActive: p.isActive,
        learningSince: p.learningSince ? p.learningSince.toISOString() : null,
        weightCount: p._count.weights,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      })),
      activeProfile,
    };
  }

  async createTasteProfile(userId: string, dto: CreateTasteProfileDto) {
    if (dto.kind === 'GENERAL') {
      const existingGeneral = await this.prisma.tasteProfile.findFirst({
        where: { userId, kind: 'GENERAL' },
        select: { id: true },
      });
      if (existingGeneral) {
        throw new ConflictException('O usuário já possui um perfil geral.');
      }
    }

    const createdId = await this.prisma.$transaction(async (tx) => {
      if (dto.activate) {
        await tx.tasteProfile.updateMany({
          where: { userId },
          data: { isActive: false },
        });
      }

      const created = await tx.tasteProfile.create({
        data: {
          userId,
          kind: dto.kind,
          name: dto.name,
          isActive: dto.activate,
        },
        select: { id: true },
      });

      return created.id;
    });

    return this.hydrateProfileDetail(userId, createdId);
  }

  async updateTasteProfile(userId: string, profileId: string, dto: UpdateTasteProfileDto) {
    const existing = await this.getOwnedProfileOrThrow(userId, profileId);

    await this.prisma.$transaction(async (tx) => {
      if (dto.isActive === true) {
        await tx.tasteProfile.updateMany({
          where: { userId, id: { not: profileId } },
          data: { isActive: false },
        });
      }

      await tx.tasteProfile.update({
        where: { id: profileId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      if (dto.isActive === false && existing.isActive) {
        const anotherActive = await tx.tasteProfile.findFirst({
          where: { userId, isActive: true },
          select: { id: true },
        });
        if (!anotherActive) {
          await tx.tasteProfile.updateMany({
            where: { userId, kind: 'GENERAL' },
            data: { isActive: true },
          });
        }
      }
    });

    return this.hydrateProfileDetail(userId, profileId);
  }

  async deleteTasteProfile(userId: string, profileId: string) {
    const existing = await this.getOwnedProfileOrThrow(userId, profileId);

    if (existing.kind === 'GENERAL') {
      throw new BadRequestException('Não é possível excluir o perfil geral.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.tasteProfile.delete({ where: { id: profileId } });

      if (existing.isActive) {
        await tx.tasteProfile.updateMany({
          where: { userId, kind: 'GENERAL' },
          data: { isActive: true },
        });
      }
    });

    return { ok: true, id: profileId };
  }

  async putTasteWeights(userId: string, profileId: string, dto: PutTasteWeightsDto) {
    await this.getOwnedProfileOrThrow(userId, profileId);

    await this.prisma.$transaction(async (tx) => {
      for (const w of dto.weights) {
        const safeManualWeight =
          w.manualWeight === null
            ? null
            : Math.max(-5, Math.min(5, Number(w.manualWeight)));
        await tx.tasteWeight.upsert({
          where: {
            profileId_dimension_refKey: {
              profileId,
              dimension: w.dimension,
              refKey: w.refKey,
            },
          },
          update: {
            manualWeight: safeManualWeight,
          },
          create: {
            profileId,
            dimension: w.dimension,
            refKey: w.refKey,
            learnedWeight: 0,
            manualWeight: safeManualWeight,
          },
        });
      }

      const currentWeights = await tx.tasteWeight.findMany({
        where: { profileId },
        orderBy: [{ dimension: 'asc' }, { refKey: 'asc' }],
      });

      await tx.tasteSnapshot.create({
        data: {
          profileId,
          weights: {
            reason: 'MANUAL_OVERRIDE',
            entries: currentWeights.map((w) => ({
              dimension: w.dimension,
              refKey: w.refKey,
              learnedWeight: w.learnedWeight,
              manualWeight: w.manualWeight,
              effectiveWeight: w.manualWeight ?? w.learnedWeight,
            })),
          },
        },
      });
    });

    return this.hydrateProfileDetail(userId, profileId);
  }

  async resetTasteProfile(userId: string, profileId: string) {
    await this.getOwnedProfileOrThrow(userId, profileId);

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.tasteWeight.updateMany({
        where: { profileId },
        data: {
          learnedWeight: 0,
          manualWeight: null,
        },
      });

      await tx.tasteProfile.update({
        where: { id: profileId },
        data: { learningSince: now },
      });

      await tx.tasteSnapshot.create({
        data: {
          profileId,
          weights: {
            reason: 'RESET',
            learningSince: now.toISOString(),
            entries: [],
          },
        },
      });
    });

    return this.hydrateProfileDetail(userId, profileId);
  }

  async updateLearning(userId: string, dto: UpdateLearningDto) {
    const settings = await this.prisma.userSettings.upsert({
      where: { userId },
      update: { learningEnabled: dto.learningEnabled },
      create: { userId, learningEnabled: dto.learningEnabled },
      select: { learningEnabled: true },
    });

    return { learningEnabled: settings.learningEnabled };
  }

  private async computeLearnedWeightsFromSignals(userId: string, learningSince: Date | null) {
    const [userContents, swipes, watchSessions, seasonRatings, episodeRatings, feedbacks] =
      await Promise.all([
        this.prisma.userContent.findMany({
          where: {
            userId,
            OR: [
              { rating: { not: null } },
              { liked: { not: null } },
              { inWishlist: true },
              { isFavorite: true },
            ],
          },
        }),
        this.prisma.swipe.findMany({
          where: {
            userId,
            undoneAt: null,
            action: { not: 'SKIP' },
            ...(learningSince ? { createdAt: { gte: learningSince } } : {}),
          },
        }),
        this.prisma.watchSession.findMany({
          where: {
            userId,
            rating: { not: null },
            ...(learningSince ? { updatedAt: { gte: learningSince } } : {}),
          },
          select: { contentId: true, rating: true },
        }),
        this.prisma.userSeasonRating.findMany({
          where: {
            userId,
            ...(learningSince ? { updatedAt: { gte: learningSince } } : {}),
          },
          include: {
            season: { select: { seriesId: true } },
          },
        }),
        this.prisma.userEpisodeProgress.findMany({
          where: {
            userId,
            rating: { not: null },
            ...(learningSince ? { updatedAt: { gte: learningSince } } : {}),
          },
          include: {
            episode: {
              select: {
                season: { select: { seriesId: true } },
              },
            },
          },
        }),
        this.prisma.recommendationFeedback.findMany({
          where: {
            userId,
            ...(learningSince ? { createdAt: { gte: learningSince } } : {}),
          },
        }),
      ]);

    const contentDeltaMap = new Map<number, number>();
    const addContentDelta = (contentId: number, delta: number) => {
      if (delta === 0) return;
      contentDeltaMap.set(contentId, (contentDeltaMap.get(contentId) ?? 0) + delta);
    };

    const contentWithDirectRating = new Set<number>();

    for (const uc of userContents) {
      const eventDate = new Date(
        Math.max(
          uc.ratedAt?.getTime() ?? 0,
          uc.favoriteAddedAt?.getTime() ?? 0,
          uc.wishlistAddedAt?.getTime() ?? 0,
          uc.watchedAddedAt?.getTime() ?? 0,
          uc.updatedAt.getTime(),
        ),
      );
      if (learningSince && eventDate < learningSince) {
        continue;
      }

      // Escala de 6 baldes centrada em 3.5: 6=>+1.25, 5=>+0.75, 4=>+0.25, 3=>-0.25, 2=>-0.75, 1=>-1.25
      if (typeof uc.rating === 'number') {
        contentWithDirectRating.add(uc.contentId);
        addContentDelta(uc.contentId, (uc.rating - 3.5) * 0.5);
      }

      // Classificação manual independente da existência de rating
      if (uc.liked === true) {
        addContentDelta(uc.contentId, 0.6);
      } else if (uc.liked === false) {
        addContentDelta(uc.contentId, -0.6);
      }

      if (uc.isFavorite && uc.liked !== false) {
        addContentDelta(uc.contentId, 0.4);
      } else if (
        uc.inWishlist &&
        typeof uc.rating !== 'number' &&
        uc.liked === null &&
        !uc.isFavorite
      ) {
        addContentDelta(uc.contentId, 0.3);
      }
    }

    // Fallback de WatchSession.rating quando UserContent.rating estiver ausente
    const sessionRatingsByContent = new Map<number, number[]>();
    for (const ws of watchSessions) {
      if (typeof ws.rating !== 'number' || contentWithDirectRating.has(ws.contentId)) {
        continue;
      }
      const list = sessionRatingsByContent.get(ws.contentId) ?? [];
      list.push(ws.rating);
      sessionRatingsByContent.set(ws.contentId, list);
    }
    for (const [contentId, ratings] of sessionRatingsByContent.entries()) {
      const avg = ratings.reduce((sum, r) => sum + r, 0) / ratings.length;
      addContentDelta(contentId, (avg - 3.5) * 0.5);
    }

    // Fallback de UserSeasonRating quando UserContent.rating estiver ausente para a série
    const seasonRatingsBySeries = new Map<number, number[]>();
    for (const sr of seasonRatings) {
      const seriesId = sr.season.seriesId;
      if (contentWithDirectRating.has(seriesId)) {
        continue;
      }
      const list = seasonRatingsBySeries.get(seriesId) ?? [];
      list.push(sr.rating);
      seasonRatingsBySeries.set(seriesId, list);
    }
    for (const [seriesId, ratings] of seasonRatingsBySeries.entries()) {
      const avg = ratings.reduce((sum, r) => sum + r, 0) / ratings.length;
      addContentDelta(seriesId, (avg - 3.5) * 0.5);
    }

    for (const sw of swipes) {
      if (sw.action === 'WATCHED_LIKED') addContentDelta(sw.contentId, 0.5);
      else if (sw.action === 'WISHLIST') addContentDelta(sw.contentId, 0.25);
      else if (sw.action === 'WATCHED_DISLIKED') addContentDelta(sw.contentId, -0.4);
    }

    for (const ep of episodeRatings) {
      if (typeof ep.rating === 'number') {
        addContentDelta(ep.episode.season.seriesId, (ep.rating - 3.5) * 0.25);
      }
    }

    for (const fb of feedbacks) {
      addContentDelta(fb.contentId, fb.value === 'RELEVANT' ? 0.6 : -0.7);
    }

    const signalContentIds = [...contentDeltaMap.keys()];
    const contents =
      signalContentIds.length > 0
        ? await this.prisma.content.findMany({
            where: { id: { in: signalContentIds } },
            select: {
              id: true,
              releaseYear: true,
              originalLanguage: true,
              originCountries: true,
              genres: { select: { genreId: true } },
              credits: {
                where: { role: { in: ['DIRECTOR', 'CREATOR', 'ACTOR'] } },
                orderBy: { castOrder: 'asc' },
                take: 5,
                select: { personId: true },
              },
              franchises: { select: { franchiseId: true } },
              keywords: { take: 5, select: { keywordId: true } },
            },
          })
        : [];

    const aggregated = new Map<
      string,
      { dimension: TasteDimension; refKey: string; weight: number }
    >();
    const addWeight = (dimension: TasteDimension, refKey: string, delta: number) => {
      if (delta === 0) return;
      const key = `${dimension}:${refKey}`;
      const cur = aggregated.get(key) ?? { dimension, refKey, weight: 0 };
      cur.weight = Number((cur.weight + delta).toFixed(4));
      aggregated.set(key, cur);
    };

    for (const c of contents) {
      const base = contentDeltaMap.get(c.id) ?? 0;
      if (base === 0) continue;

      for (const g of c.genres) addWeight('GENRE', String(g.genreId), base);
      for (const cr of c.credits) addWeight('PERSON', String(cr.personId), base * 0.5);
      for (const f of c.franchises) addWeight('FRANCHISE', String(f.franchiseId), base * 1.2);
      for (const k of c.keywords) addWeight('KEYWORD', String(k.keywordId), base * 0.4);
      for (const country of c.originCountries) addWeight('COUNTRY', country, base * 0.3);
      if (c.originalLanguage) addWeight('LANGUAGE', c.originalLanguage, base * 0.3);
      if (c.releaseYear !== null) {
        addWeight('DECADE', `${Math.floor(c.releaseYear / 10) * 10}s`, base * 0.25);
      }
    }

    return aggregated;
  }

  private async persistProfileLearnedWeights(
    profileId: string,
    aggregated: Map<string, { dimension: TasteDimension; refKey: string; weight: number }>,
    snapshotReason?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.tasteWeight.updateMany({
        where: { profileId },
        data: { learnedWeight: 0 },
      });

      const entries = Array.from(aggregated.values());
      for (let i = 0; i < entries.length; i += 50) {
        const chunk = entries.slice(i, i + 50);
        await Promise.all(
          chunk.map((entry) =>
            tx.tasteWeight.upsert({
              where: {
                profileId_dimension_refKey: {
                  profileId,
                  dimension: entry.dimension,
                  refKey: entry.refKey,
                },
              },
              update: {
                learnedWeight: entry.weight,
              },
              create: {
                profileId,
                dimension: entry.dimension,
                refKey: entry.refKey,
                learnedWeight: entry.weight,
              },
            }),
          ),
        );
      }

      const currentWeights = await tx.tasteWeight.findMany({
        where: { profileId },
        orderBy: [{ dimension: 'asc' }, { refKey: 'asc' }],
      });

      if (snapshotReason) {
        await tx.tasteSnapshot.create({
          data: {
            profileId,
            weights: {
              reason: snapshotReason,
              entries: currentWeights.map((w) => ({
                dimension: w.dimension,
                refKey: w.refKey,
                learnedWeight: w.learnedWeight,
                manualWeight: w.manualWeight,
                effectiveWeight: w.manualWeight ?? w.learnedWeight,
              })),
            },
          },
        });
      }

      return currentWeights;
    });
  }

  async recomputeTasteProfile(userId: string, profileId: string) {
    const profile = await this.getOwnedProfileOrThrow(userId, profileId);
    const aggregated = await this.computeLearnedWeightsFromSignals(userId, profile.learningSince);
    await this.persistProfileLearnedWeights(profileId, aggregated, 'RECOMPUTE');

    return this.hydrateProfileDetail(userId, profileId);
  }

  async applyContentInteractionDelta(
    userId: string,
    contentId: number,
    delta: number,
  ): Promise<void> {
    if (delta === 0) return;
    const settings = await this.prisma.userSettings.findUnique({
      where: { userId },
      select: { learningEnabled: true },
    });
    if (settings && !settings.learningEnabled) {
      return;
    }

    const activeProfile =
      (await this.prisma.tasteProfile.findFirst({
        where: { userId, isActive: true },
        select: { id: true },
      })) ??
      (await this.prisma.tasteProfile.findFirst({
        where: { userId, kind: 'GENERAL' },
        select: { id: true },
      }));
    if (!activeProfile) return;

    const content = await this.prisma.content.findUnique({
      where: { id: contentId },
      select: {
        genres: { select: { genreId: true } },
        credits: {
          where: { role: { in: ['DIRECTOR', 'CREATOR', 'ACTOR'] } },
          orderBy: { castOrder: 'asc' },
          take: 5,
          select: { personId: true },
        },
        franchises: { select: { franchiseId: true } },
      },
    });
    if (!content) return;

    const signals: Array<{ dimension: TasteDimension; refKey: string; delta: number }> = [
      ...content.genres.map((g) => ({
        dimension: 'GENRE' as TasteDimension,
        refKey: String(g.genreId),
        delta,
      })),
      ...content.credits.map((c) => ({
        dimension: 'PERSON' as TasteDimension,
        refKey: String(c.personId),
        delta: delta * 0.6,
      })),
      ...content.franchises.map((f) => ({
        dimension: 'FRANCHISE' as TasteDimension,
        refKey: String(f.franchiseId),
        delta: delta * 0.8,
      })),
    ];
    if (signals.length === 0) return;

    await this.prisma.$transaction(async (tx) => {
      for (const sig of signals) {
        await tx.tasteWeight.upsert({
          where: {
            profileId_dimension_refKey: {
              profileId: activeProfile.id,
              dimension: sig.dimension,
              refKey: sig.refKey,
            },
          },
          update: {
            learnedWeight: { increment: sig.delta },
          },
          create: {
            profileId: activeProfile.id,
            dimension: sig.dimension,
            refKey: sig.refKey,
            learnedWeight: sig.delta,
          },
        });
      }
    });
  }

  async recalibrateActiveProfile(userId: string): Promise<void> {
    const settings = await this.prisma.userSettings.findUnique({
      where: { userId },
      select: { learningEnabled: true },
    });
    if (settings && !settings.learningEnabled) {
      return;
    }

    const activeProfile =
      (await this.prisma.tasteProfile.findFirst({
        where: { userId, isActive: true },
        select: { id: true, learningSince: true },
      })) ??
      (await this.prisma.tasteProfile.findFirst({
        where: { userId, kind: 'GENERAL' },
        select: { id: true, learningSince: true },
      }));

    if (!activeProfile) {
      return;
    }

    const aggregated = await this.computeLearnedWeightsFromSignals(
      userId,
      activeProfile.learningSince,
    );
    await this.persistProfileLearnedWeights(activeProfile.id, aggregated);
  }

  private async resolveActiveOrSelectedProfile(userId: string, profileId?: string) {
    await this.ensureGeneralProfile(userId);
    if (profileId) {
      return this.prisma.tasteProfile.findFirst({
        where: { id: profileId, userId },
        include: { weights: true },
      });
    }

    const active = await this.prisma.tasteProfile.findFirst({
      where: { userId, isActive: true },
      include: { weights: true },
    });
    if (active) return active;

    return this.prisma.tasteProfile.findFirst({
      where: { userId, kind: 'GENERAL' },
      include: { weights: true },
    });
  }

  private async replenishCandidatesFromTmdb(
    userId: string,
    requestedType: 'ALL' | 'MOVIE' | 'SERIES',
    contentMix: string,
    neededCount: number,
  ): Promise<number> {
    if (!this.tmdb.isConfigured() || neededCount <= 0) {
      return 0;
    }

    const typesToSync: ContentType[] =
      requestedType === 'MOVIE'
        ? ['MOVIE']
        : requestedType === 'SERIES'
          ? ['SERIES']
          : contentMix === 'PRIORITIZE_SERIES'
            ? ['SERIES', 'MOVIE']
            : ['MOVIE', 'SERIES'];

    const targetSync = Math.max(neededCount, 8);
    let totalSynced = 0;

    try {
      for (const contentType of typesToSync) {
        if (totalSynced >= targetSync) break;

        const cursorKey = `${userId}:${contentType}`;
        const startPage = this.discoverPageCursor.get(cursorKey) ?? 1;
        const maxPage = Math.min(500, startPage + 7);

        for (let page = startPage; page <= maxPage && totalSynced < targetSync; page += 1) {
          const discoverRes = await this.tmdb.discover(contentType, {
            sort_by: 'popularity.desc',
            'vote_count.gte': 30,
            page,
          });
          if (!discoverRes?.results?.length) break;

          const pageTmdbIds = discoverRes.results.map((r) => r.id);
          const existing = await this.prisma.content.findMany({
            where: { type: contentType, tmdbId: { in: pageTmdbIds } },
            select: { tmdbId: true },
          });
          const existingSet = new Set(existing.map((e) => e.tmdbId));
          const missingIds = pageTmdbIds.filter((id) => !existingSet.has(id));
          const idsToSync = missingIds.slice(0, targetSync - totalSynced);

          for (let i = 0; i < idsToSync.length && totalSynced < targetSync; i += 4) {
            const chunk = idsToSync.slice(i, i + 4);
            const outcomes = await Promise.allSettled(
              chunk.map((tmdbId) =>
                this.catalogService.syncFromTmdb(contentType, tmdbId, {
                  skipEpisodes: true,
                }),
              ),
            );
            for (const outcome of outcomes) {
              if (outcome.status === 'fulfilled') {
                totalSynced += 1;
              }
            }
          }

          const exhausted =
            typeof discoverRes.total_pages === 'number' &&
            page >= Math.min(discoverRes.total_pages, 500);
          if (exhausted) {
            this.discoverPageCursor.set(cursorKey, 1);
            break;
          }

          this.discoverPageCursor.set(
            cursorKey,
            missingIds.length <= idsToSync.length ? page + 1 : page,
          );
        }
      }
    } catch (err) {
      this.logger.debug(
        `Sincronização complementar de recomendações via TMDB ignorada: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    return totalSynced;
  }

  private async hydrateBatchResponse(
    userId: string,
    batch: RecommendationBatch,
    profileUsed: { id: string; kind: string; name: string | null },
    settings: {
      smartEnabled: boolean;
      languageContent: string;
      skipReappearDays: number;
      maxCertificationMovie: number | null;
      maxCertificationSeries: number | null;
      recommendationSectionLayout?: unknown;
    },
    requestedLimit?: number,
  ) {
    const skipCutoff = new Date(
      Date.now() - settings.skipReappearDays * 24 * 60 * 60 * 1000,
    );
    const irrelevantCooldownDays = Math.max(1, settings.skipReappearDays);
    const irrelevantCutoff = new Date(
      Date.now() - irrelevantCooldownDays * 24 * 60 * 60 * 1000,
    );

    const [recs, blocks, excludedUserContents, excludedUserSeries, irrelevantRows, recentSkips] =
      await Promise.all([
        this.prisma.recommendation.findMany({
          where: { batchId: batch.id },
          include: {
            content: {
              select: {
                id: true,
                type: true,
                status: true,
                releaseDate: true,
                effectiveBrAge: true,
                genres: { select: { genreId: true } },
                credits: { select: { personId: true } },
                franchises: { select: { franchiseId: true } },
              },
            },
          },
          orderBy: [{ section: 'asc' }, { rank: 'asc' }],
        }),
        this.prisma.blockedEntity.findMany({ where: { userId } }),
        this.prisma.userContent.findMany({
          where: {
            userId,
            OR: [{ isWatched: true }, { inWishlist: true }],
          },
          select: { contentId: true },
        }),
        this.prisma.userSeries.findMany({
          where: {
            userId,
            status: { in: ['WATCHING', 'PAUSED', 'COMPLETED'] },
          },
          select: { seriesId: true },
        }),
        this.prisma.recommendationFeedback.findMany({
          where: {
            userId,
            value: 'IRRELEVANT',
            createdAt: { gt: irrelevantCutoff },
          },
          select: { contentId: true },
        }),
        this.prisma.swipe.findMany({
          where: {
            userId,
            action: 'SKIP',
            undoneAt: null,
            createdAt: { gt: skipCutoff },
          },
          select: { contentId: true },
        }),
      ]);

    const blockedContentIds = new Set(
      blocks.map((b) => b.contentId).filter((v): v is number => v !== null),
    );
    const blockedPersonIds = new Set(
      blocks.map((b) => b.personId).filter((v): v is number => v !== null),
    );
    const blockedFranchiseIds = new Set(
      blocks.map((b) => b.franchiseId).filter((v): v is number => v !== null),
    );
    const excludedContentSet = new Set<number>([
      ...excludedUserContents.map((uc) => uc.contentId),
      ...excludedUserSeries.map((us) => us.seriesId),
      ...irrelevantRows.map((f) => f.contentId),
      ...recentSkips.map((s) => s.contentId),
    ]);

    const visibleRecs = recs.filter((rec) => {
      if (blockedContentIds.has(rec.contentId)) return false;
      if (excludedContentSet.has(rec.contentId)) return false;
      if (rec.content.genres && hasExcludedRealityGenre(rec.content.genres.map((g) => g.genreId))) {
        return false;
      }
      if (isContentUnreleased(rec.content.status, rec.content.releaseDate)) return false;
      if (rec.content.credits.some((c) => blockedPersonIds.has(c.personId))) return false;
      if (rec.content.franchises.some((f) => blockedFranchiseIds.has(f.franchiseId))) return false;
      return isCandidateAllowedByBrAgeCap(
        rec.content.type,
        rec.content.effectiveBrAge,
        settings.maxCertificationMovie,
        settings.maxCertificationSeries,
      );
    });

    const visibleContentIds = visibleRecs.map((r) => r.contentId);
    const [cardMap, feedbackRows] = await Promise.all([
      loadContentCardMap(
        this.prisma,
        visibleContentIds,
        userId,
        settings.languageContent,
      ),
      visibleContentIds.length > 0
        ? this.prisma.recommendationFeedback.findMany({
            where: { userId, contentId: { in: visibleContentIds } },
            select: { contentId: true, value: true },
          })
        : Promise.resolve([]),
    ]);
    const feedbackMap = new Map(feedbackRows.map((f) => [f.contentId, f.value]));

    const defaultSectionOrder = [
      'BEST_MATCH',
      'BECAUSE_YOU_LIKED',
      'EXPLORE_GENRES',
      'HIDDEN_GEMS',
      'SOCIAL_AFFINITY',
      'COMMUNITY_DISCOVERY',
    ];
    const layoutObj =
      settings.recommendationSectionLayout &&
      typeof settings.recommendationSectionLayout === 'object' &&
      !Array.isArray(settings.recommendationSectionLayout)
        ? (settings.recommendationSectionLayout as { order?: unknown; hidden?: unknown })
        : null;
    const hiddenSet = new Set(
      Array.isArray(layoutObj?.hidden)
        ? layoutObj.hidden.filter((v): v is string => typeof v === 'string')
        : [],
    );
    const customOrder = Array.isArray(layoutObj?.order)
      ? layoutObj.order.filter((v): v is string => typeof v === 'string')
      : [];
    const sectionOrder = [
      ...customOrder,
      ...defaultSectionOrder.filter((k) => !customOrder.includes(k)),
    ];
    const sectionsMap = new Map<
      string,
      Array<{
        id: string;
        contentId: number;
        section: string;
        rank: number;
        score: number;
        level: string;
        factors: unknown;
        flags: unknown;
        feedback: 'RELEVANT' | 'IRRELEVANT' | null;
        content: NonNullable<ReturnType<typeof cardMap.get>>;
      }>
    >();

    for (const rec of visibleRecs) {
      const card = cardMap.get(rec.contentId);
      if (!card) continue;
      const list = sectionsMap.get(rec.section) ?? [];
      list.push({
        id: rec.id,
        contentId: rec.contentId,
        section: rec.section,
        rank: rec.rank,
        score: rec.score,
        level: rec.level,
        factors: rec.factors,
        flags: rec.flags,
        feedback: feedbackMap.get(rec.contentId) ?? null,
        content: card,
      });
      sectionsMap.set(rec.section, list);
    }

    const orderedKeys = [
      ...sectionOrder.filter((k) => sectionsMap.has(k) && !hiddenSet.has(k)),
      ...[...sectionsMap.keys()].filter((k) => !sectionOrder.includes(k) && !hiddenSet.has(k)),
    ];

    const sections = orderedKeys.map((key) => ({
      key,
      title: SECTION_TITLES[key] ?? key,
      items: (sectionsMap.get(key) ?? []).sort((a, b) => a.rank - b.rank),
    }));

    const totalItems = sections.reduce((sum, s) => sum + s.items.length, 0);
    let emptyMessage: string | null = null;
    if (totalItems === 0) {
      emptyMessage =
        'Nenhum título novo disponível após aplicar suas exclusões (assistidos, Watchlist, séries em andamento, pulados, bloqueios e recomendações recentes). Tente limpar o histórico ou ajustar suas preferências.';
    } else if (requestedLimit !== undefined && totalItems < requestedLimit) {
      emptyMessage = `Exibindo ${totalItems} de ${requestedLimit} títulos solicitados: os demais candidatos já foram assistidos, salvos na Watchlist, pulados, bloqueados ou recomendados recentemente.`;
    }

    return {
      batchId: batch.id,
      createdAt: batch.createdAt.toISOString(),
      smartEnabled: settings.smartEnabled,
      profileUsed: {
        id: profileUsed.id,
        kind: profileUsed.kind,
        name: profileUsed.name,
      },
      sections,
      totalItems,
      emptyMessage,
    };
  }

  async getRecommendations(userId: string) {
    const [settings, latestBatch, profile] = await Promise.all([
      this.prisma.userSettings.upsert({
        where: { userId },
        update: {},
        create: { userId },
      }),
      this.prisma.recommendationBatch.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      }),
      this.resolveActiveOrSelectedProfile(userId),
    ]);

    if (!latestBatch) {
      return this.generateRecommendations(userId, { type: 'ALL', limit: 24 });
    }

    const profileUsed = profile ?? (await this.ensureGeneralProfile(userId));
    return this.hydrateBatchResponse(userId, latestBatch, profileUsed, settings);
  }

  async generateRecommendations(userId: string, dto: GenerateRecommendationsDto) {
    const profile = await this.resolveActiveOrSelectedProfile(userId, dto.profileId);
    if (!profile) {
      throw new NotFoundException('Perfil de gosto não encontrado.');
    }

    const settings = await this.prisma.userSettings.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });

    // Atualiza dinamicamente os pesos aprendidos com base nos sinais reais mais recentes (1..6, liked, sessões, temporadas, episódios, swipes, feedbacks)
    // respeitando learningSince (RF175) e preservando manualWeight (RF097).
    let activeWeights = profile.weights;
    if (settings.learningEnabled) {
      const aggregated = await this.computeLearnedWeightsFromSignals(userId, profile.learningSince);
      activeWeights = await this.persistProfileLearnedWeights(profile.id, aggregated);
    }

    const skipCutoff = new Date(
      Date.now() - settings.skipReappearDays * 24 * 60 * 60 * 1000,
    );
    const irrelevantCooldownDays = Math.max(1, settings.skipReappearDays);
    const irrelevantCutoff = new Date(
      Date.now() - irrelevantCooldownDays * 24 * 60 * 60 * 1000,
    );
    const recentRecCutoff = new Date(
      Date.now() - RECENT_RECOMMENDATION_DAYS * 24 * 60 * 60 * 1000,
    );

    const [
      blocks,
      genrePrefs,
      userContents,
      userSeriesList,
      feedbacks,
      recentSkips,
      recentBatches,
    ] = await Promise.all([
      this.prisma.blockedEntity.findMany({ where: { userId } }),
      this.prisma.userGenrePreference.findMany({ where: { userId } }),
      this.prisma.userContent.findMany({
        where: { userId },
        select: { contentId: true, isWatched: true, inWishlist: true },
      }),
      this.prisma.userSeries.findMany({
        where: {
          userId,
          status: { in: ['WATCHING', 'PAUSED', 'COMPLETED', 'ABANDONED'] },
        },
        select: { seriesId: true, status: true },
      }),
      this.prisma.recommendationFeedback.findMany({
        where: {
          userId,
          value: 'IRRELEVANT',
          createdAt: { gt: irrelevantCutoff },
        },
        select: { contentId: true },
      }),
      this.prisma.swipe.findMany({
        where: {
          userId,
          action: 'SKIP',
          undoneAt: null,
          createdAt: { gt: skipCutoff },
        },
        select: { contentId: true },
      }),
      this.prisma.recommendationBatch.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: RECENT_BATCH_LOOKBACK_COUNT,
        select: { id: true },
      }),
    ]);

    const recentBatchIds = recentBatches.map((b) => b.id);
    const recentRecommendations = await this.prisma.recommendation.findMany({
      where: {
        batch: {
          userId,
          OR: [
            ...(recentBatchIds.length > 0 ? [{ id: { in: recentBatchIds } }] : []),
            { createdAt: { gte: recentRecCutoff } },
          ],
        },
      },
      select: { contentId: true },
      distinct: ['contentId'],
    });

    const blockedContentIds = blocks
      .map((b) => b.contentId)
      .filter((v): v is number => v !== null);
    const blockedPersonIds = blocks
      .map((b) => b.personId)
      .filter((v): v is number => v !== null);
    const blockedFranchiseIds = blocks
      .map((b) => b.franchiseId)
      .filter((v): v is number => v !== null);

    const watchedContentIds = userContents
      .filter((uc) => uc.isWatched)
      .map((uc) => uc.contentId);
    const wishlistContentIds = userContents
      .filter((uc) => uc.inWishlist)
      .map((uc) => uc.contentId);
    const activeOrCompletedSeriesIds = userSeriesList
      .filter((s) => s.status === 'WATCHING' || s.status === 'PAUSED' || s.status === 'COMPLETED')
      .map((s) => s.seriesId);
    const abandonedSet = new Set(
      userSeriesList.filter((s) => s.status === 'ABANDONED').map((s) => s.seriesId),
    );
    const irrelevantIds = feedbacks.map((f) => f.contentId);
    const recentSkipIds = recentSkips.map((s) => s.contentId);
    const recentRecommendedIds = recentRecommendations.map((r) => r.contentId);

    const excludedContentIds = [
      ...new Set([
        ...blockedContentIds,
        ...watchedContentIds,
        ...wishlistContentIds,
        ...activeOrCompletedSeriesIds,
        ...irrelevantIds,
        ...recentSkipIds,
        ...recentRecommendedIds,
      ]),
    ];

    const todayUtcEnd = new Date();
    todayUtcEnd.setUTCHours(23, 59, 59, 999);

    const movieBranch: Prisma.ContentWhereInput = {
      type: 'MOVIE',
      ...(settings.maxCertificationMovie !== null
        ? { effectiveBrAge: { not: null, lte: settings.maxCertificationMovie } }
        : {}),
    };
    const seriesBranch: Prisma.ContentWhereInput = {
      type: 'SERIES',
      ...(settings.maxCertificationSeries !== null
        ? { effectiveBrAge: { not: null, lte: settings.maxCertificationSeries } }
        : {}),
    };

    const and: Prisma.ContentWhereInput[] = [
      EXCLUDED_REALITY_VARIETY_WHERE,
      { status: { notIn: ['RUMORED', 'PLANNED', 'IN_PRODUCTION', 'POST_PRODUCTION'] } },
      { OR: [{ releaseDate: null }, { releaseDate: { lte: todayUtcEnd } }] },
    ];
    if (dto.type === 'MOVIE') and.push(movieBranch);
    else if (dto.type === 'SERIES') and.push(seriesBranch);
    else and.push({ OR: [movieBranch, seriesBranch] });

    if (excludedContentIds.length > 0) {
      and.push({ id: { notIn: excludedContentIds } });
    }
    if (blockedPersonIds.length > 0) {
      and.push({ credits: { none: { personId: { in: blockedPersonIds } } } });
    }
    if (blockedFranchiseIds.length > 0) {
      and.push({ franchises: { none: { franchiseId: { in: blockedFranchiseIds } } } });
    }

    const candidateInclude = {
      translations: true,
      genres: { include: { genre: true } },
      credits: {
        where: { role: { in: ['DIRECTOR', 'CREATOR', 'ACTOR'] } },
        orderBy: { castOrder: 'asc' as const },
        take: 5,
        include: { person: { select: { id: true, name: true } } },
      },
      franchises: { include: { franchise: { select: { id: true, name: true } } } },
      keywords: { take: 5, include: { keyword: { select: { id: true, name: true } } } },
    } satisfies Prisma.ContentInclude;

    const queryEligibleCandidates = async () => {
      const [popularCandidates, hiddenGemCandidates] = await Promise.all([
        this.prisma.content.findMany({
          where: { AND: and },
          include: candidateInclude,
          orderBy: [{ tmdbPopularity: 'desc' }, { id: 'asc' }],
          take: Math.max(dto.limit * 5, 150),
        }),
        this.prisma.content.findMany({
          where: {
            AND: [
              ...and,
              { tmdbRating: { gte: 7.0 } },
              { OR: [{ tmdbPopularity: { lte: 25 } }, { tmdbVoteCount: { lt: 500 } }] },
            ],
          },
          include: candidateInclude,
          orderBy: [{ tmdbRating: 'desc' }, { tmdbPopularity: 'asc' }, { id: 'asc' }],
          take: 40,
        }),
      ]);

      const candidateById = new Map<number, (typeof popularCandidates)[number]>();
      for (const c of [...popularCandidates, ...hiddenGemCandidates]) {
        if (isContentUnreleased(c.status, c.releaseDate)) continue;
        if (!candidateById.has(c.id)) candidateById.set(c.id, c);
      }
      return [...candidateById.values()];
    };

    let rawCandidates = await queryEligibleCandidates();

    if (rawCandidates.length < dto.limit && this.tmdb.isConfigured()) {
      const synced = await this.replenishCandidatesFromTmdb(
        userId,
        dto.type,
        settings.contentMix,
        dto.limit - rawCandidates.length,
      );
      if (synced > 0) {
        rawCandidates = await queryEligibleCandidates();
      }
    }

    const excludedSet = new Set(excludedContentIds);
    const [socialAffinityMap, traktRelatedMap] = await Promise.all([
      this.computeSocialAffinityMap(userId, excludedSet),
      this.collectTraktComplementaryCandidates(userId, excludedSet, dto.type),
    ]);

    const extraCandidateIds = [
      ...new Set([...socialAffinityMap.keys(), ...traktRelatedMap.keys()]),
    ].filter((cid) => !excludedSet.has(cid) && !rawCandidates.some((c) => c.id === cid));

    if (extraCandidateIds.length > 0) {
      const extraRows = await this.prisma.content.findMany({
        where: {
          AND: [...and, { id: { in: extraCandidateIds } }],
        },
        include: candidateInclude,
      });
      for (const extra of extraRows ?? []) {
        if (!isContentUnreleased(extra.status, extra.releaseDate)) {
          rawCandidates.push(extra);
        }
      }
    }

    const { labels: labelMap } = await this.resolveWeightLabels(activeWeights);
    const engineWeights: EngineWeightEntry[] = activeWeights.map((w) => ({
      dimension: w.dimension,
      refKey: w.refKey,
      label: labelMap.get(`${w.dimension}:${w.refKey}`) ?? w.refKey,
      effectiveWeight: w.manualWeight ?? w.learnedWeight,
    }));

    const engineCandidates: EngineCandidate[] = rawCandidates.map((c) => {
      const genreNames = new Map<number, string>();
      const genreIds: number[] = [];
      for (const g of c.genres) {
        genreIds.push(g.genreId);
        genreNames.set(g.genreId, g.genre.name);
      }

      const personNames = new Map<number, string>();
      const personIds: number[] = [];
      for (const cr of c.credits) {
        personIds.push(cr.personId);
        personNames.set(cr.personId, cr.person.name);
      }

      const franchiseNames = new Map<number, string>();
      const franchiseIds: number[] = [];
      for (const f of c.franchises) {
        franchiseIds.push(f.franchiseId);
        franchiseNames.set(f.franchiseId, f.franchise.name);
      }

      const keywordNames = new Map<number, string>();
      const keywordIds: number[] = [];
      for (const k of c.keywords) {
        keywordIds.push(k.keywordId);
        keywordNames.set(k.keywordId, k.keyword.name);
      }

      const ptTitle = c.translations.find(
        (t) => t.language.toLowerCase() === settings.languageContent.toLowerCase(),
      )?.title;
      const socialSignal = socialAffinityMap.get(c.id);

      return {
        id: c.id,
        type: c.type,
        title: ptTitle ?? c.originalTitle,
        releaseYear: c.releaseYear,
        originCountries: c.originCountries,
        originalLanguage: c.originalLanguage,
        tmdbRating: c.tmdbRating,
        tmdbVoteCount: c.tmdbVoteCount,
        tmdbPopularity: c.tmdbPopularity,
        traktRating: c.traktRating ?? null,
        traktVotes: c.traktVotes ?? null,
        traktWatchers: c.traktWatchers ?? null,
        imdbRating: c.imdbRating,
        socialAffinityScore: socialSignal?.score ?? 0,
        socialSupporterCount: socialSignal?.supporterCount ?? 0,
        traktRecommendedFromTitle: traktRelatedMap.get(c.id) ?? null,
        effectiveBrAge: c.effectiveBrAge,
        genreIds,
        genreNames,
        personIds,
        personNames,
        franchiseIds,
        franchiseNames,
        keywordIds,
        keywordNames,
        abandonedSeries: abandonedSet.has(c.id),
      };
    });

    const scored = scoreCandidatesDeterministically({
      candidates: engineCandidates,
      weights: engineWeights,
      settings,
      genrePreferences: genrePrefs.map((gp) => ({ genreId: gp.genreId, mode: gp.mode })),
      limit: dto.limit,
    });

    const batch = await this.prisma.$transaction(async (tx) => {
      const createdBatch = await tx.recommendationBatch.create({
        data: { userId },
      });

      if (scored.length > 0) {
        await tx.recommendation.createMany({
          data: scored.map((s) => ({
            batchId: createdBatch.id,
            contentId: s.contentId,
            section: s.section,
            rank: s.rank,
            score: s.score,
            level: s.level,
            factors: s.factors as unknown as Prisma.InputJsonValue,
            flags:
              Object.keys(s.flags).length > 0
                ? (s.flags as unknown as Prisma.InputJsonValue)
                : Prisma.DbNull,
          })),
        });
      }

      return createdBatch;
    });

    return this.hydrateBatchResponse(userId, batch, profile, settings, dto.limit);
  }

  async drawRecommendation(userId: string, dto: DrawRecommendationDto) {
    let data = await this.getRecommendations(userId);
    const excludeSet = new Set(dto.excludeContentIds ?? []);

    const filterItems = (sections: typeof data.sections) => {
      const seen = new Set<number>();
      const out: Array<(typeof sections)[number]['items'][number]['content']> = [];
      for (const section of sections) {
        for (const rec of section.items) {
          const c = rec.content;
          if (!c || seen.has(c.id) || excludeSet.has(c.id)) continue;
          seen.add(c.id);
          if (dto.type !== 'ALL' && c.type !== dto.type) continue;
          if (
            dto.genreIds &&
            dto.genreIds.length > 0 &&
            !c.genres.some((g) => dto.genreIds!.includes(g.id))
          ) {
            continue;
          }
          if (
            dto.maxBrAge !== undefined &&
            (c.effectiveBrAge === null || c.effectiveBrAge > dto.maxBrAge)
          ) {
            continue;
          }
          if (
            dto.maxRuntimeMinutes !== undefined &&
            (c.runtimeMinutes === null || c.runtimeMinutes > dto.maxRuntimeMinutes)
          ) {
            continue;
          }
          out.push(c);
        }
      }
      return out;
    };

    let candidates = filterItems(data.sections);
    if (candidates.length === 0) {
      const now = new Date();
      const [
        userSettings,
        blocks,
        excludedUserContents,
        excludedUserSeries,
        recentSkips,
        irrelevantFeedbacks,
      ] = await Promise.all([
        this.prisma.userSettings.findUnique({
          where: { userId },
          select: {
            maxCertificationMovie: true,
            maxCertificationSeries: true,
            skipReappearDays: true,
          },
        }),
        this.prisma.blockedEntity.findMany({
          where: { userId },
          select: { contentId: true, personId: true, franchiseId: true },
        }),
        this.prisma.userContent.findMany({
          where: { userId, OR: [{ isWatched: true }, { inWishlist: true }] },
          select: { contentId: true },
        }),
        this.prisma.userSeries.findMany({
          where: { userId },
          select: { seriesId: true },
        }),
        this.prisma.swipe.findMany({
          where: { userId, action: 'SKIP', undoneAt: null },
          select: { contentId: true, createdAt: true },
        }),
        this.prisma.recommendationFeedback.findMany({
          where: { userId, value: 'IRRELEVANT' },
          select: { contentId: true },
        }),
      ]);
      const skipCutoff = new Date(
        now.getTime() - (userSettings?.skipReappearDays ?? 30) * 24 * 60 * 60 * 1000,
      );
      const blockedContentIds = blocks
        .map((b) => b.contentId)
        .filter((v): v is number => v !== null);
      const blockedPersonIds = blocks
        .map((b) => b.personId)
        .filter((v): v is number => v !== null);
      const blockedFranchiseIds = blocks
        .map((b) => b.franchiseId)
        .filter((v): v is number => v !== null);
      const allExcluded = Array.from(
        new Set([
          ...excludeSet,
          ...blockedContentIds,
          ...excludedUserContents.map((uc) => uc.contentId),
          ...excludedUserSeries.map((us) => us.seriesId),
          ...recentSkips.filter((s) => s.createdAt > skipCutoff).map((s) => s.contentId),
          ...irrelevantFeedbacks.map((f) => f.contentId),
        ]),
      );

      const movieCap =
        dto.maxBrAge !== undefined
          ? Math.min(dto.maxBrAge, userSettings?.maxCertificationMovie ?? dto.maxBrAge)
          : (userSettings?.maxCertificationMovie ?? null);
      const seriesCap =
        dto.maxBrAge !== undefined
          ? Math.min(dto.maxBrAge, userSettings?.maxCertificationSeries ?? dto.maxBrAge)
          : (userSettings?.maxCertificationSeries ?? null);

      const andWhere: Prisma.ContentWhereInput[] = [
        EXCLUDED_REALITY_VARIETY_WHERE,
        {
          OR: [
            { releaseDate: { lte: now } },
            { status: { in: ['RELEASED', 'RETURNING', 'ENDED'] } },
          ],
        },
      ];
      if (dto.type === 'MOVIE') {
        andWhere.push({
          type: 'MOVIE',
          ...(movieCap !== null ? { effectiveBrAge: { not: null, lte: movieCap } } : {}),
        });
      } else if (dto.type === 'SERIES') {
        andWhere.push({
          type: 'SERIES',
          ...(seriesCap !== null ? { effectiveBrAge: { not: null, lte: seriesCap } } : {}),
        });
      } else {
        andWhere.push({
          OR: [
            {
              type: 'MOVIE',
              ...(movieCap !== null ? { effectiveBrAge: { not: null, lte: movieCap } } : {}),
            },
            {
              type: 'SERIES',
              ...(seriesCap !== null ? { effectiveBrAge: { not: null, lte: seriesCap } } : {}),
            },
          ],
        });
      }
      if (dto.genreIds && dto.genreIds.length > 0) {
        andWhere.push({ genres: { some: { genreId: { in: dto.genreIds } } } });
      }
      if (dto.maxRuntimeMinutes !== undefined) {
        andWhere.push({ runtimeMinutes: { not: null, lte: dto.maxRuntimeMinutes } });
      }
      if (allExcluded.length > 0) {
        andWhere.push({ id: { notIn: allExcluded } });
      }
      if (blockedPersonIds.length > 0) {
        andWhere.push({ credits: { none: { personId: { in: blockedPersonIds } } } });
      }
      if (blockedFranchiseIds.length > 0) {
        andWhere.push({ franchises: { none: { franchiseId: { in: blockedFranchiseIds } } } });
      }
      const fallbackRows = await this.prisma.content.findMany({
        where: { AND: andWhere },
        select: { id: true },
        orderBy: [{ tmdbPopularity: 'desc' }, { tmdbRating: 'desc' }],
        take: 36,
      });
      if (fallbackRows.length > 0) {
        const cardMap = await loadContentCardMap(
          this.prisma,
          fallbackRows.map((r) => r.id),
          userId,
        );
        candidates = fallbackRows
          .map((r) => cardMap.get(r.id))
          .filter((c): c is NonNullable<typeof c> => Boolean(c));
      }
    }
    if (candidates.length === 0) {
      return { item: null, totalCandidates: 0 };
    }
    const chosen = candidates[randomInt(candidates.length)] ?? candidates[0];
    return {
      item: chosen,
      totalCandidates: candidates.length,
    };
  }

  async submitFeedback(userId: string, dto: RecommendationFeedbackDto) {
    const content = await this.prisma.content.findUnique({
      where: { id: dto.contentId },
      select: {
        id: true,
        genres: { select: { genreId: true } },
        credits: {
          where: { role: { in: ['DIRECTOR', 'CREATOR', 'ACTOR'] } },
          orderBy: { castOrder: 'asc' },
          take: 5,
          select: { personId: true },
        },
        franchises: { select: { franchiseId: true } },
      },
    });
    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }

    if (dto.recommendationId) {
      const rec = await this.prisma.recommendation.findFirst({
        where: {
          id: dto.recommendationId,
          batch: { userId },
        },
        select: { id: true },
      });
      if (!rec) {
        throw new NotFoundException('Recomendação informada não encontrada.');
      }
    }

    const settings = await this.prisma.userSettings.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });

    const feedback = await this.prisma.$transaction(async (tx) => {
      const previous = await tx.recommendationFeedback.findUnique({
        where: { userId_contentId: { userId, contentId: dto.contentId } },
        select: { value: true },
      });

      const saved = await tx.recommendationFeedback.upsert({
        where: {
          userId_contentId: { userId, contentId: dto.contentId },
        },
        update: {
          value: dto.value,
          recommendationId: dto.recommendationId ?? null,
          createdAt: new Date(),
        },
        create: {
          userId,
          contentId: dto.contentId,
          recommendationId: dto.recommendationId ?? null,
          value: dto.value,
        },
      });

      const oldBase = previous ? (previous.value === 'RELEVANT' ? 0.6 : -0.7) : 0;
      const newBase = dto.value === 'RELEVANT' ? 0.6 : -0.7;
      const netDelta = Number((newBase - oldBase).toFixed(4));

      if (settings.learningEnabled && netDelta !== 0) {
        const activeProfile =
          (await tx.tasteProfile.findFirst({
            where: { userId, isActive: true },
            select: { id: true },
          })) ??
          (await tx.tasteProfile.findFirst({
            where: { userId, kind: 'GENERAL' },
            select: { id: true },
          }));

        if (activeProfile) {
          const signals: Array<{ dimension: TasteDimension; refKey: string; delta: number }> = [];

          for (const g of content.genres) {
            signals.push({ dimension: 'GENRE', refKey: String(g.genreId), delta: netDelta });
          }
          for (const c of content.credits) {
            signals.push({
              dimension: 'PERSON',
              refKey: String(c.personId),
              delta: netDelta * 0.5,
            });
          }
          for (const f of content.franchises) {
            signals.push({
              dimension: 'FRANCHISE',
              refKey: String(f.franchiseId),
              delta: netDelta * 1.2,
            });
          }

          for (const sig of signals) {
            await tx.tasteWeight.upsert({
              where: {
                profileId_dimension_refKey: {
                  profileId: activeProfile.id,
                  dimension: sig.dimension,
                  refKey: sig.refKey,
                },
              },
              update: {
                learnedWeight: { increment: sig.delta },
              },
              create: {
                profileId: activeProfile.id,
                dimension: sig.dimension,
                refKey: sig.refKey,
                learnedWeight: sig.delta,
              },
            });
          }
        }
      }

      return saved;
    });

    return {
      ok: true,
      cooldownDays: Math.max(1, settings.skipReappearDays),
      feedback: {
        id: feedback.id,
        contentId: feedback.contentId,
        recommendationId: feedback.recommendationId,
        value: feedback.value,
        createdAt: feedback.createdAt.toISOString(),
      },
    };
  }

  async deleteFeedback(userId: string, contentId: number) {
    const [settings, content] = await Promise.all([
      this.prisma.userSettings.findUnique({ where: { userId }, select: { learningEnabled: true } }),
      this.prisma.content.findUnique({
        where: { id: contentId },
        select: {
          id: true,
          genres: { select: { genreId: true } },
          credits: {
            where: { role: { in: ['DIRECTOR', 'CREATOR', 'ACTOR'] } },
            orderBy: { castOrder: 'asc' },
            take: 5,
            select: { personId: true },
          },
          franchises: { select: { franchiseId: true } },
        },
      }),
    ]);

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.recommendationFeedback.findUnique({
        where: { userId_contentId: { userId, contentId } },
        select: { value: true },
      });
      if (!existing) return;

      await tx.recommendationFeedback.delete({
        where: { userId_contentId: { userId, contentId } },
      });

      if (settings?.learningEnabled && content) {
        const activeProfile =
          (await tx.tasteProfile.findFirst({
            where: { userId, isActive: true },
            select: { id: true },
          })) ??
          (await tx.tasteProfile.findFirst({
            where: { userId, kind: 'GENERAL' },
            select: { id: true },
          }));

        if (activeProfile) {
          const revertDelta = existing.value === 'RELEVANT' ? -0.6 : 0.7;
          const signals: Array<{ dimension: TasteDimension; refKey: string; delta: number }> = [];
          for (const g of content.genres) {
            signals.push({ dimension: 'GENRE', refKey: String(g.genreId), delta: revertDelta });
          }
          for (const c of content.credits) {
            signals.push({
              dimension: 'PERSON',
              refKey: String(c.personId),
              delta: revertDelta * 0.5,
            });
          }
          for (const f of content.franchises) {
            signals.push({
              dimension: 'FRANCHISE',
              refKey: String(f.franchiseId),
              delta: revertDelta * 1.2,
            });
          }

          for (const sig of signals) {
            await tx.tasteWeight.updateMany({
              where: {
                profileId: activeProfile.id,
                dimension: sig.dimension,
                refKey: sig.refKey,
              },
              data: {
                learnedWeight: { increment: sig.delta },
              },
            });
          }
        }
      }
    });

    return { ok: true };
  }

  async deleteHistoryBatch(userId: string, batchId: string) {
    const res = await this.prisma.recommendationBatch.deleteMany({
      where: { id: batchId, userId },
    });
    if (res.count === 0) {
      throw new NotFoundException('Lote de recomendações não encontrado.');
    }
    return { ok: true, batchId };
  }

  async clearHistory(userId: string) {
    await this.prisma.recommendationBatch.deleteMany({
      where: { userId },
    });
    return { ok: true };
  }

  async getHistory(userId: string) {
    const batches = await this.prisma.recommendationBatch.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: {
        _count: { select: { recommendations: true } },
      },
    });

    return {
      items: batches.map((b) => ({
        batchId: b.id,
        createdAt: b.createdAt.toISOString(),
        count: b._count.recommendations,
      })),
    };
  }
}
