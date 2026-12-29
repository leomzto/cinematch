import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { type NotificationCategory, Prisma } from '@claquet/database';
import { loadContentCardMap } from '../../common/content-card-loader';
import { resolveLocalizedTranslation } from '../../common/content-helpers';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import type {
  ListNotificationsQueryDto,
  RegisterPushDeviceDto,
} from './notifications.dto';

export interface NotificationCandidateEmailMeta {
  title: string;
  contentType: 'MOVIE' | 'SERIES';
  tmdbId?: number;
  releaseDate?: string | null;
  episodeLabel?: string | null;
}

export interface NotificationCandidate {
  category: NotificationCategory;
  title: string;
  body: string;
  contentId: number | null;
  link: string | null;
  dedupeKey: string;
  emailMeta?: NotificationCandidateEmailMeta;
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
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(MailService) private readonly mailService?: MailService,
  ) {}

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
      deletedAt: null,
      ...(query.unreadOnly ? { readAt: null } : {}),
      ...(query.category ? { category: query.category } : {}),
    };

    const skip = (query.page - 1) * query.limit;

    const [total, unreadCount, rows] = await Promise.all([
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId, deletedAt: null, readAt: null } }),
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
      where: { userId, deletedAt: null, readAt: null },
    });
    return { unreadCount };
  }

  async markRead(userId: string, notificationId: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId, deletedAt: null },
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
      where: { userId, deletedAt: null, readAt: null },
      data: { readAt: new Date() },
    });
    return {
      ok: true,
      count: res.count,
    };
  }

  async deleteNotification(userId: string, notificationId: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Notificação não encontrada.');
    }

    await this.prisma.notification.update({
      where: { id: notificationId },
      data: { deletedAt: new Date() },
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
    const endOfTodayUtc = new Date(`${now.toISOString().slice(0, 10)}T23:59:59.999Z`);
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
      this.prisma.userSeries
        .findMany({
          where: { userId, status: { not: 'ABANDONED' } },
          select: { seriesId: true, createdAt: true },
        })
        .then(async (baseRows) => {
          if (baseRows.length === 0) return [];
          const earliestCreatedAt = baseRows.reduce(
            (min, r) => (r.createdAt < min ? r.createdAt : min),
            baseRows[0].createdAt,
          );
          return this.prisma.userSeries.findMany({
            where: { userId, status: { not: 'ABANDONED' } },
            include: {
              series: {
                include: {
                  content: { include: { translations: true } },
                  seasons: {
                    include: {
                      episodes: {
                        where: {
                          airDate: {
                            not: null,
                            gte: earliestCreatedAt,
                            lte: endOfTodayUtc,
                          },
                        },
                        select: {
                          id: true,
                          episodeNumber: true,
                          name: true,
                          airDate: true,
                        },
                      },
                    },
                  },
                },
              },
            },
          });
        }),
    ]);

    const lang = settings?.languageContent ?? 'pt-BR';
    const prefMap = new Map(prefs.map((p) => [p.category, p]));
    const isGlobalCategoryActive = (category: NotificationCategory): boolean => {
      const pref = prefMap.get(category);
      return pref?.enabled === true && pref.frequency !== 'OFF';
    };

    const globalReleaseEnabled = isGlobalCategoryActive('UPCOMING_RELEASE');
    const globalNewEpisodeEnabled = isGlobalCategoryActive('NEW_EPISODE');
    const globalNewSeasonEnabled = isGlobalCategoryActive('NEW_SEASON');

    const candidatesByKey = new Map<string, NotificationCandidate>();

    // 1. N6 / S2: Individual release alerts (independent of global toggle/frequency!)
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
        emailMeta: {
          title: localized.title,
          contentType: alert.content.type === 'SERIES' ? 'SERIES' : 'MOVIE',
          tmdbId: alert.content.tmdbId,
          releaseDate: alert.content.releaseDate
            ? alert.content.releaseDate.toISOString().slice(0, 10)
            : null,
        },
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
          emailMeta: {
            title: localized.title,
            contentType: uc.content.type === 'SERIES' ? 'SERIES' : 'MOVIE',
            tmdbId: uc.content.tmdbId,
            releaseDate: uc.content.releaseDate
              ? uc.content.releaseDate.toISOString().slice(0, 10)
              : null,
          },
        });
      }
    }

    // 2. New aired episodes & new seasons (UserSeries with notifyNewEpisodes !== false)
    if (globalNewEpisodeEnabled || globalNewSeasonEnabled) {
      const airedEpisodeIds = globalNewEpisodeEnabled
        ? userSeriesList
            .filter((us) => us.notifyNewEpisodes !== false)
            .flatMap((us) =>
              us.series.seasons.flatMap((season) => season.episodes.map((ep) => ep.id)),
            )
        : [];
      const watchedEpisodeIds = new Set<number>();
      if (airedEpisodeIds.length > 0 && this.prisma.userEpisodeProgress) {
        const progressRows = await this.prisma.userEpisodeProgress.findMany({
          where: {
            userId,
            episodeId: { in: airedEpisodeIds },
            watched: true,
          },
          select: { episodeId: true },
        });
        for (const row of progressRows) {
          watchedEpisodeIds.add(row.episodeId);
        }
      }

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
            if (!ep.airDate || !isEpisodeAired(ep.airDate, now)) continue;
            if (ep.airDate < us.createdAt) continue;
            const watched = watchedEpisodeIds.has(ep.id);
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
              emailMeta: {
                title: seriesTitle,
                contentType: 'SERIES',
                tmdbId: us.series.content.tmdbId,
                releaseDate: ep.airDate ? ep.airDate.toISOString().slice(0, 10) : null,
                episodeLabel: ep.name ? `${epCode} — ${ep.name}` : epCode,
              },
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

    if (createRes.count > 0 && this.mailService) {
      await this.dispatchReleaseEmailsSafe(userId, toCreate, candidatesByKey);
    }

    return {
      createdCount: createRes.count,
      notifications: createdRows.map((r) => this.toNotificationDto(r)),
    };
  }

  private async dispatchReleaseEmailsSafe(
    userId: string,
    toCreate: NotificationCandidate[],
    candidatesByKey: Map<string, NotificationCandidate>,
  ): Promise<void> {
    if (!this.mailService || typeof this.prisma.user?.findUnique !== 'function') {
      return;
    }

    const emailEligible = toCreate.filter(
      (item) =>
        (item.category === 'UPCOMING_RELEASE' || item.category === 'NEW_EPISODE') &&
        item.emailMeta,
    );
    if (emailEligible.length === 0) {
      return;
    }

    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          displayName: true,
          emailUnsubscribeToken: true,
          emailNotificationsEnabled: true,
        },
      });
      if (!user || user.emailNotificationsEnabled !== true) {
        return;
      }

      const MAX_EMAILS_PER_RUN = 20;
      const CONCURRENCY = 5;
      const bounded = emailEligible.slice(0, MAX_EMAILS_PER_RUN);

      for (let i = 0; i < bounded.length; i += CONCURRENCY) {
        const chunk = bounded.slice(i, i + CONCURRENCY);
        const results = await Promise.allSettled(
          chunk.map(async (item) => {
            const candidate = candidatesByKey.get(item.dedupeKey);
            const meta = candidate?.emailMeta;
            if (!meta) return;

            await this.mailService!.sendReleaseAlertEmail({
              userId: user.id,
              email: user.email,
              displayName: user.displayName,
              title: meta.title,
              contentType: meta.contentType,
              tmdbId: meta.tmdbId,
              contentId: item.contentId ?? undefined,
              releaseDate: meta.releaseDate ?? null,
              episodeLabel: meta.episodeLabel ?? null,
              emailUnsubscribeToken: user.emailUnsubscribeToken,
              emailNotificationsEnabled: user.emailNotificationsEnabled,
              dedupeKey: `release-email:${user.id}:${item.dedupeKey}`,
            });
          }),
        );

        results.forEach((res, idx) => {
          if (res.status === 'rejected') {
            const failedItem = chunk[idx];
            this.logger.warn(
              `Falha ao enviar e-mail de lançamento (${failedItem?.dedupeKey ?? 'unknown'}) para ${userId}: ${
                res.reason instanceof Error ? res.reason.message : String(res.reason)
              }`,
            );
          }
        });
      }
    } catch (err) {
      this.logger.warn(
        `Falha ao consultar usuário para envio de e-mail de notificação (${userId}): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  async registerPushDevice(userId: string, dto: RegisterPushDeviceDto) {
    const now = new Date();
    const existing = await this.prisma.pushDevice.findUnique({
      where: { fcmToken: dto.fcmToken },
      select: { id: true, userId: true },
    });

    if (existing && existing.userId !== userId) {
      throw new ConflictException(
        'Este token de dispositivo já está associado a outra conta.',
      );
    }

    if (existing) {
      const updated = await this.prisma.pushDevice.update({
        where: { id: existing.id },
        data: {
          platform: dto.platform,
          userAgent: dto.userAgent ?? null,
          lastSeenAt: now,
          revokedAt: null,
        },
      });

      return {
        id: updated.id,
        fcmToken: updated.fcmToken,
        platform: updated.platform,
        lastSeenAt: updated.lastSeenAt.toISOString(),
      };
    }

    try {
      const created = await this.prisma.pushDevice.create({
        data: {
          userId,
          fcmToken: dto.fcmToken,
          platform: dto.platform,
          userAgent: dto.userAgent ?? null,
          lastSeenAt: now,
        },
      });

      return {
        id: created.id,
        fcmToken: created.fcmToken,
        platform: created.platform,
        lastSeenAt: created.lastSeenAt.toISOString(),
      };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const raced = await this.prisma.pushDevice.findUnique({
          where: { fcmToken: dto.fcmToken },
          select: { id: true, userId: true },
        });
        if (raced && raced.userId !== userId) {
          throw new ConflictException(
            'Este token de dispositivo já está associado a outra conta.',
          );
        }
      }
      throw err;
    }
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
