import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getIcelandRaymarchBudget,
  ICELAND_AURORA_FRAGMENT_SHADER,
} from '../app/renderer/cinema-iceland-raymarch.js';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Iceland Aurora Glacier strictly enforces ZERO banned polygon geometries', () => {
  const raymarchSrc = read('app/renderer/cinema-iceland-raymarch.js');
  const batchSrc = read('app/renderer/cinema-scenes-batch1.js');

  const icelandStart = batchSrc.indexOf('export function buildIcelandAuroraScene(');
  assert.ok(icelandStart > 0, 'buildIcelandAuroraScene export must exist');
  const nextExport = batchSrc.indexOf('export function ', icelandStart + 30);
  const icelandWrapper = batchSrc.slice(icelandStart, nextExport > icelandStart ? nextExport : icelandStart + 400);

  const banned = [
    /IcosahedronGeometry/,
    /DodecahedronGeometry/,
    /ConeGeometry/,
    /CylinderGeometry/,
    /SphereGeometry/,
    /PlaneGeometry/,
  ];

  for (const re of banned) {
    assert.doesNotMatch(raymarchSrc, re, `cinema-iceland-raymarch.js must never use ${re}`);
    assert.doesNotMatch(icelandWrapper, re, `buildIcelandAuroraScene wrapper must never use ${re}`);
  }

  assert.match(raymarchSrc, /new THREE\.BufferGeometry\(\)/, 'Must render via single clip-space fullscreen triangle BufferGeometry');
  assert.match(icelandWrapper, /buildIcelandAuroraRaymarchScene/, 'buildIcelandAuroraScene must delegate to zero-polygon raymarch pipeline');
});

test('Iceland Aurora GLSL implements anti-aliased analytical terrain, Beer-Lambert ice, volumetric aurora & Fresnel water', () => {
  const glsl = ICELAND_AURORA_FRAGMENT_SHADER;

  // High-precision + distance-scaled finite-difference normal filtering
  assert.match(glsl, /precision highp float;/);
  assert.match(glsl, /float eps = max\(0\.0015,\s*0\.0012 \* t\)/, 'Ice normal must use distance-scaled finite-difference eps');
  assert.match(glsl, /float eps = max\(0\.002,\s*0\.0014 \* t\)/, 'Terrain normal must use distance-scaled finite-difference eps');

  // Analytical terrain + snow shelf mask + soft terrain shadow
  assert.match(glsl, /float slopeSnow = smoothstep\(0\.66,\s*0\.86,\s*N\.y/, 'Snow must accumulate strictly on flatter high-altitude shelves');
  assert.match(glsl, /calcTerrainSoftShadow\(/, 'Terrain must cast real raymarched soft shadows');

  // Sculpted SDF glacial icebergs + concave conchoidal ablation + Beer-Lambert optical extinction + GGX dielectric Fresnel
  assert.match(glsl, /conchoidalScallop\(/, 'Icebergs must carve concave conchoidal ablation facets');
  assert.match(glsl, /vec3 sigmaA = vec3\(/, 'Icebergs must define Beer-Lambert optical extinction coefficients');
  assert.match(glsl, /exp\(-sigmaA \* /, 'Icebergs must evaluate Beer-Lambert exponential attenuation');
  assert.match(glsl, /schlickFresnel\(NoV,\s*0\.018\)/, 'Ice must use dielectric F0 = 0.018 Schlick Fresnel');
  assert.match(glsl, /ggxSpec\(/, 'Must compute physical GGX microfacet specular glints');

  // Volumetric 3D raymarched aurora with IGN jitter & physical 557.7nm/630nm spectrum
  assert.match(glsl, /ign\(gl_FragCoord\.xy/, 'Volumetric aurora must apply Interleaved Gradient Noise jitter to eliminate banding');
  assert.match(glsl, /evalAuroraVolume\(/, 'Must raymarch true 3D volumetric aurora curtain slab');

  // Fresnel glacial lagoon water + raytraced reflections
  assert.match(glsl, /schlickFresnel\(NoV,\s*0\.02\)/, 'Lagoon water must use Schlick Fresnel F0 = 0.02');
  assert.match(glsl, /traceWaterReflection\(/, 'Lagoon water must trace authentic reflected rays');

  // GLSL ES spec guard: zero inverted smoothstep(hi, lo, x)
  const smoothstepCalls = [...glsl.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g)];
  assert.ok(smoothstepCalls.length >= 15, 'Expected rich smoothstep transitions across terrain, ice, aurora, and water');
  for (const m of smoothstepCalls) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    assert.ok(lo < hi, `Found inverted smoothstep(${lo}, ${hi}, ...) which is undefined in GLSL ES`);
  }
});

test('FrameTimeGovernor step scaling keeps volumetric aurora steps inside 28-40 range across tiers', () => {
  const t0 = getIcelandRaymarchBudget(0, false);
  const t1 = getIcelandRaymarchBudget(1, false);
  const t2 = getIcelandRaymarchBudget(2, false);
  const t3 = getIcelandRaymarchBudget(3, false);
  const sw = getIcelandRaymarchBudget(0, true);

  assert.equal(t0.auroraSteps, 40);
  assert.equal(t1.auroraSteps, 36);
  assert.equal(t2.auroraSteps, 32);
  assert.equal(t3.auroraSteps, 28);
  assert.ok(sw.auroraSteps >= 28 && sw.auroraSteps <= 40, 'Software GL tier must stay within 28-40 aurora steps');
  assert.ok(t0.terrainSteps > t3.terrainSteps && t0.iceSteps > t3.iceSteps, 'Governor tiers must scale terrain and ice budgets monotonically');
});
