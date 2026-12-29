import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const tvAppConfig = path.join(repoRoot, 'tv', 'core', 'vite.config.ts');
const distDir = path.join(repoRoot, 'tv', 'dist');

console.log('[build-tv-bundle] Compilando bundle local 1:1 da interface /tv via Vite...');
const buildResult = spawnSync('npx', ['vite', 'build', '--config', tvAppConfig], {
  cwd: repoRoot,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
if (buildResult.status !== 0) {
  process.exit(buildResult.status ?? 1);
}

function copyDirClean(src, dest, preserveNames = new Set()) {
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }
  for (const entry of fs.readdirSync(dest)) {
    if (preserveNames.has(entry)) continue;
    fs.rmSync(path.join(dest, entry), { recursive: true, force: true });
  }
  for (const entry of fs.readdirSync(src)) {
    const srcPath = path.join(src, entry);
    const destPath = path.join(dest, entry);
    fs.cpSync(srcPath, destPath, { recursive: true, force: true });
  }
}

const tizenDir = path.join(repoRoot, 'tv', 'tizen');
const webosDir = path.join(repoRoot, 'tv', 'webos');
const androidTvPublicDir = path.join(repoRoot, 'mobile', 'android', 'app', 'src', 'tv', 'assets', 'public');

copyDirClean(distDir, tizenDir, new Set(['config.xml', 'icon.png', '.tproject', '.project', '.settings']));
const tizenIndexPath = path.join(tizenDir, 'index.html');
if (fs.existsSync(tizenIndexPath)) {
  const html = fs.readFileSync(tizenIndexPath, 'utf8');
  const webapisScript = '<script type="text/javascript" src="$WEBAPIS/webapis/webapis.js"></script>';
  if (!html.includes('$WEBAPIS/webapis/webapis.js')) {
    fs.writeFileSync(tizenIndexPath, html.replace('</head>', `  ${webapisScript}\n  </head>`), 'utf8');
  }
}
copyDirClean(distDir, webosDir, new Set(['appinfo.json', 'icon.png', 'largeIcon.png']));
copyDirClean(distDir, androidTvPublicDir, new Set());

console.log('[build-tv-bundle] Bundle local 1:1 copiado para tv/tizen, tv/webos e mobile/android/app/src/tv/assets/public');
