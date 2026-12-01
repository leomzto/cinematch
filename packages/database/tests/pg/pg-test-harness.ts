import { spawnSync, SpawnSyncReturns } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Prisma, PrismaClient } from '../../src';

export const PACKAGE_ROOT = path.resolve(__dirname, '../..');
export const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
export const SCHEMA_PATH = path.join(PACKAGE_ROOT, 'prisma', 'schema.prisma');
export const MIGRATIONS_DIR = path.join(PACKAGE_ROOT, 'prisma', 'migrations');
export const PRISMA_CLI_PATH = path.join(REPO_ROOT, 'node_modules', 'prisma', 'build', 'index.js');

export const EXPECTED_TRIGGER_NAME = 'Content_reset_collection_poster_cover_trg';
export const EXPECTED_TRIGGER_FUNCTION_NAME = 'reset_collection_poster_cover_on_content_delete';

export const EXPECTED_NOT_NULL_ARRAYS = [
  { table: 'Content', column: 'originCountries' },
  { table: 'UserSettings', column: 'externalRatingSources' },
  { table: 'UserSettings', column: 'preferredCountries' },
  { table: 'UserSettings', column: 'preferredLanguages' },
] as const;

export const EXPECTED_CHECK_CONSTRAINTS = [
  { table: 'Activity', name: 'Activity_rating_check' },
  { table: 'BlockedEntity', name: 'BlockedEntity_single_target_check' },
  { table: 'Collection', name: 'Collection_cover_and_kind_check' },
  { table: 'Content', name: 'Content_effectiveBrAge_check' },
  { table: 'ContentCertification', name: 'ContentCertification_brEquivalentAge_check' },
  { table: 'CoopParticipant', name: 'CoopParticipant_anonymized_alias_check' },
  { table: 'CoopRoom', name: 'CoopRoom_status_closedAt_check' },
  { table: 'CoopRound', name: 'CoopRound_quorum_check' },
  { table: 'CoopRoundContent', name: 'CoopRoundContent_counters_check' },
  { table: 'Recommendation', name: 'Recommendation_score_range_check' },
  { table: 'UserContent', name: 'UserContent_rating_check' },
  { table: 'UserEpisodeProgress', name: 'UserEpisodeProgress_rating_check' },
  { table: 'UserEpisodeProgress', name: 'UserEpisodeProgress_watched_requires_date_check' },
  { table: 'UserSeasonRating', name: 'UserSeasonRating_rating_check' },
  { table: 'UserSettings', name: 'UserSettings_maxCertificationMovie_check' },
  { table: 'UserSettings', name: 'UserSettings_maxCertificationSeries_check' },
  { table: 'UserSettings', name: 'UserSettings_ranges_check' },
  { table: 'WatchSession', name: 'WatchSession_interval_check' },
  { table: 'WatchSession', name: 'WatchSession_rating_check' },
] as const;

export const EXPECTED_PARTIAL_UNIQUE_INDEXES = [
  'CoopRound_roomId_active_unique',
  'TasteProfile_userId_general_unique',
] as const;

export const EXPECTED_GIN_INDEXES = [
  'Content_originalTitle_trgm_idx',
  'ContentTranslation_title_trgm_idx',
  'Person_name_trgm_idx',
  'Franchise_name_trgm_idx',
  'Keyword_name_trgm_idx',
  'ContentTranslation_overview_fts_idx',
  'DiaryEntry_body_fts_idx',
] as const;

export const PROTECTED_MANUAL_INDEXES: readonly string[] = [
  ...EXPECTED_PARTIAL_UNIQUE_INDEXES,
  ...EXPECTED_GIN_INDEXES,
];

export const PROTECTED_FUNCTIONS = [
  'immutable_unaccent',
  EXPECTED_TRIGGER_FUNCTION_NAME,
] as const;

const ALLOWED_LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const TEST_DB_NAME_PATTERN = /^(?:cinematch_pgtest|cinematch_shadow)_[a-z0-9_]+$/;
const FORBIDDEN_DROP_DB_NAMES = new Set(['cinematch', 'postgres', 'template0', 'template1']);

export interface IsolatedPgTestContext {
  dbName: string;
  testDbUrl: string;
  adminClient: PrismaClient;
  client: PrismaClient;
  schemaPath: string;
  migrationsDir: string;
  runPrisma: (
    args: string[],
    extraEnv?: Record<string, string | undefined>,
  ) => SpawnSyncReturns<string>;
  createTempDb: (prefix: 'cinematch_shadow' | 'cinematch_pgtest') => Promise<{
    dbName: string;
    url: string;
  }>;
  dropTempDb: (dbName: string) => Promise<void>;
  cleanup: () => Promise<void>;
}

export function assertPgTestsEnabled(): void {
  if (process.env.RUN_PG_TESTS !== 'true') {
    throw new Error(
      'Suíte PostgreSQL bloqueada por segurança. Defina RUN_PG_TESTS=true quando o PostgreSQL estiver ativo e a migration inicial tiver sido criada.',
    );
  }
}

export function assertSafeTestHost(baseUrl: string): void {
  const parsed = new URL(baseUrl);
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_LOCAL_HOSTS.has(host) && process.env.ALLOW_REMOTE_PG_TESTS !== 'true') {
    throw new Error(
      `Host PostgreSQL recusado por segurança (${host}). Apenas localhost/127.0.0.1/::1 são permitidos sem ALLOW_REMOTE_PG_TESTS=true.`,
    );
  }
}

export function buildDatabaseUrl(baseUrl: string, dbName: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${dbName}`;
  return url.toString();
}

export function withConnectionLimit(dbUrl: string, limit: number): string {
  const url = new URL(dbUrl);
  url.searchParams.set('connection_limit', String(limit));
  return url.toString();
}

export function createDedicatedClient(dbUrl: string, connectionLimit = 1): PrismaClient {
  return new PrismaClient({
    datasourceUrl: withConnectionLimit(dbUrl, connectionLimit),
  });
}

function resolveBaseDatabaseUrl(): string {
  const fromEnv = process.env.PG_TEST_ADMIN_URL ?? process.env.DATABASE_URL;
  if (fromEnv && fromEnv.trim().length > 0) {
    return fromEnv.trim();
  }
  return 'postgresql://cinematch:cinematch@localhost:5432/cinematch?schema=public';
}

export function runPrismaCommand(
  args: string[],
  extraEnv?: Record<string, string | undefined>,
): SpawnSyncReturns<string> {
  if (!fs.existsSync(PRISMA_CLI_PATH)) {
    throw new Error(`CLI do Prisma não encontrada em ${PRISMA_CLI_PATH}.`);
  }

  const normalizedArgs = args.map((arg, idx) => {
    const prev = args[idx - 1];
    if (
      (prev === '--schema' || prev === '--from-migrations' || prev === '--to-schema-datamodel') &&
      !path.isAbsolute(arg)
    ) {
      return path.resolve(REPO_ROOT, arg);
    }
    return arg;
  });

  return spawnSync(process.execPath, [PRISMA_CLI_PATH, ...normalizedArgs], {
    // Run from PACKAGE_ROOT so Prisma reads packages/database/package.json (avoids UTF-8 BOM in root package.json)
    cwd: PACKAGE_ROOT,
    env: {
      ...process.env,
      ...extraEnv,
    },
    encoding: 'utf-8',
    shell: false,
  });
}

export async function createIsolatedTestContext(): Promise<IsolatedPgTestContext> {
  assertPgTestsEnabled();

  if (!fs.existsSync(MIGRATIONS_DIR)) {
    throw new Error(
      `Diretório de migrations não encontrado em ${MIGRATIONS_DIR}. Gere e aprove a migration inicial antes de executar test:pg.`,
    );
  }

  const baseUrl = resolveBaseDatabaseUrl();
  assertSafeTestHost(baseUrl);

  const baseDbName = new URL(baseUrl).pathname.replace(/^\//, '');
  const adminUrl = buildDatabaseUrl(baseUrl, 'postgres');
  const suffix = `${Date.now()}_${randomBytes(3).toString('hex')}`;
  const dbName = `cinematch_pgtest_${suffix}`;
  const testDbUrl = buildDatabaseUrl(baseUrl, dbName);

  if (dbName === baseDbName || testDbUrl === baseUrl) {
    throw new Error(
      `Bloqueio de segurança: banco de teste (${dbName}) não pode coincidir com o banco base (${baseDbName}).`,
    );
  }

  const adminClient = createDedicatedClient(adminUrl, 1);
  await adminClient.$connect();

  const createdTempDbs = new Set<string>();

  const assertSafeTempDbName = (name: string): void => {
    if (
      !TEST_DB_NAME_PATTERN.test(name) ||
      FORBIDDEN_DROP_DB_NAMES.has(name) ||
      name === baseDbName
    ) {
      throw new Error(`Nome de banco temporário recusado por segurança: '${name}'.`);
    }
  };

  const createTempDb = async (
    prefix: 'cinematch_shadow' | 'cinematch_pgtest',
  ): Promise<{ dbName: string; url: string }> => {
    const name = `${prefix}_${Date.now()}_${randomBytes(3).toString('hex')}`;
    assertSafeTempDbName(name);
    await adminClient.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    createdTempDbs.add(name);
    return { dbName: name, url: buildDatabaseUrl(baseUrl, name) };
  };

  const dropTempDb = async (name: string): Promise<void> => {
    assertSafeTempDbName(name);
    await adminClient.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    createdTempDbs.delete(name);
  };

  let client: PrismaClient | null = null;

  try {
    assertSafeTempDbName(dbName);
    await adminClient.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
    createdTempDbs.add(dbName);

    const deployRes = runPrismaCommand(
      ['migrate', 'deploy', '--schema', path.relative(REPO_ROOT, SCHEMA_PATH)],
      { DATABASE_URL: testDbUrl },
    );

    if (deployRes.status !== 0) {
      throw new Error(
        `prisma migrate deploy falhou (status=${deployRes.status}):\nSTDOUT:\n${deployRes.stdout}\nSTDERR:\n${deployRes.stderr}`,
      );
    }

    client = new PrismaClient({ datasourceUrl: testDbUrl });
    await client.$connect();

    return {
      dbName,
      testDbUrl,
      adminClient,
      client,
      schemaPath: SCHEMA_PATH,
      migrationsDir: MIGRATIONS_DIR,
      runPrisma: runPrismaCommand,
      createTempDb,
      dropTempDb,
      cleanup: async () => {
        if (client) {
          await client.$disconnect();
        }
        for (const tempName of Array.from(createdTempDbs)) {
          await dropTempDb(tempName);
        }
        await adminClient.$disconnect();
      },
    };
  } catch (err) {
    if (client) {
      await client.$disconnect().catch(() => undefined);
    }
    for (const tempName of Array.from(createdTempDbs)) {
      await dropTempDb(tempName).catch(() => undefined);
    }
    await adminClient.$disconnect().catch(() => undefined);
    throw err;
  }
}

export function isValidUuidV7(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function extractUuidV7TimestampMs(value: string): bigint {
  const hex = value.replace(/-/g, '');
  return BigInt(`0x${hex.slice(0, 12)}`);
}

const SQLSTATE_TO_PRISMA_CODE: Record<string, string[]> = {
  '23502': ['P2011', 'P2010'],
  '23503': ['P2003', 'P2010'],
  '23505': ['P2002', 'P2010'],
  '23514': ['P2010'],
};

export async function expectPgErrorCode(
  fn: () => Promise<unknown>,
  expectedSqlState: '23502' | '23503' | '23505' | '23514',
  constraintHint?: string,
): Promise<void> {
  let caught: unknown;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }

  if (!caught) {
    throw new Error(
      `Esperava falha PostgreSQL ${expectedSqlState}${constraintHint ? ` (${constraintHint})` : ''}, mas a operação foi aceita.`,
    );
  }

  if (caught instanceof Prisma.PrismaClientKnownRequestError) {
    const metaCode = typeof caught.meta?.code === 'string' ? caught.meta.code : undefined;
    const validPrismaCodes = SQLSTATE_TO_PRISMA_CODE[expectedSqlState] ?? [];
    const matchesSqlState =
      metaCode === expectedSqlState ||
      caught.message.includes(expectedSqlState) ||
      validPrismaCodes.includes(caught.code);

    if (!matchesSqlState) {
      throw new Error(
        `Código de erro inesperado. Esperado SQLSTATE ${expectedSqlState}, obtido Prisma ${caught.code} (meta.code=${metaCode ?? 'n/a'}): ${caught.message}`,
      );
    }

    if (constraintHint && !caught.message.includes(constraintHint)) {
      const metaMessage = typeof caught.meta?.message === 'string' ? caught.meta.message : '';
      if (!metaMessage.includes(constraintHint)) {
        throw new Error(
          `Erro ${expectedSqlState} ocorreu, mas não mencionou '${constraintHint}': ${caught.message}`,
        );
      }
    }
    return;
  }

  const msg = caught instanceof Error ? caught.message : String(caught);
  if (!msg.includes(expectedSqlState)) {
    throw new Error(`Erro inesperado (esperado SQLSTATE ${expectedSqlState}): ${msg}`);
  }
}

export function collectExplainIndexNames(planNode: unknown, out: Set<string> = new Set()): string[] {
  if (Array.isArray(planNode)) {
    for (const item of planNode) {
      collectExplainIndexNames(item, out);
    }
    return Array.from(out);
  }

  if (planNode && typeof planNode === 'object') {
    const record = planNode as Record<string, unknown>;
    if (typeof record['Index Name'] === 'string') {
      out.add(record['Index Name']);
    }
    if (record.Plan) {
      collectExplainIndexNames(record.Plan, out);
    }
    if (record.Plans) {
      collectExplainIndexNames(record.Plans, out);
    }
  }

  return Array.from(out);
}
