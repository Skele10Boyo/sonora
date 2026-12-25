import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SUPERCELL_MIN_CLOUD_STEPS,
  SUPERCELL_MAX_CLOUD_STEPS,
  getSupercellRaymarchBudget,
  computeSupercellAudioDrive,
  SUPERCELL_FRAGMENT_SHADER,
} from '../app/renderer/cinema-supercell-raymarch.js';
import { runCpuNavierStokesStabilityCheck } from '../app/renderer/fluid-solver.js';

const ROOT = process.cwd();
const SUPERCELL_SRC = fs.readFileSync(path.join(ROOT, 'app/renderer/cinema-supercell-raymarch.js'), 'utf8');
const FLUID_SCENES_SRC = fs.readFileSync(path.join(ROOT, 'app/renderer/cinema-scenes-fluid.js'), 'utf8');

test('Supercell Mesocyclone strictly enforces ZERO banned polygon clouds or giant basalt ground cracks', () => {
  const banned = [
    'ConeGeometry',
    'TorusGeometry',
    'SphereGeometry',
    'CylinderGeometry',
    'CircleGeometry',
    'PlaneGeometry',
    'IcosahedronGeometry',
    'InstancedMesh',
    'library.basalt',
  ];
  for (const sym of banned) {
    assert.equal(SUPERCELL_SRC.includes(sym), false, `Banned geometry/texture "${sym}" found in cinema-supercell-raymarch.js`);
  }
  assert.match(FLUID_SCENES_SRC, /buildSupercellVolumetricScene\(scene, library, options\)/);
  // Ensure legacy basalt/cylinder supercell implementation was fully removed from buildSupercellMesocycloneScene
  const scStart = FLUID_SCENES_SRC.indexOf('export function buildSupercellMesocycloneScene');
  assert.ok(scStart > 0, 'buildSupercellMesocycloneScene export must exist');
  const scBody = FLUID_SCENES_SRC.slice(scStart);
  for (const sym of banned) {
    assert.equal(scBody.includes(sym), false, `Legacy "${sym}" still present inside buildSupercellMesocycloneScene`);
  }
});

test('Supercell GLSL implements coupled Navier-Stokes CFD, dual-lobe HG (0.76/-0.25), Beer-Lambert powder-sugar, internal sheet lightning, and monotonic smoothstep', () => {
  assert.match(SUPERCELL_SRC, /profile:\s*'storm'/);
  assert.match(SUPERCELL_SRC, /uFluidVel/);
  assert.match(SUPERCELL_SRC, /uFluidScalar/);
  assert.match(SUPERCELL_SRC, /uFluidCurl/);
  assert.match(SUPERCELL_FRAGMENT_SHADER, /hgPhase\(cosTheta,\s*0\.76\)/);
  assert.match(SUPERCELL_FRAGMENT_SHADER, /hgPhase\(cosTheta,\s*-0\.25\)/);
  assert.match(SUPERCELL_FRAGMENT_SHADER, /1\.0 - exp\(-2\.0 \* max\(sunOd/);
  assert.match(SUPERCELL_FRAGMENT_SHADER, /worleyBillow3/);
  assert.match(SUPERCELL_FRAGMENT_SHADER, /uFlashPosA/);
  assert.match(SUPERCELL_FRAGMENT_SHADER, /marchRainCurtains/);
  assert.match(SUPERCELL_FRAGMENT_SHADER, /shadeGreatPlains/);
  assert.match(SUPERCELL_FRAGMENT_SHADER, /any\(isnan\(col\)\)\s*\|\|\s*any\(isinf\(col\)\)/);

  // Guard against inverted literal smoothstep(hi, lo, x) which is undefined in GLSL ES
  const ssRe = /smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g;
  let m;
  while ((m = ssRe.exec(SUPERCELL_FRAGMENT_SHADER)) !== null) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    assert.ok(lo < hi, `Inverted GLSL smoothstep(${lo}, ${hi}, ...) found in Supercell shader`);
  }
});

test('FrameTimeGovernor step scaling keeps Supercell volumetric cloud steps strictly within 40–64 and monotonic', () => {
  const b0 = getSupercellRaymarchBudget(0, false);
  const b1 = getSupercellRaymarchBudget(1, false);
  const b2 = getSupercellRaymarchBudget(2, false);
  const b3 = getSupercellRaymarchBudget(3, false);
  const sw = getSupercellRaymarchBudget(0, true);

  for (const b of [b0, b1, b2, b3, sw]) {
    assert.ok(
      b.cloudSteps >= SUPERCELL_MIN_CLOUD_STEPS && b.cloudSteps <= SUPERCELL_MAX_CLOUD_STEPS,
      `cloudSteps=${b.cloudSteps} must remain within 40..64`
    );
  }
  assert.ok(b0.cloudSteps >= b1.cloudSteps && b1.cloudSteps >= b2.cloudSteps && b2.cloudSteps >= b3.cloudSteps);
  assert.ok(b0.jacobiIterations >= b3.jacobiIterations && b3.jacobiIterations >= 12);
});

test('Continuous zero-mouse storm convection runs energetically in Living Idle AND surges with internal sheet lightning under Demo Tone', () => {
  const idle = computeSupercellAudioDrive(
    { bass: 0, subBass: 0, mid: 0, high: 0, energy: 0, spectralFlux: 0, idleBlend: 1, simTime: 3.2 },
    0,
    'precision'
  );
  const demoTone = computeSupercellAudioDrive(
    { bass: 0.78, subBass: 0.82, mid: 0.62, high: 0.48, energy: 0.75, spectralFlux: 0.55, idleBlend: 0, simTime: 3.2 },
    0,
    'precision'
  );

  // Zero-mouse continuous Living Idle must stay actively rotating & convecting (never stagnant!)
  assert.ok(idle.inflowTorque >= 0.85, `Expected strong baseline inflowTorque >= 0.85, got ${idle.inflowTorque}`);
  assert.ok(idle.updraftForce >= 0.85, `Expected strong baseline updraftForce >= 0.85, got ${idle.updraftForce}`);
  assert.ok(idle.swirlStrength >= 1.05, `Expected strong baseline swirlStrength >= 1.05, got ${idle.swirlStrength}`);
  assert.ok(idle.rotationSpeed >= 0.25, `Expected continuous rotationSpeed >= 0.25, got ${idle.rotationSpeed}`);

  // Active Demo Tone must surge convection AND trigger measurable internal volumetric sheet lightning
  assert.ok(demoTone.updraftForce > idle.updraftForce + 0.5, 'Demo Tone must elevate updraftForce');
  assert.ok(demoTone.swirlStrength > idle.swirlStrength + 0.5, 'Demo Tone must elevate swirlStrength');
  assert.ok(demoTone.lightningA > idle.lightningA + 0.35, `Expected strong Demo Tone internal sheet lightning delta (idle=${idle.lightningA}, active=${demoTone.lightningA})`);
});

test('Navier-Stokes storm profile executes 300 stepped frames at peak audio with ZERO NaNs and proven divergence reduction', () => {
  const res = runCpuNavierStokesStabilityCheck({
    profileName: 'storm',
    steps: 300,
    width: 24,
    height: 24,
    peakAudio: 1.0,
  });
  assert.equal(res.profile, 'storm');
  assert.equal(res.steps, 300);
  assert.equal(res.nanCount, 0, `Expected 0 NaNs over 300 storm CFD steps, got ${res.nanCount}`);
  assert.equal(res.divergenceReduced, true, 'Jacobi pressure projection must reduce velocity divergence');
  assert.ok(res.maxSpeed > 0.05 && res.maxSpeed <= res.maxVelocityCap + 1e-4, `Speed ${res.maxSpeed} out of physical bounds`);
  assert.ok(res.totalEnergy > 0, 'Storm CFD must sustain non-zero kinetic energy');
});
