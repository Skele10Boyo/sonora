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
  buildVectorHorizonHighwayScene,
  computeCurlTurbulenceVector,
  computeChladniEigenvalue,
  selectChladniMode,
  stepLaserNodeSprings,
  computeIkedaPyroGridMetrics,
  computeKineticCameraFraming,
  computeVectorHighwaySurface,
  evaluateVectorHighwayTransientResponse,
  evaluateWellenwanneWaveField,
  buildWellenwanneCausticsScene,
  computeInverseDwellIntensity,
  synthesizeXyVectorTrajectory,
  buildXyVectorOscilloscopeScene,
  evaluateFerroPhyllotaxisSpire,
  buildProtrudeFlowFerroScene,
  evaluateSynchromyOpticalColumn,
  buildSynchromyLightOrganScene,
} from '../app/renderer/cinema-scenes-kinetic.js';
import {
  TransientQuantumDetector,
  TransientWorkletLatch,
  TRANSIENT_WORKLET_SRC,
  attachTransientWorklet,
} from '../app/renderer/transient-worklet.js';
import { AudioBallisticsDriver } from '../app/renderer/audio-ballistics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const kineticSourcePath = path.resolve(__dirname, '../app/renderer/cinema-scenes-kinetic.js');
const kineticSource = fs.readFileSync(kineticSourcePath, 'utf8');
const soundArtAPath = path.resolve(__dirname, '../app/renderer/cinema-scenes-soundart-a.js');
const soundArtASource = fs.readFileSync(soundArtAPath, 'utf8');
const soundArtBPath = path.resolve(__dirname, '../app/renderer/cinema-scenes-soundart-b.js');
const soundArtBSource = fs.readFileSync(soundArtBPath, 'utf8');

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

  // Zero bare fwidth() calls and zero safePow(signed, 2.0) calls
  assert.equal(/\bfwidth\s*\(/.test(kineticSource), false, 'use pre-fold length(vec2(dFdx(g), dFdy(g))) instead of fwidth()');
  assert.equal(/safePow\([^,]+,\s*2\.0\)/.test(kineticSource), false, 'use sqr(x) instead of safePow(x, 2.0)');
});

test('computeVectorHighwaySurface keeps roadway flat, elevates canyon flanks, scrolls, and handles NaN', () => {
  for (const rx of [-5.0, -2.5, 0.0, 2.5, 5.2]) {
    const road = computeVectorHighwaySurface(rx, -20.0, 1.5, 0.8, 0.9);
    assert.equal(road.isRoad, true, `x=${rx} should be roadway`);
    assert.equal(road.canyonMask, 0, `x=${rx} canyonMask must be 0`);
    assert.equal(road.elevation, 0, `x=${rx} roadway elevation must stay flat`);
    assert.ok(road.chevronPhase >= 0 && road.chevronPhase < 1);
  }

  const flankQuiet = computeVectorHighwaySurface(26.0, -40.0, 1.0, 0.0, 0.0);
  const flankGroove = computeVectorHighwaySurface(26.0, -40.0, 1.0, 1.0, 0.85);
  const flankLeft = computeVectorHighwaySurface(-26.0, -40.0, 1.0, 1.0, 0.85);
  assert.equal(flankQuiet.isRoad, false);
  assert.equal(flankQuiet.canyonMask, 1);
  assert.ok(flankQuiet.elevation > 2.0, `expected elevated ridge, got ${flankQuiet.elevation}`);
  assert.ok(flankGroove.elevation > flankQuiet.elevation, 'punchGroove + spectrum should lift ridge');
  assert.ok(Math.abs(flankLeft.elevation - flankGroove.elevation) < 1e-9, 'canyon elevation symmetric');

  const t0 = computeVectorHighwaySurface(22.0, -35.0, 0.0, 0.5, 0.5);
  const t1 = computeVectorHighwaySurface(22.0, -35.0, 0.75, 0.5, 0.5);
  assert.notEqual(t0.chevronPhase, t1.chevronPhase, 'chevronPhase should scroll with time');
  assert.notEqual(t0.elevation, t1.elevation, 'ridge wave should scroll with time');

  const nanRes = computeVectorHighwaySurface(NaN, Infinity, -Infinity, NaN, undefined);
  assert.ok(Number.isFinite(nanRes.elevation) && Number.isFinite(nanRes.canyonMask) && Number.isFinite(nanRes.chevronPhase));
});

test('buildVectorHorizonHighwayScene uses <= 6 draw calls, zero raymarching, pre-fold AA, and disposes cleanly', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 5120 / 1440, 0.1, 400);
  const mockEnvTex = new THREE.Texture();
  const ctrl = buildVectorHorizonHighwayScene(scene, { envRT: { texture: mockEnvTex } }, { aspect: 5120 / 1440 });

  assert.equal(ctrl.id, 'vector-highway');
  assert.ok(ctrl.scaleTier && ctrl.scaleTier.id);
  assert.ok(ctrl.bloom && typeof ctrl.bloom.strength === 'number');
  assert.ok(typeof ctrl.exposure === 'number');
  assert.ok(typeof ctrl.anamorphic === 'number');
  assert.ok(typeof ctrl.initialTime === 'number');
  assert.ok(ctrl.cameraConfig && typeof ctrl.cameraConfig.baseDist === 'number');

  const metrics = ctrl.getSceneMetrics();
  assert.ok(metrics.drawCalls <= 6, `vector-highway drawCalls ${metrics.drawCalls} must be <= 6`);
  assert.equal(metrics.usesRaymarching, false);
  assert.equal(metrics.usesPreFoldAA, true);
  assert.equal(metrics.cornerCrtProp, false);

  // Inspect actual compiled ShaderMaterial sources in the scene graph
  const shaderMats = [];
  scene.traverse((obj) => {
    if (obj.material && obj.material.isShaderMaterial) {
      shaderMats.push(obj.material);
    }
  });
  assert.equal(shaderMats.length, metrics.drawCalls, 'scene should match reported draw call count');
  let sawPreFoldDerivative = false;
  for (const mat of shaderMats) {
    const fsSrc = mat.fragmentShader;
    assert.equal(/\b(for|while)\s*\(/.test(fsSrc), false, 'fragment shader must not contain raymarch/loop');
    assert.equal(/\bfwidth\s*\(/.test(fsSrc), false, 'fragment shader must not call fwidth()');
    assert.equal(/safePow\([^,]+,\s*2\.0\)/.test(fsSrc), false, 'fragment shader must not call safePow(..., 2.0)');
    assert.equal(/safePow\([^,]+,\s*2\.0\)/.test(mat.vertexShader), false, 'vertex shader must not call safePow(..., 2.0)');
    if (/length\s*\(\s*vec2\s*\(\s*dFdx\s*\(/.test(fsSrc)) sawPreFoldDerivative = true;
    const smooths = fsSrc.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g);
    for (const m of smooths) {
      assert.ok(Number(m[1]) < Number(m[2]), `inverted smoothstep(${m[1]}, ${m[2]})`);
    }
  }
  assert.equal(sawPreFoldDerivative, true, 'vector-highway must use pre-fold dFdx/dFdy AA');

  // Verify updates across 4:3, 16:9, 32:9 @ 5K and all 4 stage rigs
  const bands64 = new Float32Array(64).fill(0.45);
  const transients64 = new Float32Array(64).fill(0.75);
  for (const aspect of [4 / 3, 16 / 9, 5120 / 1440]) {
    for (const stageRig of [0, 1, 2, 3]) {
      const out = ctrl.update({
        ballistics: {
          time: 2.0 + stageRig * 0.25,
          simTime: 2.0 + stageRig * 0.25,
          energy: 0.6,
          bass: 0.7,
          mid: 0.45,
          high: 0.35,
          fastTransient: 0.85,
          punchGroove: 0.72,
          macroEnvelope: 0.55,
          bands64,
          transients64,
        },
        camera,
        yaw: 0.1,
        pitch: 0.05,
        aspect,
        pixelRatio: 2,
        dt: 1 / 60,
        audioData: {},
        stageRig,
      });
      assert.ok(Number.isFinite(camera.position.x) && Number.isFinite(camera.position.y) && Number.isFinite(camera.position.z));
      assert.ok(out && Number.isFinite(out.anamorphic));
    }
  }

  ctrl.dispose();
  assert.doesNotThrow(() => ctrl.dispose());
  mockEnvTex.dispose();
});

test('TransientQuantumDetector separates 4 bands, latches 128-sample impulses, suppresses silence, and stays NaN-safe', () => {
  const sr = 48000;
  const detector = new TransientQuantumDetector(sr);

  // Sustained digital silence produces zero false peaks/flux
  const silence = new Float32Array(128);
  assert.equal(detector.processBlock(silence, silence), false);
  const silentSnap = detector.consume();
  assert.equal(silentSnap.active, false);
  assert.equal(silentSnap.quantumCount, 0);
  assert.equal(silentSnap.broadbandPeak, 0);
  assert.equal(silentSnap.broadbandFlux, 0);

  // 128-sample impulse capture
  const impulse = new Float32Array(128);
  impulse[17] = 0.92;
  assert.equal(detector.processBlock(impulse), true);
  const impSnap = detector.consume();
  assert.equal(impSnap.active, true);
  assert.equal(impSnap.quantumCount, 1);
  assert.ok(impSnap.broadbandPeak >= 0.9 && impSnap.broadbandPeak <= 1.0);
  assert.ok(impSnap.broadbandFlux > 0.05);
  // Consume resets cleanly
  const afterReset = detector.consume();
  assert.equal(afterReset.active, false);
  assert.equal(afterReset.broadbandPeak, 0);

  // Sub sine (60 Hz) excites sub > air
  detector.reset();
  const block = new Float32Array(128);
  for (let b = 0; b < 8; b++) {
    for (let i = 0; i < 128; i++) {
      const sampleIdx = b * 128 + i;
      block[i] = 0.85 * Math.sin((2 * Math.PI * 60 * sampleIdx) / sr);
    }
    detector.processBlock(block);
  }
  const subSnap = detector.consume();
  assert.ok(subSnap.bandPeaks[0] > 0.4, `expected strong sub peak, got ${subSnap.bandPeaks[0]}`);
  assert.ok(subSnap.bandPeaks[0] > subSnap.bandPeaks[3] * 10, `sub (${subSnap.bandPeaks[0]}) must dominate air (${subSnap.bandPeaks[3]})`);

  // High-frequency burst (10 kHz) excites air > sub
  detector.reset();
  for (let b = 0; b < 4; b++) {
    for (let i = 0; i < 128; i++) {
      const sampleIdx = b * 128 + i;
      block[i] = 0.85 * Math.sin((2 * Math.PI * 10000 * sampleIdx) / sr);
    }
    detector.processBlock(block);
  }
  const airSnap = detector.consume();
  assert.ok(airSnap.bandPeaks[3] > 0.4, `expected strong air peak, got ${airSnap.bandPeaks[3]}`);
  assert.ok(airSnap.bandPeaks[3] > airSnap.bandPeaks[0] * 10, `air (${airSnap.bandPeaks[3]}) must dominate sub (${airSnap.bandPeaks[0]})`);

  // NaN / Infinity safety
  const bad = new Float32Array(128);
  bad[0] = NaN;
  bad[1] = Infinity;
  bad[2] = -Infinity;
  bad[3] = 0.5;
  detector.processBlock(bad);
  const packed = new Float32Array(10);
  detector.consume(packed);
  for (let i = 0; i < 10; i++) {
    assert.ok(Number.isFinite(packed[i]) && packed[i] >= 0 && packed[i] <= 1);
  }
});

test('TransientWorkletLatch high-water latches, resets, and TRANSIENT_WORKLET_SRC runs cleanly', async () => {
  const latch = new TransientWorkletLatch();
  const p1 = new Float32Array([0.4, 0.2, 0.8, 0.1, 0.0, 0.0, 0.5, 0.0, 0.0, 0.0]);
  const p2 = new Float32Array([0.9, 0.6, 0.3, 0.2, 0.4, 0.95, 0.1, 0.15, 0.2, 0.7]);
  assert.equal(latch.ingest(p1), true);
  assert.equal(latch.ingest(p2), true);

  const s1 = latch.consumeFrame();
  assert.equal(s1.active, true);
  assert.equal(s1.quantumCount, 2);
  assert.ok(Math.abs(s1.broadbandPeak - 0.9) < 1e-6);
  assert.ok(Math.abs(s1.broadbandFlux - 0.6) < 1e-6);
  assert.ok(Math.abs(s1.bandPeaks[0] - 0.8) < 1e-6);
  assert.ok(Math.abs(s1.bandPeaks[3] - 0.95) < 1e-6);
  assert.ok(Math.abs(s1.bandFlux[0] - 0.5) < 1e-6);
  assert.ok(Math.abs(s1.bandFlux[3] - 0.7) < 1e-6);

  // Subsequent consumeFrame returns cleared zeroed snapshot
  const s2 = latch.consumeFrame();
  assert.equal(s2.active, false);
  assert.equal(s2.quantumCount, 0);
  assert.equal(s2.broadbandPeak, 0);
  assert.equal(s2.bandPeaks[0], 0);

  // Disabled latch rejects incoming packets
  latch.setEnabled(false);
  assert.equal(latch.ingest(p2), false);
  assert.equal(latch.consumeFrame().active, false);

  // Evaluate TRANSIENT_WORKLET_SRC against minimal mock AudioWorklet global scope
  let RegisteredCtor = null;
  let registeredName = null;
  const posted = [];
  class MockAudioWorkletProcessor {
    constructor() {
      this.port = {
        onmessage: null,
        postMessage: (msg) => posted.push(new Float32Array(msg)),
      };
    }
  }
  const fn = new Function(
    'AudioWorkletProcessor',
    'registerProcessor',
    'sampleRate',
    TRANSIENT_WORKLET_SRC
  );
  fn(MockAudioWorkletProcessor, (name, ctor) => {
    registeredName = name;
    RegisteredCtor = ctor;
  }, 48000);
  assert.equal(registeredName, 'sonora-transient-worklet');
  const proc = new RegisteredCtor();
  const inSilent = new Float32Array(128);
  const outBuf = new Float32Array(128);
  proc.process([[inSilent]], [[outBuf]]);
  assert.equal(posted.length, 0, 'silence must emit zero worklet messages');

  const inHit = new Float32Array(128);
  inHit[5] = 0.88;
  proc.process([[inHit]], [[outBuf]]);
  assert.equal(posted.length, 1, 'active impulse must emit packed 10-float packet');
  assert.equal(posted[0].length, 10);
  assert.ok(posted[0][0] >= 0.85);
  assert.ok(Math.abs(outBuf[5] - 0.88) < 1e-6, 'worklet must pass audio through transparently');

  // attachTransientWorklet returns null gracefully when AudioWorklet is unavailable
  assert.equal(await attachTransientWorklet(null, null, null), null);
  assert.equal(await attachTransientWorklet({}, null, null), null);
});

test('AudioBallisticsDriver merges live sub-frame transients while ignoring latch in deterministic mode', () => {
  const driver = new AudioBallisticsDriver();
  const latch = new TransientWorkletLatch();
  driver.attachTransientLatch(latch);
  driver.reset(0);

  // Baseline quiet frame
  const quietAudio = { bass: 0.0, mid: 0.0, high: 0.0, rmsLin: 0.0 };
  const sQuiet = driver.update(quietAudio, 1 / 60);
  assert.equal(sQuiet.fastTransient, 0);

  // Inter-frame 2.67ms impulse hitting sub + air bands
  latch.ingest(new Float32Array([0.85, 0.42, 0.90, 0.0, 0.0, 0.82, 0.55, 0.0, 0.0, 0.48]));
  const sHit = driver.update(quietAudio, 1 / 60);
  assert.ok(sHit.fastTransient > 0.7, `expected fastTransient surge, got ${sHit.fastTransient}`);
  assert.ok(sHit.transients64[0] > 0.5, 'sub zone [0..15] must reflect sub impulse');
  assert.ok(sHit.transients64[15] > 0.5, 'sub zone upper edge [15] must reflect sub impulse');
  assert.equal(sHit.transients64[20], 0, 'unexcited lowMid zone [16..31] should remain quiet');
  assert.ok(sHit.transients64[63] > 0.5, 'air zone [48..63] must reflect air impulse');

  // Deterministic frame strictly bypasses live latch (neither merges nor drains it)
  driver.reset(0);
  latch.ingest(new Float32Array([0.95, 0.7, 0.9, 0.9, 0.9, 0.9, 0.6, 0.6, 0.6, 0.6]));
  const sDet = driver.update({ ...quietAudio, deterministic: true }, 1 / 60);
  assert.equal(sDet.fastTransient, 0, 'deterministic frame must ignore live transient latch');
  assert.equal(sDet.transients64[0], 0, 'deterministic frame must ignore live band transients');

  // Latch should still hold the unconsumed packet for next live frame
  const sLiveAfter = driver.update(quietAudio, 1 / 60);
  assert.ok(sLiveAfter.fastTransient > 0.7, 'unconsumed latch packet fires on subsequent live frame');

  // reset() with null latch never throws
  driver.attachTransientLatch(null);
  assert.doesNotThrow(() => driver.reset(1.0));
  assert.doesNotThrow(() => driver.update(null, NaN));
});

test('evaluateVectorHighwayTransientResponse isolates low/mid/high sub-frame transients64 with zero NaN', () => {
  const steadyBands = new Float32Array(64).fill(0.32);
  const zeroTr = new Float32Array(64);
  const base = evaluateVectorHighwayTransientResponse({
    wx: 24,
    wz: -48,
    scrollZ: 0,
    sunY: 18,
    bands64: steadyBands,
    transients64: zeroTr,
  });

  // Low-band impulse (bins 0..11) surges chevrons and curb rails only
  const lowTrArr = new Float32Array(64);
  lowTrArr.fill(0.95, 0, 12);
  const lowRes = evaluateVectorHighwayTransientResponse({
    wx: 24,
    wz: -48,
    scrollZ: 0,
    sunY: 18,
    bands64: steadyBands,
    transients64: lowTrArr,
  });
  assert.ok(lowRes.lowTr > 0.9, `expected lowTr > 0.9, got ${lowRes.lowTr}`);
  assert.ok(lowRes.chevronLuminance - base.chevronLuminance > 1.5, 'low transient must surge chevronLuminance');
  assert.ok(lowRes.curbLuminance - base.curbLuminance > 1.0, 'low transient must surge curbLuminance');
  assert.equal(lowRes.ridgeHeight, base.ridgeHeight, 'low transient must not alter ridgeHeight');
  assert.equal(lowRes.sunScanlineMod, base.sunScanlineMod, 'low transient must not alter sunScanlineMod');

  // Mid-band impulses (bins 12..39) sculpt per-Z ridge elevation independently
  const midNearArr = new Float32Array(64);
  midNearArr.fill(1.0, 14, 19); // maps near wz = -10 (bin ~16)
  const nearBase = evaluateVectorHighwayTransientResponse({ wx: 24, wz: -10, scrollZ: 0, sunY: 18, bands64: steadyBands, transients64: zeroTr });
  const nearHit = evaluateVectorHighwayTransientResponse({ wx: 24, wz: -10, scrollZ: 0, sunY: 18, bands64: steadyBands, transients64: midNearArr });
  const farUntouched = evaluateVectorHighwayTransientResponse({ wx: 24, wz: -140, scrollZ: 0, sunY: 18, bands64: steadyBands, transients64: midNearArr });
  const farBase = evaluateVectorHighwayTransientResponse({ wx: 24, wz: -140, scrollZ: 0, sunY: 18, bands64: steadyBands, transients64: zeroTr });
  assert.ok(nearHit.ridgeHeight - nearBase.ridgeHeight > 3.5, `mid bins 14..18 must lift near Z ridge (delta=${nearHit.ridgeHeight - nearBase.ridgeHeight})`);
  assert.equal(farUntouched.ridgeHeight, farBase.ridgeHeight, 'mid bins 14..18 transient must leave far Z slice unchanged');
  const midFarArr = new Float32Array(64);
  midFarArr.fill(1.0, 32, 38); // maps far wz = -140 (bin ~35)
  const farHit = evaluateVectorHighwayTransientResponse({ wx: 24, wz: -140, scrollZ: 0, sunY: 18, bands64: steadyBands, transients64: midFarArr });
  const nearUntouched = evaluateVectorHighwayTransientResponse({ wx: 24, wz: -10, scrollZ: 0, sunY: 18, bands64: steadyBands, transients64: midFarArr });
  assert.ok(farHit.ridgeHeight - farBase.ridgeHeight > 3.5, `mid bins 32..38 must lift far Z ridge (delta=${farHit.ridgeHeight - farBase.ridgeHeight})`);
  assert.equal(nearUntouched.ridgeHeight, nearBase.ridgeHeight, 'mid bins 32..38 transient must leave near Z slice unchanged');
  assert.equal(nearHit.chevronLuminance, nearBase.chevronLuminance, 'mid transient must not alter chevronLuminance');
  assert.equal(nearHit.curbLuminance, nearBase.curbLuminance, 'mid transient must not alter curbLuminance');
  assert.equal(nearHit.sunScanlineMod, nearBase.sunScanlineMod, 'mid transient must not alter sunScanlineMod');

  // High-band impulse (bins 40..63) modulates solar disc scanlines only
  const highTrArr = new Float32Array(64);
  highTrArr.fill(0.85, 40, 64);
  const highRes = evaluateVectorHighwayTransientResponse({
    wx: 24,
    wz: -48,
    scrollZ: 0,
    sunY: 18,
    bands64: steadyBands,
    transients64: highTrArr,
  });
  assert.ok(highRes.highTr > 0.8, `expected highTr > 0.8, got ${highRes.highTr}`);
  assert.ok(highRes.sunScanlineMod - base.sunScanlineMod > 0.15, 'high transient must modulate sunScanlineMod');
  assert.ok(highRes.sunScanlineMod <= 1.35, 'sunScanlineMod must remain anti-whiteout clamped');
  assert.equal(highRes.ridgeHeight, base.ridgeHeight, 'high transient must not alter ridgeHeight');
  assert.equal(highRes.chevronLuminance, base.chevronLuminance, 'high transient must not alter chevronLuminance');
  assert.equal(highRes.curbLuminance, base.curbLuminance, 'high transient must not alter curbLuminance');

  // Finite / NaN resilience
  for (const res of [base, lowRes, nearHit, farUntouched, farHit, nearUntouched, highRes]) {
    for (const v of Object.values(res)) {
      assert.ok(Number.isFinite(v), `expected finite response metric, got ${v}`);
    }
  }
  const nanRes = evaluateVectorHighwayTransientResponse({
    wx: NaN,
    wz: Infinity,
    scrollZ: -Infinity,
    sunY: NaN,
    bands64: [NaN],
    transients64: [Infinity, NaN],
  });
  for (const v of Object.values(nanRes)) {
    assert.ok(Number.isFinite(v), `NaN-guarded metric must stay finite, got ${v}`);
  }
});

test('vector-highway dsp.texture updates .b bytes on pulsed transients64 while keeping .r steady', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 400);
  const ctrl = buildVectorHorizonHighwayScene(scene, {}, { aspect: 16 / 9 });

  const steadyBands = new Float32Array(64).fill(0.40);
  const zeroTr = new Float32Array(64);
  const pulsedTr = new Float32Array(64);
  pulsedTr.fill(0.95, 2, 10);   // low impulse
  pulsedTr.fill(0.80, 18, 28);  // mid impulse
  pulsedTr.fill(0.75, 44, 56);  // high impulse

  ctrl.update({
    ballistics: { simTime: 2.0, fastTransient: 0, punchGroove: 0, bands64: steadyBands, transients64: zeroTr },
    camera,
    aspect: 16 / 9,
    dt: 1 / 60,
  });

  // Extract dsp.texture from sky mesh uniform
  let tex = null;
  let dustVert = '';
  scene.traverse((obj) => {
    if (obj.material?.uniforms?.uAudioSpectrumTex?.value) {
      tex = obj.material.uniforms.uAudioSpectrumTex.value;
    }
    if (obj.isPoints && obj.material?.vertexShader) {
      dustVert = obj.material.vertexShader;
    }
  });
  assert.ok(tex && tex.image?.data, 'expected 64x1 dsp.texture on vector-highway');
  assert.equal(/uAudioSpectrumTex/.test(dustVert), true, 'dustMat.vertexShader must sample uAudioSpectrumTex');
  assert.equal(ctrl.getSceneMetrics().drawCalls, 4, 'vector-highway must keep exactly 4 draw calls');

  const rBefore = [];
  const bBefore = [];
  for (let i = 0; i < 64; i++) {
    rBefore.push(tex.image.data[i * 4]);
    bBefore.push(tex.image.data[i * 4 + 2]);
  }

  ctrl.update({
    ballistics: { simTime: 2.016, fastTransient: 0, punchGroove: 0, bands64: steadyBands, transients64: pulsedTr },
    camera,
    aspect: 16 / 9,
    dt: 1 / 60,
  });

  let bChanged = 0;
  for (let i = 0; i < 64; i++) {
    const rAfter = tex.image.data[i * 4];
    const bAfter = tex.image.data[i * 4 + 2];
    assert.equal(rAfter, rBefore[i], `bin ${i} .r byte must remain steady when bands64 is unchanged`);
    if (bAfter !== bBefore[i]) bChanged += 1;
  }
  assert.ok(bChanged >= 25, `expected pulsed .b bytes across low/mid/high bins, saw ${bChanged}`);
  assert.equal(tex.image.data[5 * 4 + 2], Math.round(0.95 * 255));
  assert.equal(tex.image.data[22 * 4 + 2], Math.round(0.80 * 255));
  assert.equal(tex.image.data[50 * 4 + 2], Math.round(0.75 * 255));

  ctrl.dispose();
});

test('stepLaserNodeSprings supports both scalar transient and per-band Float32Array transients64', () => {
  const n = 16;
  const posS = new Float32Array(n * 3);
  const velS = new Float32Array(n * 3);
  const tgtS = new Float32Array(n * 3);
  const posA = new Float32Array(n * 3);
  const velA = new Float32Array(n * 3);
  const tgtA = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    posS[i * 3 + 1] = tgtS[i * 3 + 1] = 4.5;
    posA[i * 3 + 1] = tgtA[i * 3 + 1] = 4.5;
  }

  // Scalar mode matches backward-compatible impulse on all nodes
  stepLaserNodeSprings(posS, velS, tgtS, 1 / 60, 0.9);
  assert.ok(Math.abs(velS[5 * 3 + 1]) > 0.05);
  assert.ok(Math.abs(velS[6 * 3 + 1]) > 0.05);

  // Per-node Float32Array kicks ONLY excited bin 5 while leaving bin 6 calm
  const perBand = new Float32Array(64);
  perBand[5] = 0.95;
  const stats = stepLaserNodeSprings(posA, velA, tgtA, 1 / 60, perBand);
  assert.equal(stats.count, n);
  assert.ok(Math.abs(velA[5 * 3 + 1]) > 0.05, 'excited node 5 must receive transient kick');
  assert.equal(velA[6 * 3 + 1], 0, 'unexcited node 6 must remain at rest');
});

test('ikeda-acoustic-pyro fuses wall and floor into 1 environment mesh (3 total draw calls)', () => {
  const scene = new THREE.Scene();
  const ctrl = buildIkedaAcousticPyroScene(scene, {}, { aspect: 16 / 9 });
  assert.equal(ctrl.getSceneMetrics().drawCalls, 3, 'ikeda-acoustic-pyro must report 3 draw calls');

  const meshes = [];
  let fusedEnv = null;
  scene.traverse((obj) => {
    if (obj.isMesh) {
      meshes.push(obj);
      if (obj.geometry?.attributes?.aIsFloor) fusedEnv = obj;
    }
  });
  assert.equal(meshes.length, 3, `expected 3 scene meshes in ikeda-acoustic-pyro, got ${meshes.length}`);
  assert.ok(fusedEnv, 'expected fused environment mesh with aIsFloor attribute');
  const attr = fusedEnv.geometry.attributes.aIsFloor.array;
  assert.equal(attr.length, 8, 'fused 2-quad environment should have 8 vertices');
  assert.ok(attr.includes(0.0) && attr.includes(1.0), 'aIsFloor must distinguish wall (0.0) and floor (1.0)');
  ctrl.dispose();
});

test('evaluateWellenwanneWaveField responds to transducer impulses and chromatic caustics with NaN/Inf resilience', () => {
  const calmBands = new Float32Array(64).fill(0.15);
  const zeroTr = new Float32Array(64);
  const burstTr = new Float32Array(64);
  burstTr.fill(0.95, 0, 8); // transducer 0 octave cluster

  const quiet = evaluateWellenwanneWaveField({
    x: 4.1, z: 0.0, simTime: 1.2, bands64: calmBands, transients64: zeroTr, punchGroove: 0.0,
  });
  const kick = evaluateWellenwanneWaveField({
    x: 4.1, z: 0.0, simTime: 1.2, bands64: calmBands, transients64: burstTr, punchGroove: 0.65,
  });
  const distant = evaluateWellenwanneWaveField({
    x: -4.1, z: 0.0, simTime: 1.2, bands64: calmBands, transients64: burstTr, punchGroove: 0.0,
  });

  assert.ok(kick.transducerKick > quiet.transducerKick + 0.05, 'burst transients64 must boost transducerKick');
  assert.ok(Math.abs(kick.height) !== Math.abs(quiet.height) || Math.abs(kick.laplacian - quiet.laplacian) > 0.05, 'impulse must perturb wave field');
  assert.ok(kick.causticR >= 0 && kick.causticG >= 0 && kick.causticB >= 0);
  assert.ok(kick.causticR <= 6.0 && kick.causticG <= 6.0 && kick.causticB <= 6.0);
  assert.ok(Math.abs(kick.height - distant.height) >= 0 && Number.isFinite(distant.laplacian));

  const nanRes = evaluateWellenwanneWaveField({
    x: NaN, z: Infinity, simTime: -Infinity, bands64: [NaN], transients64: [Infinity], punchGroove: NaN,
  });
  for (const v of Object.values(nanRes)) {
    assert.ok(Number.isFinite(v), `expected finite Wellenwanne output, got ${v}`);
  }
});

test('computeInverseDwellIntensity is monotonically inverse with velocity, clamped, and NaN-safe', () => {
  const slow = computeInverseDwellIntensity(0.002, 0.045);
  const mid = computeInverseDwellIntensity(0.03, 0.045);
  const fast = computeInverseDwellIntensity(0.25, 0.045);

  assert.ok(slow > mid && mid > fast, `expected slow (${slow}) > mid (${mid}) > fast (${fast})`);
  assert.ok(slow <= 6.2 && fast >= 0.08, 'dwell intensity must clamp within [0.08, 6.2]');
  assert.ok(Number.isFinite(computeInverseDwellIntensity(NaN, NaN)));
  assert.ok(Number.isFinite(computeInverseDwellIntensity(-5, -1)));
  assert.equal(computeInverseDwellIntensity(0, 0.045), 6.2);
});

test('synthesizeXyVectorTrajectory outputs bounded closed phase-space traces and responds to stereo/bursts', () => {
  const pointCount = 128;
  const silent = synthesizeXyVectorTrajectory({ pointCount, simTime: 2.0 });
  assert.equal(silent.length, pointCount * 4);

  const bands = new Float32Array(64).fill(0.5);
  const tr = new Float32Array(64).fill(0.9);
  const excited = synthesizeXyVectorTrajectory({ pointCount, simTime: 2.0, bands64: bands, transients64: tr });

  const timeL = new Float32Array(128);
  const timeR = new Float32Array(128);
  for (let i = 0; i < 128; i++) {
    timeL[i] = Math.sin((i / 128) * Math.PI * 2 * 3) * 0.85;
    timeR[i] = Math.cos((i / 128) * Math.PI * 2 * 4) * 0.85;
  }
  const stereo = synthesizeXyVectorTrajectory({ timeL, timeR, pointCount, simTime: 2.0 });

  let diffExcited = 0;
  let diffStereo = 0;
  for (let i = 0; i < pointCount; i++) {
    const o = i * 4;
    for (let k = 0; k < 4; k++) {
      assert.ok(Number.isFinite(silent[o + k]) && Number.isFinite(excited[o + k]) && Number.isFinite(stereo[o + k]));
    }
    assert.ok(silent[o + 3] >= 0.08 && silent[o + 3] <= 6.2);
    diffExcited += Math.abs(excited[o] - silent[o]) + Math.abs(excited[o + 1] - silent[o + 1]);
    diffStereo += Math.abs(stereo[o] - silent[o]) + Math.abs(stereo[o + 1] - silent[o + 1]);
  }
  assert.ok(diffExcited > 1.0, 'spectral/transient bursts must modulate trajectory');
  assert.ok(diffStereo > 5.0, 'stereo XY input must shift trajectory into live phase space');

  const nanTrace = synthesizeXyVectorTrajectory({
    timeL: [NaN, Infinity, -Infinity, NaN, 0, 0, 0, 0],
    timeR: [Infinity, NaN, 0, 0, 0, 0, 0, 0],
    bands64: [NaN],
    transients64: [Infinity],
    simTime: NaN,
    pointCount: 32,
  });
  for (let i = 0; i < nanTrace.length; i++) {
    assert.ok(Number.isFinite(nanTrace[i]), `nanTrace[${i}] must stay finite`);
  }
});

test('evaluateFerroPhyllotaxisSpire enforces punchGroove height lift, local stratum transient isolation, and NaN safety', () => {
  const bands = new Float32Array(64).fill(0.25);
  const zeroTr = new Float32Array(64);
  const localTr = new Float32Array(64);
  localTr[16] = 1.0; // maps to v ~ 16 / 63 = 0.254

  const baseLow = evaluateFerroPhyllotaxisSpire({
    u: 0.12, v: 16 / 63, poleSign: 1, simTime: 1.0, punchGroove: 0.0, bands64: bands, transients64: zeroTr,
  });
  const lifted = evaluateFerroPhyllotaxisSpire({
    u: 0.12, v: 16 / 63, poleSign: 1, simTime: 1.0, punchGroove: 0.9, bands64: bands, transients64: zeroTr,
  });
  const burstLocal = evaluateFerroPhyllotaxisSpire({
    u: 0.12, v: 16 / 63, poleSign: 1, simTime: 1.0, punchGroove: 0.0, bands64: bands, transients64: localTr,
  });
  const farBase = evaluateFerroPhyllotaxisSpire({
    u: 0.12, v: 54 / 63, poleSign: 1, simTime: 1.0, punchGroove: 0.0, bands64: bands, transients64: zeroTr,
  });
  const farWithLocalTr = evaluateFerroPhyllotaxisSpire({
    u: 0.12, v: 54 / 63, poleSign: 1, simTime: 1.0, punchGroove: 0.0, bands64: bands, transients64: localTr,
  });

  assert.equal(baseLow.strataBand, 16);
  assert.ok(lifted.y > baseLow.y + 0.4, 'punchGroove must lift tower height y');
  assert.ok(burstLocal.thornEruption > baseLow.thornEruption + 0.1, 'local stratum transient must erupt thornEruption');
  assert.ok(burstLocal.radius > baseLow.radius + 0.05, 'local stratum transient must expand radius');
  assert.equal(farWithLocalTr.thornEruption, farBase.thornEruption, 'distant stratum must see zero bleed from strataBand 16');
  assert.equal(farWithLocalTr.radius, farBase.radius, 'distant stratum radius must remain unchanged');

  const nanSpire = evaluateFerroPhyllotaxisSpire({
    u: NaN, v: Infinity, poleSign: NaN, simTime: -Infinity, punchGroove: NaN, fastTransient: Infinity,
    bands64: [NaN], transients64: [Infinity],
  });
  for (const v of Object.values(nanSpire)) {
    assert.ok(Number.isFinite(v), `expected finite Ferro spire output, got ${v}`);
  }
});

test('evaluateSynchromyOpticalColumn scales pitch monotonically, enforces Nyquist AA pre-fold, and responds to transients', () => {
  const lowCol = evaluateSynchromyOpticalColumn({ colIndex: 0, vCoord: 0.25, pixelDerivV: 0.002, bandVal: 0.5, transientVal: 0.0 });
  const midCol = evaluateSynchromyOpticalColumn({ colIndex: 32, vCoord: 0.25, pixelDerivV: 0.002, bandVal: 0.5, transientVal: 0.0 });
  const highCol = evaluateSynchromyOpticalColumn({ colIndex: 63, vCoord: 0.25, pixelDerivV: 0.002, bandVal: 0.5, transientVal: 0.0 });
  assert.ok(lowCol.pitchFreq < midCol.pitchFreq && midCol.pitchFreq < highCol.pitchFreq, 'pitchFreq must increase monotonically from col 0 to col 63');

  const sharp = evaluateSynchromyOpticalColumn({ colIndex: 63, vCoord: 0.25, pixelDerivV: 0.0005, bandVal: 0.5 });
  const aliased = evaluateSynchromyOpticalColumn({ colIndex: 63, vCoord: 0.25, pixelDerivV: 0.01, bandVal: 0.5 });
  assert.ok(sharp.nyquistAtten > 0.99, `sub-Nyquist derivative should stay unattenuated, got ${sharp.nyquistAtten}`);
  assert.equal(aliased.nyquistAtten, 0, 'above-Nyquist cyclesPerPixel must attenuate AC oscillation to zero');
  assert.ok(Math.abs(aliased.striationPattern - 0.5) < 1e-6, 'Nyquist attenuation must settle cleanly at DC film density 0.5');

  const burstCol = evaluateSynchromyOpticalColumn({ colIndex: 12, vCoord: 0.25, pixelDerivV: 0.002, bandVal: 0.4, transientVal: 0.95 });
  const calmCol = evaluateSynchromyOpticalColumn({ colIndex: 12, vCoord: 0.25, pixelDerivV: 0.002, bandVal: 0.4, transientVal: 0.0 });
  assert.ok(burstCol.luminance > calmCol.luminance + 0.5, 'transient burst must brighten Synchromy column luminance');

  const nanCol = evaluateSynchromyOpticalColumn({
    colIndex: NaN, vCoord: Infinity, pixelDerivV: -Infinity, bandVal: NaN, peakVal: Infinity, transientVal: NaN, punchGroove: NaN, simTime: NaN,
  });
  for (const v of Object.values(nanCol)) {
    assert.ok(Number.isFinite(v), `expected finite Synchromy output, got ${v}`);
  }
});

test('soundart-a and soundart-b GLSL3 shaders pass NaN/Inf, smoothstep, and safePow structural invariants', () => {
  const stripComments = (code) => code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

  for (const [label, rawSrc] of [
    ['cinema-scenes-soundart-a.js', soundArtASource],
    ['cinema-scenes-soundart-b.js', soundArtBSource],
  ]) {
    const src = stripComments(rawSrc);
    assert.equal(/gl_FragColor/.test(src), false, `${label}: must not use gl_FragColor in GLSL3`);
    assert.equal(/texture2D\s*\(/.test(src), false, `${label}: must not use texture2D() in GLSL3`);
    assert.equal(/\bfwidth\s*\(/.test(src), false, `${label}: must not call bare fwidth()`);
    assert.equal(/safePow\([^,]+,\s*2\.0\)/.test(src), false, `${label}: must not call safePow(..., 2.0) on signed values`);
    assert.equal(/CrtBeamEngine|crt-beam-engine/.test(src), false, `${label}: must not include corner CRT props`);

    const numericSmooth = src.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g);
    let checked = 0;
    for (const match of numericSmooth) {
      const e0 = Number(match[1]);
      const e1 = Number(match[2]);
      checked += 1;
      assert.ok(e0 < e1, `${label}: inverted smoothstep(${e0}, ${e1}, ...) found`);
    }
    assert.ok(checked >= 10, `${label}: expected multiple literal smoothstep calls audited, saw ${checked}`);
  }
});

test('all 4 sound-art kinetic flagship builders keep <= 6 draw calls, update uAudioSpectrumTex .b, stay finite 4:3..32:9, and dispose cleanly', () => {
  const builders = [
    ['wellenwanne-caustics', buildWellenwanneCausticsScene],
    ['xy-vector-oscilloscope', buildXyVectorOscilloscopeScene],
    ['protrude-flow-ferro', buildProtrudeFlowFerroScene],
    ['synchromy-light-organ', buildSynchromyLightOrganScene],
  ];

  const mockEnvTex = new THREE.Texture();
  const mockLibrary = { envRT: { texture: mockEnvTex } };
  const steadyBands = new Float32Array(64).fill(0.42);
  const zeroTr = new Float32Array(64);
  const pulsedTr = new Float32Array(64);
  pulsedTr.fill(0.92, 4, 12);
  pulsedTr.fill(0.84, 24, 34);
  pulsedTr.fill(0.76, 48, 58);

  for (const [expectedId, buildFn] of builders) {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 300);
    const ctrl = buildFn(scene, mockLibrary, { isSoftwareGl: false, hdrFloatSupported: true, aspect: 16 / 9 });

    assert.equal(ctrl.id, expectedId);
    assert.ok(ctrl.scaleTier && ctrl.scaleTier.id);
    assert.ok(ctrl.bloom && typeof ctrl.bloom.strength === 'number');
    assert.ok(typeof ctrl.exposure === 'number');
    assert.ok(typeof ctrl.vFovDeg === 'number');
    assert.ok(ctrl.cameraConfig && typeof ctrl.cameraConfig.baseDist === 'number');

    const metrics = ctrl.getSceneMetrics();
    assert.ok(metrics.drawCalls <= 6, `${expectedId} drawCalls ${metrics.drawCalls} must be <= 6`);
    assert.equal(metrics.cornerCrtProp, false, `${expectedId} must not include corner CRT prop`);

    // Initial calm update
    ctrl.update({
      ballistics: { simTime: 2.0, fastTransient: 0, punchGroove: 0, bands64: steadyBands, transients64: zeroTr },
      camera,
      aspect: 16 / 9,
      dt: 1 / 60,
      audioData: {},
      stageRig: 0,
    });

    // Verify uAudioSpectrumTex exists and updates .b bytes on pulsed transients64
    let tex = null;
    scene.traverse((obj) => {
      if (!tex && obj.material?.uniforms?.uAudioSpectrumTex?.value?.image?.data) {
        tex = obj.material.uniforms.uAudioSpectrumTex.value;
      }
    });
    assert.ok(tex && tex.image?.data, `${expectedId} must expose uAudioSpectrumTex DataTexture`);

    const rBefore = [];
    const bBefore = [];
    for (let i = 0; i < 64; i++) {
      rBefore.push(tex.image.data[i * 4]);
      bBefore.push(tex.image.data[i * 4 + 2]);
    }

    ctrl.update({
      ballistics: { simTime: 2.016, fastTransient: 0, punchGroove: 0, bands64: steadyBands, transients64: pulsedTr },
      camera,
      aspect: 16 / 9,
      dt: 1 / 60,
      audioData: {},
      stageRig: 0,
    });

    let bChanged = 0;
    for (let i = 0; i < 64; i++) {
      assert.equal(tex.image.data[i * 4], rBefore[i], `${expectedId} bin ${i} .r byte must stay steady`);
      if (tex.image.data[i * 4 + 2] !== bBefore[i]) bChanged += 1;
    }
    assert.ok(bChanged >= 24, `${expectedId} expected pulsed .b updates across low/mid/high bins, saw ${bChanged}`);
    assert.equal(tex.image.data[8 * 4 + 2], Math.round(0.92 * 255));
    assert.equal(tex.image.data[28 * 4 + 2], Math.round(0.84 * 255));
    assert.equal(tex.image.data[52 * 4 + 2], Math.round(0.76 * 255));

    // Aspect sweep (4:3 .. 32:9 @ 5K) across all 4 stage rigs
    for (const aspect of [4 / 3, 16 / 9, 21 / 9, 5120 / 1440]) {
      for (const stageRig of [0, 1, 2, 3]) {
        const out = ctrl.update({
          ballistics: {
            time: 2.4 + stageRig * 0.2,
            simTime: 2.4 + stageRig * 0.2,
            energy: 0.65,
            bass: 0.72,
            mid: 0.48,
            high: 0.35,
            fastTransient: 0.64,
            punchGroove: 0.70,
            macroEnvelope: 0.52,
            bands64: steadyBands,
            transients64: pulsedTr,
          },
          camera,
          yaw: 0.08,
          pitch: 0.04,
          aspect,
          pixelRatio: 2,
          dt: 1 / 60,
          audioData: {},
          stageRig,
        });
        assert.ok(Number.isFinite(camera.position.x) && Number.isFinite(camera.position.y) && Number.isFinite(camera.position.z));
        assert.ok(out && Number.isFinite(out.anamorphic));
      }
    }

    // Graceful no-ops & idempotent dispose
    ctrl.warmup(null, 12, {}, {});
    ctrl.preRender(null, camera, {});
    assert.doesNotThrow(() => ctrl.getFluidDebugTexture());
    ctrl.dispose();
    assert.doesNotThrow(() => ctrl.dispose());
  }

  mockEnvTex.dispose();
});


