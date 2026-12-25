import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SUBGLACIAL_BAND_COUNT,
  getSubglacialTunnelCenterX,
  computeSubglacialCeilingHeight,
  updateSubglacialSpectrumBands,
  computeSubglacialCamera,
  getSubglacialRaymarchBudget,
} from '../app/renderer/cinema-subglacial-cavern.js';
import {
  buildSubglacialCavernScene,
  computeSubglacialCeilingHeight as reexportedCeilingHeight,
} from '../app/renderer/cinema-scenes-rebuilds.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

test('Subglacial Cavern anti-cheat: zero polygon ice primitives, zero local vibrating EQ draws, pure GLSL3 raymarcher', () => {
  const src = fs.readFileSync(path.join(rootDir, 'app/renderer/cinema-subglacial-cavern.js'), 'utf8');

  // Hard banned polygon primitives & legacy broken EQ lines
  assert.doesNotMatch(src, /new\s+THREE\.ConeGeometry\b/, 'Must NOT use ConeGeometry stalactites');
  assert.doesNotMatch(src, /new\s+THREE\.CylinderGeometry\b/, 'Must NOT use CylinderGeometry columns');
  assert.doesNotMatch(src, /new\s+THREE\.PlaneGeometry\b/, 'Must NOT use PlaneGeometry cavern shells');
  assert.doesNotMatch(src, /new\s+THREE\.LatheGeometry\b/, 'Must NOT use LatheGeometry obelisks');
  assert.doesNotMatch(src, /new\s+THREE\.Line\b|LineLoop|LineSegments/, 'Must NOT draw a local vibrating EQ line');

  // Required physical & architectural shader primitives
  assert.match(src, /THREE\.GLSL3/, 'Must use GLSL3 fullscreen raymarch pipeline');
  assert.match(src, /\bsmin\s*\(/, 'Must smooth-union stalactites directly out of the vaulted ceiling via smin');
  assert.match(src, /\bvoronoiScallops\s*\(/, 'Must sculpt 3D Voronoi concave melt-cupping scallops');
  assert.match(src, /exp\(-vec3\(0\.55,\s*0\.16,\s*0\.04\)/, 'Must use real Beer-Lambert selective red-wavelength ice absorption');
  assert.match(src, /\bprobeIceThickness\s*\(/, 'Must probe internal ice thickness for translucent stalactite tips vs deep sapphire walls');
  assert.match(src, /reflect\s*\(\s*rd\s*,\s*Nw\s*\)/, 'Must trace true secondary reflected rays from glassy meltwater floor');
  assert.match(src, /\bintegrateSpectrumColumns\s*\(/, 'Must ray-integrate volumetric rising harmonic spectrum columns inside the cavern');
  assert.match(src, /\bcomputeColumnBounceLight\s*\(/, 'Must cast real colored bounce light from rising columns onto blue-ice walls');

  // Re-export parity check
  assert.equal(typeof buildSubglacialCavernScene, 'function');
  assert.equal(reexportedCeilingHeight, computeSubglacialCeilingHeight);
});

test('Subglacial Cavern vaulted arch height & winding centerline invariants', () => {
  for (const z of [-4, -10, -20, -32]) {
    const cx = getSubglacialTunnelCenterX(z);
    assert.ok(Number.isFinite(cx) && Math.abs(cx) < 3.0, `centerX at z=${z} stays within cavern bounds`);
    const apex = computeSubglacialCeilingHeight(cx, z);
    const flank = computeSubglacialCeilingHeight(cx + 13, z);
    assert.ok(apex > flank + 1.5, `arch apex (${apex.toFixed(2)}) must rise >1.5m above flank (${flank.toFixed(2)}) at z=${z}`);
  }
  // Existing cinema3d.test.mjs contract check
  assert.ok(computeSubglacialCeilingHeight(0, -10) > computeSubglacialCeilingHeight(13, -10) + 1.5);
});

test('Subglacial Cavern rising acoustic spectrum bands rise unmistakably and smoothly without glitch spikes', () => {
  const N = SUBGLACIAL_BAND_COUNT;
  const smoothBuf = new Float32Array(N).fill(0.14);
  const peakBuf = new Float32Array(N).fill(0.14);

  // 1. Run 90 frames of silent Living Idle (energy = 0)
  let silentStats = null;
  for (let f = 0; f < 90; f++) {
    silentStats = updateSubglacialSpectrumBands({
      smoothBuf,
      peakBuf,
      audioData: null,
      ballistics: { energy: 0, bass: 0, mid: 0, high: 0, idleBlend: 1 },
      dt: 1 / 60,
      simTime: f / 60,
    });
  }
  assert.ok(silentStats.meanHeight >= 0.08 && silentStats.meanHeight <= 0.24,
    `Silent idle bands should remain low & serene (got ${silentStats.meanHeight.toFixed(3)})`);

  // 2. Drive 60 sequential frames of energetic Demo Tone / musical FFT
  const spec = new Float32Array(64);
  let worstDelta = 0;
  let activeStats = null;
  const history = [];

  for (let f = 0; f < 60; f++) {
    const t = f / 60;
    for (let k = 0; k < 64; k++) {
      const u = k / 63;
      spec[k] = Math.max(0, Math.min(1,
        0.55 + 0.35 * Math.sin(t * 5.2 - u * 4.5) * Math.cos(t * 2.4 + u * 2.1)
      ));
    }
    activeStats = updateSubglacialSpectrumBands({
      smoothBuf,
      peakBuf,
      audioData: { specSmooth: spec },
      ballistics: { energy: 0.78, bass: 0.82, mid: 0.72, high: 0.64, idleBlend: 0 },
      dt: 1 / 60,
      simTime: t,
    });
    if (activeStats.maxDelta > worstDelta) worstDelta = activeStats.maxDelta;
    history.push(activeStats.meanHeight);
  }

  assert.ok(activeStats.meanHeight > silentStats.meanHeight * 2.2,
    `Active Demo Tone mean height (${activeStats.meanHeight.toFixed(3)}) must rise >2.2x above silent idle (${silentStats.meanHeight.toFixed(3)})`);
  assert.ok(worstDelta < 0.18,
    `Per-frame ballistic motion must remain smooth without glitch spikes (maxDelta=${worstDelta.toFixed(4)})`);

  for (let i = 0; i < N; i++) {
    assert.ok(Number.isFinite(smoothBuf[i]) && smoothBuf[i] >= 0.06 && smoothBuf[i] <= 1.0);
    assert.ok(Number.isFinite(peakBuf[i]) && peakBuf[i] >= smoothBuf[i] - 1e-6,
      `Peak-hold cap at band ${i} must track >= smooth level`);
  }
});

test('Subglacial Cavern aspect camera framing & monotonic raymarch budgets across 4:3..32:9', () => {
  const cam43 = computeSubglacialCamera(4 / 3);
  const cam169 = computeSubglacialCamera(16 / 9);
  const cam219 = computeSubglacialCamera(3440 / 1440);
  const cam329 = computeSubglacialCamera(5120 / 1440);

  assert.ok(cam43.vFovDeg > cam169.vFovDeg && cam169.vFovDeg > cam219.vFovDeg && cam219.vFovDeg >= cam329.vFovDeg);
  assert.ok(cam43.posY > 1.5 && cam329.posY > 1.5, 'Camera hovers cleanly above meltwater floor across all aspects');

  const b0 = getSubglacialRaymarchBudget(0, false);
  const b1 = getSubglacialRaymarchBudget(1, false);
  const b2 = getSubglacialRaymarchBudget(2, false);
  const b3 = getSubglacialRaymarchBudget(3, false);
  assert.ok(b0.primarySteps > b1.primarySteps && b1.primarySteps > b2.primarySteps && b2.primarySteps > b3.primarySteps);
  assert.ok(b0.reflectSteps > b3.reflectSteps && b0.volSteps > b3.volSteps);
});
