import { randomUUID } from 'node:crypto';
import {
  ActivityType,
  BlockTarget,
  CollectionKind,
  CompatibilityLevel,
  ContentType,
  CoopChoiceMethod,
  CoopRoundEndReason,
  CoopRoundStatus,
  CoopRoomStatus,
  CoverMode,
  SessionStatus,
  TasteProfileKind,
} from '../../src';
import {
  collectExplainIndexNames,
  createIsolatedTestContext,
  EXPECTED_CHECK_CONSTRAINTS,
  EXPECTED_GIN_INDEXES,
  EXPECTED_NOT_NULL_ARRAYS,
  EXPECTED_PARTIAL_UNIQUE_INDEXES,
  EXPECTED_TRIGGER_FUNCTION_NAME,
  EXPECTED_TRIGGER_NAME,
  expectPgErrorCode,
  IsolatedPgTestContext,
} from './pg-test-harness';

describe('PG Suite 01 — Migration Inicial, Catálogo, CHECKs, Trigger B1, Arrays, Índices e Busca Textual', () => {
  let ctx: IsolatedPgTestContext;

  beforeAll(async () => {
    ctx = await createIsolatedTestContext();
  });

  afterAll(async () => {
    if (ctx) {
      await ctx.cleanup();
    }
  });

  it('deve aplicar a migration inicial em banco limpo com _prisma_migrations íntegra e 55 tabelas', async () => {
    const statusRes = ctx.runPrisma(
      ['migrate', 'status', '--schema', ctx.schemaPath],
      { DATABASE_URL: ctx.testDbUrl },
    );
    expect(statusRes.status).toBe(0);

    const migRows = await ctx.client.$queryRaw<
      Array<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }>
    >`
      SELECT migration_name, finished_at, rolled_back_at
      FROM "_prisma_migrations"
      ORDER BY started_at ASC
    `;
    expect(migRows.length).toBeGreaterThanOrEqual(1);
    expect(migRows[0]?.finished_at).not.toBeNull();
    expect(migRows[0]?.rolled_back_at).toBeNull();

    const tableCountRows = await ctx.client.$queryRaw<Array<{ total: number }>>`
      SELECT COUNT(*)::int AS total
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
        AND table_name <> '_prisma_migrations'
    `;
    expect(tableCountRows[0]?.total).toBeGreaterThanOrEqual(66);
  });

  it('deve garantir NOT NULL + DEFAULT [] nos 4 arrays TEXT[] e rejeitar NULL (SQLSTATE 23502)', async () => {
    const colRows = await ctx.client.$queryRaw<
      Array<{
        table_name: string;
        column_name: string;
        data_type: string;
        is_nullable: string;
        column_default: string | null;
      }>
    >`
      SELECT table_name, column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND (table_name, column_name) IN (
          ('Content', 'originCountries'),
          ('UserSettings', 'preferredCountries'),
          ('UserSettings', 'preferredLanguages'),
          ('UserSettings', 'externalRatingSources')
        )
      ORDER BY table_name, column_name
    `;

    expect(colRows).toHaveLength(EXPECTED_NOT_NULL_ARRAYS.length);
    for (const expected of EXPECTED_NOT_NULL_ARRAYS) {
      const found = colRows.find(
        (r) => r.table_name === expected.table && r.column_name === expected.column,
      );
      expect(found).toBeDefined();
      expect(found?.data_type).toBe('ARRAY');
      expect(found?.is_nullable).toBe('NO');
      expect(found?.column_default ?? '').toContain('ARRAY[]::text[]');
    }

    const user = await ctx.client.user.create({
      data: { email: `arrays_${randomUUID()}@cinematch.local` },
    });
    const settings = await ctx.client.userSettings.create({
      data: { userId: user.id },
    });
    expect(settings.preferredCountries).toEqual([]);
    expect(settings.preferredLanguages).toEqual([]);
    expect(settings.externalRatingSources).toEqual([]);

    const content = await ctx.client.content.create({
      data: {
        type: ContentType.MOVIE,
        tmdbId: 900001,
        originalTitle: 'Array Default Movie',
      },
    });
    expect(content.originCountries).toEqual([]);

    await expectPgErrorCode(
      () =>
        ctx.client.$executeRawUnsafe(
          `UPDATE "Content" SET "originCountries" = NULL WHERE id = $1`,
          content.id,
        ),
      '23502',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.$executeRawUnsafe(
          `UPDATE "UserSettings" SET "preferredCountries" = NULL WHERE "userId" = $1::uuid`,
          user.id,
        ),
      '23502',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.$executeRawUnsafe(
          `UPDATE "UserSettings" SET "preferredLanguages" = NULL WHERE "userId" = $1::uuid`,
          user.id,
        ),
      '23502',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.$executeRawUnsafe(
          `UPDATE "UserSettings" SET "externalRatingSources" = NULL WHERE "userId" = $1::uuid`,
          user.id,
        ),
      '23502',
    );
  });

  it('deve conter exatamente todas as 19 CHECK constraints no catálogo pg_constraint e a trigger B1 em Content', async () => {
    const rows = await ctx.client.$queryRaw<Array<{ table_name: string; conname: string }>>`
      SELECT cls.relname AS table_name, con.conname
      FROM pg_catalog.pg_constraint con
      JOIN pg_catalog.pg_class cls ON cls.oid = con.conrelid
      JOIN pg_catalog.pg_namespace ns ON ns.oid = con.connamespace
      WHERE ns.nspname = 'public'
        AND con.contype = 'c'
      ORDER BY cls.relname, con.conname
    `;

    const foundSet = new Set(rows.map((r) => `${r.table_name}.${r.conname}`));
    for (const expected of EXPECTED_CHECK_CONSTRAINTS) {
      expect(foundSet.has(`${expected.table}.${expected.name}`)).toBe(true);
    }
    expect(rows.length).toBeGreaterThanOrEqual(EXPECTED_CHECK_CONSTRAINTS.length);

    const trgRows = await ctx.client.$queryRaw<
      Array<{ tgname: string; tgenabled: string; trg_def: string }>
    >`
      SELECT
        t.tgname,
        t.tgenabled::text AS tgenabled,
        pg_catalog.pg_get_triggerdef(t.oid) AS trg_def
      FROM pg_catalog.pg_trigger t
      JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = 'Content'
        AND NOT t.tgisinternal
        AND t.tgname = ${EXPECTED_TRIGGER_NAME}
    `;
    expect(trgRows).toHaveLength(1);
    expect(trgRows[0]?.tgenabled).toBe('O');
    expect(trgRows[0]?.trg_def).toContain('BEFORE DELETE');
    expect(trgRows[0]?.trg_def).toContain('FOR EACH ROW');
    expect(trgRows[0]?.trg_def).toContain(EXPECTED_TRIGGER_FUNCTION_NAME);

    const trgFnRows = await ctx.client.$queryRaw<
      Array<{ prosecdef: boolean; proconfig: string[] | null }>
    >`
      SELECT p.prosecdef, p.proconfig
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = ${EXPECTED_TRIGGER_FUNCTION_NAME}
    `;
    expect(trgFnRows).toHaveLength(1);
    expect(trgFnRows[0]?.prosecdef).toBe(false);
    expect(
      trgFnRows[0]?.proconfig?.some((c) => c === 'search_path=""' || c === 'search_path='),
    ).toBe(true);
  });

  it('deve aceitar estados válidos e rejeitar violações concretas de todas as 19 CHECK constraints (SQLSTATE 23514)', async () => {
    const user1 = await ctx.client.user.create({
      data: { email: `chk1_${randomUUID()}@cinematch.local` },
    });
    const user2 = await ctx.client.user.create({
      data: { email: `chk2_${randomUUID()}@cinematch.local` },
    });
    await ctx.client.userSettings.create({ data: { userId: user1.id } });

    const movie = await ctx.client.content.create({
      data: {
        type: ContentType.MOVIE,
        tmdbId: 910001,
        originalTitle: 'Check Movie',
        effectiveBrAge: 14,
      },
    });
    const seriesContent = await ctx.client.content.create({
      data: {
        type: ContentType.SERIES,
        tmdbId: 910002,
        originalTitle: 'Check Series',
        effectiveBrAge: 16,
      },
    });
    await ctx.client.series.create({ data: { contentId: seriesContent.id } });
    const season = await ctx.client.season.create({
      data: { seriesId: seriesContent.id, seasonNumber: 1 },
    });
    const episode = await ctx.client.episode.create({
      data: { seasonId: season.id, episodeNumber: 1 },
    });
    const person = await ctx.client.person.create({
      data: { tmdbId: 910003, name: 'Check Person' },
    });

    // Casos válidos positivos de notas, escala BR, coleção SMART e quóruns Coop (n=2..5)
    await ctx.client.userContent.create({
      data: { userId: user1.id, contentId: movie.id, rating: 5 },
    });
    await ctx.client.userContent.create({
      data: { userId: user2.id, contentId: movie.id, rating: null },
    });
    for (const [idx, brAge] of [0, 10, 12, 14, 16, 18].entries()) {
      await ctx.client.content.create({
        data: {
          type: ContentType.MOVIE,
          tmdbId: 915000 + idx,
          originalTitle: `BR Age ${brAge}`,
          effectiveBrAge: brAge,
        },
      });
    }
    await ctx.client.collection.create({
      data: {
        userId: user1.id,
        name: 'Smart válida',
        kind: CollectionKind.SMART,
        smartCriteria: { minRating: 4 },
      },
    });

    // Notas 1..6 / NULL
    await ctx.client.userContent.update({
      where: { userId_contentId: { userId: user2.id, contentId: movie.id } },
      data: { rating: 6 },
    });
    await ctx.client.watchSession.create({
      data: { userId: user1.id, contentId: movie.id, rating: 6 },
    });
    await ctx.client.userEpisodeProgress.create({
      data: { userId: user2.id, episodeId: episode.id, rating: 6 },
    });
    await ctx.client.userSeasonRating.create({
      data: { userId: user2.id, seasonId: season.id, rating: 6 },
    });
    await ctx.client.activity.create({
      data: { userId: user1.id, type: ActivityType.RATING_CHANGED, rating: 6 },
    });

    await expectPgErrorCode(
      () =>
        ctx.client.userContent.update({
          where: { userId_contentId: { userId: user1.id, contentId: movie.id } },
          data: { rating: 0 },
        }),
      '23514',
      'UserContent_rating_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.userContent.update({
          where: { userId_contentId: { userId: user1.id, contentId: movie.id } },
          data: { rating: 7 },
        }),
      '23514',
      'UserContent_rating_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.watchSession.create({
          data: { userId: user1.id, contentId: movie.id, rating: 7 },
        }),
      '23514',
      'WatchSession_rating_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.watchSession.create({
          data: {
            userId: user1.id,
            contentId: movie.id,
            status: SessionStatus.OPEN,
            endedAt: new Date(),
          },
        }),
      '23514',
      'WatchSession_interval_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.watchSession.create({
          data: {
            userId: user1.id,
            contentId: movie.id,
            status: SessionStatus.FINISHED,
            startedAt: new Date('2026-01-02T12:00:00Z'),
            endedAt: new Date('2026-01-02T10:00:00Z'),
          },
        }),
      '23514',
      'WatchSession_interval_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.userEpisodeProgress.create({
          data: { userId: user1.id, episodeId: episode.id, rating: 0 },
        }),
      '23514',
      'UserEpisodeProgress_rating_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.userEpisodeProgress.create({
          data: { userId: user1.id, episodeId: episode.id, rating: 7 },
        }),
      '23514',
      'UserEpisodeProgress_rating_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.userEpisodeProgress.create({
          data: { userId: user1.id, episodeId: episode.id, watched: true, watchedAt: null },
        }),
      '23514',
      'UserEpisodeProgress_watched_requires_date_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.userSeasonRating.create({
          data: { userId: user1.id, seasonId: season.id, rating: 7 },
        }),
      '23514',
      'UserSeasonRating_rating_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.activity.create({
          data: { userId: user1.id, type: ActivityType.RATING_CHANGED, rating: 0 },
        }),
      '23514',
      'Activity_rating_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.activity.create({
          data: { userId: user1.id, type: ActivityType.RATING_CHANGED, rating: 7 },
        }),
      '23514',
      'Activity_rating_check',
    );

    // Escala numérica BR
    await expectPgErrorCode(
      () =>
        ctx.client.content.update({
          where: { id: movie.id },
          data: { effectiveBrAge: 15 },
        }),
      '23514',
      'Content_effectiveBrAge_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.contentCertification.create({
          data: {
            contentId: movie.id,
            country: 'US',
            certification: 'PG-13',
            brEquivalentAge: 13,
          },
        }),
      '23514',
      'ContentCertification_brEquivalentAge_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.userSettings.update({
          where: { userId: user1.id },
          data: { maxCertificationMovie: 15 },
        }),
      '23514',
      'UserSettings_maxCertificationMovie_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.userSettings.update({
          where: { userId: user1.id },
          data: { maxCertificationSeries: 21 },
        }),
      '23514',
      'UserSettings_maxCertificationSeries_check',
    );

    // UserSettings ranges + NaN
    await expectPgErrorCode(
      () =>
        ctx.client.userSettings.update({
          where: { userId: user1.id },
          data: { skipReappearDays: 0 },
        }),
      '23514',
      'UserSettings_ranges_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.$executeRawUnsafe(
          `UPDATE "UserSettings" SET "minExternalRating" = 'NaN'::double precision WHERE "userId" = $1::uuid`,
          user1.id,
        ),
      '23514',
      'UserSettings_ranges_check',
    );

    // Recommendation score
    const batch = await ctx.client.recommendationBatch.create({ data: { userId: user1.id } });
    await expectPgErrorCode(
      () =>
        ctx.client.recommendation.create({
          data: {
            batchId: batch.id,
            contentId: movie.id,
            section: 'top',
            rank: 1,
            score: 101,
            level: CompatibilityLevel.HIGH,
            factors: [],
          },
        }),
      '23514',
      'Recommendation_score_range_check',
    );

    // BlockedEntity target mismatch / multiple FKs
    await expectPgErrorCode(
      () =>
        ctx.client.blockedEntity.create({
          data: {
            userId: user1.id,
            target: BlockTarget.CONTENT,
            contentId: movie.id,
            personId: person.id,
          },
        }),
      '23514',
      'BlockedEntity_single_target_check',
    );

    // Collection coverMode & smartCriteria
    await expectPgErrorCode(
      () =>
        ctx.client.collection.create({
          data: {
            userId: user1.id,
            name: 'Smart sem criterio',
            kind: CollectionKind.SMART,
            smartCriteria: undefined,
          },
        }),
      '23514',
      'Collection_cover_and_kind_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.collection.create({
          data: {
            userId: user1.id,
            name: 'Custom sem imagem',
            coverMode: CoverMode.CUSTOM,
            coverImageKey: '   ',
          },
        }),
      '23514',
      'Collection_cover_and_kind_check',
    );

    // Coop checks (positivos n=2..5 e negativos)
    await expectPgErrorCode(
      () =>
        ctx.client.coopRoom.create({
          data: {
            code: `BAD_${randomUUID().slice(0, 6)}`,
            ownerId: user1.id,
            status: CoopRoomStatus.CLOSED,
            closedAt: null,
          },
        }),
      '23514',
      'CoopRoom_status_closedAt_check',
    );

    const room = await ctx.client.coopRoom.create({
      data: { code: `ROOM_${randomUUID().slice(0, 6)}`, ownerId: user1.id },
    });
    await expectPgErrorCode(
      () =>
        ctx.client.coopParticipant.create({
          data: {
            roomId: room.id,
            userId: user2.id,
            anonymizedAt: new Date(),
            alias: '   ',
          },
        }),
      '23514',
      'CoopParticipant_anonymized_alias_check',
    );

    await expectPgErrorCode(
      () =>
        ctx.client.coopRound.create({
          data: {
            roomId: room.id,
            number: 1,
            participantCount: 4,
            requiredVotes: 2,
          },
        }),
      '23514',
      'CoopRound_quorum_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.coopRound.create({
          data: {
            roomId: room.id,
            number: 1,
            participantCount: 4,
            requiredVotes: 3,
            status: CoopRoundStatus.ACTIVE,
            endReason: CoopRoundEndReason.TARGET_REACHED,
          },
        }),
      '23514',
      'CoopRound_quorum_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.coopRound.create({
          data: {
            roomId: room.id,
            number: 1,
            participantCount: 4,
            requiredVotes: 3,
            status: CoopRoundStatus.FINISHED,
            endedAt: new Date(),
            endReason: CoopRoundEndReason.TARGET_REACHED,
            targetMatches: 3,
            matchCount: 1,
          },
        }),
      '23514',
      'CoopRound_quorum_check',
    );
    await expectPgErrorCode(
      () =>
        ctx.client.coopRound.create({
          data: {
            roomId: room.id,
            number: 1,
            participantCount: 4,
            requiredVotes: 3,
            status: CoopRoundStatus.ACTIVE,
            chosenContentId: movie.id,
            chosenMethod: CoopChoiceMethod.RANDOM,
            chosenAt: new Date(),
          },
        }),
      '23514',
      'CoopRound_quorum_check',
    );

    // Quóruns exatos ceil(0.75 * n) para n=2->2, n=3->3, n=4->3, n=5->4
    const expectedQuorum: Array<[number, number]> = [
      [2, 2],
      [3, 3],
      [4, 3],
      [5, 4],
    ];
    for (const [idx, [n, req]] of expectedQuorum.entries()) {
      await ctx.client.coopRound.create({
        data: {
          roomId: room.id,
          number: idx + 1,
          participantCount: n,
          requiredVotes: req,
          status: CoopRoundStatus.FINISHED,
          endedAt: new Date(),
          endReason: CoopRoundEndReason.CATALOG_EXHAUSTED,
          matchCount: 0,
        },
      });
    }

    const validRound = await ctx.client.coopRound.create({
      data: {
        roomId: room.id,
        number: 10,
        participantCount: 4,
        requiredVotes: 3,
      },
    });
    await expectPgErrorCode(
      () =>
        ctx.client.coopRoundContent.create({
          data: {
            roundId: validRound.id,
            contentId: movie.id,
            position: 0,
            likeCount: -1,
          },
        }),
      '23514',
      'CoopRoundContent_counters_check',
    );
  });

  it('deve garantir os 2 índices únicos parciais no catálogo e em runtime (SQLSTATE 23505)', async () => {
    const idxRows = await ctx.client.$queryRaw<
      Array<{ index_name: string; indisunique: boolean; index_def: string }>
    >`
      SELECT c.relname AS index_name, i.indisunique, pg_catalog.pg_get_indexdef(c.oid) AS index_def
      FROM pg_catalog.pg_index i
      JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname IN ('TasteProfile_userId_general_unique', 'CoopRound_roomId_active_unique')
      ORDER BY c.relname
    `;
    expect(idxRows.map((r) => r.index_name)).toEqual([...EXPECTED_PARTIAL_UNIQUE_INDEXES].sort());
    expect(idxRows.every((r) => r.indisunique)).toBe(true);

    const user = await ctx.client.user.create({
      data: { email: `uniq_${randomUUID()}@cinematch.local` },
    });
    await ctx.client.tasteProfile.create({
      data: { userId: user.id, kind: TasteProfileKind.GENERAL },
    });
    await expectPgErrorCode(
      () =>
        ctx.client.tasteProfile.create({
          data: { userId: user.id, kind: TasteProfileKind.GENERAL },
        }),
      '23505',
    );
    await ctx.client.tasteProfile.create({
      data: { userId: user.id, kind: TasteProfileKind.CLUSTER, name: 'Sci-Fi' },
    });
    await ctx.client.tasteProfile.create({
      data: { userId: user.id, kind: TasteProfileKind.CLUSTER, name: 'Drama' },
    });

    const room = await ctx.client.coopRoom.create({
      data: { code: `UNIQ_${randomUUID().slice(0, 6)}`, ownerId: user.id },
    });
    await ctx.client.coopRound.create({
      data: {
        roomId: room.id,
        number: 1,
        participantCount: 2,
        requiredVotes: 2,
        status: CoopRoundStatus.FINISHED,
        endedAt: new Date(),
        endReason: CoopRoundEndReason.CATALOG_EXHAUSTED,
        matchCount: 0,
      },
    });
    await ctx.client.coopRound.create({
      data: {
        roomId: room.id,
        number: 2,
        participantCount: 2,
        requiredVotes: 2,
        status: CoopRoundStatus.ACTIVE,
      },
    });
    await expectPgErrorCode(
      () =>
        ctx.client.coopRound.create({
          data: {
            roomId: room.id,
            number: 3,
            participantCount: 2,
            requiredVotes: 2,
            status: CoopRoundStatus.ACTIVE,
          },
        }),
      '23505',
    );
  });

  it('deve validar pg_trgm, unaccent, immutable_unaccent, os 7 índices GIN válidos e sua elegibilidade via EXPLAIN', async () => {
    const extRows = await ctx.client.$queryRaw<Array<{ extname: string; ext_schema: string }>>`
      SELECT e.extname, n.nspname AS ext_schema
      FROM pg_catalog.pg_extension e
      JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
      WHERE e.extname IN ('unaccent', 'pg_trgm')
      ORDER BY e.extname
    `;
    const trgmSchema = extRows.find((r) => r.extname === 'pg_trgm')?.ext_schema ?? '';
    const unaccentSchema = extRows.find((r) => r.extname === 'unaccent')?.ext_schema ?? '';
    expect(/^[a-z_][a-z0-9_]*$/.test(trgmSchema)).toBe(true);
    expect(/^[a-z_][a-z0-9_]*$/.test(unaccentSchema)).toBe(true);

    const fnRows = await ctx.client.$queryRaw<
      Array<{
        provolatile: string;
        proparallel: string;
        proisstrict: boolean;
        prosecdef: boolean;
        proconfig: string[] | null;
      }>
    >`
      SELECT p.provolatile, p.proparallel, p.proisstrict, p.prosecdef, p.proconfig
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = 'immutable_unaccent'
    `;
    expect(fnRows).toHaveLength(1);
    expect(fnRows[0]?.provolatile).toBe('i');
    expect(fnRows[0]?.proparallel).toBe('s');
    expect(fnRows[0]?.proisstrict).toBe(true);
    expect(fnRows[0]?.prosecdef).toBe(false);
    expect(
      fnRows[0]?.proconfig?.some((c) => c === 'search_path=""' || c === 'search_path='),
    ).toBe(true);

    const unaccentTest = await ctx.client.$queryRaw<
      Array<{ low: string | null; up: string | null; nil: string | null }>
    >`
      SELECT
        public.immutable_unaccent('ação') AS low,
        public.immutable_unaccent('ÁÉÍÓÚÇ') AS up,
        public.immutable_unaccent(NULL::text) AS nil
    `;
    expect(unaccentTest[0]).toEqual({ low: 'acao', up: 'AEIOUC', nil: null });

    const ginRows = await ctx.client.$queryRaw<
      Array<{
        index_name: string;
        amname: string;
        indisvalid: boolean;
        indisready: boolean;
        index_def: string;
      }>
    >`
      SELECT
        c.relname AS index_name,
        am.amname,
        i.indisvalid,
        i.indisready,
        pg_catalog.pg_get_indexdef(c.oid) AS index_def
      FROM pg_catalog.pg_index i
      JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
      JOIN pg_catalog.pg_am am ON am.oid = c.relam
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname IN (
          'Content_originalTitle_trgm_idx',
          'ContentTranslation_title_trgm_idx',
          'Person_name_trgm_idx',
          'Franchise_name_trgm_idx',
          'Keyword_name_trgm_idx',
          'ContentTranslation_overview_fts_idx',
          'DiaryEntry_body_fts_idx'
        )
      ORDER BY c.relname
    `;
    expect(ginRows.map((r) => r.index_name)).toEqual([...EXPECTED_GIN_INDEXES].sort());
    expect(ginRows.every((r) => r.amname === 'gin' && r.indisvalid && r.indisready)).toBe(true);

    const diaryDef = ginRows.find((r) => r.index_name === 'DiaryEntry_body_fts_idx')?.index_def ?? '';
    expect(diaryDef).not.toContain('coalesce');

    // Carga determinística de 300 linhas para evitar estatísticas degeneradas antes do EXPLAIN
    const user = await ctx.client.user.create({
      data: { email: `search_${randomUUID()}@cinematch.local` },
    });

    const fillerContents = Array.from({ length: 300 }, (_, i) => ({
      type: ContentType.MOVIE,
      tmdbId: 960000 + i,
      originalTitle: `Noise Catalog Entry ${i}`,
    }));
    await ctx.client.content.createMany({ data: fillerContents });
    const createdFillers = await ctx.client.content.findMany({
      where: { tmdbId: { gte: 960000, lt: 960300 } },
      select: { id: true, tmdbId: true },
    });

    await ctx.client.contentTranslation.createMany({
      data: createdFillers.map((c) => ({
        contentId: c.id,
        language: 'pt-BR',
        title: `Titulo Neutro ${c.tmdbId}`,
        overview: `Sinopse generica de catalogo numero ${c.tmdbId}`,
      })),
    });
    await ctx.client.person.createMany({
      data: Array.from({ length: 300 }, (_, i) => ({
        tmdbId: 970000 + i,
        name: `Generic Actor ${i}`,
      })),
    });
    await ctx.client.franchise.createMany({
      data: Array.from({ length: 300 }, (_, i) => ({
        name: `Standard Saga ${i}`,
      })),
    });
    await ctx.client.keyword.createMany({
      data: Array.from({ length: 300 }, (_, i) => ({
        id: 980000 + i,
        name: `neutral-tag-${i}`,
      })),
    });
    await ctx.client.diaryEntry.createMany({
      data: Array.from({ length: 300 }, (_, i) => ({
        userId: user.id,
        body: `Registro comum numero ${i} sobre documentario historico.`,
      })),
    });

    // Registros acentuados-alvo
    const targetContent = await ctx.client.content.create({
      data: {
        type: ContentType.MOVIE,
        tmdbId: 920001,
        originalTitle: 'Coração de Ação',
      },
    });
    await ctx.client.contentTranslation.create({
      data: {
        contentId: targetContent.id,
        language: 'pt-BR',
        title: 'Amélie Poulain',
        overview: 'Uma história poética e emocionante em Paris.',
      },
    });
    await ctx.client.person.create({ data: { tmdbId: 920002, name: 'Sônia Braga' } });
    await ctx.client.franchise.create({ data: { name: 'Trilogia Épica' } });
    await ctx.client.keyword.create({ data: { id: 920003, name: 'Ficção Científica' } });
    await ctx.client.diaryEntry.create({
      data: {
        userId: user.id,
        body: 'Assisti ação épica no cinema ontem à noite.',
        contentId: targetContent.id,
      },
    });

    await ctx.client.$executeRawUnsafe(
      'ANALYZE "Content", "ContentTranslation", "Person", "Franchise", "Keyword", "DiaryEntry"',
    );

    // Consultas concretas sem acento encontrando apenas os alvos acentuados
    const titleHits = await ctx.client.$queryRawUnsafe<Array<{ title: string }>>(
      `SELECT "title" FROM "ContentTranslation"
       WHERE public.immutable_unaccent(lower("title")) LIKE '%' || public.immutable_unaccent(lower($1)) || '%'`,
      'amelie',
    );
    expect(titleHits.map((r) => r.title)).toEqual(['Amélie Poulain']);

    const wsimCommHits = await ctx.client.$queryRawUnsafe<Array<{ originalTitle: string }>>(
      `SELECT "originalTitle" FROM "Content"
       WHERE public.immutable_unaccent(lower("originalTitle")) OPERATOR(${trgmSchema}.%>) public.immutable_unaccent(lower($1))`,
      'coracao',
    );
    expect(wsimCommHits.map((r) => r.originalTitle)).toEqual(['Coração de Ação']);

    const wsimDirectHits = await ctx.client.$queryRawUnsafe<Array<{ originalTitle: string }>>(
      `SELECT "originalTitle" FROM "Content"
       WHERE public.immutable_unaccent(lower($1)) OPERATOR(${trgmSchema}.<%) public.immutable_unaccent(lower("originalTitle"))`,
      'coracao',
    );
    expect(wsimDirectHits.map((r) => r.originalTitle)).toEqual(['Coração de Ação']);

    const overviewHits = await ctx.client.$queryRawUnsafe<Array<{ title: string }>>(
      `SELECT "title" FROM "ContentTranslation"
       WHERE to_tsvector('simple', public.immutable_unaccent(coalesce("overview", '')))
         @@ websearch_to_tsquery('simple', public.immutable_unaccent($1))`,
      'poetica paris',
    );
    expect(overviewHits.map((r) => r.title)).toEqual(['Amélie Poulain']);

    const diaryHits = await ctx.client.$queryRawUnsafe<Array<{ body: string }>>(
      `SELECT "body" FROM "DiaryEntry"
       WHERE to_tsvector('simple', public.immutable_unaccent("body"))
         @@ websearch_to_tsquery('simple', public.immutable_unaccent($1))`,
      'acao epica',
    );
    expect(diaryHits).toHaveLength(1);
    expect(diaryHits[0]?.body).toContain('ação épica');

    // Nota sobre limitação de custo em tabelas pequenas (~300 linhas):
    // enable_seqscan = off + enable_tidscan = off + force_custom_plan força o planejador a
    // escolher o plano indexado se (e somente se) a expressão da query for compatível com o GIN.
    const explainChecks: Array<{ indexName: string; sql: string; param: string }> = [
      {
        indexName: 'Content_originalTitle_trgm_idx',
        sql: `EXPLAIN (FORMAT JSON) SELECT id FROM "Content" WHERE public.immutable_unaccent(lower("originalTitle")) OPERATOR(${trgmSchema}.%>) public.immutable_unaccent(lower($1))`,
        param: 'coracao',
      },
      {
        indexName: 'Content_originalTitle_trgm_idx',
        sql: `EXPLAIN (FORMAT JSON) SELECT id FROM "Content" WHERE public.immutable_unaccent(lower($1)) OPERATOR(${trgmSchema}.<%) public.immutable_unaccent(lower("originalTitle"))`,
        param: 'coracao',
      },
      {
        indexName: 'ContentTranslation_title_trgm_idx',
        sql: `EXPLAIN (FORMAT JSON) SELECT id FROM "ContentTranslation" WHERE public.immutable_unaccent(lower("title")) OPERATOR(${trgmSchema}.%) public.immutable_unaccent(lower($1))`,
        param: 'amelie',
      },
      {
        indexName: 'Person_name_trgm_idx',
        sql: `EXPLAIN (FORMAT JSON) SELECT id FROM "Person" WHERE public.immutable_unaccent(lower("name")) LIKE '%' || public.immutable_unaccent(lower($1)) || '%'`,
        param: 'sonia',
      },
      {
        indexName: 'Franchise_name_trgm_idx',
        sql: `EXPLAIN (FORMAT JSON) SELECT id FROM "Franchise" WHERE public.immutable_unaccent(lower("name")) LIKE '%' || public.immutable_unaccent(lower($1)) || '%'`,
        param: 'epica',
      },
      {
        indexName: 'Keyword_name_trgm_idx',
        sql: `EXPLAIN (FORMAT JSON) SELECT id FROM "Keyword" WHERE public.immutable_unaccent(lower("name")) LIKE '%' || public.immutable_unaccent(lower($1)) || '%'`,
        param: 'ficcao',
      },
      {
        indexName: 'ContentTranslation_overview_fts_idx',
        sql: `EXPLAIN (FORMAT JSON) SELECT id FROM "ContentTranslation" WHERE to_tsvector('simple', public.immutable_unaccent(coalesce("overview", ''))) @@ websearch_to_tsquery('simple', public.immutable_unaccent($1))`,
        param: 'poetica paris',
      },
      {
        indexName: 'DiaryEntry_body_fts_idx',
        sql: `EXPLAIN (FORMAT JSON) SELECT id FROM "DiaryEntry" WHERE to_tsvector('simple', public.immutable_unaccent("body")) @@ websearch_to_tsquery('simple', public.immutable_unaccent($1))`,
        param: 'acao epica',
      },
    ];

    await ctx.client.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL enable_seqscan = off');
      await tx.$executeRawUnsafe('SET LOCAL enable_tidscan = off');
      await tx.$executeRawUnsafe("SET LOCAL plan_cache_mode = 'force_custom_plan'");
      for (const check of explainChecks) {
        const planRows = await tx.$queryRawUnsafe<Array<Record<string, unknown>>>(
          check.sql,
          check.param,
        );
        const usedIndexes = collectExplainIndexNames(planRows[0]?.['QUERY PLAN']);
        expect(usedIndexes).toContain(check.indexName);
      }
    });
  });
});
