import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..');
const schemaPath = path.join(repoRoot, 'packages', 'database', 'prisma', 'schema.prisma');

function loadEnvFileIfPresent(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key] && val) {
      process.env[key] = val;
    }
  }
}

loadEnvFileIfPresent(path.join(repoRoot, '.env'));
loadEnvFileIfPresent(path.join(repoRoot, '.env.local'));

if (!process.env.DIRECT_URL) {
  const fallback = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (fallback) {
    if (
      process.env.NODE_ENV === 'production' &&
      !process.env.DATABASE_URL_UNPOOLED &&
      fallback.includes('-pooler.')
    ) {
      console.error(
        '[migrate-deploy-safe] ERRO: DATABASE_URL usa endpoint Neon -pooler. Configure DIRECT_URL ou DATABASE_URL_UNPOOLED em produção.',
      );
      process.exit(1);
    }
    process.env.DIRECT_URL = fallback;
  }
}

function runPrisma(args) {
  const result = spawnSync('npx', ['prisma', ...args, '--schema', schemaPath], {
    cwd: repoRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: process.env,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

runPrisma(['generate']);

const dbUrl = (process.env.DATABASE_URL ?? '').trim();
const isMissingOrPlaceholder =
  !dbUrl ||
  dbUrl.includes('USER:PASSWORD@HOST') ||
  dbUrl.includes('replace_with');

if (isMissingOrPlaceholder) {
  console.log(
    '[migrate-deploy-safe] DATABASE_URL ausente ou placeholder; prisma migrate deploy ignorado neste build.',
  );
  process.exit(0);
}

console.log('[migrate-deploy-safe] Aplicando migrations Prisma pendentes...');
runPrisma(['migrate', 'deploy']);
