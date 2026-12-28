import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rendererDir = path.join(rootDir, 'app', 'renderer');
const files = [
  path.join(rootDir, 'server.mjs'),
  path.join(rootDir, 'app', 'desktop', 'main.cjs'),
  path.join(rootDir, 'app', 'desktop', 'preload.cjs'),
  path.join(rootDir, 'app', 'desktop', 'session-resilience.cjs'),
  path.join(rootDir, 'app', 'desktop', 'smtc-bridge.cjs'),
  path.join(rootDir, 'app', 'desktop', 'windows-audio-endpoints.cjs'),
  path.join(rootDir, 'scripts', 'generate-desktop-assets.mjs'),
  path.join(rootDir, 'app', 'build-preview.mjs'),
  ...fs.readdirSync(rendererDir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => path.join(rendererDir, f)),
];

let failed = 0;
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    failed++;
    console.error(`Syntax error in ${path.relative(rootDir, file)}:\n${err.stderr?.toString() || err.message}`);
  }
}

if (failed > 0) {
  process.exit(1);
}
console.log(`Syntax check passed for ${files.length} files.`);
