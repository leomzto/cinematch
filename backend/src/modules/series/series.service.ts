import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, ProductionStatus, SeriesStatus } from '@claquet/database';
import { loadContentCardMap } from '../../common/content-card-loader';
import { resolveLocalizedTranslation } from '../../common/content-helpers';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { TmdbClient } from '../catalog/tmdb.client';
import type {
  PutEpisodeProgressDto,
  PutSeasonRatingDto,
  SeriesListQueryDto,
  UpdateSeriesStatusDto,
} from './series.dto';
import {
  computeDerivedSeriesProgress,
  getTodayUtcDateString,
  isEpisodeAired,
  shouldSeriesAutoComplete,
} from './series.helpers';

@Injectable()
export class SeriesService {
  private readonly logger = new Logger(SeriesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tmdb: TmdbClient,
    private readonly catalogService: CatalogService,
  ) {}

  private async runAutoAbandonCheck(
    userId: string,
    abandonAfterDays: number | null,
    seriesId?: number,
  ): Promise<void> {
    if (abandonAfterDays === null || abandonAfterDays < 1) {
      return;
    }

    const now = new Date();
    const cutoff = new Date(now.getTime() - abandonAfterDays * 24 * 60 * 60 * 1000);

    const staleRows = await this.prisma.userSeries.findMany({
      where: {
        userId,
        status: 'WATCHING',
        lastInteractionAt: { lt: cutoff },
        ...(seriesId !== undefined ? { seriesId } : {}),
      },
      select: { seriesId: true },
    });

    if (staleRows.length === 0) {
      return;
    }

    await this.prisma.$transaction(async (tx) => {
      for (const row of staleRows) {
        const res = await tx.userSeries.updateMany({
          where: {
            userId,
            seriesId: row.seriesId,
            status: 'WATCHING',
            lastInteractionAt: { lt: cutoff },
          },
          data: {
            status: 'ABANDONED',
            statusSource: 'SYSTEM',
            abandonedAt: now,
          },
        });

        if (res.count > 0) {
          await tx.activity.create({
            data: {
              userId,
              type: 'SERIES_STATUS_CHANGED',
              contentId: row.seriesId,
              occurredAt: now,
              metadata: {
                fromStatus: 'WATCHING',
                toStatus: 'ABANDONED',
                statusSource: 'SYSTEM',
                reason: 'AUTO_ABANDON',
                abandonAfterDays,
              },
            },
          });
        }
      }
    });
  }

  private async ensureSeriesExists(contentId: number) {
    let content = await this.prisma.content.findUnique({
      where: { id: contentId },
      include: {
        translations: true,
        series: {
          include: {
            seasons: {
              orderBy: { seasonNumber: 'asc' },
              include: {
                episodes: { orderBy: { episodeNumber: 'asc' } },
              },
            },
          },
        },
      },
    });

    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }
    if (content.type !== 'SERIES') {
      throw new BadRequestException('O conteúdo informado não é uma série.');
    }

    const hasAnyEpisode = Boolean(
      content.series?.seasons.some((season) => season.episodes.length > 0),
    );
    if ((!content.series || content.series.seasons.length === 0 || !hasAnyEpisode) && this.tmdb.isConfigured()) {
      try {
        await this.catalogService.syncFromTmdb('SERIES', content.tmdbId);
        content = await this.prisma.content.findUnique({
          where: { id: contentId },
          include: {
            translations: true,
            series: {
              include: {
                seasons: {
                  orderBy: { seasonNumber: 'asc' },
                  include: {
                    episodes: { orderBy: { episodeNumber: 'asc' } },
                  },
                },
              },
            },
          },
        });
      } catch (err) {
        this.logger.debug(
          `Sync TMDB opcional de série ignorado: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (!content?.series) {
      throw new NotFoundException('Série não encontrada.');
    }

    return content as typeof content & { series: NonNullable<typeof content.series> };
  }

  private async syncSeriesToCinestreamProgressInTx(
    tx: Prisma.TransactionClient,
    userId: string,
    seriesId: number,
    nextStatus: SeriesStatus,
    now: Date,
  ) {
    if (!tx.cineStreamPlaybackProgress) return;

    if (
      nextStatus === 'COMPLETED' ||
      nextStatus === 'ABANDONED' ||
      nextStatus === 'WANT_TO_WATCH'
    ) {
      await tx.cineStreamPlaybackProgress.deleteMany({
        where: { userId, contentId: seriesId, completed: false },
      });
      return;
    }

    if (nextStatus === 'WATCHING' || nextStatus === 'PAUSED') {
      const todayUtc = getTodayUtcDateString(now);
      const seasons = await tx.season.findMany({
        where: { seriesId, seasonNumber: { gt: 0 } },
        orderBy: { seasonNumber: 'asc' },
        include: {
          episodes: {
            orderBy: { episodeNumber: 'asc' },
            select: {
              id: true,
              episodeNumber: true,
              airDate: true,
              userProgress: {
                where: { userId, watched: true },
                select: { episodeId: true },
              },
            },
          },
        },
      });

      let nextEp: { seasonNumber: number; episodeNumber: number } | null = null;
      for (const s of seasons) {
        for (const ep of s.episodes) {
          if (!isEpisodeAired(ep.airDate, todayUtc)) continue;
          if ((ep.userProgress?.length ?? 0) === 0) {
            nextEp = { seasonNumber: s.seasonNumber, episodeNumber: ep.episodeNumber };
            break;
          }
        }
        if (nextEp) break;
      }

      if (!nextEp) return;

      const content = await tx.content.findUnique({
        where: { id: seriesId },
        select: {
          originalTitle: true,
          posterPath: true,
          backdropPath: true,
          translations: {
            where: { language: { in: ['pt-BR', 'pt', 'en-US', 'en'] } },
            select: { language: true, title: true },
          },
        },
      });
      if (!content) return;

      const resolvedTitle =
        content.translations?.find((t) => t.language === 'pt-BR')?.title ??
        content.translations?.[0]?.title ??
        content.originalTitle;

      await tx.cineStreamPlaybackProgress.upsert({
        where: {
          userId_contentId_seasonNumber_episodeNumber: {
            userId,
            contentId: seriesId,
            seasonNumber: nextEp.seasonNumber,
            episodeNumber: nextEp.episodeNumber,
          },
        },
        create: {
          userId,
          contentId: seriesId,
          mediaType: 'SERIES',
          title: resolvedTitle,
          posterPath: content.posterPath ?? null,
          backdropPath: content.backdropPath ?? null,
          seasonNumber: nextEp.seasonNumber,
          episodeNumber: nextEp.episodeNumber,
          positionSeconds: 0,
          durationSeconds: 0,
          completed: false,
          updatedAt: now,
        },
        update: {
          title: resolvedTitle,
          posterPath: content.posterPath ?? null,
          backdropPath: content.backdropPath ?? null,
          completed: false,
          updatedAt: now,
        },
      });
    }
  }

  private async recalculateSeriesStateInTx(
    tx: Prisma.TransactionClient,
    userId: string,
    seriesId: number,
    contentStatus: ProductionStatus,
    nextEpisodeAirDate: Date | null,
    now: Date,
    mode: 'MARKED' | 'UNMARKED',
  ) {
    const todayUtc = getTodayUtcDateString(now);

    const seasons = await tx.season.findMany({
      where: { seriesId, seasonNumber: { gt: 0 } },
      include: {
        episodes: { select: { id: true, airDate: true } },
      },
    });

    const airedEpisodeIds: number[] = [];
    for (const s of seasons) {
      for (const ep of s.episodes) {
        if (isEpisodeAired(ep.airDate, todayUtc)) {
          airedEpisodeIds.push(ep.id);
        }
      }
    }

    const watchedCount =
      airedEpisodeIds.length > 0
        ? await tx.userEpisodeProgress.count({
            where: {
              userId,
              episodeId: { in: airedEpisodeIds },
              watched: true,
            },
          })
        : 0;

    const shouldComplete = shouldSeriesAutoComplete({
      watchedEpisodesCount: watchedCount,
      totalAiredEpisodes: airedEpisodeIds.length,
      contentStatus,
      nextEpisodeAirDate,
      todayUtc,
    });

    const existingUs = await tx.userSeries.findUnique({
      where: { userId_seriesId: { userId, seriesId } },
    });

    let nextStatus: SeriesStatus;
    if (mode === 'MARKED') {
      nextStatus = shouldComplete ? 'COMPLETED' : 'WATCHING';
    } else {
      if (shouldComplete) {
        nextStatus = 'COMPLETED';
      } else if (existingUs?.status === 'COMPLETED' || existingUs?.status === 'WATCHING') {
        nextStatus = watchedCount > 0 ? 'WATCHING' : 'WANT_TO_WATCH';
      } else {
        nextStatus = existingUs?.status ?? (watchedCount > 0 ? 'WATCHING' : 'WANT_TO_WATCH');
      }
    }

    const nextStatusSource =
      nextStatus === 'ABANDONED' && existingUs?.status === 'ABANDONED'
        ? existingUs.statusSource
        : 'USER';

    await tx.userSeries.upsert({
      where: { userId_seriesId: { userId, seriesId } },
      update: {
        status: nextStatus,
        statusSource: nextStatusSource,
        lastInteractionAt: now,
        completedAt:
          nextStatus === 'COMPLETED' ? (existingUs?.completedAt ?? now) : null,
        abandonedAt:
          nextStatus === 'ABANDONED' ? (existingUs?.abandonedAt ?? now) : null,
      },
      create: {
        userId,
        seriesId,
        status: nextStatus,
        statusSource: 'USER',
        lastInteractionAt: now,
        completedAt: nextStatus === 'COMPLETED' ? now : null,
      },
    });

    if (nextStatus === 'COMPLETED') {
      const existingUc = await tx.userContent.findUnique({
        where: { userId_contentId: { userId, contentId: seriesId } },
        select: { watchedAddedAt: true },
      });
      await tx.userContent.upsert({
        where: { userId_contentId: { userId, contentId: seriesId } },
        update: {
          isWatched: true,
          watchedAddedAt: existingUc?.watchedAddedAt ?? now,
        },
        create: {
          userId,
          contentId: seriesId,
          isWatched: true,
          watchedAddedAt: now,
        },
      });
    } else if (mode === 'UNMARKED' && existingUs?.status === 'COMPLETED') {
      await tx.userContent.updateMany({
        where: { userId, contentId: seriesId, isWatched: true },
        data: { isWatched: false, watchedAddedAt: null },
      });
    }

    await this.syncSeriesToCinestreamProgressInTx(tx, userId, seriesId, nextStatus, now);

    return nextStatus;
  }

  async listUserSeries(userId: string, query: SeriesListQueryDto) {
    const settings = await this.prisma.userSettings.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });

    await this.runAutoAbandonCheck(userId, settings.abandonAfterDays);

    const allUserSeries = await this.prisma.userSeries.findMany({
      where: { userId },
      orderBy: { lastInteractionAt: 'desc' },
    });

    const counts: Record<SeriesStatus, number> = {
      WANT_TO_WATCH: 0,
      WATCHING: 0,
      PAUSED: 0,
      COMPLETED: 0,
      ABANDONED: 0,
    };
    for (const row of allUserSeries) {
      counts[row.status] += 1;
    }

    const filtered =
      query.status === 'ALL'
        ? allUserSeries
        : allUserSeries.filter((row) => row.status === query.status);

    if (filtered.length === 0) {
      return { items: [], counts };
    }

    const seriesIds = filtered.map((row) => row.seriesId);
    const [cardMap, seriesRows, episodeProgressRows] = await Promise.all([
      loadContentCardMap(this.prisma, seriesIds, userId, settings.languageContent),
      this.prisma.series.findMany({
        where: { contentId: { in: seriesIds } },
        include: {
          seasons: {
            orderBy: { seasonNumber: 'asc' },
            include: {
              episodes: { orderBy: { episodeNumber: 'asc' } },
            },
          },
        },
      }),
      this.prisma.userEpisodeProgress.findMany({
        where: {
          userId,
          episode: { season: { seriesId: { in: seriesIds } } },
        },
      }),
    ]);

    const seriesById = new Map(seriesRows.map((s) => [s.contentId, s]));
    const progressByEpisodeId = new Map(
      episodeProgressRows.map((p) => [p.episodeId, p]),
    );
    const todayUtc = getTodayUtcDateString();

    const items = filtered
      .map((row) => {
        const content = cardMap.get(row.seriesId);
        const series = seriesById.get(row.seriesId);
        if (!content || !series) return null;

        const derived = computeDerivedSeriesProgress({
          seasons: series.seasons,
          progressByEpisodeId,
          seasonRatingBySeasonId: new Map(),
          seriesUserRating: content.userState?.rating ?? null,
          strictSpoilerProtection: settings.strictSpoilerProtection,
          todayUtc,
        });

        return {
          content,
          status: row.status,
          statusSource: row.statusSource,
          notifyNewEpisodes: row.notifyNewEpisodes,
          lastInteractionAt: row.lastInteractionAt.toISOString(),
          completedAt: row.completedAt ? row.completedAt.toISOString() : null,
          abandonedAt: row.abandonedAt ? row.abandonedAt.toISOString() : null,
          watchedEpisodesCount: derived.watchedEpisodesCount,
          totalAiredEpisodes: derived.totalAiredEpisodes,
          completionPercent: derived.completionPercent,
          nextEpisode: derived.nextEpisode,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    return { items, counts };
  }

  async getSeriesProgress(userId: string, contentId: number) {
    const [content, settings] = await Promise.all([
      this.ensureSeriesExists(contentId),
      this.prisma.userSettings.upsert({
        where: { userId },
        update: {},
        create: { userId },
      }),
    ]);

    await this.runAutoAbandonCheck(userId, settings.abandonAfterDays, contentId);

    const seasonIds = content.series.seasons.map((s) => s.id);
    const episodeIds = content.series.seasons.flatMap((s) =>
      s.episodes.map((ep) => ep.id),
    );

    const [userSeries, seasonRatings, episodeProgress, userContent, sessions] =
      await Promise.all([
        this.prisma.userSeries.findUnique({
          where: { userId_seriesId: { userId, seriesId: contentId } },
        }),
        seasonIds.length > 0
          ? this.prisma.userSeasonRating.findMany({
              where: { userId, seasonId: { in: seasonIds } },
            })
          : Promise.resolve([]),
        episodeIds.length > 0
          ? this.prisma.userEpisodeProgress.findMany({
              where: { userId, episodeId: { in: episodeIds } },
            })
          : Promise.resolve([]),
        this.prisma.userContent.findUnique({
          where: { userId_contentId: { userId, contentId } },
          select: { rating: true },
        }),
        this.prisma.watchSession.findMany({
          where: { userId, contentId },
          select: { rating: true },
        }),
      ]);

    const progressByEpisodeId = new Map(
      episodeProgress.map((p) => [p.episodeId, p]),
    );
    const seasonRatingBySeasonId = new Map(
      seasonRatings.map((sr) => [sr.seasonId, sr.rating]),
    );

    const derived = computeDerivedSeriesProgress({
      seasons: content.series.seasons,
      progressByEpisodeId,
      seasonRatingBySeasonId,
      seriesUserRating: userContent?.rating ?? null,
      sessionRatings: sessions.map((s) => s.rating),
      strictSpoilerProtection: settings.strictSpoilerProtection,
    });

    const localized = resolveLocalizedTranslation(
      content.translations,
      content.originalTitle,
      settings.languageContent,
    );

    return {
      contentId: content.id,
      title: localized.title,
      userStatus: userSeries?.status ?? null,
      statusSource: userSeries?.statusSource ?? null,
      notifyNewEpisodes: userSeries?.notifyNewEpisodes ?? null,
      lastInteractionAt: userSeries?.lastInteractionAt.toISOString() ?? null,
      completedAt: userSeries?.completedAt
        ? userSeries.completedAt.toISOString()
        : null,
      abandonedAt: userSeries?.abandonedAt
        ? userSeries.abandonedAt.toISOString()
        : null,
      watchedEpisodesCount: derived.watchedEpisodesCount,
      totalAiredEpisodes: derived.totalAiredEpisodes,
      completionPercent: derived.completionPercent,
      nextEpisode: derived.nextEpisode,
      seriesRating: userContent?.rating ?? null,
      effectiveSeriesRating: derived.effectiveSeriesRating,
      strictSpoilerProtection: settings.strictSpoilerProtection,
      seasons: derived.seasons,
    };
  }

  async updateSeriesStatus(
    userId: string,
    contentId: number,
    dto: UpdateSeriesStatusDto,
  ) {
    await this.ensureSeriesExists(contentId);

    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const existing = await tx.userSeries.findUnique({
        where: { userId_seriesId: { userId, seriesId: contentId } },
      });

      const completedAt =
        dto.status === 'COMPLETED' ? (existing?.completedAt ?? now) : null;
      const abandonedAt =
        dto.status === 'ABANDONED' ? (existing?.abandonedAt ?? now) : null;
      const notifyNewEpisodes =
        dto.notifyNewEpisodes !== undefined
          ? dto.notifyNewEpisodes
          : (existing?.notifyNewEpisodes ?? null);

      await tx.userSeries.upsert({
        where: { userId_seriesId: { userId, seriesId: contentId } },
        update: {
          status: dto.status,
          statusSource: 'USER',
          notifyNewEpisodes,
          lastInteractionAt: now,
          completedAt,
          abandonedAt,
        },
        create: {
          userId,
          seriesId: contentId,
          status: dto.status,
          statusSource: 'USER',
          notifyNewEpisodes,
          lastInteractionAt: now,
          completedAt,
          abandonedAt,
        },
      });

      if (dto.status === 'COMPLETED') {
        const existingUc = await tx.userContent.findUnique({
          where: { userId_contentId: { userId, contentId } },
          select: { watchedAddedAt: true },
        });
        await tx.userContent.upsert({
          where: { userId_contentId: { userId, contentId } },
          update: {
            isWatched: true,
            watchedAddedAt: existingUc?.watchedAddedAt ?? now,
          },
          create: {
            userId,
            contentId,
            isWatched: true,
            watchedAddedAt: now,
          },
        });
      } else if (existing?.status === 'COMPLETED') {
        await tx.userContent.updateMany({
          where: { userId, contentId },
          data: {
            isWatched: false,
            watchedAddedAt: null,
          },
        });
      }

      await tx.activity.create({
        data: {
          userId,
          type: 'SERIES_STATUS_CHANGED',
          contentId,
          occurredAt: now,
          metadata: {
            fromStatus: existing?.status ?? null,
            toStatus: dto.status,
            statusSource: 'USER',
          },
        },
      });

      await this.syncSeriesToCinestreamProgressInTx(tx, userId, contentId, dto.status, now);
    });

    return this.getSeriesProgress(userId, contentId);
  }

  async putSeasonRating(
    userId: string,
    contentId: number,
    seasonNumber: number,
    dto: PutSeasonRatingDto,
  ) {
    await this.ensureSeriesExists(contentId);

    const season = await this.prisma.season.findUnique({
      where: { seriesId_seasonNumber: { seriesId: contentId, seasonNumber } },
      select: { id: true },
    });
    if (!season) {
      throw new NotFoundException('Temporada não encontrada.');
    }

    if (dto.rating === null) {
      await this.prisma.userSeasonRating.deleteMany({
        where: { userId, seasonId: season.id },
      });
    } else {
      await this.prisma.userSeasonRating.upsert({
        where: { userId_seasonId: { userId, seasonId: season.id } },
        update: { rating: dto.rating },
        create: { userId, seasonId: season.id, rating: dto.rating },
      });
    }

    return this.getSeriesProgress(userId, contentId);
  }

  async putEpisodeProgress(
    userId: string,
    contentId: number,
    episodeId: number,
    dto: PutEpisodeProgressDto,
  ) {
    const content = await this.ensureSeriesExists(contentId);

    const episode = await this.prisma.episode.findUnique({
      where: { id: episodeId },
      include: { season: { select: { id: true, seriesId: true, seasonNumber: true } } },
    });
    if (!episode || episode.season.seriesId !== contentId) {
      throw new NotFoundException('Episódio não encontrado para esta série.');
    }

    if (dto.watched === true && !isEpisodeAired(episode.airDate)) {
      throw new BadRequestException(
        'Não é permitido marcar como assistido um episódio que ainda não foi exibido (RF009).',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const existing = await tx.userEpisodeProgress.findUnique({
        where: { userId_episodeId: { userId, episodeId } },
      });

      const nextWatched = dto.watched ?? existing?.watched ?? false;
      const nextWatchedAt =
        dto.watched === true
          ? (dto.watchedAt ?? existing?.watchedAt ?? now)
          : dto.watched === false
            ? null
            : existing?.watched
              ? (existing.watchedAt ?? now)
              : null;

      const nextRating =
        dto.rating !== undefined ? dto.rating : (existing?.rating ?? null);
      const nextComment =
        dto.comment !== undefined ? dto.comment : (existing?.comment ?? null);

      await tx.userEpisodeProgress.upsert({
        where: { userId_episodeId: { userId, episodeId } },
        update: {
          watched: nextWatched,
          watchedAt: nextWatchedAt,
          rating: nextRating,
          comment: nextComment,
        },
        create: {
          userId,
          episodeId,
          watched: nextWatched,
          watchedAt: nextWatchedAt,
          rating: nextRating,
          comment: nextComment,
        },
      });

      if (dto.watched === true && !existing?.watched) {
        await tx.activity.create({
          data: {
            userId,
            type: 'EPISODE_WATCHED',
            contentId,
            episodeId,
            occurredAt: nextWatchedAt!,
            rating: nextRating,
            metadata: {
              seasonNumber: episode.season.seasonNumber,
              episodeNumber: episode.episodeNumber,
            },
          },
        });
      }

      if (dto.watched !== undefined) {
        await this.recalculateSeriesStateInTx(
          tx,
          userId,
          contentId,
          content.status,
          content.series.nextEpisodeAirDate,
          now,
          dto.watched ? 'MARKED' : 'UNMARKED',
        );
      } else {
        await tx.userSeries.updateMany({
          where: { userId, seriesId: contentId },
          data: { lastInteractionAt: now },
        });
      }
    });

    return this.getSeriesProgress(userId, contentId);
  }

  async markSeasonWatched(
    userId: string,
    contentId: number,
    seasonNumber: number,
  ) {
    const content = await this.ensureSeriesExists(contentId);

    const season = await this.prisma.season.findUnique({
      where: { seriesId_seasonNumber: { seriesId: contentId, seasonNumber } },
      include: { episodes: { orderBy: { episodeNumber: 'asc' } } },
    });
    if (!season) {
      throw new NotFoundException('Temporada não encontrada.');
    }

    const todayUtc = getTodayUtcDateString();
    const airedEpisodes = season.episodes.filter((ep) =>
      isEpisodeAired(ep.airDate, todayUtc),
    );
    if (airedEpisodes.length === 0) {
      throw new BadRequestException(
        'Nenhum episódio exibido disponível para marcar nesta temporada.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const existingProgress = await tx.userEpisodeProgress.findMany({
        where: {
          userId,
          episodeId: { in: airedEpisodes.map((ep) => ep.id) },
        },
        select: { episodeId: true, watched: true, watchedAt: true },
      });
      const existingIds = new Set(existingProgress.map((p) => p.episodeId));
      const alreadyWatchedIds = new Set(
        existingProgress.filter((p) => p.watched).map((p) => p.episodeId),
      );
      const newlyWatchedCount = airedEpisodes.filter((ep) => !alreadyWatchedIds.has(ep.id)).length;
      const toCreate = airedEpisodes.filter((ep) => !existingIds.has(ep.id));
      const toUpdate = airedEpisodes.filter((ep) => existingIds.has(ep.id));
      if (typeof tx.userEpisodeProgress.createMany === 'function' && typeof tx.userEpisodeProgress.updateMany === 'function') {
        if (toCreate.length > 0) {
          await tx.userEpisodeProgress.createMany({
            data: toCreate.map((ep) => ({
              userId,
              episodeId: ep.id,
              watched: true,
              watchedAt: now,
            })),
            skipDuplicates: true,
          });
        }
        if (toUpdate.length > 0) {
          await tx.userEpisodeProgress.updateMany({
            where: { userId, episodeId: { in: toUpdate.map((ep) => ep.id) }, watched: false },
            data: { watched: true },
          });
          await tx.userEpisodeProgress.updateMany({
            where: { userId, episodeId: { in: toUpdate.map((ep) => ep.id) }, watchedAt: null },
            data: { watchedAt: now },
          });
        }
      } else {
        const existingByEpId = new Map(existingProgress.map((p) => [p.episodeId, p.watchedAt]));
        await Promise.all(
          airedEpisodes.map((ep) => {
            const watchedAt = existingByEpId.get(ep.id) ?? now;
            return tx.userEpisodeProgress.upsert({
              where: { userId_episodeId: { userId, episodeId: ep.id } },
              update: { watched: true, watchedAt },
              create: { userId, episodeId: ep.id, watched: true, watchedAt },
            });
          }),
        );
      }

      await this.recalculateSeriesStateInTx(
        tx,
        userId,
        contentId,
        content.status,
        content.series.nextEpisodeAirDate,
        now,
        'MARKED',
      );

      if (newlyWatchedCount > 0) {
        await tx.activity.create({
          data: {
            userId,
            type: 'SEASON_WATCHED',
            contentId,
            occurredAt: now,
            metadata: {
              seasonId: season.id,
              seasonNumber: season.seasonNumber,
              markedEpisodesCount: newlyWatchedCount,
            },
          },
        });
      }
    });

    return this.getSeriesProgress(userId, contentId);
  }

  async unmarkSeasonWatched(
    userId: string,
    contentId: number,
    seasonNumber: number,
  ) {
    const content = await this.ensureSeriesExists(contentId);

    const season = await this.prisma.season.findUnique({
      where: { seriesId_seasonNumber: { seriesId: contentId, seasonNumber } },
      include: { episodes: { select: { id: true } } },
    });
    if (!season) {
      throw new NotFoundException('Temporada não encontrada.');
    }

    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const episodeIds = season.episodes.map((e) => e.id);
      if (episodeIds.length > 0) {
        await tx.userEpisodeProgress.updateMany({
          where: { userId, episodeId: { in: episodeIds } },
          data: { watched: false, watchedAt: null },
        });
      }

      await this.recalculateSeriesStateInTx(
        tx,
        userId,
        contentId,
        content.status,
        content.series.nextEpisodeAirDate,
        now,
        'UNMARKED',
      );
    });

    return this.getSeriesProgress(userId, contentId);
  }

  async getUpcomingEpisodes(userId: string, days = 60) {
    const [settings, trackedSeries, wishlistSeries] = await Promise.all([
      this.prisma.userSettings.findUnique({
        where: { userId },
        select: { languageContent: true, strictSpoilerProtection: true },
      }),
      this.prisma.userSeries.findMany({
        where: {
          userId,
          status: { in: ['WATCHING', 'WANT_TO_WATCH', 'PAUSED'] },
        },
        select: { seriesId: true },
      }),
      this.prisma.userContent.findMany({
        where: {
          userId,
          inWishlist: true,
          content: { type: 'SERIES' },
        },
        select: { contentId: true },
      }),
    ]);

    const seriesIdSet = new Set<number>([
      ...trackedSeries.map((r) => r.seriesId),
      ...wishlistSeries.map((r) => r.contentId),
    ]);
    const seriesIds = [...seriesIdSet];

    if (seriesIds.length === 0) {
      return { items: [], total: 0 };
    }

    const todayStr = getTodayUtcDateString();
    const startDate = new Date(`${todayStr}T00:00:00.000Z`);
    const endDate = new Date(startDate.getTime() + days * 24 * 60 * 60 * 1000);
    const preferredLanguage = settings?.languageContent ?? 'pt-BR';

    const episodes = await this.prisma.episode.findMany({
      where: {
        airDate: {
          gte: startDate,
          lte: endDate,
        },
        season: {
          seriesId: { in: seriesIds },
          seasonNumber: { gt: 0 },
        },
      },
      include: {
        season: {
          select: {
            seasonNumber: true,
            seriesId: true,
            series: {
              include: {
                content: {
                  select: {
                    id: true,
                    originalTitle: true,
                    posterPath: true,
                    backdropPath: true,
                    translations: true,
                  },
                },
              },
            },
          },
        },
        userProgress: {
          where: { userId },
          select: { watched: true },
        },
      },
      orderBy: [{ airDate: 'asc' }, { season: { seasonNumber: 'asc' } }, { episodeNumber: 'asc' }],
      take: 120,
    });

    const items = episodes.map((ep) => {
      const content = ep.season.series.content;
      const localized = resolveLocalizedTranslation(
        content.translations,
        content.originalTitle,
        preferredLanguage,
      );
      const airDateIso = ep.airDate ? ep.airDate.toISOString().slice(0, 10) : todayStr;
      const diffMs = new Date(`${airDateIso}T00:00:00.000Z`).getTime() - startDate.getTime();
      const daysUntil = Math.max(0, Math.round(diffMs / (24 * 60 * 60 * 1000)));
      const hideOverview =
        Boolean(settings?.strictSpoilerProtection) && !(ep.userProgress[0]?.watched ?? false);
      return {
        episodeId: ep.id,
        seriesId: content.id,
        seriesTitle: localized.title,
        posterPath: content.posterPath,
        backdropPath: content.backdropPath,
        seasonNumber: ep.season.seasonNumber,
        episodeNumber: ep.episodeNumber,
        episodeName: hideOverview ? `Episódio ${ep.episodeNumber}` : ep.name,
        overview: hideOverview ? null : ep.overview,
        airDate: airDateIso,
        daysUntil,
        watched: ep.userProgress[0]?.watched ?? false,
      };
    });

    return { items, total: items.length };
  }

  async markAllSeriesWatched(userId: string, contentId: number) {
    const content = await this.ensureSeriesExists(contentId);
    const todayUtc = getTodayUtcDateString();
    const airedEpisodes: number[] = [];

    for (const season of content.series.seasons) {
      if (season.seasonNumber <= 0) continue;
      for (const ep of season.episodes) {
        if (isEpisodeAired(ep.airDate, todayUtc)) {
          airedEpisodes.push(ep.id);
        }
      }
    }

    if (airedEpisodes.length === 0) {
      throw new BadRequestException('Nenhum episódio exibido disponível para marcar nesta série.');
    }

    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const existingProgress = await tx.userEpisodeProgress.findMany({
        where: { userId, episodeId: { in: airedEpisodes } },
        select: { episodeId: true, watchedAt: true },
      });
      const existingIds = new Set(existingProgress.map((p) => p.episodeId));
      const toCreate = airedEpisodes.filter((epId) => !existingIds.has(epId));
      const toUpdate = airedEpisodes.filter((epId) => existingIds.has(epId));
      if (typeof tx.userEpisodeProgress.createMany === 'function' && typeof tx.userEpisodeProgress.updateMany === 'function') {
        if (toCreate.length > 0) {
          await tx.userEpisodeProgress.createMany({
            data: toCreate.map((epId) => ({
              userId,
              episodeId: epId,
              watched: true,
              watchedAt: now,
            })),
            skipDuplicates: true,
          });
        }
        if (toUpdate.length > 0) {
          await tx.userEpisodeProgress.updateMany({
            where: { userId, episodeId: { in: toUpdate }, watched: false },
            data: { watched: true },
          });
          await tx.userEpisodeProgress.updateMany({
            where: { userId, episodeId: { in: toUpdate }, watchedAt: null },
            data: { watchedAt: now },
          });
        }
      } else {
        const existingByEpId = new Map(existingProgress.map((p) => [p.episodeId, p.watchedAt]));
        await Promise.all(
          airedEpisodes.map((epId) => {
            const watchedAt = existingByEpId.get(epId) ?? now;
            return tx.userEpisodeProgress.upsert({
              where: { userId_episodeId: { userId, episodeId: epId } },
              update: { watched: true, watchedAt },
              create: { userId, episodeId: epId, watched: true, watchedAt },
            });
          }),
        );
      }

      await this.recalculateSeriesStateInTx(
        tx,
        userId,
        contentId,
        content.status,
        content.series.nextEpisodeAirDate,
        now,
        'MARKED',
      );
    });

    return this.getSeriesProgress(userId, contentId);
  }

  async markUpToEpisode(
    userId: string,
    contentId: number,
    episodeId: number,
  ) {
    const content = await this.ensureSeriesExists(contentId);

    const target = await this.prisma.episode.findUnique({
      where: { id: episodeId },
      include: { season: { select: { seriesId: true, seasonNumber: true } } },
    });
    if (!target || target.season.seriesId !== contentId) {
      throw new NotFoundException('Episódio não encontrado para esta série.');
    }
    if (target.season.seasonNumber <= 0) {
      throw new BadRequestException(
        'Marcar até aqui aplica-se apenas a temporadas regulares.',
      );
    }

    const todayUtc = getTodayUtcDateString();
    if (!isEpisodeAired(target.airDate, todayUtc)) {
      throw new BadRequestException(
        'Não é permitido marcar como assistido um episódio que ainda não foi exibido (RF009).',
      );
    }

    const episodesToMark: number[] = [];
    for (const season of content.series.seasons) {
      if (season.seasonNumber <= 0) continue;
      if (season.seasonNumber > target.season.seasonNumber) continue;

      for (const ep of season.episodes) {
        if (
          season.seasonNumber === target.season.seasonNumber &&
          ep.episodeNumber > target.episodeNumber
        ) {
          continue;
        }
        if (isEpisodeAired(ep.airDate, todayUtc)) {
          episodesToMark.push(ep.id);
        }
      }
    }

    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const existingProgress = await tx.userEpisodeProgress.findMany({
        where: { userId, episodeId: { in: episodesToMark } },
        select: { episodeId: true, watched: true, watchedAt: true },
      });
      const existingIds = new Set(existingProgress.map((p) => p.episodeId));
      const alreadyWatchedIds = new Set(
        existingProgress.filter((p) => p.watched).map((p) => p.episodeId),
      );
      const newlyWatchedCount = episodesToMark.filter((epId) => !alreadyWatchedIds.has(epId)).length;
      const toCreate = episodesToMark.filter((epId) => !existingIds.has(epId));
      const toUpdate = episodesToMark.filter((epId) => existingIds.has(epId));
      if (typeof tx.userEpisodeProgress.createMany === 'function' && typeof tx.userEpisodeProgress.updateMany === 'function') {
        if (toCreate.length > 0) {
          await tx.userEpisodeProgress.createMany({
            data: toCreate.map((epId) => ({
              userId,
              episodeId: epId,
              watched: true,
              watchedAt: now,
            })),
            skipDuplicates: true,
          });
        }
        if (toUpdate.length > 0) {
          await tx.userEpisodeProgress.updateMany({
            where: { userId, episodeId: { in: toUpdate }, watched: false },
            data: { watched: true },
          });
          await tx.userEpisodeProgress.updateMany({
            where: { userId, episodeId: { in: toUpdate }, watchedAt: null },
            data: { watchedAt: now },
          });
        }
      } else {
        const existingByEpId = new Map(existingProgress.map((p) => [p.episodeId, p.watchedAt]));
        await Promise.all(
          episodesToMark.map((epId) => {
            const watchedAt = existingByEpId.get(epId) ?? now;
            return tx.userEpisodeProgress.upsert({
              where: { userId_episodeId: { userId, episodeId: epId } },
              update: { watched: true, watchedAt },
              create: { userId, episodeId: epId, watched: true, watchedAt },
            });
          }),
        );
      }

      await this.recalculateSeriesStateInTx(
        tx,
        userId,
        contentId,
        content.status,
        content.series.nextEpisodeAirDate,
        now,
        'MARKED',
      );

      if (newlyWatchedCount > 0) {
        await tx.activity.create({
          data: {
            userId,
            type: 'EPISODE_WATCHED',
            contentId,
            episodeId: target.id,
            occurredAt: now,
            metadata: {
              markUpTo: true,
              seasonNumber: target.season.seasonNumber,
              episodeNumber: target.episodeNumber,
              markedEpisodesCount: newlyWatchedCount,
            },
          },
        });
      }
    });

    return this.getSeriesProgress(userId, contentId);
  }
}
