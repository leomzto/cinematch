import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import helmet from 'helmet';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { TmdbClient } from '../src/modules/catalog/tmdb.client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createClerkE2EHarness, type ClerkE2EHarness } from './clerk-e2e.helper';

describe('Milestone 2 Backend (e2e - PostgreSQL 16 real)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tmdbClient: TmdbClient;
  let clerkHarness: ClerkE2EHarness;

  const runSuffix = `${Date.now()}`;
  const emailA = `m2-e2e-a-${runSuffix}@cinematch.local`;
  const emailB = `m2-e2e-b-${runSuffix}@cinematch.local`;
  const subA = `user_m2_a_${runSuffix}`;
  const subB = `user_m2_b_${runSuffix}`;

  const TEST_GENRE_ID = 989001;
  const TEST_PROVIDER_ID = 989001;
  const TEST_TMDB_IDS = [9800001, 9800002, 9800003, 9800004, 9800005, 9800006, 9800007];
  const TEST_PERSON_TMDB_IDS = [9800010, 9800011];
  const TEST_FRANCHISE_TMDB_IDS = [9800020, 9800021];

  let userAId: string;
  let userBId: string;
  let accessTokenA: string;
  let accessTokenB: string;

  let movieActionId: number;
  let movieInterstellarId: number;
  let movie18Id: number;
  let movieNullAgeId: number;
  let movieBlockedPersonId: number;
  let seriesEndedId: number;
  let seriesReturningId: number;

  let visiblePersonId: number;
  let blockedPersonId: number;
  let visibleFranchiseId: number;
  let blockedFranchiseId: number;

  let s1Ep1Id: number;
  let s1Ep2Id: number;
  let s1Ep3UnairedId: number;
  let s2Ep1Id: number;
  let s0Ep1SpecialId: number;
  let retEp1Id: number;
  let retUnairedSeasonEpId: number;

  let createdSessionId: string;

  async function cleanupTestData() {
    const testUsers = await prisma.user.findMany({
      where: { email: { in: [emailA, emailB] } },
      select: { id: true },
    });
    const testUserIds = testUsers.map((u) => u.id);
    if (testUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: testUserIds } },
      });
    }

    const testContents = await prisma.content.findMany({
      where: { tmdbId: { in: TEST_TMDB_IDS } },
      select: { id: true },
    });
    const testContentIds = testContents.map((c) => c.id);
    if (testContentIds.length > 0) {
      await prisma.diaryEntry.deleteMany({ where: { contentId: { in: testContentIds } } });
      await prisma.activity.deleteMany({ where: { contentId: { in: testContentIds } } });
      await prisma.watchSession.deleteMany({ where: { contentId: { in: testContentIds } } });
      await prisma.userContent.deleteMany({ where: { contentId: { in: testContentIds } } });
      await prisma.userSeries.deleteMany({ where: { seriesId: { in: testContentIds } } });
      await prisma.content.deleteMany({ where: { id: { in: testContentIds } } });
    }

    await prisma.person.deleteMany({ where: { tmdbId: { in: TEST_PERSON_TMDB_IDS } } });
    await prisma.franchise.deleteMany({
      where: { tmdbCollectionId: { in: TEST_FRANCHISE_TMDB_IDS } },
    });
    await prisma.genre.deleteMany({ where: { id: TEST_GENRE_ID } });
    await prisma.streamingProvider.deleteMany({ where: { id: TEST_PROVIDER_ID } });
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

    // Provision User A and User B via Clerk RS256 + POST /auth/sync
    accessTokenA = await clerkHarness.signSessionToken({
      sub: subA,
      email: emailA,
      emailVerified: true,
      name: 'User A M2',
      username: `m2_user_a_${Date.now().toString().slice(-6)}`,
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
      name: 'User B M2',
      username: `m2_user_b_${Date.now().toString().slice(-6)}`,
    });
    const regB = await request(app.getHttpServer())
      .post('/api/v1/auth/sync')
      .set('Authorization', `Bearer ${accessTokenB}`)
      .expect(200);
    userBId = regB.body.id;

    // Seed catalog fixtures
    await prisma.genre.create({
      data: { id: TEST_GENRE_ID, name: 'Ação M2 E2E' },
    });
    await prisma.streamingProvider.create({
      data: { id: TEST_PROVIDER_ID, name: 'StreamM2', logoPath: '/m2.png' },
    });

    const pVisible = await prisma.person.create({
      data: { tmdbId: TEST_PERSON_TMDB_IDS[0], name: 'Christopher Nolan M2' },
    });
    visiblePersonId = pVisible.id;

    const pBlocked = await prisma.person.create({
      data: { tmdbId: TEST_PERSON_TMDB_IDS[1], name: 'Ator Bloqueado M2' },
    });
    blockedPersonId = pBlocked.id;

    const fVisible = await prisma.franchise.create({
      data: { tmdbCollectionId: TEST_FRANCHISE_TMDB_IDS[0], name: 'Saga Cósmica M2' },
    });
    visibleFranchiseId = fVisible.id;

    const fBlocked = await prisma.franchise.create({
      data: { tmdbCollectionId: TEST_FRANCHISE_TMDB_IDS[1], name: 'Franquia Bloqueada M2' },
    });
    blockedFranchiseId = fBlocked.id;

    const mAction = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: TEST_TMDB_IDS[0],
        originalTitle: 'Explosive Action M2',
        originalLanguage: 'en',
        originCountries: ['US'],
        releaseDate: new Date('2021-07-15T00:00:00.000Z'),
        releaseYear: 2021,
        status: 'RELEASED',
        runtimeMinutes: 115,
        tmdbRating: 7.9,
        tmdbPopularity: 85,
        effectiveBrAge: 14,
        translations: {
          create: {
            language: 'pt-BR',
            title: 'Ação Explosiva M2',
            overview: 'Uma missão secreta cheia de adrenalina e perseguições.',
          },
        },
        genres: { create: { genreId: TEST_GENRE_ID } },
        availability: {
          create: { providerId: TEST_PROVIDER_ID, country: 'BR', kind: 'SUBSCRIPTION' },
        },
        franchises: {
          create: {
            franchiseId: visibleFranchiseId,
            releaseOrder: 2,
            chronologicalOrder: 1,
            kind: 'PREQUEL',
          },
        },
      },
    });
    movieActionId = mAction.id;

    const mInterstellar = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: TEST_TMDB_IDS[1],
        originalTitle: 'Interstellar M2',
        originalLanguage: 'en',
        originCountries: ['US'],
        releaseDate: new Date('2014-11-06T00:00:00.000Z'),
        releaseYear: 2014,
        status: 'RELEASED',
        runtimeMinutes: 169,
        tmdbRating: 8.7,
        tmdbPopularity: 95,
        effectiveBrAge: 10,
        translations: {
          create: {
            language: 'pt-BR',
            title: 'Interestelar M2',
            overview: 'Exploradores viajam através de um buraco de minhoca no espaço.',
          },
        },
        credits: {
          create: { personId: visiblePersonId, role: 'DIRECTOR' },
        },
        franchises: {
          create: {
            franchiseId: visibleFranchiseId,
            releaseOrder: 1,
            chronologicalOrder: 2,
            kind: 'MAIN',
          },
        },
      },
    });
    movieInterstellarId = mInterstellar.id;

    const m18 = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: TEST_TMDB_IDS[2],
        originalTitle: 'Adult Action M2',
        originalLanguage: 'pt',
        originCountries: ['BR'],
        releaseDate: new Date('2022-02-01T00:00:00.000Z'),
        releaseYear: 2022,
        status: 'RELEASED',
        tmdbRating: 7.0,
        tmdbPopularity: 60,
        effectiveBrAge: 18,
        translations: {
          create: {
            language: 'pt-BR',
            title: 'Ação Proibida 18 M2',
            overview: 'Conteúdo adulto para testar filtro N7.',
          },
        },
      },
    });
    movie18Id = m18.id;

    const mNull = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: TEST_TMDB_IDS[3],
        originalTitle: 'Unknown Age Action M2',
        originalLanguage: 'en',
        originCountries: ['US'],
        releaseDate: new Date('2022-03-01T00:00:00.000Z'),
        releaseYear: 2022,
        status: 'RELEASED',
        tmdbRating: 6.5,
        tmdbPopularity: 50,
        effectiveBrAge: null,
        translations: {
          create: {
            language: 'pt-BR',
            title: 'Ação Sem Classificação M2',
            overview: 'Sem classificação indicativa.',
          },
        },
      },
    });
    movieNullAgeId = mNull.id;

    const mBlockedPerson = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: TEST_TMDB_IDS[4],
        originalTitle: 'Blocked Person Action M2',
        originalLanguage: 'en',
        originCountries: ['US'],
        releaseDate: new Date('2023-01-01T00:00:00.000Z'),
        releaseYear: 2023,
        status: 'RELEASED',
        effectiveBrAge: 12,
        translations: {
          create: {
            language: 'pt-BR',
            title: 'Ação com Ator Bloqueado M2',
          },
        },
        credits: { create: { personId: blockedPersonId, role: 'ACTOR' } },
        franchises: { create: { franchiseId: blockedFranchiseId, kind: 'MAIN' } },
      },
    });
    movieBlockedPersonId = mBlockedPerson.id;

    // Ended Series with Specials (Season 0), Season 1 (2 aired + 1 unaired), Season 2 (1 aired)
    const sEnded = await prisma.content.create({
      data: {
        type: 'SERIES',
        tmdbId: TEST_TMDB_IDS[5],
        originalTitle: 'Ended Series M2',
        originalLanguage: 'en',
        originCountries: ['US'],
        releaseDate: new Date('2020-01-10T00:00:00.000Z'),
        releaseYear: 2020,
        status: 'ENDED',
        effectiveBrAge: 14,
        translations: {
          create: {
            language: 'pt-BR',
            title: 'Série Finalizada M2',
            overview: 'Uma série completa para testar progresso.',
          },
        },
        series: {
          create: {
            numberOfSeasons: 2,
            numberOfEpisodes: 3,
            inProduction: false,
            lastAirDate: new Date('2022-05-01T00:00:00.000Z'),
            nextEpisodeAirDate: null,
          },
        },
      },
    });
    seriesEndedId = sEnded.id;

    const season0 = await prisma.season.create({
      data: {
        seriesId: seriesEndedId,
        seasonNumber: 0,
        name: 'Especiais',
        episodeCount: 1,
      },
    });
    const epSpecial = await prisma.episode.create({
      data: {
        seasonId: season0.id,
        episodeNumber: 1,
        name: 'Bastidores Especial',
        overview: 'Spoiler do especial',
        airDate: new Date('2020-12-20T00:00:00.000Z'),
        stillPath: '/special.jpg',
      },
    });
    s0Ep1SpecialId = epSpecial.id;

    const season1 = await prisma.season.create({
      data: {
        seriesId: seriesEndedId,
        seasonNumber: 1,
        name: 'Temporada 1',
        episodeCount: 3,
      },
    });
    const ep1 = await prisma.episode.create({
      data: {
        seasonId: season1.id,
        episodeNumber: 1,
        name: 'Piloto',
        overview: 'Segredo do Piloto',
        airDate: new Date('2020-01-10T00:00:00.000Z'),
        runtimeMinutes: 50,
        stillPath: '/s1e1.jpg',
        tmdbRating: 8.2,
      },
    });
    s1Ep1Id = ep1.id;

    const ep2 = await prisma.episode.create({
      data: {
        seasonId: season1.id,
        episodeNumber: 2,
        name: 'Reviravolta',
        overview: 'Grande spoiler do episódio 2!',
        airDate: new Date('2020-01-17T00:00:00.000Z'),
        runtimeMinutes: 48,
        stillPath: '/s1e2.jpg',
        tmdbRating: 8.5,
      },
    });
    s1Ep2Id = ep2.id;

    const ep3Unaired = await prisma.episode.create({
      data: {
        seasonId: season1.id,
        episodeNumber: 3,
        name: 'Episódio Futuro',
        overview: 'Ainda não exibido.',
        airDate: new Date('2099-01-01T00:00:00.000Z'),
        runtimeMinutes: 55,
        stillPath: '/s1e3.jpg',
      },
    });
    s1Ep3UnairedId = ep3Unaired.id;

    const season2 = await prisma.season.create({
      data: {
        seriesId: seriesEndedId,
        seasonNumber: 2,
        name: 'Temporada 2',
        episodeCount: 1,
      },
    });
    const s2Ep1 = await prisma.episode.create({
      data: {
        seasonId: season2.id,
        episodeNumber: 1,
        name: 'Gran Finale',
        overview: 'Final da série.',
        airDate: new Date('2022-05-01T00:00:00.000Z'),
        runtimeMinutes: 60,
        stillPath: '/s2e1.jpg',
        tmdbRating: 9.1,
      },
    });
    s2Ep1Id = s2Ep1.id;

    // Returning Series for auto-abandon & non-completion tests
    const sReturning = await prisma.content.create({
      data: {
        type: 'SERIES',
        tmdbId: TEST_TMDB_IDS[6],
        originalTitle: 'Returning Series M2',
        originalLanguage: 'en',
        originCountries: ['US'],
        releaseDate: new Date('2023-03-01T00:00:00.000Z'),
        releaseYear: 2023,
        status: 'RETURNING',
        effectiveBrAge: 12,
        translations: {
          create: {
            language: 'pt-BR',
            title: 'Série em Exibição M2',
          },
        },
        series: {
          create: {
            numberOfSeasons: 2,
            numberOfEpisodes: 2,
            inProduction: true,
          },
        },
      },
    });
    seriesReturningId = sReturning.id;

    const retS1 = await prisma.season.create({
      data: { seriesId: seriesReturningId, seasonNumber: 1, name: 'S1', episodeCount: 1 },
    });
    const retE1 = await prisma.episode.create({
      data: {
        seasonId: retS1.id,
        episodeNumber: 1,
        name: 'Start',
        airDate: new Date('2023-03-01T00:00:00.000Z'),
      },
    });
    retEp1Id = retE1.id;

    const retS2 = await prisma.season.create({
      data: { seriesId: seriesReturningId, seasonNumber: 2, name: 'S2', episodeCount: 1 },
    });
    const retE2 = await prisma.episode.create({
      data: {
        seasonId: retS2.id,
        episodeNumber: 1,
        name: 'Future Premiere',
        airDate: new Date('2099-06-01T00:00:00.000Z'),
      },
    });
    retUnairedSeasonEpId = retE2.id;
  });

  afterAll(async () => {
    await cleanupTestData();
    await app.close();
    await clerkHarness.close();
  });

  // =========================================================================
  // MODULE 4 — SEARCH
  // =========================================================================
  describe('Module 4 — Search (PostgreSQL Opção A, N7, Blocks, History, Saved)', () => {
    it('supports immutable_unaccent search ("Acao" matches "Ação Explosiva M2") and trigram typo ("Intestelar" matches "Interestelar M2")', async () => {
      const unaccentRes = await request(app.getHttpServer())
        .get('/api/v1/search')
        .query({ q: 'Acao Explosiva' })
        .expect(200);

      const unaccentIds = unaccentRes.body.items.map((i: { id: number }) => i.id);
      expect(unaccentIds).toContain(movieActionId);

      const typoRes = await request(app.getHttpServer())
        .get('/api/v1/search')
        .query({ q: 'Intestelar M2' })
        .expect(200);

      const typoIds = typoRes.body.items.map((i: { id: number }) => i.id);
      expect(typoIds).toContain(movieInterstellarId);
    });

    it('matches FTS on overview ("buraco de minhoca"), Person.name, and Franchise.name', async () => {
      const ftsRes = await request(app.getHttpServer())
        .get('/api/v1/search')
        .query({ q: 'buraco minhoca' })
        .expect(200);
      expect(ftsRes.body.items.map((i: { id: number }) => i.id)).toContain(
        movieInterstellarId,
      );

      const personRes = await request(app.getHttpServer())
        .get('/api/v1/search')
        .query({ q: 'Christopher Nolan M2' })
        .expect(200);
      expect(personRes.body.items.map((i: { id: number }) => i.id)).toContain(
        movieInterstellarId,
      );
      expect(personRes.body.people.map((p: { id: number }) => p.id)).toContain(
        visiblePersonId,
      );

      const franchiseRes = await request(app.getHttpServer())
        .get('/api/v1/search')
        .query({ q: 'Saga Cosmica M2' })
        .expect(200);
      expect(franchiseRes.body.franchises.map((f: { id: number }) => f.id)).toContain(
        visibleFranchiseId,
      );
      expect(franchiseRes.body.items.map((i: { id: number }) => i.id)).toEqual(
        expect.arrayContaining([movieActionId, movieInterstellarId]),
      );
    });

    it('applies combined filters (genreIds, providerIds, country, yearFrom/To, minTmdbRating, maxBrAge conservative)', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/search')
        .query({
          type: 'MOVIE',
          genreIds: String(TEST_GENRE_ID),
          providerIds: String(TEST_PROVIDER_ID),
          country: 'US',
          yearFrom: 2020,
          yearTo: 2022,
          minTmdbRating: 7.5,
          maxBrAge: 14,
        })
        .expect(200);

      expect(res.body.items.map((i: { id: number }) => i.id)).toEqual([movieActionId]);

      // Anonymous conservative maxBrAge=14 MUST exclude movie18Id and movieNullAgeId
      const ageRes = await request(app.getHttpServer())
        .get('/api/v1/search')
        .query({ q: 'Acao', maxBrAge: 14 })
        .expect(200);
      const ageIds = ageRes.body.items.map((i: { id: number }) => i.id);
      expect(ageIds).toContain(movieActionId);
      expect(ageIds).not.toContain(movie18Id);
      expect(ageIds).not.toContain(movieNullAgeId);
    });

    it('enforces UserSettings BR age limit and BlockedEntity across search, suggestions, person, and franchise', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/settings')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ maxCertificationMovie: 14 })
        .expect(200);

      await request(app.getHttpServer())
        .post('/api/v1/settings/blocks')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ target: 'PERSON', targetId: blockedPersonId })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/v1/settings/blocks')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ target: 'FRANCHISE', targetId: blockedFranchiseId })
        .expect(201);

      const searchRes = await request(app.getHttpServer())
        .get('/api/v1/search')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .query({ q: 'Acao' })
        .expect(200);

      const ids = searchRes.body.items.map((i: { id: number }) => i.id);
      expect(ids).toContain(movieActionId);
      expect(ids).not.toContain(movie18Id);
      expect(ids).not.toContain(movieNullAgeId);
      expect(ids).not.toContain(movieBlockedPersonId);

      // Suggestions
      const sugRes = await request(app.getHttpServer())
        .get('/api/v1/search/suggestions')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .query({ q: 'Bloquead' })
        .expect(200);
      expect(sugRes.body.people.map((p: { id: number }) => p.id)).not.toContain(
        blockedPersonId,
      );
      expect(sugRes.body.franchises.map((f: { id: number }) => f.id)).not.toContain(
        blockedFranchiseId,
      );
      expect(sugRes.body.contents.map((c: { id: number }) => c.id)).not.toContain(
        movieBlockedPersonId,
      );

      // Person & Franchise details
      const personRes = await request(app.getHttpServer())
        .get(`/api/v1/search/people/${visiblePersonId}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(personRes.body.name).toBe('Christopher Nolan M2');
      expect(personRes.body.filmography.map((c: { id: number }) => c.id)).toContain(
        movieInterstellarId,
      );

      const franchiseRes = await request(app.getHttpServer())
        .get(`/api/v1/search/franchises/${visibleFranchiseId}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(franchiseRes.body.contents.map((c: { content: { id: number } }) => c.content.id)).toEqual([
        movieInterstellarId, // releaseOrder 1
        movieActionId, // releaseOrder 2
      ]);
    });

    it('manages SearchHistory and SavedSearch with owner isolation', async () => {
      // Trigger history persistence
      await request(app.getHttpServer())
        .get('/api/v1/search')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .query({ q: 'Interestelar', saveHistory: 'true' })
        .expect(200);

      await request(app.getHttpServer())
        .get('/api/v1/search')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .query({ q: 'Ignorado', saveHistory: 'false' })
        .expect(200);

      const histRes = await request(app.getHttpServer())
        .get('/api/v1/search/history')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(histRes.body.items.some((h: { query: string }) => h.query === 'Interestelar')).toBe(
        true,
      );
      expect(histRes.body.items.some((h: { query: string }) => h.query === 'Ignorado')).toBe(
        false,
      );

      const historyId = histRes.body.items[0].id;
      // User B cannot delete User A's history item
      await request(app.getHttpServer())
        .delete(`/api/v1/search/history/${historyId}`)
        .set('Authorization', `Bearer ${accessTokenB}`)
        .expect(404);

      await request(app.getHttpServer())
        .delete(`/api/v1/search/history/${historyId}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      await request(app.getHttpServer())
        .delete('/api/v1/search/history')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      const histAfterClear = await request(app.getHttpServer())
        .get('/api/v1/search/history')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(histAfterClear.body.items).toHaveLength(0);

      // Saved searches CRUD
      const savedCreated = await request(app.getHttpServer())
        .post('/api/v1/search/saved')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          name: 'Ficção Top',
          query: 'Interestelar',
          filters: { minTmdbRating: 8 },
        })
        .expect(201);

      const savedList = await request(app.getHttpServer())
        .get('/api/v1/search/saved')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(savedList.body.items.map((s: { id: string }) => s.id)).toContain(
        savedCreated.body.id,
      );

      await request(app.getHttpServer())
        .delete(`/api/v1/search/saved/${savedCreated.body.id}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
    });
  });

  // =========================================================================
  // MODULE 6 — SERIES, SEASONS & EPISODES
  // =========================================================================
  describe('Module 6 — Series, Seasons & Episodes (N2, N4, T6, RF009, Strict Spoiler)', () => {
    it('enforces strictSpoilerProtection, excludes specials/unaired from counts, and blocks RF009 unaired episode watch', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/settings')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ strictSpoilerProtection: true })
        .expect(200);

      const initial = await request(app.getHttpServer())
        .get(`/api/v1/series/${seriesEndedId}/progress`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      expect(initial.body.strictSpoilerProtection).toBe(true);
      expect(initial.body.totalAiredEpisodes).toBe(3); // s1e1, s1e2, s2e1 (excludes s0e1 special & s1e3 unaired)
      expect(initial.body.watchedEpisodesCount).toBe(0);
      expect(initial.body.completionPercent).toBe(0);
      expect(initial.body.nextEpisode.id).toBe(s1Ep1Id);

      // Strict spoiler protection hides overview/stillPath of unwatched episodes
      const s1 = initial.body.seasons.find((s: { seasonNumber: number }) => s.seasonNumber === 1);
      expect(s1.episodes[0].spoilerHidden).toBe(true);
      expect(s1.episodes[0].overview).toBeNull();
      expect(s1.episodes[0].stillPath).toBeNull();

      // RF009: cannot mark unaired episode watched
      await request(app.getHttpServer())
        .put(`/api/v1/series/${seriesEndedId}/episodes/${s1Ep3UnairedId}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ watched: true })
        .expect(400);

      // Mark s1Ep1 watched with rating 4 -> reveals spoiler for ep1, keeps ep2 hidden
      const afterEp1 = await request(app.getHttpServer())
        .put(`/api/v1/series/${seriesEndedId}/episodes/${s1Ep1Id}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ watched: true, rating: 4, comment: 'Excelente começo!' })
        .expect(200);

      expect(afterEp1.body.userStatus).toBe('WATCHING');
      expect(afterEp1.body.watchedEpisodesCount).toBe(1);
      expect(afterEp1.body.nextEpisode.id).toBe(s1Ep2Id);

      const s1After = afterEp1.body.seasons.find((s: { seasonNumber: number }) => s.seasonNumber === 1);
      expect(s1After.episodes[0].spoilerHidden).toBe(false);
      expect(s1After.episodes[0].overview).toBe('Segredo do Piloto');
      expect(s1After.episodes[0].stillPath).toBe('/s1e1.jpg');
      expect(s1After.episodes[1].spoilerHidden).toBe(true);
      expect(s1After.episodes[1].overview).toBeNull();
      expect(s1After.effectiveRating).toBe(4);
    });

    it('computes N2 manual season rating and series effective rating, and supports mark-watched / unmark / mark-up-to', async () => {
      // Set manual rating for Season 2 -> 5 (S1 has ep1=4, S2 has manual=5 => effectiveSeriesRating = 4.5)
      const rated = await request(app.getHttpServer())
        .put(`/api/v1/series/${seriesEndedId}/seasons/2/rating`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ rating: 5 })
        .expect(200);

      const s2 = rated.body.seasons.find((s: { seasonNumber: number }) => s.seasonNumber === 2);
      expect(s2.userRating).toBe(5);
      expect(s2.effectiveRating).toBe(5);
      expect(rated.body.effectiveSeriesRating).toBe(4.5);

      // Mark Season 1 watched (marks s1Ep2Id, skips unaired s1Ep3UnairedId)
      const s1Marked = await request(app.getHttpServer())
        .post(`/api/v1/series/${seriesEndedId}/seasons/1/mark-watched`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(s1Marked.body.watchedEpisodesCount).toBe(2);
      expect(s1Marked.body.nextEpisode.id).toBe(s2Ep1Id);

      // Unmark Season 1
      const s1Unmarked = await request(app.getHttpServer())
        .delete(`/api/v1/series/${seriesEndedId}/seasons/1/mark-watched`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(s1Unmarked.body.watchedEpisodesCount).toBe(0);
      expect(s1Unmarked.body.nextEpisode.id).toBe(s1Ep1Id);

      // Mark up to s2Ep1Id -> marks s1Ep1, s1Ep2, s2Ep1; since seriesEndedId is ENDED, transitions to COMPLETED!
      const completed = await request(app.getHttpServer())
        .post(`/api/v1/series/${seriesEndedId}/episodes/${s2Ep1Id}/mark-up-to`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
      expect(completed.body.watchedEpisodesCount).toBe(3);
      expect(completed.body.completionPercent).toBe(100);
      expect(completed.body.userStatus).toBe('COMPLETED');
      expect(completed.body.nextEpisode).toBeNull();

      // Verify UserContent.isWatched synced
      const uc = await prisma.userContent.findUnique({
        where: { userId_contentId: { userId: userAId, contentId: seriesEndedId } },
      });
      expect(uc?.isWatched).toBe(true);

      // Unaired season mark-watched on seriesReturningId season 2 returns 400
      await request(app.getHttpServer())
        .post(`/api/v1/series/${seriesReturningId}/seasons/2/mark-watched`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(400);
      expect(retUnairedSeasonEpId).toBeGreaterThan(0);
    });

    it('supports PATCH /status and auto-abandon trigger (T6) on GET /series', async () => {
      // Mark returning series WATCHING via episode
      await request(app.getHttpServer())
        .put(`/api/v1/series/${seriesReturningId}/episodes/${retEp1Id}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ watched: true })
        .expect(200);

      // Configure abandonAfterDays = 10 and backdate lastInteractionAt to 15 days ago
      await request(app.getHttpServer())
        .patch('/api/v1/settings')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ abandonAfterDays: 10 })
        .expect(200);

      const fifteenDaysAgo = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);
      await prisma.userSeries.update({
        where: { userId_seriesId: { userId: userAId, seriesId: seriesReturningId } },
        data: { lastInteractionAt: fifteenDaysAgo },
      });

      const listRes = await request(app.getHttpServer())
        .get('/api/v1/series')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .query({ status: 'ALL' })
        .expect(200);

      expect(listRes.body.counts.COMPLETED).toBe(1);
      expect(listRes.body.counts.ABANDONED).toBe(1);

      const abandonedItem = listRes.body.items.find(
        (i: { content: { id: number } }) => i.content.id === seriesReturningId,
      );
      expect(abandonedItem.status).toBe('ABANDONED');
      expect(abandonedItem.statusSource).toBe('SYSTEM');
      expect(abandonedItem.abandonedAt).not.toBeNull();

      // User manually sets status to PAUSED
      const pausedRes = await request(app.getHttpServer())
        .patch(`/api/v1/series/${seriesReturningId}/status`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ status: 'PAUSED', notifyNewEpisodes: false })
        .expect(200);

      expect(pausedRes.body.userStatus).toBe('PAUSED');
      expect(pausedRes.body.statusSource).toBe('USER');
      expect(pausedRes.body.notifyNewEpisodes).toBe(false);
    });
  });

  // =========================================================================
  // MODULE 7 — TIMELINE & DIARY
  // =========================================================================
  describe('Module 7 — Timeline & Diary (N3 Soft Delete, Session Linkage, FTS unaccent)', () => {
    it('lists timeline with filters and soft-deletes/restores activities (N3)', async () => {
      // Create a WatchSession for movieActionId so we have MOVIE_SESSION activity + sessionId
      const sessionRes = await request(app.getHttpServer())
        .post(`/api/v1/library/${movieActionId}/sessions`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          status: 'FINISHED',
          watchedAt: '2026-11-20T21:00:00.000Z',
          hasTime: true,
          rating: 5,
          note: 'Sessão IMAX!',
        })
        .expect(201);
      createdSessionId = sessionRes.body.session.id;

      const tlRes = await request(app.getHttpServer())
        .get('/api/v1/timeline')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .query({ type: 'MOVIE_SESSION', contentId: movieActionId })
        .expect(200);

      expect(tlRes.body.total).toBe(1);
      const actId = tlRes.body.items[0].id;
      expect(tlRes.body.items[0].sessionId).toBe(createdSessionId);
      expect(tlRes.body.items[0].content.id).toBe(movieActionId);

      // User B cannot soft-delete User A's activity
      await request(app.getHttpServer())
        .delete(`/api/v1/timeline/${actId}`)
        .set('Authorization', `Bearer ${accessTokenB}`)
        .expect(404);

      // Soft delete by User A
      await request(app.getHttpServer())
        .delete(`/api/v1/timeline/${actId}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      // Hidden by default
      const afterDel = await request(app.getHttpServer())
        .get('/api/v1/timeline')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .query({ type: 'MOVIE_SESSION', contentId: movieActionId })
        .expect(200);
      expect(afterDel.body.total).toBe(0);

      // Visible when includeDeleted=true
      const withDel = await request(app.getHttpServer())
        .get('/api/v1/timeline')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .query({ type: 'MOVIE_SESSION', contentId: movieActionId, includeDeleted: 'true' })
        .expect(200);
      expect(withDel.body.total).toBe(1);
      expect(withDel.body.items[0].deletedAt).not.toBeNull();

      // Restore activity
      await request(app.getHttpServer())
        .post(`/api/v1/timeline/${actId}/restore`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);
    });

    it('creates, updates, searches with PostgreSQL FTS + immutable_unaccent, and soft-deletes DiaryEntry', async () => {
      // User B cannot link User A's sessionId
      await request(app.getHttpServer())
        .post('/api/v1/diary')
        .set('Authorization', `Bearer ${accessTokenB}`)
        .send({ body: 'Tentativa indevida', sessionId: createdSessionId })
        .expect(404);

      const entry1 = await request(app.getHttpServer())
        .post('/api/v1/diary')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          body: 'Ficção científica emocionante com trilha sonora inesquecível!',
          entryDate: '2026-11-20',
          contentId: movieActionId,
          sessionId: createdSessionId,
        })
        .expect(201);

      expect(entry1.body.sessionId).toBe(createdSessionId);
      expect(entry1.body.content.id).toBe(movieActionId);

      await request(app.getHttpServer())
        .post('/api/v1/diary')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          body: 'Comédia romântica leve de domingo.',
          entryDate: '2026-11-22',
        })
        .expect(201);

      // FTS search without accents ("ficcao") matches "Ficção"
      const ftsNoAccent = await request(app.getHttpServer())
        .get('/api/v1/diary')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .query({ q: 'ficcao inesquecivel' })
        .expect(200);
      expect(ftsNoAccent.body.total).toBe(1);
      expect(ftsNoAccent.body.items[0].id).toBe(entry1.body.id);

      // FTS search with accents ("emoção" / "emocionante")
      const ftsAccent = await request(app.getHttpServer())
        .get('/api/v1/diary')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .query({ q: 'ficção' })
        .expect(200);
      expect(ftsAccent.body.total).toBe(1);

      // Update entry
      const patched = await request(app.getHttpServer())
        .patch(`/api/v1/diary/${entry1.body.id}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ body: 'Aventura épica e emocionante revisada!' })
        .expect(200);
      expect(patched.body.body).toBe('Aventura épica e emocionante revisada!');

      // Soft delete entry
      await request(app.getHttpServer())
        .delete(`/api/v1/diary/${entry1.body.id}`)
        .set('Authorization', `Bearer ${accessTokenA}`)
        .expect(200);

      const afterDelete = await request(app.getHttpServer())
        .get('/api/v1/diary')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .query({ q: 'epica' })
        .expect(200);
      expect(afterDelete.body.total).toBe(0);
    });
  });
});
