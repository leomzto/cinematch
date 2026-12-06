import { existsSync, copyFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function runStep(label, args) {
  console.log(`\n==> ${label}...`);
  const result = spawnSync(npmCmd, args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    console.error(`\n[setup] Falha na etapa "${label}" (código ${result.status ?? 1}).`);
    process.exit(result.status ?? 1);
  }
}

const majorNode = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
if (Number.isNaN(majorNode) || majorNode < 22) {
  console.error(
    `[setup] Node.js >= 22.0.0 é obrigatório. Versão atual: v${process.versions.node}.`,
  );
  process.exit(1);
}

console.log(`CineMatch Setup — Node v${process.versions.node} (${process.platform})`);

const envExamplePath = path.join(root, '.env.example');
const envPath = path.join(root, '.env');
if (!existsSync(envPath)) {
  if (existsSync(envExamplePath)) {
    copyFileSync(envExamplePath, envPath);
    console.log('[setup] Arquivo .env criado a partir de .env.example.');
  } else {
    console.warn('[setup] .env.example não encontrado; crie .env manualmente.');
  }
} else {
  console.log('[setup] .env existente preservado (não sobrescrito).');
}

runStep('Instalando dependências do monorepo', ['install']);
runStep('Gerando Prisma Client', ['run', 'db:generate']);
runStep('Compilando pacotes compartilhados (@cinematch/shared e @cinematch/database)', [
  'run',
  'build:packages',
]);

console.log(`
Setup concluído com sucesso!

Próximos passos:
  1. Edite o arquivo .env com suas credenciais (Neon/PostgreSQL, Clerk, TMDB).
     (Para subir o PostgreSQL local automaticamente, confira DATABASE_URL ou use docker-compose.yml.)
  2. Rode o projeto completo (Banco local + Backend + Frontend) com um único comando:
     npm run dev
`);
