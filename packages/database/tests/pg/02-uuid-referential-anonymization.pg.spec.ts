import { randomUUID } from 'node:crypto';
import {
  ActivityType,
  ContentType,
  CoopRoundStatus,
  CoopVoteAction,
  CoverMode,
} from '../../src';
import {
  createIsolatedTestContext,
  expectPgErrorCode,
  extractUuidV7TimestampMs,
  IsolatedPgTestContext,
  isValidUuidV7,
} from './pg-test-harness';

describe('PG Suite 02 — UUID v7 Real, Integridade Referencial, Trigger B1 e Anonimização Coop', () => {
  let ctx: IsolatedPgTestContext;

  beforeAll(async () => {
    ctx = await createIsolatedTestContext();
  });

  afterAll(async () => {
    if (ctx) {
      await ctx.cleanup();
    }
  });

  it('deve gerar e persistir UUID v7 nativo (@db.Uuid) em User, Tokens e CoopRoom sem duplicatas e em ordem crescente', async () => {
    const userIds: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      const created = await ctx.client.user.create({
        data: { email: `uuid7_${i}_${randomUUID()}@cinematch.local` },
        select: { id: true },
      });
      userIds.push(created.id);
    }

    expect(new Set(userIds).size).toBe(10);
    for (const id of userIds) {
      expect(isValidUuidV7(id)).toBe(true);
    }

    const timestamps = userIds.map(extractUuidV7TimestampMs);
    for (let i = 1; i < timestamps.length; i += 1) {
      expect(timestamps[i] >= timestamps[i - 1]).toBe(true);
    }

    const typeRows = await ctx.client.$queryRawUnsafe<Array<{ pg_type: string }>>(
      `SELECT pg_typeof(id)::text AS pg_type FROM "User" WHERE id = $1::uuid`,
      userIds[0],
    );
    expect(typeRows[0]?.pg_type).toBe('uuid');

    const refreshToken = await ctx.client.refreshToken.create({
      data: {
        userId: userIds[0],
        tokenHash: `rt_uuid7_${randomUUID()}`,
        expiresAt: new Date(Date.now() + 86400_000),
      },
      select: { id: true },
    });
    expect(isValidUuidV7(refreshToken.id)).toBe(true);

    const resetToken = await ctx.client.passwordResetToken.create({
      data: {
        userId: userIds[0],
        tokenHash: `prt_uuid7_${randomUUID()}`,
        expiresAt: new Date(Date.now() + 3600_000),
      },
      select: { id: true },
    });
    expect(isValidUuidV7(resetToken.id)).toBe(true);

    const room = await ctx.client.coopRoom.create({
      data: { code: `U7_${randomUUID().slice(0, 6)}`, ownerId: userIds[0] },
      select: { id: true },
    });
    expect(isValidUuidV7(room.id)).toBe(true);
  });

  it('deve aplicar ON DELETE CASCADE LGPD ao excluir User e preservar o catálogo Content', async () => {
    const user = await ctx.client.user.create({
      data: { email: `lgpd_${randomUUID()}@cinematch.local` },
    });
    const movie = await ctx.client.content.create({
      data: {
        type: ContentType.MOVIE,
        tmdbId: 930001,
        originalTitle: 'Catalog Survivor',
      },
    });

    await ctx.client.userSettings.create({ data: { userId: user.id } });
    await ctx.client.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: `rt_${randomUUID()}`,
        expiresAt: new Date(Date.now() + 86400_000),
      },
    });
    await ctx.client.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: `prt_${randomUUID()}`,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    await ctx.client.userContent.create({
      data: { userId: user.id, contentId: movie.id, isWatched: true, watchedAddedAt: new Date() },
    });
    const session = await ctx.client.watchSession.create({
      data: { userId: user.id, contentId: movie.id, rating: 5 },
    });
    const activity = await ctx.client.activity.create({
      data: {
        userId: user.id,
        type: ActivityType.MOVIE_SESSION,
        contentId: movie.id,
        sessionId: session.id,
        rating: 5,
      },
    });
    await ctx.client.diaryEntry.create({
      data: {
        userId: user.id,
        body: 'Entrada do diário para exclusão LGPD',
        contentId: movie.id,
        sessionId: session.id,
        activityId: activity.id,
      },
    });
    await ctx.client.userReleaseAlert.create({
      data: { userId: user.id, contentId: movie.id },
    });

    await ctx.client.user.delete({ where: { id: user.id } });

    expect(await ctx.client.userSettings.count({ where: { userId: user.id } })).toBe(0);
    expect(await ctx.client.refreshToken.count({ where: { userId: user.id } })).toBe(0);
    expect(await ctx.client.passwordResetToken.count({ where: { userId: user.id } })).toBe(0);
    expect(await ctx.client.userContent.count({ where: { userId: user.id } })).toBe(0);
    expect(await ctx.client.watchSession.count({ where: { userId: user.id } })).toBe(0);
    expect(await ctx.client.activity.count({ where: { userId: user.id } })).toBe(0);
    expect(await ctx.client.diaryEntry.count({ where: { userId: user.id } })).toBe(0);
    expect(await ctx.client.userReleaseAlert.count({ where: { userId: user.id } })).toBe(0);
    expect(await ctx.client.content.findUnique({ where: { id: movie.id } })).not.toBeNull();
  });

  it('deve preservar WatchSession e DiaryEntry quando Activity for excluída (N3 / T5 ON DELETE SET NULL)', async () => {
    const user = await ctx.client.user.create({
      data: { email: `n3_${randomUUID()}@cinematch.local` },
    });
    const movie = await ctx.client.content.create({
      data: { type: ContentType.MOVIE, tmdbId: 930002, originalTitle: 'Timeline Projection Movie' },
    });

    const session = await ctx.client.watchSession.create({
      data: { userId: user.id, contentId: movie.id, rating: 4 },
    });
    const activity1 = await ctx.client.activity.create({
      data: {
        userId: user.id,
        type: ActivityType.MOVIE_SESSION,
        contentId: movie.id,
        sessionId: session.id,
        rating: 4,
      },
    });
    const activity2 = await ctx.client.activity.create({
      data: {
        userId: user.id,
        type: ActivityType.MOVIE_SESSION,
        contentId: movie.id,
        sessionId: session.id,
        rating: 4,
      },
    });
    const diary = await ctx.client.diaryEntry.create({
      data: {
        userId: user.id,
        body: 'Notas preservadas mesmo sem projeção na timeline.',
        contentId: movie.id,
        sessionId: session.id,
        activityId: activity1.id,
      },
    });

    await ctx.client.activity.delete({ where: { id: activity1.id } });
    expect(await ctx.client.watchSession.findUnique({ where: { id: session.id } })).not.toBeNull();
    const diaryAfterActDel = await ctx.client.diaryEntry.findUnique({ where: { id: diary.id } });
    expect(diaryAfterActDel?.activityId).toBeNull();
    expect(diaryAfterActDel?.sessionId).toBe(session.id);

    await ctx.client.watchSession.delete({ where: { id: session.id } });
    const act2AfterSessDel = await ctx.client.activity.findUnique({ where: { id: activity2.id } });
    const diaryAfterSessDel = await ctx.client.diaryEntry.findUnique({ where: { id: diary.id } });
    expect(act2AfterSessDel?.sessionId).toBeNull();
    expect(diaryAfterSessDel?.sessionId).toBeNull();
  });

  it('deve transferir propriedade da CoopRoom e anonimizar criador preservando votos e matches em rodada ACTIVE', async () => {
    const ownerA = await ctx.client.user.create({
      data: { email: `coop_owner_${randomUUID()}@cinematch.local` },
    });
    const userB = await ctx.client.user.create({
      data: { email: `coop_b_${randomUUID()}@cinematch.local` },
    });
    const userC = await ctx.client.user.create({
      data: { email: `coop_c_${randomUUID()}@cinematch.local` },
    });
    const userD = await ctx.client.user.create({
      data: { email: `coop_d_${randomUUID()}@cinematch.local` },
    });

    const movieMatched = await ctx.client.content.create({
      data: { type: ContentType.MOVIE, tmdbId: 930010, originalTitle: 'Matched Coop Movie' },
    });
    const movieOpen = await ctx.client.content.create({
      data: { type: ContentType.MOVIE, tmdbId: 930011, originalTitle: 'Open Coop Movie' },
    });

    const room = await ctx.client.coopRoom.create({
      data: { code: `COOP_${randomUUID().slice(0, 6)}`, ownerId: ownerA.id },
    });
    const pA = await ctx.client.coopParticipant.create({ data: { roomId: room.id, userId: ownerA.id } });
    const pB = await ctx.client.coopParticipant.create({ data: { roomId: room.id, userId: userB.id } });
    const pC = await ctx.client.coopParticipant.create({ data: { roomId: room.id, userId: userC.id } });
    const pD = await ctx.client.coopParticipant.create({ data: { roomId: room.id, userId: userD.id } });

    const round = await ctx.client.coopRound.create({
      data: {
        roomId: room.id,
        number: 1,
        status: CoopRoundStatus.ACTIVE,
        participantCount: 4,
        requiredVotes: 3,
        targetMatches: 3,
        matchCount: 1,
      },
    });

    await ctx.client.coopRoundParticipant.createMany({
      data: [
        { roundId: round.id, participantId: pA.id, roomId: room.id },
        { roundId: round.id, participantId: pB.id, roomId: room.id },
        { roundId: round.id, participantId: pC.id, roomId: room.id },
        { roundId: round.id, participantId: pD.id, roomId: room.id },
      ],
    });
    await ctx.client.coopRoundContent.createMany({
      data: [
        {
          roundId: round.id,
          contentId: movieMatched.id,
          position: 0,
          likeCount: 3,
          matchedAt: new Date(),
        },
        { roundId: round.id, contentId: movieOpen.id, position: 1, likeCount: 1 },
      ],
    });
    await ctx.client.coopVote.createMany({
      data: [
        { roundId: round.id, participantId: pA.id, contentId: movieMatched.id, liked: true, action: CoopVoteAction.LIKE },
        { roundId: round.id, participantId: pB.id, contentId: movieMatched.id, liked: true, action: CoopVoteAction.LIKE },
        { roundId: round.id, participantId: pC.id, contentId: movieMatched.id, liked: true, action: CoopVoteAction.LIKE },
        { roundId: round.id, participantId: pA.id, contentId: movieOpen.id, liked: true, action: CoopVoteAction.LIKE },
      ],
    });

    // Fluxo transacional canônico: CoopRoom (FOR UPDATE) -> CoopRound ativa (FOR UPDATE)
    await ctx.client.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(`SELECT id FROM "CoopRoom" WHERE id = $1::uuid FOR UPDATE`, room.id);
      await tx.$queryRawUnsafe(
        `SELECT id FROM "CoopRound" WHERE "roomId" = $1::uuid AND status = 'ACTIVE' FOR UPDATE`,
        room.id,
      );

      await tx.coopRoom.update({
        where: { id: room.id },
        data: { ownerId: userB.id },
      });
      await tx.coopParticipant.update({
        where: { id: pA.id },
        data: { alias: 'Ex-participante #1', anonymizedAt: new Date() },
      });
      await tx.coopRoundParticipant.update({
        where: { roundId_participantId: { roundId: round.id, participantId: pA.id } },
        data: { exitedAt: new Date() },
      });
      await tx.user.delete({ where: { id: ownerA.id } });
    });

    const roomAfter = await ctx.client.coopRoom.findUnique({ where: { id: room.id } });
    expect(roomAfter?.ownerId).toBe(userB.id);

    const partAfter = await ctx.client.coopParticipant.findUnique({ where: { id: pA.id } });
    expect(partAfter?.userId).toBeNull();
    expect(partAfter?.alias).toBe('Ex-participante #1');
    expect(partAfter?.anonymizedAt).not.toBeNull();

    const votesAfter = await ctx.client.coopVote.findMany({
      where: { roundId: round.id, participantId: pA.id },
    });
    expect(votesAfter).toHaveLength(2);

    const roundContentAfter = await ctx.client.coopRoundContent.findUnique({
      where: { roundId_contentId: { roundId: round.id, contentId: movieMatched.id } },
    });
    expect(roundContentAfter?.likeCount).toBe(3);
    expect(roundContentAfter?.matchedAt).not.toBeNull();
  });

  it('deve executar a trigger Alternativa B1 ao excluir Content de capa POSTER sem afetar outros modos e reverter em caso de Restrict', async () => {
    const user = await ctx.client.user.create({
      data: { email: `coll_b1_${randomUUID()}@cinematch.local` },
    });
    const movieTarget = await ctx.client.content.create({
      data: { type: ContentType.MOVIE, tmdbId: 930099, originalTitle: 'Poster Cover Target' },
    });
    const movieOther = await ctx.client.content.create({
      data: { type: ContentType.MOVIE, tmdbId: 930100, originalTitle: 'Poster Cover Other' },
    });
    const movieRestricted = await ctx.client.content.create({
      data: { type: ContentType.MOVIE, tmdbId: 930101, originalTitle: 'Restricted Cover Movie' },
    });

    const collPosterTarget = await ctx.client.collection.create({
      data: {
        userId: user.id,
        name: 'POSTER alvo',
        coverMode: CoverMode.POSTER,
        coverContentId: movieTarget.id,
      },
    });
    const collPosterOther = await ctx.client.collection.create({
      data: {
        userId: user.id,
        name: 'POSTER outro filme',
        coverMode: CoverMode.POSTER,
        coverContentId: movieOther.id,
      },
    });
    const collAuto = await ctx.client.collection.create({
      data: {
        userId: user.id,
        name: 'AUTO puro',
        coverMode: CoverMode.AUTO,
      },
    });
    const collCustom = await ctx.client.collection.create({
      data: {
        userId: user.id,
        name: 'CUSTOM preservado',
        coverMode: CoverMode.CUSTOM,
        coverImageKey: 'collections/custom-cover.png',
      },
    });
    const collAutoWithStaleFk = await ctx.client.collection.create({
      data: {
        userId: user.id,
        name: 'AUTO com FK residual',
        coverMode: CoverMode.AUTO,
        coverContentId: movieTarget.id,
      },
    });

    // 1. Excluir movieTarget: trigger B1 passa collPosterTarget -> AUTO + NULL na mesma transação
    await ctx.client.content.delete({ where: { id: movieTarget.id } });
    expect(await ctx.client.content.findUnique({ where: { id: movieTarget.id } })).toBeNull();

    const posterTargetAfter = await ctx.client.collection.findUnique({
      where: { id: collPosterTarget.id },
    });
    expect(posterTargetAfter?.coverMode).toBe(CoverMode.AUTO);
    expect(posterTargetAfter?.coverContentId).toBeNull();

    // 2. Demais coleções e modos permanecem intactos
    const posterOtherAfter = await ctx.client.collection.findUnique({
      where: { id: collPosterOther.id },
    });
    expect(posterOtherAfter?.coverMode).toBe(CoverMode.POSTER);
    expect(posterOtherAfter?.coverContentId).toBe(movieOther.id);

    const autoAfter = await ctx.client.collection.findUnique({ where: { id: collAuto.id } });
    expect(autoAfter?.coverMode).toBe(CoverMode.AUTO);
    expect(autoAfter?.coverContentId).toBeNull();

    const customAfter = await ctx.client.collection.findUnique({ where: { id: collCustom.id } });
    expect(customAfter?.coverMode).toBe(CoverMode.CUSTOM);
    expect(customAfter?.coverImageKey).toBe('collections/custom-cover.png');
    expect(customAfter?.coverContentId).toBeNull();

    const autoStaleAfter = await ctx.client.collection.findUnique({
      where: { id: collAutoWithStaleFk.id },
    });
    expect(autoStaleAfter?.coverMode).toBe(CoverMode.AUTO);
    expect(autoStaleAfter?.coverContentId).toBeNull();

    // 3. Rollback transacional quando outra FK ON DELETE RESTRICT (CollectionItem) impede o DELETE
    const collPosterRestricted = await ctx.client.collection.create({
      data: {
        userId: user.id,
        name: 'POSTER com item Restrict',
        coverMode: CoverMode.POSTER,
        coverContentId: movieRestricted.id,
      },
    });
    await ctx.client.collectionItem.create({
      data: { collectionId: collPosterRestricted.id, contentId: movieRestricted.id },
    });

    await expectPgErrorCode(
      () => ctx.client.content.delete({ where: { id: movieRestricted.id } }),
      '23503',
    );
    const posterRestrictedAfter = await ctx.client.collection.findUnique({
      where: { id: collPosterRestricted.id },
    });
    expect(posterRestrictedAfter?.coverMode).toBe(CoverMode.POSTER);
    expect(posterRestrictedAfter?.coverContentId).toBe(movieRestricted.id);

    // 4. Collection_cover_and_kind_check continua protegendo INSERT/UPDATE inválidos
    await expectPgErrorCode(
      () =>
        ctx.client.collection.update({
          where: { id: collAuto.id },
          data: { coverMode: CoverMode.POSTER, coverContentId: null },
        }),
      '23514',
      'Collection_cover_and_kind_check',
    );
  });
});
