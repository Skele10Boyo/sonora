import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import {
  buildKineticCurlAcceleratorScene,
  buildCymaticFerrofluidPlateScene,
  buildDeepWebLaserMatrixScene,
  buildIkedaAcousticPyroScene,
  computeCurlTurbulenceVector,
  computeChladniEigenvalue,
  selectChladniMode,
  stepLaserNodeSprings,
  computeIkedaPyroGridMetrics,
  computeKineticCameraFraming,
} from '../app/renderer/cinema-scenes-kinetic.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const kineticSourcePath = path.resolve(__dirname, '../app/renderer/cinema-scenes-kinetic.js');
const kineticSource = fs.readFileSync(kineticSourcePath, 'utf8');

test('computeCurlTurbulenceVector is finite and mathematically divergence-free', () => {
  const eps = 1e-4;
  const samples = [
    [0.0, 0.0, 0.0, 0.0],
    [2.3, -1.7, 3.1, 1.4],
    [-5.2, 4.1, -2.6, 7.8],
    [8.4, -3.2, 1.9, 12.5],
  ];

  for (const [x, y, z, t] of samples) {
    const v = computeCurlTurbulenceVector(x, y, z, t);
    assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z), 'components finite');
    assert.ok(Number.isFinite(v.speed) && v.speed >= 0, 'speed finite & non-negative');

    const dvxDx = (computeCurlTurbulenceVector(x + eps, y, z, t).x - computeCurlTurbulenceVector(x - eps, y, z, t).x) / (2 * eps);
    const dvyDy = (computeCurlTurbulenceVector(x, y + eps, z, t).y - computeCurlTurbulenceVector(x, y - eps, z, t).y) / (2 * eps);
    const dvzDz = (computeCurlTurbulenceVector(x, y, z + eps, t).z - computeCurlTurbulenceVector(x, y, z - eps, t).z) / (2 * eps);
    const div = Math.abs(dvxDx + dvyDy + dvzDz);
    assert.ok(div < 1e-5, `expected zero divergence, got ${div} at (${x},${y},${z},${t})`);
  }

  // NaN input resilience
  const nanSafe = computeCurlTurbulenceVector(NaN, Infinity, -Infinity, NaN);
  assert.ok(Number.isFinite(nanSafe.x) && Number.isFinite(nanSafe.y) && Number.isFinite(nanSafe.z));
});

test('computeChladniEigenvalue vanishes on nodal diagonals and degenerate modes', () => {
  for (const [n, m] of [[1, 2], [2, 5], [3, 7], [4, 5]]) {
    assert.ok(Math.abs(computeChladniEigenvalue(0.35, 0.35, n, m)) < 1e-12, `diagonal nodal line x=z for (${n},${m})`);
    assert.ok(Math.abs(computeChladniEigenvalue(0.42, -0.42, n, m)) < 1e-12, `diagonal nodal line x=-z for (${n},${m})`);
    assert.ok(Math.abs(computeChladniEigenvalue(0.27, 0.61, n, n)) < 1e-12, `degenerate mode n=m=${n}`);
  }

  // Non-trivial antinode peak
  const peak = computeChladniEigenvalue(0.0, 0.5, 2, 5);
  assert.ok(Number.isFinite(peak) && Math.abs(peak) > 0.5, `expected strong peak, got ${peak}`);

  // NaN safety
  assert.ok(Number.isFinite(computeChladniEigenvalue(NaN, undefined, NaN, Infinity)));
});

test('selectChladniMode returns valid distinct harmonic pairs driven by centroid and bass', () => {
  const low = selectChladniMode(0.0, 0.0);
  const mid = selectChladniMode(0.5, 0.4);
  const high = selectChladniMode(1.0, 1.0);

  for (const m of [low, mid, high]) {
    assert.notEqual(m.n, m.m, 'primary mode must be non-degenerate');
    assert.notEqual(m.nNext, m.mNext, 'next mode must be non-degenerate');
    assert.ok(m.morph >= 0 && m.morph <= 1, 'morph clamped [0,1]');
  }
  assert.ok(low.modeIndex < high.modeIndex, 'higher centroid/bass should step to higher harmonic mode');
  assert.ok(mid.modeIndex >= low.modeIndex && mid.modeIndex <= high.modeIndex);

  const clamped = selectChladniMode(-5, 99);
  assert.ok(clamped.morph >= 0 && clamped.morph <= 1);
  assert.notEqual(clamped.n, clamped.m);
});

test('stepLaserNodeSprings enforces impulse response, convergence, bounds, and NaN safety', () => {
  const n = 64;
  const pos = new Float32Array(n * 3);
  const vel = new Float32Array(n * 3);
  const targets = new Float32Array(n * 3);

  for (let i = 0; i < n; i++) {
    pos[i * 3] = (i % 16 - 7.5) * 1.5;
    pos[i * 3 + 1] = 2.0;
    pos[i * 3 + 2] = 0.0;
    targets[i * 3] = pos[i * 3];
    targets[i * 3 + 1] = 5.5;
    targets[i * 3 + 2] = 0.0;
  }

  // Transient kick produces immediate high-velocity impulse
  const kickStats = stepLaserNodeSprings(pos, vel, targets, 1 / 60, 1.0);
  assert.equal(kickStats.count, n);
  assert.ok(kickStats.maxSpeed > 0.5 && kickStats.maxSpeed <= 26.0, `unexpected kick maxSpeed ${kickStats.maxSpeed}`);
  assert.ok(kickStats.kineticEnergy > 1.0);

  // Relaxed damped spring converges smoothly toward targets
  let stats = kickStats;
  for (let f = 0; f < 180; f++) {
    stats = stepLaserNodeSprings(pos, vel, targets, 1 / 60, 0.0);
  }
  assert.ok(stats.meanDisplacement < 0.25, `expected convergence < 0.25, got ${stats.meanDisplacement}`);

  // NaN & extreme out-of-bounds clamping
  pos[0] = NaN;
  vel[1] = 1e9;
  targets[2] = Infinity;
  const safe = stepLaserNodeSprings(pos, vel, targets, 0.05, 1.0);
  assert.ok(Number.isFinite(safe.maxSpeed) && safe.maxSpeed <= 26.0);
  for (let i = 0; i < pos.length; i++) {
    assert.ok(Number.isFinite(pos[i]), `pos[${i}] must be finite`);
    assert.ok(Number.isFinite(vel[i]), `vel[${i}] must be finite`);
  }
  assert.ok(pos[1] >= 0.72 && pos[1] <= 9.5);
});

test('computeIkedaPyroGridMetrics reports 64x24 grid activity and handles malformed inputs', () => {
  const bands = new Float32Array(64);
  const peaks = new Float32Array(64);
  const transients = new Float32Array(64);
  for (let i = 0; i < 64; i++) {
    bands[i] = i < 16 ? 0.8 : (i < 40 ? 0.45 : 0.25);
    peaks[i] = Math.min(1, bands[i] + 0.15);
    transients[i] = i % 8 === 0 ? 0.9 : 0.1;
  }

  const m = computeIkedaPyroGridMetrics(bands, peaks, transients);
  assert.equal(m.bandCount, 64);
  assert.equal(m.gridCols, 64);
  assert.equal(m.gridRows, 24);
  assert.equal(m.totalJets, 1536);
  assert.ok(m.meanEnergy > 0.3 && m.meanEnergy < 0.8);
  assert.ok(m.peakMax >= 0.9);
  assert.ok(m.transientMax >= 0.85);
  assert.ok(m.activeJetRatio > 0.4 && m.activeJetRatio <= 1.0);
  assert.ok(m.crestFactor > 1.0);
  assert.ok(m.centroidBin >= 0 && m.centroidBin < 64);
  const balSum = m.spectralBalance.low + m.spectralBalance.mid + m.spectralBalance.high;
  assert.ok(Math.abs(balSum - 1.0) < 1e-6);

  // Missing / short / NaN inputs
  const empty = computeIkedaPyroGridMetrics(null, [NaN], undefined);
  assert.equal(empty.totalJets, 1536);
  assert.equal(empty.meanEnergy, 0);
  assert.equal(empty.activeJetRatio, 0);
});

test('computeKineticCameraFraming keeps hero uncropped from 4:3 to 32:9 @ 5K', () => {
  const aspects = [
    4 / 3,        // 1600x1200
    16 / 9,       // 1920x1080
    21 / 9,       // 3440x1440
    3840 / 1440,  // 2.667 ultrawide
    5120 / 1440,  // 32:9 @ 5K
  ];

  for (const aspect of aspects) {
    const f = computeKineticCameraFraming(aspect, {
      heroHalfWidth: 12.0,
      heroHalfHeight: 5.2,
      vFovDeg: 44,
      margin: 1.12,
      minDist: 10.0,
      maxDist: 36.0,
    });
    assert.ok(Number.isFinite(f.distance) && f.distance >= 10.0 && f.distance <= 36.0);
    assert.ok(f.fitsHorizontal, `horizontal crop at aspect ${aspect.toFixed(3)}`);
    assert.ok(f.fitsVertical, `vertical crop at aspect ${aspect.toFixed(3)}`);
    assert.ok(f.visibleHalfWidth >= 12.0);
    assert.ok(f.visibleHalfHeight >= 5.2);
  }
});

test('all 4 kinetic scene controllers satisfy SonoraCinemaEngine interface and dispose cleanly', () => {
  const builders = [
    ['kinetic-curl-accelerator', buildKineticCurlAcceleratorScene],
    ['cymatic-ferrofluid-plate', buildCymaticFerrofluidPlateScene],
    ['deepweb-laser-matrix', buildDeepWebLaserMatrixScene],
    ['ikeda-acoustic-pyro', buildIkedaAcousticPyroScene],
  ];

  const mockEnvTex = new THREE.Texture();
  const mockLibrary = { envRT: { texture: mockEnvTex } };
  const bands64 = new Float32Array(64).fill(0.55);
  const peaks64 = new Float32Array(64).fill(0.75);
  const transients64 = new Float32Array(64).fill(0.60);

  for (const [expectedId, buildFn] of builders) {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.1, 200);
    const ctrl = buildFn(scene, mockLibrary, { isSoftwareGl: false, hdrFloatSupported: true, aspect: 16 / 9 });

    assert.equal(ctrl.id, expectedId);
    assert.ok(ctrl.scaleTier && ctrl.scaleTier.id);
    assert.ok(ctrl.bloom && typeof ctrl.bloom.strength === 'number');
    assert.ok(typeof ctrl.exposure === 'number');
    assert.ok(typeof ctrl.vFovDeg === 'number');
    assert.ok(ctrl.cameraConfig && typeof ctrl.cameraConfig.baseDist === 'number');
    assert.equal(typeof ctrl.update, 'function');
    assert.equal(typeof ctrl.warmup, 'function');
    assert.equal(typeof ctrl.preRender, 'function');
    assert.equal(typeof ctrl.dispose, 'function');
    assert.equal(typeof ctrl.getSceneMetrics, 'function');
    assert.equal(typeof ctrl.getFluidDebugTexture, 'function');

    const metrics = ctrl.getSceneMetrics();
    assert.ok(metrics.drawCalls <= 12, `${expectedId} drawCalls ${metrics.drawCalls} must be <= 12`);
    assert.equal(metrics.cornerCrtProp, false, `${expectedId} must not include corner CRT prop`);

    if (expectedId === 'kinetic-curl-accelerator') {
      assert.equal(metrics.simWidth, 512);
      assert.equal(metrics.simHeight, 256);
      assert.equal(metrics.simParticleCapacity, 131072);
    } else if (expectedId === 'cymatic-ferrofluid-plate') {
      assert.equal(metrics.particleCount, 24000);
    } else if (expectedId === 'deepweb-laser-matrix') {
      assert.equal(metrics.sphereCount, 64);
      assert.equal(metrics.beamCount, 48);
      assert.equal(metrics.fanSheetCount, 12);
      assert.equal(metrics.usesPlanarReflection, true);
    } else if (expectedId === 'ikeda-acoustic-pyro') {
      assert.equal(metrics.gridCols, 64);
      assert.equal(metrics.gridRows, 24);
      assert.equal(metrics.totalJets, 1536);
      assert.equal(metrics.usesPreFoldAA, true);
    }

    // Update across all 4 stage rigs + 4:3, 16:9, 32:9 + fallback ballistics
    for (const aspect of [4 / 3, 16 / 9, 5120 / 1440]) {
      for (const stageRig of [0, 1, 2, 3]) {
        ctrl.update({
          ballistics: {
            time: 2.5 + stageRig * 0.2,
            simTime: 2.5 + stageRig * 0.2,
            energy: 0.65,
            bass: 0.72,
            mid: 0.48,
            high: 0.35,
            spectralFlux: 0.42,
            spectralCentroid: 0.58,
            fastTransient: 0.64,
            punchGroove: 0.70,
            macroEnvelope: 0.52,
            bands64,
            peaks64,
            transients64,
          },
          camera,
          yaw: 0,
          pitch: 0,
          aspect,
          pixelRatio: 1,
          dt: 1 / 60,
          audioData: { specSmooth: bands64, freqMain: new Uint8Array(256).fill(120) },
          stageRig,
          resolutionWidth: Math.round(1440 * aspect),
          resolutionHeight: 1440,
        });
        assert.ok(Number.isFinite(camera.position.x) && Number.isFinite(camera.position.y) && Number.isFinite(camera.position.z));
      }
    }

    // Verify fallback update when new multi-scale fields are omitted
    ctrl.update({
      ballistics: { simTime: 3.1, energy: 0.4, subBass: 0.5, spectralFlux: 0.3, idleBlend: 1.0 },
      camera,
      aspect: 16 / 9,
      dt: 1 / 60,
      audioData: {},
      stageRig: 0,
    });

    // Ensure preRender & warmup without renderer are graceful no-ops
    ctrl.warmup(null, 24, {}, {});
    ctrl.preRender(null, camera, {});
    assert.doesNotThrow(() => ctrl.getFluidDebugTexture());

    // Dispose completeness & idempotency
    ctrl.dispose();
    assert.doesNotThrow(() => ctrl.dispose());
  }

  mockEnvTex.dispose();
});

test('GLSL3 shaders enforce NaN/Inf guards, edge0 < edge1 smoothstep, and zero legacy/CRT artifacts', () => {
  // Forbidden tokens inside GLSL3 kinetic module
  assert.equal(/gl_FragColor/.test(kineticSource), false, 'no gl_FragColor in GLSL3 module');
  assert.equal(/texture2D\s*\(/.test(kineticSource), false, 'no texture2D in GLSL3 module');
  assert.equal(/CrtBeamEngine|crt-beam-engine/.test(kineticSource), false, 'no corner CRT copy-paste props');

  // Required safety helpers
  assert.ok(kineticSource.includes('!(x == x) || abs(x) > 65000.0'), 'bad-float sanitizer present');
  assert.ok(kineticSource.includes('vec3 clampHdr('), 'HDR [0, 22] clamp helper present');
  assert.ok(kineticSource.includes('vec3 safeNormalize('), 'safeNormalize helper present');
  assert.ok(kineticSource.includes('float safePow('), 'safePow helper present');
  assert.ok(kineticSource.includes('clamp(safeVec3(c), vec3(0.0), vec3(22.0))'), 'linear HDR clamped [0.0, 22.0]');

  // Every numeric smoothstep(a, b, ...) literal pair must satisfy a < b
  const numericSmooth = kineticSource.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g);
  let checked = 0;
  for (const match of numericSmooth) {
    const e0 = Number(match[1]);
    const e1 = Number(match[2]);
    checked += 1;
    assert.ok(e0 < e1, `inverted smoothstep(${e0}, ${e1}, ...) found`);
  }
  assert.ok(checked >= 15, `expected many numeric smoothstep calls audited, saw ${checked}`);

  // No reversed smoothstep(expr, 0.0, ...) patterns
  assert.equal(/smoothstep\([^,]+,\s*0\.0\s*,/.test(kineticSource), false, 'no smoothstep(expr, 0.0, ...) reversals');
});
