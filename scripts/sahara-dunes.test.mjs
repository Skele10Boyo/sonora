import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SAHARA_MAX_STEP_FACTOR,
  SAHARA_FRAGMENT_SHADER,
  getSaharaRaymarchBudget,
  computeSaharaAudioDrive,
} from '../app/renderer/cinema-sahara-raymarch.js';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Sahara Golden Dunes strictly enforces ZERO banned polygon dune meshes or sprite particle planes', () => {
  const raymarchSrc = read('app/renderer/cinema-sahara-raymarch.js');
  const batchSrc = read('app/renderer/cinema-scenes-batch1.js');

  const saharaStart = batchSrc.indexOf('export function buildSaharaDunesScene(');
  assert.ok(saharaStart > 0, 'buildSaharaDunesScene export must exist');
  const nextExport = batchSrc.indexOf('export function ', saharaStart + 30);
  const saharaWrapper = batchSrc.slice(saharaStart, nextExport > saharaStart ? nextExport : batchSrc.length);

  const banned = [
    /PlaneGeometry/,
    /InstancedBufferGeometry/,
    /InstancedMesh/,
    /ConeGeometry/,
    /CylinderGeometry/,
    /SphereGeometry/,
    /createVolumetricStrataLayer/,
    /createAtmosphereSky/,
  ];

  for (const re of banned) {
    assert.doesNotMatch(raymarchSrc, re, `cinema-sahara-raymarch.js must never use ${re}`);
    assert.doesNotMatch(saharaWrapper, re, `buildSaharaDunesScene wrapper must never use ${re}`);
  }

  assert.match(raymarchSrc, /new THREE\.BufferGeometry\(\)/, 'Must render via single clip-space fullscreen triangle BufferGeometry');
  assert.match(saharaWrapper, /buildSaharaRaymarchScene/, 'buildSaharaDunesScene must delegate directly to zero-polygon GPU raymarcher');
});

test('Sahara Golden Dunes GLSL implements asymmetric barchan dunes, soft shadows, footprint-filtered ripples, Oren-Nayar, GGX quartz glints & HG g=0.80 sand veils', () => {
  const glsl = SAHARA_FRAGMENT_SHADER;

  assert.match(glsl, /precision highp float;/);
  assert.ok(SAHARA_MAX_STEP_FACTOR <= 0.45, 'Conservative step factor must remain <= 0.45');
  assert.match(glsl, /float stepFactor = min\(uStepFactor,\s*0\.45\)/, 'Raymarcher must clamp adaptive step factor <= 0.45');
  assert.match(glsl, /for \(int b = 0; b < 6; b\+\+\)/, 'Raymarcher must run 6-iteration binary refinement on dune crossings');

  // Asymmetric S-curved barchan dune ridge mathematics (1.0 - pow(abs(sin(phase)), 0.72) + slip-face skew)
  assert.match(glsl, /barchanWave\(/, 'Must implement asymmetric barchan dune wave profile');
  assert.match(glsl, /0\.72\)/, 'Sharp barchan ridge profile must use 0.72 ridge exponent');
  assert.match(glsl, /heroBarchanSpine\(/, 'Must sculpt diagonal hero S-curved barchan ridge');
  assert.match(glsl, /calcSoftShadow\(/, 'Must cast raymarched soft terrain shadows');

  // Pixel-footprint filtered aeolian wind ripples + Oren-Nayar + stochastic GGX quartz glints
  assert.match(glsl, /applyAeolianRipples\(/, 'Must apply wind-perpendicular aeolian sand ripples');
  assert.match(glsl, /smoothstep\(worldFootprint \* 2\.4/, 'Wind ripples must attenuate by world-space pixel footprint to prevent moire');
  assert.match(glsl, /orenNayarDiffuse\(/, 'Must use Oren-Nayar rough mineral sand diffuse');
  assert.match(glsl, /evalQuartzGlints\(/, 'Must implement stochastic GGX quartz micro-facet glints');

  // True 3D raymarched wind-sheared blowing sand veils with HG g = 0.80 forward scattering
  assert.match(glsl, /evalSandVeilDensity\(/, 'Must evaluate 3D wind-sheared blowing sand veil density');
  assert.match(glsl, /marchBlowingSandVeils\(/, 'Must raymarch volumetric blowing sand veils');
  assert.match(glsl, /hgPhase\(cosTheta,\s*0\.80\)/, 'Blowing sand veils must use Henyey-Greenstein Mie g = 0.80');

  // NaN/Inf HDR safety guard
  assert.match(glsl, /isnan\(color\)/, 'Shader must guard final HDR output against NaN');
  assert.match(glsl, /isinf\(color\)/, 'Shader must guard final HDR output against Inf');

  // Strict GLSL ES spec guard: zero inverted smoothstep(hi, lo, x)
  const smoothstepCalls = [...glsl.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g)];
  assert.ok(smoothstepCalls.length >= 20, 'Expected rich smoothstep transitions across dunes, ripples, sky, and veils');
  for (const m of smoothstepCalls) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    assert.ok(lo < hi, `Found inverted smoothstep(${lo}, ${hi}, ...) which is undefined in GLSL ES`);
  }
});

test('FrameTimeGovernor step scaling keeps Sahara terrain/veil budgets monotonic and stepFactor <= 0.45', () => {
  const tiers = [
    getSaharaRaymarchBudget(0, false),
    getSaharaRaymarchBudget(1, false),
    getSaharaRaymarchBudget(2, false),
    getSaharaRaymarchBudget(3, false),
    getSaharaRaymarchBudget(0, true),
  ];

  for (const b of tiers) {
    assert.ok(b.veilSteps >= 20 && b.veilSteps <= 32, `veilSteps (${b.veilSteps}) must stay inside 20-32`);
    assert.ok(b.stepFactor <= 0.45, `stepFactor (${b.stepFactor}) must stay <= 0.45`);
    assert.ok(b.binaryRefineSteps >= 6, 'Binary refinement must run >= 6 iterations');
  }

  assert.ok(tiers[0].terrainSteps > tiers[3].terrainSteps, 'Terrain steps must scale monotonically with governor tier');
  assert.ok(tiers[0].veilSteps > tiers[3].veilSteps, 'Volumetric sand veil steps must scale monotonically with governor tier');
});

test('Audio & Demo Tone reactivity produces unmistakable sand-veil, sun-glow, gust & quartz-glint delta vs silent idle', () => {
  const silent = computeSaharaAudioDrive({
    energy: 0,
    subBass: 0,
    bass: 0,
    mid: 0,
    high: 0,
    incandescence: 0.16,
    spectralFlux: 0,
    spectralCentroid: 0.38,
    idleBlend: 1.0,
  }, 0);

  const demoTone = computeSaharaAudioDrive({
    energy: 0.75,
    subBass: 0.78,
    bass: 0.75,
    mid: 0.58,
    high: 0.52,
    incandescence: 0.84,
    spectralFlux: 0.58,
    spectralCentroid: 0.64,
    idleBlend: 0.0,
  }, 0);

  assert.ok(silent.sunGlowBoost < 0.08, `Silent idle sunGlowBoost (${silent.sunGlowBoost}) must remain calm`);
  assert.ok(demoTone.sunGlowBoost - silent.sunGlowBoost >= 0.75, 'Active Demo Tone must swell golden-hour sun glow');
  assert.ok(demoTone.veilBoost - silent.veilBoost >= 0.75, 'Active Demo Tone must strongly boost blowing sand veils');
  assert.ok(demoTone.gustBoost - silent.gustBoost >= 0.55, 'Spectral Flux onsets must drive wind-shear gusts');
  assert.ok(demoTone.glintBoost - silent.glintBoost >= 0.55, 'Active audio must ignite quartz glint cascades');
  assert.ok(demoTone.heatWarmth > silent.heatWarmth, 'Higher Spectral Centroid must warm desert atmosphere');
});
