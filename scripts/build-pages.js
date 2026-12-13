/**
 * Cross-platform static GitHub Pages build helper.
 * Builds `dist/` with `VITE_STATIC_MODE=true` and creates `dist/.nojekyll`.
 */

import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const viteScript = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');

const res = spawnSync(process.execPath, [viteScript, 'build'], {
  cwd: ROOT,
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_STATIC_MODE: 'true',
  },
});

if (res.status !== 0) {
  process.exit(res.status ?? 1);
}

fs.writeFileSync(path.join(DIST, '.nojekyll'), '', 'utf-8');
console.log('[build-pages] Static GitHub Pages bundle ready in dist/ (with .nojekyll).');
