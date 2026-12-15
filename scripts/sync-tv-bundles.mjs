import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const SOURCE_HTML = path.join(ROOT_DIR, 'tv', 'tizen', 'index.html');
const WEBOS_HTML = path.join(ROOT_DIR, 'tv', 'webos', 'index.html');
const ANDROID_TV_ASSET_HTML = path.join(
  ROOT_DIR,
  'mobile',
  'android',
  'app',
  'src',
  'tv',
  'assets',
  'public',
  'index.html',
);

const RESPONSIVE_VIEWPORT =
  '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />';

function syncBundles() {
  if (!fs.existsSync(SOURCE_HTML)) {
    throw new Error(`Arquivo fonte não encontrado: ${SOURCE_HTML}`);
  }

  const tizenHtml = fs.readFileSync(SOURCE_HTML, 'utf8');
  const viewportRegex = /<meta\s+name=["']viewport["'][^>]*>/i;

  if (!viewportRegex.test(tizenHtml)) {
    throw new Error('Meta tag viewport não encontrada em tv/tizen/index.html');
  }

  const syncedHtml = tizenHtml.replace(viewportRegex, RESPONSIVE_VIEWPORT);

  for (const targetPath of [WEBOS_HTML, ANDROID_TV_ASSET_HTML]) {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, syncedHtml, 'utf8');
    console.log(
      `[sync-tv-bundles] Sincronizado: ${path.relative(ROOT_DIR, targetPath)} (${Buffer.byteLength(syncedHtml, 'utf8')} bytes)`,
    );
  }
}

syncBundles();
