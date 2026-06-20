// Assembles the Capacitor web bundle (cap-www/) from the flat repo root.
//
// Why a copy step instead of pointing webDir at the repo root: the source
// layout stays flat so GitHub Pages keeps serving the web app from `/`,
// while Capacitor gets a clean directory containing ONLY the app shell
// (no .git / worker / ios / node_modules to bloat the native bundle).
//
// Keep SHELL in sync with sw.js's APP_SHELL — both list the offline shell.

import { mkdir, rm, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'cap-www');

const SHELL = [
  'index.html',
  'app.js',
  'chart.umd.min.js',
  'style.css',
  'manifest.json',
  'sw.js',
  'version.json',
  'icon.svg',
  'icon-180.png',
  'icon-192.png',
  'icon-512.png',
];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

let copied = 0;
for (const f of SHELL) {
  const src = join(root, f);
  if (!existsSync(src)) {
    console.warn(`[build-www] skip missing ${f}`);
    continue;
  }
  await copyFile(src, join(out, f));
  copied++;
}

console.log(`[build-www] copied ${copied}/${SHELL.length} files → cap-www/`);
