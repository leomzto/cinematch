import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import helmet from 'helmet';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { TmdbClient } from '../src/modules/catalog/tmdb.client';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Milestone 4 Backend (e2e - PostgreSQL 16 real)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const runSuffix = `${Date.now()}`;
  const emailA = `m4-e2e-a-${runSuffix}@cinematch.local`;
  const emailB = `m4-e2e-b-${runSuffix}@cinematch.local`;
  const emailC = `m4-e2e-c-${runSuffix}@cinematch.local`;
  const password = 'SenhaForteM4!123';

  const TEST_TMDB_IDS = [9910001, 9910002, 9910003, 9910004];
  const TEST_GENRE_ID = 999101;

  let tokenA: string;
  let tokenB: string;
  let tokenC: string;
  let userAId: string;

  let contentIds: number[] = [];
  let upcomingContentId: number;
  const createdFiles = new Set<string>();

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());

  async function cleanupTestData() {
    const users = await prisma.user.findMany({
      where: {
        OR: [
          { email: { in: [emailA, emailB, emailC] } },
          { email: { startsWith: 'm4-e2e-x-' } },
        ],
      },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    if (userIds.length > 0) {
      await prisma.coopRoom.deleteMany({ where: { ownerId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    const contents = await prisma.content.findMany({
      where: { tmdbId: { in: TEST_TMDB_IDS } },
      select: { id: true },
    });
    const ids = contents.map((c) => c.id);
    if (ids.length > 0) {
      await prisma.coopRoundContent.deleteMany({ where: { contentId: { in: ids } } });
      await prisma.activity.deleteMany({ where: { contentId: { in: ids } } });
      await prisma.notification.deleteMany({ where: { contentId: { in: ids } } });
      await prisma.userReleaseAlert.deleteMany({ where: { contentId: { in: ids } } });
      await prisma.userContent.deleteMany({ where: { contentId: { in: ids } } });
      await prisma.content.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.genre.deleteMany({ where: { id: TEST_GENRE_ID } });
  }

  async function registerUser(email: string, name: string) {
    const handle = email
      .split('@')[0]
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .toLowerCase()
      .slice(0, 24);
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email, username: handle, password, displayName: name })
      .expect(201);
    return { token: res.body.accessToken as string, id: res.body.user.id as string };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.use(helmet());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
    jest.spyOn(app.get(TmdbClient), 'isConfigured').mockReturnValue(false);

    await cleanupTestData();

    const a = await registerUser(emailA, 'User A M4');
    const b = await registerUser(emailB, 'User B M4');
    const c = await registerUser(emailC, 'User C M4');
    tokenA = a.token;
    tokenB = b.token;
    tokenC = c.token;
    userAId = a.id;

    await prisma.genre.create({ data: { id: TEST_GENRE_ID, name: 'Genero M4' } });

    const thisYear = new Date().getUTCFullYear();
    const created: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const content = await prisma.content.create({
        data: {
          type: 'MOVIE',
          tmdbId: TEST_TMDB_IDS[i],
          originalTitle: `Filme M4 ${i + 1}`,
          releaseYear: 2020,
          releaseDate: new Date('2020-05-01T00:00:00.000Z'),
          status: 'RELEASED',
          runtimeMinutes: 100 + i * 10,
          posterPath: `/m4-${i}.jpg`,
          tmdbRating: 7.5,
          tmdbVoteCount: 500,
          tmdbPopularity: 100 - i,
          effectiveBrAge: 12,
          originCountries: ['US'],
          genres: { create: { genreId: TEST_GENRE_ID } },
        },
      });
      created.push(content.id);
    }
    contentIds = created;

    const upcoming = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: TEST_TMDB_IDS[3],
        originalTitle: 'Filme M4 Futuro',
        releaseYear: thisYear + 1,
        releaseDate: new Date(`${thisYear + 1}-06-01T00:00:00.000Z`),
        status: 'POST_PRODUCTION',
        effectiveBrAge: 12,
      },
    });
    upcomingContentId = upcoming.id;

    // User A watched history for the current year (stats / retrospective)
    const now = new Date();
    for (let i = 0; i < 2; i += 1) {
      await prisma.userContent.create({
        data: {
          userId: userAId,
          contentId: contentIds[i],
          isWatched: true,
          watchedAddedAt: now,
          rating: 4 + (i % 2),
          ratedAt: now,
        },
      });
      await prisma.watchSession.create({
        data: {
          userId: userAId,
          contentId: contentIds[i],
          status: 'FINISHED',
          watchedAt: now,
          rating: 5,
        },
      });
    }
  }, 60000);

  afterAll(async () => {
    for (const file of createdFiles) {
      await fs.unlink(file).catch(() => undefined);
    }
    await cleanupTestData();
    await app.close();
  });

  describe('Module 9 — Stats, Retrospective & Exports', () => {
    const year = new Date().getUTCFullYear();
    let shareToken: string;

    it('returns real aggregated stats honoring N2/N5 and requires auth', async () => {
      await http().get('/api/v1/stats/overview').expect(401);

      const res = await http()
        .get(`/api/v1/stats/overview?year=${year}`)
        .set(auth(tokenA))
        .expect(200);

      expect(res.body.totals.watchedMovies).toBeGreaterThanOrEqual(2);
      expect(res.body.ratings.ratedCount).toBeGreaterThanOrEqual(2);
      expect(Array.isArray(res.body.ratings.distribution)).toBe(true);
      expect(Array.isArray(res.body.monthlyActivity)).toBe(true);
      expect(res.body.availableYears).toContain(year);
    });

    it('generates a real PNG and PDF retrospective and serves them to the owner only', async () => {
      const gen = await http()
        .post(`/api/v1/retrospective/${year}/generate`)
        .set(auth(tokenA))
        .expect(200);
      expect(gen.body.status).toBe('DONE');
      expect(gen.body.imageUrl).toContain(`/retrospective/${year}/image`);

      const png = await http()
        .get(`/api/v1/retrospective/${year}/image`)
        .set(auth(tokenA))
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(png.headers['content-type']).toContain('image/png');
      expect((png.body as Buffer).subarray(0, 4).toString('hex')).toBe('89504e47');

      const pdf = await http()
        .get(`/api/v1/retrospective/${year}/pdf`)
        .set(auth(tokenA))
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      expect((pdf.body as Buffer).subarray(0, 5).toString('latin1')).toBe('%PDF-');

      // Other user has nothing generated for that year
      await http().get(`/api/v1/retrospective/${year}/image`).set(auth(tokenB)).expect(404);
    });

    it('shares a retrospective publicly without leaking private data (RF135) and revokes it', async () => {
      const share = await http()
        .post(`/api/v1/retrospective/${year}/share`)
        .set(auth(tokenA))
        .expect(200);
      shareToken = share.body.shareToken;
      expect(shareToken).toBeTruthy();

      const pub = await http().get(`/api/v1/retrospective/shared/${shareToken}`).expect(200);
      const serialized = JSON.stringify(pub.body);
      expect(pub.body.year).toBe(year);
      expect(serialized).not.toContain(emailA);
      expect(serialized).not.toContain('passwordHash');

      await http()
        .delete(`/api/v1/retrospective/${year}/share`)
        .set(auth(tokenA))
        .expect(200);
      await http().get(`/api/v1/retrospective/shared/${shareToken}`).expect(404);
    });

    it('creates CSV/JSON/PDF/PNG exports, neutralizes CSV formulas and enforces ownership', async () => {
      await prisma.userContent.update({
        where: { userId_contentId: { userId: userAId, contentId: contentIds[0] } },
        data: { note: '=HYPERLINK("http://evil","x")' },
      });

      const csv = await http()
        .post('/api/v1/exports')
        .set(auth(tokenA))
        .send({ kind: 'MY_LIST', format: 'CSV' })
        .expect(201);
      expect(csv.body.status).toBe('DONE');

      const csvDownload = await http()
        .get(`/api/v1/exports/${csv.body.id}/download`)
        .set(auth(tokenA))
        .expect(200);
      expect(csvDownload.headers['content-disposition']).toContain('attachment');
      expect(csvDownload.text).not.toMatch(/(^|,)=HYPERLINK/);

      const json = await http()
        .post('/api/v1/exports')
        .set(auth(tokenA))
        .send({ kind: 'FULL_ACCOUNT', format: 'JSON' })
        .expect(201);
      const jsonDownload = await http()
        .get(`/api/v1/exports/${json.body.id}/download`)
        .set(auth(tokenA))
        .expect(200);
      expect(() => JSON.parse(jsonDownload.text)).not.toThrow();
      expect(jsonDownload.text).not.toContain('passwordHash');

      await http()
        .post('/api/v1/exports')
        .set(auth(tokenA))
        .send({ kind: 'MY_LIST', format: 'PNG' })
        .expect(400);

      const png = await http()
        .post('/api/v1/exports')
        .set(auth(tokenA))
        .send({ kind: 'RETROSPECTIVE', format: 'PNG', year })
        .expect(201);
      expect(png.body.format).toBe('PNG');

      await http().get(`/api/v1/exports/${csv.body.id}/download`).set(auth(tokenB)).expect(404);

      const list = await http().get('/api/v1/exports').set(auth(tokenA)).expect(200);
      expect(list.body.items.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('Module 11 — Notifications & Release Alerts (N6/S2)', () => {
    it('toggles release alerts and evaluates idempotently once released', async () => {
      await http()
        .post(`/api/v1/notifications/release-alerts/${upcomingContentId}`)
        .set(auth(tokenA))
        .expect(200)
        .expect((res) => expect(res.body.active).toBe(true));

      const list = await http().get('/api/v1/notifications/release-alerts').set(auth(tokenA)).expect(200);
      expect(list.body.items.map((i: { contentId: number }) => i.contentId)).toContain(upcomingContentId);

      // Not released yet -> nothing created
      const first = await http().post('/api/v1/notifications/evaluate').set(auth(tokenA)).expect(200);
      expect(first.body.createdCount).toBe(0);

      // Release it (past date) and re-evaluate — N6: independent of global category toggle
      await prisma.content.update({
        where: { id: upcomingContentId },
        data: { status: 'RELEASED', releaseDate: new Date('2020-01-01T00:00:00.000Z') },
      });
      const second = await http().post('/api/v1/notifications/evaluate').set(auth(tokenA)).expect(200);
      expect(second.body.createdCount).toBe(1);

      const third = await http().post('/api/v1/notifications/evaluate').set(auth(tokenA)).expect(200);
      expect(third.body.createdCount).toBe(0);

      const inbox = await http().get('/api/v1/notifications').set(auth(tokenA)).expect(200);
      expect(inbox.body.unreadCount).toBeGreaterThanOrEqual(1);
      const notificationId = inbox.body.items[0].id as string;

      const count = await http().get('/api/v1/notifications/unread-count').set(auth(tokenA)).expect(200);
      expect(count.body.unreadCount).toBe(inbox.body.unreadCount);

      // IDOR: other user cannot read/delete it
      await http().patch(`/api/v1/notifications/${notificationId}/read`).set(auth(tokenB)).expect(404);
      await http().delete(`/api/v1/notifications/${notificationId}`).set(auth(tokenB)).expect(404);

      await http().patch(`/api/v1/notifications/${notificationId}/read`).set(auth(tokenA)).expect(200);
      await http().post('/api/v1/notifications/read-all').set(auth(tokenA)).expect(200);
      const after = await http().get('/api/v1/notifications/unread-count').set(auth(tokenA)).expect(200);
      expect(after.body.unreadCount).toBe(0);

      await http().delete(`/api/v1/notifications/${notificationId}`).set(auth(tokenA)).expect(200);
      await http()
        .delete(`/api/v1/notifications/release-alerts/${upcomingContentId}`)
        .set(auth(tokenA))
        .expect(200)
        .expect((res) => expect(res.body.active).toBe(false));
    });
  });

  describe('Module 10 — Modo Coop (Rev 6.2)', () => {
    let code: string;
    let roomId: string;
    let roundId: string;
    let participantBId: string;
    let participantCId: string;

    it('creates a room, joins participants and starts a round with frozen quorum', async () => {
      const created = await http().post('/api/v1/coop/rooms').set(auth(tokenA)).send({}).expect(201);
      code = created.body.code;
      roomId = created.body.id;
      expect(code).toMatch(/^[A-Z0-9]{4,16}$/);

      // Cannot start a round with a single participant
      await http()
        .post(`/api/v1/coop/rooms/${code}/rounds`)
        .set(auth(tokenA))
        .send({ targetMatches: 1 })
        .expect(400);

      const joinB = await http()
        .post('/api/v1/coop/rooms/join')
        .set(auth(tokenB))
        .send({ code, alias: 'Bia' })
        .expect(200);
      participantBId = joinB.body.myParticipantId;
      const joinC = await http()
        .post('/api/v1/coop/rooms/join')
        .set(auth(tokenC))
        .send({ code })
        .expect(200);
      participantCId = joinC.body.myParticipantId;

      // Non-owner cannot start a round
      await http()
        .post(`/api/v1/coop/rooms/${code}/rounds`)
        .set(auth(tokenB))
        .send({ targetMatches: 1 })
        .expect(403);

      const started = await http()
        .post(`/api/v1/coop/rooms/${code}/rounds`)
        .set(auth(tokenA))
        .send({
          targetMatches: 1,
          filters: { type: 'MOVIE', genreIds: [TEST_GENRE_ID], maxBrAge: 14, limit: 10 },
        })
        .expect(201);

      const round = started.body.activeRound;
      roundId = round.id;
      expect(round.status).toBe('ACTIVE');
      expect(round.participantCount).toBe(3);
      // ceil(0.75 * 3) = 3
      expect(round.requiredVotes).toBe(Math.floor((3 * 3 + 3) / 4));
      expect(round.deck.length).toBeGreaterThanOrEqual(3);

      // Strangers cannot read the room
      const outsider = await registerOutsider();
      await http().get(`/api/v1/coop/rooms/${code}`).set(auth(outsider)).expect(403);
    });

    async function registerOutsider(): Promise<string> {
      const ts = Date.now();
      const email = `m4-e2e-x-${ts}@cinematch.local`;
      const res = await http()
        .post('/api/v1/auth/register')
        .send({ email, username: `m4_out_${ts.toString().slice(-6)}`, password, displayName: 'Outsider' })
        .expect(201);
      return res.body.accessToken as string;
    }

    it('records idempotent concurrent votes, detects the match and ends with TARGET_REACHED', async () => {
      const target = contentIds[0];

      // User A votes twice concurrently -> only one vote is stored
      const [v1, v2] = await Promise.all([
        http()
          .post(`/api/v1/coop/rooms/${code}/rounds/${roundId}/vote`)
          .set(auth(tokenA))
          .send({ contentId: target, liked: true }),
        http()
          .post(`/api/v1/coop/rooms/${code}/rounds/${roundId}/vote`)
          .set(auth(tokenA))
          .send({ contentId: target, liked: true }),
      ]);
      expect([v1.status, v2.status].filter((s) => s === 200).length).toBeGreaterThanOrEqual(1);
      const votesA = await prisma.coopVote.findMany({
        where: { roundId, contentId: target, roundParticipant: { participant: { userId: userAId } } },
      });
      expect(votesA).toHaveLength(1);
      expect(votesA[0].liked).toBe(true);
      expect(votesA[0].action).toBe('LIKE');

      await http()
        .post(`/api/v1/coop/rooms/${code}/rounds/${roundId}/vote`)
        .set(auth(tokenB))
        .send({ contentId: target, liked: true })
        .expect(200);

      const last = await http()
        .post(`/api/v1/coop/rooms/${code}/rounds/${roundId}/vote`)
        .set(auth(tokenC))
        .send({ contentId: target, liked: true })
        .expect(200);

      expect(last.body.matchCreated).toBe(true);
      expect(last.body.matchCount).toBe(1);
      expect(last.body.roundStatus).toBe('FINISHED');
      expect(last.body.endReason).toBe('TARGET_REACHED');

      // TARGET_REACHED schedules 10-minute autoCloseAt while keeping room OPEN
      const roomAfterMatch = await prisma.coopRoom.findUniqueOrThrow({ where: { id: roomId } });
      expect(roomAfterMatch.status).toBe('OPEN');
      expect(roomAfterMatch.autoCloseAt).not.toBeNull();
      const detailAfterMatch = await http()
        .get(`/api/v1/coop/rooms/${code}`)
        .set(auth(tokenA))
        .expect(200);
      expect(detailAfterMatch.body.autoCloseAt).toBe(roomAfterMatch.autoCloseAt!.toISOString());
      expect(typeof detailAfterMatch.body.serverNow).toBe('string');

      const listAfterMatch = await http()
        .get('/api/v1/coop/rooms')
        .set(auth(tokenA))
        .expect(200);
      expect(typeof listAfterMatch.body.serverNow).toBe('string');
      const listedRoom = (listAfterMatch.body.items as Array<{ code: string; autoCloseAt: string | null }>).find(
        (r) => r.code === code,
      );
      expect(listedRoom?.autoCloseAt).toBe(roomAfterMatch.autoCloseAt!.toISOString());

      // Voting after the round ended is rejected
      await http()
        .post(`/api/v1/coop/rooms/${code}/rounds/${roundId}/vote`)
        .set(auth(tokenA))
        .send({ contentId: contentIds[1], liked: true })
        .expect((res) => expect(res.status).toBeGreaterThanOrEqual(400));

      const round = await prisma.coopRound.findUniqueOrThrow({ where: { id: roundId } });
      expect(round.endReason).toBe('TARGET_REACHED');
      expect(round.matchCount).toBe(1);
    });

    it('lets only the owner choose the final title and logs COOP_CHOICE activity', async () => {
      await http()
        .post(`/api/v1/coop/rooms/${code}/rounds/${roundId}/choose`)
        .set(auth(tokenB))
        .send({ method: 'RANDOM' })
        .expect(403);

      const chosen = await http()
        .post(`/api/v1/coop/rooms/${code}/rounds/${roundId}/choose`)
        .set(auth(tokenA))
        .send({ method: 'RANDOM' })
        .expect(200);
      expect(chosen.body).toBeDefined();

      const round = await prisma.coopRound.findUniqueOrThrow({ where: { id: roundId } });
      expect(round.chosenContentId).toBe(contentIds[0]);
      expect(round.chosenMethod).toBe('RANDOM');

      const activities = await prisma.activity.count({
        where: { userId: userAId, type: 'COOP_CHOICE', contentId: contentIds[0] },
      });
      expect(activities).toBeGreaterThanOrEqual(1);
    });

    it('ends rounds with QUORUM_UNREACHABLE (n=3->2) and INSUFFICIENT_PARTICIPANTS (n=2->1) when voters leave', async () => {
      const started = await http()
        .post(`/api/v1/coop/rooms/${code}/rounds`)
        .set(auth(tokenA))
        .send({ targetMatches: 2, filters: { type: 'MOVIE', limit: 10 } })
        .expect(201);
      const round2Id = started.body.activeRound.id as string;
      const roomClearedAutoClose = await prisma.coopRoom.findUniqueOrThrow({ where: { id: roomId } });
      expect(roomClearedAutoClose.autoCloseAt).toBeNull();

      // With n=3, requiredVotes=3; when C leaves, active=2 < requiredVotes=3 -> QUORUM_UNREACHABLE immediately
      await http().post(`/api/v1/coop/rooms/${code}/leave`).set(auth(tokenC)).expect(200);
      let round = await prisma.coopRound.findUniqueOrThrow({ where: { id: round2Id } });
      expect(round.status).toBe('FINISHED');
      expect(round.endReason).toBe('QUORUM_UNREACHABLE');

      // Now with n=2 (A + B), requiredVotes=2; when B leaves, active=1 < 2 -> INSUFFICIENT_PARTICIPANTS
      const roundBOnly = await http()
        .post(`/api/v1/coop/rooms/${code}/rounds`)
        .set(auth(tokenA))
        .send({ targetMatches: 2, filters: { type: 'MOVIE', limit: 10 } })
        .expect(201);
      const round2bId = roundBOnly.body.activeRound.id as string;

      await http().post(`/api/v1/coop/rooms/${code}/leave`).set(auth(tokenB)).expect(200);
      round = await prisma.coopRound.findUniqueOrThrow({ where: { id: round2bId } });
      expect(round.status).toBe('FINISHED');
      expect(round.endReason).toBe('INSUFFICIENT_PARTICIPANTS');

      const participants = await prisma.coopParticipant.findMany({
        where: { roomId, id: { in: [participantBId, participantCId] } },
      });
      expect(participants.every((p) => p.leftAt !== null)).toBe(true);
    });

    it('closes the room with ROOM_CLOSED for an active round and forbids non-owners', async () => {
      await http()
        .post('/api/v1/coop/rooms/join')
        .set(auth(tokenB))
        .send({ code })
        .expect(200);
      const started = await http()
        .post(`/api/v1/coop/rooms/${code}/rounds`)
        .set(auth(tokenA))
        .send({ targetMatches: 2, filters: { type: 'MOVIE', limit: 10 } })
        .expect(201);
      const round3Id = started.body.activeRound.id as string;

      // C can rejoin after voluntary leave, then owner kicks C and C is blocked (403)
      await http()
        .post('/api/v1/coop/rooms/join')
        .set(auth(tokenC))
        .send({ code })
        .expect(200);
      await http()
        .post(`/api/v1/coop/rooms/${code}/kick/${participantCId}`)
        .set(auth(tokenA))
        .expect(200);
      await http()
        .post('/api/v1/coop/rooms/join')
        .set(auth(tokenC))
        .send({ code })
        .expect(403);

      await http().post(`/api/v1/coop/rooms/${code}/close`).set(auth(tokenB)).expect(403);
      await http().post(`/api/v1/coop/rooms/${code}/close`).set(auth(tokenA)).expect(200);

      const room = await prisma.coopRoom.findUniqueOrThrow({ where: { id: roomId } });
      expect(room.status).toBe('CLOSED');
      const round = await prisma.coopRound.findUniqueOrThrow({ where: { id: round3Id } });
      expect(round.status).toBe('FINISHED');
      expect(round.endReason).toBe('ROOM_CLOSED');

      // Closed room cannot be joined again
      await http()
        .post('/api/v1/coop/rooms/join')
        .set(auth(tokenC))
        .send({ code })
        .expect((res) => expect(res.status).toBeGreaterThanOrEqual(400));
    });

    it('supports POST .../skip hiding only for skipper, replacing pool item without duplicates, and recording action = SKIP', async () => {
      const created = await http().post('/api/v1/coop/rooms').set(auth(tokenA)).send({}).expect(201);
      const skipCode = created.body.code as string;

      await http().post('/api/v1/coop/rooms/join').set(auth(tokenB)).send({ code: skipCode }).expect(200);

      const started = await http()
        .post(`/api/v1/coop/rooms/${skipCode}/rounds`)
        .set(auth(tokenA))
        .send({
          targetMatches: 2,
          filters: { type: 'MOVIE', genreIds: [TEST_GENRE_ID], maxBrAge: 14, limit: 2 },
        })
        .expect(201);

      const skipRoundId = started.body.activeRound.id as string;
      const initialIds = (started.body.activeRound.deck as Array<{ contentId: number }>).map(
        (d) => d.contentId,
      );
      expect(initialIds).toHaveLength(2);
      const skippedId = initialIds[0];

      const skipRes = await http()
        .post(`/api/v1/coop/rooms/${skipCode}/rounds/${skipRoundId}/skip`)
        .set(auth(tokenA))
        .send({ contentId: skippedId })
        .expect(200);

      expect(skipRes.body.alreadyVoted).toBe(false);
      expect(skipRes.body.vote.action).toBe('SKIP');
      expect(skipRes.body.vote.liked).toBe(false);
      expect(skipRes.body.replacement).not.toBeNull();
      const replacementId = skipRes.body.replacement.contentId as number;
      expect(initialIds).not.toContain(replacementId);
      expect(replacementId).toBe(contentIds[2]);

      const poolRows = await prisma.coopRoundContent.findMany({
        where: { roundId: skipRoundId },
      });
      expect(poolRows).toHaveLength(3);
      const addedRow = poolRows.find((r) => r.contentId === replacementId);
      expect(addedRow?.addedBySkip).toBe(true);

      // Idempotent retry on skip returns alreadyVoted: true without replacement
      const retrySkip = await http()
        .post(`/api/v1/coop/rooms/${skipCode}/rounds/${skipRoundId}/skip`)
        .set(auth(tokenA))
        .send({ contentId: skippedId })
        .expect(200);
      expect(retrySkip.body.alreadyVoted).toBe(true);
      expect(retrySkip.body.replacement).toBeNull();

      // Hidden for skipper (A), still visible for B, and both receive replacement
      const detailA = await http().get(`/api/v1/coop/rooms/${skipCode}`).set(auth(tokenA)).expect(200);
      const deckAIds = (detailA.body.activeRound.deck as Array<{ contentId: number }>).map(
        (d) => d.contentId,
      );
      expect(deckAIds).not.toContain(skippedId);
      expect(deckAIds).toContain(replacementId);

      const detailB = await http().get(`/api/v1/coop/rooms/${skipCode}`).set(auth(tokenB)).expect(200);
      const deckBIds = (detailB.body.activeRound.deck as Array<{ contentId: number }>).map(
        (d) => d.contentId,
      );
      expect(deckBIds).toContain(skippedId);
      expect(deckBIds).toContain(replacementId);

      // Dislike vote records action = DISLIKE
      await http()
        .post(`/api/v1/coop/rooms/${skipCode}/rounds/${skipRoundId}/vote`)
        .set(auth(tokenB))
        .send({ contentId: initialIds[1], liked: false })
        .expect(200);

      const skipVoteRow = await prisma.coopVote.findFirstOrThrow({
        where: { roundId: skipRoundId, contentId: skippedId },
      });
      expect(skipVoteRow.action).toBe('SKIP');
      const dislikeVoteRow = await prisma.coopVote.findFirstOrThrow({
        where: { roundId: skipRoundId, contentId: initialIds[1] },
      });
      expect(dislikeVoteRow.action).toBe('DISLIKE');
    });

    it('executes idempotent auto-close preserving history (participants, rounds, votes, matches, activities)', async () => {
      const created = await http().post('/api/v1/coop/rooms').set(auth(tokenA)).send({}).expect(201);
      const autoCode = created.body.code as string;
      const autoRoomId = created.body.id as string;

      await http().post('/api/v1/coop/rooms/join').set(auth(tokenB)).send({ code: autoCode }).expect(200);
      const started = await http()
        .post(`/api/v1/coop/rooms/${autoCode}/rounds`)
        .set(auth(tokenA))
        .send({
          targetMatches: 1,
          filters: { type: 'MOVIE', genreIds: [TEST_GENRE_ID], maxBrAge: 14, limit: 10 },
        })
        .expect(201);
      const autoRoundId = started.body.activeRound.id as string;

      await http()
        .post(`/api/v1/coop/rooms/${autoCode}/rounds/${autoRoundId}/vote`)
        .set(auth(tokenA))
        .send({ contentId: contentIds[0], liked: true })
        .expect(200);
      const finishRes = await http()
        .post(`/api/v1/coop/rooms/${autoCode}/rounds/${autoRoundId}/vote`)
        .set(auth(tokenB))
        .send({ contentId: contentIds[0], liked: true })
        .expect(200);
      expect(finishRes.body.endReason).toBe('TARGET_REACHED');

      await http()
        .post(`/api/v1/coop/rooms/${autoCode}/rounds/${autoRoundId}/choose`)
        .set(auth(tokenA))
        .send({ method: 'MANUAL', contentId: contentIds[0] })
        .expect(200);

      // Simulate 10-minute deadline elapsed
      await prisma.coopRoom.update({
        where: { id: autoRoomId },
        data: { autoCloseAt: new Date(Date.now() - 5_000) },
      });

      const firstRead = await http().get(`/api/v1/coop/rooms/${autoCode}`).set(auth(tokenA)).expect(200);
      expect(firstRead.body.status).toBe('CLOSED');
      expect(firstRead.body.closedAt).not.toBeNull();

      // Idempotent second read preserves closedAt
      const secondRead = await http().get(`/api/v1/coop/rooms/${autoCode}`).set(auth(tokenA)).expect(200);
      expect(secondRead.body.status).toBe('CLOSED');
      expect(secondRead.body.closedAt).toBe(firstRead.body.closedAt);

      // Mutations on auto-closed room are rejected with 409
      await http()
        .post(`/api/v1/coop/rooms/${autoCode}/rounds`)
        .set(auth(tokenA))
        .send({ targetMatches: 1 })
        .expect(409);

      // History preserved in DB
      const [participantsCount, roundsCount, votesCount, matchesCount, activitiesCount] =
        await Promise.all([
          prisma.coopParticipant.count({ where: { roomId: autoRoomId } }),
          prisma.coopRound.count({ where: { roomId: autoRoomId } }),
          prisma.coopVote.count({ where: { roundId: autoRoundId } }),
          prisma.coopRoundContent.count({ where: { roundId: autoRoundId, matchedAt: { not: null } } }),
          prisma.activity.count({
            where: {
              userId: userAId,
              type: 'COOP_CHOICE',
              contentId: contentIds[0],
            },
          }),
        ]);

      expect(participantsCount).toBe(2);
      expect(roundsCount).toBe(1);
      expect(votesCount).toBe(2);
      expect(matchesCount).toBe(1);
      expect(activitiesCount).toBeGreaterThanOrEqual(1);
    });
  });

  it('does not leave generated retrospective files behind in an unsafe location', async () => {
    const dir = path.resolve(process.cwd(), 'uploads', 'retrospectives');
    const entries = await fs.readdir(dir).catch(() => [] as string[]);
    for (const entry of entries) {
      expect(entry).toMatch(/^[0-9a-f-]+\.(png|pdf)$/i);
      createdFiles.add(path.join(dir, entry));
    }
  });
});
