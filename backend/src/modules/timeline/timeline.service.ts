import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@claquet/database';
import { loadContentCardMap } from '../../common/content-card-loader';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  CreateDiaryEntryDto,
  DiaryQueryDto,
  TimelineQueryDto,
  UpdateDiaryEntryDto,
} from './timeline.dto';

@Injectable()
export class TimelineService {
  constructor(private readonly prisma: PrismaService) {}

  private async getUserPreferredLanguage(userId: string): Promise<string> {
    const settings = await this.prisma.userSettings.findUnique({
      where: { userId },
      select: { languageContent: true },
    });
    return settings?.languageContent ?? 'pt-BR';
  }

  async listTimeline(userId: string, query: TimelineQueryDto) {
    const where: Prisma.ActivityWhereInput = {
      userId,
      ...(query.includeDeleted ? {} : { deletedAt: null }),
      ...(query.type ? { type: query.type } : {}),
      ...(query.platform
        ? {
            metadata: {
              path: ['platform'],
              equals: query.platform,
            },
          }
        : {}),
      ...(query.contentId ? { contentId: query.contentId } : {}),
      ...(query.q
        ? {
            OR: [
              { note: { contains: query.q, mode: 'insensitive' } },
              {
                content: {
                  OR: [
                    { originalTitle: { contains: query.q, mode: 'insensitive' } },
                    {
                      translations: {
                        some: { title: { contains: query.q, mode: 'insensitive' } },
                      },
                    },
                  ],
                },
              },
            ],
          }
        : {}),
      ...(query.dateFrom || query.dateTo
        ? {
            occurredAt: {
              ...(query.dateFrom ? { gte: query.dateFrom } : {}),
              ...(query.dateTo ? { lte: query.dateTo } : {}),
            },
          }
        : {}),
    };

    const skip = (query.page - 1) * query.limit;
    const sortDir = query.order === 'asc' ? 'asc' : 'desc';

    const [total, activities, preferredLanguage] = await Promise.all([
      this.prisma.activity.count({ where }),
      this.prisma.activity.findMany({
        where,
        include: {
          episode: {
            select: {
              id: true,
              episodeNumber: true,
              name: true,
              season: { select: { seasonNumber: true } },
            },
          },
        },
        orderBy: [{ occurredAt: sortDir }, { createdAt: sortDir }],
        skip,
        take: query.limit,
      }),
      this.getUserPreferredLanguage(userId),
    ]);

    const contentIds = activities
      .map((a) => a.contentId)
      .filter((id): id is number => id !== null);
    const cardMap = await loadContentCardMap(
      this.prisma,
      contentIds,
      userId,
      preferredLanguage,
    );

    const items = activities.map((act) => ({
      id: act.id,
      type: act.type,
      occurredAt: act.occurredAt.toISOString(),
      hasTime: act.hasTime,
      rating: act.rating,
      note: act.note,
      metadata: act.metadata,
      deletedAt: act.deletedAt ? act.deletedAt.toISOString() : null,
      content: act.contentId !== null ? (cardMap.get(act.contentId) ?? null) : null,
      episode: act.episode
        ? {
            id: act.episode.id,
            episodeNumber: act.episode.episodeNumber,
            seasonNumber: act.episode.season.seasonNumber,
            name: act.episode.name,
          }
        : null,
      sessionId: act.sessionId,
    }));

    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async softDeleteActivity(userId: string, activityId: string) {
    const existing = await this.prisma.activity.findFirst({
      where: { id: activityId, userId },
      select: { id: true, deletedAt: true },
    });
    if (!existing) {
      throw new NotFoundException('Atividade não encontrada.');
    }

    const deletedAt = existing.deletedAt ?? new Date();
    if (!existing.deletedAt) {
      await this.prisma.activity.update({
        where: { id: activityId },
        data: { deletedAt },
      });
    }

    return {
      ok: true,
      id: activityId,
      deletedAt: deletedAt.toISOString(),
    };
  }

  async restoreActivity(userId: string, activityId: string) {
    const existing = await this.prisma.activity.findFirst({
      where: { id: activityId, userId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Atividade não encontrada.');
    }

    await this.prisma.activity.update({
      where: { id: activityId },
      data: { deletedAt: null },
    });

    return {
      ok: true,
      id: activityId,
      deletedAt: null,
    };
  }

  async listDiary(userId: string, query: DiaryQueryDto) {
    const skip = (query.page - 1) * query.limit;
    const preferredLanguage = await this.getUserPreferredLanguage(userId);

    let total: number;
    let entries: Array<{
      id: string;
      entryDate: Date;
      body: string;
      contentId: number | null;
      sessionId: string | null;
      activityId: string | null;
      createdAt: Date;
      updatedAt: Date;
    }>;

    if (query.q) {
      const conditions: Prisma.Sql[] = [
        Prisma.sql`d."userId" = ${userId}::uuid`,
        Prisma.sql`d."deletedAt" IS NULL`,
        Prisma.sql`
          to_tsvector('pg_catalog.simple'::regconfig, public.immutable_unaccent(d."body"))
          @@ websearch_to_tsquery('pg_catalog.simple'::regconfig, public.immutable_unaccent(${query.q}))
        `,
      ];

      if (query.contentId !== undefined) {
        conditions.push(Prisma.sql`d."contentId" = ${query.contentId}`);
      }
      if (query.dateFrom !== undefined) {
        conditions.push(Prisma.sql`d."entryDate" >= ${query.dateFrom}`);
      }
      if (query.dateTo !== undefined) {
        conditions.push(Prisma.sql`d."entryDate" <= ${query.dateTo}`);
      }

      const whereSql = Prisma.join(conditions, ' AND ');

      const [countRows, idRows] = await Promise.all([
        this.prisma.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
          SELECT COUNT(*)::bigint AS total
          FROM "DiaryEntry" d
          WHERE ${whereSql}
        `),
        this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT d."id"::text AS id
          FROM "DiaryEntry" d
          WHERE ${whereSql}
          ORDER BY d."entryDate" DESC, d."createdAt" DESC
          LIMIT ${query.limit}
          OFFSET ${skip}
        `),
      ]);

      total = Number(countRows[0]?.total ?? 0n);
      const ids = idRows.map((r) => r.id);

      if (ids.length === 0) {
        entries = [];
      } else {
        const fetched = await this.prisma.diaryEntry.findMany({
          where: { id: { in: ids } },
        });
        const byId = new Map(fetched.map((e) => [e.id, e]));
        entries = ids
          .map((id) => byId.get(id))
          .filter((e): e is NonNullable<typeof e> => Boolean(e));
      }
    } else {
      const where: Prisma.DiaryEntryWhereInput = {
        userId,
        deletedAt: null,
        ...(query.contentId ? { contentId: query.contentId } : {}),
        ...(query.dateFrom || query.dateTo
          ? {
              entryDate: {
                ...(query.dateFrom ? { gte: query.dateFrom } : {}),
                ...(query.dateTo ? { lte: query.dateTo } : {}),
              },
            }
          : {}),
      };

      const [countRes, rows] = await Promise.all([
        this.prisma.diaryEntry.count({ where }),
        this.prisma.diaryEntry.findMany({
          where,
          orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
          skip,
          take: query.limit,
        }),
      ]);

      total = countRes;
      entries = rows;
    }

    const contentIds = entries
      .map((e) => e.contentId)
      .filter((id): id is number => id !== null);
    const cardMap = await loadContentCardMap(
      this.prisma,
      contentIds,
      userId,
      preferredLanguage,
    );

    const items = entries.map((entry) => ({
      id: entry.id,
      entryDate: entry.entryDate.toISOString(),
      body: entry.body,
      contentId: entry.contentId,
      sessionId: entry.sessionId,
      activityId: entry.activityId,
      content:
        entry.contentId !== null ? (cardMap.get(entry.contentId) ?? null) : null,
      createdAt: entry.createdAt.toISOString(),
      updatedAt: entry.updatedAt.toISOString(),
    }));

    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  private async hydrateDiaryEntry(
    userId: string,
    entry: {
      id: string;
      entryDate: Date;
      body: string;
      contentId: number | null;
      sessionId: string | null;
      activityId: string | null;
      createdAt: Date;
      updatedAt: Date;
    },
  ) {
    let content = null;
    if (entry.contentId !== null) {
      const preferredLanguage = await this.getUserPreferredLanguage(userId);
      const cardMap = await loadContentCardMap(
        this.prisma,
        [entry.contentId],
        userId,
        preferredLanguage,
      );
      content = cardMap.get(entry.contentId) ?? null;
    }

    return {
      id: entry.id,
      entryDate: entry.entryDate.toISOString(),
      body: entry.body,
      contentId: entry.contentId,
      sessionId: entry.sessionId,
      activityId: entry.activityId,
      content,
      createdAt: entry.createdAt.toISOString(),
      updatedAt: entry.updatedAt.toISOString(),
    };
  }

  async createDiaryEntry(userId: string, dto: CreateDiaryEntryDto) {
    if (dto.contentId !== undefined && dto.contentId !== null) {
      const content = await this.prisma.content.findUnique({
        where: { id: dto.contentId },
        select: { id: true },
      });
      if (!content) {
        throw new NotFoundException('Conteúdo não encontrado.');
      }
    }

    if (dto.sessionId !== undefined && dto.sessionId !== null) {
      const session = await this.prisma.watchSession.findFirst({
        where: { id: dto.sessionId, userId },
        select: { id: true, contentId: true },
      });
      if (!session) {
        throw new NotFoundException('Sessão não encontrada.');
      }
      if (
        dto.contentId !== undefined &&
        dto.contentId !== null &&
        session.contentId !== dto.contentId
      ) {
        throw new BadRequestException(
          'A sessão informada não pertence ao conteúdo especificado.',
        );
      }
    }

    if (dto.activityId !== undefined && dto.activityId !== null) {
      const activity = await this.prisma.activity.findFirst({
        where: { id: dto.activityId, userId },
        select: { id: true, contentId: true },
      });
      if (!activity) {
        throw new NotFoundException('Atividade não encontrada.');
      }
      if (
        dto.contentId !== undefined &&
        dto.contentId !== null &&
        activity.contentId !== null &&
        activity.contentId !== dto.contentId
      ) {
        throw new BadRequestException(
          'A atividade informada não pertence ao conteúdo especificado.',
        );
      }
    }

    const created = await this.prisma.diaryEntry.create({
      data: {
        userId,
        body: dto.body,
        entryDate: dto.entryDate ?? new Date(),
        contentId: dto.contentId ?? null,
        sessionId: dto.sessionId ?? null,
        activityId: dto.activityId ?? null,
      },
    });

    return this.hydrateDiaryEntry(userId, created);
  }

  async updateDiaryEntry(userId: string, id: string, dto: UpdateDiaryEntryDto) {
    const existing = await this.prisma.diaryEntry.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Entrada do diário não encontrada.');
    }

    if (dto.contentId !== undefined && dto.contentId !== null) {
      const content = await this.prisma.content.findUnique({
        where: { id: dto.contentId },
        select: { id: true },
      });
      if (!content) {
        throw new NotFoundException('Conteúdo não encontrado.');
      }

      if (existing.sessionId) {
        const session = await this.prisma.watchSession.findFirst({
          where: { id: existing.sessionId, userId },
          select: { contentId: true },
        });
        if (session && session.contentId !== dto.contentId) {
          throw new BadRequestException(
            'Não é permitido vincular a entrada a um conteúdo diferente da sessão associada.',
          );
        }
      }

      if (existing.activityId) {
        const activity = await this.prisma.activity.findFirst({
          where: { id: existing.activityId, userId },
          select: { contentId: true },
        });
        if (activity && activity.contentId !== null && activity.contentId !== dto.contentId) {
          throw new BadRequestException(
            'Não é permitido vincular a entrada a um conteúdo diferente da atividade associada.',
          );
        }
      }
    }

    const updated = await this.prisma.diaryEntry.update({
      where: { id },
      data: {
        ...(dto.body !== undefined ? { body: dto.body } : {}),
        ...(dto.entryDate !== undefined ? { entryDate: dto.entryDate } : {}),
        ...(dto.contentId !== undefined ? { contentId: dto.contentId } : {}),
      },
    });

    return this.hydrateDiaryEntry(userId, updated);
  }

  async deleteDiaryEntry(userId: string, id: string): Promise<{ ok: true; id: string }> {
    const existing = await this.prisma.diaryEntry.findFirst({
      where: { id, userId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Entrada do diário não encontrada.');
    }

    await this.prisma.diaryEntry.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    return { ok: true, id };
  }
}
