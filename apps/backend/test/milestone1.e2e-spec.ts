import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import helmet from 'helmet';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { TmdbClient } from '../src/modules/catalog/tmdb.client';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Milestone 1 Backend (e2e - PostgreSQL 16 real)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tmdbClient: TmdbClient;

  const runSuffix = `${Date.now()}`;
  const emailA = `m1-e2e-a-${runSuffix}@cinematch.local`;
  const emailB = `m1-e2e-b-${runSuffix}@cinematch.local`;
  const passwordA = 'SenhaForte123!';
  const newPasswordA = 'NovaSenhaForte456!';
  const passwordB = 'SenhaUserB123!';

  const TEST_GENRE_ID = 999001;
  const TEST_PROVIDER_ID = 999001;
  const TEST_TMDB_IDS = [9900001, 9900002, 9900003, 9900004, 9900005, 9900006, 9900007];
  const TEST_PERSON_TMDB_ID = 9900010;
  const TEST_FRANCHISE_TMDB_ID = 9900020;

  let userAId: string;
  let userBId: string;
  let accessTokenA: string;
  let refreshTokenA: string;
  let accessTokenB: string;

  let movie14Id: number;
  let movieNullAgeId: number;
  let movie18Id: number;
  let movieUnreleasedId: number;
  let movieBlockedPersonId: number;
  let movieBlockedFranchiseId: number;
  let series14Id: number;

  let testPersonId: number;
  let testFranchiseId: number;

  let createdRoomIds: string[] = [];

  async function cleanupTestData() {
    if (createdRoomIds.length > 0) {
      await prisma.coopRoom.deleteMany({
        where: { id: { in: createdRoomIds } },
      });
      createdRoomIds = [];
    }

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
      await prisma.coopRoundContent.deleteMany({
        where: { contentId: { in: testContentIds } },
      });
      await prisma.userContent.deleteMany({
        where: { contentId: { in: testContentIds } },
      });
      await prisma.watchSession.deleteMany({
        where: { contentId: { in: testContentIds } },
      });
      await prisma.swipe.deleteMany({
        where: { contentId: { in: testContentIds } },
      });
      await prisma.activity.deleteMany({
        where: { contentId: { in: testContentIds } },
      });
      await prisma.userReleaseAlert.deleteMany({
        where: { contentId: { in: testContentIds } },
      });
      await prisma.content.deleteMany({
        where: { id: { in: testContentIds } },
      });
    }

    await prisma.person.deleteMany({ where: { tmdbId: TEST_PERSON_TMDB_ID } });
    await prisma.franchise.deleteMany({ where: { tmdbCollectionId: TEST_FRANCHISE_TMDB_ID } });
    await prisma.genre.deleteMany({ where: { id: TEST_GENRE_ID } });
    await prisma.streamingProvider.deleteMany({ where: { id: TEST_PROVIDER_ID } });
  }

  beforeAll(async () => {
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

    // Ensure tests never hit external TMDB HTTP endpoints unpredictably
    jest.spyOn(tmdbClient, 'isConfigured').mockReturnValue(false);

    await cleanupTestData();

    // Seed deterministic catalog fixtures
    await prisma.genre.create({
      data: { id: TEST_GENRE_ID, name: 'Ficção Científica E2E' },
    });
    await prisma.streamingProvider.create({
      data: { id: TEST_PROVIDER_ID, name: 'CineStream BR E2E', logoPath: '/logo.png' },
    });

    const person = await prisma.person.create({
      data: { tmdbId: TEST_PERSON_TMDB_ID, name: 'Diretor Bloqueado E2E' },
    });
    testPersonId = person.id;

    const franchise = await prisma.franchise.create({
      data: { tmdbCollectionId: TEST_FRANCHISE_TMDB_ID, name: 'Franquia E2E' },
    });
    testFranchiseId = franchise.id;

    const m14 = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: TEST_TMDB_IDS[0],
        imdbId: `tt9900001${runSuffix.slice(-4)}`,
        originalTitle: 'Origin Movie 14',
        originCountries: ['US'],
        releaseDate: new Date('2020-05-10T00:00:00.000Z'),
        releaseYear: 2020,
        status: 'RELEASED',
        runtimeMinutes: 120,
        tmdbRating: 8.1,
        tmdbVoteCount: 1500,
        tmdbPopularity: 95,
        imdbRating: 8.0,
        effectiveBrAge: 14,
        translations: {
          create: { language: 'pt-BR', title: 'Filme Ação 14', overview: 'Sinopse 14' },
        },
        genres: { create: { genreId: TEST_GENRE_ID } },
        certifications: {
          create: { country: 'US', certification: 'PG-13', brEquivalentAge: 14 },
        },
        franchises: { create: { franchiseId: testFranchiseId, kind: 'MAIN' } },
      },
    });
    movie14Id = m14.id;

    const mNull = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: TEST_TMDB_IDS[1],
        originalTitle: 'Unknown Age Movie',
        originCountries: ['JP'],
        releaseDate: new Date('2019-02-01T00:00:00.000Z'),
        releaseYear: 2019,
        status: 'RELEASED',
        runtimeMinutes: 98,
        tmdbRating: 7.5,
        tmdbVoteCount: 500,
        tmdbPopularity: 80,
        effectiveBrAge: null,
        translations: {
          create: { language: 'pt-BR', title: 'Filme Idade Desconhecida', overview: 'Sem selo' },
        },
        genres: { create: { genreId: TEST_GENRE_ID } },
      },
    });
    movieNullAgeId = mNull.id;

    const m18 = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: TEST_TMDB_IDS[2],
        originalTitle: 'Adult Movie 18',
        originCountries: ['BR'],
        releaseDate: new Date('2021-08-15T00:00:00.000Z'),
        releaseYear: 2021,
        status: 'RELEASED',
        runtimeMinutes: 110,
        tmdbRating: 7.9,
        tmdbVoteCount: 900,
        tmdbPopularity: 85,
        effectiveBrAge: 18,
        translations: {
          create: { language: 'pt-BR', title: 'Filme Adulto 18', overview: 'Selo 18' },
        },
        genres: { create: { genreId: TEST_GENRE_ID } },
        certifications: {
          create: { country: 'BR', certification: '18', brEquivalentAge: 18 },
        },
      },
    });
    movie18Id = m18.id;

    const mFuture = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: TEST_TMDB_IDS[3],
        originalTitle: 'Future Movie 2099',
        originCountries: ['US'],
        releaseDate: new Date('2099-12-01T00:00:00.000Z'),
        releaseYear: 2099,
        status: 'PLANNED',
        runtimeMinutes: 130,
        tmdbRating: 0,
        tmdbVoteCount: 0,
        tmdbPopularity: 60,
        effectiveBrAge: 12,
        translations: {
          create: { language: 'pt-BR', title: 'Filme Futuro', overview: 'Ainda não lançado' },
        },
        genres: { create: { genreId: TEST_GENRE_ID } },
      },
    });
    movieUnreleasedId = mFuture.id;

    const mPerson = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: TEST_TMDB_IDS[4],
        originalTitle: 'Blocked Person Movie',
        originCountries: ['US'],
        releaseDate: new Date('2018-04-04T00:00:00.000Z'),
        releaseYear: 2018,
        status: 'RELEASED',
        runtimeMinutes: 105,
        tmdbRating: 7.2,
        tmdbVoteCount: 400,
        tmdbPopularity: 70,
        effectiveBrAge: 10,
        translations: {
          create: { language: 'pt-BR', title: 'Filme Pessoa Bloqueada', overview: 'Teste' },
        },
        genres: { create: { genreId: TEST_GENRE_ID } },
        credits: {
          create: { personId: testPersonId, role: 'DIRECTOR' },
        },
      },
    });
    movieBlockedPersonId = mPerson.id;

    const mFranchise2 = await prisma.content.create({
      data: {
        type: 'MOVIE',
        tmdbId: TEST_TMDB_IDS[5],
        originalTitle: 'Franchise Sequel',
        originCountries: ['US'],
        releaseDate: new Date('2022-06-06T00:00:00.000Z'),
        releaseYear: 2022,
        status: 'RELEASED',
        runtimeMinutes: 125,
        tmdbRating: 8.3,
        tmdbVoteCount: 2000,
        tmdbPopularity: 92,
        effectiveBrAge: 12,
        translations: {
          create: { language: 'pt-BR', title: 'Franquia Sequência', overview: 'Continuação' },
        },
        genres: { create: { genreId: TEST_GENRE_ID } },
        franchises: { create: { franchiseId: testFranchiseId, kind: 'SEQUEL' } },
      },
    });
    movieBlockedFranchiseId = mFranchise2.id;

    const s14 = await prisma.content.create({
      data: {
        type: 'SERIES',
        tmdbId: TEST_TMDB_IDS[6],
        originalTitle: 'Test Series 14',
        originCountries: ['US'],
        releaseDate: new Date('2020-01-10T00:00:00.000Z'),
        releaseYear: 2020,
        status: 'RETURNING',
        runtimeMinutes: 45,
        tmdbRating: 8.5,
        tmdbVoteCount: 3000,
        tmdbPopularity: 99,
        effectiveBrAge: 14,
        translations: {
          create: { language: 'pt-BR', title: 'Série Teste 14', overview: 'Série E2E' },
        },
        genres: { create: { genreId: TEST_GENRE_ID } },
        series: {
          create: {
            numberOfSeasons: 1,
            numberOfEpisodes: 2,
            inProduction: true,
          },
        },
      },
    });
    series14Id = s14.id;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await cleanupTestData();
    await app.close();
  });

  it('1. Auth: register cria User, UserSettings, TasteProfile(GENERAL), 6 NotificationPreference desabilitadas e RefreshToken hash', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: emailA,
        username: `m1_user_a_${runSuffix.slice(-6)}`,
        password: passwordA,
        displayName: 'Usuário Teste A',
        timeZone: 'America/Sao_Paulo',
      })
      .expect(201);

    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.refreshToken).toEqual(expect.any(String));
    expect(res.body.user.email).toBe(emailA);
    expect(res.body.user.displayName).toBe('Usuário Teste A');

    userAId = res.body.user.id;
    accessTokenA = res.body.accessToken;
    refreshTokenA = res.body.refreshToken;

    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: userAId } });
    expect(dbUser.passwordHash).toBeTruthy();
    expect(dbUser.passwordHash).not.toBe(passwordA);
    expect(await bcrypt.compare(passwordA, dbUser.passwordHash!)).toBe(true);

    const settings = await prisma.userSettings.findUnique({ where: { userId: userAId } });
    expect(settings).not.toBeNull();

    const generalProfile = await prisma.tasteProfile.findFirst({
      where: { userId: userAId, kind: 'GENERAL' },
    });
    expect(generalProfile).not.toBeNull();

    const notifPrefs = await prisma.notificationPreference.findMany({
      where: { userId: userAId },
    });
    expect(notifPrefs).toHaveLength(6);
    expect(notifPrefs.every((p) => p.enabled === false)).toBe(true);

    const expectedHash = createHash('sha256').update(refreshTokenA).digest('hex');
    const storedRefresh = await prisma.refreshToken.findUnique({
      where: { tokenHash: expectedHash },
    });
    expect(storedRefresh).not.toBeNull();
    expect(storedRefresh?.revokedAt).toBeNull();

    // Duplicate email returns 409
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: emailA,
        username: `m1_dup_${runSuffix.slice(-6)}`,
        password: passwordA,
      })
      .expect(409);

    // Register User B for Coop tests later
    const resB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: emailB,
        username: `m1_user_b_${runSuffix.slice(-6)}`,
        password: passwordB,
        displayName: 'Usuário Teste B',
      })
      .expect(201);
    userBId = resB.body.user.id;
    accessTokenB = resB.body.accessToken;
  });

  it('2. Auth: login, rotação atômica de refresh token (reuso retorna 401), profile e logout', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: emailA, password: 'wrong-password' })
      .expect(401);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: emailA, password: passwordA })
      .expect(200);

    const firstRefresh = loginRes.body.refreshToken as string;

    // Rotate refresh token
    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: firstRefresh })
      .expect(200);

    const rotatedRefresh = refreshRes.body.refreshToken as string;
    expect(rotatedRefresh).not.toBe(firstRefresh);
    accessTokenA = refreshRes.body.accessToken;
    refreshTokenA = rotatedRefresh;

    // Reuse old refresh token must fail with 401
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: firstRefresh })
      .expect(401);

    // Profile GET & PATCH
    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);
    expect(meRes.body.email).toBe(emailA);

    await request(app.getHttpServer())
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ timeZone: 'Invalid/Timezone' })
      .expect(400);

    const patchMe = await request(app.getHttpServer())
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ displayName: 'Nome Atualizado', timeZone: 'America/Fortaleza' })
      .expect(200);
    expect(patchMe.body.displayName).toBe('Nome Atualizado');
    expect(patchMe.body.timeZone).toBe('America/Fortaleza');

    // Logout revokes token
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .send({ refreshToken: rotatedRefresh })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rotatedRefresh })
      .expect(401);
  });

  it('3. Auth N1/S4: forgot-password genérico e reset-password atômico de uso único revoga refresh tokens', async () => {
    // Re-login to get an active refresh token before password reset
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: emailA, password: passwordA })
      .expect(200);
    const activeRefreshBeforeReset = loginRes.body.refreshToken as string;

    const forgotRes = await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: emailA })
      .expect(200);
    expect(forgotRes.body.ok).toBe(true);
    expect(forgotRes.body.token).toBeUndefined();

    // Unknown email returns identical 200 shape
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'nao-existe@cinematch.local' })
      .expect(200);

    // Verify PasswordResetToken row was persisted
    const resetRows = await prisma.passwordResetToken.findMany({
      where: { userId: userAId, usedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    expect(resetRows.length).toBeGreaterThanOrEqual(1);

    // Simulate delivering a known raw token matching SHA-256 hash in DB
    const rawResetToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawResetToken).digest('hex');
    await prisma.passwordResetToken.update({
      where: { id: resetRows[0].id },
      data: { tokenHash },
    });

    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token: rawResetToken, newPassword: newPasswordA })
      .expect(200);

    // Single-use: second attempt with same token must fail
    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token: rawResetToken, newPassword: 'OutraSenha999!' })
      .expect(400);

    // Active refresh tokens were revoked on password reset
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: activeRefreshBeforeReset })
      .expect(401);

    // Login with new password succeeds
    const loginNew = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: emailA, password: newPasswordA })
      .expect(200);
    accessTokenA = loginNew.body.accessToken;
    refreshTokenA = loginNew.body.refreshToken;
  });

  it('4. Settings N7/S3: valida escala BR, intervalos, gêneros, provedores, notificações e bloqueios', async () => {
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ maxCertificationMovie: 13 })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ skipReappearDays: 0 })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ minExternalRating: 11 })
      .expect(400);

    const validPatch = await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({
        maxCertificationMovie: 14,
        maxCertificationSeries: 16,
        skipReappearDays: 5,
        abandonAfterDays: 60,
        minExternalRating: 6.5,
        promptRatingAfterWatched: true,
      })
      .expect(200);
    expect(validPatch.body.maxCertificationMovie).toBe(14);
    expect(validPatch.body.promptRatingAfterWatched).toBe(true);

    await request(app.getHttpServer())
      .put('/api/v1/settings/genres')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ items: [{ genreId: TEST_GENRE_ID, mode: 'EXPLORE' }] })
      .expect(200);

    await request(app.getHttpServer())
      .put('/api/v1/settings/providers')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ providerIds: [TEST_PROVIDER_ID] })
      .expect(200);

    await request(app.getHttpServer())
      .put('/api/v1/settings/notifications')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({
        preferences: [{ category: 'COOP', enabled: true, frequency: 'INSTANT' }],
      })
      .expect(200);

    // Create & delete a temporary block
    const blockRes = await request(app.getHttpServer())
      .post('/api/v1/settings/blocks')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ target: 'CONTENT', targetId: movie18Id })
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/api/v1/settings/blocks/${blockRes.body.id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);

    // Block testPersonId for discovery exclusion test
    await request(app.getHttpServer())
      .post('/api/v1/settings/blocks')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ target: 'PERSON', targetId: testPersonId })
      .expect(201);

    const getSettings = await request(app.getHttpServer())
      .get('/api/v1/settings')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);
    expect(getSettings.body.genrePreferences).toHaveLength(1);
    expect(getSettings.body.streamingProviders).toHaveLength(1);
    expect(getSettings.body.blockedEntities).toHaveLength(1);
  });

  it('5. Catalog: genres, providers, fallback de sync no cache DB, detalhes, compare e related', async () => {
    const genresRes = await request(app.getHttpServer())
      .get('/api/v1/contents/genres')
      .expect(200);
    expect(genresRes.body.items.some((g: { id: number }) => g.id === TEST_GENRE_ID)).toBe(true);

    const providersRes = await request(app.getHttpServer())
      .get('/api/v1/contents/providers')
      .expect(200);
    expect(providersRes.body.items.some((p: { id: number }) => p.id === TEST_PROVIDER_ID)).toBe(
      true,
    );

    // Graceful DB fallback when TMDB is offline/unconfigured
    const syncFallback = await request(app.getHttpServer())
      .post(`/api/v1/contents/sync/tmdb/MOVIE/${TEST_TMDB_IDS[0]}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(201);
    expect(syncFallback.body.id).toBe(movie14Id);
    expect(syncFallback.body.syncSource).toBe('DB_CACHE_FALLBACK');

    // Individual release alert flag on detail endpoint
    await prisma.userReleaseAlert.create({
      data: { userId: userAId, contentId: movieUnreleasedId },
    });
    const detailFuture = await request(app.getHttpServer())
      .get(`/api/v1/contents/${movieUnreleasedId}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);
    expect(detailFuture.body.releaseAlertActive).toBe(true);
    expect(detailFuture.body.effectiveBrAge).toBe(12);

    const compareRes = await request(app.getHttpServer())
      .get(`/api/v1/contents/compare?ids=${movie14Id},${series14Id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);
    expect(compareRes.body.items).toHaveLength(2);

    const relatedRes = await request(app.getHttpServer())
      .get(`/api/v1/contents/${movie14Id}/related`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);
    expect(
      relatedRes.body.sections.byFranchise.some((c: { id: number }) => c.id === movieBlockedFranchiseId),
    ).toBe(true);
  });

  it('6. Discovery D1/N7/RF009: prévia pública sem token, filtro conservador BR, bloqueios, swipe, skip e undo', async () => {
    // Public preview without Authorization header works on GET /discovery, while POST swipe/undo require auth
    const publicDiscRes = await request(app.getHttpServer())
      .get(`/api/v1/discovery?type=MOVIE&genreIds=${TEST_GENRE_ID}&maxBrAge=14&limit=20`)
      .expect(200);
    expect(publicDiscRes.body.isPublicPreview).toBe(true);
    expect(publicDiscRes.body.canUndo).toBe(false);
    expect(publicDiscRes.body.smartEnabled).toBe(false);
    const publicIds = (publicDiscRes.body.items as Array<{ id: number }>).map((i) => i.id);
    expect(publicIds).toContain(movie14Id);
    expect(publicIds).not.toContain(movie18Id);
    expect(publicIds).not.toContain(movieNullAgeId);
    expect(publicDiscRes.body.items[0].compatibilityScore).toBeUndefined();

    await request(app.getHttpServer())
      .post('/api/v1/discovery/swipe')
      .send({ contentId: movie14Id, action: 'SKIP' })
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/discovery/undo')
      .send({})
      .expect(401);

    // User A has maxCertificationMovie = 14 and blocked testPersonId.
    // Should include movie14Id & movieBlockedFranchiseId, and EXCLUDE movieNullAgeId (null), movie18Id (18), movieBlockedPersonId (blocked person).
    const discRes = await request(app.getHttpServer())
      .get(`/api/v1/discovery?type=MOVIE&genreIds=${TEST_GENRE_ID}&limit=20`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);

    const ids = (discRes.body.items as Array<{ id: number }>).map((i) => i.id);
    expect(ids).toContain(movie14Id);
    expect(ids).toContain(movieBlockedFranchiseId);
    expect(ids).not.toContain(movieNullAgeId);
    expect(ids).not.toContain(movie18Id);
    expect(ids).not.toContain(movieBlockedPersonId);

    // RF009: cannot mark unreleased content as watched
    await request(app.getHttpServer())
      .post('/api/v1/discovery/swipe')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ contentId: movieUnreleasedId, action: 'WATCHED_LIKED' })
      .expect(400);

    // D1: SKIP hides card within skipReappearDays
    await request(app.getHttpServer())
      .post('/api/v1/discovery/swipe')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ contentId: movieBlockedFranchiseId, action: 'SKIP' })
      .expect(201);

    const afterSkip = await request(app.getHttpServer())
      .get(`/api/v1/discovery?type=MOVIE&genreIds=${TEST_GENRE_ID}&limit=20`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);
    expect((afterSkip.body.items as Array<{ id: number }>).map((i) => i.id)).not.toContain(
      movieBlockedFranchiseId,
    );

    // Undo SKIP -> card reappears
    await request(app.getHttpServer())
      .post('/api/v1/discovery/undo')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({})
      .expect(200);

    const afterUndoSkip = await request(app.getHttpServer())
      .get(`/api/v1/discovery?type=MOVIE&genreIds=${TEST_GENRE_ID}&limit=20`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);
    expect((afterUndoSkip.body.items as Array<{ id: number }>).map((i) => i.id)).toContain(
      movieBlockedFranchiseId,
    );

    // Swipe WATCHED_LIKED -> updates UserContent, Swipe, Activity, TasteWeight, returns promptRating
    const swipeRes = await request(app.getHttpServer())
      .post('/api/v1/discovery/swipe')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ contentId: movie14Id, action: 'WATCHED_LIKED' })
      .expect(201);
    expect(swipeRes.body.promptRating).toBe(true);
    expect(swipeRes.body.userContent.isWatched).toBe(true);
    expect(swipeRes.body.userContent.liked).toBe(true);

    // Undo WATCHED_LIKED -> deletes newly created UserContent
    await request(app.getHttpServer())
      .post('/api/v1/discovery/undo')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({})
      .expect(200);

    const ucAfterUndo = await prisma.userContent.findUnique({
      where: { userId_contentId: { userId: userAId, contentId: movie14Id } },
    });
    expect(ucAfterUndo).toBeNull();
  });

  it('7. Library N2/N5/N3/D9/RF191/RF040: escala 1..6 baldes, classificação automática, divergência manual, sessões e remoção N5', async () => {
    // Rating 0 and rating 7 must be rejected (1..6 buckets)
    await request(app.getHttpServer())
      .put(`/api/v1/library/${movie14Id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ isWatched: true, liked: true, rating: 0 })
      .expect(400);

    await request(app.getHttpServer())
      .put(`/api/v1/library/${movie14Id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ isWatched: true, liked: true, rating: 7 })
      .expect(400);

    // Marking watched without liked/disliked must be rejected
    await request(app.getHttpServer())
      .put(`/api/v1/library/${movie14Id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ isWatched: true })
      .expect(400);

    // Rating 1..3 automatically sets isWatched=true and liked=false
    const autoDislikedRes = await request(app.getHttpServer())
      .put(`/api/v1/library/${movie14Id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ rating: 2 })
      .expect(200);
    expect(autoDislikedRes.body.userContent.isWatched).toBe(true);
    expect(autoDislikedRes.body.userContent.liked).toBe(false);
    expect(autoDislikedRes.body.userContent.rating).toBe(2);

    // Manual divergence: changing liked=true without rating preserves existing rating=2 intact
    const divergedRes = await request(app.getHttpServer())
      .put(`/api/v1/library/${movie14Id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ liked: true })
      .expect(200);
    expect(divergedRes.body.userContent.isWatched).toBe(true);
    expect(divergedRes.body.userContent.liked).toBe(true);
    expect(divergedRes.body.userContent.rating).toBe(2);

    // New rating without liked resynchronizes liked via classifyRatingBucket (3 -> false, 6 -> true)
    const resyncLowRes = await request(app.getHttpServer())
      .put(`/api/v1/library/${movie14Id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ rating: 3 })
      .expect(200);
    expect(resyncLowRes.body.userContent.liked).toBe(false);
    expect(resyncLowRes.body.userContent.rating).toBe(3);

    const resyncHighRes = await request(app.getHttpServer())
      .put(`/api/v1/library/${movie14Id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ rating: 6 })
      .expect(200);
    expect(resyncHighRes.body.userContent.isWatched).toBe(true);
    expect(resyncHighRes.body.userContent.liked).toBe(true);
    expect(resyncHighRes.body.userContent.rating).toBe(6);

    // Clearing rating (null) while watched preserves liked=true
    const clearedRatingRes = await request(app.getHttpServer())
      .put(`/api/v1/library/${movie14Id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ rating: null })
      .expect(200);
    expect(clearedRatingRes.body.userContent.isWatched).toBe(true);
    expect(clearedRatingRes.body.userContent.liked).toBe(true);
    expect(clearedRatingRes.body.userContent.rating).toBeNull();

    // Add movie14Id to WATCHED + FAVORITES + WISHLIST independently (rating=null, liked=true)
    await request(app.getHttpServer())
      .put(`/api/v1/library/${movie14Id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({
        isWatched: true,
        liked: true,
        inWishlist: true,
        isFavorite: true,
        note: 'Excelente filme',
      })
      .expect(200);

    // Clearing liked while watched must be rejected
    await request(app.getHttpServer())
      .put(`/api/v1/library/${movie14Id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ liked: null })
      .expect(400);

    // Reacting with liked=false automatically marks movieBlockedFranchiseId as WATCHED
    const autoWatchedRes = await request(app.getHttpServer())
      .put(`/api/v1/library/${movieBlockedFranchiseId}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ liked: false, rating: 3 })
      .expect(200);
    expect(autoWatchedRes.body.userContent.isWatched).toBe(true);
    expect(autoWatchedRes.body.userContent.liked).toBe(false);

    await request(app.getHttpServer())
      .put(`/api/v1/library/${series14Id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ inWishlist: true })
      .expect(200);

    // Create OPEN session (D9: never auto-closes, endedAt remains null)
    const openSessionRes = await request(app.getHttpServer())
      .post(`/api/v1/library/${movie14Id}/sessions`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ status: 'OPEN', note: 'Comecei a assistir' })
      .expect(201);
    expect(openSessionRes.body.session.status).toBe('OPEN');
    expect(openSessionRes.body.session.endedAt).toBeNull();

    // WatchSession interval constraints return HTTP 400 cleanly (never 500)
    await request(app.getHttpServer())
      .post(`/api/v1/library/${movie14Id}/sessions`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ status: 'OPEN', endedAt: '2026-05-01T14:00:00.000Z' })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/library/${movie14Id}/sessions`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({
        status: 'FINISHED',
        startedAt: '2026-05-01T16:00:00.000Z',
        endedAt: '2026-05-01T14:00:00.000Z',
      })
      .expect(400);

    // Create two FINISHED sessions rated 4 and 5 -> N2 effectiveRating = 4.5
    const s1 = await request(app.getHttpServer())
      .post(`/api/v1/library/${movie14Id}/sessions`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ status: 'FINISHED', rating: 4, note: 'Sessão 1' })
      .expect(201);
    const s2 = await request(app.getHttpServer())
      .post(`/api/v1/library/${movie14Id}/sessions`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ status: 'FINISHED', rating: 5, note: 'Sessão 2' })
      .expect(201);

    expect(s2.body.effectiveRating).toBe(4.5);
    expect(s2.body.sessionAverageRating).toBe(4.5);

    // N3: editing WatchSession updates non-deleted Activity, never soft-deleted Activity
    const s1Activity = await prisma.activity.findFirstOrThrow({
      where: { sessionId: s1.body.session.id },
    });
    const deletedMockActivity = await prisma.activity.create({
      data: {
        userId: userAId,
        type: 'MOVIE_SESSION',
        contentId: movie14Id,
        sessionId: s1.body.session.id,
        note: 'Antiga deletada',
        deletedAt: new Date(),
      },
    });

    await request(app.getHttpServer())
      .patch(`/api/v1/library/sessions/${s1.body.session.id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ note: 'Sessão 1 Editada' })
      .expect(200);

    const refreshedActiveAct = await prisma.activity.findUniqueOrThrow({
      where: { id: s1Activity.id },
    });
    const refreshedDeletedAct = await prisma.activity.findUniqueOrThrow({
      where: { id: deletedMockActivity.id },
    });
    expect(refreshedActiveAct.note).toBe('Sessão 1 Editada');
    expect(refreshedDeletedAct.note).toBe('Antiga deletada');

    // N2: library sort=rating order=desc puts movie14 (4.5) before movieBlockedFranchise (3)
    const libSorted = await request(app.getHttpServer())
      .get('/api/v1/library?tab=WATCHED&sort=rating&order=desc')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);
    expect(libSorted.body.items[0].id).toBe(movie14Id);
    expect(libSorted.body.items[0].libraryState.effectiveRating).toBe(4.5);
    expect(libSorted.body.items[1].id).toBe(movieBlockedFranchiseId);

    // N5: DELETE /library/:contentId/watched clears isWatched, preserves WatchSession & rating & Activity
    const delWatched = await request(app.getHttpServer())
      .delete(`/api/v1/library/${movie14Id}/watched`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);
    expect(delWatched.body.userContent.isWatched).toBe(false);
    expect(delWatched.body.userContent.watchedAddedAt).toBeNull();
    expect(delWatched.body.userContent.isFavorite).toBe(true);
    expect(delWatched.body.preservedSessionsCount).toBe(3);

    const watchedRemovedAct = await prisma.activity.findFirst({
      where: { userId: userAId, contentId: movie14Id, type: 'WATCHED_REMOVED' },
    });
    expect(watchedRemovedAct).not.toBeNull();

    // RF191: Wishlist draw with filter
    const drawRes = await request(app.getHttpServer())
      .get('/api/v1/library/draw?type=SERIES')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);
    expect(drawRes.body.item.id).toBe(series14Id);

    // RF040: CSV and JSON export
    const csvRes = await request(app.getHttpServer())
      .get('/api/v1/library/export?format=csv')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Filme Ação 14');

    const jsonRes = await request(app.getHttpServer())
      .get('/api/v1/library/export?format=json')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);
    expect(jsonRes.headers['content-type']).toContain('application/json');
    const parsedExport = JSON.parse(jsonRes.text);
    expect(parsedExport.totalItems).toBeGreaterThanOrEqual(2);

    const exportRecords = await prisma.dataExport.findMany({ where: { userId: userAId } });
    expect(exportRecords).toHaveLength(2);

    // N5 + RF034/RF106: once removed from Assistidos (and not inWishlist), rating preserved still allows Discovery
    await request(app.getHttpServer())
      .put(`/api/v1/library/${movie14Id}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ inWishlist: false, isWatched: false, rating: 4 })
      .expect(200);
    const discoveryAfterN5 = await request(app.getHttpServer())
      .get(`/api/v1/discovery?type=MOVIE&smart=false&genreIds=${TEST_GENRE_ID}`)
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);
    expect(discoveryAfterN5.body.items.some((c: { id: number }) => c.id === movie14Id)).toBe(true);
  });

  it('8. LGPD + Coop DELETE /api/v1/auth/me: transfere posse, anonimiza participante, preserva votos e fecha sala sem outros ativos', async () => {
    // Room 1: User A (owner) + User B (active participant), active round with votes
    const room1 = await prisma.coopRoom.create({
      data: {
        code: `R1${runSuffix.slice(-6)}`,
        ownerId: userAId,
        status: 'OPEN',
      },
    });
    createdRoomIds.push(room1.id);

    const p1A = await prisma.coopParticipant.create({
      data: { roomId: room1.id, userId: userAId },
    });
    const p1B = await prisma.coopParticipant.create({
      data: { roomId: room1.id, userId: userBId },
    });

    const round1 = await prisma.coopRound.create({
      data: {
        roomId: room1.id,
        number: 1,
        status: 'ACTIVE',
        participantCount: 2,
        requiredVotes: 2, // (3*2+3)/4 = 2
        targetMatches: 3,
      },
    });

    await prisma.coopRoundParticipant.createMany({
      data: [
        { roundId: round1.id, participantId: p1A.id, roomId: room1.id },
        { roundId: round1.id, participantId: p1B.id, roomId: room1.id },
      ],
    });
    await prisma.coopRoundContent.create({
      data: { roundId: round1.id, contentId: movie14Id, position: 1, likeCount: 1 },
    });
    await prisma.coopVote.create({
      data: {
        roundId: round1.id,
        participantId: p1A.id,
        contentId: movie14Id,
        liked: true,
        action: 'LIKE',
      },
    });

    // Room 2: User A alone in an active round
    const room2 = await prisma.coopRoom.create({
      data: {
        code: `R2${runSuffix.slice(-6)}`,
        ownerId: userAId,
        status: 'OPEN',
      },
    });
    createdRoomIds.push(room2.id);

    const p2A = await prisma.coopParticipant.create({
      data: { roomId: room2.id, userId: userAId },
    });
    const round2 = await prisma.coopRound.create({
      data: {
        roomId: room2.id,
        number: 1,
        status: 'ACTIVE',
        participantCount: 2,
        requiredVotes: 2,
        targetMatches: 3,
      },
    });
    await prisma.coopRoundParticipant.create({
      data: { roundId: round2.id, participantId: p2A.id, roomId: room2.id },
    });

    // Execute LGPD deletion as User A
    await request(app.getHttpServer())
      .delete('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(200);

    // User A is deleted
    expect(await prisma.user.findUnique({ where: { id: userAId } })).toBeNull();

    // Old JWT is rejected immediately
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .expect(401);

    // Room 1: ownership transferred to User B, participant anonymized, votes preserved, round ended INSUFFICIENT_PARTICIPANTS
    const r1After = await prisma.coopRoom.findUniqueOrThrow({ where: { id: room1.id } });
    expect(r1After.ownerId).toBe(userBId);
    expect(r1After.status).toBe('OPEN');

    const p1AAfter = await prisma.coopParticipant.findUniqueOrThrow({ where: { id: p1A.id } });
    expect(p1AAfter.userId).toBeNull();
    expect(p1AAfter.alias).toBe('Participante removido');
    expect(p1AAfter.anonymizedAt).not.toBeNull();

    const rp1AAfter = await prisma.coopRoundParticipant.findUniqueOrThrow({
      where: { roundId_participantId: { roundId: round1.id, participantId: p1A.id } },
    });
    expect(rp1AAfter.exitedAt).not.toBeNull();

    const preservedVote = await prisma.coopVote.findUnique({
      where: {
        roundId_participantId_contentId: {
          roundId: round1.id,
          participantId: p1A.id,
          contentId: movie14Id,
        },
      },
    });
    expect(preservedVote?.liked).toBe(true);

    const round1After = await prisma.coopRound.findUniqueOrThrow({ where: { id: round1.id } });
    expect(round1After.status).toBe('FINISHED');
    expect(round1After.endReason).toBe('INSUFFICIENT_PARTICIPANTS');

    // Room 2: closed with ROOM_CLOSED
    const r2After = await prisma.coopRoom.findUniqueOrThrow({ where: { id: room2.id } });
    expect(r2After.status).toBe('CLOSED');
    expect(r2After.ownerId).toBeNull();
    expect(r2After.closedAt).not.toBeNull();

    const round2After = await prisma.coopRound.findUniqueOrThrow({ where: { id: round2.id } });
    expect(round2After.status).toBe('FINISHED');
    expect(round2After.endReason).toBe('ROOM_CLOSED');

    // Confirm User B still works cleanly
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessTokenB}`)
      .expect(200);
  });
});
