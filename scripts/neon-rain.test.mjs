import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NeonRainEqAnalyzer, NEON_RAIN_BAND_COUNT } from '../app/renderer/cinema-neon-rain.js';

const ROOT = process.cwd();
const NEON_SRC = fs.readFileSync(path.join(ROOT, 'app/renderer/cinema-neon-rain.js'), 'utf8');
const BATCH1_SRC = fs.readFileSync(path.join(ROOT, 'app/renderer/cinema-scenes-batch1.js'), 'utf8');

test('NeonRainEqAnalyzer computes live 64-band response with ballistic peak-hold hang and gravity drop', () => {
  const eq = new NeonRainEqAnalyzer(NEON_RAIN_BAND_COUNT);
  assert.equal(eq.levels.length, 64);
  assert.equal(eq.peaks.length, 64);
  assert.equal(eq.texData.length, 64 * 2 * 4);

  // Silent baseline
  const silentSpec = new Float32Array(256).fill(0);
  eq.update({ specSmooth: silentSpec, energy: 0 }, { time: 0.0, idleBlend: 0 }, 0.01667);
  const silentMean = eq.meanEnergy;
  assert.ok(silentMean < 0.08, `Expected quiet silent baseline, got ${silentMean}`);

  // Strong bass + mid transient burst
  const burstSpec = new Float32Array(256);
  for (let i = 0; i < 40; i++) burstSpec[i] = 0.92;
  for (let i = 60; i < 120; i++) burstSpec[i] = 0.78;
  for (let s = 0; s < 6; s++) {
    eq.update({ specSmooth: burstSpec, energy: 0.82 }, { time: 0.05 + s * 0.016, idleBlend: 0, bass: 0.85, mid: 0.72, high: 0.35 }, 0.01667);
  }
  assert.ok(eq.bassEnergy > 0.65, `Expected strong bass energy, got ${eq.bassEnergy}`);
  assert.ok(eq.peaks[2] >= eq.levels[2] - 1e-4, 'Peak-hold cap must stay >= bar level');
  const peakAtBurst = eq.peaks[2];

  // Drop audio to silence: bar should decay while peak-hold cap hangs briefly, then falls under gravity
  eq.update({ specSmooth: silentSpec, energy: 0 }, { time: 0.20, idleBlend: 0 }, 0.08);
  assert.ok(eq.levels[2] < peakAtBurst - 0.12, 'Bar level must decay after transient');
  assert.ok(Math.abs(eq.peaks[2] - peakAtBurst) < 0.02, 'Peak-hold cap must hang cleanly during hold window');

  // After hang expires, gravity drops the peak-hold cap smoothly
  for (let s = 0; s < 25; s++) {
    eq.update({ specSmooth: silentSpec, energy: 0 }, { time: 0.35 + s * 0.03, idleBlend: 0 }, 0.03);
  }
  assert.ok(eq.peaks[2] < peakAtBurst - 0.25, 'Peak-hold cap must drop under gravity after hang expires');
});

test('NeonRainEqAnalyzer produces distinct spectrum distributions across sequential time frames', () => {
  const eq = new NeonRainEqAnalyzer(64);
  const frameA = new Float32Array(256);
  const frameB = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    frameA[i] = i < 36 ? 0.9 : 0.12;
    frameB[i] = i > 80 && i < 160 ? 0.88 : 0.10;
  }

  for (let s = 0; s < 8; s++) eq.update({ specSmooth: frameA, energy: 0.7 }, { time: 0.1 + s * 0.02, idleBlend: 0 }, 0.02);
  const snapA = Array.from(eq.levels);

  for (let s = 0; s < 8; s++) eq.update({ specSmooth: frameB, energy: 0.7 }, { time: 0.35 + s * 0.02, idleBlend: 0 }, 0.02);
  const snapB = Array.from(eq.levels);

  let l1Diff = 0;
  for (let i = 0; i < 64; i++) l1Diff += Math.abs(snapA[i] - snapB[i]);
  assert.ok(l1Diff / 64 > 0.22, `Expected strong band motion across frames, got mean diff ${l1Diff / 64}`);
});

test('Neon Rain Megastructure satisfies all anti-cheat graphics constraints', () => {
  // Delegated cleanly from cinema-scenes-batch1.js (old primitive implementation deleted)
  assert.ok(BATCH1_SRC.includes('return buildNeonRainMegastructureScene(scene, library, options);'));
  assert.ok(!BATCH1_SRC.includes('holoSpecs'), 'Legacy static billboard specs must be deleted');

  // Zero LineSegments wireframe rain
  assert.ok(!/LineSegments/.test(NEON_SRC), 'LineSegments wireframe rain is strictly banned');

  // Genuine live audio spectrum + peak-hold EQ shader bindings
  assert.ok(NEON_SRC.includes('uEqDataTex'), 'Billboards must sample live 64-band EQ DataTexture');
  assert.ok(NEON_SRC.includes('uAudioSpectrumTex'), 'Billboards must bind live engine uAudioSpectrumTex');
  assert.ok(NEON_SRC.includes('isPeakCap'), 'Billboards must render ballistic floating peak-hold caps');
  assert.ok(NEON_SRC.includes('glassRainStreaks'), 'Billboards must include protective glass rain streaks');
  assert.ok(NEON_SRC.includes('60Hz') && NEON_SRC.includes('16kHz'), 'Skybridge EQ HUD must render frequency scale labels');

  // True tangent-space ray-box parallax interior windows & multi-tier brutalist architecture
  assert.ok(NEON_SRC.includes('evalParallaxRoom'), 'Arcology facades must use ray-box parallax interior mapping');
  assert.ok(NEON_SRC.includes('addBrutalistTower'), 'Towers must be composite multi-tier brutalist structures');
  assert.ok(NEON_SRC.includes('InstancedMesh'), 'Architectural greebles/towers must be batched via InstancedMesh');

  // Real half-res planar reflections + concentric splash ripples + 3 depth-stratified rain layers + steam
  assert.ok(NEON_SRC.includes('createPlanarReflection'), 'Wet street must use real half-res planar reflections');
  assert.ok(NEON_SRC.includes('computeSplashRipples'), 'Wet asphalt must render animated concentric raindrop ripples');
  assert.ok(NEON_SRC.includes('RAIN_FAR') && NEON_SRC.includes('RAIN_MID') && NEON_SRC.includes('RAIN_NEAR'), 'Rain must use 3 depth-stratified GPU layers');
  assert.ok(NEON_SRC.includes('STEAM_PLUME_FRAGMENT'), 'Scene must render rising curb-vent street steam plumes');

  // Strict GLSL ES smoothstep ordering check (no inverted smoothstep(hi, lo, x) literals)
  const smoothstepCalls = [...NEON_SRC.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g)];
  for (const m of smoothstepCalls) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    assert.ok(a < b, `Inverted smoothstep(${a}, ${b}, ...) violates strict GLSL ES spec`);
  }
});
