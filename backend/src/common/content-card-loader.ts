import type { ContentCardDto } from '@claquet/shared';
import type { PrismaService } from '../prisma/prisma.service';
import { toContentCardDto } from './content-helpers';

/**
 * Loads ContentCardDto entries for a batch of content IDs, including user state
 * and WatchSession ratings when userId is provided.
 */
export async function loadContentCardMap(
  prisma: PrismaService,
  contentIds: number[],
  userId?: string,
  preferredLanguage = 'pt-BR',
): Promise<Map<number, ContentCardDto>> {
  const uniqueIds = [...new Set(contentIds)];
  const map = new Map<number, ContentCardDto>();
  if (uniqueIds.length === 0) {
    return map;
  }

  const translationLangs = Array.from(
    new Set([preferredLanguage, 'pt-BR', 'en-US', 'en']),
  );
  const contents = await prisma.content.findMany({
    where: { id: { in: uniqueIds } },
    include: {
      translations: {
        where: { language: { in: translationLangs } },
      },
      genres: { include: { genre: true } },
    },
  });

  const userContentMap = new Map<
    number,
    {
      isWatched: boolean;
      inWishlist: boolean;
      isFavorite: boolean;
      liked: boolean | null;
      rating: number | null;
    }
  >();
  const sessionRatingsMap = new Map<number, Array<number | null>>();
  const seriesDerivedRatingMap = new Map<number, number>();

  if (userId && contents.length > 0) {
    const [ucs, sessions] = await Promise.all([
      prisma.userContent.findMany({
        where: { userId, contentId: { in: uniqueIds } },
        select: {
          contentId: true,
          isWatched: true,
          inWishlist: true,
          isFavorite: true,
          liked: true,
          rating: true,
        },
      }),
      prisma.watchSession.findMany({
        where: { userId, contentId: { in: uniqueIds } },
        select: { contentId: true, rating: true },
      }),
    ]);

    for (const uc of ucs) {
      userContentMap.set(uc.contentId, uc);
    }
    for (const s of sessions) {
      const arr = sessionRatingsMap.get(s.contentId) ?? [];
      arr.push(s.rating);
      sessionRatingsMap.set(s.contentId, arr);
    }

    const seriesIdsNeedingDerivedRating = contents
      .filter((c) => c.type === 'SERIES' && (userContentMap.get(c.id)?.rating ?? null) === null)
      .map((c) => c.id);

    const seriesSeasons =
      seriesIdsNeedingDerivedRating.length > 0
        ? await prisma.season.findMany({
            where: { seriesId: { in: seriesIdsNeedingDerivedRating } },
            select: {
              seriesId: true,
              seasonNumber: true,
              userRatings: { where: { userId }, select: { rating: true } },
              episodes: {
                select: {
                  userProgress: {
                    where: { userId, rating: { not: null } },
                    select: { rating: true },
                  },
                },
              },
            },
          })
        : [];

    const seasonsBySeries = new Map<number, typeof seriesSeasons>();
    for (const season of seriesSeasons) {
      const list = seasonsBySeries.get(season.seriesId) ?? [];
      list.push(season);
      seasonsBySeries.set(season.seriesId, list);
    }
    for (const [seriesId, list] of seasonsBySeries.entries()) {
      const regular: number[] = [];
      const all: number[] = [];
      for (const s of list) {
        const manual = s.userRatings[0]?.rating ?? null;
        const eps = s.episodes
          .map((e) => e.userProgress[0]?.rating ?? null)
          .filter((r): r is number => typeof r === 'number');
        const epAvg =
          eps.length > 0 ? Number((eps.reduce((a, b) => a + b, 0) / eps.length).toFixed(2)) : null;
        const eff = manual ?? epAvg;
        if (eff !== null) {
          all.push(eff);
          if (s.seasonNumber > 0) regular.push(eff);
        }
      }
      const chosen = regular.length > 0 ? regular : all;
      if (chosen.length > 0) {
        seriesDerivedRatingMap.set(
          seriesId,
          Number((chosen.reduce((a, b) => a + b, 0) / chosen.length).toFixed(2)),
        );
      }
    }
  }

  for (const content of contents) {
    const uc = userId ? (userContentMap.get(content.id) ?? null) : undefined;
    const card = toContentCardDto(
      content,
      uc,
      sessionRatingsMap.get(content.id) ?? [],
      preferredLanguage,
    );
    if (
      userId &&
      content.type === 'SERIES' &&
      (uc?.rating ?? null) === null &&
      seriesDerivedRatingMap.has(content.id)
    ) {
      card.userState = {
        isWatched: uc?.isWatched ?? false,
        inWishlist: uc?.inWishlist ?? false,
        isFavorite: uc?.isFavorite ?? false,
        liked: uc?.liked ?? null,
        rating: uc?.rating ?? null,
        effectiveRating: seriesDerivedRatingMap.get(content.id)!,
      };
    }
    map.set(content.id, card);
  }

  return map;
}
