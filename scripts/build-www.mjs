/* Copies the web app into www/ for Capacitor to bundle into the native binaries.
   The source files stay at the repo root so GitHub Pages / `npm run serve` keep working. */
import { cp, rm, mkdir, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'www');

const ASSETS = [
  'index.html',
  'native.js',
  'app.js',
  'styles.css',
  'manifest.webmanifest',
  'icon.svg',
  'icon-180.png',
  'icon-512.png',
  'audio',
  'data',
];

const exists = async p => { try { await stat(p); return true; } catch { return false; } };

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

let copied = 0;
for (const name of ASSETS) {
  const src = join(root, name);
  if (!(await exists(src))) {
    console.warn(`  skip (missing): ${name}`);
    continue;
  }
  await cp(src, join(out, name), { recursive: true });
  copied++;
}
console.log(`build-www: copied ${copied}/${ASSETS.length} entries into www/`);
