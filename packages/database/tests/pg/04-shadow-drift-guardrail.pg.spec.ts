import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  isAllowedManualDiffStatement,
  validateMigrationSqlGuardrail,
} from './migration-guardrail';
import {
  createDedicatedClient,
  createIsolatedTestContext,
  IsolatedPgTestContext,
  REPO_ROOT,
} from './pg-test-harness';

describe('PG Suite 04 — Shadow Database, Detecção de Drift (Zero & Positivo) e Guardrail de Migrations', () => {
  let ctx: IsolatedPgTestContext;

  beforeAll(async () => {
    ctx = await createIsolatedTestContext();
  });

  afterAll(async () => {
    if (ctx) {
      await ctx.cleanup();
    }
  });

  it('deve confirmar drift real ZERO entre migrations/ (via shadow DB) e o banco aplicado', async () => {
    const shadow = await ctx.createTempDb('cinematch_shadow');
    try {
      const diffRes = ctx.runPrisma(
        [
          'migrate',
          'diff',
          '--from-migrations',
          ctx.migrationsDir,
          '--to-url',
          ctx.testDbUrl,
          '--shadow-database-url',
          shadow.url,
          '--exit-code',
        ],
        { DATABASE_URL: ctx.testDbUrl },
      );

      expect(diffRes.status).toBe(0);
    } finally {
      await ctx.dropTempDb(shadow.dbName);
    }
  });

  it('deve detectar drift real POSITIVO (exit code 2 + SQL da divergência) em banco temporário isolado', async () => {
    const driftedDb = await ctx.createTempDb('cinematch_pgtest');
    const shadowDb = await ctx.createTempDb('cinematch_shadow');
    const driftedClient = createDedicatedClient(driftedDb.url, 1);

    try {
      const deployRes = ctx.runPrisma(
        ['migrate', 'deploy', '--schema', path.relative(REPO_ROOT, ctx.schemaPath)],
        { DATABASE_URL: driftedDb.url },
      );
      expect(deployRes.status).toBe(0);

      await driftedClient.$connect();
      await driftedClient.$executeRawUnsafe(`
        CREATE TABLE "public"."_cinematch_drift_probe" (
          "id" INTEGER PRIMARY KEY,
          "marker" TEXT NOT NULL
        );
      `);

      const diffRes = ctx.runPrisma(
        [
          'migrate',
          'diff',
          '--from-migrations',
          ctx.migrationsDir,
          '--to-url',
          driftedDb.url,
          '--shadow-database-url',
          shadowDb.url,
          '--script',
          '--exit-code',
        ],
        { DATABASE_URL: driftedDb.url },
      );

      // Prisma 6.19.3: 0=sem diff, 1=erro, 2=diff detectado com --exit-code
      expect(diffRes.status).toBe(2);
      expect(diffRes.stdout).toContain('_cinematch_drift_probe');
      expect(diffRes.stdout).toMatch(/CREATE\s+TABLE\s+"?(?:public"\.")?_cinematch_drift_probe"?/i);
    } finally {
      await driftedClient.$disconnect().catch(() => undefined);
      await ctx.dropTempDb(shadowDb.dbName);
      await ctx.dropTempDb(driftedDb.dbName);
    }
  });

  it('deve confirmar que o gap entre migrations/ e schema.prisma afeta exatamente apenas os 9 índices manuais e os 4 TEXT[]', async () => {
    const shadow = await ctx.createTempDb('cinematch_shadow');
    try {
      const diffRes = ctx.runPrisma(
        [
          'migrate',
          'diff',
          '--from-migrations',
          ctx.migrationsDir,
          '--to-schema-datamodel',
          ctx.schemaPath,
          '--shadow-database-url',
          shadow.url,
          '--script',
        ],
        { DATABASE_URL: ctx.testDbUrl },
      );

      expect(diffRes.status).toBe(0);

      const statements = diffRes.stdout
        .split(';')
        .map((s) =>
          s
            .split('\n')
            .filter((line) => !line.trim().startsWith('--'))
            .join('\n')
            .trim(),
        )
        .filter((s) => s.length > 0);

      for (const stmt of statements) {
        if (!isAllowedManualDiffStatement(stmt)) {
          throw new Error(
            `prisma migrate diff apontou divergência inesperada fora da superfície manual protegida:\n${stmt}`,
          );
        }
      }
    } finally {
      await ctx.dropTempDb(shadow.dbName);
    }
  });

  it('deve impedir que qualquer migration.sql remova objetos protegidos sem autorização explícita por objeto', () => {
    const entries = fs.readdirSync(ctx.migrationsDir, { withFileTypes: true });
    const migrationSqlFiles = entries
      .filter((e) => e.isDirectory())
      .map((e) => path.join(ctx.migrationsDir, e.name, 'migration.sql'))
      .filter((filePath) => fs.existsSync(filePath));

    expect(migrationSqlFiles.length).toBeGreaterThanOrEqual(1);

    for (const filePath of migrationSqlFiles) {
      const content = fs.readFileSync(filePath, 'utf-8');
      const violations = validateMigrationSqlGuardrail(content, path.basename(path.dirname(filePath)));
      expect(violations).toEqual([]);
    }
  });
});
