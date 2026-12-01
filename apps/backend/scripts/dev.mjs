import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const tscBin = require.resolve('typescript/bin/tsc');

const initialBuild = spawnSync(process.execPath, [tscBin, '-p', 'tsconfig.build.json'], {
  cwd: backendRoot,
  stdio: 'inherit',
});

if (initialBuild.status !== 0) {
  process.exit(initialBuild.status ?? 1);
}

const tscWatch = spawn(
  process.execPath,
  [tscBin, '-p', 'tsconfig.build.json', '--watch', '--preserveWatchOutput'],
  { cwd: backendRoot, stdio: 'inherit' },
);

const server = spawn(process.execPath, ['--watch', 'dist/main.js'], {
  cwd: backendRoot,
  stdio: 'inherit',
});

function shutdown(signal) {
  if (!tscWatch.killed) tscWatch.kill(signal);
  if (!server.killed) server.kill(signal);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.on('exit', (code) => {
  if (!tscWatch.killed) tscWatch.kill('SIGTERM');
  process.exit(code ?? 0);
});

tscWatch.on('exit', (code) => {
  if (code && code !== 0 && !server.killed) {
    server.kill('SIGTERM');
    process.exit(code);
  }
});
