import { Injectable, NotFoundException } from '@nestjs/common';
import { type NotificationCategory, Prisma } from '@cinematch/database';
import { loadContentCardMap } from '../../common/content-card-loader';
import { resolveLocalizedTranslation } from '../../common/content-helpers';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  ListNotificationsQueryDto,
  RegisterPushDeviceDto,
} from './notifications.dto';

export interface NotificationCandidate {
  category: NotificationCategory;
  title: string;
  body: string;
  contentId: number | null;
  link: string | null;
  dedupeKey: string;
}

export function isContentReleasedForAlert(
  status: string,
  releaseDate: Date | null | undefined,
  referenceDate = new Date(),
): boolean {
  if (status === 'RELEASED') {
    return true;
  }
  if (!releaseDate) {
    return false;
  }
  const todayUtc = referenceDate.toISOString().slice(0, 10);
  const releaseUtc = releaseDate.toISOString().slice(0, 10);
  return releaseUtc <= todayUtc;
}

export function isEpisodeAired(
  airDate: Date | null | undefined,
  referenceDate = new Date(),
): boolean {
  if (!airDate) return false;
  const todayUtc = referenceDate.toISOString().slice(0, 10);
  const airUtc = airDate.toISOString().slice(0, 10);
  return airUtc <= todayUtc;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  private toNotificationDto(row: {
    id: string;
    category: NotificationCategory;
    title: string;
    body: string;
    contentId: number | null;
    link: string | null;
    dedupeKey: string | null;
    readAt: Date | null;
    createdAt: Date;
  }) {
    return {
      id: row.id,
      category: row.category,
      title: row.title,
      body: row.body,
      contentId: row.contentId,
      link: row.link,
      dedupeKey: row.dedupeKey,
      readAt: row.readAt ? row.readAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listNotifications(userId: string, query: ListNotificationsQueryDto) {
    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(query.unreadOnly ? { readAt: null } : {}),
      ...(query.category ? { category: query.category } : {}),
    };

    const skip = (query.page - 1) * query.limit;

    const [total, unreadCount, rows] = await Promise.all([
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: query.limit,
      }),
    ]);

    return {
      items: rows.map((r) => this.toNotificationDto(r)),
      unreadCount,
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async getUnreadCount(userId: string) {
    const unreadCount = await this.prisma.notification.count({
      where: { userId, readAt: null },
    });
    return { unreadCount };
  }

  async markRead(userId: string, notificationId: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
      select: { id: true, readAt: true },
    });
    if (!existing) {
      throw new NotFoundException('Notificação não encontrada.');
    }

    const readAt = existing.readAt ?? new Date();
    if (!existing.readAt) {
      await this.prisma.notification.update({
        where: { id: notificationId },
        data: { readAt },
      });
    }

    return {
      ok: true,
      id: existing.id,
      readAt: readAt.toISOString(),
    };
  }

  async markAllRead(userId: string) {
    const res = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return {
      ok: true,
      count: res.count,
    };
  }

  async deleteNotification(userId: string, notificationId: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Notificação não encontrada.');
    }

    await this.prisma.notification.delete({
      where: { id: notificationId },
    });

    return {
      ok: true,
      id: notificationId,
    };
  }

  async listReleaseAlerts(userId: string) {
    const [alerts, settings] = await Promise.all([
      this.prisma.userReleaseAlert.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.userSettings.findUnique({
        where: { userId },
        select: { languageContent: true },
      }),
    ]);

    const cardMap = await loadContentCardMap(
      this.prisma,
      alerts.map((a) => a.contentId),
      userId,
      settings?.languageContent ?? 'pt-BR',
    );

    return {
      items: alerts
        .map((a) => ({
          contentId: a.contentId,
          createdAt: a.createdAt.toISOString(),
          content: cardMap.get(a.contentId) ?? null,
        }))
        .filter((item) => item.content !== null),
    };
  }

  async createReleaseAlert(userId: string, contentId: number) {
    const content = await this.prisma.content.findUnique({
      where: { id: contentId },
      select: { id: true },
    });
    if (!content) {
      throw new NotFoundException('Conteúdo não encontrado.');
    }

    await this.prisma.userReleaseAlert.upsert({
      where: { userId_contentId: { userId, contentId } },
      update: {},
      create: { userId, contentId },
    });

    return {
      active: true,
      contentId,
    };
  }

  async deleteReleaseAlert(userId: string, contentId: number) {
    await this.prisma.userReleaseAlert.deleteMany({
      where: { userId, contentId },
    });
    return {
      active: false,
      contentId,
    };
  }

  async evaluateNotifications(userId: string) {
    const now = new Date();
    const [settings, prefs, releaseAlerts, wishlistItems, userSeriesList] = await Promise.all([
      this.prisma.userSettings.findUnique({
        where: { userId },
        select: { languageContent: true },
      }),
      this.prisma.notificationPreference.findMany({
        where: { userId },
      }),
      this.prisma.userReleaseAlert.findMany({
        where: { userId },
        include: {
          content: {
            include: { translations: true },
          },
        },
      }),
      this.prisma.userContent.findMany({
        where: { userId, inWishlist: true },
        include: {
          content: {
            include: { translations: true },
          },
        },
      }),
      this.prisma.userSeries.findMany({
        where: { userId, status: { not: 'ABANDONED' } },
        include: {
          series: {
            include: {
              content: { include: { translations: true } },
              seasons: {
                include: {
                  episodes: {
                    include: {
                      userProgress: {
                        where: { userId },
                        select: { watched: true },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    ]);

    const lang = settings?.languageContent ?? 'pt-BR';
    const prefMap = new Map(prefs.map((p) => [p.category, p]));
    const globalReleaseEnabled = prefMap.get('UPCOMING_RELEASE')?.enabled === true;
    const globalNewEpisodeEnabled = prefMap.get('NEW_EPISODE')?.enabled === true;
    const globalNewSeasonEnabled = prefMap.get('NEW_SEASON')?.enabled === true;

    const candidatesByKey = new Map<string, NotificationCandidate>();

    // 1. N6 / S2: Individual release alerts (independent of global toggle!)
    for (const alert of releaseAlerts) {
      if (!isContentReleasedForAlert(alert.content.status, alert.content.releaseDate, now)) {
        continue;
      }
      const dedupeKey = `release:${alert.contentId}`;
      const localized = resolveLocalizedTranslation(
        alert.content.translations,
        alert.content.originalTitle,
        lang,
      );
      candidatesByKey.set(dedupeKey, {
        category: 'UPCOMING_RELEASE',
        title: `Lançamento disponível: ${localized.title}`,
        body: `${localized.title} já está disponível/lançado.`,
        contentId: alert.contentId,
        link: `/conteudo/${alert.contentId}`,
        dedupeKey,
      });
    }

    // Union with global UPCOMING_RELEASE preference for wishlist titles added prior to release
    if (globalReleaseEnabled) {
      for (const uc of wishlistItems) {
        if (!uc.wishlistAddedAt || !uc.content.releaseDate) continue;
        if (uc.content.releaseDate < uc.wishlistAddedAt) continue;
        if (!isContentReleasedForAlert(uc.content.status, uc.content.releaseDate, now)) {
          continue;
        }
        const dedupeKey = `release:${uc.contentId}`;
        if (candidatesByKey.has(dedupeKey)) continue;
        const localized = resolveLocalizedTranslation(
          uc.content.translations,
          uc.content.originalTitle,
          lang,
        );
        candidatesByKey.set(dedupeKey, {
          category: 'UPCOMING_RELEASE',
          title: `Lançamento disponível: ${localized.title}`,
          body: `${localized.title} da sua Wishlist foi lançado.`,
          contentId: uc.contentId,
          link: `/conteudo/${uc.contentId}`,
          dedupeKey,
        });
      }
    }

    // 2. New aired episodes & new seasons (UserSeries with notifyNewEpisodes !== false)
    if (globalNewEpisodeEnabled || globalNewSeasonEnabled) {
      for (const us of userSeriesList) {
        if (us.notifyNewEpisodes === false) {
          continue;
        }
        const seriesTitle = resolveLocalizedTranslation(
          us.series.content.translations,
          us.series.content.originalTitle,
          lang,
        ).title;

        for (const season of us.series.seasons) {
          if (
            globalNewSeasonEnabled &&
            season.seasonNumber > 0 &&
            season.airDate &&
            isEpisodeAired(season.airDate, now) &&
            season.airDate >= us.createdAt
          ) {
            const seasonDedupeKey = `season:${season.id}`;
            if (!candidatesByKey.has(seasonDedupeKey)) {
              candidatesByKey.set(seasonDedupeKey, {
                category: 'NEW_SEASON',
                title: `Nova temporada: ${seriesTitle} (Temporada ${season.seasonNumber})`,
                body: season.name
                  ? `${seriesTitle} — ${season.name} já começou.`
                  : `${seriesTitle} — Temporada ${season.seasonNumber} disponível.`,
                contentId: us.seriesId,
                link: `/conteudo/${us.seriesId}`,
                dedupeKey: seasonDedupeKey,
              });
            }
          }

          if (!globalNewEpisodeEnabled) continue;

          for (const ep of season.episodes) {
            if (!isEpisodeAired(ep.airDate, now)) continue;
            const watched = ep.userProgress[0]?.watched === true;
            if (watched) continue;

            const dedupeKey = `episode:${ep.id}`;
            if (candidatesByKey.has(dedupeKey)) continue;

            const epCode = `T${String(season.seasonNumber).padStart(2, '0')}E${String(ep.episodeNumber).padStart(2, '0')}`;
            candidatesByKey.set(dedupeKey, {
              category: 'NEW_EPISODE',
              title: `Novo episódio: ${seriesTitle} (${epCode})`,
              body: ep.name
                ? `${seriesTitle} — ${epCode}: ${ep.name}`
                : `${seriesTitle} — novo episódio ${epCode} disponível.`,
              contentId: us.seriesId,
              link: `/conteudo/${us.seriesId}`,
              dedupeKey,
            });
          }
        }
      }
    }

    const candidateKeys = [...candidatesByKey.keys()];
    if (candidateKeys.length === 0) {
      return { createdCount: 0, notifications: [] };
    }

    const existing = await this.prisma.notification.findMany({
      where: {
        userId,
        dedupeKey: { in: candidateKeys },
      },
      select: { dedupeKey: true },
    });
    const existingSet = new Set(
      existing.map((e) => e.dedupeKey).filter((k): k is string => Boolean(k)),
    );

    const toCreate = candidateKeys
      .filter((key) => !existingSet.has(key))
      .map((key) => candidatesByKey.get(key)!);

    if (toCreate.length === 0) {
      return { createdCount: 0, notifications: [] };
    }

    const createRes = await this.prisma.notification.createMany({
      data: toCreate.map((item) => ({
        userId,
        category: item.category,
        title: item.title,
        body: item.body,
        contentId: item.contentId,
        link: item.link,
        dedupeKey: item.dedupeKey,
      })),
      skipDuplicates: true,
    });

    const createdRows = await this.prisma.notification.findMany({
      where: {
        userId,
        dedupeKey: { in: toCreate.map((c) => c.dedupeKey) },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    return {
      createdCount: createRes.count,
      notifications: createdRows.map((r) => this.toNotificationDto(r)),
    };
  }

  async registerPushDevice(userId: string, dto: RegisterPushDeviceDto) {
    const now = new Date();
    const device = await this.prisma.pushDevice.upsert({
      where: { fcmToken: dto.fcmToken },
      update: {
        userId,
        platform: dto.platform,
        userAgent: dto.userAgent ?? null,
        lastSeenAt: now,
        revokedAt: null,
      },
      create: {
        userId,
        fcmToken: dto.fcmToken,
        platform: dto.platform,
        userAgent: dto.userAgent ?? null,
        lastSeenAt: now,
      },
    });

    return {
      id: device.id,
      fcmToken: device.fcmToken,
      platform: device.platform,
      lastSeenAt: device.lastSeenAt.toISOString(),
    };
  }

  async revokePushDevice(userId: string, token: string) {
    await this.prisma.pushDevice.deleteMany({
      where: {
        userId,
        fcmToken: token,
      },
    });
    return { ok: true };
  }
}
