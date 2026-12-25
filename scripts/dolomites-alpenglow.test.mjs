import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DOLOMITES_MAX_STEP_FACTOR,
  DOLOMITES_FRAGMENT_SHADER,
  getDolomitesRaymarchBudget,
  computeDolomitesAudioDrive,
} from '../app/renderer/cinema-dolomites-raymarch.js';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Dolomites Alpenglow strictly enforces ZERO banned polygon geometries or silhouette billboards', () => {
  const raymarchSrc = read('app/renderer/cinema-dolomites-raymarch.js');
  const batchSrc = read('app/renderer/cinema-scenes-batch1.js');

  const doloStart = batchSrc.indexOf('export function buildDolomitesAlpenglowScene(');
  assert.ok(doloStart > 0, 'buildDolomitesAlpenglowScene export must exist');
  const nextExport = batchSrc.indexOf('export function ', doloStart + 30);
  const doloWrapper = batchSrc.slice(doloStart, nextExport > doloStart ? nextExport : doloStart + 400);

  const banned = [
    /PlaneGeometry/,
    /ConeGeometry/,
    /CylinderGeometry/,
    /SphereGeometry/,
    /IcosahedronGeometry/,
    /DodecahedronGeometry/,
    /createVolumetricStrataLayer/,
    /createAtmosphereSky/,
  ];

  for (const re of banned) {
    assert.doesNotMatch(raymarchSrc, re, `cinema-dolomites-raymarch.js must never use ${re}`);
    assert.doesNotMatch(doloWrapper, re, `buildDolomitesAlpenglowScene wrapper must never use ${re}`);
  }

  assert.match(raymarchSrc, /new THREE\.BufferGeometry\(\)/, 'Must render via single clip-space fullscreen triangle BufferGeometry');
  assert.match(doloWrapper, /buildDolomitesRaymarchScene/, 'buildDolomitesAlpenglowScene must delegate directly to zero-polygon GPU raymarcher');
});

test('Dolomites Alpenglow GLSL implements Lipschitz-safe raymarching, anti-shimmer normals, Enrosadira, crepuscular shafts & valley clouds', () => {
  const glsl = DOLOMITES_FRAGMENT_SHADER;

  assert.match(glsl, /precision highp float;/);
  assert.ok(DOLOMITES_MAX_STEP_FACTOR <= 0.45, 'Conservative step factor must remain <= 0.45');
  assert.match(glsl, /float stepFactor = min\(uStepFactor,\s*0\.44\)/, 'Raymarcher must clamp adaptive step factor <= 0.45');
  assert.match(glsl, /for \(int b = 0; b < 6; b\+\+\)/, 'Raymarcher must run binary search refinement on surface crossing');

  // World-space pixel-footprint finite-difference normals + 3-tap micro-AO + soft shadow
  assert.match(glsl, /float eps = max\(0\.0012,\s*worldFootprint\)/, 'Surface normals must use world-space pixel-footprint finite differences');
  assert.match(glsl, /calcTerrainMicroAO\(/, 'Must compute 3-tap raymarched crevice micro-AO');
  assert.match(glsl, /calcSoftShadow\(/, 'Must compute raymarched soft terrain shadows');

  // Sheltered snow gullies & ledges strictly smoothstep(0.58, 0.82, N.y...)
  assert.match(glsl, /smoothstep\(0\.58,\s*0\.82,\s*N\.y/, 'Snow must settle strictly in sheltered gullies/ledges via smoothstep(0.58, 0.82, N.y)');

  // Henyey-Greenstein g = 0.72 crepuscular rays + multi-scattering valley clouds with terrain soft contact
  assert.match(glsl, /hgPhase\(sunDot,\s*0\.72\)/, 'Crepuscular rays must use Henyey-Greenstein g = 0.72');
  assert.match(glsl, /evalCrepuscularShafts\(/, 'Must compute volumetric crepuscular shafts through mountain saddles');
  assert.match(glsl, /marchValleyClouds\(/, 'Must compute volumetric valley sea-of-clouds');
  assert.match(glsl, /float depthFeather = smoothstep\(0\.0,\s*4\.2,\s*maxRayDist - t\)/, 'Valley clouds must soft-blend depth contact with terrain');

  // NaN/Inf HDR safety guard
  assert.match(glsl, /isnan\(color\)/, 'Shader must guard final HDR output against NaN');
  assert.match(glsl, /isinf\(color\)/, 'Shader must guard final HDR output against Inf');

  // Strict GLSL ES spec guard: zero inverted smoothstep(hi, lo, x)
  const smoothstepCalls = [...glsl.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g)];
  assert.ok(smoothstepCalls.length >= 20, 'Expected rich smoothstep transitions across terrain, sky, crepuscular shafts, and clouds');
  for (const m of smoothstepCalls) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    assert.ok(lo < hi, `Found inverted smoothstep(${lo}, ${hi}, ...) which is undefined in GLSL ES`);
  }
});

test('FrameTimeGovernor step scaling keeps volumetric valley clouds inside 24-36 steps and stepFactor <= 0.45', () => {
  const tiers = [
    getDolomitesRaymarchBudget(0, false),
    getDolomitesRaymarchBudget(1, false),
    getDolomitesRaymarchBudget(2, false),
    getDolomitesRaymarchBudget(3, false),
    getDolomitesRaymarchBudget(0, true),
  ];

  for (const b of tiers) {
    assert.ok(b.cloudSteps >= 24 && b.cloudSteps <= 36, `cloudSteps (${b.cloudSteps}) must stay inside 24-36`);
    assert.ok(b.stepFactor <= 0.45, `stepFactor (${b.stepFactor}) must stay <= 0.45`);
    assert.ok(b.binaryRefineSteps >= 6, 'Binary refinement must run >= 6 iterations');
  }

  assert.equal(tiers[0].cloudSteps, 36);
  assert.equal(tiers[3].cloudSteps, 24);
  assert.ok(tiers[0].terrainSteps > tiers[3].terrainSteps, 'Terrain step budget must scale monotonically with governor tier');
});

test('Audio & Demo Tone reactivity produces unmistakable Enrosadira, crepuscular & cloud delta vs silent idle', () => {
  const silent = computeDolomitesAudioDrive({
    energy: 0,
    subBass: 0,
    bass: 0,
    mid: 0,
    high: 0,
    incandescence: 0.18,
    spectralFlux: 0,
    spectralCentroid: 0.36,
    idleBlend: 1.0,
  }, 0);

  const demoTone = computeDolomitesAudioDrive({
    energy: 0.75,
    subBass: 0.78,
    bass: 0.75,
    mid: 0.58,
    high: 0.45,
    incandescence: 0.82,
    spectralFlux: 0.55,
    spectralCentroid: 0.62,
    idleBlend: 0.0,
  }, 0);

  assert.ok(silent.alpenglowBoost < 0.08, `Silent idle alpenglowBoost (${silent.alpenglowBoost}) must remain calm`);
  assert.ok(demoTone.alpenglowBoost - silent.alpenglowBoost >= 0.75, 'Active Demo Tone must strongly boost Enrosadira alpenglow');
  assert.ok(demoTone.crepuscularBoost - silent.crepuscularBoost >= 0.70, 'Active Demo Tone must strongly brighten crepuscular shafts');
  assert.ok(demoTone.cloudBacklight - silent.cloudBacklight >= 0.65, 'Active Demo Tone must visibly backlight valley clouds');
  assert.ok(demoTone.ridgeFlare - silent.ridgeFlare >= 0.45, 'Spectral Flux onsets must drive ridge sun-break flares');
  assert.ok(demoTone.twilightWarmth > silent.twilightWarmth, 'Higher Spectral Centroid must warm twilight sky cleanly');
});
