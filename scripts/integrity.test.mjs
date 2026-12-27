import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PRESETS, WORLD_3D_PRESETS, PRESET_CATEGORIES } from '../app/renderer/presets.js';
import { buildTopoShaders } from '../app/renderer/topo-shaders.js';
import { buildOpticalMatrixShaders } from '../app/renderer/optical-matrix-shaders.js';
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

test('all static background photo plates and scene-plates loader have been removed (100% procedural)', () => {
  assert.equal(fs.existsSync(path.join(rendererDir, 'scene-plates.js')), false, 'scene-plates.js must be removed');
  if (fs.existsSync(platesDir)) {
    const diskPlates = fs.readdirSync(platesDir).filter((f) => /\.(jpg|jpeg|png|webp)$/i.test(f));
    assert.deepEqual(diskPlates, [], `Static raster plates remain in app/renderer/plates: ${diskPlates.join(', ')}`);
  }
});

test('all 43 active presets have valid metadata, valid engines, and complete WebGL & Cinema 3D registrations', () => {
  assert.equal(ALL_PRESETS.length, 43, `Expected 43 active presets, got ${ALL_PRESETS.length}`);
  const cinemaCount = ALL_PRESETS.filter((p) => p.engine === 'cinema3d').length;
  assert.equal(cinemaCount, 16, `Expected 16 Cinema 3D presets, got ${cinemaCount}`);
  for (const reqId of [
    'cin3d-supernova-pulsar',
    'cin3d-sony-turntable',
    'cin3d-ferrofluid-crown',
    'cin3d-kinetic-curl-accelerator',
    'cin3d-cymatic-ferrofluid-plate',
    'cin3d-deepweb-laser-matrix',
    'cin3d-ikeda-acoustic-pyro',
    'cin3d-vector-highway',
    'cin3d-wellenwanne-caustics',
    'cin3d-xy-vector-oscilloscope',
    'cin3d-synchromy-light-organ',
    'cin3d-chromesthesia-glass-harp',
    'cin3d-hokusai-woodblock-crest',
    'cin3d-wyland-abyssal-caustics',
    'cin3d-kurokawa-unfold-nebula',
    'cin3d-biophony-spectral-tapestry',
    'hw-sony-sdp-ep9es',
    'hw-sony-cdp-r10',
    'lab-transfer-coherence',
    'lab-r128-radar',
    'meq-midside',
    'spec-rtsa-dpx',
    'opt-monos-violet-surge',
  ]) {
    assert.ok(ALL_PRESETS.some((p) => p.id === reqId), `Missing required active preset: ${reqId}`);
  }
  assert.equal(ALL_PRESETS.some((p) => p.id === 'cin3d-chladni-resonant-monolith'), false);
  assert.equal(ALL_PRESETS.some((p) => p.id === 'cin3d-kymatics-acoustic-levitator'), false);

  const webglSrc = fs.readFileSync(path.join(rendererDir, 'webgl-engine.js'), 'utf8');
  const cinemaScenesSrc = fs.readFileSync(path.join(rendererDir, 'cinema-scenes.js'), 'utf8');
  const topoShaders = buildTopoShaders('');
  const opticalShaders = buildOpticalMatrixShaders('');
  const validEngines = new Set(['am', 'canvas', 'webgl', 'cinema3d']);
  const catSet = new Set(PRESET_CATEGORIES);

  for (const p of ALL_PRESETS) {
    assert.ok(p.id && p.id.trim().length > 0, 'preset id required');
    assert.ok(p.name && p.name.trim().length > 0, `preset ${p.id} missing name`);
    assert.ok(p.tag && p.tag.trim().length > 0, `preset ${p.id} missing tag`);
    assert.ok(catSet.has(p.category), `preset ${p.id} has unlisted category ${p.category}`);
    assert.ok(validEngines.has(p.engine), `preset ${p.id} has invalid engine ${p.engine}`);

    if (p.engine === 'webgl') {
      assert.ok(p.shaderMode, `WebGL preset ${p.id} missing shaderMode`);
      const inTopo = Boolean(topoShaders[p.shaderMode]);
      const inOptical = Boolean(opticalShaders[p.shaderMode]);
      const inWebgl = new RegExp(`(?:^|\\s)${p.shaderMode}\\s*:\\s*\\w*\\s*\\+\\s*\`|['"]${p.shaderMode}['"]\\s*:|${p.shaderMode}\\s*:\\s*COMMON_HEADER`, 'm').test(webglSrc);
      assert.ok(inTopo || inOptical || inWebgl, `WebGL preset ${p.id} references unregistered shaderMode "${p.shaderMode}"`);
    } else if (p.engine === 'cinema3d') {
      assert.ok(p.cinemaMode, `Cinema 3D preset ${p.id} missing cinemaMode`);
      assert.ok(cinemaScenesSrc.includes(`'${p.cinemaMode}'`), `Cinema 3D preset ${p.id} references unregistered cinemaMode "${p.cinemaMode}"`);
    }
  }

  for (const sym of ['uPlate', 'uHasPlate', 'uPlateRes', 'uPlateTex', 'uSceneTex']) {
    assert.equal(new RegExp(`\\b${sym}\\b`).test(webglSrc), false, `WebGL shaders must not reference removed static plate uniform ${sym}`);
  }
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

test('all active WebGL shaders stay strictly WebGL 1 compatible (no fwidth) and deleted Neon Highway redirects to cin3d-vector-highway', async () => {
  const { resolvePresetRedirect } = await import('../app/renderer/catalog-tiers.js');
  const redir = resolvePresetRedirect('bench-neon-highway', ALL_PRESETS);
  assert.equal(redir.resolvedId, 'cin3d-vector-highway', 'bench-neon-highway must redirect to cin3d-vector-highway');

  const webglSrc = fs.readFileSync(path.join(rendererDir, 'webgl-engine.js'), 'utf8');
  const optSrc = fs.readFileSync(path.join(rendererDir, 'optical-matrix-shaders.js'), 'utf8');
  const topoSrc = fs.readFileSync(path.join(rendererDir, 'topo-shaders.js'), 'utf8');
  assert.equal(/\bfwidth\s*\(/.test(webglSrc), false, 'WebGL 1 shaders must not call fwidth()');
  assert.equal(/\bfwidth\s*\(/.test(optSrc), false, 'Optical Matrix WebGL 1 shaders must not call fwidth()');
  assert.equal(/\bfwidth\s*\(/.test(topoSrc), false, 'Topo WebGL 1 shaders must not call fwidth()');

  const { SonoraWebGLEngine } = await import('../app/renderer/webgl-engine.js');
  const activeWebgl = ALL_PRESETS.filter((p) => p.engine === 'webgl');
  assert.equal(activeWebgl.length, 9, `Expected 9 active WebGL presets, got ${activeWebgl.length}`);

  const { COMMON_HEADER } = SonoraWebGLEngine.getCommonShaderDeps();
  const topoBodies = buildTopoShaders('');
  const optBodies = buildOpticalMatrixShaders('');

  for (const p of activeWebgl) {
    let body = '';
    if (topoBodies[p.shaderMode]) {
      body = topoBodies[p.shaderMode];
    } else if (optBodies[p.shaderMode]) {
      body = optBodies[p.shaderMode];
    } else {
      const m = webglSrc.match(new RegExp(`${p.shaderMode}\\s*:\\s*COMMON_HEADER[\\s\\S]*?\`([\\s\\S]*?)\`,`));
      body = m ? m[1] : '';
    }
    const fullSrc = `${COMMON_HEADER}\n${body}`;
    assert.ok(body.length > 100, `Expected non-empty shader body for active preset ${p.id} (${p.shaderMode})`);
    assert.equal(/\buFastTransient\b/.test(body), true, `Active WebGL preset ${p.id} (${p.shaderMode}) must reference uFastTransient`);
    assert.equal(/\buPunchGroove\b/.test(body), true, `Active WebGL preset ${p.id} (${p.shaderMode}) must reference uPunchGroove`);
    assert.equal(/\bfwidth\s*\(/.test(fullSrc), false, `Active WebGL preset ${p.id} (${p.shaderMode}) must not call bare fwidth()`);
  }
});

test('SonoraAudioEngine togglePlayPause and isPlaying work reliably across idle, synth, file, system, and mic states', async () => {
  const { SonoraAudioEngine } = await import('../app/renderer/audio-engine.js');
  const eng = Object.create(SonoraAudioEngine.prototype);
  eng.kind = null;
  eng.streamPaused = false;
  eng.audioEl = null;
  eng.synthPlaying = false;
  eng.synthMode = 'nocturne';
  eng.onStatus = () => {};
  eng.onToast = () => {};
  eng.onChange = () => {};
  eng.ensureContext = () => Promise.resolve();

  // Idle state
  assert.equal(eng.isPlaying(), false);
  assert.equal(eng.togglePlayPause(), false);

  // Live system/mic stream pause/resume via gain gating
  let gainVal = 1;
  eng.ctx = {
    state: 'running',
    currentTime: 0,
    resume: () => Promise.resolve(),
  };
  eng.inputGain = {
    gain: {
      cancelScheduledValues: () => {},
      setTargetAtTime: (v) => { gainVal = v; },
    },
  };
  eng.kind = 'system';
  eng.streamPaused = false;
  assert.equal(eng.isPlaying(), true);
  assert.equal(eng.togglePlayPause(), true);
  assert.equal(eng.isPlaying(), false);
  assert.equal(gainVal, 0);
  assert.equal(eng.togglePlayPause(), true);
  assert.equal(eng.isPlaying(), true);
  assert.equal(gainVal, 1);

  // Synth pause/resume
  eng.kind = 'synth';
  eng.synthPlaying = true;
  eng._stopSynth = () => { eng.synthPlaying = false; };
  eng.startSynth = async () => { eng.synthPlaying = true; };
  assert.equal(eng.isPlaying(), true);
  assert.equal(eng.togglePlayPause(), true);
  assert.equal(eng.isPlaying(), false);
  assert.equal(eng.togglePlayPause(), true);
  await Promise.resolve();
  assert.equal(eng.isPlaying(), true);

  // File pause/resume including ended rewind
  let filePaused = false;
  let fileTime = 42;
  eng.kind = 'file';
  eng.audioEl = {
    get paused() { return filePaused; },
    ended: true,
    get currentTime() { return fileTime; },
    set currentTime(v) { fileTime = v; },
    pause: () => { filePaused = true; },
    play: () => { filePaused = false; eng.audioEl.ended = false; return Promise.resolve(); },
  };
  assert.equal(eng.isPlaying(), false);
  assert.equal(eng.togglePlayPause(), true);
  assert.equal(fileTime, 0);
  await Promise.resolve();
  assert.equal(eng.isPlaying(), true);
  assert.equal(eng.togglePlayPause(), true);
  assert.equal(eng.isPlaying(), false);
});

