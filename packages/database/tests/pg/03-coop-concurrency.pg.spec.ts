import { randomUUID } from 'node:crypto';
import {
  ContentType,
  CoopRoundEndReason,
  CoopRoundStatus,
  CoopRoomStatus,
  CoopVoteAction,
  PrismaClient,
} from '../../src';
import {
  createDedicatedClient,
  createIsolatedTestContext,
  expectPgErrorCode,
  IsolatedPgTestContext,
} from './pg-test-harness';

interface VoteTimingResult {
  backendPid: number;
  lockRequestedAt: number;
  lockAcquiredAt: number;
  beforeCommitAt: number;
}

function createBarrier(expectedParties: number): () => Promise<void> {
  let arrived = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  return async () => {
    arrived += 1;
    if (arrived >= expectedParties) {
      release();
    }
    await gate;
  };
}

describe('PG Suite 03 — Concorrência Transacional Real do Modo Coop (SELECT ... FOR UPDATE)', () => {
  let ctx: IsolatedPgTestContext;

  beforeAll(async () => {
    ctx = await createIsolatedTestContext();
  });

  afterAll(async () => {
    if (ctx) {
      await ctx.cleanup();
    }
  });

  async function castVoteInCanonicalOrder(
    dbClient: PrismaClient,
    roomId: string,
    participantId: string,
    contentId: number,
    liked: boolean,
    options?: {
      holdLockSeconds?: number;
      barrier?: () => Promise<void>;
    },
  ): Promise<VoteTimingResult> {
    const holdLockSeconds = options?.holdLockSeconds ?? 0;

    return dbClient.$transaction(
      async (tx) => {
        const pidRows = await tx.$queryRawUnsafe<Array<{ pid: number }>>(
          'SELECT pg_backend_pid()::int AS pid',
        );
        const backendPid = pidRows[0]?.pid ?? -1;

        if (options?.barrier) {
          await options.barrier();
        }

        const lockRequestedAt = Date.now();
        const roomRows = await tx.$queryRawUnsafe<Array<{ id: string; status: string }>>(
          `SELECT id, status::text AS status FROM "CoopRoom" WHERE id = $1::uuid FOR UPDATE`,
          roomId,
        );
        const lockAcquiredAt = Date.now();

        if (holdLockSeconds > 0) {
          await tx.$queryRawUnsafe('SELECT pg_catalog.pg_sleep($1)::text', holdLockSeconds);
        }

        if (roomRows.length === 0 || roomRows[0]?.status !== 'OPEN') {
          return {
            backendPid,
            lockRequestedAt,
            lockAcquiredAt,
            beforeCommitAt: Date.now(),
          };
        }

        const roundRows = await tx.$queryRawUnsafe<
          Array<{ id: string; requiredVotes: number; targetMatches: number; matchCount: number }>
        >(
          `SELECT id, "requiredVotes", "targetMatches", "matchCount"
           FROM "CoopRound"
           WHERE "roomId" = $1::uuid AND status = 'ACTIVE'
           FOR UPDATE`,
          roomId,
        );
        const activeRound = roundRows[0];
        if (!activeRound) {
          return {
            backendPid,
            lockRequestedAt,
            lockAcquiredAt,
            beforeCommitAt: Date.now(),
          };
        }

        await tx.coopVote.create({
          data: {
            roundId: activeRound.id,
            participantId,
            contentId,
            liked,
            action: liked ? CoopVoteAction.LIKE : CoopVoteAction.DISLIKE,
          },
        });

        if (!liked) {
          return {
            backendPid,
            lockRequestedAt,
            lockAcquiredAt,
            beforeCommitAt: Date.now(),
          };
        }

        const contentRow = await tx.coopRoundContent.update({
          where: { roundId_contentId: { roundId: activeRound.id, contentId } },
          data: { likeCount: { increment: 1 } },
        });

        let updatedMatchCount = activeRound.matchCount;
        if (contentRow.likeCount >= activeRound.requiredVotes && contentRow.matchedAt === null) {
          const matchRes = await tx.coopRoundContent.updateMany({
            where: {
              roundId: activeRound.id,
              contentId,
              matchedAt: null,
            },
            data: { matchedAt: new Date() },
          });
          if (matchRes.count === 1) {
            const updatedRound = await tx.coopRound.update({
              where: { id: activeRound.id },
              data: { matchCount: { increment: 1 } },
            });
            updatedMatchCount = updatedRound.matchCount;
          }
        }

        if (updatedMatchCount >= activeRound.targetMatches) {
          await tx.coopRound.update({
            where: { id: activeRound.id },
            data: {
              status: CoopRoundStatus.FINISHED,
              endReason: CoopRoundEndReason.TARGET_REACHED,
              endedAt: new Date(),
            },
          });
        }

        return {
          backendPid,
          lockRequestedAt,
          lockAcquiredAt,
          beforeCommitAt: Date.now(),
        };
      },
      { maxWait: 10000, timeout: 15000 },
    );
  }

  it('deve usar barreira de sincronização com 4 conexões/PIDs distintos, provar contenção real em FOR UPDATE e rejeitar voto duplicado', async () => {
    const users = await Promise.all(
      [1, 2, 3, 4].map((i) =>
        ctx.client.user.create({ data: { email: `conc1_${i}_${randomUUID()}@cinematch.local` } }),
      ),
    );
    const movie = await ctx.client.content.create({
      data: { type: ContentType.MOVIE, tmdbId: 940001, originalTitle: 'Concurrent Match Movie' },
    });

    const room = await ctx.client.coopRoom.create({
      data: { code: `CONC1_${randomUUID().slice(0, 5)}`, ownerId: users[0].id },
    });
    const participants = await Promise.all(
      users.map((u) => ctx.client.coopParticipant.create({ data: { roomId: room.id, userId: u.id } })),
    );
    const round = await ctx.client.coopRound.create({
      data: {
        roomId: room.id,
        number: 1,
        participantCount: 4,
        requiredVotes: 3,
        targetMatches: 3,
      },
    });
    await ctx.client.coopRoundParticipant.createMany({
      data: participants.map((p) => ({
        roundId: round.id,
        participantId: p.id,
        roomId: room.id,
      })),
    });
    await ctx.client.coopRoundContent.create({
      data: { roundId: round.id, contentId: movie.id, position: 0 },
    });

    const dedicatedClients = users.map(() => createDedicatedClient(ctx.testDbUrl, 1));
    await Promise.all(dedicatedClients.map((c) => c.$connect()));
    const barrier = createBarrier(dedicatedClients.length);

    let timings: VoteTimingResult[] = [];
    const wallStart = Date.now();
    try {
      timings = await Promise.all(
        participants.map((p, idx) =>
          castVoteInCanonicalOrder(dedicatedClients[idx], room.id, p.id, movie.id, true, {
            holdLockSeconds: 0.08,
            barrier,
          }),
        ),
      );
    } finally {
      await Promise.all(dedicatedClients.map((c) => c.$disconnect().catch(() => undefined)));
    }
    const wallElapsedMs = Date.now() - wallStart;

    // 4 conexões PostgreSQL independentes (PIDs distintos)
    expect(new Set(timings.map((t) => t.backendPid)).size).toBe(4);

    // Todas as 4 transações requisitaram o lock antes do primeiro commit (disputa simultânea real)
    const lastLockRequest = Math.max(...timings.map((t) => t.lockRequestedAt));
    const firstCommit = Math.min(...timings.map((t) => t.beforeCommitAt));
    expect(lastLockRequest).toBeLessThan(firstCommit);

    // Contenção real no lock CoopRoom FOR UPDATE (1 entra direto e os outros 3 aguardam na fila)
    const lockWaitsMs = timings.map((t) => t.lockAcquiredAt - t.lockRequestedAt);
    expect(lockWaitsMs.filter((w) => w >= 50).length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...lockWaitsMs)).toBeGreaterThanOrEqual(180);
    expect(wallElapsedMs).toBeGreaterThanOrEqual(240);

    const rc = await ctx.client.coopRoundContent.findUnique({
      where: { roundId_contentId: { roundId: round.id, contentId: movie.id } },
    });
    const positiveVotes = await ctx.client.coopVote.count({
      where: { roundId: round.id, contentId: movie.id, liked: true },
    });
    const roundAfter = await ctx.client.coopRound.findUnique({ where: { id: round.id } });

    expect(positiveVotes).toBe(4);
    expect(rc?.likeCount).toBe(4);
    expect(rc?.matchedAt).not.toBeNull();
    expect(roundAfter?.matchCount).toBe(1);
    expect(roundAfter?.status).toBe(CoopRoundStatus.ACTIVE);

    // Voto duplicado determinístico: todos os 4 participantes já votaram com a rodada ACTIVE
    await expectPgErrorCode(
      () =>
        ctx.client.coopVote.create({
          data: {
            roundId: round.id,
            participantId: participants[0].id,
            contentId: movie.id,
            liked: true,
            action: CoopVoteAction.LIKE,
          },
        }),
      '23505',
    );
    const rcAfterDup = await ctx.client.coopRoundContent.findUnique({
      where: { roundId_contentId: { roundId: round.id, contentId: movie.id } },
    });
    expect(rcAfterDup?.likeCount).toBe(4);
  });

  it('deve resolver corrida sincronizada entre votos até TARGET_REACHED e closeRoom mantendo integridade e prioridade', async () => {
    const users = await Promise.all(
      [1, 2].map((i) =>
        ctx.client.user.create({ data: { email: `conc2_${i}_${randomUUID()}@cinematch.local` } }),
      ),
    );
    const movies = await Promise.all(
      [1, 2, 3].map((i) =>
        ctx.client.content.create({
          data: {
            type: ContentType.MOVIE,
            tmdbId: 940100 + i,
            originalTitle: `Race Movie ${i}`,
          },
        }),
      ),
    );

    const room = await ctx.client.coopRoom.create({
      data: { code: `CONC2_${randomUUID().slice(0, 5)}`, ownerId: users[0].id },
    });
    const participants = await Promise.all(
      users.map((u) => ctx.client.coopParticipant.create({ data: { roomId: room.id, userId: u.id } })),
    );
    const round = await ctx.client.coopRound.create({
      data: {
        roomId: room.id,
        number: 1,
        participantCount: 2,
        requiredVotes: 2,
        targetMatches: 3,
      },
    });
    await ctx.client.coopRoundParticipant.createMany({
      data: participants.map((p) => ({
        roundId: round.id,
        participantId: p.id,
        roomId: room.id,
      })),
    });
    await ctx.client.coopRoundContent.createMany({
      data: movies.map((m, idx) => ({ roundId: round.id, contentId: m.id, position: idx })),
    });

    const voterClients = [
      createDedicatedClient(ctx.testDbUrl, 1),
      createDedicatedClient(ctx.testDbUrl, 1),
    ];
    const closerClient = createDedicatedClient(ctx.testDbUrl, 1);
    await Promise.all([...voterClients.map((c) => c.$connect()), closerClient.$connect()]);

    const barrier = createBarrier(3);
    const racePids: number[] = [];

    const closeRoomTx = async () => {
      await closerClient.$transaction(
        async (tx) => {
          const pidRows = await tx.$queryRawUnsafe<Array<{ pid: number }>>(
            'SELECT pg_backend_pid()::int AS pid',
          );
          racePids.push(pidRows[0]?.pid ?? -1);
          await barrier();

          await tx.$queryRawUnsafe(`SELECT id FROM "CoopRoom" WHERE id = $1::uuid FOR UPDATE`, room.id);
          const active = await tx.$queryRawUnsafe<
            Array<{ id: string; matchCount: number; targetMatches: number }>
          >(
            `SELECT id, "matchCount", "targetMatches" FROM "CoopRound" WHERE "roomId" = $1::uuid AND status = 'ACTIVE' FOR UPDATE`,
            room.id,
          );
          await tx.coopRoom.update({
            where: { id: room.id },
            data: { status: CoopRoomStatus.CLOSED, closedAt: new Date() },
          });
          const r = active[0];
          if (r) {
            await tx.coopRound.update({
              where: { id: r.id },
              data: {
                status: CoopRoundStatus.FINISHED,
                endedAt: new Date(),
                endReason:
                  r.matchCount >= r.targetMatches
                    ? CoopRoundEndReason.TARGET_REACHED
                    : CoopRoundEndReason.ROOM_CLOSED,
              },
            });
          }
        },
        { maxWait: 10000, timeout: 15000 },
      );
    };

    try {
      const runVoterSequence = async (participantId: string, dbClient: PrismaClient) => {
        for (let idx = 0; idx < movies.length; idx += 1) {
          const res = await castVoteInCanonicalOrder(
            dbClient,
            room.id,
            participantId,
            movies[idx].id,
            true,
            idx === 0 ? { barrier } : undefined,
          );
          if (idx === 0) {
            racePids.push(res.backendPid);
          }
        }
      };

      await Promise.all([
        runVoterSequence(participants[0].id, voterClients[0]),
        runVoterSequence(participants[1].id, voterClients[1]),
        closeRoomTx(),
      ]);
    } finally {
      await Promise.all([
        ...voterClients.map((c) => c.$disconnect().catch(() => undefined)),
        closerClient.$disconnect().catch(() => undefined),
      ]);
    }

    expect(new Set(racePids).size).toBe(3);

    const finalRound = await ctx.client.coopRound.findUnique({ where: { id: round.id } });
    const matchedCountInContents = await ctx.client.coopRoundContent.count({
      where: { roundId: round.id, matchedAt: { not: null } },
    });

    expect(finalRound?.status).toBe(CoopRoundStatus.FINISHED);
    expect(finalRound?.matchCount).toBe(matchedCountInContents);
    if ((finalRound?.matchCount ?? 0) >= 3) {
      expect(finalRound?.endReason).toBe(CoopRoundEndReason.TARGET_REACHED);
    } else {
      expect(finalRound?.endReason).toBe(CoopRoundEndReason.ROOM_CLOSED);
    }

    const contents = await ctx.client.coopRoundContent.findMany({ where: { roundId: round.id } });
    for (const c of contents) {
      const voteLikes = await ctx.client.coopVote.count({
        where: { roundId: round.id, contentId: c.contentId, liked: true },
      });
      expect(c.likeCount).toBe(voteLikes);
    }
  });
});
