import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { ActivityType, Prisma } from '@cinematch/database';
import { classifyRatingBucket, computeEffectiveRating, escapeCsvField } from '@cinematch/shared';
import {
  isContentUnreleased,
  resolveLocalizedTranslation,
  toContentCardDto,
} from '../../common/content-helpers';
import { PrismaService } from '../../prisma/prisma.service';
import { RecommendationsService } from '../recommendations/recommendations.service';
import type {
  CreateSessionDto,
  DrawWishlistQueryDto,
  ExportQueryDto,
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
  ) {}

  async listLibrary(userId: string, query: LibraryListQueryDto) {
    const tabWhere: Prisma.UserContentWhereInput =
      query.tab === 'WATCHED'
        ? { isWatched: true }
        : query.tab === 'WISHLIST'
          ? { inWishlist: true }
          : { isFavorite: true };

    const contentFilters: Prisma.ContentWhereInput[] = [];
    if (query.type !== 'ALL') {
      contentFilters.push({ type: query.type });
    }
    if (query.providerIds && query.providerIds.length > 0) {
      contentFilters.push({
        availability: {
          some: {
            providerId: { in: query.providerIds },
          },
        },
      });
    }

    const where: Prisma.UserContentWhereInput = {
      userId,
      ...tabWhere,
      ...(contentFilters.length > 0
        ? {
            content:
              contentFilters.length === 1 ? contentFilters[0] : { AND: contentFilters },
          }
        : {}),
    };

    const [rows, sessions] = await Promise.all([
      this.prisma.userContent.findMany({
        where,
        include: {
          content: {
            include: {
              translations: true,
              genres: { include: { genre: true } },
            },
          },
        },
      }),
      this.prisma.watchSession.findMany({
        where: { userId },
        select: { contentId: true, rating: true },
      }),
    ]);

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

    enriched.sort((a, b) => {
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

    const total = enriched.length;
    const start = (query.page - 1) * query.limit;
    const paged = enriched.slice(start, start + query.limit).map((entry) => ({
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

      const nextInWishlist = dto.inWishlist ?? existing?.inWishlist ?? false;
      const nextIsFavorite = dto.isFavorite ?? existing?.isFavorite ?? false;
      const nextNote = dto.note !== undefined ? dto.note : (existing?.note ?? null);

      const watchedAddedAt = nextIsWatched
        ? (existing?.watchedAddedAt ?? now)
        : dto.isWatched === false
          ? null
          : (existing?.watchedAddedAt ?? null);
      const wishlistAddedAt =
        dto.inWishlist === undefined
          ? (existing?.wishlistAddedAt ?? null)
          : dto.inWishlist
            ? (existing?.wishlistAddedAt ?? now)
            : null;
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
      if (dto.inWishlist === true && !existing?.inWishlist) {
        activitiesToCreate.push({ type: 'WISHLIST_ADDED' });
      } else if (dto.inWishlist === false && existing?.inWishlist) {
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
      try {
        await this.recommendationsService.recalibrateActiveProfile(userId);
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
      select: { id: true, status: true, releaseDate: true },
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

      if (dto.status === 'FINISHED') {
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

    // Apply conservative BR age filter if query.maxBrAge or user settings limit is active
    if (query.maxBrAge !== undefined) {
      contentAnd.push({ effectiveBrAge: { not: null, lte: query.maxBrAge } });
    } else if (settings) {
      if (query.type === 'MOVIE' && typeof settings.maxCertificationMovie === 'number') {
        contentAnd.push({ effectiveBrAge: { not: null, lte: settings.maxCertificationMovie } });
      } else if (query.type === 'SERIES' && typeof settings.maxCertificationSeries === 'number') {
        contentAnd.push({ effectiveBrAge: { not: null, lte: settings.maxCertificationSeries } });
      } else if (
        query.type === 'ALL' &&
        (typeof settings.maxCertificationMovie === 'number' ||
          typeof settings.maxCertificationSeries === 'number')
      ) {
        contentAnd.push({
          OR: [
            {
              type: 'MOVIE',
              ...(typeof settings.maxCertificationMovie === 'number'
                ? { effectiveBrAge: { not: null, lte: settings.maxCertificationMovie } }
                : {}),
            },
            {
              type: 'SERIES',
              ...(typeof settings.maxCertificationSeries === 'number'
                ? { effectiveBrAge: { not: null, lte: settings.maxCertificationSeries } }
                : {}),
            },
          ],
        });
      }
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
}
