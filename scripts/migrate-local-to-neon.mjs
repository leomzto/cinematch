import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '../packages/database/dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

function loadEnvFile(filePath) {
  const map = {};
  if (!fs.existsSync(filePath)) return map;
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    }
    map[key] = val;
  }
  return map;
}

const envMap = {
  ...loadEnvFile(path.join(repoRoot, '.env')),
  ...loadEnvFile(path.join(repoRoot, '.env.local')),
};

const SOURCE_URL =
  process.env.SOURCE_DATABASE_URL ||
  'postgresql://cinematch:cinematch@127.0.0.1:5432/cinematch?schema=public';

const TARGET_URL =
  process.env.TARGET_DATABASE_URL ||
  process.env.DIRECT_URL ||
  envMap.DIRECT_URL ||
  process.env.DATABASE_URL_UNPOOLED ||
  envMap.DATABASE_URL_UNPOOLED ||
  process.env.DATABASE_URL ||
  envMap.DATABASE_URL;

if (!TARGET_URL || TARGET_URL.includes('127.0.0.1') || TARGET_URL.includes('localhost')) {
  console.error('[migrate-local-to-neon] TARGET_URL do Neon não encontrada ou aponta para localhost.');
  process.exit(1);
}

process.env.DIRECT_URL = TARGET_URL;

const source = new PrismaClient({
  datasources: { db: { url: SOURCE_URL } },
  log: ['error'],
});

const target = new PrismaClient({
  datasources: { db: { url: TARGET_URL } },
  log: ['error'],
});

function chunk(arr, size = 200) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function createManyChunked(delegate, rows, size = 200) {
  if (!rows.length) return 0;
  let total = 0;
  for (const part of chunk(rows, size)) {
    const res = await delegate.createMany({ data: part, skipDuplicates: true });
    total += res.count ?? 0;
  }
  return total;
}

async function main() {
  console.log('=== CineMatch: Migração Segura Local (PostgreSQL) -> Neon ===');

  // 1. Catalog: Genres & StreamingProviders (IDs fixos)
  const localGenres = await source.genre.findMany();
  await createManyChunked(target.genre, localGenres);
  console.log(`[1/10] Genres: ${localGenres.length} processados.`);

  const localProviders = await source.streamingProvider.findMany();
  await createManyChunked(target.streamingProvider, localProviders);
  console.log(`[2/10] StreamingProviders: ${localProviders.length} processados.`);

  // 2. Keywords (ID fixo TMDB), Franchises, Persons (remap by natural key)
  const keywordIdMap = new Map();
  const localKeywords = await source.keyword.findMany();
  if (localKeywords.length) {
    await createManyChunked(target.keyword, localKeywords);
    for (const k of localKeywords) {
      keywordIdMap.set(k.id, k.id);
    }
  }

  const franchiseIdMap = new Map();
  const localFranchises = await source.franchise.findMany();
  for (const f of localFranchises) {
    const { id: localId, ...data } = f;
    let existing = f.tmdbCollectionId
      ? await target.franchise.findUnique({ where: { tmdbCollectionId: f.tmdbCollectionId }, select: { id: true } })
      : await target.franchise.findFirst({ where: { name: f.name }, select: { id: true } });
    if (!existing) {
      existing = await target.franchise.create({ data, select: { id: true } });
    }
    franchiseIdMap.set(localId, existing.id);
  }

  const personIdMap = new Map();
  const localPersons = await source.person.findMany();
  if (localPersons.length) {
    await createManyChunked(
      target.person,
      localPersons.map(({ id: _id, ...rest }) => rest),
    );
    const targetPersons = await target.person.findMany({ select: { id: true, tmdbId: true } });
    const byTmdb = new Map(targetPersons.map((p) => [p.tmdbId, p.id]));
    for (const p of localPersons) {
      const tid = byTmdb.get(p.tmdbId);
      if (tid) personIdMap.set(p.id, tid);
    }
  }
  console.log(
    `[3/10] Catálogo auxiliar: ${keywordIdMap.size} keywords, ${franchiseIdMap.size} franchises, ${personIdMap.size} persons.`,
  );

  // 3. Contents (remap by (type, tmdbId))
  const contentIdMap = new Map();
  const localContents = await source.content.findMany();
  if (localContents.length) {
    await createManyChunked(
      target.content,
      localContents.map(({ id: _id, ...rest }) => rest),
      100,
    );
    const targetContents = await target.content.findMany({
      select: { id: true, type: true, tmdbId: true },
    });
    const byKey = new Map(targetContents.map((c) => [`${c.type}:${c.tmdbId}`, c.id]));
    for (const c of localContents) {
      const tid = byKey.get(`${c.type}:${c.tmdbId}`);
      if (tid) contentIdMap.set(c.id, tid);
    }
  }
  console.log(`[4/10] Contents: ${contentIdMap.size}/${localContents.length} mapeados no Neon.`);

  // 4. Content children (Translations, Series, Seasons, Episodes, Genres, Keywords, Franchises, Credits, Availability)
  const localTranslations = await source.contentTranslation.findMany();
  await createManyChunked(
    target.contentTranslation,
    localTranslations
      .map(({ id: _id, contentId, ...rest }) => {
        const mapped = contentIdMap.get(contentId);
        return mapped ? { ...rest, contentId: mapped } : null;
      })
      .filter(Boolean),
  );

  const localSeries = await source.series.findMany();
  await createManyChunked(
    target.series,
    localSeries
      .map(({ contentId, ...rest }) => {
        const mapped = contentIdMap.get(contentId);
        return mapped ? { ...rest, contentId: mapped } : null;
      })
      .filter(Boolean),
  );

  const seasonIdMap = new Map();
  const localSeasons = await source.season.findMany();
  const mappedSeasons = localSeasons
    .map(({ id: _id, seriesId, ...rest }) => {
      const mapped = contentIdMap.get(seriesId);
      return mapped ? { ...rest, seriesId: mapped } : null;
    })
    .filter(Boolean);
  await createManyChunked(target.season, mappedSeasons);
  if (localSeasons.length) {
    const targetSeasons = await target.season.findMany({
      select: { id: true, seriesId: true, seasonNumber: true },
    });
    const byKey = new Map(targetSeasons.map((s) => [`${s.seriesId}:${s.seasonNumber}`, s.id]));
    for (const s of localSeasons) {
      const mappedSeries = contentIdMap.get(s.seriesId);
      const tid = mappedSeries ? byKey.get(`${mappedSeries}:${s.seasonNumber}`) : null;
      if (tid) seasonIdMap.set(s.id, tid);
    }
  }

  const episodeIdMap = new Map();
  const localEpisodes = await source.episode.findMany();
  const mappedEpisodes = localEpisodes
    .map(({ id: _id, seasonId, ...rest }) => {
      const mapped = seasonIdMap.get(seasonId);
      return mapped ? { ...rest, seasonId: mapped } : null;
    })
    .filter(Boolean);
  await createManyChunked(target.episode, mappedEpisodes);
  if (localEpisodes.length) {
    const targetEpisodes = await target.episode.findMany({
      select: { id: true, seasonId: true, episodeNumber: true },
    });
    const byKey = new Map(targetEpisodes.map((e) => [`${e.seasonId}:${e.episodeNumber}`, e.id]));
    for (const e of localEpisodes) {
      const mappedSeason = seasonIdMap.get(e.seasonId);
      const tid = mappedSeason ? byKey.get(`${mappedSeason}:${e.episodeNumber}`) : null;
      if (tid) episodeIdMap.set(e.id, tid);
    }
  }

  const [localCG, localCK, localCF, localPOC, localCerts, localVideos, localAvail] = await Promise.all([
    source.contentGenre.findMany(),
    source.contentKeyword.findMany(),
    source.contentFranchise.findMany(),
    source.personOnContent.findMany(),
    source.contentCertification.findMany(),
    source.contentVideo.findMany(),
    source.contentAvailability.findMany(),
  ]);

  await createManyChunked(
    target.contentGenre,
    localCG
      .map((r) => (contentIdMap.has(r.contentId) ? { contentId: contentIdMap.get(r.contentId), genreId: r.genreId } : null))
      .filter(Boolean),
  );
  await createManyChunked(
    target.contentKeyword,
    localCK
      .map((r) =>
        contentIdMap.has(r.contentId) && keywordIdMap.has(r.keywordId)
          ? { contentId: contentIdMap.get(r.contentId), keywordId: keywordIdMap.get(r.keywordId) }
          : null,
      )
      .filter(Boolean),
  );
  await createManyChunked(
    target.contentFranchise,
    localCF
      .map(({ contentId, franchiseId, ...rest }) =>
        contentIdMap.has(contentId) && franchiseIdMap.has(franchiseId)
          ? { ...rest, contentId: contentIdMap.get(contentId), franchiseId: franchiseIdMap.get(franchiseId) }
          : null,
      )
      .filter(Boolean),
  );
  await createManyChunked(
    target.personOnContent,
    localPOC
      .map(({ id: _id, contentId, personId, ...rest }) =>
        contentIdMap.has(contentId) && personIdMap.has(personId)
          ? { ...rest, contentId: contentIdMap.get(contentId), personId: personIdMap.get(personId) }
          : null,
      )
      .filter(Boolean),
  );
  await createManyChunked(
    target.contentCertification,
    localCerts
      .map(({ id: _id, contentId, ...rest }) =>
        contentIdMap.has(contentId) ? { ...rest, contentId: contentIdMap.get(contentId) } : null,
      )
      .filter(Boolean),
  );
  await createManyChunked(
    target.contentVideo,
    localVideos
      .map(({ id: _id, contentId, ...rest }) =>
        contentIdMap.has(contentId) ? { ...rest, contentId: contentIdMap.get(contentId) } : null,
      )
      .filter(Boolean),
  );
  await createManyChunked(
    target.contentAvailability,
    localAvail
      .map(({ id: _id, contentId, ...rest }) =>
        contentIdMap.has(contentId) ? { ...rest, contentId: contentIdMap.get(contentId) } : null,
      )
      .filter(Boolean),
  );
  console.log(
    `[5/10] Metadados de catálogo: ${localTranslations.length} traduções, ${seasonIdMap.size} temporadas, ${episodeIdMap.size} episódios.`,
  );

  // 5. Users (preservar usuário atual do Clerk no Neon e mapear IDs)
  const userIdMap = new Map();
  const localUsers = await source.user.findMany();
  for (const u of localUsers) {
    if (u.email.endsWith('@unlinked.cinematch.local') || u.email.includes('example.org') || u.email.startsWith('probe-') || u.email.startsWith('qa-')) {
      continue;
    }

    let targetUser = null;
    if (u.clerkUserId) {
      targetUser = await target.user.findUnique({ where: { clerkUserId: u.clerkUserId } });
    }
    if (!targetUser) {
      targetUser = await target.user.findFirst({
        where: { email: { equals: u.email, mode: 'insensitive' } },
      });
    }
    if (!targetUser) {
      targetUser = await target.user.findFirst({
        where: { username: { equals: u.username, mode: 'insensitive' } },
      });
    }

    if (targetUser) {
      // Preserva id, clerkUserId, email e username do Neon; enriquece perfil se vazio no Neon
      await target.user.update({
        where: { id: targetUser.id },
        data: {
          displayName: targetUser.displayName || u.displayName,
          bio: targetUser.bio ?? u.bio,
          socialLinks: targetUser.socialLinks ?? u.socialLinks ?? undefined,
          avatarUrl: targetUser.avatarUrl ?? u.avatarUrl,
          coverUrl: targetUser.coverUrl ?? u.coverUrl,
          coverPositionX: targetUser.coverPositionX ?? u.coverPositionX,
          coverPositionY: targetUser.coverPositionY ?? u.coverPositionY,
          timeZone: targetUser.timeZone || u.timeZone,
        },
      });
      userIdMap.set(u.id, targetUser.id);
    } else {
      const created = await target.user.create({
        data: {
          id: u.id,
          email: u.email,
          username: u.username,
          clerkUserId: u.clerkUserId,
          externalAuthUnlinkedAt: u.externalAuthUnlinkedAt,
          passwordHash: u.passwordHash,
          emailVerified: u.emailVerified,
          emailNotificationsEnabled: u.emailNotificationsEnabled,
          emailUnsubscribeToken: u.emailUnsubscribeToken,
          welcomeEmailSentAt: u.welcomeEmailSentAt,
          displayName: u.displayName,
          bio: u.bio,
          socialLinks: u.socialLinks ?? undefined,
          isPrivateProfile: u.isPrivateProfile,
          shareActivity: u.shareActivity,
          avatarUrl: u.avatarUrl,
          coverUrl: u.coverUrl,
          coverPositionX: u.coverPositionX,
          coverPositionY: u.coverPositionY,
          timeZone: u.timeZone,
          createdAt: u.createdAt,
        },
      });
      userIdMap.set(u.id, created.id);
    }
  }
  console.log(`[6/10] Users migrados/vinculados: ${userIdMap.size}.`);

  // 6. UserSettings, NotificationPreference, UserGenrePreference, UserStreamingProvider, BlockedEntity
  const localSettings = await source.userSettings.findMany();
  for (const s of localSettings) {
    const mappedUser = userIdMap.get(s.userId);
    if (!mappedUser) continue;
    const { userId: _u, ...rest } = s;
    await target.userSettings.upsert({
      where: { userId: mappedUser },
      create: { ...rest, userId: mappedUser },
      update: rest,
    });
  }

  const [localNotifPrefs, localGenrePrefs, localStreamPrefs, localBlocks] = await Promise.all([
    source.notificationPreference.findMany(),
    source.userGenrePreference.findMany(),
    source.userStreamingProvider.findMany(),
    source.blockedEntity.findMany(),
  ]);

  await createManyChunked(
    target.notificationPreference,
    localNotifPrefs
      .map(({ userId, ...rest }) => (userIdMap.has(userId) ? { ...rest, userId: userIdMap.get(userId) } : null))
      .filter(Boolean),
  );
  await createManyChunked(
    target.userGenrePreference,
    localGenrePrefs
      .map(({ userId, ...rest }) => (userIdMap.has(userId) ? { ...rest, userId: userIdMap.get(userId) } : null))
      .filter(Boolean),
  );
  await createManyChunked(
    target.userStreamingProvider,
    localStreamPrefs
      .map(({ userId, ...rest }) => (userIdMap.has(userId) ? { ...rest, userId: userIdMap.get(userId) } : null))
      .filter(Boolean),
  );
  await createManyChunked(
    target.blockedEntity,
    localBlocks
      .map(({ id, userId, contentId, personId, franchiseId, ...rest }) => {
        const mu = userIdMap.get(userId);
        if (!mu) return null;
        const mc = contentId ? contentIdMap.get(contentId) ?? null : null;
        const mp = personId ? personIdMap.get(personId) ?? null : null;
        const mf = franchiseId ? franchiseIdMap.get(franchiseId) ?? null : null;
        if (contentId && !mc) return null;
        if (personId && !mp) return null;
        if (franchiseId && !mf) return null;
        return { ...rest, id, userId: mu, contentId: mc, personId: mp, franchiseId: mf };
      })
      .filter(Boolean),
  );
  console.log(
    `[7/10] Preferências: ${localSettings.length} settings, ${localGenrePrefs.length} gêneros, ${localStreamPrefs.length} streamings, ${localBlocks.length} bloqueios.`,
  );

  // 7. UserContent (watchlist, assistidos, favoritos, notas), WatchSession, Swipe, Series progress
  const localUserContents = await source.userContent.findMany();
  let ucMigrated = 0;
  for (const uc of localUserContents) {
    const mu = userIdMap.get(uc.userId);
    const mc = contentIdMap.get(uc.contentId);
    if (!mu || !mc) continue;
    const { userId: _u, contentId: _c, ...rest } = uc;
    await target.userContent.upsert({
      where: { userId_contentId: { userId: mu, contentId: mc } },
      create: { ...rest, userId: mu, contentId: mc },
      update: {
        isWatched: rest.isWatched || undefined,
        inWishlist: rest.inWishlist || undefined,
        isFavorite: rest.isFavorite || undefined,
        liked: rest.liked ?? undefined,
        rating: rest.rating ?? undefined,
        note: rest.note ?? undefined,
        watchedAddedAt: rest.watchedAddedAt ?? undefined,
        wishlistAddedAt: rest.wishlistAddedAt ?? undefined,
        favoriteAddedAt: rest.favoriteAddedAt ?? undefined,
        ratedAt: rest.ratedAt ?? undefined,
      },
    });
    ucMigrated += 1;
  }

  const [localSessions, localSwipes, localUserSeries, localSeasonRatings, localEpProgress] =
    await Promise.all([
      source.watchSession.findMany(),
      source.swipe.findMany(),
      source.userSeries.findMany(),
      source.userSeasonRating.findMany(),
      source.userEpisodeProgress.findMany(),
    ]);

  await createManyChunked(
    target.watchSession,
    localSessions
      .map(({ userId, contentId, ...rest }) =>
        userIdMap.has(userId) && contentIdMap.has(contentId)
          ? { ...rest, userId: userIdMap.get(userId), contentId: contentIdMap.get(contentId) }
          : null,
      )
      .filter(Boolean),
  );
  await createManyChunked(
    target.swipe,
    localSwipes
      .map(({ userId, contentId, ...rest }) =>
        userIdMap.has(userId) && contentIdMap.has(contentId)
          ? { ...rest, userId: userIdMap.get(userId), contentId: contentIdMap.get(contentId) }
          : null,
      )
      .filter(Boolean),
  );
  for (const us of localUserSeries) {
    const mu = userIdMap.get(us.userId);
    const ms = contentIdMap.get(us.seriesId);
    if (!mu || !ms) continue;
    const { userId: _u, seriesId: _s, ...rest } = us;
    await target.userSeries.upsert({
      where: { userId_seriesId: { userId: mu, seriesId: ms } },
      create: { ...rest, userId: mu, seriesId: ms },
      update: rest,
    });
  }
  await createManyChunked(
    target.userSeasonRating,
    localSeasonRatings
      .map(({ userId, seasonId, ...rest }) =>
        userIdMap.has(userId) && seasonIdMap.has(seasonId)
          ? { ...rest, userId: userIdMap.get(userId), seasonId: seasonIdMap.get(seasonId) }
          : null,
      )
      .filter(Boolean),
  );
  await createManyChunked(
    target.userEpisodeProgress,
    localEpProgress
      .map(({ userId, episodeId, ...rest }) =>
        userIdMap.has(userId) && episodeIdMap.has(episodeId)
          ? { ...rest, userId: userIdMap.get(userId), episodeId: episodeIdMap.get(episodeId) }
          : null,
      )
      .filter(Boolean),
  );
  console.log(
    `[8/10] Biblioteca & Histórico: ${ucMigrated} userContents, ${localSessions.length} watchSessions, ${localSwipes.length} swipes, ${localUserSeries.length} userSeries, ${localEpProgress.length} episódios vistos.`,
  );

  // 8. Collections, Activities, Diary, SearchHistory, SavedSearch
  const [localCollections, localColItems, localActivities, localDiary, localSearchHist, localSavedSearch] =
    await Promise.all([
      source.collection.findMany(),
      source.collectionItem.findMany(),
      source.activity.findMany(),
      source.diaryEntry.findMany(),
      source.searchHistory.findMany(),
      source.savedSearch.findMany(),
    ]);

  const validCollectionIds = new Set();
  for (const col of localCollections) {
    const mu = userIdMap.get(col.userId);
    if (!mu) continue;
    const coverContentId = col.coverContentId ? contentIdMap.get(col.coverContentId) ?? null : null;
    await target.collection.upsert({
      where: { id: col.id },
      create: { ...col, userId: mu, coverContentId },
      update: { name: col.name, description: col.description, coverContentId },
    });
    validCollectionIds.add(col.id);
  }
  await createManyChunked(
    target.collectionItem,
    localColItems
      .map(({ collectionId, contentId, ...rest }) =>
        validCollectionIds.has(collectionId) && contentIdMap.has(contentId)
          ? { ...rest, collectionId, contentId: contentIdMap.get(contentId) }
          : null,
      )
      .filter(Boolean),
  );
  await createManyChunked(
    target.activity,
    localActivities
      .map(({ userId, contentId, episodeId, seasonId, collectionId, ...rest }) => {
        const mu = userIdMap.get(userId);
        if (!mu) return null;
        const mc = contentId ? contentIdMap.get(contentId) ?? null : null;
        const me = episodeId ? episodeIdMap.get(episodeId) ?? null : null;
        const ms = seasonId ? seasonIdMap.get(seasonId) ?? null : null;
        const mcol = collectionId && validCollectionIds.has(collectionId) ? collectionId : null;
        if (contentId && !mc) return null;
        if (episodeId && !me) return null;
        if (seasonId && !ms) return null;
        return {
          ...rest,
          userId: mu,
          contentId: mc,
          ...(episodeId !== undefined ? { episodeId: me } : {}),
          ...(seasonId !== undefined ? { seasonId: ms } : {}),
          ...(collectionId !== undefined ? { collectionId: mcol } : {}),
        };
      })
      .filter(Boolean),
  );
  await createManyChunked(
    target.diaryEntry,
    localDiary
      .map(({ userId, contentId, ...rest }) =>
        userIdMap.has(userId) && contentIdMap.has(contentId)
          ? { ...rest, userId: userIdMap.get(userId), contentId: contentIdMap.get(contentId) }
          : null,
      )
      .filter(Boolean),
  );
  await createManyChunked(
    target.searchHistory,
    localSearchHist
      .map(({ userId, ...rest }) => (userIdMap.has(userId) ? { ...rest, userId: userIdMap.get(userId) } : null))
      .filter(Boolean),
  );
  await createManyChunked(
    target.savedSearch,
    localSavedSearch
      .map(({ userId, ...rest }) => (userIdMap.has(userId) ? { ...rest, userId: userIdMap.get(userId) } : null))
      .filter(Boolean),
  );
  console.log(
    `[9/10] Coleções & Atividades: ${validCollectionIds.size} coleções, ${localColItems.length} itens, ${localActivities.length} atividades, ${localDiary.length} diário.`,
  );

  // 9. TasteProfiles, TasteWeights, UserReleaseAlerts, Notifications, UserFollow
  const tasteProfileIdMap = new Map();
  const localProfiles = await source.tasteProfile.findMany();
  for (const tp of localProfiles) {
    const mu = userIdMap.get(tp.userId);
    if (!mu) continue;
    let existing =
      tp.kind === 'GENERAL'
        ? await target.tasteProfile.findFirst({ where: { userId: mu, kind: 'GENERAL' } })
        : await target.tasteProfile.findUnique({ where: { id: tp.id } });
    if (!existing) {
      existing = await target.tasteProfile.create({
        data: { ...tp, userId: mu },
      });
    }
    tasteProfileIdMap.set(tp.id, existing.id);
  }

  const [localWeights, localAlerts, localNotifs, localFollows] = await Promise.all([
    source.tasteWeight.findMany(),
    source.userReleaseAlert.findMany(),
    source.notification.findMany(),
    source.userFollow.findMany(),
  ]);

  await createManyChunked(
    target.tasteWeight,
    localWeights
      .map(({ profileId, ...rest }) =>
        tasteProfileIdMap.has(profileId) ? { ...rest, profileId: tasteProfileIdMap.get(profileId) } : null,
      )
      .filter(Boolean),
  );
  await createManyChunked(
    target.userReleaseAlert,
    localAlerts
      .map(({ userId, contentId, ...rest }) =>
        userIdMap.has(userId) && contentIdMap.has(contentId)
          ? { ...rest, userId: userIdMap.get(userId), contentId: contentIdMap.get(contentId) }
          : null,
      )
      .filter(Boolean),
  );
  await createManyChunked(
    target.notification,
    localNotifs
      .map(({ userId, contentId, ...rest }) =>
        userIdMap.has(userId)
          ? {
              ...rest,
              userId: userIdMap.get(userId),
              contentId: contentId != null ? (contentIdMap.get(contentId) ?? null) : null,
            }
          : null,
      )
      .filter(Boolean),
  );
  await createManyChunked(
    target.userFollow,
    localFollows
      .map(({ followerId, followingId, ...rest }) =>
        userIdMap.has(followerId) && userIdMap.has(followingId)
          ? { ...rest, followerId: userIdMap.get(followerId), followingId: userIdMap.get(followingId) }
          : null,
      )
      .filter(Boolean),
  );

  // 10. Validação final de contagens no Neon
  const summary = await Promise.all([
    target.user.count(),
    target.content.count(),
    target.userContent.count(),
    target.watchSession.count(),
    target.collection.count(),
    target.collectionItem.count(),
    target.userGenrePreference.count(),
    target.userStreamingProvider.count(),
    target.userSeries.count(),
    target.userEpisodeProgress.count(),
    target.activity.count(),
    target.diaryEntry.count(),
    target.tasteWeight.count(),
    target.userReleaseAlert.count(),
  ]);

  console.log('[10/10] Migração concluída! Contagens finais no Neon:');
  console.log(
    JSON.stringify(
      {
        users: summary[0],
        contents: summary[1],
        userContents: summary[2],
        watchSessions: summary[3],
        collections: summary[4],
        collectionItems: summary[5],
        userGenrePreferences: summary[6],
        userStreamingProviders: summary[7],
        userSeries: summary[8],
        userEpisodeProgress: summary[9],
        activities: summary[10],
        diaryEntries: summary[11],
        tasteWeights: summary[12],
        userReleaseAlerts: summary[13],
      },
      null,
      2,
    ),
  );
}

main()
  .catch((err) => {
    console.error('[migrate-local-to-neon] Erro:', err);
    process.exit(1);
  })
  .finally(async () => {
    await Promise.allSettled([source.$disconnect(), target.$disconnect()]);
  });
