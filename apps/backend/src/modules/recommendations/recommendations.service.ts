import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  type RecommendationBatch,
  type TasteDimension,
  type TasteProfile,
} from '@cinematch/database';
import { loadContentCardMap } from '../../common/content-card-loader';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  CreateTasteProfileDto,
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

@Injectable()
export class RecommendationsService {
  constructor(private readonly prisma: PrismaService) {}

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
  ): Promise<Map<string, string>> {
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
            select: { id: true, name: true },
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
    for (const g of genres) labels.set(`GENRE:${g.id}`, g.name);
    for (const p of persons) labels.set(`PERSON:${p.id}`, p.name);
    for (const f of franchises) labels.set(`FRANCHISE:${f.id}`, f.name);
    for (const k of keywords) labels.set(`KEYWORD:${k.id}`, k.name);
    return labels;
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

    const labelMap = await this.resolveWeightLabels(profile.weights);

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
        await tx.tasteWeight.upsert({
          where: {
            profileId_dimension_refKey: {
              profileId,
              dimension: w.dimension,
              refKey: w.refKey,
            },
          },
          update: {
            manualWeight: w.manualWeight,
          },
          create: {
            profileId,
            dimension: w.dimension,
            refKey: w.refKey,
            learnedWeight: 0,
            manualWeight: w.manualWeight,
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

  async recomputeTasteProfile(userId: string, profileId: string) {
    const profile = await this.getOwnedProfileOrThrow(userId, profileId);
    const learningSince = profile.learningSince;

    const [userContents, swipes, episodeRatings, feedbacks] = await Promise.all([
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

    for (const uc of userContents) {
      const eventDate =
        uc.ratedAt ??
        uc.favoriteAddedAt ??
        uc.wishlistAddedAt ??
        uc.watchedAddedAt ??
        uc.updatedAt;
      if (learningSince && eventDate < learningSince) {
        continue;
      }

      if (typeof uc.rating === 'number') {
        addContentDelta(uc.contentId, (uc.rating - 3) * 0.5);
      } else if (uc.liked === true || uc.isFavorite) {
        addContentDelta(uc.contentId, 0.8);
      } else if (uc.liked === false) {
        addContentDelta(uc.contentId, -0.8);
      } else if (uc.inWishlist) {
        addContentDelta(uc.contentId, 0.4);
      }
    }

    for (const sw of swipes) {
      if (sw.action === 'WATCHED_LIKED') addContentDelta(sw.contentId, 0.5);
      else if (sw.action === 'WISHLIST') addContentDelta(sw.contentId, 0.25);
      else if (sw.action === 'WATCHED_DISLIKED') addContentDelta(sw.contentId, -0.4);
    }

    for (const ep of episodeRatings) {
      if (typeof ep.rating === 'number') {
        addContentDelta(ep.episode.season.seriesId, (ep.rating - 3) * 0.25);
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

    await this.prisma.$transaction(async (tx) => {
      await tx.tasteWeight.updateMany({
        where: { profileId },
        data: { learnedWeight: 0 },
      });

      for (const entry of aggregated.values()) {
        await tx.tasteWeight.upsert({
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
            reason: 'RECOMPUTE',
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

  private async hydrateBatchResponse(
    userId: string,
    batch: RecommendationBatch,
    profileUsed: { id: string; kind: string; name: string | null },
    settings: {
      smartEnabled: boolean;
      languageContent: string;
      maxCertificationMovie: number | null;
      maxCertificationSeries: number | null;
      recommendationSectionLayout?: unknown;
    },
  ) {
    const [recs, blocks] = await Promise.all([
      this.prisma.recommendation.findMany({
        where: { batchId: batch.id },
        include: {
          content: {
            select: {
              id: true,
              type: true,
              effectiveBrAge: true,
              credits: { select: { personId: true } },
              franchises: { select: { franchiseId: true } },
            },
          },
        },
        orderBy: [{ section: 'asc' }, { rank: 'asc' }],
      }),
      this.prisma.blockedEntity.findMany({ where: { userId } }),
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

    const visibleRecs = recs.filter((rec) => {
      if (blockedContentIds.has(rec.contentId)) return false;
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

    const defaultSectionOrder = ['BEST_MATCH', 'BECAUSE_YOU_LIKED', 'EXPLORE_GENRES', 'HIDDEN_GEMS'];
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

    const [settings, blocks, genrePrefs, userContents, abandonedSeries, feedbacks] =
      await Promise.all([
        this.prisma.userSettings.upsert({
          where: { userId },
          update: {},
          create: { userId },
        }),
        this.prisma.blockedEntity.findMany({ where: { userId } }),
        this.prisma.userGenrePreference.findMany({ where: { userId } }),
        this.prisma.userContent.findMany({
          where: { userId },
          select: { contentId: true, isWatched: true, inWishlist: true, rating: true },
        }),
        this.prisma.userSeries.findMany({
          where: { userId, status: 'ABANDONED' },
          select: { seriesId: true },
        }),
        this.prisma.recommendationFeedback.findMany({
          where: { userId, value: 'IRRELEVANT' },
          select: { contentId: true },
        }),
      ]);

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
    const wishlistSet = new Set(
      userContents.filter((uc) => uc.inWishlist).map((uc) => uc.contentId),
    );
    const irrelevantIds = feedbacks.map((f) => f.contentId);
    const abandonedSet = new Set(abandonedSeries.map((s) => s.seriesId));

    const excludedContentIds = [
      ...new Set([
        ...blockedContentIds,
        ...watchedContentIds,
        ...irrelevantIds,
      ]),
    ];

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

    const and: Prisma.ContentWhereInput[] = [];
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

    const wishlistIds = [...wishlistSet];
    const [popularCandidates, wishlistCandidates, hiddenGemCandidates] = await Promise.all([
      this.prisma.content.findMany({
        where: { AND: and },
        include: candidateInclude,
        orderBy: [{ tmdbPopularity: 'desc' }, { id: 'asc' }],
        take: Math.max(dto.limit * 5, 150),
      }),
      wishlistIds.length > 0
        ? this.prisma.content.findMany({
            where: { AND: [...and, { id: { in: wishlistIds } }] },
            include: candidateInclude,
            orderBy: [{ tmdbRating: 'desc' }, { id: 'asc' }],
            take: 50,
          })
        : Promise.resolve([]),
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
    for (const c of [...popularCandidates, ...wishlistCandidates, ...hiddenGemCandidates]) {
      if (!candidateById.has(c.id)) candidateById.set(c.id, c);
    }
    const rawCandidates = [...candidateById.values()];

    const labelMap = await this.resolveWeightLabels(profile.weights);
    const engineWeights: EngineWeightEntry[] = profile.weights.map((w) => ({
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
        imdbRating: c.imdbRating,
        metascore: c.metascore,
        rottenTomatoes: c.rottenTomatoes,
        effectiveBrAge: c.effectiveBrAge,
        genreIds,
        genreNames,
        personIds,
        personNames,
        franchiseIds,
        franchiseNames,
        keywordIds,
        keywordNames,
        inWishlist: wishlistSet.has(c.id),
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

    return this.hydrateBatchResponse(userId, batch, profile, settings);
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
