import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const services = [
  {
    name: 'PostgreSQL',
    args: ['run', 'db:local'],
    cwd: root,
  },
  {
    name: 'Backend',
    args: ['run', 'dev:backend'],
    cwd: root,
  },
  {
    name: 'Frontend',
    args: ['run', 'dev:frontend'],
    cwd: root,
  },
];

const children = [];
let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log('\nEncerrando CineMatch...');

  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) {
      if (process.platform === 'win32' && child.pid) {
        spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        child.kill();
      }
    }
  }

  setTimeout(() => process.exit(code), 1000).unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

for (const service of services) {
  console.log(`\nIniciando ${service.name}...`);

  const child = spawn(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    service.args,
    {
      cwd: service.cwd,
      stdio: 'inherit',
      env: process.env,
      shell: process.platform === 'win32',
    },
  );

  children.push(child);

  child.on('error', (error) => {
    console.error(`Erro ao iniciar ${service.name}:`, error.message);
    shutdown(1);
  });

  child.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`${service.name} foi encerrado inesperadamente.`);
      shutdown(code ?? 1);
    }
  });
}

console.log('\nCineMatch: inicialização dos serviços solicitada.');
console.log('Pressione Ctrl + C para encerrar.');
