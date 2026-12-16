import fs from 'node:fs';
import path from 'node:path';
import { PrismaService } from '../src/prisma/prisma.service';
import { AddonCacheService } from '../src/modules/cinestream/addons/addon-cache.service';
import { AddonManifestService } from '../src/modules/cinestream/addons/addon-manifest.service';
import { AddonSecurityService } from '../src/modules/cinestream/addons/addon-security.service';
import { DefaultAddonsService } from '../src/modules/cinestream/addons/default-addons.service';
import { StremioCompatibilityService } from '../src/modules/cinestream/addons/stremio-compatibility.service';

function loadEnvFileIfPresent(filePath: string): void {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    loadEnvFileIfPresent(path.resolve(__dirname, '../.env'));
    loadEnvFileIfPresent(path.resolve(__dirname, '../../../.env'));
  }

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL não configurada no ambiente nem em .env.');
  }

  const prisma = new PrismaService();
  try {
    await prisma.$connect();

    const security = new AddonSecurityService();
    const cache = new AddonCacheService();
    const stremio = new StremioCompatibilityService();
    const manifestService = new AddonManifestService(security, cache, stremio);
    const defaultAddons = new DefaultAddonsService(prisma, manifestService, security, cache);

    const results = await defaultAddons.syncDefaults();
    console.log('Migração v1.6.0 dos add-ons padrão concluída:', JSON.stringify(results));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(
    'Falha na migração v1.6.0 dos add-ons padrão:',
    err instanceof Error ? err.message : err,
  );
  process.exit(1);
});
