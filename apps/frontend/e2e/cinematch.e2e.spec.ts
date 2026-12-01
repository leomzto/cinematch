import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';

const API_BASE_URL = process.env.E2E_API_BASE_URL ?? 'http://localhost:3001/api/v1';

const SEED_GENRES = [
  { id: 88001, name: 'Ficção E2E' },
  { id: 88002, name: 'Drama E2E' },
  { id: 88003, name: 'Ação E2E' },
] as const;

const SEED_PROVIDER = {
  id: 88001,
  name: 'CineStream BR E2E',
  logoPath: null as string | null,
};

const SEED_MOVIES = [
  {
    tmdbId: 8800001,
    title: 'Horizonte E2E Alpha',
    overview: 'Filme de ficção científica para validação E2E completa no CineMatch.',
    releaseDate: new Date('2024-05-10T00:00:00.000Z'),
    releaseYear: 2024,
    runtimeMinutes: 125,
    effectiveBrAge: 12,
    tmdbRating: 8.6,
    tmdbVoteCount: 2500,
    tmdbPopularity: 999990,
    genreIds: [88001, 88002],
  },
  {
    tmdbId: 8800002,
    title: 'Sombra E2E Beta',
    overview: 'Drama intenso sobre escolhas e memórias para testes na Wishlist e sorteio.',
    releaseDate: new Date('2023-09-15T00:00:00.000Z'),
    releaseYear: 2023,
    runtimeMinutes: 108,
    effectiveBrAge: 14,
    tmdbRating: 8.2,
    tmdbVoteCount: 1800,
    tmdbPopularity: 999980,
    genreIds: [88002, 88003],
  },
  {
    tmdbId: 8800003,
    title: 'Pulso E2E Gamma',
    overview: 'Thriller tecnológico de ação e suspense para recomendações e modo coop.',
    releaseDate: new Date('2025-02-20T00:00:00.000Z'),
    releaseYear: 2025,
    runtimeMinutes: 115,
    effectiveBrAge: 14,
    tmdbRating: 7.9,
    tmdbVoteCount: 1200,
    tmdbPopularity: 999970,
    genreIds: [88001, 88003],
  },
  {
    tmdbId: 8800004,
    title: 'Vórtice E2E Delta',
    overview: 'Exploração espacial e dilemas humanos em uma missão interestelar.',
    releaseDate: new Date('2022-11-01T00:00:00.000Z'),
    releaseYear: 2022,
    runtimeMinutes: 132,
    effectiveBrAge: 10,
    tmdbRating: 8.0,
    tmdbVoteCount: 1400,
    tmdbPopularity: 999960,
    genreIds: [88001],
  },
  {
    tmdbId: 8800005,
    title: 'Eco E2E Epsilon',
    overview: 'Jornada dramática contemporânea lançada no Brasil.',
    releaseDate: new Date('2021-07-10T00:00:00.000Z'),
    releaseYear: 2021,
    runtimeMinutes: 98,
    effectiveBrAge: 12,
    tmdbRating: 7.8,
    tmdbVoteCount: 900,
    tmdbPopularity: 999950,
    genreIds: [88002],
  },
] as const;

const SEED_SERIES = {
  tmdbId: 8800006,
  title: 'Crônicas E2E Série',
  overview: 'Série dramática de ficção científica com episódios exibidos no Brasil.',
  releaseDate: new Date('2024-03-01T00:00:00.000Z'),
  releaseYear: 2024,
  runtimeMinutes: 48,
  effectiveBrAge: 14,
  tmdbRating: 8.7,
  tmdbVoteCount: 2100,
  tmdbPopularity: 999990,
  genreIds: [88001, 88002],
  seasonTmdbId: 8800101,
  episodes: [
    {
      tmdbId: 8800201,
      episodeNumber: 1,
      name: 'O Despertar E2E',
      overview: 'Primeiro episódio exibido da série de teste.',
      airDate: new Date('2024-03-01T00:00:00.000Z'),
      runtimeMinutes: 48,
    },
    {
      tmdbId: 8800202,
      episodeNumber: 2,
      name: 'A Travessia E2E',
      overview: 'Segundo episódio exibido da série de teste.',
      airDate: new Date('2024-03-08T00:00:00.000Z'),
      runtimeMinutes: 50,
    },
  ],
} as const;

function ensureDatabaseUrlLoaded(): void {
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0) {
    return;
  }
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
    path.resolve(__dirname, '../../../.env'),
  ];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const raw = fs.readFileSync(candidate, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      if (key === 'DATABASE_URL') {
        const val = trimmed
          .slice(eqIdx + 1)
          .trim()
          .replace(/^['"]|['"]$/g, '');
        if (val) {
          process.env.DATABASE_URL = val;
          return;
        }
      }
    }
  }
}

interface ErrorCollector {
  pageErrors: string[];
  serverErrors: string[];
}

function attachErrorListeners(page: Page, collector: ErrorCollector, label: string): void {
  page.on('pageerror', (err) => {
    collector.pageErrors.push(`[${label}] pageerror: ${err.message}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 500) {
      collector.serverErrors.push(`[${label}] HTTP ${res.status()} on ${res.url()}`);
    }
  });
}

function assertNoErrors(collector: ErrorCollector): void {
  expect(collector.pageErrors, 'Nenhum pageerror permitido').toEqual([]);
  expect(collector.serverErrors, 'Nenhuma resposta HTTP >= 500 permitida').toEqual([]);
}

test.describe('CineMatch E2E — Jornada completa ponta a ponta', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(90_000);

  let prisma: PrismaClient;
  let contextA: BrowserContext;
  let pageA: Page;

  const errors: ErrorCollector = { pageErrors: [], serverErrors: [] };

  const runSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const userA = {
    displayName: 'Ana CineMatch E2E',
    email: `e2e-user-a-${runSuffix}@example.com`,
    password: 'CineMatchE2E!2026',
  };
  const userB = {
    displayName: 'Bruno Coop E2E',
    email: `e2e-user-b-${runSuffix}@example.com`,
    password: 'CineMatchE2E!2026',
  };

  let movieAlphaId = 0;
  let movieBetaId = 0;
  let seriesId = 0;
  let sharedCollectionPath = '';

  test.beforeAll(async ({ browser }) => {
    ensureDatabaseUrlLoaded();
    prisma = new PrismaClient();

    for (const genre of SEED_GENRES) {
      await prisma.genre.upsert({
        where: { id: genre.id },
        update: { name: genre.name },
        create: { id: genre.id, name: genre.name },
      });
    }

    await prisma.streamingProvider.upsert({
      where: { id: SEED_PROVIDER.id },
      update: { name: SEED_PROVIDER.name, logoPath: SEED_PROVIDER.logoPath },
      create: {
        id: SEED_PROVIDER.id,
        name: SEED_PROVIDER.name,
        logoPath: SEED_PROVIDER.logoPath,
      },
    });

    for (const movie of SEED_MOVIES) {
      const upserted = await prisma.content.upsert({
        where: {
          type_tmdbId: {
            type: 'MOVIE',
            tmdbId: movie.tmdbId,
          },
        },
        update: {
          originalTitle: movie.title,
          originalLanguage: 'pt',
          originCountries: ['BR'],
          releaseDate: movie.releaseDate,
          releaseYear: movie.releaseYear,
          status: 'RELEASED',
          statusRaw: 'Released',
          runtimeMinutes: movie.runtimeMinutes,
          tmdbRating: movie.tmdbRating,
          tmdbVoteCount: movie.tmdbVoteCount,
          tmdbPopularity: movie.tmdbPopularity,
          effectiveBrAge: movie.effectiveBrAge,
        },
        create: {
          type: 'MOVIE',
          tmdbId: movie.tmdbId,
          originalTitle: movie.title,
          originalLanguage: 'pt',
          originCountries: ['BR'],
          releaseDate: movie.releaseDate,
          releaseYear: movie.releaseYear,
          status: 'RELEASED',
          statusRaw: 'Released',
          runtimeMinutes: movie.runtimeMinutes,
          tmdbRating: movie.tmdbRating,
          tmdbVoteCount: movie.tmdbVoteCount,
          tmdbPopularity: movie.tmdbPopularity,
          effectiveBrAge: movie.effectiveBrAge,
        },
      });

      if (movie.tmdbId === 8800001) movieAlphaId = upserted.id;
      if (movie.tmdbId === 8800002) movieBetaId = upserted.id;

      await prisma.contentTranslation.upsert({
        where: { contentId_language: { contentId: upserted.id, language: 'pt-BR' } },
        update: { title: movie.title, overview: movie.overview },
        create: {
          contentId: upserted.id,
          language: 'pt-BR',
          title: movie.title,
          overview: movie.overview,
        },
      });

      for (const genreId of movie.genreIds) {
        await prisma.contentGenre.upsert({
          where: { contentId_genreId: { contentId: upserted.id, genreId } },
          update: {},
          create: { contentId: upserted.id, genreId },
        });
      }

      await prisma.contentAvailability.upsert({
        where: {
          contentId_providerId_country_kind: {
            contentId: upserted.id,
            providerId: SEED_PROVIDER.id,
            country: 'BR',
            kind: 'SUBSCRIPTION',
          },
        },
        update: { checkedAt: new Date() },
        create: {
          contentId: upserted.id,
          providerId: SEED_PROVIDER.id,
          country: 'BR',
          kind: 'SUBSCRIPTION',
        },
      });
    }

    const upsertedSeriesContent = await prisma.content.upsert({
      where: {
        type_tmdbId: {
          type: 'SERIES',
          tmdbId: SEED_SERIES.tmdbId,
        },
      },
      update: {
        originalTitle: SEED_SERIES.title,
        originalLanguage: 'pt',
        originCountries: ['BR'],
        releaseDate: SEED_SERIES.releaseDate,
        releaseYear: SEED_SERIES.releaseYear,
        status: 'RETURNING',
        statusRaw: 'Returning Series',
        runtimeMinutes: SEED_SERIES.runtimeMinutes,
        tmdbRating: SEED_SERIES.tmdbRating,
        tmdbVoteCount: SEED_SERIES.tmdbVoteCount,
        tmdbPopularity: SEED_SERIES.tmdbPopularity,
        effectiveBrAge: SEED_SERIES.effectiveBrAge,
      },
      create: {
        type: 'SERIES',
        tmdbId: SEED_SERIES.tmdbId,
        originalTitle: SEED_SERIES.title,
        originalLanguage: 'pt',
        originCountries: ['BR'],
        releaseDate: SEED_SERIES.releaseDate,
        releaseYear: SEED_SERIES.releaseYear,
        status: 'RETURNING',
        statusRaw: 'Returning Series',
        runtimeMinutes: SEED_SERIES.runtimeMinutes,
        tmdbRating: SEED_SERIES.tmdbRating,
        tmdbVoteCount: SEED_SERIES.tmdbVoteCount,
        tmdbPopularity: SEED_SERIES.tmdbPopularity,
        effectiveBrAge: SEED_SERIES.effectiveBrAge,
      },
    });
    seriesId = upsertedSeriesContent.id;

    await prisma.contentTranslation.upsert({
      where: { contentId_language: { contentId: seriesId, language: 'pt-BR' } },
      update: { title: SEED_SERIES.title, overview: SEED_SERIES.overview },
      create: {
        contentId: seriesId,
        language: 'pt-BR',
        title: SEED_SERIES.title,
        overview: SEED_SERIES.overview,
      },
    });

    for (const genreId of SEED_SERIES.genreIds) {
      await prisma.contentGenre.upsert({
        where: { contentId_genreId: { contentId: seriesId, genreId } },
        update: {},
        create: { contentId: seriesId, genreId },
      });
    }

    await prisma.contentAvailability.upsert({
      where: {
        contentId_providerId_country_kind: {
          contentId: seriesId,
          providerId: SEED_PROVIDER.id,
          country: 'BR',
          kind: 'SUBSCRIPTION',
        },
      },
      update: { checkedAt: new Date() },
      create: {
        contentId: seriesId,
        providerId: SEED_PROVIDER.id,
        country: 'BR',
        kind: 'SUBSCRIPTION',
      },
    });

    await prisma.series.upsert({
      where: { contentId: seriesId },
      update: {
        numberOfSeasons: 1,
        numberOfEpisodes: 2,
        inProduction: true,
        lastAirDate: new Date('2024-03-08T00:00:00.000Z'),
      },
      create: {
        contentId: seriesId,
        numberOfSeasons: 1,
        numberOfEpisodes: 2,
        inProduction: true,
        lastAirDate: new Date('2024-03-08T00:00:00.000Z'),
      },
    });

    const season = await prisma.season.upsert({
      where: { seriesId_seasonNumber: { seriesId, seasonNumber: 1 } },
      update: {
        tmdbId: SEED_SERIES.seasonTmdbId,
        name: 'Temporada 1',
        airDate: new Date('2024-03-01T00:00:00.000Z'),
        episodeCount: 2,
      },
      create: {
        seriesId,
        tmdbId: SEED_SERIES.seasonTmdbId,
        seasonNumber: 1,
        name: 'Temporada 1',
        airDate: new Date('2024-03-01T00:00:00.000Z'),
        episodeCount: 2,
      },
    });

    for (const ep of SEED_SERIES.episodes) {
      await prisma.episode.upsert({
        where: { seasonId_episodeNumber: { seasonId: season.id, episodeNumber: ep.episodeNumber } },
        update: {
          tmdbId: ep.tmdbId,
          name: ep.name,
          overview: ep.overview,
          airDate: ep.airDate,
          runtimeMinutes: ep.runtimeMinutes,
        },
        create: {
          seasonId: season.id,
          tmdbId: ep.tmdbId,
          episodeNumber: ep.episodeNumber,
          name: ep.name,
          overview: ep.overview,
          airDate: ep.airDate,
          runtimeMinutes: ep.runtimeMinutes,
        },
      });
    }

    contextA = await browser.newContext();
    pageA = await contextA.newPage();
    attachErrorListeners(pageA, errors, 'userA');
  });

  test.afterEach(() => {
    assertNoErrors(errors);
  });

  test.afterAll(async () => {
    try {
      await contextA?.close();
    } catch {
      // Ignore context close failures during teardown
    }

    if (prisma) {
      const testUsers = await prisma.user.findMany({
        where: { email: { in: [userA.email, userB.email] } },
        select: { id: true },
      });
      const testUserIds = testUsers.map((u) => u.id);

      if (testUserIds.length > 0) {
        const [covers, retrospectives, exportsRows] = await Promise.all([
          prisma.collection.findMany({
            where: { userId: { in: testUserIds }, coverImageKey: { not: null } },
            select: { coverImageKey: true },
          }),
          prisma.yearlyRetrospective.findMany({
            where: { userId: { in: testUserIds } },
            select: { imageKey: true, pdfKey: true },
          }),
          prisma.dataExport.findMany({
            where: { userId: { in: testUserIds }, objectKey: { not: null } },
            select: { objectKey: true },
          }),
        ]);

        const safeFile = /^[0-9a-f-]+\.(png|jpe?g|webp|pdf|csv|json)$/i;
        const uploadsRoot = path.resolve(process.cwd(), '..', 'backend', 'uploads');
        for (const row of covers) {
          if (row.coverImageKey && safeFile.test(row.coverImageKey)) {
            fs.rmSync(path.join(uploadsRoot, 'covers', row.coverImageKey), { force: true });
          }
        }
        for (const row of retrospectives) {
          if (row.imageKey && safeFile.test(row.imageKey)) {
            fs.rmSync(path.join(uploadsRoot, 'retrospectives', row.imageKey), { force: true });
          }
          if (row.pdfKey && safeFile.test(row.pdfKey)) {
            fs.rmSync(path.join(uploadsRoot, 'retrospectives', row.pdfKey), { force: true });
          }
        }
        for (const row of exportsRows) {
          if (row.objectKey && safeFile.test(row.objectKey)) {
            fs.rmSync(path.join(uploadsRoot, 'exports', row.objectKey), { force: true });
          }
        }

        // Delete Coop rooms owned by or joined by test users first (CoopRoundContent -> Content is Restrict)
        await prisma.coopRoom.deleteMany({
          where: {
            OR: [
              { ownerId: { in: testUserIds } },
              { participants: { some: { userId: { in: testUserIds } } } },
            ],
          },
        });

        // Deleting users cascades to UserContent, WatchSession, Swipe, UserSeries, UserEpisodeProgress,
        // Activity, DiaryEntry, Collection, RecommendationBatch, UserReleaseAlert, Retrospectives, Exports, etc.
        await prisma.user.deleteMany({
          where: { id: { in: testUserIds } },
        });
      }

      await prisma.content.deleteMany({
        where: { tmdbId: { gte: 8800001, lte: 8800010 } },
      });

      await prisma.genre.deleteMany({
        where: { id: { in: SEED_GENRES.map((g) => g.id) } },
      });

      await prisma.streamingProvider.deleteMany({
        where: { id: SEED_PROVIDER.id },
      });

      await prisma.$disconnect();
    }
  });

  test('1. / -> /cadastro cria Usuário A e redireciona para /descoberta', async () => {
    await pageA.goto('/');
    await expect(
      pageA.getByRole('heading', {
        level: 1,
        name: /Boas histórias merecem ficar com você/i,
      }),
    ).toBeVisible();

    await pageA.getByRole('link', { name: 'Criar conta' }).first().click();
    await expect(pageA).toHaveURL(/\/cadastro$/);
    await expect(pageA.getByRole('heading', { name: 'Criar conta no CineMatch' })).toBeVisible();

    await pageA.locator('input[name="displayName"]').fill(userA.displayName);
    await pageA.locator('input[name="email"]').fill(userA.email);
    await pageA.locator('input[name="password"]').fill(userA.password);
    await pageA.locator('input[name="confirmPassword"]').fill(userA.password);

    await pageA.locator('form button[type="submit"]').click();
    await expect(pageA).toHaveURL(/\/descoberta$/);
    await expect(
      pageA.getByRole('heading', { level: 1, name: /Qual história fica com você/i }),
    ).toBeVisible();
  });

  test('2. /descoberta exibe cartão, faz swipe (Assistiu e gostou e Watchlist) e testa Desfazer', async () => {
    const topCardArticle = pageA.locator('article[aria-label^="Cartão de descoberta:"]');
    await expect(topCardArticle).toBeVisible({ timeout: 15_000 });
    await expect(topCardArticle.getByRole('heading', { level: 2 })).toHaveText(
      'Horizonte E2E Alpha',
    );
    await expect(pageA.getByRole('button', { name: '6 baldes' })).toBeVisible();

    // Swipe Assistiu e gostou e testa Desfazer
    await pageA.getByRole('button', { name: 'Assistiu e gostou' }).click();
    await expect(pageA.getByText(/"Horizonte E2E Alpha" marcado como: Assistiu e gostou\./)).toBeVisible();

    await pageA.getByRole('button', { name: 'Desfazer' }).click();
    await expect(pageA.getByText('Última ação desfeita com sucesso.')).toBeVisible();
    await expect(topCardArticle.getByRole('heading', { level: 2 })).toHaveText(
      'Horizonte E2E Alpha',
    );
    await expect(pageA.getByRole('button', { name: '6 baldes' })).toBeVisible();

    // Confirma Assistiu e gostou em Horizonte E2E Alpha e Watchlist em Sombra E2E Beta
    await pageA.getByRole('button', { name: 'Assistiu e gostou' }).click();
    await expect(topCardArticle.getByRole('heading', { level: 2 })).toHaveText('Sombra E2E Beta');

    await pageA.getByRole('button', { name: 'Watchlist' }).click();
    await expect(pageA.getByText(/"Sombra E2E Beta" marcado como: Watchlist\./)).toBeVisible();
  });

  test('3. /biblioteca confere itens salvos, avalia com baldes, não exibe CSV, altera status e persiste após reload', async () => {
    await pageA.goto('/biblioteca');
    await expect(pageA.getByRole('heading', { level: 1, name: 'Minha coleção' })).toBeVisible();
    await expect(pageA.getByRole('button', { name: /Exportar CSV/i })).not.toBeVisible();

    await expect(pageA.getByRole('link', { name: 'Horizonte E2E Alpha' }).first()).toBeVisible();

    // Avalia com 5 baldes
    const ratingGroup = pageA.getByRole('group', {
      name: 'Nota principal de Horizonte E2E Alpha',
    });
    await ratingGroup.getByRole('button', { name: '5 baldes' }).click();
    await expect(
      pageA.getByText('Nota principal de "Horizonte E2E Alpha" atualizada para 5/6 baldes (Gostei).'),
    ).toBeVisible();

    // Marca como Favorito
    await pageA.getByRole('button', { name: 'Favorito' }).first().click();
    await expect(pageA.getByRole('button', { name: 'Favorito' }).first()).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Verifica persistência após reload
    await pageA.reload();
    await expect(pageA.getByRole('link', { name: 'Horizonte E2E Alpha' }).first()).toBeVisible();
    await expect(
      pageA
        .getByRole('group', { name: 'Nota principal de Horizonte E2E Alpha' })
        .getByRole('button', { name: '5 baldes' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(pageA.getByRole('button', { name: 'Favorito' }).first()).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Confere aba Watchlist
    await pageA.getByRole('tab', { name: 'Watchlist' }).click();
    await expect(pageA.getByRole('link', { name: 'Sombra E2E Beta' }).first()).toBeVisible();

    // Confere aba Favoritos
    await pageA.getByRole('tab', { name: 'Favoritos' }).click();
    await expect(pageA.getByRole('link', { name: 'Horizonte E2E Alpha' }).first()).toBeVisible();
  });

  test('4. /conteudo/[id] inicia/finaliza WatchSession e alterna UserReleaseAlert', async () => {
    await pageA.goto(`/conteudo/${movieAlphaId}`);
    await expect(
      pageA.getByRole('heading', { level: 1, name: 'Horizonte E2E Alpha' }),
    ).toBeVisible();
    await expect(pageA.getByText('CineStream BR E2E')).toBeVisible();

    // Inicia sessão em aberto (OPEN)
    await pageA.getByRole('button', { name: 'Nova sessão' }).click();
    await pageA.locator('#new-session-status').selectOption('OPEN');
    await pageA.locator('#new-session-note').fill('Sessão iniciada no E2E');
    await pageA.getByRole('button', { name: 'Registrar sessão' }).click();

    await expect(pageA.getByText('Sessão de visualização registrada.')).toBeVisible();
    const sessionItem = pageA
      .locator('li')
      .filter({ hasText: 'Sessão iniciada no E2E' })
      .first();
    await expect(sessionItem.getByText('Em aberto')).toBeVisible();

    // Finaliza sessão (OPEN -> FINISHED) com nota 4 baldes
    await sessionItem.getByRole('button', { name: 'Editar sessão' }).click();
    await sessionItem.getByLabel('Status da sessão').selectOption('FINISHED');
    await sessionItem.getByRole('button', { name: '4 baldes' }).click();
    await sessionItem.getByRole('button', { name: 'Salvar' }).click();

    await expect(pageA.getByText('Sessão atualizada.')).toBeVisible();
    await expect(sessionItem.getByText('Concluída')).toBeVisible();

    // Alterna UserReleaseAlert (ativa -> desativa -> ativa)
    const alertBtn = pageA.getByRole('button', { name: /^Alerta de lançamento/ });
    await alertBtn.click();
    await expect(pageA.getByText('Alerta de lançamento ativado para este título (N6).')).toBeVisible();
    await expect(alertBtn).toHaveAttribute('aria-pressed', 'true');

    await alertBtn.click();
    await expect(pageA.getByText('Alerta de lançamento desativado.')).toBeVisible();
    await expect(alertBtn).toHaveAttribute('aria-pressed', 'false');

    await alertBtn.click();
    await expect(alertBtn).toHaveAttribute('aria-pressed', 'true');
  });

  test('5. /busca pesquisa título seedado e confere resultado', async () => {
    await pageA.goto('/busca');
    await expect(pageA.getByRole('heading', { level: 1, name: 'Busca Unificada' })).toBeVisible();

    const searchInput = pageA.getByLabel('Buscar títulos, pessoas ou franquias');
    await searchInput.fill('Horizonte E2E');
    await pageA.getByRole('button', { name: 'Buscar', exact: true }).click();

    await expect(pageA.getByRole('link', { name: 'Horizonte E2E Alpha' }).first()).toBeVisible();
  });

  test('6. /conteudo/[seriesId] e /series acompanham progresso de episódios (SeriesTrackerSection)', async () => {
    await pageA.goto(`/conteudo/${seriesId}`);
    await expect(
      pageA.getByRole('heading', { level: 1, name: 'Crônicas E2E Série' }),
    ).toBeVisible();
    await expect(
      pageA.getByRole('heading', { name: 'Temporadas e Episódios' }),
    ).toBeVisible();

    await expect(pageA.getByText('T1E1 — O Despertar E2E')).toBeVisible();
    await pageA.getByRole('button', { name: 'Marcar próximo episódio' }).click();
    await expect(pageA.getByText('T1E1 marcado como assistido!')).toBeVisible();
    await expect(pageA.getByText('1 / 2', { exact: true })).toBeVisible();

    await pageA.goto('/series');
    await expect(pageA.getByRole('heading', { level: 1, name: 'Minhas Séries' })).toBeVisible();
    await expect(pageA.getByRole('link', { name: 'Crônicas E2E Série' }).first()).toBeVisible();
    await expect(pageA.getByText('1 / 2 episódios exibidos')).toBeVisible();

    await pageA.getByRole('button', { name: 'Marcar próximo episódio' }).first().click();
    await expect(pageA.getByText('2 / 2 episódios exibidos')).toBeVisible();
    await expect(pageA.getByText('100%')).toBeVisible();
  });

  test('7. /historico realiza soft-delete + restauração na Linha do Tempo e cria entrada no Diário', async () => {
    await pageA.goto('/historico');
    await expect(
      pageA.getByRole('heading', { level: 1, name: 'Histórico & Diário' }),
    ).toBeVisible();

    const removeBtn = pageA.getByRole('button', { name: /^Remover atividade/ }).first();
    await expect(removeBtn).toBeVisible();
    await removeBtn.click();

    await expect(pageA.getByRole('button', { name: 'Desfazer exclusão' })).toBeVisible();
    await pageA.getByRole('button', { name: 'Desfazer exclusão' }).click();
    await expect(pageA.getByText('Atividade restaurada na linha do tempo.')).toBeVisible();

    // Diário
    await pageA.getByRole('tab', { name: 'Diário' }).click();
    await pageA.getByRole('button', { name: 'Nova entrada' }).click();
    await pageA.locator('#new-diary-body').fill('Reflexão cinematográfica E2E em português.');
    await pageA.getByRole('button', { name: 'Salvar entrada' }).click();

    await expect(pageA.getByText('Registro adicionado ao diário.')).toBeVisible();
    await expect(
      pageA.getByText('Reflexão cinematográfica E2E em português.'),
    ).toBeVisible();
  });

  test('8. /colecoes cria coleção manual, adiciona item, gera link público e acessa em contexto anônimo', async ({
    browser,
  }) => {
    await pageA.goto('/colecoes');
    await expect(pageA.getByRole('heading', { level: 1, name: 'Coleções' })).toBeVisible();

    await pageA.getByRole('button', { name: 'Nova coleção' }).click();
    await pageA.locator('input[name="collectionName"]').fill('Favoritos Sci-Fi E2E');
    await pageA.getByRole('button', { name: 'Criar coleção' }).click();

    await expect(
      pageA.getByText('Coleção "Favoritos Sci-Fi E2E" criada com sucesso.'),
    ).toBeVisible();

    await pageA.getByRole('link', { name: 'Abrir coleção' }).first().click();
    await expect(
      pageA.getByRole('heading', { level: 1, name: 'Favoritos Sci-Fi E2E' }),
    ).toBeVisible();

    // Adiciona título via autocomplete
    await pageA
      .getByLabel('Buscar título para adicionar à coleção')
      .fill('Horizonte E2E');
    const resultsList = pageA.getByRole('list', { name: 'Resultados para adicionar' });
    await expect(resultsList).toBeVisible();
    await resultsList.getByRole('button', { name: 'Adicionar' }).first().click();

    await expect(pageA.getByText('"Horizonte E2E Alpha" adicionado à coleção.')).toBeVisible();

    // Gera link privado e abre em contexto anônimo
    await pageA.getByRole('button', { name: 'Gerar link privado' }).click();
    const shareInput = pageA.getByLabel('Link privado da coleção');
    await expect(shareInput).toBeVisible();
    const fullShareUrl = await shareInput.inputValue();
    sharedCollectionPath = new URL(fullShareUrl).pathname;

    const anonErrors: ErrorCollector = { pageErrors: [], serverErrors: [] };
    const anonContext = await browser.newContext();
    try {
      const anonPage = await anonContext.newPage();
      attachErrorListeners(anonPage, anonErrors, 'anon-collection');

      await anonPage.goto(sharedCollectionPath);
      await expect(
        anonPage.getByText('Coleção compartilhada (somente leitura)'),
      ).toBeVisible();
      await expect(
        anonPage.getByRole('heading', { level: 1, name: 'Favoritos Sci-Fi E2E' }),
      ).toBeVisible();
      await expect(
        anonPage.getByRole('link', { name: 'Horizonte E2E Alpha' }),
      ).toBeVisible();

      assertNoErrors(anonErrors);
    } finally {
      await anonContext.close();
    }
  });

  test('9. /perfil/gosto e /recomendacoes exibem perfil de gosto e geram lote de recomendações', async () => {
    await pageA.goto('/perfil/gosto');
    await expect(
      pageA.getByRole('heading', { level: 1, name: 'Perfil de Gosto' }),
    ).toBeVisible();

    await pageA.getByRole('button', { name: 'Recalcular com histórico' }).click();
    await expect(
      pageA.getByText('Pesos recalculados a partir do seu histórico de biblioteca e interações.'),
    ).toBeVisible();

    await pageA.goto('/recomendacoes');
    await expect(pageA.getByRole('heading', { level: 1, name: 'Recomendações' })).toBeVisible();

    await pageA.getByRole('button', { name: 'Gerar novas recomendações' }).click();
    await expect(
      pageA.getByText('Novas recomendações geradas com base no perfil selecionado.'),
    ).toBeVisible();
    await expect(pageA.getByText(/% compatível \(estimativa\)/).first()).toBeVisible();
  });

  test('10. /estatisticas e /retrospectiva exibem KPIs, exportação JSON e retrospectiva', async () => {
    await pageA.goto('/estatisticas');
    await expect(
      pageA.getByRole('heading', { level: 1, name: /Estatísticas & Exportações/i }),
    ).toBeVisible();
    await expect(pageA.getByText('Filmes assistidos')).toBeVisible();

    // Gera e baixa exportação JSON (Minha Biblioteca + JSON já vêm selecionados, sem CSV)
    await pageA.getByRole('button', { name: 'Gerar exportação' }).click();
    await expect(
      pageA.getByText(/Exportação \(Minha Biblioteca • JSON\) solicitada com sucesso\./),
    ).toBeVisible();

    const downloadPromise = pageA.waitForEvent('download');
    await pageA.getByRole('button', { name: 'Baixar' }).first().click();
    const download = await downloadPromise;
    expect(download.suggestedFilename().toLowerCase()).toContain('.json');

    // Retrospectiva
    await pageA.goto('/retrospectiva');
    await expect(
      pageA.getByRole('heading', { level: 1, name: /Retrospectiva Anual/i }),
    ).toBeVisible();

    await pageA.getByRole('button', { name: 'Gerar retrospectiva' }).click();
    await expect(
      pageA.getByText(/Retrospectiva de \d{4} gerada com sucesso!/),
    ).toBeVisible();
  });

  test('11. /coop e /coop/[code] conectam Usuário A e Usuário B em tempo real até gerar match', async ({
    browser,
    request,
  }) => {
    // Provisiona Usuário B via banco + login para não consumir cota extra do rate limit de /auth/register (5 / 15 min)
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const bcrypt = require('bcryptjs') as {
      hash: (password: string, saltOrRounds: number) => Promise<string>;
    };
    const passwordHashB = await bcrypt.hash(userB.password, 10);
    await prisma.user.create({
      data: {
        email: userB.email,
        username: `e2e_userb_${Date.now().toString().slice(-6)}`,
        passwordHash: passwordHashB,
        displayName: userB.displayName,
        settings: { create: {} },
      },
    });
    const loginRes = await request.post(`${API_BASE_URL}/auth/login`, {
      data: {
        email: userB.email,
        password: userB.password,
      },
    });
    expect(loginRes.status()).toBe(200);
    const authB = (await loginRes.json()) as {
      accessToken: string;
      refreshToken: string;
    };

    // Usuário A cria sala Coop
    await pageA.goto('/coop');
    await expect(
      pageA.getByRole('heading', { level: 1, name: /Modo Coop — Cinema em Grupo/i }),
    ).toBeVisible();
    await pageA.getByRole('button', { name: 'Criar sala agora' }).click();
    await expect(pageA).toHaveURL(/\/coop\/[A-Z0-9]+$/);

    const roomCode = pageA.url().split('/').pop()!;
    expect(roomCode.length).toBeGreaterThanOrEqual(4);

    const errorsB: ErrorCollector = { pageErrors: [], serverErrors: [] };
    const contextB = await browser.newContext();
    await contextB.addInitScript(
      ({ accessToken, refreshToken }) => {
        window.localStorage.setItem('cinematch_access_token', accessToken);
        window.localStorage.setItem('cinematch_refresh_token', refreshToken);
      },
      { accessToken: authB.accessToken, refreshToken: authB.refreshToken },
    );

    try {
      const pageB = await contextB.newPage();
      attachErrorListeners(pageB, errorsB, 'userB');

      await pageB.goto('/coop');
      await pageB.locator('input[name="roomCode"]').fill(roomCode);
      await pageB.getByRole('button', { name: 'Entrar na sala' }).click();
      await expect(pageB).toHaveURL(new RegExp(`/coop/${roomCode}$`));

      // Aguarda Usuário A ver os 2 participantes na sala
      await expect(pageA.getByText('Participantes (2)')).toBeVisible({ timeout: 15_000 });

      // Usuário A configura meta = 1 match e inicia rodada
      await pageA.locator('input[name="targetMatches"]').fill('1');
      await pageA.getByRole('button', { name: 'Iniciar rodada' }).click();

      await expect(pageA.getByRole('heading', { name: 'Rodada #1' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(pageB.getByRole('heading', { name: 'Rodada #1' })).toBeVisible({
        timeout: 15_000,
      });

      // Ambos votam Curtir em tempo real até atingir 1 match
      for (let step = 0; step < 12; step += 1) {
        const matchDoneA = await pageA
          .getByText(/Matches da rodada \([1-9]\d*\)/)
          .isVisible()
          .catch(() => false);
        const matchDoneB = await pageB
          .getByText(/Matches da rodada \([1-9]\d*\)/)
          .isVisible()
          .catch(() => false);
        if (matchDoneA && matchDoneB) break;

        const likeA = pageA.getByRole('button', { name: 'Curtir (→)' });
        if (await likeA.isVisible().catch(() => false)) {
          await Promise.all([
            pageA
              .waitForResponse(
                (res) => res.url().includes('/coop/rooms/') && res.url().includes('/vote'),
                { timeout: 3_000 },
              )
              .catch(() => null),
            likeA.click({ timeout: 2_500 }).catch(() => null),
          ]);
        }

        const likeB = pageB.getByRole('button', { name: 'Curtir (→)' });
        if (await likeB.isVisible().catch(() => false)) {
          await Promise.all([
            pageB
              .waitForResponse(
                (res) => res.url().includes('/coop/rooms/') && res.url().includes('/vote'),
                { timeout: 3_000 },
              )
              .catch(() => null),
            likeB.click({ timeout: 2_500 }).catch(() => null),
          ]);
        }
      }

      await expect(pageA.getByText(/Matches da rodada \([1-9]\d*\)/)).toBeVisible({
        timeout: 15_000,
      });
      await expect(pageB.getByText(/Matches da rodada \([1-9]\d*\)/)).toBeVisible({
        timeout: 15_000,
      });

      assertNoErrors(errorsB);
    } finally {
      await contextB.close();
    }
  });

  test('12. /notificacoes abre central de notificações e aba de alertas', async () => {
    await pageA.goto('/notificacoes');
    await expect(
      pageA.getByRole('heading', { level: 1, name: /Notificações & Alertas/i }),
    ).toBeVisible();

    await pageA.getByRole('button', { name: 'Verificar novos lançamentos/episódios' }).click();
    await expect(
      pageA.getByText('Verificação de novos lançamentos e episódios concluída!'),
    ).toBeVisible();

    await pageA.getByRole('tab', { name: /Alertas de lançamento/ }).click();
    await expect(pageA.getByText('Horizonte E2E Alpha')).toBeVisible();
  });

  test('13. /comparar compara dois conteúdos e /sorteio sorteia da Watchlist', async () => {
    await pageA.goto('/comparar');
    await expect(
      pageA.getByRole('heading', { level: 1, name: 'Comparar Títulos' }),
    ).toBeVisible();

    const compareSearch = pageA.locator('#compare-search-input');
    await compareSearch.fill('Horizonte E2E');
    await pageA.getByRole('button', { name: 'Buscar título' }).click();
    await pageA.getByRole('button', { name: 'Adicionar' }).first().click();

    await compareSearch.fill('Sombra E2E');
    await pageA.getByRole('button', { name: 'Buscar título' }).click();
    await pageA.getByRole('button', { name: 'Adicionar' }).first().click();

    await expect(pageA.locator('table')).toBeVisible();
    await expect(pageA.locator('table').getByText('Horizonte E2E Alpha')).toBeVisible();
    await expect(pageA.locator('table').getByText('Sombra E2E Beta')).toBeVisible();

    // Sorteio da Watchlist
    await pageA.goto('/sorteio');
    await expect(
      pageA.getByRole('heading', { level: 1, name: 'Sorteio da Watchlist' }),
    ).toBeVisible();
    await pageA.getByRole('button', { name: 'Sortear da Watchlist' }).click();

    await expect(pageA.getByText(/Sorteado entre \d+ candidato/)).toBeVisible();
    await expect(pageA.getByRole('heading', { level: 2, name: 'Sombra E2E Beta' })).toBeVisible();
  });

  test('14. /configuracoes e Logout retornam para /login', async () => {
    await pageA.goto('/configuracoes');
    await expect(pageA.getByRole('heading', { level: 1, name: 'Configurações' })).toBeVisible();
    await expect(pageA.getByRole('heading', { level: 2, name: 'Perfil da conta' })).toBeVisible();

    // Abre menu do perfil no AppShell e clica em Sair
    await pageA.getByRole('button', { name: new RegExp(userA.displayName) }).click();
    await pageA.getByRole('menuitem', { name: 'Sair' }).click();

    await expect(pageA).toHaveURL(/\/login$/);
    await expect(pageA.getByRole('heading', { name: 'Entrar no CineMatch' })).toBeVisible();
  });
});
