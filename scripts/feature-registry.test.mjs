import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { KEYBOARD_SHORTCUT_REGISTRY } from '../app/renderer/shortcut-registry.js';
import { SONORA_STORAGE_KEYS } from '../app/renderer/storage-keys.js';

const rootDir = path.resolve(import.meta.dirname, '..');
const rendererDir = path.join(rootDir, 'app', 'renderer');
const archDocPath = path.join(rootDir, 'docs', 'SONORA_ARCHITECTURE_AND_FEATURES.md');

/**
 * Strip JS line/block comments while preserving string/template literal boundaries
 * so comments mentioning localStorage or getElementById never trigger false positives.
 */
function stripJsComments(source) {
  let out = '';
  let i = 0;
  const n = source.length;
  let state = 'code'; // 'code' | 'single' | 'double' | 'template' | 'line' | 'block'

  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];

    if (state === 'line') {
      if (ch === '\n') {
        out += '\n';
        state = 'code';
      }
      i++;
      continue;
    }

    if (state === 'block') {
      if (ch === '*' && next === '/') {
        out += ' ';
        i += 2;
        state = 'code';
      } else {
        if (ch === '\n') out += '\n';
        i++;
      }
      continue;
    }

    if (state === 'single') {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === "'") state = 'code';
      i++;
      continue;
    }

    if (state === 'double') {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '"') state = 'code';
      i++;
      continue;
    }

    if (state === 'template') {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '`') state = 'code';
      i++;
      continue;
    }

    // state === 'code'
    if (ch === '/' && next === '/') {
      state = 'line';
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      state = 'block';
      i += 2;
      continue;
    }
    if (ch === "'") state = 'single';
    else if (ch === '"') state = 'double';
    else if (ch === '`') state = 'template';

    out += ch;
    i++;
  }

  return out;
}

function listRendererJsFiles() {
  return fs
    .readdirSync(rendererDir)
    .filter((f) => f.endsWith('.js'))
    .sort();
}

function normalizeShortcutKey(rawKey) {
  const k = String(rawKey);
  if (k.length === 1) return k.toLowerCase();
  return k;
}

test('KEYBOARD_SHORTCUT_REGISTRY has zero duplicate IDs and zero binding collisions', () => {
  assert.ok(Array.isArray(KEYBOARD_SHORTCUT_REGISTRY) && KEYBOARD_SHORTCUT_REGISTRY.length > 0);

  const seenIds = new Set();
  const seenBindings = new Map();

  for (const entry of KEYBOARD_SHORTCUT_REGISTRY) {
    assert.ok(entry && typeof entry === 'object', 'Shortcut entry must be an object');
    assert.ok(entry.id && typeof entry.id === 'string', `Shortcut entry missing string id: ${JSON.stringify(entry)}`);
    assert.ok(!seenIds.has(entry.id), `Duplicate shortcut ID detected: '${entry.id}'`);
    seenIds.add(entry.id);

    const keys = Array.isArray(entry.keys)
      ? entry.keys
      : (entry.key != null ? [entry.key] : []);
    if (keys.length === 0) continue; // Display-only or mouse-chord entry (e.g. Alt + Click)

    const shift = Boolean(entry.shift);
    const ctrlOrMeta = Boolean(entry.ctrlOrMeta ?? entry.ctrl ?? entry.meta);
    const context = String(entry.context || 'global');

    for (const k of keys) {
      const tuple = `${normalizeShortcutKey(k)}|shift=${shift}|ctrl=${ctrlOrMeta}|ctx=${context}`;
      assert.ok(
        !seenBindings.has(tuple),
        `Shortcut collision on (${tuple}) between '${seenBindings.get(tuple)}' and '${entry.id}'`
      );
      seenBindings.set(tuple, entry.id);
    }
  }
});

test('docs/SONORA_ARCHITECTURE_AND_FEATURES.md has 1:1 coverage of shortcuts and storage keys', () => {
  assert.ok(fs.existsSync(archDocPath), 'docs/SONORA_ARCHITECTURE_AND_FEATURES.md must exist');
  const doc = fs.readFileSync(archDocPath, 'utf8');

  const missingCombos = [];
  for (const entry of KEYBOARD_SHORTCUT_REGISTRY) {
    if (!entry.combo) continue;
    if (!doc.includes(entry.combo)) {
      missingCombos.push(`${entry.id}: "${entry.combo}"`);
    }
  }
  assert.deepEqual(
    missingCombos,
    [],
    `Shortcuts missing from docs/SONORA_ARCHITECTURE_AND_FEATURES.md:\n${missingCombos.join('\n')}`
  );

  const storageValues = Object.values(SONORA_STORAGE_KEYS);
  assert.ok(storageValues.length > 0, 'SONORA_STORAGE_KEYS must be non-empty');
  const missingKeys = storageValues.filter((k) => !doc.includes(k));
  assert.deepEqual(
    missingKeys,
    [],
    `SONORA_STORAGE_KEYS missing from docs/SONORA_ARCHITECTURE_AND_FEATURES.md:\n${missingKeys.join('\n')}`
  );
});

test('app/renderer/*.js uses SONORA_STORAGE_KEYS constants with zero raw localStorage string literals', () => {
  const rawCallRe = /localStorage\.(?:getItem|setItem|removeItem)\s*\(\s*(['"`])([^'"`]+)\1/g;
  const violations = [];

  for (const file of listRendererJsFiles()) {
    const src = stripJsComments(fs.readFileSync(path.join(rendererDir, file), 'utf8'));
    let m;
    while ((m = rawCallRe.exec(src)) !== null) {
      const line = src.slice(0, m.index).split('\n').length;
      violations.push(`${file}:${line} -> localStorage literal "${m[2]}"`);
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found raw localStorage string literals (use SONORA_STORAGE_KEYS.*):\n${violations.join('\n')}`
  );
});

test('zero ghost static getElementById() / $() DOM IDs across app/renderer/*.js', () => {
  const html = fs.readFileSync(path.join(rendererDir, 'index.html'), 'utf8');
  const knownIds = new Set();
  const idAttrRe = /\bid\s*=\s*['"]([A-Za-z][A-Za-z0-9_-]*)['"]/g;
  const idPropRe = /\.id\s*=\s*['"]([A-Za-z][A-Za-z0-9_-]*)['"]/g;

  let m;
  while ((m = idAttrRe.exec(html)) !== null) knownIds.add(m[1]);

  const files = listRendererJsFiles();
  const strippedByFile = new Map();
  for (const file of files) {
    const stripped = stripJsComments(fs.readFileSync(path.join(rendererDir, file), 'utf8'));
    strippedByFile.set(file, stripped);
    while ((m = idAttrRe.exec(stripped)) !== null) knownIds.add(m[1]);
    while ((m = idPropRe.exec(stripped)) !== null) knownIds.add(m[1]);
  }

  const staticLookupRe = /(?:document\.getElementById|(?<![\w.$])\$)\s*\(\s*(['"])([A-Za-z][A-Za-z0-9_-]*)\1\s*\)/g;
  const ghosts = [];

  for (const [file, stripped] of strippedByFile.entries()) {
    while ((m = staticLookupRe.exec(stripped)) !== null) {
      const id = m[2];
      if (!knownIds.has(id)) {
        const line = stripped.slice(0, m.index).split('\n').length;
        ghosts.push(`${file}:${line} -> #${id}`);
      }
    }
  }

  assert.deepEqual(
    ghosts,
    [],
    `Found ghost static DOM ID lookups missing from index.html and JS templates:\n${ghosts.join('\n')}`
  );
});

test('zero orphaned .js modules in app/renderer/ (all reachable from app.js or archive-loader.js)', () => {
  const files = new Set(listRendererJsFiles());
  const visited = new Set();
  const queue = ['app.js', 'archive-loader.js'].filter((f) => files.has(f));
  assert.ok(queue.length === 2, 'Expected both app.js and archive-loader.js in app/renderer/');

  const importPatterns = [
    /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"](\.\/[^'"]+\.js)['"]/g,
    /\bimport\s*\(\s*['"](\.\/[^'"]+\.js)['"]\s*\)/g,
  ];

  while (queue.length > 0) {
    const current = queue.pop();
    if (visited.has(current)) continue;
    visited.add(current);

    const src = stripJsComments(fs.readFileSync(path.join(rendererDir, current), 'utf8'));
    for (const re of importPatterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(src)) !== null) {
        const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(current), m[1]));
        if (files.has(resolved) && !visited.has(resolved)) {
          queue.push(resolved);
        }
      }
    }
  }

  const orphans = [...files].filter((f) => !visited.has(f)).sort();
  assert.deepEqual(
    orphans,
    [],
    `Found orphaned .js modules in app/renderer/ unreachable from app.js or archive-loader.js:\n${orphans.join('\n')}`
  );
});

test('Live FPS / GPU Monitor (Shift+G) and Local 5K GPU Benchmark (?bench=gpu) copy is present', () => {
  const indexHtml = fs.readFileSync(path.join(rendererDir, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(rendererDir, 'app.js'), 'utf8');
  const registryJs = fs.readFileSync(path.join(rendererDir, 'shortcut-registry.js'), 'utf8');
  const combined = `${indexHtml}\n${appJs}\n${registryJs}`;

  assert.ok(
    combined.includes('Live FPS / GPU Monitor'),
    'Expected "Live FPS / GPU Monitor" label in index.html, app.js, or shortcut-registry.js'
  );
  assert.ok(
    /Shift\s*\+\s*G/.test(combined),
    'Expected Shift+G binding/label for Live FPS / GPU Monitor'
  );
  assert.ok(
    combined.includes('Local 5K GPU Benchmark'),
    'Expected "Local 5K GPU Benchmark" label in index.html, app.js, or shortcut-registry.js'
  );
  assert.ok(
    combined.includes('?bench=gpu') || /bench['"]?\s*,\s*['"]gpu['"]|===?\s*['"]gpu['"]/.test(combined),
    'Expected ?bench=gpu benchmark entry point reference'
  );
});
