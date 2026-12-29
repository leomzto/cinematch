import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { ActivityType, Prisma } from '@claquet/database';
import { classifyRatingBucket, computeEffectiveRating, escapeCsvField } from '@claquet/shared';
import { loadContentCardMap } from '../../common/content-card-loader';
import {
  isContentUnreleased,
  resolveLocalizedTranslation,
  toContentCardDto,
} from '../../common/content-helpers';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { TmdbClient } from '../catalog/tmdb.client';
import { RecommendationsService } from '../recommendations/recommendations.service';
import type {
  CreateSessionDto,
  DrawWishlistQueryDto,
  ExportQueryDto,
  ImportLibraryDto,
  LibraryListQueryDto,
  RemoveWatchedQueryDto,
  UpdateLibraryItemDto,
  UpdateSessionDto,
} from './library.dto';

function compareNullableNumbers(
  a: number | null | undefined,
  b: number | null | undefined,
  order: 'asc' | 'desc',
): number {
  const aValid = typeof a === 'number' && Number.isFinite(a);
  const bValid = typeof b === 'number' && Number.isFinite(b);
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1; // NULLS LAST always
  if (!bValid) return -1;
  return order === 'asc' ? a - b : b - a;
}

function compareNullableDates(
  a: Date | null | undefined,
  b: Date | null | undefined,
  order: 'asc' | 'desc',
): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return order === 'asc' ? a.getTime() - b.getTime() : b.getTime() - a.getTime();
}

function assertWatchSessionIntervalValid(
  status: 'OPEN' | 'FINISHED',
  startedAt: Date | null,
  endedAt: Date | null,
): void {
  if (status === 'OPEN' && endedAt !== null) {
    throw new BadRequestException('Sessões em aberto não podem possuir horário de término.');
  }
  if (startedAt && endedAt && endedAt < startedAt) {
    throw new BadRequestException(
      'O horário de término não pode ser anterior ao horário de início.',
    );
  }
}

@Injectable()
export class LibraryService {
  private readonly logger = new Logger(LibraryService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly recommendationsService?: RecommendationsService,
    @Optional() private readonly catalogService?: CatalogService,
    @Optional() private readonly tmdb?: TmdbClient,
  ) {}

  async listLibrary(userId: string, query: LibraryListQueryDto) {
    const tabWhere: Prisma.UserContentWhereInput =
      query.tab === 'WATCHED'
        ? { isWatched: true }
        : query.tab === 'WISHLIST'
          ? { inWishlist: true }
          : query.tab === 'RATED'
            ? {
                OR: [
                  { rating: { not: null } },
                  {
                    content: {
                      watchSessions: {
                        some: { userId, rating: { not: null } },
                      },
                    },
                  },
                ],
              }
            : { isFavorite: true };

    const contentFilters: Prisma.ContentWhereInput[] = [];
    if (query.providerIds && query.providerIds.length > 0) {
      contentFilters.push({
        availability: {
          some: {
            providerId: { in: query.providerIds },
          },
        },
      });
    }
    if (query.q) {
      contentFilters.push({
        OR: [
          { originalTitle: { contains: query.q, mode: 'insensitive' } },
          { translations: { some: { title: { contains: query.q, mode: 'insensitive' } } } },
        ],
      });
    }

    const where: Prisma.UserContentWhereInput = {
      userId,
      ...tabWhere,
      ...(query.liked !== undefined ? { liked: query.liked } : {}),
      ...(contentFilters.length > 0
        ? {
            content:
              contentFilters.length === 1 ? contentFilters[0] : { AND: contentFilters },
          }
        : {}),
    };

    const rows = await this.prisma.userContent.findMany({
      where,
      include: {
        content: {
          include: {
            translations: {
              where: { language: { in: ['pt-BR', 'pt', 'en'] } },
            },
            genres: { include: { genre: true } },
          },
        },
      },
    });

    const contentIds = rows.map((row) => row.contentId);
    const sessions =
      contentIds.length > 0
        ? await this.prisma.watchSession.findMany({
            where: { userId, contentId: { in: contentIds } },
            select: { contentId: true, rating: true },
          })
        : [];

    const sessionsByContent = new Map<number, Array<number | null>>();
    for (const s of sessions) {
      const arr = sessionsByContent.get(s.contentId) ?? [];
      arr.push(s.rating);
      sessionsByContent.set(s.contentId, arr);
    }

    const enriched = rows.map((row) => {
      const sessionRatings = sessionsByContent.get(row.contentId) ?? [];
      const { effectiveRating, sessionAverageRating } = computeEffectiveRating(
        row.rating,
        sessionRatings,
      );
      const card = toContentCardDto(row.content, row, sessionRatings);
      const addedAt =
        query.tab === 'WATCHED'
          ? row.watchedAddedAt
          : query.tab === 'WISHLIST'
            ? row.wishlistAddedAt
            : query.tab === 'RATED'
              ? (row.ratedAt ?? row.watchedAddedAt ?? row.updatedAt)
              : row.favoriteAddedAt;

      return {
        row,
        addedAt,
        effectiveRating,
        sessionAverageRating,
        sessionCount: sessionRatings.length,
        card,
      };
    });

    const minRating = query.minRating;
    const ratingFiltered =
      minRating !== undefined
        ? enriched.filter(
            (entry) => entry.effectiveRating !== null && entry.effectiveRating >= minRating,
          )
        : enriched;

    let movieCount = 0;
    let seriesCount = 0;
    for (const entry of ratingFiltered) {
      if (entry.row.content.type === 'MOVIE') movieCount += 1;
      else if (entry.row.content.type === 'SERIES') seriesCount += 1;
    }
    const counts = {
      all: movieCount + seriesCount,
      movie: movieCount,
      series: seriesCount,
    };

    const typeFiltered =
      query.type !== 'ALL'
        ? ratingFiltered.filter((entry) => entry.row.content.type === query.type)
        : ratingFiltered;

    typeFiltered.sort((a, b) => {
      switch (query.sort) {
        case 'title': {
          const cmp = a.card.title.localeCompare(b.card.title, 'pt-BR', {
            sensitivity: 'base',
          });
          return query.order === 'asc' ? cmp : -cmp;
        }
        case 'rating':
          return (
            compareNullableNumbers(a.effectiveRating, b.effectiveRating, query.order) ||
            a.card.id - b.card.id
          );
        case 'popularity':
          return (
            compareNullableNumbers(
              a.row.content.tmdbPopularity,
              b.row.content.tmdbPopularity,
              query.order,
            ) || a.card.id - b.card.id
          );
        case 'releaseDate':
          return (
            compareNullableDates(
              a.row.content.releaseDate,
              b.row.content.releaseDate,
              query.order,
            ) || a.card.id - b.card.id
          );
        case 'runtime':
          return (
            compareNullableNumbers(
              a.row.content.runtimeMinutes,
              b.row.content.runtimeMinutes,
              query.order,
            ) || a.card.id - b.card.id
          );
        case 'addedAt':
        default:
          return (
            compareNullableDates(a.addedAt ?? a.row.createdAt, b.addedAt ?? b.row.createdAt, query.order) ||
            a.card.id - b.card.id
          );
      }
    });

    const total = typeFiltered.length;
    const start = (query.page - 1) * query.limit;
    const paged = typeFiltered.slice(start, start + query.limit).map((entry) => ({
      ...entry.card,
      libraryState: {
        isWatched: entry.row.isWatched,
        watchedAddedAt: entry.row.watchedAddedAt?.toISOString() ?? null,
        inWishlist: entry.row.inWishlist,
        wishlistAddedAt: entry.row.wishlistAddedAt?.toISOString() ?? null,
        isFavorite: entry.row.isFavorite,
        favoriteAddedAt: entry.row.favoriteAddedAt?.toISOString() ?? null,
        liked: entry.row.liked,
        rating: entry.row.rating,
        ratedAt: entry.row.ratedAt?.toISOString() ?? null,
        note: entry.row.note,
        effectiveRating: entry.effectiveRating,
        sessionAverageRating: entry.sessionAverageRating,
        sessionCount: entry.sessionCount,
      },
    }));

    return {
      items: paged,
      total,
      counts,
      page: query.page,
      limit: query.limit,
      tab: query.tab,
      type: query.type,
      sort: query.sort,
      order: query.order,
    };
  }

  async updateLibraryItem(userId: string, contentId: number, dto: UpdateLibraryItemDto) {
    const content = await this.prisma.content.findUnique({
      where: { id: contentId },
      select: { id: true, type: true, status: true, releaseDate: true },
    });
    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const existing = await tx.userContent.findUnique({
        where: { userId_contentId: { userId, contentId } },
      });

      const hasExplicitRating = typeof dto.rating === 'number';
      const nextRating = dto.rating !== undefined ? dto.rating : (existing?.rating ?? null);
      const nextLiked =
        dto.liked !== undefined
          ? dto.liked
          : hasExplicitRating
            ? classifyRatingBucket(dto.rating!)
            : (existing?.liked ?? null);
      const nextIsWatched =
        (dto.liked === true || dto.liked === false || hasExplicitRating) && dto.isWatched !== false
          ? true
          : (dto.isWatched ?? existing?.isWatched ?? false);

      if (nextIsWatched && isContentUnreleased(content.status, content.releaseDate)) {
        throw new BadRequestException(
          'Não é permitido marcar como assistido um conteúdo que ainda não foi lançado.',
        );
      }

      if (
        nextIsWatched &&
        nextLiked === null &&
        (dto.isWatched === true || dto.liked === null)
      ) {
        throw new BadRequestException(
          dto.isWatched === true && nextRating === null
            ? 'Informe se você gostou ou não gostou para marcar este título como assistido.'
            : 'Títulos marcados como assistidos precisam da tag Gostei ou Não gostei.',
        );
      }

      const markedWatchedOrRated =
        nextIsWatched &&
        (dto.isWatched === true ||
          dto.liked === true ||
          dto.liked === false ||
          hasExplicitRating);
      const nextInWishlist =
        dto.inWishlist !== undefined
          ? dto.inWishlist
          : markedWatchedOrRated
            ? false
            : (existing?.inWishlist ?? false);
      const nextIsFavorite = dto.isFavorite ?? existing?.isFavorite ?? false;
      const nextNote = dto.note !== undefined ? dto.note : (existing?.note ?? null);

      const watchedAddedAt = nextIsWatched
        ? (existing?.watchedAddedAt ?? now)
        : dto.isWatched === false
          ? null
          : (existing?.watchedAddedAt ?? null);
      const wishlistAddedAt = nextInWishlist ? (existing?.wishlistAddedAt ?? now) : null;
      const favoriteAddedAt =
        dto.isFavorite === undefined
          ? (existing?.favoriteAddedAt ?? null)
          : dto.isFavorite
            ? (existing?.favoriteAddedAt ?? now)
            : null;
      const ratedAt =
        dto.rating === undefined
          ? (existing?.ratedAt ?? null)
          : dto.rating !== null
            ? now
            : null;

      const updated = await tx.userContent.upsert({
        where: { userId_contentId: { userId, contentId } },
        update: {
          isWatched: nextIsWatched,
          watchedAddedAt,
          inWishlist: nextInWishlist,
          wishlistAddedAt,
          isFavorite: nextIsFavorite,
          favoriteAddedAt,
          liked: nextLiked,
          rating: nextRating,
          ratedAt,
          note: nextNote,
        },
        create: {
          userId,
          contentId,
          isWatched: nextIsWatched,
          watchedAddedAt,
          inWishlist: nextInWishlist,
          wishlistAddedAt,
          isFavorite: nextIsFavorite,
          favoriteAddedAt,
          liked: nextLiked,
          rating: nextRating,
          ratedAt,
          note: nextNote,
        },
      });

      if (content.type === 'SERIES' && nextInWishlist && tx.userSeries) {
        const existingSeries = await tx.userSeries.findUnique({
          where: { userId_seriesId: { userId, seriesId: contentId } },
          select: { status: true },
        });
        if (!existingSeries) {
          const seriesRow = tx.series
            ? await tx.series.findUnique({
                where: { contentId },
                select: { contentId: true },
              })
            : { contentId };
          if (seriesRow) {
            await tx.userSeries.create({
              data: {
                userId,
                seriesId: contentId,
                status: 'WANT_TO_WATCH',
              },
            });
          }
        }
      }

      const activitiesToCreate: Array<{ type: ActivityType; rating?: number | null }> = [];
      if (nextIsWatched && !existing?.isWatched) {
        activitiesToCreate.push({
          type: content.type === 'MOVIE' ? 'MOVIE_WATCHED' : 'OTHER',
        });
      } else if (dto.isWatched === false && existing?.isWatched) {
        activitiesToCreate.push({ type: 'WATCHED_REMOVED' });
      }
      if (nextInWishlist && !existing?.inWishlist) {
        activitiesToCreate.push({ type: 'WISHLIST_ADDED' });
      } else if (!nextInWishlist && existing?.inWishlist) {
        activitiesToCreate.push({ type: 'WISHLIST_REMOVED' });
      }
      if (dto.isFavorite === true && !existing?.isFavorite) {
        activitiesToCreate.push({ type: 'FAVORITE_ADDED' });
      } else if (dto.isFavorite === false && existing?.isFavorite) {
        activitiesToCreate.push({ type: 'FAVORITE_REMOVED' });
      }
      if (dto.rating !== undefined && dto.rating !== existing?.rating) {
        activitiesToCreate.push({ type: 'RATING_CHANGED', rating: dto.rating });
      }

      for (const act of activitiesToCreate) {
        await tx.activity.create({
          data: {
            userId,
            type: act.type,
            contentId,
            occurredAt: now,
            rating: act.rating ?? null,
          },
        });
      }

      const sessions = await tx.watchSession.findMany({
        where: { userId, contentId },
        select: { rating: true },
      });
      const { effectiveRating, sessionAverageRating } = computeEffectiveRating(
        updated.rating,
        sessions.map((s) => s.rating),
      );

      return { userContent: updated, effectiveRating, sessionAverageRating };
    });

    if (
      this.recommendationsService &&
      (dto.isWatched !== undefined ||
        dto.liked !== undefined ||
        dto.rating !== undefined ||
        dto.isFavorite !== undefined ||
        dto.inWishlist !== undefined)
    ) {
      const delta =
        dto.isFavorite === true
          ? 1.5
          : dto.liked === true
            ? 1
            : dto.liked === false
              ? -1
              : typeof dto.rating === 'number'
                ? dto.rating >= 4
                  ? 1
                  : dto.rating <= 2
                    ? -1
                    : 0.2
                : 0;
      try {
        if (
          delta !== 0 &&
          typeof this.recommendationsService.applyContentInteractionDelta === 'function'
        ) {
          await this.recommendationsService.applyContentInteractionDelta(userId, contentId, delta);
        } else {
          await this.recommendationsService.recalibrateActiveProfile(userId);
        }
      } catch (err) {
        this.logger.warn(
          `Recalibração automática do perfil após updateItem falhou para ${userId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    return result;
  }

  async removeFromWatched(userId: string, contentId: number, query: RemoveWatchedQueryDto) {
    const existing = await this.prisma.userContent.findUnique({
      where: { userId_contentId: { userId, contentId } },
    });
    if (!existing) {
      throw new NotFoundException('Registro na biblioteca não encontrado.');
    }

    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      // N5: clear isWatched & watchedAddedAt; preserve WatchSession, rating (unless explicitly requested), and Activity
      const updated = await tx.userContent.update({
        where: { userId_contentId: { userId, contentId } },
        data: {
          isWatched: false,
          watchedAddedAt: null,
          ...(query.removeFavorite ? { isFavorite: false, favoriteAddedAt: null } : {}),
          ...(query.removeRating ? { rating: null, ratedAt: null } : {}),
        },
      });

      await tx.activity.create({
        data: {
          userId,
          type: 'WATCHED_REMOVED',
          contentId,
          occurredAt: now,
        },
      });

      if (query.removeFavorite && existing.isFavorite) {
        await tx.activity.create({
          data: {
            userId,
            type: 'FAVORITE_REMOVED',
            contentId,
            occurredAt: now,
          },
        });
      }

      const sessions = await tx.watchSession.findMany({
        where: { userId, contentId },
        select: { rating: true },
      });
      const { effectiveRating, sessionAverageRating } = computeEffectiveRating(
        updated.rating,
        sessions.map((s) => s.rating),
      );

      return {
        ok: true,
        userContent: updated,
        preservedSessionsCount: sessions.length,
        effectiveRating,
        sessionAverageRating,
      };
    });
  }

  async listSessions(userId: string, contentId: number) {
    const content = await this.prisma.content.findUnique({
      where: { id: contentId },
      select: { id: true },
    });
    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }

    const [userContent, sessions] = await Promise.all([
      this.prisma.userContent.findUnique({
        where: { userId_contentId: { userId, contentId } },
        select: { rating: true },
      }),
      this.prisma.watchSession.findMany({
        where: { userId, contentId },
        orderBy: [{ watchedAt: 'desc' }, { createdAt: 'desc' }],
      }),
    ]);

    const { effectiveRating, sessionAverageRating } = computeEffectiveRating(
      userContent?.rating ?? null,
      sessions.map((s) => s.rating),
    );

    return {
      contentId,
      items: sessions,
      effectiveRating,
      sessionAverageRating,
    };
  }

  async createSession(userId: string, contentId: number, dto: CreateSessionDto) {
    const content = await this.prisma.content.findUnique({
      where: { id: contentId },
      select: { id: true, type: true, status: true, releaseDate: true },
    });
    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }

    if (isContentUnreleased(content.status, content.releaseDate)) {
      throw new BadRequestException(
        'Não é permitido registrar sessões para um conteúdo que ainda não foi lançado.',
      );
    }

    assertWatchSessionIntervalValid(
      dto.status,
      dto.startedAt ?? null,
      dto.endedAt ?? null,
    );

    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const watchedAt = dto.watchedAt ?? now;

      // D9: OPEN sessions never auto-expire or set endedAt automatically
      const session = await tx.watchSession.create({
        data: {
          userId,
          contentId,
          status: dto.status,
          watchedAt,
          hasTime: dto.hasTime,
          startedAt: dto.startedAt ?? null,
          endedAt: dto.endedAt ?? null,
          rating: dto.rating ?? null,
          note: dto.note ?? null,
        },
      });

      if (dto.status === 'FINISHED' && content.type === 'MOVIE') {
        const existingUc = await tx.userContent.findUnique({
          where: { userId_contentId: { userId, contentId } },
        });
        const sessionLiked =
          existingUc?.liked !== null && existingUc?.liked !== undefined
            ? existingUc.liked
            : typeof session.rating === 'number'
              ? classifyRatingBucket(session.rating)
              : null;
        await tx.userContent.upsert({
          where: { userId_contentId: { userId, contentId } },
          update: {
            isWatched: true,
            watchedAddedAt: existingUc?.watchedAddedAt ?? now,
            ...(existingUc?.liked === null && sessionLiked !== null
              ? { liked: sessionLiked }
              : {}),
          },
          create: {
            userId,
            contentId,
            isWatched: true,
            watchedAddedAt: now,
            liked: sessionLiked,
          },
        });
      }

      await tx.activity.create({
        data: {
          userId,
          type: 'MOVIE_SESSION',
          contentId,
          sessionId: session.id,
          occurredAt: session.watchedAt,
          hasTime: session.hasTime,
          rating: session.rating,
          note: session.note,
        },
      });

      const [uc, allSessions] = await Promise.all([
        tx.userContent.findUnique({
          where: { userId_contentId: { userId, contentId } },
          select: { rating: true },
        }),
        tx.watchSession.findMany({
          where: { userId, contentId },
          select: { rating: true },
        }),
      ]);

      const { effectiveRating, sessionAverageRating } = computeEffectiveRating(
        uc?.rating ?? null,
        allSessions.map((s) => s.rating),
      );

      return {
        session,
        effectiveRating,
        sessionAverageRating,
      };
    });
  }

  async updateSession(userId: string, sessionId: string, dto: UpdateSessionDto) {
    const existing = await this.prisma.watchSession.findFirst({
      where: { id: sessionId, userId },
    });
    if (!existing) {
      throw new NotFoundException('Sessão não encontrada.');
    }

    const nextStatus = dto.status ?? existing.status;
    const nextStartedAt = dto.startedAt !== undefined ? dto.startedAt : existing.startedAt;
    const nextEndedAt = dto.endedAt !== undefined ? dto.endedAt : existing.endedAt;
    assertWatchSessionIntervalValid(nextStatus, nextStartedAt, nextEndedAt);

    return this.prisma.$transaction(async (tx) => {
      const session = await tx.watchSession.update({
        where: { id: sessionId },
        data: {
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.watchedAt !== undefined ? { watchedAt: dto.watchedAt } : {}),
          ...(dto.hasTime !== undefined ? { hasTime: dto.hasTime } : {}),
          ...(dto.startedAt !== undefined ? { startedAt: dto.startedAt } : {}),
          ...(dto.endedAt !== undefined ? { endedAt: dto.endedAt } : {}),
          ...(dto.rating !== undefined ? { rating: dto.rating } : {}),
          ...(dto.note !== undefined ? { note: dto.note } : {}),
        },
      });

      if (dto.status === 'FINISHED' && existing.status === 'OPEN') {
        const contentRow = await tx.content.findUnique({
          where: { id: session.contentId },
          select: { type: true },
        });
        if (contentRow?.type === 'MOVIE') {
          const now = new Date();
          const existingUc = await tx.userContent.findUnique({
            where: { userId_contentId: { userId, contentId: session.contentId } },
            select: { watchedAddedAt: true, liked: true },
          });
          const sessionLiked =
            existingUc?.liked !== null && existingUc?.liked !== undefined
              ? existingUc.liked
              : typeof session.rating === 'number'
                ? classifyRatingBucket(session.rating)
                : null;
          await tx.userContent.upsert({
            where: { userId_contentId: { userId, contentId: session.contentId } },
            update: {
              isWatched: true,
              watchedAddedAt: existingUc?.watchedAddedAt ?? now,
              ...(existingUc?.liked === null && sessionLiked !== null
                ? { liked: sessionLiked }
                : {}),
            },
            create: {
              userId,
              contentId: session.contentId,
              isWatched: true,
              watchedAddedAt: now,
              liked: sessionLiked,
            },
          });
        }
      }

      // N3: editing WatchSession updates ONLY non-deleted linked Activity rows
      await tx.activity.updateMany({
        where: {
          sessionId: session.id,
          userId,
          deletedAt: null,
        },
        data: {
          occurredAt: session.watchedAt,
          hasTime: session.hasTime,
          rating: session.rating,
          note: session.note,
        },
      });

      const [uc, allSessions] = await Promise.all([
        tx.userContent.findUnique({
          where: { userId_contentId: { userId, contentId: session.contentId } },
          select: { rating: true },
        }),
        tx.watchSession.findMany({
          where: { userId, contentId: session.contentId },
          select: { rating: true },
        }),
      ]);

      const { effectiveRating, sessionAverageRating } = computeEffectiveRating(
        uc?.rating ?? null,
        allSessions.map((s) => s.rating),
      );

      return {
        session,
        effectiveRating,
        sessionAverageRating,
      };
    });
  }

  async deleteSession(userId: string, sessionId: string): Promise<{ ok: true }> {
    const existing = await this.prisma.watchSession.findFirst({
      where: { id: sessionId, userId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Sessão não encontrada.');
    }

    await this.prisma.watchSession.delete({
      where: { id: sessionId },
    });
    return { ok: true };
  }

  async drawFromWishlist(userId: string, query: DrawWishlistQueryDto) {
    const settings = await this.prisma.userSettings.findUnique({
      where: { userId },
    });

    const contentAnd: Prisma.ContentWhereInput[] = [];
    if (query.type !== 'ALL') {
      contentAnd.push({ type: query.type });
    }
    if (query.genreIds && query.genreIds.length > 0) {
      contentAnd.push({ genres: { some: { genreId: { in: query.genreIds } } } });
    }
    if (query.maxRuntimeMinutes !== undefined) {
      contentAnd.push({
        runtimeMinutes: { not: null, lte: query.maxRuntimeMinutes },
      });
    }
    if (query.excludeContentIds && query.excludeContentIds.length > 0) {
      contentAnd.push({
        id: { notIn: query.excludeContentIds },
      });
    }

    // Apply conservative BR age filter combining query.maxBrAge and user settings via Math.min
    const movieMaxAge =
      typeof query.maxBrAge === 'number' && typeof settings?.maxCertificationMovie === 'number'
        ? Math.min(query.maxBrAge, settings.maxCertificationMovie)
        : (query.maxBrAge ?? settings?.maxCertificationMovie ?? null);
    const seriesMaxAge =
      typeof query.maxBrAge === 'number' && typeof settings?.maxCertificationSeries === 'number'
        ? Math.min(query.maxBrAge, settings.maxCertificationSeries)
        : (query.maxBrAge ?? settings?.maxCertificationSeries ?? null);

    if (query.type === 'MOVIE' && typeof movieMaxAge === 'number') {
      contentAnd.push({ effectiveBrAge: { not: null, lte: movieMaxAge } });
    } else if (query.type === 'SERIES' && typeof seriesMaxAge === 'number') {
      contentAnd.push({ effectiveBrAge: { not: null, lte: seriesMaxAge } });
    } else if (
      query.type === 'ALL' &&
      (typeof movieMaxAge === 'number' || typeof seriesMaxAge === 'number')
    ) {
      contentAnd.push({
        OR: [
          {
            type: 'MOVIE',
            ...(typeof movieMaxAge === 'number'
              ? { effectiveBrAge: { not: null, lte: movieMaxAge } }
              : {}),
          },
          {
            type: 'SERIES',
            ...(typeof seriesMaxAge === 'number'
              ? { effectiveBrAge: { not: null, lte: seriesMaxAge } }
              : {}),
          },
        ],
      });
    }

    const candidates = await this.prisma.userContent.findMany({
      where: {
        userId,
        inWishlist: true,
        ...(contentAnd.length > 0 ? { content: { AND: contentAnd } } : {}),
      },
      include: {
        content: {
          include: {
            translations: true,
            genres: { include: { genre: true } },
          },
        },
      },
    });

    if (candidates.length === 0) {
      return {
        item: null,
        totalCandidates: 0,
      };
    }

    const picked = candidates[Math.floor(Math.random() * candidates.length)];
    const sessions = await this.prisma.watchSession.findMany({
      where: { userId, contentId: picked.contentId },
      select: { rating: true },
    });

    return {
      item: toContentCardDto(
        picked.content,
        picked,
        sessions.map((s) => s.rating),
        settings?.languageContent ?? 'pt-BR',
      ),
      totalCandidates: candidates.length,
    };
  }

  async exportLibrary(userId: string, query: ExportQueryDto) {
    const [items, sessions] = await Promise.all([
      this.prisma.userContent.findMany({
        where: { userId },
        include: {
          content: {
            include: {
              translations: true,
              genres: { include: { genre: true } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.watchSession.findMany({
        where: { userId },
        orderBy: { watchedAt: 'desc' },
      }),
    ]);

    const sessionsByContent = new Map<number, typeof sessions>();
    for (const s of sessions) {
      const arr = sessionsByContent.get(s.contentId) ?? [];
      arr.push(s);
      sessionsByContent.set(s.contentId, arr);
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const dataExport = await this.prisma.dataExport.create({
      data: {
        userId,
        kind: 'MY_LIST',
        format: query.format,
        status: 'DONE',
        completedAt: now,
        expiresAt,
      },
    });

    const rows = items.map((uc) => {
      const contentSessions = sessionsByContent.get(uc.contentId) ?? [];
      const { effectiveRating, sessionAverageRating } = computeEffectiveRating(
        uc.rating,
        contentSessions.map((s) => s.rating),
      );
      const localized = resolveLocalizedTranslation(
        uc.content.translations,
        uc.content.originalTitle,
      );

      return {
        contentId: uc.contentId,
        type: uc.content.type,
        tmdbId: uc.content.tmdbId,
        title: localized.title,
        originalTitle: uc.content.originalTitle,
        releaseYear: uc.content.releaseYear,
        genres: uc.content.genres.map((g) => g.genre.name),
        isWatched: uc.isWatched,
        watchedAddedAt: uc.watchedAddedAt?.toISOString() ?? null,
        inWishlist: uc.inWishlist,
        wishlistAddedAt: uc.wishlistAddedAt?.toISOString() ?? null,
        isFavorite: uc.isFavorite,
        favoriteAddedAt: uc.favoriteAddedAt?.toISOString() ?? null,
        liked: uc.liked,
        rating: uc.rating,
        effectiveRating,
        sessionAverageRating,
        note: uc.note,
        sessions: contentSessions.map((s) => ({
          id: s.id,
          status: s.status,
          watchedAt: s.watchedAt.toISOString(),
          hasTime: s.hasTime,
          rating: s.rating,
          note: s.note,
        })),
      };
    });

    if (query.format === 'CSV') {
      const header = [
        'contentId',
        'type',
        'tmdbId',
        'title',
        'originalTitle',
        'releaseYear',
        'genres',
        'isWatched',
        'watchedAddedAt',
        'inWishlist',
        'wishlistAddedAt',
        'isFavorite',
        'favoriteAddedAt',
        'liked',
        'rating',
        'effectiveRating',
        'sessionAverageRating',
        'sessionCount',
        'note',
      ].join(',');

      const lines = rows.map((r) =>
        [
          r.contentId,
          r.type,
          r.tmdbId,
          r.title,
          r.originalTitle,
          r.releaseYear,
          r.genres.join('; '),
          r.isWatched,
          r.watchedAddedAt,
          r.inWishlist,
          r.wishlistAddedAt,
          r.isFavorite,
          r.favoriteAddedAt,
          r.liked,
          r.rating,
          r.effectiveRating,
          r.sessionAverageRating,
          r.sessions.length,
          r.note,
        ]
          .map(escapeCsvField)
          .join(','),
      );

      return {
        format: 'CSV' as const,
        exportId: dataExport.id,
        filename: 'cinematch-library.csv',
        contentType: 'text/csv; charset=utf-8',
        body: [header, ...lines].join('\r\n'),
      };
    }

      return {
        format: 'JSON' as const,
        exportId: dataExport.id,
        filename: 'cinematch-library.json',
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(
          {
            exportId: dataExport.id,
            exportedAt: now.toISOString(),
            totalItems: rows.length,
            items: rows,
          },
          null,
          2,
        ),
      };
  }

  async getLibraryBadges(userId: string) {
    const [userContents, sessions, userSeries] = await Promise.all([
      this.prisma.userContent.findMany({
        where: { userId },
        select: {
          contentId: true,
          isWatched: true,
          inWishlist: true,
          liked: true,
          rating: true,
          content: {
            select: {
              tmdbId: true,
              type: true,
            },
          },
        },
      }),
      this.prisma.watchSession.findMany({
        where: { userId },
        select: {
          contentId: true,
          rating: true,
          content: {
            select: {
              tmdbId: true,
              type: true,
            },
          },
        },
      }),
      this.prisma.userSeries.findMany({
        where: { userId },
        select: {
          seriesId: true,
          status: true,
        },
      }),
    ]);

    const ucByContent = new Map(userContents.map((uc) => [uc.contentId, uc]));
    const sessionsByContent = new Map<
      number,
      { ratings: Array<number | null>; tmdbId: number | null; type: 'MOVIE' | 'SERIES' }
    >();
    for (const s of sessions) {
      const existing = sessionsByContent.get(s.contentId) ?? {
        ratings: [],
        tmdbId: s.content.tmdbId,
        type: s.content.type,
      };
      existing.ratings.push(s.rating);
      sessionsByContent.set(s.contentId, existing);
    }

    const seriesStatusByContent = new Map<number, 'IN_PROGRESS' | 'COMPLETED'>();
    for (const us of userSeries) {
      if (us.status === 'COMPLETED') {
        seriesStatusByContent.set(us.seriesId, 'COMPLETED');
      } else if (us.status === 'WATCHING' || us.status === 'PAUSED') {
        seriesStatusByContent.set(us.seriesId, 'IN_PROGRESS');
      }
    }

    const allIds = new Set<number>([
      ...ucByContent.keys(),
      ...sessionsByContent.keys(),
      ...seriesStatusByContent.keys(),
    ]);

    const items = Array.from(allIds).map((contentId) => {
      const uc = ucByContent.get(contentId);
      const sess = sessionsByContent.get(contentId);
      const seriesStatus = seriesStatusByContent.get(contentId) ?? null;
      const type: 'MOVIE' | 'SERIES' =
        uc?.content.type ?? sess?.type ?? (seriesStatus ? 'SERIES' : 'MOVIE');
      const tmdbId = uc?.content.tmdbId ?? sess?.tmdbId ?? null;
      const sessionRatings = sess?.ratings ?? [];
      const { effectiveRating } = computeEffectiveRating(uc?.rating ?? null, sessionRatings);
      const hasAnySession = sessionRatings.length > 0;
      const isWatched =
        uc?.isWatched === false
          ? false
          : Boolean(
              uc?.isWatched ||
                (type === 'MOVIE' && hasAnySession) ||
                seriesStatus === 'COMPLETED',
            );

      return {
        contentId,
        tmdbId,
        type,
        isWatched,
        inWishlist: Boolean(uc?.inWishlist),
        liked: uc?.liked ?? null,
        rating: effectiveRating ?? null,
        seriesStatus,
      };
    });

    return { items };
  }

  async getLibrarySummary(userId: string) {
    const [
      watched,
      wishlist,
      favorites,
      rated,
      collections,
      abandonedSeries,
      releaseAlerts,
      blocked,
      recentSeriesRows,
      recentMovieRows,
      settings,
    ] = await Promise.all([
      this.prisma.userContent.count({ where: { userId, isWatched: true } }),
      this.prisma.userContent.count({ where: { userId, inWishlist: true } }),
      this.prisma.userContent.count({ where: { userId, isFavorite: true } }),
      this.prisma.userContent.count({
        where: {
          userId,
          OR: [
            { rating: { not: null } },
            { content: { watchSessions: { some: { userId, rating: { not: null } } } } },
          ],
        },
      }),
      this.prisma.collection.count({ where: { userId, deletedAt: null } }),
      this.prisma.userSeries.count({ where: { userId, status: 'ABANDONED' } }),
      this.prisma.userReleaseAlert.count({ where: { userId } }),
      this.prisma.blockedEntity.count({ where: { userId } }),
      this.prisma.userSeries.findMany({
        where: { userId },
        orderBy: { lastInteractionAt: 'desc' },
        take: 10,
        select: { seriesId: true },
      }),
      this.prisma.userContent.findMany({
        where: {
          userId,
          isWatched: true,
          content: { type: 'MOVIE' },
        },
        orderBy: [{ watchedAddedAt: 'desc' }, { updatedAt: 'desc' }],
        take: 10,
        select: { contentId: true },
      }),
      this.prisma.userSettings.findUnique({
        where: { userId },
        select: { languageContent: true },
      }),
    ]);

    const preferredLanguage = settings?.languageContent ?? 'pt-BR';
    const seriesIds = recentSeriesRows.map((r) => r.seriesId);
    const movieIds = recentMovieRows.map((r) => r.contentId);
    const combinedIds = [...new Set([...seriesIds, ...movieIds])];
    const cardMap = await loadContentCardMap(this.prisma, combinedIds, userId, preferredLanguage);

    return {
      counts: {
        watched,
        wishlist,
        favorites,
        rated,
        collections,
        abandonedSeries,
        releaseAlerts,
        blocked,
      },
      recentSeries: seriesIds
        .map((id) => cardMap.get(id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c)),
      recentMovies: movieIds
        .map((id) => cardMap.get(id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c)),
    };
  }

  private parseCsvMatrix(rawText: string): string[][] {
    const text = rawText.replace(/^\uFEFF/, '');
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentCell = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            currentCell += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          currentCell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentCell.trim());
        currentCell = '';
      } else if (ch === '\r') {
        if (text[i + 1] === '\n') i += 1;
        currentRow.push(currentCell.trim());
        if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else if (ch === '\n') {
        currentRow.push(currentCell.trim());
        if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += ch;
      }
    }

    currentRow.push(currentCell.trim());
    if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
    return rows;
  }

  private mapExternalRatingToBuckets(raw: unknown, maxScale = 10): number | null {
    const num = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(',', '.'));
    if (!Number.isFinite(num) || num <= 0) return null;
    const normalized = maxScale === 5 ? (num / 5) * 6 : maxScale === 6 ? num : (num / 10) * 6;
    return Math.min(6, Math.max(1, Math.round(normalized)));
  }

  private parseImportDate(raw: string | null | undefined): Date | null {
    if (!raw || !raw.trim()) return null;
    const cleaned = raw.trim();
    const dmy = cleaned.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (dmy) {
      const day = Number(dmy[1]);
      const month = Number(dmy[2]);
      const yearRaw = Number(dmy[3]);
      const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
      const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T00:00:00.000Z`;
      const parsed = new Date(iso);
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
    const parsed = new Date(cleaned.length === 10 ? `${cleaned}T00:00:00.000Z` : cleaned);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  async importFromFile(userId: string, dto: ImportLibraryDto) {
    type ParsedImportRow = {
      title: string;
      year: number | null;
      type: 'MOVIE' | 'SERIES' | null;
      imdbId: string | null;
      tmdbId: number | null;
      rating: number | null;
      watchedAt: Date | null;
      inWishlist: boolean;
      isFavorite: boolean;
      note: string | null;
    };

    const parsedRows: ParsedImportRow[] = [];
    let detectedSource = dto.source;
    const trimmed = dto.content.trim();
    const looksJson = dto.format === 'JSON' || trimmed.startsWith('{') || trimmed.startsWith('[');

    if (looksJson) {
      let jsonVal: unknown;
      try {
        jsonVal = JSON.parse(trimmed);
      } catch {
        throw new BadRequestException('Arquivo JSON inválido ou corrompido.');
      }

      if (
        jsonVal &&
        typeof jsonVal === 'object' &&
        !Array.isArray(jsonVal) &&
        Array.isArray((jsonVal as Record<string, unknown>).items)
      ) {
        if (detectedSource === 'AUTO') detectedSource = 'CINEMATCH_BACKUP';
        const items = (jsonVal as { items: Array<Record<string, unknown>> }).items;
        for (const item of items.slice(0, 1000)) {
          const title = String(item.title ?? item.originalTitle ?? '').trim();
          if (!title) continue;
          const rawType = String(item.type ?? '').toUpperCase();
          const type = rawType === 'SERIES' ? 'SERIES' : rawType === 'MOVIE' ? 'MOVIE' : null;
          parsedRows.push({
            title,
            year: typeof item.releaseYear === 'number' ? item.releaseYear : null,
            type,
            imdbId: typeof item.imdbId === 'string' ? item.imdbId : null,
            tmdbId: typeof item.tmdbId === 'number' ? item.tmdbId : null,
            rating: this.mapExternalRatingToBuckets(item.rating ?? item.effectiveRating, 6),
            watchedAt: this.parseImportDate(
              typeof item.watchedAddedAt === 'string' ? item.watchedAddedAt : null,
            ),
            inWishlist: Boolean(item.inWishlist),
            isFavorite: Boolean(item.isFavorite),
            note: typeof item.note === 'string' ? item.note : null,
          });
        }
      } else if (Array.isArray(jsonVal)) {
        if (detectedSource === 'AUTO') detectedSource = 'TRAKT';
        for (const entry of jsonVal.slice(0, 1000)) {
          if (!entry || typeof entry !== 'object') continue;
          const obj = entry as Record<string, unknown>;
          const mediaObj =
            (obj.movie as Record<string, unknown> | undefined) ??
            (obj.show as Record<string, unknown> | undefined) ??
            obj;
          const ids = (mediaObj.ids as Record<string, unknown> | undefined) ?? {};
          const title = String(mediaObj.title ?? obj.title ?? '').trim();
          if (!title) continue;
          const type = obj.show ? 'SERIES' : obj.movie ? 'MOVIE' : null;
          parsedRows.push({
            title,
            year: typeof mediaObj.year === 'number' ? mediaObj.year : null,
            type,
            imdbId: typeof ids.imdb === 'string' ? ids.imdb : null,
            tmdbId: typeof ids.tmdb === 'number' ? ids.tmdb : null,
            rating: this.mapExternalRatingToBuckets(obj.rating, 10),
            watchedAt: this.parseImportDate(
              typeof obj.watched_at === 'string'
                ? obj.watched_at
                : typeof obj.listed_at === 'string'
                  ? obj.listed_at
                  : null,
            ),
            inWishlist: obj.listed_at !== undefined && obj.watched_at === undefined,
            isFavorite: false,
            note: null,
          });
        }
      }
    } else {
      const matrix = this.parseCsvMatrix(dto.content);
      if (matrix.length < 2) {
        throw new BadRequestException('CSV sem registros válidos para importação.');
      }
      const headers = matrix[0].map((h) => h.toLowerCase());
      const colIndex = (candidates: string[]) =>
        headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

      if (detectedSource === 'AUTO') {
        if (headers.includes('const') || headers.includes('title type')) detectedSource = 'IMDB';
        else if (headers.includes('letterboxd uri') || headers.includes('watched date'))
          detectedSource = 'LETTERBOXD';
        else if (headers.includes('date') && headers.includes('title') && headers.length <= 3)
          detectedSource = 'NETFLIX';
        else if (headers.some((h) => h.includes('tvshow') || h.includes('episode')))
          detectedSource = 'TVTIME';
        else detectedSource = 'IMDB';
      }

      const idxTitle = colIndex(['title', 'name', 'series_name', 'show']);
      const idxYear = colIndex(['year']);
      const idxConst = colIndex(['const', 'imdb']);
      const idxTmdb = colIndex(['tmdb']);
      const idxType = colIndex(['title type', 'type', 'media_type']);
      const idxRating = colIndex(['your rating', 'rating']);
      const idxDate = colIndex(['watched date', 'date rated', 'watched_at', 'date']);
      const idxReview = colIndex(['review', 'note', 'comment']);

      for (const row of matrix.slice(1, 1001)) {
        const rawTitle = idxTitle >= 0 ? row[idxTitle] : row[0];
        if (!rawTitle) continue;
        // Netflix CSV includes "Series: Season X: Episode Y"
        const normalizedTitle =
          detectedSource === 'NETFLIX' && rawTitle.includes(':')
            ? rawTitle.split(':')[0].trim()
            : rawTitle.trim();
        if (!normalizedTitle) continue;

        const rawYear = idxYear >= 0 ? Number(row[idxYear]) : NaN;
        const rawType = idxType >= 0 ? row[idxType].toLowerCase() : '';
        const type: 'MOVIE' | 'SERIES' | null =
          rawType.includes('series') || rawType.includes('tv') || rawType.includes('show')
            ? 'SERIES'
            : rawType.includes('movie') || rawType.includes('film')
              ? 'MOVIE'
              : detectedSource === 'LETTERBOXD'
                ? 'MOVIE'
                : detectedSource === 'TVTIME'
                  ? 'SERIES'
                  : null;

        const maxScale = detectedSource === 'LETTERBOXD' ? 5 : 10;
        parsedRows.push({
          title: normalizedTitle,
          year: Number.isInteger(rawYear) && rawYear > 1880 ? rawYear : null,
          type,
          imdbId: idxConst >= 0 && /^tt\d+$/i.test(row[idxConst] ?? '') ? row[idxConst] : null,
          tmdbId: idxTmdb >= 0 && /^\d+$/.test(row[idxTmdb] ?? '') ? Number(row[idxTmdb]) : null,
          rating: idxRating >= 0 ? this.mapExternalRatingToBuckets(row[idxRating], maxScale) : null,
          watchedAt: idxDate >= 0 ? this.parseImportDate(row[idxDate]) : null,
          inWishlist: false,
          isFavorite: false,
          note: idxReview >= 0 && row[idxReview] ? row[idxReview].slice(0, 500) : null,
        });
      }
    }

    const dedupMap = new Map<string, ParsedImportRow>();
    for (const r of parsedRows) {
      const key = `${r.title.toLowerCase()}:${r.year ?? ''}:${r.type ?? ''}`;
      if (!dedupMap.has(key)) {
        dedupMap.set(key, r);
      }
    }
    const itemsToProcess = [...dedupMap.values()];

    const preview: Array<{
      title: string;
      year: number | null;
      type: 'MOVIE' | 'SERIES' | null;
      rating: number | null;
      watchedAt: string | null;
      matchedContentId: number | null;
      status: 'matched' | 'unmatched';
    }> = [];

    let matchedCount = 0;
    let importedCount = 0;
    let skippedCount = 0;
    let tmdbLookupsUsed = 0;

    // Pré-carrega sessões e conteúdos existentes por IMDb/TMDB para evitar duplicatas e N+1
    const candidateImdbIds = Array.from(
      new Set(itemsToProcess.map((i) => i.imdbId).filter((v): v is string => Boolean(v))),
    );
    const candidateTmdbIds = Array.from(
      new Set(itemsToProcess.map((i) => i.tmdbId).filter((v): v is number => typeof v === 'number')),
    );
    const [preloadedByImdb, preloadedByTmdb] = await Promise.all([
      candidateImdbIds.length > 0 && typeof this.prisma.content?.findMany === 'function'
        ? this.prisma.content.findMany({
            where: { imdbId: { in: candidateImdbIds } },
            select: { id: true, type: true, imdbId: true },
          })
        : Promise.resolve([]),
      candidateTmdbIds.length > 0 && typeof this.prisma.content?.findMany === 'function'
        ? this.prisma.content.findMany({
            where: { tmdbId: { in: candidateTmdbIds } },
            select: { id: true, type: true, tmdbId: true },
          })
        : Promise.resolve([]),
    ]);
    const contentByImdb = new Map(
      preloadedByImdb.filter((c) => c.imdbId).map((c) => [c.imdbId!, { id: c.id, type: c.type }]),
    );
    const contentByTypeTmdb = new Map(
      preloadedByTmdb.map((c) => [`${c.type}:${c.tmdbId}`, { id: c.id, type: c.type }]),
    );

    const existingSessionsSet = new Set<string>();
    if (!dto.dryRun && typeof this.prisma.watchSession?.findMany === 'function') {
      const existingSessions = await this.prisma.watchSession.findMany({
        where: { userId },
        select: { contentId: true, watchedAt: true },
      });
      for (const s of existingSessions) {
        if (s.watchedAt) {
          existingSessionsSet.add(`${s.contentId}:${s.watchedAt.toISOString().slice(0, 10)}`);
        }
      }
    }

    const pendingWrites: Array<{
      item: ParsedImportRow;
      matched: { id: number; type: 'MOVIE' | 'SERIES' };
    }> = [];

    // Pré-carrega títulos existentes em lote para reduzir queries N+1
    const unmatchedTitles = Array.from(
      new Set(
        itemsToProcess
          .filter(
            (item) =>
              !(item.imdbId && contentByImdb.has(item.imdbId)) &&
              !(item.tmdbId && item.type && contentByTypeTmdb.has(`${item.type}:${item.tmdbId}`)),
          )
          .map((item) => item.title.trim())
          .filter(Boolean),
      ),
    );
    const titleMatchedContents =
      unmatchedTitles.length > 0 && typeof this.prisma.content?.findMany === 'function'
        ? await this.prisma.content.findMany({
            where: {
              OR: [
                { originalTitle: { in: unmatchedTitles, mode: 'insensitive' } },
                { translations: { some: { title: { in: unmatchedTitles, mode: 'insensitive' } } } },
              ],
            },
            select: {
              id: true,
              type: true,
              releaseYear: true,
              originalTitle: true,
              translations: { select: { title: true } },
            },
          })
        : [];
    const contentByTitleKey = new Map<string, { id: number; type: 'MOVIE' | 'SERIES' }>();
    for (const c of titleMatchedContents) {
      const titles = [c.originalTitle, ...c.translations.map((t) => t.title)];
      for (const t of titles) {
        const lower = t.trim().toLowerCase();
        if (!lower) continue;
        const specificKey = `${lower}:${c.type}:${c.releaseYear ?? ''}`;
        if (!contentByTitleKey.has(specificKey)) {
          contentByTitleKey.set(specificKey, { id: c.id, type: c.type });
        }
        const broadKey = `${lower}::`;
        if (!contentByTitleKey.has(broadKey)) {
          contentByTitleKey.set(broadKey, { id: c.id, type: c.type });
        }
      }
    }

    for (const item of itemsToProcess) {
      const lowerTitle = item.title.trim().toLowerCase();
      let matched =
        (item.imdbId ? contentByImdb.get(item.imdbId) ?? null : null) ??
        (item.tmdbId && item.type
          ? contentByTypeTmdb.get(`${item.type}:${item.tmdbId}`) ?? null
          : null) ??
        contentByTitleKey.get(`${lowerTitle}:${item.type ?? ''}:${item.year ?? ''}`) ??
        contentByTitleKey.get(`${lowerTitle}::`) ??
        null;

      if (
        !matched &&
        !dto.dryRun &&
        tmdbLookupsUsed < 15 &&
        this.tmdb?.isConfigured() &&
        this.catalogService
      ) {
        tmdbLookupsUsed += 1;
        const searchType = item.type ?? 'MOVIE';
        const res = await this.tmdb.search(searchType, item.title, 1).catch(() => null);
        const top =
          res?.results?.find((r) => {
            if (!item.year) return true;
            const date = r.release_date || r.first_air_date || '';
            return date.startsWith(String(item.year));
          }) ?? res?.results?.[0];
        if (top?.id) {
          const synced = await this.catalogService
            .syncFromTmdb(searchType, top.id, { skipEpisodes: true, skipDetailReturn: true })
            .catch(() => null);
          if (synced?.id) {
            matched = { id: synced.id, type: searchType };
          }
        }
      }

      if (matched) {
        matchedCount += 1;
      } else {
        skippedCount += 1;
      }

      if (preview.length < 40) {
        preview.push({
          title: item.title,
          year: item.year,
          type: item.type,
          rating: item.rating,
          watchedAt: item.watchedAt ? item.watchedAt.toISOString().slice(0, 10) : null,
          matchedContentId: matched?.id ?? null,
          status: matched ? 'matched' : 'unmatched',
        });
      }

      if (!dto.dryRun && matched) {
        pendingWrites.push({ item, matched });
      }
    }

    if (!dto.dryRun && pendingWrites.length > 0) {
      for (let i = 0; i < pendingWrites.length; i += 20) {
        const chunk = pendingWrites.slice(i, i + 20);
        const chunkContentIds = Array.from(new Set(chunk.map((c) => c.matched.id)));
        await this.prisma.$transaction(async (tx) => {
          const existingRows = await tx.userContent.findMany({
            where: { userId, contentId: { in: chunkContentIds } },
          });
          const existingByContentId = new Map(existingRows.map((r) => [r.contentId, r]));

          for (const { item, matched } of chunk) {
            const now = item.watchedAt ?? new Date();
            const isWatched = !item.inWishlist;
            const liked =
              item.rating !== null ? classifyRatingBucket(item.rating) : isWatched ? true : null;
            const existing = existingByContentId.get(matched.id);

            const savedUc = await tx.userContent.upsert({
              where: { userId_contentId: { userId, contentId: matched.id } },
              update: {
                isWatched: existing?.isWatched || isWatched,
                watchedAddedAt: existing?.watchedAddedAt ?? (isWatched ? now : null),
                inWishlist: existing?.inWishlist || item.inWishlist,
                wishlistAddedAt: existing?.wishlistAddedAt ?? (item.inWishlist ? now : null),
                isFavorite: existing?.isFavorite || item.isFavorite,
                favoriteAddedAt: existing?.favoriteAddedAt ?? (item.isFavorite ? now : null),
                rating: existing?.rating ?? item.rating,
                ratedAt: existing?.ratedAt ?? (item.rating !== null ? now : null),
                liked: existing?.liked ?? liked,
                note: existing?.note ?? item.note,
              },
              create: {
                userId,
                contentId: matched.id,
                isWatched,
                watchedAddedAt: isWatched ? now : null,
                inWishlist: item.inWishlist,
                wishlistAddedAt: item.inWishlist ? now : null,
                isFavorite: item.isFavorite,
                favoriteAddedAt: item.isFavorite ? now : null,
                rating: item.rating,
                ratedAt: item.rating !== null ? now : null,
                liked,
                note: item.note,
              },
            });
            existingByContentId.set(matched.id, savedUc);

            if (isWatched && item.watchedAt) {
              const sessionKey = `${matched.id}:${item.watchedAt.toISOString().slice(0, 10)}`;
              if (!existingSessionsSet.has(sessionKey)) {
                existingSessionsSet.add(sessionKey);
                await tx.watchSession.create({
                  data: {
                    userId,
                    contentId: matched.id,
                    status: 'FINISHED',
                    watchedAt: item.watchedAt,
                    hasTime: false,
                    rating: item.rating,
                    note: item.note,
                  },
                });
              }
            }
          }
        });
        importedCount += chunk.length;
      }
    }

    return {
      detectedSource,
      parsedCount: itemsToProcess.length,
      matchedCount,
      importedCount: dto.dryRun ? 0 : importedCount,
      skippedCount,
      dryRun: dto.dryRun,
      preview,
    };
  }

  async getWatchlistRadar(userId: string): Promise<{ contentIds: number[] }> {
    const userProviders = await this.prisma.userStreamingProvider.findMany({
      where: { userId },
      select: { providerId: true },
    });

    const preferredIds = userProviders.map((p) => p.providerId);
    const rows = await this.prisma.userContent.findMany({
      where: {
        userId,
        inWishlist: true,
        content: {
          availability: {
            some: {
              country: 'BR',
              ...(preferredIds.length > 0 ? { providerId: { in: preferredIds } } : {}),
            },
          },
        },
      },
      select: { contentId: true },
    });

    return { contentIds: rows.map((r) => r.contentId) };
  }
}
