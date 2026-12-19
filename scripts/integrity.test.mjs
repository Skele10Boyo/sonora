import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PRESETS, WORLD_3D_PRESETS, PRESET_CATEGORIES } from '../app/renderer/presets.js';
import { SCENE_PLATE_FILES } from '../app/renderer/scene-plates.js';
import { buildTopoShaders } from '../app/renderer/topo-shaders.js';
import {
  SONY_SVG_PATH,
  PLAYSTATION_SVG_PATH,
  drawSonyLogo,
  drawPlayStationLogo,
} from '../app/renderer/brand-emblems.js';

const rootDir = path.resolve(import.meta.dirname, '..');
const rendererDir = path.join(rootDir, 'app', 'renderer');
const platesDir = path.join(rendererDir, 'plates');
const ALL_PRESETS = [...PRESETS, ...WORLD_3D_PRESETS];

test('every renderer JS file is reachable from app.js or index.html (zero dead modules)', () => {
  const diskJsFiles = fs.readdirSync(rendererDir)
    .filter((f) => f.endsWith('.js'))
    .sort();

  const reachable = new Set();
  const queue = [];

  const indexHtml = fs.readFileSync(path.join(rendererDir, 'index.html'), 'utf8');
  for (const m of indexHtml.matchAll(/src=["']\.\/([^"']+\.js)["']/g)) {
    if (!reachable.has(m[1])) {
      reachable.add(m[1]);
      queue.push(m[1]);
    }
  }

  const importRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]\.\/([^'"]+\.js)['"]|import\(\s*['"]\.\/([^'"]+\.js)['"]\s*\)/g;
  while (queue.length > 0) {
    const file = queue.shift();
    const full = path.join(rendererDir, file);
    if (!fs.existsSync(full)) continue;
    const src = fs.readFileSync(full, 'utf8');
    for (const m of src.matchAll(importRe)) {
      const target = m[1] || m[2];
      if (target && !reachable.has(target)) {
        reachable.add(target);
        queue.push(target);
      }
    }
  }

  const unreferenced = diskJsFiles.filter((f) => !reachable.has(f));
  assert.deepEqual(unreferenced, [], `Unreferenced JS files in app/renderer: ${unreferenced.join(', ')}`);
});

test('all scene plates on disk are registered in SCENE_PLATE_FILES and all registered plates exist', () => {
  const diskPlates = fs.readdirSync(platesDir)
    .filter((f) => /\.(jpg|jpeg|png|webp)$/i.test(f))
    .sort();
  const registered = new Set(Object.values(SCENE_PLATE_FILES));

  const missingOnDisk = [...registered].filter((f) => !fs.existsSync(path.join(platesDir, f)));
  assert.deepEqual(missingOnDisk, [], `Missing scene plate files on disk: ${missingOnDisk.join(', ')}`);

  const unreferencedOnDisk = diskPlates.filter((f) => !registered.has(f));
  assert.deepEqual(unreferencedOnDisk, [], `Unreferenced plate files in app/renderer/plates: ${unreferencedOnDisk.join(', ')}`);
});

test('all 483 presets have valid metadata, valid engines, and complete WebGL shader registrations', () => {
  assert.equal(ALL_PRESETS.length, 483, `Expected 483 total presets, got ${ALL_PRESETS.length}`);

  const webglSrc = fs.readFileSync(path.join(rendererDir, 'webgl-engine.js'), 'utf8');
  const topoShaders = buildTopoShaders('');
  const validEngines = new Set(['am', 'canvas', 'webgl']);
  const catSet = new Set(PRESET_CATEGORIES);

  for (const p of ALL_PRESETS) {
    assert.ok(p.id && p.id.trim().length > 0, 'preset id required');
    assert.ok(p.name && p.name.trim().length > 0, `preset ${p.id} missing name`);
    assert.ok(p.tag && p.tag.trim().length > 0, `preset ${p.id} missing tag`);
    assert.ok(catSet.has(p.category), `preset ${p.id} has unlisted category ${p.category}`);
    assert.ok(validEngines.has(p.engine), `preset ${p.id} has invalid engine ${p.engine}`);

    if (p.engine === 'webgl') {
      assert.ok(p.shaderMode, `WebGL preset ${p.id} missing shaderMode`);
      const isCustom = p.shaderMode === 'custom';
      const inTopo = Boolean(topoShaders[p.shaderMode]);
      const inWebgl = new RegExp(`(?:^|\\s)${p.shaderMode}\\s*:\\s*\\w*\\s*\\+\\s*\`|['"]${p.shaderMode}['"]\\s*:|${p.shaderMode}\\s*:\\s*COMMON_HEADER`, 'm').test(webglSrc);
      assert.ok(isCustom || inTopo || inWebgl, `WebGL preset ${p.id} references unregistered shaderMode "${p.shaderMode}"`);
    }
  }

  // Ensure zero GLSL shaders reference undeclared sampler uniforms (uPlateTex / uSceneTex)
  assert.equal(/\buPlateTex\b/.test(webglSrc), false, 'webgl-engine.js must not reference undeclared uPlateTex (use uPlate)');
  assert.equal(/\buSceneTex\b/.test(webglSrc), false, 'webgl-engine.js must not reference undeclared uSceneTex (use uPlate)');
});

test('official Sony and PlayStation corporate logo SVGs and vector renderers exist', () => {
  const logosDir = path.join(rendererDir, 'assets', 'logos');
  const sonySvgPath = path.join(logosDir, 'sony.svg');
  const psSvgPath = path.join(logosDir, 'playstation.svg');

  assert.equal(fs.existsSync(sonySvgPath), true, 'Missing app/renderer/assets/logos/sony.svg');
  assert.equal(fs.existsSync(psSvgPath), true, 'Missing app/renderer/assets/logos/playstation.svg');
  assert.ok(fs.readFileSync(sonySvgPath, 'utf8').includes('<svg'), 'sony.svg must be valid SVG');
  assert.ok(fs.readFileSync(psSvgPath, 'utf8').includes('<svg'), 'playstation.svg must be valid SVG');

  assert.equal(typeof SONY_SVG_PATH, 'string');
  assert.ok(SONY_SVG_PATH.length > 100, 'SONY_SVG_PATH must contain authentic vector path data');
  assert.equal(typeof PLAYSTATION_SVG_PATH, 'string');
  assert.ok(PLAYSTATION_SVG_PATH.length > 100, 'PLAYSTATION_SVG_PATH must contain authentic vector path data');
  assert.equal(typeof drawSonyLogo, 'function');
  assert.equal(typeof drawPlayStationLogo, 'function');
});

test('server.mjs guards decodeURIComponent against malformed percent-encoding', () => {
  const srvSrc = fs.readFileSync(path.join(rootDir, 'server.mjs'), 'utf8');
  assert.ok(/try\s*\{[\s\S]*decodeURIComponent/.test(srvSrc), 'server.mjs must wrap decodeURIComponent in try/catch');
});
