import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const dataDir = path.join(repoRoot, '.local', 'postgres-data');

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  port: Number(process.env.PG_LOCAL_PORT ?? 5432),
  user: process.env.POSTGRES_USER ?? 'cinematch',
  password: process.env.POSTGRES_PASSWORD ?? 'cinematch',
  authMethod: 'scram-sha-256',
  persistent: true,
  autoRehydrateSymlinks: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});

async function main() {
  const versionFile = path.join(dataDir, 'PG_VERSION');
  if (!fs.existsSync(versionFile)) {
    fs.mkdirSync(dataDir, { recursive: true });
    await pg.initialise();
  }

  await pg.start();

  const dbName = process.env.POSTGRES_DB ?? 'cinematch';
  const client = pg.getPgClient('postgres');
  await client.connect();
  try {
    const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (existing.rowCount === 0) {
      await pg.createDatabase(dbName);
    }
    const verRes = await client.query('SELECT version() AS ver');
    console.log(`PG_LOCAL_READY port=${process.env.PG_LOCAL_PORT ?? 5432} db=${dbName} version=${verRes.rows[0]?.ver}`);
  } finally {
    await client.end();
  }

  const shutdown = async () => {
    try {
      await pg.stop();
    } catch {
      // ignore on exit
    }
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  setInterval(() => {}, 60_000);
}

main().catch((err) => {
  console.error('PG_LOCAL_ERROR:', err);
  process.exit(1);
});
