import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  type CoopChoiceMethod,
  type CoopRoundEndReason,
  CoopVoteAction,
  Prisma,
} from '@claquet/database';
import { randomInt } from 'node:crypto';
import { loadContentCardMap } from '../../common/content-card-loader';
import { EXCLUDED_REALITY_VARIETY_WHERE } from '../../common/content-helpers';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { TmdbClient } from '../catalog/tmdb.client';
import { MailService } from '../mail/mail.service';
import {
  coopRoundFiltersSchema,
  type ChooseCoopRoundDto,
  type CoopRoundFilters,
  type CreateCoopRoomDto,
  type InviteCoopRoomDto,
  type JoinCoopRoomDto,
  type SkipCoopRoundDto,
  type StartCoopRoundDto,
  type VoteCoopRoundDto,
} from './coop.dto';
import { CoopGateway } from './coop.gateway';
import {
  computeRequiredVotes,
  computeTightestBrAge,
  evaluateRoundEndReason,
  generateRoomCode,
  orderDeckForParticipant,
} from './coop.rules';

export const COOP_AUTO_CLOSE_DELAY_MS = 10 * 60 * 1000;
const AUTO_CLOSE_SWEEP_INTERVAL_MS = 15_000;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface LockedCoopRoomRow {
  id: string;
  code: string;
  ownerId: string | null;
  status: 'OPEN' | 'CLOSED';
  inviteExpiresAt: Date | null;
  autoCloseAt: Date | null;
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
  chosenContentId: number | null;
}

interface AutoCloseEventOutcome {
  roomCode: string;
  closedAt: string;
  activeRoundId: string | null;
  activeRoundMatchCount: number;
  roundEndedReason: CoopRoundEndReason | null;
}

interface AutoCloseScheduledPayload {
  roomCode: string;
  roundId: string;
  autoCloseAt: string;
  delayMs: number;
}

type CandidateQueryClient = Pick<
  PrismaService,
  'userSettings' | 'blockedEntity' | 'content'
>;

@Injectable()
export class CoopService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CoopService.name);
  private autoCloseInterval: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: CoopGateway,
    private readonly tmdb: TmdbClient,
    private readonly catalogService: CatalogService,
    @Optional() @Inject(MailService) private readonly mailService?: MailService,
  ) {}

  onModuleInit(): void {
    if (this.autoCloseInterval) return;
    this.autoCloseInterval = setInterval(() => {
      void this.closeExpiredRooms().catch((err) => {
        this.logger.warn(
          `Falha ao executar sweeper de encerramento automático Coop: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      });
    }, AUTO_CLOSE_SWEEP_INTERVAL_MS);
    this.autoCloseInterval.unref?.();
  }

  onModuleDestroy(): void {
    if (this.autoCloseInterval) {
      clearInterval(this.autoCloseInterval);
      this.autoCloseInterval = null;
    }
  }

  private getAutoCloseDelayMs(): number {
    const raw = process.env.COOP_AUTO_CLOSE_DELAY_MS;
    if (raw !== undefined) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    }
    return COOP_AUTO_CLOSE_DELAY_MS;
  }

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
        "inviteExpiresAt",
        "autoCloseAt"
      FROM "CoopRoom"
      WHERE "code" = ${code}
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('Sala Coop não encontrada.');
    }
    return rows[0];
  }

  private async lockRoomByCodeOrIdOptional(
    tx: Prisma.TransactionClient,
    roomCodeOrId: string,
  ): Promise<LockedCoopRoomRow | null> {
    const normalized = roomCodeOrId.trim();
    if (!normalized) return null;

    const rows = UUID_REGEX.test(normalized)
      ? await tx.$queryRaw<LockedCoopRoomRow[]>`
          SELECT
            "id"::text AS "id",
            "code",
            "ownerId"::text AS "ownerId",
            "status"::text AS "status",
            "inviteExpiresAt",
            "autoCloseAt"
          FROM "CoopRoom"
          WHERE "id" = ${normalized}::uuid
          FOR UPDATE
        `
      : await tx.$queryRaw<LockedCoopRoomRow[]>`
          SELECT
            "id"::text AS "id",
            "code",
            "ownerId"::text AS "ownerId",
            "status"::text AS "status",
            "inviteExpiresAt",
            "autoCloseAt"
          FROM "CoopRoom"
          WHERE "code" = ${normalized.toUpperCase()}
          FOR UPDATE
        `;
    return rows[0] ?? null;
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
        "matchCount",
        "chosenContentId"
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
        "matchCount",
        "chosenContentId"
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

  private async scheduleAutoCloseIfTargetReached(
    tx: Prisma.TransactionClient,
    room: { id: string; code: string; status: 'OPEN' | 'CLOSED'; autoCloseAt: Date | null },
    roundId: string,
    endReason: CoopRoundEndReason | null,
    now: Date,
  ): Promise<AutoCloseScheduledPayload | null> {
    if (endReason !== 'TARGET_REACHED' || room.status !== 'OPEN') {
      return null;
    }
    const delayMs = this.getAutoCloseDelayMs();
    const autoCloseAt = room.autoCloseAt ?? new Date(now.getTime() + delayMs);
    if (room.autoCloseAt === null) {
      await tx.coopRoom.update({
        where: { id: room.id },
        data: { autoCloseAt },
      });
    }
    return {
      roomCode: room.code,
      roundId,
      autoCloseAt: autoCloseAt.toISOString(),
      delayMs,
    };
  }

  private async autoCloseRoomInTx(
    tx: Prisma.TransactionClient,
    room: LockedCoopRoomRow,
    activeRound: LockedCoopRoundRow | null,
    now: Date,
  ): Promise<AutoCloseEventOutcome> {
    await tx.coopRoom.update({
      where: { id: room.id },
      data: { status: 'CLOSED', closedAt: now },
    });

    let roundEndedReason: CoopRoundEndReason | null = null;
    if (activeRound) {
      roundEndedReason = await this.evaluateAndFinalizeActiveRound(
        tx,
        activeRound,
        'CLOSED',
        now,
      );
    }

    return {
      roomCode: room.code,
      closedAt: now.toISOString(),
      activeRoundId: activeRound?.id ?? null,
      activeRoundMatchCount: activeRound?.matchCount ?? 0,
      roundEndedReason,
    };
  }

  private emitAutoCloseOutcome(outcome: AutoCloseEventOutcome): void {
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
      reason: 'AUTO_CLOSE',
      closedAt: outcome.closedAt,
    });
    if (typeof this.gateway.evictRoom === 'function') {
      void this.gateway.evictRoom(outcome.roomCode);
    }
  }

  async closeRoomIfAutoCloseDue(roomCodeOrId: string, now = new Date()): Promise<boolean> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const room = await this.lockRoomByCodeOrIdOptional(tx, roomCodeOrId);
      if (!room) {
        return null;
      }
      const activeRound = await this.lockActiveRound(tx, room.id);
      if (room.status !== 'OPEN' || !room.autoCloseAt || room.autoCloseAt > now) {
        return null;
      }
      return this.autoCloseRoomInTx(tx, room, activeRound, now);
    });

    if (!outcome) {
      return false;
    }

    this.emitAutoCloseOutcome(outcome);
    return true;
  }

  async closeExpiredRooms(now = new Date(), scopedUserId?: string): Promise<number> {
    const dueRooms = await this.prisma.coopRoom.findMany({
      where: {
        status: 'OPEN',
        autoCloseAt: { lte: now },
        ...(scopedUserId
          ? {
              OR: [
                { ownerId: scopedUserId },
                { participants: { some: { userId: scopedUserId, leftAt: null, anonymizedAt: null } } },
              ],
            }
          : {}),
      },
      select: { id: true },
      take: 50,
    });

    let closedCount = 0;
    for (const room of dueRooms) {
      const closed = await this.closeRoomIfAutoCloseDue(room.id, now);
      if (closed) {
        closedCount += 1;
      }
    }
    return closedCount;
  }

  private async buildRoundCandidateContext(
    client: CandidateQueryClient,
    participantUserIds: string[],
    filters: CoopRoundFilters,
    excludedContentIds: number[] = [],
  ) {
    const [participantSettings, blocks] = await Promise.all([
      participantUserIds.length > 0
        ? client.userSettings.findMany({
            where: { userId: { in: participantUserIds } },
            select: { maxCertificationMovie: true, maxCertificationSeries: true },
          })
        : Promise.resolve([]),
      participantUserIds.length > 0
        ? client.blockedEntity.findMany({
            where: { userId: { in: participantUserIds } },
            select: { contentId: true, personId: true, franchiseId: true },
          })
        : Promise.resolve([]),
    ]);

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

    const allExcludedIds = [...new Set([...blockedContentIds, ...excludedContentIds])];
    const andClauses: Prisma.ContentWhereInput[] = [EXCLUDED_REALITY_VARIETY_WHERE];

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

    if (allExcludedIds.length > 0) {
      andClauses.push({ id: { notIn: allExcludedIds } });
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
    if (filters.excludeWatched && participantUserIds.length > 0) {
      andClauses.push({
        userContents: {
          none: {
            userId: { in: participantUserIds },
            isWatched: true,
          },
        },
      });
    }

    const where: Prisma.ContentWhereInput =
      andClauses.length > 0 ? { AND: andClauses } : {};

    return {
      where,
      tightestMovieAge,
      tightestSeriesAge,
      blockedContentIds,
      blockedPersonIds,
      blockedFranchiseIds,
    };
  }

  async listRooms(userId: string) {
    await this.closeExpiredRooms(new Date(), userId);
    const serverNow = new Date().toISOString();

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
      serverNow,
      items: rooms.map((r) => ({
        id: r.id,
        code: r.code,
        status: r.status,
        ownerId: r.ownerId,
        inviteExpiresAt: r.inviteExpiresAt ? r.inviteExpiresAt.toISOString() : null,
        autoCloseAt: r.autoCloseAt ? r.autoCloseAt.toISOString() : null,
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
    await this.closeRoomIfAutoCloseDue(dto.code, now);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { displayName: true },
    });

    const result = await this.prisma.$transaction(async (tx) => {
      const room = await this.lockRoomByCode(tx, dto.code);
      const activeRound = await this.lockActiveRound(tx, room.id);

      if (room.status === 'OPEN' && room.autoCloseAt && room.autoCloseAt <= now) {
        const autoClosedOutcome = await this.autoCloseRoomInTx(tx, room, activeRound, now);
        return { autoClosedOutcome, joined: null };
      }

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

      return {
        autoClosedOutcome: null,
        joined: { roomCode: room.code, participantId, alias: resolvedAlias },
      };
    });

    if (result.autoClosedOutcome) {
      this.emitAutoCloseOutcome(result.autoClosedOutcome);
      throw new ConflictException('Esta sala Coop já foi encerrada.');
    }

    const joined = result.joined!;
    this.gateway.emitToRoom(joined.roomCode, 'participant_joined', {
      roomCode: joined.roomCode,
      participantId: joined.participantId,
      userId,
      alias: joined.alias,
    });

    return this.getRoomDetail(userId, joined.roomCode);
  }

  async getRoomDetail(userId: string, code: string) {
    await this.closeRoomIfAutoCloseDue(code);
    const serverNow = new Date().toISOString();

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
      autoCloseAt: room.autoCloseAt ? room.autoCloseAt.toISOString() : null,
      serverNow,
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
    const now = new Date();
    await this.closeRoomIfAutoCloseDue(code, now);

    const outcome = await this.prisma.$transaction(async (tx) => {
      const room = await this.lockRoomByCode(tx, code);
      const activeRound = await this.lockActiveRound(tx, room.id);

      if (room.status === 'OPEN' && room.autoCloseAt && room.autoCloseAt <= now) {
        const autoClosedOutcome = await this.autoCloseRoomInTx(tx, room, activeRound, now);
        return { autoClosedOutcome, transferred: null };
      }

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

      return {
        autoClosedOutcome: null,
        transferred: { roomCode: room.code, newOwnerId: target.userId },
      };
    });

    if (outcome.autoClosedOutcome) {
      this.emitAutoCloseOutcome(outcome.autoClosedOutcome);
      throw new ConflictException('Sala Coop encerrada.');
    }

    const transferred = outcome.transferred!;
    this.gateway.emitToRoom(transferred.roomCode, 'owner_transferred', {
      roomCode: transferred.roomCode,
      newOwnerId: transferred.newOwnerId,
    });

    return this.getRoomDetail(userId, transferred.roomCode);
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

      const participants = await tx.coopParticipant.findMany({
        where: { roomId: room.id, userId: { not: null } },
        select: { userId: true },
      });

      return {
        roomCode: room.code,
        activeRoundId: activeRound?.id ?? null,
        activeRoundMatchCount: activeRound?.matchCount ?? 0,
        roundEndedReason,
        participantUserIds: participants
          .map((p) => p.userId)
          .filter((id): id is string => typeof id === 'string'),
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
    for (const participantUserId of outcome.participantUserIds) {
      await this.gateway.evictUserFromRoom(outcome.roomCode, participantUserId);
    }
    if (typeof this.gateway.evictRoom === 'function') {
      await this.gateway.evictRoom(outcome.roomCode);
    }

    return this.getRoomDetail(userId, outcome.roomCode);
  }

  async inviteByEmail(userId: string, code: string, dto: InviteCoopRoomDto) {
    await this.closeRoomIfAutoCloseDue(code);

    const room = await this.prisma.coopRoom.findUnique({
      where: { code },
      include: {
        participants: {
          where: { leftAt: null, anonymizedAt: null },
          select: { userId: true },
        },
      },
    });

    if (!room) {
      throw new NotFoundException('Sala Coop não encontrada.');
    }
    if (room.status !== 'OPEN') {
      throw new ConflictException('Esta sala Coop já foi encerrada.');
    }
    if (room.inviteExpiresAt && room.inviteExpiresAt <= new Date()) {
      throw new BadRequestException('O convite desta sala expirou.');
    }

    const isAllowed =
      room.ownerId === userId || room.participants.some((p) => p.userId === userId);
    if (!isAllowed) {
      throw new ForbiddenException(
        'Apenas o dono ou participantes ativos da sala podem enviar convites.',
      );
    }

    const inviter = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { displayName: true, username: true },
    });
    const inviterName = inviter?.displayName?.trim() || inviter?.username || 'Alguém no Claquet';
    const dayKey = new Date().toISOString().slice(0, 10);

    if (this.mailService) {
      try {
        await this.mailService.sendCoopInviteEmail({
          inviterName,
          recipientEmail: dto.email,
          roomCode: room.code,
          dedupeKey: `coop-invite:${room.id}:${dto.email}:${dayKey}`,
        });
      } catch (err) {
        this.logger.warn(
          `Falha ao enviar convite Coop para ${dto.email}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    return {
      ok: true,
      roomCode: room.code,
      recipientEmail: dto.email,
    };
  }

  async startRound(userId: string, code: string, dto: StartCoopRoundDto) {
    const now = new Date();
    await this.closeRoomIfAutoCloseDue(code, now);

    const filters = dto.filters ?? { type: 'ALL' as const, limit: 30 };

    const outcome = await this.prisma.$transaction(async (tx) => {
      const room = await this.lockRoomByCode(tx, code);
      const existingActive = await this.lockActiveRound(tx, room.id);

      if (room.status === 'OPEN' && room.autoCloseAt && room.autoCloseAt <= now) {
        const autoClosedOutcome = await this.autoCloseRoomInTx(tx, room, existingActive, now);
        return { autoClosedOutcome, createdRound: null };
      }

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

      const [candidateContext, maxRoundAgg] = await Promise.all([
        this.buildRoundCandidateContext(tx, participantUserIds, filters),
        tx.coopRound.aggregate({
          where: { roomId: room.id },
          _max: { number: true },
        }),
      ]);

      const candidates = await tx.content.findMany({
        where: candidateContext.where,
        select: { id: true },
        orderBy: [{ tmdbPopularity: 'desc' }, { id: 'asc' }],
        take: filters.limit ?? 30,
      });

      if (candidates.length === 0) {
        throw new BadRequestException(
          'Nenhum conteúdo disponível com os filtros e limites de classificação atuais.',
        );
      }

      if (room.autoCloseAt !== null) {
        await tx.coopRoom.update({
          where: { id: room.id },
          data: { autoCloseAt: null },
        });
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
        autoClosedOutcome: null,
        createdRound: {
          roomCode: room.code,
          roundId: round.id,
          number: round.number,
          participantCount: n,
          requiredVotes,
          targetMatches: round.targetMatches,
          contentCount: candidates.length,
        },
      };
    });

    if (outcome.autoClosedOutcome) {
      this.emitAutoCloseOutcome(outcome.autoClosedOutcome);
      throw new ConflictException('Sala Coop encerrada.');
    }

    const createdRound = outcome.createdRound!;
    this.gateway.emitToRoom(createdRound.roomCode, 'round_started', createdRound);

    return this.getRoomDetail(userId, createdRound.roomCode);
  }

  private parseRoundFilters(raw: Prisma.JsonValue | null): CoopRoundFilters {
    const parsed = coopRoundFiltersSchema.safeParse(raw ?? {});
    if (parsed.success) {
      return parsed.data;
    }
    return { type: 'ALL', limit: 30 };
  }

  private async validateActiveRoundVoterInTx(
    tx: Prisma.TransactionClient,
    code: string,
    roundId: string,
    userId: string,
    contentId: number,
    now: Date,
  ) {
    const room = await this.lockRoomByCode(tx, code);
    const activeRound = await this.lockActiveRound(tx, room.id);

    if (room.status === 'OPEN' && room.autoCloseAt && room.autoCloseAt <= now) {
      const autoClosedOutcome = await this.autoCloseRoomInTx(tx, room, activeRound, now);
      return { autoClosedOutcome, context: null };
    }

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
      where: { roundId_contentId: { roundId: activeRound.id, contentId } },
    });
    if (!roundContent) {
      throw new NotFoundException('Conteúdo não pertence a esta rodada.');
    }

    return {
      autoClosedOutcome: null,
      context: { room, activeRound, participant, roundContent },
    };
  }

  private async discoverAndSyncReplacementFromTmdb(params: {
    filters: CoopRoundFilters;
    existingPoolIds: number[];
    blockedContentIds: number[];
    candidateWhere: Prisma.ContentWhereInput;
  }): Promise<number | null> {
    if (!this.tmdb.isConfigured()) {
      return null;
    }

    const types: Array<'MOVIE' | 'SERIES'> =
      params.filters.type === 'ALL' ? ['MOVIE', 'SERIES'] : [params.filters.type];
    const existingPoolSet = new Set(params.existingPoolIds);
    const blockedContentSet = new Set(params.blockedContentIds);
    const basePage = Math.max(1, Math.floor(params.existingPoolIds.length / 20) + 1);
    const pagesToTry = [...new Set([basePage, basePage + 1, 1])];

    for (const type of types) {
      for (const page of pagesToTry) {
        const query: Record<string, string | number | undefined> = {
          sort_by: 'popularity.desc',
          include_adult: 'false',
          page,
        };
        if (params.filters.genreIds && params.filters.genreIds.length > 0) {
          query.with_genres = params.filters.genreIds.join('|');
        }
        if (params.filters.yearFrom !== undefined) {
          if (type === 'MOVIE') {
            query['primary_release_date.gte'] = `${params.filters.yearFrom}-01-01`;
          } else {
            query['first_air_date.gte'] = `${params.filters.yearFrom}-01-01`;
          }
        }
        if (params.filters.yearTo !== undefined) {
          if (type === 'MOVIE') {
            query['primary_release_date.lte'] = `${params.filters.yearTo}-12-31`;
          } else {
            query['first_air_date.lte'] = `${params.filters.yearTo}-12-31`;
          }
        }

        const discoverRes = await this.tmdb.discover(type, query);
        if (!discoverRes || !Array.isArray(discoverRes.results) || discoverRes.results.length === 0) {
          if (page === 1) break;
          continue;
        }

        const tmdbIds = discoverRes.results.map((r) => r.id);
        const existingLocals = await this.prisma.content.findMany({
          where: { type, tmdbId: { in: tmdbIds } },
          select: { id: true, tmdbId: true },
        });
        const localByTmdbId = new Map(existingLocals.map((l) => [l.tmdbId, l.id]));

        for (const item of discoverRes.results) {
          const existingLocalId = localByTmdbId.get(item.id);
          if (
            existingLocalId &&
            (existingPoolSet.has(existingLocalId) || blockedContentSet.has(existingLocalId))
          ) {
            continue;
          }

          try {
            const synced = await this.catalogService.syncFromTmdb(type, item.id, {
              skipEpisodes: true,
            });
            const syncedId = synced?.id;
            if (!syncedId || existingPoolSet.has(syncedId)) {
              continue;
            }
            const eligible = await this.prisma.content.findFirst({
              where: { AND: [{ id: syncedId }, params.candidateWhere] },
              select: { id: true },
            });
            if (eligible) {
              return eligible.id;
            }
          } catch {
            // Skip failed TMDB item and continue searching
          }
        }

        if (typeof discoverRes.total_pages === 'number' && page >= discoverRes.total_pages) {
          break;
        }
      }
    }

    return null;
  }

  async vote(
    userId: string,
    code: string,
    roundId: string,
    dto: VoteCoopRoundDto,
  ) {
    const now = new Date();
    await this.closeRoomIfAutoCloseDue(code, now);

    const outcome = await this.prisma.$transaction(async (tx) => {
      const validation = await this.validateActiveRoundVoterInTx(
        tx,
        code,
        roundId,
        userId,
        dto.contentId,
        now,
      );
      if (validation.autoClosedOutcome) {
        return { autoClosedOutcome: validation.autoClosedOutcome, result: null };
      }

      const { room, activeRound, participant, roundContent } = validation.context!;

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
          autoClosedOutcome: null,
          result: {
            roomCode: room.code,
            roundId: activeRound.id,
            participantId: participant.id,
            alreadyVoted: true,
            vote: {
              roundId: existingVote.roundId,
              participantId: existingVote.participantId,
              contentId: existingVote.contentId,
              liked: existingVote.liked,
              action: existingVote.action,
              votedAt: existingVote.votedAt.toISOString(),
            },
            likeCount: roundContent.likeCount,
            matchCreated: false,
            roundStatus: activeRound.status,
            endReason: activeRound.endReason,
            matchCount: activeRound.matchCount,
            autoCloseScheduled: null,
          },
        };
      }

      const createdVote = await tx.coopVote.create({
        data: {
          roundId: activeRound.id,
          participantId: participant.id,
          contentId: dto.contentId,
          liked: dto.liked,
          action: dto.liked ? CoopVoteAction.LIKE : CoopVoteAction.DISLIKE,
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

      const autoCloseScheduled = await this.scheduleAutoCloseIfTargetReached(
        tx,
        room,
        activeRound.id,
        endReason,
        now,
      );

      return {
        autoClosedOutcome: null,
        result: {
          roomCode: room.code,
          roundId: activeRound.id,
          participantId: participant.id,
          alreadyVoted: false,
          vote: {
            roundId: createdVote.roundId,
            participantId: createdVote.participantId,
            contentId: createdVote.contentId,
            liked: createdVote.liked,
            action: createdVote.action,
            votedAt: createdVote.votedAt.toISOString(),
          },
          likeCount: updatedLikeCount,
          matchCreated,
          roundStatus: endReason ? ('FINISHED' as const) : ('ACTIVE' as const),
          endReason,
          matchCount: updatedMatchCount,
          autoCloseScheduled,
        },
      };
    });

    if (outcome.autoClosedOutcome) {
      this.emitAutoCloseOutcome(outcome.autoClosedOutcome);
      throw new ConflictException('Sala Coop já foi encerrada.');
    }

    const res = outcome.result!;
    if (!res.alreadyVoted) {
      // RF155: Never leak individual votes, contentId, or likeCount during an active round
      this.gateway.emitToRoom(res.roomCode, 'vote_recorded', {
        roomCode: res.roomCode,
        roundId: res.roundId,
      });
      if (res.matchCreated) {
        this.gateway.emitToRoom(res.roomCode, 'match_found', {
          roomCode: res.roomCode,
          roundId: res.roundId,
          contentId: res.vote.contentId,
          matchCount: res.matchCount,
        });
      }
      if (res.endReason) {
        this.gateway.emitToRoom(res.roomCode, 'round_ended', {
          roomCode: res.roomCode,
          roundId: res.roundId,
          endReason: res.endReason,
          matchCount: res.matchCount,
        });
      }
      if (res.autoCloseScheduled) {
        this.gateway.emitToRoom(
          res.roomCode,
          'room_auto_close_scheduled',
          res.autoCloseScheduled,
        );
      }
    }

    return {
      vote: res.vote,
      alreadyVoted: res.alreadyVoted,
      matchCreated: res.matchCreated,
      roundStatus: res.roundStatus,
      endReason: res.endReason,
      matchCount: res.matchCount,
    };
  }

  async skip(
    userId: string,
    code: string,
    roundId: string,
    dto: SkipCoopRoundDto,
  ) {
    const now = new Date();
    await this.closeRoomIfAutoCloseDue(code, now);

    // Phase 1: Short TX (CoopRoom -> CoopRound FOR UPDATE) checking state & local catalog candidate
    const phase1 = await this.prisma.$transaction(async (tx) => {
      const validation = await this.validateActiveRoundVoterInTx(
        tx,
        code,
        roundId,
        userId,
        dto.contentId,
        now,
      );
      if (validation.autoClosedOutcome) {
        return { kind: 'auto_closed' as const, autoClosedOutcome: validation.autoClosedOutcome };
      }

      const { room, activeRound, participant } = validation.context!;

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
          kind: 'committed' as const,
          roomCode: room.code,
          roundId: activeRound.id,
          alreadyVoted: true,
          vote: {
            roundId: existingVote.roundId,
            participantId: existingVote.participantId,
            contentId: existingVote.contentId,
            liked: existingVote.liked,
            action: existingVote.action,
            votedAt: existingVote.votedAt.toISOString(),
          },
          replacement: null as { contentId: number; position: number } | null,
          roundStatus: activeRound.status,
          endReason: activeRound.endReason,
          matchCount: activeRound.matchCount,
          autoCloseScheduled: null as AutoCloseScheduledPayload | null,
        };
      }

      const [activeRoundParticipants, existingPool, roundMeta] = await Promise.all([
        tx.coopRoundParticipant.findMany({
          where: {
            roundId: activeRound.id,
            exitedAt: null,
            participant: { leftAt: null, anonymizedAt: null },
          },
          include: { participant: { select: { userId: true } } },
        }),
        tx.coopRoundContent.findMany({
          where: { roundId: activeRound.id },
          select: { contentId: true, position: true },
        }),
        tx.coopRound.findUnique({
          where: { id: activeRound.id },
          select: { filters: true },
        }),
      ]);

      const participantUserIds = [
        ...new Set(
          activeRoundParticipants
            .map((rp) => rp.participant.userId)
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      const existingPoolIds = existingPool.map((p) => p.contentId);
      const maxPosition = existingPool.reduce((max, p) => Math.max(max, p.position), -1);
      const filters = this.parseRoundFilters(roundMeta?.filters ?? null);

      const candidateContext = await this.buildRoundCandidateContext(
        tx,
        participantUserIds,
        filters,
        existingPoolIds,
      );

      const localCandidate = await tx.content.findFirst({
        where: candidateContext.where,
        select: { id: true },
        orderBy: [{ tmdbPopularity: 'desc' }, { id: 'asc' }],
      });

      if (!localCandidate) {
        return {
          kind: 'needs_tmdb' as const,
          filters,
          existingPoolIds,
          blockedContentIds: candidateContext.blockedContentIds,
          candidateWhere: candidateContext.where,
        };
      }

      const createdVote = await tx.coopVote.create({
        data: {
          roundId: activeRound.id,
          participantId: participant.id,
          contentId: dto.contentId,
          liked: false,
          action: CoopVoteAction.SKIP,
          votedAt: now,
        },
      });

      const replacementPosition = maxPosition + 1;
      await tx.coopRoundContent.create({
        data: {
          roundId: activeRound.id,
          contentId: localCandidate.id,
          position: replacementPosition,
          addedBySkip: true,
        },
      });

      const endReason = await this.evaluateAndFinalizeActiveRound(
        tx,
        {
          id: activeRound.id,
          requiredVotes: activeRound.requiredVotes,
          targetMatches: activeRound.targetMatches,
          matchCount: activeRound.matchCount,
        },
        room.status,
        now,
      );

      const autoCloseScheduled = await this.scheduleAutoCloseIfTargetReached(
        tx,
        room,
        activeRound.id,
        endReason,
        now,
      );

      return {
        kind: 'committed' as const,
        roomCode: room.code,
        roundId: activeRound.id,
        alreadyVoted: false,
        vote: {
          roundId: createdVote.roundId,
          participantId: createdVote.participantId,
          contentId: createdVote.contentId,
          liked: createdVote.liked,
          action: createdVote.action,
          votedAt: createdVote.votedAt.toISOString(),
        },
        replacement: { contentId: localCandidate.id, position: replacementPosition },
        roundStatus: endReason ? ('FINISHED' as const) : ('ACTIVE' as const),
        endReason,
        matchCount: activeRound.matchCount,
        autoCloseScheduled,
      };
    });

    if (phase1.kind === 'auto_closed') {
      this.emitAutoCloseOutcome(phase1.autoClosedOutcome);
      throw new ConflictException('Sala Coop já foi encerrada.');
    }

    let finalOutcome = phase1.kind === 'committed' ? phase1 : null;

    if (phase1.kind === 'needs_tmdb') {
      // Phase 2: External TMDB discovery & sync WITHOUT holding any DB locks
      const tmdbCandidateId = await this.discoverAndSyncReplacementFromTmdb({
        filters: phase1.filters,
        existingPoolIds: phase1.existingPoolIds,
        blockedContentIds: phase1.blockedContentIds,
        candidateWhere: phase1.candidateWhere,
      });

      // Phase 3: Re-lock (CoopRoom -> CoopRound FOR UPDATE), revalidate & commit atomically
      const phase3Now = new Date();
      const phase3 = await this.prisma.$transaction(async (tx) => {
        const validation = await this.validateActiveRoundVoterInTx(
          tx,
          code,
          roundId,
          userId,
          dto.contentId,
          phase3Now,
        );
        if (validation.autoClosedOutcome) {
          return {
            kind: 'auto_closed' as const,
            autoClosedOutcome: validation.autoClosedOutcome,
          };
        }

        const { room, activeRound, participant } = validation.context!;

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
            kind: 'committed' as const,
            roomCode: room.code,
            roundId: activeRound.id,
            alreadyVoted: true,
            vote: {
              roundId: existingVote.roundId,
              participantId: existingVote.participantId,
              contentId: existingVote.contentId,
              liked: existingVote.liked,
              action: existingVote.action,
              votedAt: existingVote.votedAt.toISOString(),
            },
            replacement: null as { contentId: number; position: number } | null,
            roundStatus: activeRound.status,
            endReason: activeRound.endReason,
            matchCount: activeRound.matchCount,
            autoCloseScheduled: null as AutoCloseScheduledPayload | null,
          };
        }

        const [activeRoundParticipants, existingPool, roundMeta] = await Promise.all([
          tx.coopRoundParticipant.findMany({
            where: {
              roundId: activeRound.id,
              exitedAt: null,
              participant: { leftAt: null, anonymizedAt: null },
            },
            include: { participant: { select: { userId: true } } },
          }),
          tx.coopRoundContent.findMany({
            where: { roundId: activeRound.id },
            select: { contentId: true, position: true },
          }),
          tx.coopRound.findUnique({
            where: { id: activeRound.id },
            select: { filters: true },
          }),
        ]);

        const participantUserIds = [
          ...new Set(
            activeRoundParticipants
              .map((rp) => rp.participant.userId)
              .filter((id): id is string => Boolean(id)),
          ),
        ];
        const existingPoolIds = existingPool.map((p) => p.contentId);
        const existingPoolSet = new Set(existingPoolIds);
        const maxPosition = existingPool.reduce((max, p) => Math.max(max, p.position), -1);
        const filters = this.parseRoundFilters(roundMeta?.filters ?? null);

        const candidateContext = await this.buildRoundCandidateContext(
          tx,
          participantUserIds,
          filters,
          existingPoolIds,
        );

        let replacementId: number | null = null;
        if (tmdbCandidateId !== null && !existingPoolSet.has(tmdbCandidateId)) {
          const verified = await tx.content.findFirst({
            where: { AND: [{ id: tmdbCandidateId }, candidateContext.where] },
            select: { id: true },
          });
          if (verified) {
            replacementId = verified.id;
          }
        }
        if (replacementId === null) {
          const localFallback = await tx.content.findFirst({
            where: candidateContext.where,
            select: { id: true },
            orderBy: [{ tmdbPopularity: 'desc' }, { id: 'asc' }],
          });
          if (localFallback && !existingPoolSet.has(localFallback.id)) {
            replacementId = localFallback.id;
          }
        }

        const createdVote = await tx.coopVote.create({
          data: {
            roundId: activeRound.id,
            participantId: participant.id,
            contentId: dto.contentId,
            liked: false,
            action: CoopVoteAction.SKIP,
            votedAt: phase3Now,
          },
        });

        let replacement: { contentId: number; position: number } | null = null;
        if (replacementId !== null) {
          const replacementPosition = maxPosition + 1;
          await tx.coopRoundContent.create({
            data: {
              roundId: activeRound.id,
              contentId: replacementId,
              position: replacementPosition,
              addedBySkip: true,
            },
          });
          replacement = { contentId: replacementId, position: replacementPosition };
        }

        const endReason = await this.evaluateAndFinalizeActiveRound(
          tx,
          {
            id: activeRound.id,
            requiredVotes: activeRound.requiredVotes,
            targetMatches: activeRound.targetMatches,
            matchCount: activeRound.matchCount,
          },
          room.status,
          phase3Now,
        );

        const autoCloseScheduled = await this.scheduleAutoCloseIfTargetReached(
          tx,
          room,
          activeRound.id,
          endReason,
          phase3Now,
        );

        return {
          kind: 'committed' as const,
          roomCode: room.code,
          roundId: activeRound.id,
          alreadyVoted: false,
          vote: {
            roundId: createdVote.roundId,
            participantId: createdVote.participantId,
            contentId: createdVote.contentId,
            liked: createdVote.liked,
            action: createdVote.action,
            votedAt: createdVote.votedAt.toISOString(),
          },
          replacement,
          roundStatus: endReason ? ('FINISHED' as const) : ('ACTIVE' as const),
          endReason,
          matchCount: activeRound.matchCount,
          autoCloseScheduled,
        };
      });

      if (phase3.kind === 'auto_closed') {
        this.emitAutoCloseOutcome(phase3.autoClosedOutcome);
        throw new ConflictException('Sala Coop já foi encerrada.');
      }
      finalOutcome = phase3;
    }

    const committed = finalOutcome!;
    if (!committed.alreadyVoted) {
      // RF155: Never reveal who skipped or which title was skipped
      this.gateway.emitToRoom(committed.roomCode, 'vote_recorded', {
        roomCode: committed.roomCode,
        roundId: committed.roundId,
      });
      if (committed.replacement) {
        this.gateway.emitToRoom(committed.roomCode, 'pool_candidate_added', {
          roomCode: committed.roomCode,
          roundId: committed.roundId,
          contentId: committed.replacement.contentId,
          position: committed.replacement.position,
        });
      }
      if (committed.endReason) {
        this.gateway.emitToRoom(committed.roomCode, 'round_ended', {
          roomCode: committed.roomCode,
          roundId: committed.roundId,
          endReason: committed.endReason,
          matchCount: committed.matchCount,
        });
      }
      if (committed.autoCloseScheduled) {
        this.gateway.emitToRoom(
          committed.roomCode,
          'room_auto_close_scheduled',
          committed.autoCloseScheduled,
        );
      }
    }

    let replacementDto: {
      contentId: number;
      position: number;
      matchedAt: null;
      content: unknown;
    } | null = null;
    if (committed.replacement) {
      const settings = await this.prisma.userSettings.findUnique({
        where: { userId },
        select: { languageContent: true },
      });
      const lang = settings?.languageContent ?? 'pt-BR';
      const cardMap = await loadContentCardMap(
        this.prisma,
        [committed.replacement.contentId],
        userId,
        lang,
      );
      replacementDto = {
        contentId: committed.replacement.contentId,
        position: committed.replacement.position,
        matchedAt: null,
        content: cardMap.get(committed.replacement.contentId) ?? null,
      };
    }

    return {
      vote: committed.vote,
      alreadyVoted: committed.alreadyVoted,
      replacement: replacementDto,
      matchCreated: false,
      roundStatus: committed.roundStatus,
      endReason: committed.endReason,
      matchCount: committed.matchCount,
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
          autoCloseScheduled: null as AutoCloseScheduledPayload | null,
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

      const autoCloseScheduled = await this.scheduleAutoCloseIfTargetReached(
        tx,
        room,
        round.id,
        endReason,
        now,
      );

      return {
        roomCode: room.code,
        roundId: round.id,
        endedNow: true,
        endReason,
        matchCount: round.matchCount,
        autoCloseScheduled,
      };
    });

    if (outcome.endedNow) {
      this.gateway.emitToRoom(outcome.roomCode, 'round_ended', {
        roomCode: outcome.roomCode,
        roundId: outcome.roundId,
        endReason: outcome.endReason,
        matchCount: outcome.matchCount,
      });
      if (outcome.autoCloseScheduled) {
        this.gateway.emitToRoom(
          outcome.roomCode,
          'room_auto_close_scheduled',
          outcome.autoCloseScheduled,
        );
      }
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
    await this.closeRoomIfAutoCloseDue(code, now);

    const outcome = await this.prisma.$transaction(async (tx) => {
      const room = await this.lockRoomByCode(tx, code);
      const round = await this.lockRoundById(tx, room.id, roundId);

      if (room.status === 'OPEN' && room.autoCloseAt && room.autoCloseAt <= now) {
        const activeRound = round.status === 'ACTIVE' ? round : await this.lockActiveRound(tx, room.id);
        const autoClosedOutcome = await this.autoCloseRoomInTx(tx, room, activeRound, now);
        return { autoClosedOutcome, chosen: null };
      }

      if (room.status !== 'OPEN') {
        throw new ConflictException('Sala Coop encerrada.');
      }

      if (room.ownerId !== userId) {
        throw new ForbiddenException('Apenas o dono da sala pode registrar a escolha final.');
      }

      if (round.chosenContentId !== null) {
        return { autoClosedOutcome: null, chosen: null, alreadyChosenRoomCode: room.code };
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

      const autoCloseScheduled = transitionedToFinished
        ? await this.scheduleAutoCloseIfTargetReached(
            tx,
            room,
            round.id,
            finalEndReason,
            now,
          )
        : null;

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
        autoClosedOutcome: null,
        chosen: {
          roomCode: room.code,
          roundId: round.id,
          chosenContentId,
          chosenMethod: dto.method,
          chosenAt: now.toISOString(),
          transitionedToFinished,
          finalEndReason,
          matchCount: round.matchCount,
          autoCloseScheduled,
        },
      };
    });

    if (outcome.autoClosedOutcome) {
      this.emitAutoCloseOutcome(outcome.autoClosedOutcome);
      throw new ConflictException('Sala Coop encerrada.');
    }

    if ('alreadyChosenRoomCode' in outcome && outcome.alreadyChosenRoomCode) {
      return this.getRoomDetail(userId, outcome.alreadyChosenRoomCode);
    }

    const chosen = outcome.chosen!;
    if (chosen.transitionedToFinished) {
      this.gateway.emitToRoom(chosen.roomCode, 'round_ended', {
        roomCode: chosen.roomCode,
        roundId: chosen.roundId,
        endReason: chosen.finalEndReason,
        matchCount: chosen.matchCount,
      });
      if (chosen.autoCloseScheduled) {
        this.gateway.emitToRoom(
          chosen.roomCode,
          'room_auto_close_scheduled',
          chosen.autoCloseScheduled,
        );
      }
    }
    this.gateway.emitToRoom(chosen.roomCode, 'choice_made', {
      roomCode: chosen.roomCode,
      roundId: chosen.roundId,
      chosenContentId: chosen.chosenContentId,
      chosenMethod: chosen.chosenMethod,
      chosenAt: chosen.chosenAt,
    });

    return this.getRoomDetail(userId, chosen.roomCode);
  }
}
