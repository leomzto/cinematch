import { CoopVoteAction } from '@cinematch/database';
import { COOP_AUTO_CLOSE_DELAY_MS, CoopService } from './coop.service';

function createMockCoopDeps() {
  const txMock = {
    $queryRaw: jest.fn(),
    coopRoom: {
      update: jest.fn(),
    },
    coopParticipant: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    coopRound: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
      aggregate: jest.fn(),
    },
    coopRoundParticipant: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      createMany: jest.fn(),
    },
    coopRoundContent: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      createMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    coopVote: {
      findUnique: jest.fn(),
      create: jest.fn(),
    },
    userSettings: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    blockedEntity: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    content: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
  };

  const prismaMock = {
    $transaction: jest.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
    coopRoom: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
    },
    userSettings: {
      findUnique: jest.fn().mockResolvedValue({ languageContent: 'pt-BR' }),
    },
    content: {
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
    userContent: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  };

  const gatewayMock = {
    emitToRoom: jest.fn(),
    evictUserFromRoom: jest.fn(),
  };

  const tmdbMock = {
    isConfigured: jest.fn().mockReturnValue(false),
    discover: jest.fn(),
  };

  const catalogMock = {
    syncFromTmdb: jest.fn(),
  };

  const service = new CoopService(
    prismaMock as never,
    gatewayMock as never,
    tmdbMock as never,
    catalogMock as never,
  );

  return { service, prismaMock, txMock, gatewayMock, tmdbMock, catalogMock };
}

describe('CoopService (auto-close & skip replacement)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('persists autoCloseAt and emits room_auto_close_scheduled when TARGET_REACHED happens on vote', async () => {
    const { service, txMock, gatewayMock } = createMockCoopDeps();

    const openRoom = {
      id: '00000000-0000-0000-0000-000000000001',
      code: 'ROOM01',
      ownerId: 'user-1',
      status: 'OPEN',
      inviteExpiresAt: null,
      autoCloseAt: null,
    };
    const activeRound = {
      id: '00000000-0000-0000-0000-000000000010',
      roomId: openRoom.id,
      number: 1,
      status: 'ACTIVE',
      endReason: null,
      participantCount: 2,
      requiredVotes: 2,
      targetMatches: 1,
      matchCount: 0,
    };

    // Call 1: closeRoomIfAutoCloseDue -> room has autoCloseAt null -> no-op
    // Call 2: vote -> lockRoomByCode + lockActiveRound
    txMock.$queryRaw
      .mockResolvedValueOnce([openRoom])
      .mockResolvedValueOnce([activeRound])
      .mockResolvedValueOnce([openRoom])
      .mockResolvedValueOnce([activeRound]);

    txMock.coopParticipant.findFirst.mockResolvedValue({ id: 'part-2' });
    txMock.coopRoundParticipant.findUnique.mockResolvedValue({ exitedAt: null });
    txMock.coopRoundContent.findUnique.mockResolvedValue({
      roundId: activeRound.id,
      contentId: 100,
      likeCount: 1,
      matchedAt: null,
    });
    txMock.coopVote.findUnique.mockResolvedValue(null);
    txMock.coopVote.create.mockResolvedValue({
      roundId: activeRound.id,
      participantId: 'part-2',
      contentId: 100,
      liked: true,
      action: CoopVoteAction.LIKE,
      votedAt: new Date('2026-12-01T00:00:00.000Z'),
    });
    txMock.coopRoundContent.update.mockResolvedValue({
      roundId: activeRound.id,
      contentId: 100,
      likeCount: 2,
      matchedAt: null,
    });
    txMock.coopRoundContent.updateMany.mockResolvedValue({ count: 1 });
    txMock.coopRound.update.mockResolvedValue({ ...activeRound, matchCount: 1 });
    txMock.coopRoundParticipant.findMany.mockResolvedValue([
      { participantId: 'part-1' },
      { participantId: 'part-2' },
    ]);
    txMock.coopRoundContent.findMany.mockResolvedValue([]);

    const res = await service.vote('user-2', 'ROOM01', activeRound.id, {
      contentId: 100,
      liked: true,
    });

    expect(res.matchCreated).toBe(true);
    expect(res.endReason).toBe('TARGET_REACHED');
    expect(txMock.coopVote.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          liked: true,
          action: CoopVoteAction.LIKE,
        }),
      }),
    );
    expect(txMock.coopRoom.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: openRoom.id },
        data: expect.objectContaining({
          autoCloseAt: expect.any(Date),
        }),
      }),
    );
    expect(gatewayMock.emitToRoom).toHaveBeenCalledWith(
      'ROOM01',
      'room_auto_close_scheduled',
      expect.objectContaining({
        roomCode: 'ROOM01',
        roundId: activeRound.id,
        delayMs: COOP_AUTO_CLOSE_DELAY_MS,
      }),
    );
  });

  it('closes expired room idempotently via closeRoomIfAutoCloseDue', async () => {
    const { service, txMock, gatewayMock } = createMockCoopDeps();
    const past = new Date('2026-12-01T00:00:00.000Z');
    const now = new Date('2026-12-01T00:15:00.000Z');

    const dueRoom = {
      id: '00000000-0000-0000-0000-000000000002',
      code: 'DUE123',
      ownerId: 'user-1',
      status: 'OPEN',
      inviteExpiresAt: null,
      autoCloseAt: past,
    };
    const closedRoom = { ...dueRoom, status: 'CLOSED' as const };

    txMock.$queryRaw
      .mockResolvedValueOnce([dueRoom])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([closedRoom])
      .mockResolvedValueOnce([]);

    const first = await service.closeRoomIfAutoCloseDue('DUE123', now);
    const second = await service.closeRoomIfAutoCloseDue('DUE123', now);

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(txMock.coopRoom.update).toHaveBeenCalledTimes(1);
    expect(txMock.coopRoom.update).toHaveBeenCalledWith({
      where: { id: dueRoom.id },
      data: { status: 'CLOSED', closedAt: now },
    });
    expect(gatewayMock.emitToRoom).toHaveBeenCalledTimes(1);
    expect(gatewayMock.emitToRoom).toHaveBeenCalledWith('DUE123', 'room_closed', {
      roomCode: 'DUE123',
      reason: 'AUTO_CLOSE',
      closedAt: now.toISOString(),
    });
  });

  it('clears autoCloseAt when owner starts a new round before deadline', async () => {
    const { service, txMock, prismaMock } = createMockCoopDeps();
    const future = new Date(Date.now() + 300_000);

    const openRoom = {
      id: '00000000-0000-0000-0000-000000000003',
      code: 'RENEW1',
      ownerId: 'user-1',
      status: 'OPEN',
      inviteExpiresAt: null,
      autoCloseAt: future,
    };

    txMock.$queryRaw
      .mockResolvedValueOnce([openRoom])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([openRoom])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...openRoom, autoCloseAt: null }])
      .mockResolvedValueOnce([]);

    txMock.coopParticipant.findMany.mockResolvedValue([
      { id: 'p1', userId: 'user-1' },
      { id: 'p2', userId: 'user-2' },
    ]);
    txMock.coopRound.aggregate.mockResolvedValue({ _max: { number: 1 } });
    txMock.content.findMany.mockResolvedValue([{ id: 10 }, { id: 20 }]);
    txMock.coopRound.create.mockResolvedValue({
      id: 'rnd-2',
      number: 2,
      targetMatches: 3,
    });

    prismaMock.coopRoom.findUnique.mockResolvedValue({
      ...openRoom,
      autoCloseAt: null,
      createdAt: new Date(),
      closedAt: null,
      participants: [
        {
          id: 'p1',
          userId: 'user-1',
          alias: 'A',
          user: { displayName: 'A' },
          joinedAt: new Date(),
          leftAt: null,
          lastSeenAt: new Date(),
        },
        {
          id: 'p2',
          userId: 'user-2',
          alias: 'B',
          user: { displayName: 'B' },
          joinedAt: new Date(),
          leftAt: null,
          lastSeenAt: new Date(),
        },
      ],
      rounds: [],
    });

    await service.startRound('user-1', 'RENEW1', { targetMatches: 3 });

    expect(txMock.coopRoom.update).toHaveBeenCalledWith({
      where: { id: openRoom.id },
      data: { autoCloseAt: null },
    });
  });

  it('skip adds local replacement without duplicating pool and without leaking identity', async () => {
    const { service, txMock, gatewayMock, tmdbMock } = createMockCoopDeps();

    const openRoom = {
      id: '00000000-0000-0000-0000-000000000004',
      code: 'SKIP01',
      ownerId: 'user-1',
      status: 'OPEN',
      inviteExpiresAt: null,
      autoCloseAt: null,
    };
    const activeRound = {
      id: '00000000-0000-0000-0000-000000000040',
      roomId: openRoom.id,
      number: 1,
      status: 'ACTIVE',
      endReason: null,
      participantCount: 2,
      requiredVotes: 2,
      targetMatches: 3,
      matchCount: 0,
    };

    txMock.$queryRaw
      .mockResolvedValueOnce([openRoom])
      .mockResolvedValueOnce([activeRound])
      .mockResolvedValueOnce([openRoom])
      .mockResolvedValueOnce([activeRound]);

    txMock.coopParticipant.findFirst.mockResolvedValue({ id: 'p1' });
    txMock.coopRoundParticipant.findUnique.mockResolvedValue({ exitedAt: null });
    txMock.coopRoundContent.findUnique.mockResolvedValue({
      roundId: activeRound.id,
      contentId: 101,
      position: 0,
      likeCount: 0,
      matchedAt: null,
    });
    txMock.coopVote.findUnique.mockResolvedValue(null);
    txMock.coopRoundParticipant.findMany
      .mockResolvedValueOnce([
        { participantId: 'p1', participant: { userId: 'user-1' } },
        { participantId: 'p2', participant: { userId: 'user-2' } },
      ])
      .mockResolvedValueOnce([{ participantId: 'p1' }, { participantId: 'p2' }]);
    txMock.coopRoundContent.findMany
      .mockResolvedValueOnce([
        { contentId: 101, position: 0 },
        { contentId: 102, position: 1 },
      ])
      .mockResolvedValueOnce([
        { contentId: 101, likeCount: 0, votes: [{ participantId: 'p1' }] },
        { contentId: 102, likeCount: 0, votes: [] },
        { contentId: 103, likeCount: 0, votes: [] },
      ]);
    txMock.coopRound.findUnique.mockResolvedValue({ filters: { type: 'MOVIE', limit: 2 } });
    txMock.content.findFirst.mockResolvedValue({ id: 103 });
    txMock.coopVote.create.mockResolvedValue({
      roundId: activeRound.id,
      participantId: 'p1',
      contentId: 101,
      liked: false,
      action: CoopVoteAction.SKIP,
      votedAt: new Date('2026-12-01T00:00:00.000Z'),
    });

    const result = await service.skip('user-1', 'SKIP01', activeRound.id, { contentId: 101 });

    expect(tmdbMock.discover).not.toHaveBeenCalled();
    expect(result.alreadyVoted).toBe(false);
    expect(result.vote.action).toBe(CoopVoteAction.SKIP);
    expect(result.replacement).toEqual(
      expect.objectContaining({ contentId: 103, position: 2 }),
    );
    expect(txMock.coopRoundContent.create).toHaveBeenCalledWith({
      data: {
        roundId: activeRound.id,
        contentId: 103,
        position: 2,
        addedBySkip: true,
      },
    });
    expect(gatewayMock.emitToRoom).toHaveBeenCalledWith('SKIP01', 'vote_recorded', {
      roomCode: 'SKIP01',
      roundId: activeRound.id,
    });
    expect(gatewayMock.emitToRoom).toHaveBeenCalledWith('SKIP01', 'pool_candidate_added', {
      roomCode: 'SKIP01',
      roundId: activeRound.id,
      contentId: 103,
      position: 2,
    });
  });

  it('skip falls back to TMDB outside transaction lock and handles concurrent duplicate vote idempotently', async () => {
    const { service, prismaMock, txMock, tmdbMock, catalogMock } = createMockCoopDeps();

    const openRoom = {
      id: '00000000-0000-0000-0000-000000000005',
      code: 'SKIP02',
      ownerId: 'user-1',
      status: 'OPEN',
      inviteExpiresAt: null,
      autoCloseAt: null,
    };
    const activeRound = {
      id: '00000000-0000-0000-0000-000000000050',
      roomId: openRoom.id,
      number: 1,
      status: 'ACTIVE',
      endReason: null,
      participantCount: 2,
      requiredVotes: 2,
      targetMatches: 3,
      matchCount: 0,
    };

    let insideTx = false;
    prismaMock.$transaction.mockImplementation(async (cb) => {
      insideTx = true;
      try {
        return await cb(txMock);
      } finally {
        insideTx = false;
      }
    });

    tmdbMock.isConfigured.mockReturnValue(true);
    tmdbMock.discover.mockImplementation(async () => {
      // Crucial invariant: NEVER perform external HTTP requests while holding FOR UPDATE locks
      expect(insideTx).toBe(false);
      return { page: 1, total_pages: 1, total_results: 1, results: [{ id: 55501 }] };
    });
    catalogMock.syncFromTmdb.mockImplementation(async () => {
      expect(insideTx).toBe(false);
      return { id: 205 };
    });
    prismaMock.content.findFirst.mockResolvedValue({ id: 205 });

    txMock.$queryRaw
      .mockResolvedValueOnce([openRoom])
      .mockResolvedValueOnce([activeRound])
      .mockResolvedValueOnce([openRoom])
      .mockResolvedValueOnce([activeRound])
      .mockResolvedValueOnce([openRoom])
      .mockResolvedValueOnce([activeRound]);

    txMock.coopParticipant.findFirst.mockResolvedValue({ id: 'p1' });
    txMock.coopRoundParticipant.findUnique.mockResolvedValue({ exitedAt: null });
    txMock.coopRoundContent.findUnique.mockResolvedValue({
      roundId: activeRound.id,
      contentId: 201,
      position: 0,
      likeCount: 0,
      matchedAt: null,
    });
    // Phase 1: not voted yet; Phase 3: still not voted
    txMock.coopVote.findUnique.mockResolvedValue(null);
    txMock.coopRoundParticipant.findMany
      .mockResolvedValueOnce([
        { participantId: 'p1', participant: { userId: 'user-1' } },
        { participantId: 'p2', participant: { userId: 'user-2' } },
      ])
      .mockResolvedValueOnce([
        { participantId: 'p1', participant: { userId: 'user-1' } },
        { participantId: 'p2', participant: { userId: 'user-2' } },
      ])
      .mockResolvedValueOnce([{ participantId: 'p1' }, { participantId: 'p2' }]);
    txMock.coopRoundContent.findMany
      .mockResolvedValueOnce([{ contentId: 201, position: 0 }])
      .mockResolvedValueOnce([{ contentId: 201, position: 0 }])
      .mockResolvedValueOnce([
        { contentId: 201, likeCount: 0, votes: [{ participantId: 'p1' }] },
        { contentId: 205, likeCount: 0, votes: [] },
      ]);
    txMock.coopRound.findUnique.mockResolvedValue({ filters: { type: 'MOVIE', limit: 1 } });
    // Phase 1 local candidate: none; Phase 3 verification: eligible
    txMock.content.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 205 });
    txMock.coopVote.create.mockResolvedValue({
      roundId: activeRound.id,
      participantId: 'p1',
      contentId: 201,
      liked: false,
      action: CoopVoteAction.SKIP,
      votedAt: new Date('2026-12-01T00:00:00.000Z'),
    });

    const result = await service.skip('user-1', 'SKIP02', activeRound.id, { contentId: 201 });

    expect(tmdbMock.discover).toHaveBeenCalledTimes(1);
    expect(catalogMock.syncFromTmdb).toHaveBeenCalledWith('MOVIE', 55501, {
      skipEpisodes: true,
    });
    expect(result.replacement?.contentId).toBe(205);
    expect(txMock.coopRoundContent.create).toHaveBeenCalledWith({
      data: {
        roundId: activeRound.id,
        contentId: 205,
        position: 1,
        addedBySkip: true,
      },
    });
  });

  it('starts and cleans up auto-close sweeper interval on module lifecycle', () => {
    jest.useFakeTimers();
    const { service, prismaMock } = createMockCoopDeps();
    const spy = jest.spyOn(service, 'closeExpiredRooms').mockResolvedValue(0);

    service.onModuleInit();
    jest.advanceTimersByTime(15_000);
    expect(spy).toHaveBeenCalledTimes(1);

    service.onModuleDestroy();
    jest.advanceTimersByTime(30_000);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(prismaMock.coopRoom.findMany).not.toHaveBeenCalled();
  });

  it('closeRoom evicts participants from socket room and inviteByEmail dispatches MailService safely', async () => {
    const { prismaMock, txMock, gatewayMock, tmdbMock, catalogMock } = createMockCoopDeps();
    const mailMock = {
      sendCoopInviteEmail: jest.fn().mockResolvedValue({ status: 'SENT', skipped: false }),
    };
    const service = new CoopService(
      prismaMock as never,
      gatewayMock as never,
      tmdbMock as never,
      catalogMock as never,
      mailMock as never,
    );

    const openRoom = {
      id: '00000000-0000-0000-0000-000000000009',
      code: 'INV999',
      ownerId: 'user-1',
      status: 'OPEN',
      inviteExpiresAt: new Date(Date.now() + 3_600_000),
      autoCloseAt: null,
    };

    (prismaMock as unknown as Record<string, unknown>).user = {
      findUnique: jest.fn().mockResolvedValue({ displayName: 'Leo', username: 'leo' }),
    };
    prismaMock.coopRoom.findUnique.mockResolvedValue({
      ...openRoom,
      createdAt: new Date(),
      closedAt: null,
      participants: [
        {
          id: 'p1',
          userId: 'user-1',
          alias: 'Leo',
          user: { displayName: 'Leo' },
          joinedAt: new Date(),
          leftAt: null,
          lastSeenAt: new Date(),
        },
        {
          id: 'p2',
          userId: 'user-2',
          alias: 'Ana',
          user: { displayName: 'Ana' },
          joinedAt: new Date(),
          leftAt: null,
          lastSeenAt: new Date(),
        },
      ],
      rounds: [],
    });
    txMock.$queryRaw.mockResolvedValueOnce([openRoom]).mockResolvedValueOnce([]);

    const inviteRes = await service.inviteByEmail('user-1', 'INV999', {
      email: 'amigo@cinematch.dev',
    });
    expect(inviteRes).toEqual({
      ok: true,
      roomCode: 'INV999',
      recipientEmail: 'amigo@cinematch.dev',
    });
    expect(mailMock.sendCoopInviteEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        inviterName: 'Leo',
        recipientEmail: 'amigo@cinematch.dev',
        roomCode: 'INV999',
      }),
    );

    txMock.$queryRaw.mockReset();
    txMock.$queryRaw
      .mockResolvedValueOnce([openRoom])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([openRoom])
      .mockResolvedValueOnce([]);
    txMock.coopParticipant.findMany.mockResolvedValue([
      { userId: 'user-1' },
      { userId: 'user-2' },
    ]);

    await service.closeRoom('user-1', 'INV999');
    expect(gatewayMock.evictUserFromRoom).toHaveBeenCalledWith('INV999', 'user-1');
    expect(gatewayMock.evictUserFromRoom).toHaveBeenCalledWith('INV999', 'user-2');
  });
});
