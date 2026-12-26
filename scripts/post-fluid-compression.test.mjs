import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PRESSURE_WARM_START_DAMPING,
  FLUID_PROFILES,
  computeFluidGridBudget,
  runCpuNavierStokesStabilityCheck,
} from '../app/renderer/fluid-solver.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('fluid-solver exports PRESSURE_WARM_START_DAMPING=0.94 and updated Jacobi profiles/budgets', () => {
  assert.equal(PRESSURE_WARM_START_DAMPING, 0.94);

  assert.equal(FLUID_PROFILES.magma.baseJacobiIterations, 8);
  assert.equal(FLUID_PROFILES.ink.baseJacobiIterations, 10);
  assert.equal(FLUID_PROFILES.ocean.baseJacobiIterations, 8);
  assert.equal(FLUID_PROFILES.storm.baseJacobiIterations, 8);

  const defT0 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 0, isSoftwareGl: false });
  const defT1 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 1, isSoftwareGl: false });
  const defT3 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 3, isSoftwareGl: false });
  const lowClamp = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 0, isSoftwareGl: false, baseJacobiIterations: 2 });
  const swDefault = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 0, isSoftwareGl: true });
  const swHigh = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 0, isSoftwareGl: true, baseJacobiIterations: 20 });
  const swLow = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 0, isSoftwareGl: true, baseJacobiIterations: 6 });

  assert.equal(defT0.jacobiIterations, 8, 'Default baseJacobiIterations must be 8');
  assert.equal(defT1.jacobiIterations, 6, 'Tier 1 must drop Jacobi by 2 down to floor 6');
  assert.equal(defT3.jacobiIterations, 6, 'Jacobi must clamp at floor 6');
  assert.equal(lowClamp.jacobiIterations, 6, 'Low baseJacobiIterations must clamp to floor 6');
  assert.ok(swDefault.jacobiIterations <= 8 && swHigh.jacobiIterations === 8, 'Software GL Jacobi must cap at <= 8');
  assert.equal(swLow.jacobiIterations, 6, 'Software GL Jacobi must respect lower baseJ down to 6');
});

test('warm-started 0.94 CPU Navier-Stokes stability check converges finitely and reduces divergence', () => {
  for (const profileName of ['magma', 'ink', 'ocean', 'storm']) {
    const res = runCpuNavierStokesStabilityCheck({
      profileName,
      steps: 300,
      width: 24,
      height: 16,
      peakAudio: 1.0,
    });
    assert.equal(res.nanCount, 0, `${profileName} must produce zero NaNs`);
    assert.ok(Number.isFinite(res.maxSpeed) && res.maxSpeed <= res.maxVelocityCap + 1e-4,
      `${profileName} speed must stay finite and capped`);
    assert.ok(Number.isFinite(res.maxDye) && res.maxDye > 0.05 && res.maxDye <= 2.01,
      `${profileName} dye must stay finite and bounded`);
    assert.ok(res.divergenceReduced,
      `${profileName} warm-started Jacobi must reduce divergence (${res.maxDivAfterProj} < ${res.maxDivBeforeProj})`);
    assert.ok(Number.isFinite(res.totalEnergy) && res.totalEnergy > 0.001,
      `${profileName} total kinetic energy must remain finite and active`);
  }
});

test('fluid-solver removes redundant post-projection curl pass and gates scalar/normal passes on demand', () => {
  const src = read('app/renderer/fluid-solver.js');
  assert.match(src, /uniform float uPressureDamp;/, 'PRESSURE_FRAG must declare uPressureDamp');
  assert.match(src, /uPressureDamp\.value = i === 0 \? PRESSURE_WARM_START_DAMPING : 1\.0/,
    'step() must damp pressure only on iteration 0');
  const curlCalls = src.match(/this\._renderPass\(renderer,\s*this\._curlMat,\s*this\.curlFBO\)/g) || [];
  assert.equal(curlCalls.length, 1, 'step() must run curl exactly once (redundant post-projection curl removed)');
  assert.match(src, /if \(this\._needsScalar\)/, 'Pass 7A must be gated on this._needsScalar');
  assert.match(src, /if \(this\._needsNormals\)/, 'Pass 7B must be gated on this._needsNormals');
});

test('cinema-engine compresses UnrealBloomPass to 3 mips, samples tBloom in finishPass, and preserves inline HDR sanitizer', () => {
  const src = read('app/renderer/cinema-engine.js');
  assert.match(src, /export const CINEMA_HDR_SANITIZER_SHADER\b/);
  assert.match(src, /this\.bloomPass\.nMips = 3;/, 'Bloom pyramid must be compressed to 3 mips');
  assert.match(src, /this\.bloomPass\._getCompositeMaterial\(3\)/, 'compositeMaterial must rebuild for 3 mips');
  assert.match(src, /bloomFactors'\s*\]\.value = \[1\.0,\s*0\.78,\s*0\.56\]/, '3-mip bloomFactors must be [1.0, 0.78, 0.56]');
  assert.match(src, /tBloom:\s*\{\s*value:\s*null\s*\}/, 'finishPass must declare tBloom uniform');
  assert.match(src, /uBloomEnabled:\s*\{\s*value:\s*1\.0\s*\}/, 'finishPass must declare uBloomEnabled uniform');
  assert.match(src, /if \(uBloomEnabled > 0\.5\)\s*\{\s*hdr \+= sanitizeHdr\(texture2D\(tBloom,/,
    'finishPass must sum sanitized tBloom directly');
  assert.match(src, /!\(rawTexel\.r == rawTexel\.r\) \|\| abs\(rawTexel\.r\) > 65000\.0/,
    'Inline bloom high-pass NaN/Inf sanitizer must remain intact');
  assert.match(src, /this\._bloomSanitizerInjected = true/);
  assert.doesNotMatch(src, /ren\.render\(this\.scene,\s*this\.camera\);\s*[\s\S]{0,120}this\._bloomAovBaseRT/,
    'Bloom AOV diagnostic pass must not re-render scene into _bloomAovBaseRT');
});
