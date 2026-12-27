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
    const alt = Boolean(entry.alt);
    const context = String(entry.context || 'global');

    for (const k of keys) {
      const tuple = `${normalizeShortcutKey(k)}|shift=${shift}|ctrl=${ctrlOrMeta}|alt=${alt}|ctx=${context}`;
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

test('zero orphaned .js modules in app/renderer/ (all reachable from app.js)', () => {
  const files = new Set(listRendererJsFiles());
  const visited = new Set();
  const queue = ['app.js'].filter((f) => files.has(f));
  assert.ok(queue.length === 1, 'Expected app.js in app/renderer/');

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
    `Found orphaned .js modules in app/renderer/ unreachable from app.js:\n${orphans.join('\n')}`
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

test('28-rule + All-Nixie + Phase 8 archive/kymatics/chladni hard purge is locked, DELETED_PRESET_REDIRECTS works, and TEKTRONIX RSA5126B is protected', async () => {
  const { PRESETS, WORLD_3D_PRESETS } = await import('../app/renderer/presets.js');
  const { DELETED_PRESET_REDIRECTS, resolvePresetRedirect } = await import('../app/renderer/catalog-tiers.js');
  const all = [...PRESETS, ...WORLD_3D_PRESETS];

  assert.equal(all.length, 43, `Expected 43 active presets, got ${all.length}`);
  assert.equal(all.filter((p) => p.tier === 'cinema3d').length, 16);
  assert.equal(all.filter((p) => p.tier === 'webgl2').length, 9);
  assert.equal(all.filter((p) => p.tier === 'hardware').length, 18);
  assert.equal(all.filter((p) => p.tier === 'archive').length, 0);

  // Protected TEKTRONIX RSA5126B (spec-rtsa-dpx) with 512x256 DPX matrix
  const rsa = all.find((p) => p.id === 'spec-rtsa-dpx');
  assert.ok(rsa && rsa.tier === 'hardware', 'TEKTRONIX RSA5126B (spec-rtsa-dpx) must remain active');
  const labSrc = fs.readFileSync(path.join(rendererDir, 'lab-spectrometer-suite.js'), 'utf8');
  assert.match(labSrc, /const\s+DPX_W\s*=\s*512;\s*const\s+DPX_H\s*=\s*256;/, 'spec-rtsa-dpx must run a 512x256 DPX persistence matrix');
  assert.match(labSrc, /const\s+WF_W\s*=\s*512;\s*const\s+WF_H\s*=\s*180;/, 'spec-rtsa-dpx must run a 512x180 scrolling spectrogram waterfall');
  assert.match(labSrc, /new\s+Float32Array\(DPX_W\s*\*\s*DPX_H\)/, 'spec-rtsa-dpx must allocate Float32Array(DPX_W * DPX_H)');

  // Zero banned IDs survive in active catalog
  const idSet = new Set(all.map((p) => p.id));
  const bannedIds = [
    'scope-tek-2465b', 'scope-marantz-2130', 'scope-mcintosh-mpi4', 'scope-tek-545b', 'scope-tek-1720',
    'cin3d-cern-lhc', 'cin3d-tesla-plasma', 'cin3d-infinity-mirror', 'cin3d-kinetic-chandelier',
    'cin3d-quantum-bloch', 'cin3d-protrude-flow-ferro', '3d-custom-glsl', 'holo-voxon-polyrhythm',
    'topo-bathymetry-sonar', 'topo-seismic-faultline', 'opt-emerald-honeycomb-caustic', 'opt-polar-radial-matrix',
    'hw-ta-n77', 'hw-nagra-ivs', 'hw-nixie-in13', 'car-alpine-cda7930', 'meq-pultec', 'meq-ssl4k',
    'meq-neve1073', 'meq-api5500', 'meq-manley', 'hifi8-sony-es', 'hifi8-mcintosh', 'hifi8-accuphase',
    'hifi8-nagra', 'hifi8-technics', 'spec-tek-crt', 'bench-chrome-cassette', 'bench-quad-tubes',
    'mod-tektronix-xy', 'spec-tdr-cable', 'spec-curve-tracer', 'car-mcintosh-mx406', 'mcintosh-vu',
    'qcos-cern', 'spec-cern-calorimeter', 'phen-tesla-plasma', 'lit8-infinity', 'lit8-chandelier',
    'qcos-bloch', 'holo-voxon-helix', 'holo-voxon-orrery', 'holo-voxon-megacity', 'horo-nixie-chronometer',
    'cin3d-kymatics-acoustic-levitator', 'cin3d-chladni-resonant-monolith',
  ];
  for (const bid of bannedIds) {
    assert.equal(idSet.has(bid), false, `Banned preset leaked into catalog: ${bid}`);
    assert.ok(Object.prototype.hasOwnProperty.call(DELETED_PRESET_REDIRECTS, bid), `Missing redirect for deleted preset ${bid}`);
    const rActive = resolvePresetRedirect(bid, all, { allowArchived: false });
    const rArch = resolvePresetRedirect(bid, all, { allowArchived: true });
    assert.ok(idSet.has(rActive.resolvedId), `Redirect target missing for ${bid}: ${rActive.resolvedId}`);
    assert.equal(rActive.resolvedId, rArch.resolvedId, `Deleted redirect must ignore allowArchived for ${bid}`);
  }

  // Zero Nixie presets or code anywhere in catalog or renderer modules (except redirect keys)
  const nixieRe = /nixie|\bin-13\b|\bin-14\b|\bin-18\b/i;
  for (const p of all) {
    const blob = [p.id, p.name, p.subtitle, p.desc, p.canvasMode, p.cinemaMode, p.webglMode, ...(p.tags || [])].filter(Boolean).join(' ');
    assert.equal(nixieRe.test(blob), false, `Nixie preset leaked into catalog: ${p.id}`);
  }
  const nixieCodeHits = [];
  for (const file of listRendererJsFiles()) {
    const lines = fs.readFileSync(path.join(rendererDir, file), 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!nixieRe.test(line)) continue;
      if ((file === 'presets.js' || file === 'catalog-tiers.js') && /(hw-nixie|horo-nixie-chronometer)/.test(line) && /hw-ta-e2000/.test(line)) {
        continue;
      }
      nixieCodeHits.push(`${file}:${i + 1}: ${line.trim()}`);
    }
  }
  assert.deepEqual(nixieCodeHits, [], `Nixie references remain in app/renderer/*.js:\n${nixieCodeHits.join('\n')}`);
  for (const deletedRel of [
    'app/renderer/cinema-scenes-soundart-v2.js',
    'app/renderer/archive-loader.js',
    'sonora-archive-webgl.js',
    'sonora-archive-cinema.js',
    'sonora-archive-canvas.js',
  ]) {
    assert.equal(fs.existsSync(path.join(rootDir, deletedRel)), false, `Deleted Phase 8 file must not exist: ${deletedRel}`);
  }

  // Emptied modules stay deleted
  for (const rel of [
    'app/renderer/cinema-scenes-scopes.js',
    'app/renderer/scope-instrument-shell.js',
    'app/renderer/photoreal-hifi-suite.js',
    'scripts/scope-instrument-shell.test.mjs',
  ]) {
    assert.equal(fs.existsSync(path.join(rootDir, rel)), false, `Deleted module must not reappear: ${rel}`);
  }

  // Unleashed DeckPlateCache (48 slots) & Stationary Camera Lock (no passive hover parallax)
  const cacheSrc = fs.readFileSync(path.join(rendererDir, 'deck-plate-cache.js'), 'utf8');
  assert.match(cacheSrc, /maxEntries\s*=\s*48/, 'DeckPlateCache default maxEntries must be 48');
  assert.match(cacheSrc, /maxEntries:\s*48/, 'Singleton deckPlateCache must be initialized with maxEntries: 48');
  const engineSrc = fs.readFileSync(path.join(rendererDir, 'cinema-engine.js'), 'utf8');
  assert.match(engineSrc, /goalYaw\s*=\s*this\.targetYaw/, 'Passive hover yaw parallax must remain locked off');
  assert.match(engineSrc, /goalPitch\s*=\s*this\.targetPitch/, 'Passive hover pitch parallax must remain locked off');
});
