import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import helmet from 'helmet';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { TmdbClient } from '../src/modules/catalog/tmdb.client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createClerkE2EHarness, type ClerkE2EHarness } from './clerk-e2e.helper';

const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

describe('Milestone 3 Backend (e2e - PostgreSQL 16 real)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tmdbClient: TmdbClient;
  let clerkHarness: ClerkE2EHarness;

  const runSuffix = `${Date.now()}`;
  const emailA = `m3-e2e-a-${runSuffix}@cinematch.local`;
  const emailB = `m3-e2e-b-${runSuffix}@cinematch.local`;
  const subA = `user_m3_a_${runSuffix}`;
  const subB = `user_m3_b_${runSuffix}`;

  const TEST_GENRE_SCIFI = 999001;
  const TEST_GENRE_DRAMA = 999002;
  const TEST_KEYWORD_ID = 999001;
  const TEST_PERSON_TMDB_ID = 9900010;
  const TEST_FRANCHISE_TMDB_ID = 9900020;
  const TEST_TMDB_IDS = [
    9900001, 9900002, 9900003, 9900004, 9900005, 9900006, 9900007, 9900008, 9900009, 9900010,
  ];

  let userAId: string;
  let userBId: string;
  let accessTokenA: string;
  let accessTokenB: string;

  let personId: number;
  let franchiseId: number;

  let movieSciFi12Id: number;
  let movieSciFi16Id: number;
  let movieDrama18Id: number;
  let movieNullAgeId: number;
  let movieGem10Id: number;
  let seriesSciFi14Id: number;
  let tempPosterCoverContentId: number;
  let movieExtra12Id: number;
  let movieSkipped12Id: number;
  let movieUnreleased12Id: number;

  const uploadedCoverKeys: string[] = [];

  async function cleanupTestData() {
    const testUsers = await prisma.user.findMany({
      where: { email: { in: [emailA, emailB] } },
      select: { id: true },
    });
    const testUserIds = testUsers.map((u) => u.id);
    if (testUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
    }

    const testContents = await prisma.content.findMany({
      where: { tmdbId: { in: TEST_TMDB_IDS } },
      select: { id: true },
    });
    const testContentIds = testContents.map((c) => c.id);
    if (testContentIds.length > 0) {
      await prisma.recommendationFeedback.deleteMany({
        where: { contentId: { in: testContentIds } },
      });
      await prisma.recommendation.deleteMany({
        where: { contentId: { in: testContentIds } },
      });
      await prisma.swipe.deleteMany({
        where: { contentId: { in: testContentIds } },
      });
      await prisma.watchSession.deleteMany({
        where: { contentId: { in: testContentIds } },
      });
      await prisma.userSeries.deleteMany({
        where: { seriesId: { in: testContentIds } },
      });
      await prisma.collectionItem.deleteMany({
        where: { contentId: { in: testContentIds } },
      });
      await prisma.activity.deleteMany({
        where: { contentId: { in: testContentIds } },
      });
      await prisma.userContent.deleteMany({
        where: { contentId: { in: testContentIds } },
      });
      await prisma.content.deleteMany({
        where: { id: { in: testContentIds } },
      });
    }

    await prisma.person.deleteMany({ where: { tmdbId: TEST_PERSON_TMDB_ID } });
    await prisma.franchise.deleteMany({ where: { tmdbCollectionId: TEST_FRANCHISE_TMDB_ID } });
    await prisma.keyword.deleteMany({ where: { id: TEST_KEYWORD_ID } });
    await prisma.genre.deleteMany({ where: { id: { in: [TEST_GENRE_SCIFI, TEST_GENRE_DRAMA] } } });
  }

  beforeAll(async () => {
    clerkHarness = await createClerkE2EHarness();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use(helmet());
    app.enableCors({ origin: ['http://localhost:3000'], credentials: true });
    app.setGlobalPrefix('api/v1');
    await app.init();

    prisma = app.get(PrismaService);
    tmdbClient = app.get(TmdbClient);
    jest.spyOn(tmdbClient, 'isConfigured').mockReturnValue(false);

    await cleanupTestData();

    accessTokenA = await clerkHarness.signSessionToken({
      sub: subA,
      email: emailA,
      emailVerified: true,
      name: 'User A M3',
      username: `m3_user_a_${Date.now().toString().slice(-6)}`,
    });
    const regA = await request(app.getHttpServer())
      .post('/api/v1/auth/sync')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);
    userAId = regA.body.id;

    accessTokenB = await clerkHarness.signSessionToken({
      sub: subB,
      email: emailB,
      emailVerified: true,
      name: 'User B M3',
      username: `m3_user_b_${Date.now().toString().slice(-6)}`,
    });
    const regB = await request(app.getHttpServer())
      .post('/api/v1/auth/sync')
      .set('Authorization', `Bearer ${accessTokenB}`)
      .expect(200);
    userBId = regB.body.id;

    await prisma.genre.createMany({
      data: [
        { id: TEST_GENRE_SCIFI, name: 'Sci-Fi M3' },
        { id: TEST_GENRE_DRAMA, name: 'Drama M3' },
      ],
    });
    await prisma.keyword.create({
      data: { id: TEST_KEYWORD_ID, name: 'viagem espacial' },
    });
    const person = await prisma.person.create({
      data: { tmdbId: TEST_PERSON_TMDB_ID, name: 'Diretor M3' },
    });
    personId = person.id;
    const franchise = await prisma.franchise.create({
      data: { tmdbCollectionId: TEST_FRANCHISE_TMDB_ID, name: 'Saga M3' },
    });
    franchiseId = franchise.id;

    const c1 = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: 9900001,
        originalTitle: 'Orbita 12',
        releaseYear: 2023,
        status: 'RELEASED',
        posterPath: '/orbita12.jpg',
        tmdbRating: 8.5,
        tmdbVoteCount: 1500,
        tmdbPopularity: 90,
        imdbRating: 8.4,
        effectiveBrAge: 12,
        translations: {
          create: { language: 'pt-BR', title: 'Órbita 12', overview: 'Ficção espacial.' },
        },
        genres: { create: { genreId: TEST_GENRE_SCIFI } },
        credits: { create: { personId, role: 'DIRECTOR', castOrder: 0 } },
        franchises: { create: { franchiseId } },
        keywords: { create: { keywordId: TEST_KEYWORD_ID } },
      },
    });
    movieSciFi12Id = c1.id;

    const c2 = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: 9900002,
        originalTitle: 'Nebulosa 16',
        releaseYear: 2022,
        status: 'RELEASED',
        posterPath: '/nebulosa16.jpg',
        tmdbRating: 8.2,
        tmdbVoteCount: 900,
        tmdbPopularity: 60,
        imdbRating: 8.1,
        effectiveBrAge: 16,
        translations: {
          create: { language: 'pt-BR', title: 'Nebulosa 16', overview: 'Suspense espacial.' },
        },
        genres: { create: { genreId: TEST_GENRE_SCIFI } },
        credits: { create: { personId, role: 'DIRECTOR', castOrder: 0 } },
        franchises: { create: { franchiseId } },
      },
    });
    movieSciFi16Id = c2.id;

    const c3 = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: 9900003,
        originalTitle: 'Drama Pesado 18',
        releaseYear: 2019,
        status: 'RELEASED',
        posterPath: '/drama18.jpg',
        tmdbRating: 7.8,
        tmdbVoteCount: 700,
        tmdbPopularity: 40,
        effectiveBrAge: 18,
        translations: {
          create: { language: 'pt-BR', title: 'Drama Pesado 18' },
        },
        genres: { create: { genreId: TEST_GENRE_DRAMA } },
      },
    });
    movieDrama18Id = c3.id;

    const c4 = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: 9900004,
        originalTitle: 'Estrela Sem Idade',
        releaseYear: 2021,
        status: 'RELEASED',
        posterPath: '/sem-idade.jpg',
        tmdbRating: 8.0,
        tmdbVoteCount: 300,
        tmdbPopularity: 30,
        effectiveBrAge: null,
        translations: {
          create: { language: 'pt-BR', title: 'Estrela Sem Idade' },
        },
        genres: { create: { genreId: TEST_GENRE_SCIFI } },
      },
    });
    movieNullAgeId = c4.id;

    const c5 = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: 9900005,
        originalTitle: 'Joia Livre',
        releaseYear: 2024,
        status: 'RELEASED',
        posterPath: '/joia10.jpg',
        tmdbRating: 8.4,
        tmdbVoteCount: 25,
        tmdbPopularity: 4,
        imdbRating: 8.3,
        effectiveBrAge: 10,
        translations: {
          create: { language: 'pt-BR', title: 'Joia Livre' },
        },
        genres: { create: { genreId: TEST_GENRE_DRAMA } },
      },
    });
    movieGem10Id = c5.id;

    const c6 = await prisma.content.create({
      data: {
        type: 'SERIES',
        tmdbId: 9900006,
        originalTitle: 'Serie Galactica 14',
        releaseYear: 2023,
        status: 'RETURNING',
        posterPath: '/serie14.jpg',
        tmdbRating: 8.6,
        tmdbVoteCount: 1200,
        tmdbPopularity: 75,
        effectiveBrAge: 14,
        translations: {
          create: { language: 'pt-BR', title: 'Série Galáctica 14' },
        },
        genres: { create: { genreId: TEST_GENRE_SCIFI } },
        series: { create: { numberOfSeasons: 2, numberOfEpisodes: 16 } },
      },
    });
    seriesSciFi14Id = c6.id;

    const c7 = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: 9900007,
        originalTitle: 'Capa Temporaria',
        releaseYear: 2020,
        status: 'RELEASED',
        posterPath: '/temp-cover.jpg',
        tmdbRating: 6.0,
        effectiveBrAge: 0,
      },
    });
    tempPosterCoverContentId = c7.id;

    const c8 = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: 9900008,
        originalTitle: 'Cometa Extra 12',
        releaseYear: 2023,
        status: 'RELEASED',
        posterPath: '/cometa12.jpg',
        tmdbRating: 7.9,
        tmdbVoteCount: 800,
        tmdbPopularity: 55,
        effectiveBrAge: 12,
        translations: {
          create: { language: 'pt-BR', title: 'Cometa Extra 12' },
        },
        genres: { create: { genreId: TEST_GENRE_SCIFI } },
      },
    });
    movieExtra12Id = c8.id;

    const c9 = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: 9900009,
        originalTitle: 'Pulada 12',
        releaseYear: 2022,
        status: 'RELEASED',
        posterPath: '/pulada12.jpg',
        tmdbRating: 7.5,
        tmdbVoteCount: 600,
        tmdbPopularity: 50,
        effectiveBrAge: 12,
        translations: {
          create: { language: 'pt-BR', title: 'Pulada 12' },
        },
        genres: { create: { genreId: TEST_GENRE_DRAMA } },
      },
    });
    movieSkipped12Id = c9.id;

    const c10 = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: 9900010,
        originalTitle: 'Nao Lancado 12',
        releaseYear: 2027,
        status: 'IN_PRODUCTION',
        posterPath: '/naolancado12.jpg',
        tmdbRating: 8.5,
        tmdbVoteCount: 100,
        tmdbPopularity: 80,
        effectiveBrAge: 12,
        translations: {
          create: { language: 'pt-BR', title: 'Não Lançado 12' },
        },
        genres: { create: { genreId: TEST_GENRE_DRAMA } },
      },
    });
    movieUnreleased12Id = c10.id;

    // Seed User A library state for suggestions & RF135 check
    await prisma.userContent.createMany({
      data: [
        {
          userId: userAId,
          contentId: movieSciFi12Id,
          isWatched: true,
          watchedAddedAt: new Date(),
          isFavorite: true,
          favoriteAddedAt: new Date(),
          liked: true,
          rating: 5,
          ratedAt: new Date(),
          note: 'Anotação privada secreta RF135',
        },
        {
          userId: userAId,
          contentId: movieGem10Id,
          inWishlist: true,
          wishlistAddedAt: new Date(),
        },
      ],
    });

    await prisma.swipe.create({
      data: {
        userId: userAId,
        contentId: movieSkipped12Id,
        action: 'SKIP',
      },
    });
  });

  afterAll(async () => {
    for (const key of uploadedCoverKeys) {
      await fs.unlink(path.resolve(process.cwd(), 'uploads', 'covers', key)).catch(() => undefined);
    }
    await cleanupTestData();
    await app.close();
    await clerkHarness.close();
  });

  describe('Module 5 — Collections', () => {
    let manualId: string;
    let smartId: string;
    let shareToken: string;

    it('creates manual collection, enforces strict ownership, reorders, soft-deletes and restores', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/api/v1/collections')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          name: 'Favoritos Espaciais',
          description: 'Minha curadoria manual',
          kind: 'MANUAL',
          pinned: true,
          initialContentIds: [movieSciFi12Id],
        })
        .expect(201);

      manualId = createRes.body.id;
      expect(createRes.body.kind).toBe('MANUAL');
      expect(createRes.body.coverMode).toBe('AUTO');
      expect(createRes.body.coverUrl).toBe('/orbita12.jpg');
      expect(createRes.body.itemCount).toBe(1);

      // User B cannot access User A's collection
      await request(app.getHttpServer())
        .get(`/api/v1/collections/${manualId}`)
        .set('Authorization', `Bearer ${accessTokenB}`)
        .expect(404);

      // Add second item & reorder
      await request(app.getHttpServer())
        .post(`/api/v1/collections/${manualId}/items`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ contentId: movieGem10Id })
        .expect(200);

      const reorderRes = await request(app.getHttpServer())
        .put(`/api/v1/collections/${manualId}/items/reorder`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ orderedContentIds: [movieGem10Id, movieSciFi12Id] })
        .expect(200);

      expect(reorderRes.body.items.map((i: { contentId: number }) => i.contentId)).toEqual([
        movieGem10Id,
        movieSciFi12Id,
      ]);

      // Soft delete -> hidden from default list, shown with includeDeleted=true
      await request(app.getHttpServer())
        .delete(`/api/v1/collections/${manualId}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      const listActive = await request(app.getHttpServer())
        .get('/api/v1/collections')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(listActive.body.items.some((c: { id: string }) => c.id === manualId)).toBe(false);

      const listWithDeleted = await request(app.getHttpServer())
        .get('/api/v1/collections?includeDeleted=true')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(listWithDeleted.body.items.some((c: { id: string }) => c.id === manualId)).toBe(true);

      // Restore
      const restoreRes = await request(app.getHttpServer())
        .post(`/api/v1/collections/${manualId}/restore`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(restoreRes.body.deletedAt).toBeNull();
    });

    it('creates SMART collection, preserves EXCLUDED & USER items across recalculate (RF055)', async () => {
      const smartRes = await request(app.getHttpServer())
        .post('/api/v1/collections')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          name: 'Sci-Fi Alta Nota',
          kind: 'SMART',
          smartCriteria: {
            genreIds: [TEST_GENRE_SCIFI],
            minTmdbRating: 8.0,
          },
        })
        .expect(201);

      smartId = smartRes.body.id;
      const initialIds = smartRes.body.items.map((i: { contentId: number }) => i.contentId);
      expect(initialIds).toEqual(
        expect.arrayContaining([movieSciFi12Id, movieSciFi16Id, movieNullAgeId, seriesSciFi14Id]),
      );

      // Exclude movieSciFi16Id (RF055)
      const removeRes = await request(app.getHttpServer())
        .delete(`/api/v1/collections/${smartId}/items/${movieSciFi16Id}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(
        removeRes.body.items.some((i: { contentId: number }) => i.contentId === movieSciFi16Id),
      ).toBe(false);

      // Manually add movieDrama18Id (which doesn't match Sci-Fi criteria)
      await request(app.getHttpServer())
        .post(`/api/v1/collections/${smartId}/items`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ contentId: movieDrama18Id })
        .expect(200);

      // Recalculate -> EXCLUDED stays excluded, USER-added stays included
      const recalcRes = await request(app.getHttpServer())
        .post(`/api/v1/collections/${smartId}/recalculate`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      const recalcIds = recalcRes.body.items.map((i: { contentId: number }) => i.contentId);
      expect(recalcIds).not.toContain(movieSciFi16Id);
      expect(recalcIds).toContain(movieDrama18Id);
      expect(recalcIds).toContain(movieSciFi12Id);

      const excludedRow = await prisma.collectionItem.findUnique({
        where: { collectionId_contentId: { collectionId: smartId, contentId: movieSciFi16Id } },
      });
      expect(excludedRow?.state).toBe('EXCLUDED');
      expect(excludedRow?.source).toBe('USER');
    });

    it('triggers Alternative B1 to reset POSTER cover to AUTO when cover Content is deleted', async () => {
      const patchRes = await request(app.getHttpServer())
        .patch(`/api/v1/collections/${manualId}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          coverMode: 'POSTER',
          coverContentId: tempPosterCoverContentId,
        })
        .expect(200);
      expect(patchRes.body.coverMode).toBe('POSTER');
      expect(patchRes.body.coverContentId).toBe(tempPosterCoverContentId);

      // Delete referenced Content in PostgreSQL -> Trigger B1 fires BEFORE DELETE
      await prisma.content.delete({ where: { id: tempPosterCoverContentId } });

      const afterDeleteRes = await request(app.getHttpServer())
        .get(`/api/v1/collections/${manualId}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(afterDeleteRes.body.coverMode).toBe('AUTO');
      expect(afterDeleteRes.body.coverContentId).toBeNull();
    });

    it('validates custom cover magic bytes, serves uploaded PNG safely, and rejects path traversal', async () => {
      // Fake PNG (actually SVG text) must be rejected
      await request(app.getHttpServer())
        .post(`/api/v1/collections/${manualId}/cover`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .attach('file', Buffer.from('<svg>xss</svg>'), {
          filename: 'fake.png',
          contentType: 'image/png',
        })
        .expect(400);

      // Real PNG bytes succeed
      const uploadRes = await request(app.getHttpServer())
        .post(`/api/v1/collections/${manualId}/cover`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .attach('file', VALID_PNG_BYTES, {
          filename: 'cover.png',
          contentType: 'image/png',
        })
        .expect(200);

      expect(uploadRes.body.coverMode).toBe('CUSTOM');
      expect(uploadRes.body.coverUrl).toMatch(/^\/api\/v1\/collections\/covers\/[0-9a-f-]+\.png$/);
      const coverKey = String(uploadRes.body.coverUrl).split('/').pop()!;
      uploadedCoverKeys.push(coverKey);

      const getCoverRes = await request(app.getHttpServer())
        .get(uploadRes.body.coverUrl)
        .expect(200);
      expect(getCoverRes.headers['content-type']).toMatch(/image\/png/);
      expect(getCoverRes.headers['x-content-type-options']).toBe('nosniff');
      expect(Buffer.compare(getCoverRes.body, VALID_PNG_BYTES)).toBe(0);

      // Path traversal attempt fails
      await request(app.getHttpServer())
        .get('/api/v1/collections/covers/..%2Fpackage.json')
        .expect(400);
    });

    it('shares collection via token, strips userState/notes/ratings (RF135), and hides soft-deleted shares', async () => {
      const shareRes = await request(app.getHttpServer())
        .post(`/api/v1/collections/${manualId}/share`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      shareToken = shareRes.body.shareToken;
      expect(shareRes.body.sharePath).toBe(`/compartilhar/colecao/${shareToken}`);

      // Public unauthenticated access
      const sharedView = await request(app.getHttpServer())
        .get(`/api/v1/collections/shared/${shareToken}`)
        .expect(200);

      expect(sharedView.body.id).toBe(manualId);
      expect(sharedView.body.items.length).toBeGreaterThan(0);
      for (const item of sharedView.body.items) {
        expect(item.content.userState).toBeUndefined();
        expect(item.content.note).toBeUndefined();
        expect(item.content.rating).toBeUndefined();
        expect(item.score).toBeUndefined();
      }
      expect(JSON.stringify(sharedView.body)).not.toContain('Anotação privada secreta RF135');

      // Soft-delete hides shared view (404)
      await request(app.getHttpServer())
        .delete(`/api/v1/collections/${manualId}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      await request(app.getHttpServer())
        .get(`/api/v1/collections/shared/${shareToken}`)
        .expect(404);

      // Restore makes it accessible again, then revoke hides it
      await request(app.getHttpServer())
        .post(`/api/v1/collections/${manualId}/restore`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      await request(app.getHttpServer())
        .delete(`/api/v1/collections/${manualId}/share`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      await request(app.getHttpServer())
        .get(`/api/v1/collections/shared/${shareToken}`)
        .expect(404);
    });

    it('generates and accepts/dismisses smart collection suggestions and preserves UserContent on permanent delete (RF064)', async () => {
      const genRes = await request(app.getHttpServer())
        .post('/api/v1/collections/suggestions/smart/generate')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      expect(genRes.body.items.length).toBeGreaterThanOrEqual(1);
      const firstSuggestionId = genRes.body.items[0].id;

      const acceptRes = await request(app.getHttpServer())
        .post(`/api/v1/collections/suggestions/${firstSuggestionId}/accept`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      expect(acceptRes.body.suggestion.status).toBe('ACCEPTED');
      expect(acceptRes.body.collection.kind).toBe('SMART');

      if (genRes.body.items.length > 1) {
        await request(app.getHttpServer())
          .post(`/api/v1/collections/suggestions/${genRes.body.items[1].id}/dismiss`)
          .set('Authorization', `Bearer ${accessTokenA}`)
          .expect(200);
      }

      // Permanent delete of manual collection must NOT delete UserContent (RF064)
      await request(app.getHttpServer())
        .delete(`/api/v1/collections/${manualId}?permanent=true`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      const ucStillExists = await prisma.userContent.findUnique({
        where: { userId_contentId: { userId: userAId, contentId: movieSciFi12Id } },
      });
      expect(ucStillExists?.isWatched).toBe(true);
      expect(ucStillExists?.rating).toBe(5);
    });
  });

  describe('Module 8 — Taste Profile & Recommendations', () => {
    let generalProfileId: string;
    let clusterProfileId: string;
    let initialBatchId: string;

    it('manages taste profiles, manual weights + snapshots, reset (learningSince), recompute and learning pause', async () => {
      const profilesRes = await request(app.getHttpServer())
        .get('/api/v1/taste/profiles')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      expect(profilesRes.body.learningEnabled).toBe(true);
      generalProfileId = profilesRes.body.activeProfile.id;
      expect(profilesRes.body.activeProfile.kind).toBe('GENERAL');

      // Cannot delete GENERAL profile
      await request(app.getHttpServer())
        .delete(`/api/v1/taste/profiles/${generalProfileId}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(400);

      // Create & activate CLUSTER profile
      const createClusterRes = await request(app.getHttpServer())
        .post('/api/v1/taste/profiles')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ kind: 'CLUSTER', name: 'Modo Sci-Fi', activate: true })
        .expect(201);

      clusterProfileId = createClusterRes.body.id;
      expect(createClusterRes.body.isActive).toBe(true);

      // Put manual weights & verify snapshot + label hydration
      const weightsRes = await request(app.getHttpServer())
        .put(`/api/v1/taste/profiles/${clusterProfileId}/weights`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          weights: [
            { dimension: 'GENRE', refKey: String(TEST_GENRE_SCIFI), manualWeight: 3.5 },
          ],
        })
        .expect(200);

      expect(weightsRes.body.weights[0].label).toBe('Sci-Fi M3');
      expect(weightsRes.body.weights[0].effectiveWeight).toBe(3.5);
      expect(weightsRes.body.snapshots.length).toBeGreaterThanOrEqual(1);

      // Reset sets learnedWeight=0, manualWeight=null, learningSince != null
      const resetRes = await request(app.getHttpServer())
        .post(`/api/v1/taste/profiles/${clusterProfileId}/reset`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      expect(resetRes.body.learningSince).not.toBeNull();
      expect(resetRes.body.weights[0].manualWeight).toBeNull();
      expect(resetRes.body.weights[0].learnedWeight).toBe(0);

      // Recompute immediately after reset ignores older library signals before learningSince
      const recomputeEmpty = await request(app.getHttpServer())
        .post(`/api/v1/taste/profiles/${clusterProfileId}/recompute`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(recomputeEmpty.body.weights[0].learnedWeight).toBe(0);

      // Pause & resume learning
      const pauseRes = await request(app.getHttpServer())
        .patch('/api/v1/taste/learning')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ learningEnabled: false })
        .expect(200);
      expect(pauseRes.body.learningEnabled).toBe(false);

      await request(app.getHttpServer())
        .patch('/api/v1/taste/learning')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ learningEnabled: true })
        .expect(200);

      // Delete cluster profile -> active profile reverts cleanly to GENERAL
      await request(app.getHttpServer())
        .delete(`/api/v1/taste/profiles/${clusterProfileId}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      const afterDeleteProfiles = await request(app.getHttpServer())
        .get('/api/v1/taste/profiles')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(afterDeleteProfiles.body.activeProfile.id).toBe(generalProfileId);
    });

    it('persists recommendation batches (RF108), enforces N7 BR age caps, excludes watchlist/watched/skip/unreleased/recent and applies feedback loop', async () => {
      // Enforce N7 age cap = 14 for movies & series
      await request(app.getHttpServer())
        .patch('/api/v1/settings')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          maxCertificationMovie: 14,
          maxCertificationSeries: 14,
        })
        .expect(200);

      const firstRecs = await request(app.getHttpServer())
        .get('/api/v1/recommendations')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      initialBatchId = firstRecs.body.batchId;
      expect(initialBatchId).toBeDefined();

      const allReturnedIds: number[] = firstRecs.body.sections.flatMap(
        (s: { items: Array<{ contentId: number }> }) => s.items.map((i) => i.contentId),
      );
      // Excludes watched (movieSciFi12Id), watchlist (movieGem10Id), SKIP (movieSkipped12Id),
      // unreleased (movieUnreleased12Id), and N7 restricted (16, 18, null)
      expect(allReturnedIds).not.toContain(movieSciFi12Id);
      expect(allReturnedIds).not.toContain(movieGem10Id);
      expect(allReturnedIds).not.toContain(movieSkipped12Id);
      expect(allReturnedIds).not.toContain(movieUnreleased12Id);
      expect(allReturnedIds).not.toContain(movieSciFi16Id);
      expect(allReturnedIds).not.toContain(movieDrama18Id);
      expect(allReturnedIds).not.toContain(movieNullAgeId);
      expect(allReturnedIds).toContain(seriesSciFi14Id);
      expect(allReturnedIds).toContain(movieExtra12Id);

      // RF108: second GET returns exact same batchId without reshuffling
      const secondGet = await request(app.getHttpServer())
        .get('/api/v1/recommendations')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(secondGet.body.batchId).toBe(initialBatchId);

      // Submit IRRELEVANT feedback on movieExtra12Id -> hydrateBatchResponse immediately hides it
      const allItems = firstRecs.body.sections.flatMap(
        (s: { items: Array<{ id: string; contentId: number }> }) => s.items,
      );
      const extraItem = allItems.find(
        (i: { contentId: number }) => i.contentId === movieExtra12Id,
      );
      expect(extraItem).toBeDefined();

      await request(app.getHttpServer())
        .post('/api/v1/recommendations/feedback')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          contentId: movieExtra12Id,
          recommendationId: extraItem.id,
          value: 'IRRELEVANT',
        })
        .expect(200);

      const afterFeedbackGet = await request(app.getHttpServer())
        .get('/api/v1/recommendations')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      const afterFeedbackIds: number[] = afterFeedbackGet.body.sections.flatMap(
        (s: { items: Array<{ contentId: number }> }) => s.items.map((i) => i.contentId),
      );
      expect(afterFeedbackIds).not.toContain(movieExtra12Id);

      // Generate new batch -> new batchId, does NOT repeat items from recent batch, exclusions preserved
      const generatedRes = await request(app.getHttpServer())
        .post('/api/v1/recommendations/generate')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ type: 'ALL', limit: 20 })
        .expect(200);

      expect(generatedRes.body.batchId).not.toBe(initialBatchId);
      const secondBatchIds: number[] = generatedRes.body.sections.flatMap(
        (s: { items: Array<{ contentId: number }> }) => s.items.map((i) => i.contentId),
      );
      for (const prevId of allReturnedIds) {
        expect(secondBatchIds).not.toContain(prevId);
      }
      expect(secondBatchIds).not.toContain(movieGem10Id);
      expect(secondBatchIds).not.toContain(movieSkipped12Id);
      expect(secondBatchIds).not.toContain(movieExtra12Id);

      // History lists both batches
      const historyRes = await request(app.getHttpServer())
        .get('/api/v1/recommendations/history')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(historyRes.body.items.length).toBeGreaterThanOrEqual(2);

      // Delete feedback
      await request(app.getHttpServer())
        .delete(`/api/v1/recommendations/feedback/${movieExtra12Id}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
    });

    it('applies 6-bucket ratings (1..6), divergent manual liked flag, session rating fallback, and returns informative emptyMessage when no candidates exist', async () => {
      await prisma.userContent.createMany({
        data: [
          {
            userId: userBId,
            contentId: movieSciFi12Id,
            isWatched: true,
            watchedAddedAt: new Date(),
            rating: 6,
            liked: true,
            ratedAt: new Date(),
          },
          {
            userId: userBId,
            contentId: movieDrama18Id,
            isWatched: true,
            watchedAddedAt: new Date(),
            rating: 6,
            liked: false,
            ratedAt: new Date(),
          },
        ],
      });

      // WatchSession rating fallback (1 => -1.25) when UserContent.rating is absent
      await prisma.watchSession.create({
        data: {
          userId: userBId,
          contentId: movieGem10Id,
          rating: 1,
        },
      });

      const genMovies = await request(app.getHttpServer())
        .post('/api/v1/recommendations/generate')
        .set('Authorization', `Bearer ${accessTokenB}`)
        .send({ type: 'MOVIE', limit: 20 })
        .expect(200);

      const movieItems = genMovies.body.sections.flatMap(
        (s: { items: Array<{ contentId: number; score: number }> }) => s.items,
      );
      expect(movieItems.some((i: { contentId: number }) => i.contentId === movieSciFi16Id)).toBe(
        true,
      );

      // Verify dynamically updated taste weights reflect 6-bucket scale (+1.25/-1.25) and divergent liked (+0.6/-0.6)
      const tasteRes = await request(app.getHttpServer())
        .get('/api/v1/taste/profiles')
        .set('Authorization', `Bearer ${accessTokenB}`)
        .expect(200);

      const weights: Array<{ dimension: string; refKey: string; learnedWeight: number }> =
        tasteRes.body.activeProfile.weights;
      const scifiWeight = weights.find(
        (w) => w.dimension === 'GENRE' && w.refKey === String(TEST_GENRE_SCIFI),
      );
      const dramaWeight = weights.find(
        (w) => w.dimension === 'GENRE' && w.refKey === String(TEST_GENRE_DRAMA),
      );
      // movieSciFi12Id: rating 6 (+1.25) + liked true (+0.6) = +1.85
      expect(scifiWeight?.learnedWeight).toBeCloseTo(1.85, 3);
      // movieDrama18Id: rating 6 (+1.25) + liked false (-0.6) = +0.65; movieGem10Id session rating 1 (-1.25) => net -0.60
      expect(dramaWeight?.learnedWeight).toBeCloseTo(-0.6, 3);

      // Force 0 eligible series candidates under strict N7 cap = 0 and verify informative emptyMessage
      await request(app.getHttpServer())
        .patch('/api/v1/settings')
        .set('Authorization', `Bearer ${accessTokenB}`)
        .send({ maxCertificationSeries: 0 })
        .expect(200);

      const freeSeries = await prisma.content.findMany({
        where: { type: 'SERIES', effectiveBrAge: 0 },
        select: { id: true },
      });
      if (freeSeries.length > 0) {
        await prisma.swipe.createMany({
          data: freeSeries.map((s) => ({
            userId: userBId,
            contentId: s.id,
            action: 'SKIP' as const,
          })),
        });
      }

      const emptyRes = await request(app.getHttpServer())
        .post('/api/v1/recommendations/generate')
        .set('Authorization', `Bearer ${accessTokenB}`)
        .send({ type: 'SERIES', limit: 10 })
        .expect(200);

      expect(emptyRes.body.totalItems).toBe(0);
      expect(emptyRes.body.sections).toEqual([]);
      expect(typeof emptyRes.body.emptyMessage).toBe('string');
      expect(emptyRes.body.emptyMessage.length).toBeGreaterThan(10);
    });
  });
});
