import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type CoopChoiceMethod,
  type CoopRoundEndReason,
  Prisma,
} from '@cinematch/database';
import { randomInt } from 'node:crypto';
import { loadContentCardMap } from '../../common/content-card-loader';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  ChooseCoopRoundDto,
  CreateCoopRoomDto,
  JoinCoopRoomDto,
  StartCoopRoundDto,
  VoteCoopRoundDto,
} from './coop.dto';
import { CoopGateway } from './coop.gateway';
import {
  computeRequiredVotes,
  computeTightestBrAge,
  evaluateRoundEndReason,
  generateRoomCode,
  orderDeckForParticipant,
} from './coop.rules';

interface LockedCoopRoomRow {
  id: string;
  code: string;
  ownerId: string | null;
  status: 'OPEN' | 'CLOSED';
  inviteExpiresAt: Date | null;
}

interface LockedCoopRoundRow {
  id: string;
  roomId: string;
  number: number;
  status: 'ACTIVE' | 'FINISHED';
  endReason: CoopRoundEndReason | null;
  participantCount: number;
  requiredVotes: number;
  targetMatches: number;
  matchCount: number;
}

@Injectable()
export class CoopService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: CoopGateway,
  ) {}

  private async lockRoomByCode(
    tx: Prisma.TransactionClient,
    code: string,
  ): Promise<LockedCoopRoomRow> {
    const rows = await tx.$queryRaw<LockedCoopRoomRow[]>`
      SELECT
        "id"::text AS "id",
        "code",
        "ownerId"::text AS "ownerId",
        "status"::text AS "status",
        "inviteExpiresAt"
      FROM "CoopRoom"
      WHERE "code" = ${code}
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('Sala Coop não encontrada.');
    }
    return rows[0];
  }

  private async lockActiveRound(
    tx: Prisma.TransactionClient,
    roomId: string,
  ): Promise<LockedCoopRoundRow | null> {
    const rows = await tx.$queryRaw<LockedCoopRoundRow[]>`
      SELECT
        "id"::text AS "id",
        "roomId"::text AS "roomId",
        "number",
        "status"::text AS "status",
        "endReason"::text AS "endReason",
        "participantCount",
        "requiredVotes",
        "targetMatches",
        "matchCount"
      FROM "CoopRound"
      WHERE "roomId" = ${roomId}::uuid
        AND "status" = 'ACTIVE'
      FOR UPDATE
    `;
    return rows[0] ?? null;
  }

  private async lockRoundById(
    tx: Prisma.TransactionClient,
    roomId: string,
    roundId: string,
  ): Promise<LockedCoopRoundRow> {
    const rows = await tx.$queryRaw<LockedCoopRoundRow[]>`
      SELECT
        "id"::text AS "id",
        "roomId"::text AS "roomId",
        "number",
        "status"::text AS "status",
        "endReason"::text AS "endReason",
        "participantCount",
        "requiredVotes",
        "targetMatches",
        "matchCount"
      FROM "CoopRound"
      WHERE "id" = ${roundId}::uuid
        AND "roomId" = ${roomId}::uuid
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('Rodada não encontrada nesta sala.');
    }
    return rows[0];
  }

  private async computeRoundEndReasonInTx(
    tx: Prisma.TransactionClient,
    round: {
      id: string;
      requiredVotes: number;
      targetMatches: number;
      matchCount: number;
    },
    roomStatus: 'OPEN' | 'CLOSED',
  ): Promise<CoopRoundEndReason | null> {
    const [activeRoundParticipants, unmatchedContents] = await Promise.all([
      tx.coopRoundParticipant.findMany({
        where: {
          roundId: round.id,
          exitedAt: null,
          participant: {
            leftAt: null,
            anonymizedAt: null,
          },
        },
        select: { participantId: true },
      }),
      tx.coopRoundContent.findMany({
        where: {
          roundId: round.id,
          matchedAt: null,
        },
        select: {
          contentId: true,
          likeCount: true,
          votes: {
            select: { participantId: true },
          },
        },
      }),
    ]);

    return evaluateRoundEndReason({
      matchCount: round.matchCount,
      targetMatches: round.targetMatches,
      roomStatus,
      activeParticipantIds: activeRoundParticipants.map((p) => p.participantId),
      requiredVotes: round.requiredVotes,
      unmatchedContents: unmatchedContents.map((c) => ({
        contentId: c.contentId,
        likeCount: c.likeCount,
        votedParticipantIds: c.votes.map((v) => v.participantId),
      })),
    });
  }

  private async evaluateAndFinalizeActiveRound(
    tx: Prisma.TransactionClient,
    round: {
      id: string;
      requiredVotes: number;
      targetMatches: number;
      matchCount: number;
    },
    roomStatus: 'OPEN' | 'CLOSED',
    now: Date,
  ): Promise<CoopRoundEndReason | null> {
    const endReason = await this.computeRoundEndReasonInTx(tx, round, roomStatus);
    if (endReason !== null) {
      await tx.coopRound.update({
        where: { id: round.id },
        data: {
          status: 'FINISHED',
          endReason,
          endedAt: now,
        },
      });
    }
    return endReason;
  }

  async listRooms(userId: string) {
    const rooms = await this.prisma.coopRoom.findMany({
      where: {
        OR: [
          { ownerId: userId },
          {
            participants: {
              some: {
                userId,
                leftAt: null,
                anonymizedAt: null,
              },
            },
          },
        ],
      },
      include: {
        participants: {
          where: { leftAt: null, anonymizedAt: null },
          select: { id: true },
        },
        rounds: {
          where: { status: 'ACTIVE' },
          select: { id: true, number: true, matchCount: true, targetMatches: true },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      items: rooms.map((r) => ({
        id: r.id,
        code: r.code,
        status: r.status,
        ownerId: r.ownerId,
        inviteExpiresAt: r.inviteExpiresAt ? r.inviteExpiresAt.toISOString() : null,
        createdAt: r.createdAt.toISOString(),
        closedAt: r.closedAt ? r.closedAt.toISOString() : null,
        activeParticipantsCount: r.participants.length,
        activeRound: r.rounds[0]
          ? {
              id: r.rounds[0].id,
              number: r.rounds[0].number,
              matchCount: r.rounds[0].matchCount,
              targetMatches: r.rounds[0].targetMatches,
            }
          : null,
      })),
    };
  }

  async createRoom(userId: string, dto: CreateCoopRoomDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { displayName: true },
    });
    const inviteExpiresAt = new Date(
      Date.now() + (dto.inviteExpiresHours ?? 24) * 3_600_000,
    );

    let createdCode: string | null = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidateCode = generateRoomCode();
      try {
        const room = await this.prisma.$transaction(async (tx) => {
          const created = await tx.coopRoom.create({
            data: {
              code: candidateCode,
              ownerId: userId,
              status: 'OPEN',
              inviteExpiresAt,
            },
          });
          await tx.coopParticipant.create({
            data: {
              roomId: created.id,
              userId,
              alias: dto.alias ?? user?.displayName ?? null,
              lastSeenAt: new Date(),
            },
          });
          return created;
        });
        createdCode = room.code;
        break;
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          continue;
        }
        throw err;
      }
    }

    if (!createdCode) {
      throw new ConflictException('Não foi possível gerar um código único para a sala.');
    }

    return this.getRoomDetail(userId, createdCode);
  }

  async joinRoom(userId: string, dto: JoinCoopRoomDto) {
    const now = new Date();
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { displayName: true },
    });

    const result = await this.prisma.$transaction(async (tx) => {
      const room = await this.lockRoomByCode(tx, dto.code);
      await this.lockActiveRound(tx, room.id);

      if (room.status !== 'OPEN') {
        throw new ConflictException('Esta sala Coop já foi encerrada.');
      }
      if (room.inviteExpiresAt && room.inviteExpiresAt <= now) {
        throw new BadRequestException('O convite desta sala expirou.');
      }

      const existing = await tx.coopParticipant.findUnique({
        where: { roomId_userId: { roomId: room.id, userId } },
      });

      const resolvedAlias = dto.alias ?? existing?.alias ?? user?.displayName ?? null;
      let participantId: string;

      if (existing) {
        if (existing.lastSeenAt && existing.lastSeenAt.getTime() === 0) {
          throw new ForbiddenException(
            'Você foi removido desta sala pelo organizador e não pode reingressar.',
          );
        }
        const updated = await tx.coopParticipant.update({
          where: { id: existing.id },
          data: {
            leftAt: null,
            lastSeenAt: now,
            alias: resolvedAlias,
          },
        });
        participantId = updated.id;
      } else {
        const created = await tx.coopParticipant.create({
          data: {
            roomId: room.id,
            userId,
            alias: resolvedAlias,
            lastSeenAt: now,
          },
        });
        participantId = created.id;
      }

      return { roomCode: room.code, participantId, alias: resolvedAlias };
    });

    this.gateway.emitToRoom(result.roomCode, 'participant_joined', {
      roomCode: result.roomCode,
      participantId: result.participantId,
      userId,
      alias: result.alias,
    });

    return this.getRoomDetail(userId, result.roomCode);
  }

  async getRoomDetail(userId: string, code: string) {
    const room = await this.prisma.coopRoom.findUnique({
      where: { code },
      include: {
        participants: {
          include: {
            user: { select: { displayName: true } },
          },
          orderBy: { joinedAt: 'asc' },
        },
        rounds: {
          orderBy: { number: 'desc' },
          take: 10,
          include: {
            contents: {
              orderBy: { position: 'asc' },
            },
            participants: {
              select: { participantId: true, exitedAt: true },
            },
          },
        },
      },
    });

    if (!room) {
      throw new NotFoundException('Sala Coop não encontrada.');
    }

    const myParticipant = room.participants.find((p) => p.userId === userId);
    const isActiveMember = Boolean(myParticipant && myParticipant.leftAt === null);
    const isOwner = room.ownerId === userId;
    if (!isActiveMember && !isOwner) {
      throw new ForbiddenException('Você não participa desta sala Coop.');
    }

    const settings = await this.prisma.userSettings.findUnique({
      where: { userId },
      select: { languageContent: true },
    });
    const lang = settings?.languageContent ?? 'pt-BR';

    const activeRoundRow = room.rounds.find((r) => r.status === 'ACTIVE') ?? null;
    const allContentIds: number[] = [];
    for (const r of room.rounds) {
      if (r.chosenContentId) allContentIds.push(r.chosenContentId);
      for (const c of r.contents) {
        if (r.id === activeRoundRow?.id || c.matchedAt !== null) {
          allContentIds.push(c.contentId);
        }
      }
    }
    const cardMap = await loadContentCardMap(this.prisma, allContentIds, userId, lang);

    let activeRoundDto: Record<string, unknown> | null = null;
    if (activeRoundRow) {
      const myVotes = myParticipant
        ? await this.prisma.coopVote.findMany({
            where: {
              roundId: activeRoundRow.id,
              participantId: myParticipant.id,
            },
            select: { contentId: true, liked: true },
          })
        : [];
      const votedSet = new Set(myVotes.map((v) => v.contentId));

      const unvotedContents = activeRoundRow.contents.filter(
        (c) => !votedSet.has(c.contentId),
      );
      const orderedUnvoted = myParticipant
        ? orderDeckForParticipant(activeRoundRow.id, myParticipant.id, unvotedContents)
        : unvotedContents;

      const deck = orderedUnvoted.map((c) => ({
        contentId: c.contentId,
        position: c.position,
        matchedAt: c.matchedAt ? c.matchedAt.toISOString() : null,
        content: cardMap.get(c.contentId) ?? null,
      }));

      const matches = activeRoundRow.contents
        .filter((c) => c.matchedAt !== null)
        .sort(
          (a, b) =>
            (a.matchedAt?.getTime() ?? 0) - (b.matchedAt?.getTime() ?? 0) ||
            a.position - b.position,
        )
        .map((c) => ({
          contentId: c.contentId,
          likeCount: c.likeCount,
          matchedAt: c.matchedAt!.toISOString(),
          content: cardMap.get(c.contentId) ?? null,
        }));

      activeRoundDto = {
        id: activeRoundRow.id,
        number: activeRoundRow.number,
        status: activeRoundRow.status,
        endReason: activeRoundRow.endReason,
        participantCount: activeRoundRow.participantCount,
        requiredVotes: activeRoundRow.requiredVotes,
        targetMatches: activeRoundRow.targetMatches,
        matchCount: activeRoundRow.matchCount,
        filters: activeRoundRow.filters,
        chosenContentId: activeRoundRow.chosenContentId,
        chosenMethod: activeRoundRow.chosenMethod,
        chosenAt: activeRoundRow.chosenAt ? activeRoundRow.chosenAt.toISOString() : null,
        startedAt: activeRoundRow.startedAt.toISOString(),
        endedAt: activeRoundRow.endedAt ? activeRoundRow.endedAt.toISOString() : null,
        deck,
        matches,
        myVotesCount: votedSet.size,
      };
    }

    const recentRounds = room.rounds
      .filter((r) => r.status === 'FINISHED')
      .map((r) => ({
        id: r.id,
        number: r.number,
        status: r.status,
        endReason: r.endReason,
        participantCount: r.participantCount,
        requiredVotes: r.requiredVotes,
        targetMatches: r.targetMatches,
        matchCount: r.matchCount,
        chosenContentId: r.chosenContentId,
        chosenContent: r.chosenContentId ? (cardMap.get(r.chosenContentId) ?? null) : null,
        chosenMethod: r.chosenMethod,
        chosenAt: r.chosenAt ? r.chosenAt.toISOString() : null,
        startedAt: r.startedAt.toISOString(),
        endedAt: r.endedAt ? r.endedAt.toISOString() : null,
        matches: r.contents
          .filter((c) => c.matchedAt !== null)
          .map((c) => ({
            contentId: c.contentId,
            likeCount: c.likeCount,
            matchedAt: c.matchedAt!.toISOString(),
            content: cardMap.get(c.contentId) ?? null,
          })),
      }));

    return {
      id: room.id,
      code: room.code,
      status: room.status,
      ownerId: room.ownerId,
      inviteExpiresAt: room.inviteExpiresAt ? room.inviteExpiresAt.toISOString() : null,
      createdAt: room.createdAt.toISOString(),
      closedAt: room.closedAt ? room.closedAt.toISOString() : null,
      myParticipantId: myParticipant?.id ?? null,
      participants: room.participants.map((p) => ({
        id: p.id,
        userId: p.userId,
        alias: p.alias ?? p.user?.displayName ?? null,
        joinedAt: p.joinedAt.toISOString(),
        leftAt: p.leftAt ? p.leftAt.toISOString() : null,
        lastSeenAt: p.lastSeenAt ? p.lastSeenAt.toISOString() : null,
        isOwner: Boolean(p.userId && p.userId === room.ownerId),
      })),
      activeRound: activeRoundDto,
      recentRounds,
    };
  }

  async leaveRoom(userId: string, code: string) {
    const now = new Date();
    const outcome = await this.prisma.$transaction(async (tx) => {
      const room = await this.lockRoomByCode(tx, code);
      const activeRound = await this.lockActiveRound(tx, room.id);

      const participant = await tx.coopParticipant.findFirst({
        where: { roomId: room.id, userId, leftAt: null, anonymizedAt: null },
      });
      if (!participant) {
        throw new NotFoundException('Participante ativo não encontrado nesta sala.');
      }

      await tx.coopParticipant.update({
        where: { id: participant.id },
        data: { leftAt: now },
      });

      if (activeRound) {
        await tx.coopRoundParticipant.updateMany({
          where: {
            roundId: activeRound.id,
            participantId: participant.id,
            exitedAt: null,
          },
          data: { exitedAt: now },
        });
      }

      let effectiveStatus: 'OPEN' | 'CLOSED' = room.status;
      let nextOwnerId: string | null = room.ownerId;
      let ownerTransferred = false;
      let roomClosed = false;

      if (room.ownerId === userId && room.status === 'OPEN') {
        const nextOwner = await tx.coopParticipant.findFirst({
          where: {
            roomId: room.id,
            id: { not: participant.id },
            leftAt: null,
            anonymizedAt: null,
            userId: { not: null },
          },
          orderBy: { joinedAt: 'asc' },
          select: { userId: true },
        });
        if (nextOwner?.userId) {
          nextOwnerId = nextOwner.userId;
          ownerTransferred = true;
          await tx.coopRoom.update({
            where: { id: room.id },
            data: { ownerId: nextOwner.userId },
          });
        } else {
          effectiveStatus = 'CLOSED';
          nextOwnerId = null;
          roomClosed = true;
          await tx.coopRoom.update({
            where: { id: room.id },
            data: { status: 'CLOSED', closedAt: now, ownerId: null },
          });
        }
      }

      let roundEndedReason: CoopRoundEndReason | null = null;
      if (activeRound) {
        roundEndedReason = await this.evaluateAndFinalizeActiveRound(
          tx,
          activeRound,
          effectiveStatus,
          now,
        );
      }

      return {
        roomCode: room.code,
        participantId: participant.id,
        effectiveStatus,
        nextOwnerId,
        ownerTransferred,
        roomClosed,
        activeRoundId: activeRound?.id ?? null,
        activeRoundMatchCount: activeRound?.matchCount ?? 0,
        roundEndedReason,
      };
    });

    await this.gateway.evictUserFromRoom(outcome.roomCode, userId);

    this.gateway.emitToRoom(outcome.roomCode, 'participant_left', {
      roomCode: outcome.roomCode,
      participantId: outcome.participantId,
      userId,
    });
    if (outcome.ownerTransferred) {
      this.gateway.emitToRoom(outcome.roomCode, 'owner_transferred', {
        roomCode: outcome.roomCode,
        newOwnerId: outcome.nextOwnerId,
      });
    }
    if (outcome.roundEndedReason && outcome.activeRoundId) {
      this.gateway.emitToRoom(outcome.roomCode, 'round_ended', {
        roomCode: outcome.roomCode,
        roundId: outcome.activeRoundId,
        endReason: outcome.roundEndedReason,
        matchCount: outcome.activeRoundMatchCount,
      });
    }
    if (outcome.roomClosed) {
      this.gateway.emitToRoom(outcome.roomCode, 'room_closed', {
        roomCode: outcome.roomCode,
      });
    }

    return {
      ok: true,
      left: true,
      code: outcome.roomCode,
      status: outcome.effectiveStatus,
      ownerId: outcome.nextOwnerId,
      roundEndedReason: outcome.roundEndedReason,
    };
  }

  async kickParticipant(userId: string, code: string, participantId: string) {
    const now = new Date();
    const outcome = await this.prisma.$transaction(async (tx) => {
      const room = await this.lockRoomByCode(tx, code);
      const activeRound = await this.lockActiveRound(tx, room.id);

      if (room.ownerId !== userId) {
        throw new ForbiddenException('Apenas o dono da sala pode remover participantes.');
      }

      const target = await tx.coopParticipant.findFirst({
        where: { id: participantId, roomId: room.id, leftAt: null },
      });
      if (!target) {
        throw new NotFoundException('Participante ativo não encontrado nesta sala.');
      }
      if (target.userId === userId) {
        throw new BadRequestException('Use a opção de sair da sala em vez de remover a si mesmo.');
      }

      await tx.coopParticipant.update({
        where: { id: target.id },
        data: { leftAt: now, lastSeenAt: new Date(0) },
      });

      if (activeRound) {
        await tx.coopRoundParticipant.updateMany({
          where: {
            roundId: activeRound.id,
            participantId: target.id,
            exitedAt: null,
          },
          data: { exitedAt: now },
        });
      }

      let roundEndedReason: CoopRoundEndReason | null = null;
      if (activeRound) {
        roundEndedReason = await this.evaluateAndFinalizeActiveRound(
          tx,
          activeRound,
          room.status,
          now,
        );
      }

      return {
        roomCode: room.code,
        kickedParticipantId: target.id,
        kickedUserId: target.userId,
        activeRoundId: activeRound?.id ?? null,
        activeRoundMatchCount: activeRound?.matchCount ?? 0,
        roundEndedReason,
      };
    });

    await this.gateway.evictUserFromRoom(outcome.roomCode, outcome.kickedUserId);

    this.gateway.emitToRoom(outcome.roomCode, 'participant_kicked', {
      roomCode: outcome.roomCode,
      participantId: outcome.kickedParticipantId,
      userId: outcome.kickedUserId,
    });
    if (outcome.roundEndedReason && outcome.activeRoundId) {
      this.gateway.emitToRoom(outcome.roomCode, 'round_ended', {
        roomCode: outcome.roomCode,
        roundId: outcome.activeRoundId,
        endReason: outcome.roundEndedReason,
        matchCount: outcome.activeRoundMatchCount,
      });
    }

    return this.getRoomDetail(userId, outcome.roomCode);
  }

  async transferOwner(userId: string, code: string, participantId: string) {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const room = await this.lockRoomByCode(tx, code);
      if (room.ownerId !== userId) {
        throw new ForbiddenException('Apenas o dono da sala pode transferir a liderança.');
      }
      if (room.status !== 'OPEN') {
        throw new ConflictException('Sala Coop encerrada.');
      }

      const target = await tx.coopParticipant.findFirst({
        where: {
          id: participantId,
          roomId: room.id,
          leftAt: null,
          anonymizedAt: null,
          userId: { not: null },
        },
        select: { id: true, userId: true },
      });
      if (!target || !target.userId) {
        throw new NotFoundException('Participante elegível não encontrado nesta sala.');
      }

      await tx.coopRoom.update({
        where: { id: room.id },
        data: { ownerId: target.userId },
      });

      return { roomCode: room.code, newOwnerId: target.userId };
    });

    this.gateway.emitToRoom(outcome.roomCode, 'owner_transferred', {
      roomCode: outcome.roomCode,
      newOwnerId: outcome.newOwnerId,
    });

    return this.getRoomDetail(userId, outcome.roomCode);
  }

  async closeRoom(userId: string, code: string) {
    const now = new Date();
    const outcome = await this.prisma.$transaction(async (tx) => {
      const room = await this.lockRoomByCode(tx, code);
      const activeRound = await this.lockActiveRound(tx, room.id);

      if (room.ownerId !== userId) {
        throw new ForbiddenException('Apenas o dono da sala pode encerrar a sala.');
      }

      if (room.status === 'OPEN') {
        await tx.coopRoom.update({
          where: { id: room.id },
          data: { status: 'CLOSED', closedAt: now },
        });
      }

      let roundEndedReason: CoopRoundEndReason | null = null;
      if (activeRound) {
        roundEndedReason =
          activeRound.matchCount >= activeRound.targetMatches ? 'TARGET_REACHED' : 'ROOM_CLOSED';
        await tx.coopRound.update({
          where: { id: activeRound.id },
          data: {
            status: 'FINISHED',
            endReason: roundEndedReason,
            endedAt: now,
          },
        });
      }

      return {
        roomCode: room.code,
        activeRoundId: activeRound?.id ?? null,
        activeRoundMatchCount: activeRound?.matchCount ?? 0,
        roundEndedReason,
      };
    });

    if (outcome.roundEndedReason && outcome.activeRoundId) {
      this.gateway.emitToRoom(outcome.roomCode, 'round_ended', {
        roomCode: outcome.roomCode,
        roundId: outcome.activeRoundId,
        endReason: outcome.roundEndedReason,
        matchCount: outcome.activeRoundMatchCount,
      });
    }
    this.gateway.emitToRoom(outcome.roomCode, 'room_closed', {
      roomCode: outcome.roomCode,
    });

    return this.getRoomDetail(userId, outcome.roomCode);
  }

  async startRound(userId: string, code: string, dto: StartCoopRoundDto) {
    const filters = dto.filters ?? { type: 'ALL' as const, limit: 30 };

    const createdRound = await this.prisma.$transaction(async (tx) => {
      const room = await this.lockRoomByCode(tx, code);
      const existingActive = await this.lockActiveRound(tx, room.id);

      if (room.ownerId !== userId) {
        throw new ForbiddenException('Apenas o dono da sala pode iniciar uma rodada.');
      }
      if (room.status !== 'OPEN') {
        throw new ConflictException('Sala Coop encerrada.');
      }
      if (existingActive) {
        throw new ConflictException('Já existe uma rodada ativa nesta sala.');
      }

      const activeParticipants = await tx.coopParticipant.findMany({
        where: {
          roomId: room.id,
          leftAt: null,
          anonymizedAt: null,
          userId: { not: null },
        },
        orderBy: { joinedAt: 'asc' },
        select: { id: true, userId: true },
      });

      if (activeParticipants.length < 2) {
        throw new BadRequestException(
          'São necessários pelo menos 2 participantes ativos para iniciar uma rodada.',
        );
      }

      const participantUserIds = activeParticipants
        .map((p) => p.userId)
        .filter((id): id is string => Boolean(id));

      const [participantSettings, blocks, maxRoundAgg] = await Promise.all([
        tx.userSettings.findMany({
          where: { userId: { in: participantUserIds } },
          select: { maxCertificationMovie: true, maxCertificationSeries: true },
        }),
        tx.blockedEntity.findMany({
          where: { userId: { in: participantUserIds } },
          select: { contentId: true, personId: true, franchiseId: true },
        }),
        tx.coopRound.aggregate({
          where: { roomId: room.id },
          _max: { number: true },
        }),
      ]);

      // Conservative N7 BR age limits across all active participants + explicit filter
      const tightestMovieAge = computeTightestBrAge([
        filters.maxBrAge,
        ...participantSettings.map((s) => s.maxCertificationMovie),
      ]);
      const tightestSeriesAge = computeTightestBrAge([
        filters.maxBrAge,
        ...participantSettings.map((s) => s.maxCertificationSeries),
      ]);

      const blockedContentIds = [
        ...new Set(blocks.map((b) => b.contentId).filter((v): v is number => v !== null)),
      ];
      const blockedPersonIds = [
        ...new Set(blocks.map((b) => b.personId).filter((v): v is number => v !== null)),
      ];
      const blockedFranchiseIds = [
        ...new Set(blocks.map((b) => b.franchiseId).filter((v): v is number => v !== null)),
      ];

      const andClauses: Prisma.ContentWhereInput[] = [];
      if (filters.type === 'MOVIE') {
        andClauses.push({ type: 'MOVIE' });
        if (tightestMovieAge !== null) {
          andClauses.push({ effectiveBrAge: { not: null, lte: tightestMovieAge } });
        }
      } else if (filters.type === 'SERIES') {
        andClauses.push({ type: 'SERIES' });
        if (tightestSeriesAge !== null) {
          andClauses.push({ effectiveBrAge: { not: null, lte: tightestSeriesAge } });
        }
      } else {
        const movieBranch: Prisma.ContentWhereInput =
          tightestMovieAge !== null
            ? { type: 'MOVIE', effectiveBrAge: { not: null, lte: tightestMovieAge } }
            : { type: 'MOVIE' };
        const seriesBranch: Prisma.ContentWhereInput =
          tightestSeriesAge !== null
            ? { type: 'SERIES', effectiveBrAge: { not: null, lte: tightestSeriesAge } }
            : { type: 'SERIES' };
        andClauses.push({ OR: [movieBranch, seriesBranch] });
      }

      if (blockedContentIds.length > 0) {
        andClauses.push({ id: { notIn: blockedContentIds } });
      }
      if (blockedPersonIds.length > 0) {
        andClauses.push({ credits: { none: { personId: { in: blockedPersonIds } } } });
      }
      if (blockedFranchiseIds.length > 0) {
        andClauses.push({ franchises: { none: { franchiseId: { in: blockedFranchiseIds } } } });
      }
      if (filters.genreIds && filters.genreIds.length > 0) {
        andClauses.push({ genres: { some: { genreId: { in: filters.genreIds } } } });
      }
      if (filters.yearFrom !== undefined || filters.yearTo !== undefined) {
        andClauses.push({
          releaseYear: {
            ...(filters.yearFrom !== undefined ? { gte: filters.yearFrom } : {}),
            ...(filters.yearTo !== undefined ? { lte: filters.yearTo } : {}),
          },
        });
      }

      const candidates = await tx.content.findMany({
        where: andClauses.length > 0 ? { AND: andClauses } : {},
        select: { id: true },
        orderBy: [{ tmdbPopularity: 'desc' }, { id: 'asc' }],
        take: filters.limit ?? 30,
      });

      if (candidates.length === 0) {
        throw new BadRequestException(
          'Nenhum conteúdo disponível com os filtros e limites de classificação atuais.',
        );
      }

      const n = activeParticipants.length;
      const requiredVotes = computeRequiredVotes(n);
      const nextNumber = (maxRoundAgg._max.number ?? 0) + 1;

      const round = await tx.coopRound.create({
        data: {
          roomId: room.id,
          number: nextNumber,
          status: 'ACTIVE',
          participantCount: n,
          requiredVotes,
          targetMatches: dto.targetMatches,
          matchCount: 0,
          filters: filters as unknown as Prisma.InputJsonValue,
        },
      });

      await tx.coopRoundParticipant.createMany({
        data: activeParticipants.map((p) => ({
          roundId: round.id,
          participantId: p.id,
          roomId: room.id,
        })),
      });

      await tx.coopRoundContent.createMany({
        data: candidates.map((c, idx) => ({
          roundId: round.id,
          contentId: c.id,
          position: idx,
        })),
      });

      return {
        roomCode: room.code,
        roundId: round.id,
        number: round.number,
        participantCount: n,
        requiredVotes,
        targetMatches: round.targetMatches,
        contentCount: candidates.length,
      };
    });

    this.gateway.emitToRoom(createdRound.roomCode, 'round_started', createdRound);

    return this.getRoomDetail(userId, createdRound.roomCode);
  }

  async vote(
    userId: string,
    code: string,
    roundId: string,
    dto: VoteCoopRoundDto,
  ) {
    const now = new Date();
    const outcome = await this.prisma.$transaction(async (tx) => {
      const room = await this.lockRoomByCode(tx, code);
      const activeRound = await this.lockActiveRound(tx, room.id);

      if (room.status !== 'OPEN') {
        throw new ConflictException('Sala Coop já foi encerrada.');
      }
      if (!activeRound || activeRound.id !== roundId) {
        const target = await tx.coopRound.findFirst({
          where: { id: roundId, roomId: room.id },
          select: { status: true },
        });
        if (!target) {
          throw new NotFoundException('Rodada não encontrada.');
        }
        throw new ConflictException('Esta rodada já foi finalizada.');
      }

      const participant = await tx.coopParticipant.findFirst({
        where: { roomId: room.id, userId, leftAt: null, anonymizedAt: null },
        select: { id: true },
      });
      if (!participant) {
        throw new ForbiddenException('Você não é participante ativo desta sala.');
      }

      const frozen = await tx.coopRoundParticipant.findUnique({
        where: {
          roundId_participantId: { roundId: activeRound.id, participantId: participant.id },
        },
        select: { exitedAt: true },
      });
      if (!frozen || frozen.exitedAt !== null) {
        throw new ForbiddenException(
          'Você não está habilitado para votar nesta rodada em andamento.',
        );
      }

      const roundContent = await tx.coopRoundContent.findUnique({
        where: { roundId_contentId: { roundId: activeRound.id, contentId: dto.contentId } },
      });
      if (!roundContent) {
        throw new NotFoundException('Conteúdo não pertence a esta rodada.');
      }

      const existingVote = await tx.coopVote.findUnique({
        where: {
          roundId_participantId_contentId: {
            roundId: activeRound.id,
            participantId: participant.id,
            contentId: dto.contentId,
          },
        },
      });

      if (existingVote) {
        return {
          roomCode: room.code,
          roundId: activeRound.id,
          participantId: participant.id,
          alreadyVoted: true,
          vote: {
            roundId: existingVote.roundId,
            participantId: existingVote.participantId,
            contentId: existingVote.contentId,
            liked: existingVote.liked,
            votedAt: existingVote.votedAt.toISOString(),
          },
          likeCount: roundContent.likeCount,
          matchCreated: false,
          roundStatus: activeRound.status,
          endReason: activeRound.endReason,
          matchCount: activeRound.matchCount,
        };
      }

      const createdVote = await tx.coopVote.create({
        data: {
          roundId: activeRound.id,
          participantId: participant.id,
          contentId: dto.contentId,
          liked: dto.liked,
          votedAt: now,
        },
      });

      let updatedLikeCount = roundContent.likeCount;
      let matchCreated = false;
      let updatedMatchCount = activeRound.matchCount;

      if (dto.liked) {
        const incremented = await tx.coopRoundContent.update({
          where: {
            roundId_contentId: { roundId: activeRound.id, contentId: dto.contentId },
          },
          data: { likeCount: { increment: 1 } },
        });
        updatedLikeCount = incremented.likeCount;

        if (
          incremented.likeCount >= activeRound.requiredVotes &&
          incremented.matchedAt === null
        ) {
          const matchRes = await tx.coopRoundContent.updateMany({
            where: {
              roundId: activeRound.id,
              contentId: dto.contentId,
              matchedAt: null,
            },
            data: { matchedAt: now },
          });
          if (matchRes.count === 1) {
            matchCreated = true;
            const roundAfterMatch = await tx.coopRound.update({
              where: { id: activeRound.id },
              data: { matchCount: { increment: 1 } },
            });
            updatedMatchCount = roundAfterMatch.matchCount;
          }
        }
      }

      const endReason = await this.evaluateAndFinalizeActiveRound(
        tx,
        {
          id: activeRound.id,
          requiredVotes: activeRound.requiredVotes,
          targetMatches: activeRound.targetMatches,
          matchCount: updatedMatchCount,
        },
        room.status,
        now,
      );

      return {
        roomCode: room.code,
        roundId: activeRound.id,
        participantId: participant.id,
        alreadyVoted: false,
        vote: {
          roundId: createdVote.roundId,
          participantId: createdVote.participantId,
          contentId: createdVote.contentId,
          liked: createdVote.liked,
          votedAt: createdVote.votedAt.toISOString(),
        },
        likeCount: updatedLikeCount,
        matchCreated,
        roundStatus: endReason ? ('FINISHED' as const) : ('ACTIVE' as const),
        endReason,
        matchCount: updatedMatchCount,
      };
    });

    if (!outcome.alreadyVoted) {
      // RF155: Never leak individual votes, contentId, or likeCount during an active round
      this.gateway.emitToRoom(outcome.roomCode, 'vote_recorded', {
        roomCode: outcome.roomCode,
        roundId: outcome.roundId,
      });
      if (outcome.matchCreated) {
        this.gateway.emitToRoom(outcome.roomCode, 'match_found', {
          roomCode: outcome.roomCode,
          roundId: outcome.roundId,
          contentId: outcome.vote.contentId,
          matchCount: outcome.matchCount,
        });
      }
      if (outcome.endReason) {
        this.gateway.emitToRoom(outcome.roomCode, 'round_ended', {
          roomCode: outcome.roomCode,
          roundId: outcome.roundId,
          endReason: outcome.endReason,
          matchCount: outcome.matchCount,
        });
      }
    }

    return {
      vote: outcome.vote,
      alreadyVoted: outcome.alreadyVoted,
      matchCreated: outcome.matchCreated,
      roundStatus: outcome.roundStatus,
      endReason: outcome.endReason,
      matchCount: outcome.matchCount,
    };
  }

  async endRound(userId: string, code: string, roundId: string) {
    const now = new Date();
    const outcome = await this.prisma.$transaction(async (tx) => {
      const room = await this.lockRoomByCode(tx, code);
      const round = await this.lockRoundById(tx, room.id, roundId);

      if (room.ownerId !== userId) {
        throw new ForbiddenException('Apenas o dono da sala pode encerrar a rodada.');
      }

      if (round.status === 'FINISHED') {
        return {
          roomCode: room.code,
          roundId: round.id,
          endedNow: false,
          endReason: round.endReason,
          matchCount: round.matchCount,
        };
      }

      let endReason = await this.computeRoundEndReasonInTx(tx, round, room.status);
      if (endReason === null) {
        // Owner manually ended round while viable pairs remain; satisfy CoopRound_quorum_check safely
        const unvotedCount = await tx.coopRoundContent.count({
          where: { roundId: round.id, matchedAt: null },
        });
        endReason = unvotedCount === 0 ? 'CATALOG_EXHAUSTED' : 'QUORUM_UNREACHABLE';
      }

      await tx.coopRound.update({
        where: { id: round.id },
        data: {
          status: 'FINISHED',
          endReason,
          endedAt: now,
        },
      });

      return {
        roomCode: room.code,
        roundId: round.id,
        endedNow: true,
        endReason,
        matchCount: round.matchCount,
      };
    });

    if (outcome.endedNow) {
      this.gateway.emitToRoom(outcome.roomCode, 'round_ended', {
        roomCode: outcome.roomCode,
        roundId: outcome.roundId,
        endReason: outcome.endReason,
        matchCount: outcome.matchCount,
      });
    }

    return this.getRoomDetail(userId, outcome.roomCode);
  }

  async choose(
    userId: string,
    code: string,
    roundId: string,
    dto: ChooseCoopRoundDto,
  ) {
    const now = new Date();
    const outcome = await this.prisma.$transaction(async (tx) => {
      const room = await this.lockRoomByCode(tx, code);
      const round = await this.lockRoundById(tx, room.id, roundId);

      if (room.ownerId !== userId) {
        throw new ForbiddenException('Apenas o dono da sala pode registrar a escolha final.');
      }

      const matched = await tx.coopRoundContent.findMany({
        where: { roundId: round.id, matchedAt: { not: null } },
        orderBy: [{ matchedAt: 'asc' }, { position: 'asc' }],
        select: { contentId: true },
      });

      if (matched.length === 0) {
        throw new BadRequestException('Nenhum match disponível para escolha nesta rodada.');
      }

      let chosenContentId: number;
      if (dto.method === 'MANUAL') {
        const found = matched.find((m) => m.contentId === dto.contentId);
        if (!found) {
          throw new BadRequestException('O título escolhido não deu match nesta rodada.');
        }
        chosenContentId = found.contentId;
      } else {
        chosenContentId = matched[randomInt(matched.length)].contentId;
      }

      let transitionedToFinished = false;
      let finalEndReason = round.endReason;

      if (round.status === 'ACTIVE') {
        transitionedToFinished = true;
        finalEndReason =
          round.matchCount >= round.targetMatches
            ? 'TARGET_REACHED'
            : room.status === 'CLOSED'
              ? 'ROOM_CLOSED'
              : ((await this.computeRoundEndReasonInTx(tx, round, room.status)) ??
                'QUORUM_UNREACHABLE');
      }

      await tx.coopRound.update({
        where: { id: round.id },
        data: {
          ...(transitionedToFinished
            ? {
                status: 'FINISHED',
                endReason: finalEndReason,
                endedAt: now,
              }
            : {}),
          chosenContentId,
          chosenMethod: dto.method as CoopChoiceMethod,
          chosenAt: now,
        },
      });

      const roundParticipants = await tx.coopRoundParticipant.findMany({
        where: { roundId: round.id },
        include: {
          participant: { select: { userId: true, anonymizedAt: true } },
        },
      });

      const participantUserIds = [
        ...new Set(
          roundParticipants
            .map((rp) => (rp.participant.anonymizedAt ? null : rp.participant.userId))
            .filter((id): id is string => Boolean(id)),
        ),
      ];

      if (participantUserIds.length > 0) {
        await tx.activity.createMany({
          data: participantUserIds.map((uid) => ({
            userId: uid,
            type: 'COOP_CHOICE',
            contentId: chosenContentId,
            occurredAt: now,
            hasTime: true,
            metadata: {
              roomId: room.id,
              roomCode: room.code,
              roundId: round.id,
              roundNumber: round.number,
              method: dto.method,
            } as Prisma.InputJsonValue,
          })),
        });
      }

      return {
        roomCode: room.code,
        roundId: round.id,
        chosenContentId,
        chosenMethod: dto.method,
        chosenAt: now.toISOString(),
        transitionedToFinished,
        finalEndReason,
        matchCount: round.matchCount,
      };
    });

    if (outcome.transitionedToFinished) {
      this.gateway.emitToRoom(outcome.roomCode, 'round_ended', {
        roomCode: outcome.roomCode,
        roundId: outcome.roundId,
        endReason: outcome.finalEndReason,
        matchCount: outcome.matchCount,
      });
    }
    this.gateway.emitToRoom(outcome.roomCode, 'choice_made', {
      roomCode: outcome.roomCode,
      roundId: outcome.roundId,
      chosenContentId: outcome.chosenContentId,
      chosenMethod: outcome.chosenMethod,
      chosenAt: outcome.chosenAt,
    });

    return this.getRoomDetail(userId, outcome.roomCode);
  }
}
