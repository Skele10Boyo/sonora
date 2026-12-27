// Sonora Phase 4 Wave 5 — Permanent Chaos Audio Fuzzer & 7-Invariant Stress Suite
// Exercises hostile audio vectors against TransientQuantumDetector, TransientWorkletLatch,
// AudioBallisticsDriver, Unified EQ overlay, all 11 active cinema3d builders,
// SonoraWebGLEngine (including _lastSoftMode & uniform NaN guards), and all 14 active 2D decks.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import * as THREE from 'three';

import { PRESETS, WORLD_3D_PRESETS } from '../app/renderer/presets.js';
import {
  SCALE_TIERS,
  BALLISTICS_MODES,
  AudioBallisticsDriver,
  extractTriggeredScopeFrame,
} from '../app/renderer/audio-ballistics.js';
import { TransientQuantumDetector, TransientWorkletLatch } from '../app/renderer/transient-worklet.js';
import {
  EQ_BIN_COUNT,
  extractLogSpectrumBins,
  applyBallisticEqDamping,
  sampleCatmullRomCurve,
  renderUnifiedEqOverlay,
} from '../app/renderer/eq-engine.js';
import { buildCinemaScene, CINEMA_SCENE_MODES } from '../app/renderer/cinema-scenes.js';
import { SonoraWebGLEngine } from '../app/renderer/webgl-engine.js';
import { SonyDeckRenderer } from '../app/renderer/sony-decks.js';
import { CarAudioDeckRenderer } from '../app/renderer/car-audio-decks.js';
import { MasteringEqSuite } from '../app/renderer/mastering-eq-suite.js';
import { LabSpectrometerSuite } from '../app/renderer/lab-spectrometer-suite.js';
import { HeritageDspDecks } from '../app/renderer/heritage-dsp-decks.js';
import { LabR128Suite } from '../app/renderer/lab-r128-suite.js';
import {
  tileableFbm2D,
  tileableVoronoi2D,
  evalVolcanoTerrain,
  evalBlackbodyHDR,
} from '../app/renderer/cinema-math.js';
import {
  MONORAIL_SPEC,
  computeMonorailTrainKinematics,
} from '../app/renderer/cinema-metro-monorail.js';
import {
  ORBITAL_CUPOLA_SPEC,
  computeOrbitalAudioDrive,
} from '../app/renderer/cinema-orbital-observatory.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const ALL_PRESETS = [...PRESETS, ...WORLD_3D_PRESETS];

function stripJsComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\n]*/gm, '$1');
}

function buildHostileAudioVectors() {
  const N = 512;
  const T = 1024;

  const mk = (name, fnFreq, fnSpec, fnTime, scalars) => {
    const freqMain = new Uint8Array(N);
    const specSmooth = new Float32Array(N);
    const timeL = new Float32Array(T);
    const timeR = new Float32Array(T);
    for (let i = 0; i < N; i++) {
      freqMain[i] = fnFreq(i);
      specSmooth[i] = fnSpec(i);
    }
    for (let i = 0; i < T; i++) {
      const [l, r] = fnTime(i);
      timeL[i] = l;
      timeR[i] = r;
    }
    return {
      name,
      freqMain,
      specSmooth,
      timeL,
      timeR,
      bass: scalars.bass,
      mid: scalars.mid,
      high: scalars.high,
      rmsLin: scalars.rmsLin,
      energy: scalars.energy,
      rawSub: scalars.bass,
      rawMid: scalars.mid,
      rawHigh: scalars.high,
      peak: scalars.peak,
      isSilent: scalars.isSilent,
      workletBlockL: timeL.subarray(0, 128),
      workletBlockR: timeR.subarray(0, 128),
    };
  };

  return [
    mk(
      'silence-all-zeros',
      () => 0,
      () => 0,
      () => [0, 0],
      { bass: 0, mid: 0, high: 0, rmsLin: 0, energy: 0, peak: 0, isSilent: true },
    ),
    mk(
      'corrupt-nan-inf',
      (i) => (i % 3 === 0 ? 255 : 0),
      (i) => (i % 3 === 0 ? Number.NaN : i % 3 === 1 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY),
      (i) => (i % 2 === 0 ? [Number.NaN, Number.POSITIVE_INFINITY] : [Number.NEGATIVE_INFINITY, Number.NaN]),
      { bass: Number.NaN, mid: Number.POSITIVE_INFINITY, high: Number.NEGATIVE_INFINITY, rmsLin: Number.NaN, energy: Number.POSITIVE_INFINITY, peak: Number.NaN, isSilent: false },
    ),
    mk(
      'full-scale-square-clip',
      () => 255,
      () => 1.0,
      (i) => (i % 64 < 32 ? [1.0, -1.0] : [-1.0, 1.0]),
      { bass: 1.0, mid: 1.0, high: 1.0, rmsLin: 1.0, energy: 1.0, peak: 1.0, isSilent: false },
    ),
    mk(
      'dc-offset',
      (i) => (i < 6 ? 255 : 0),
      (i) => (i < 6 ? 1.0 : 0.0),
      () => [1.0, -1.0],
      { bass: 0.95, mid: 0.0, high: 0.0, rmsLin: 1.0, energy: 1.0, peak: 1.0, isSilent: false },
    ),
    mk(
      'nyquist-alternating',
      (i) => (i % 2 === 0 ? 0 : 255),
      (i) => (i % 2 === 0 ? 0.0 : 1.0),
      (i) => (i % 2 === 0 ? [-1.0, 1.0] : [1.0, -1.0]),
      { bass: 0.0, mid: 0.5, high: 1.0, rmsLin: 0.9, energy: 1.0, peak: 1.0, isSilent: false },
    ),
    mk(
      'rapid-impulse-storm',
      (i) => (i % 8 === 0 ? 255 : 18),
      (i) => (i % 8 === 0 ? 1.0 : 0.07),
      (i) => (i % 16 === 0 ? [1.0, 1.0] : [0.0, 0.0]),
      { bass: 1.0, mid: 0.85, high: 1.0, rmsLin: 0.65, energy: 1.0, peak: 1.0, isSilent: false },
    ),
  ];
}

function assertAllFiniteNumbers(obj, label, seen = new Set()) {
  if (obj == null || seen.has(obj)) return;
  if (typeof obj === 'number') {
    assert.ok(Number.isFinite(obj), `${label} produced non-finite value: ${obj}`);
    return;
  }
  if (obj instanceof Float32Array || obj instanceof Float64Array) {
    for (let i = 0; i < obj.length; i++) {
      assert.ok(Number.isFinite(obj[i]), `${label}[${i}] non-finite: ${obj[i]}`);
    }
    return;
  }
  if (typeof obj !== 'object') return;
  seen.add(obj);
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'number' || v instanceof Float32Array || v instanceof Float64Array) {
      assertAllFiniteNumbers(v, `${label}.${k}`, seen);
    }
  }
}

function createMockCanvasAndCtx(badDrawArgs) {
  const mkGrad = () => ({
    addColorStop(offset) {
      if (!Number.isFinite(offset)) badDrawArgs.push(`addColorStop(${offset})`);
    },
  });
  const checkNums = (fn, vals) => {
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i];
      if (typeof v === 'number' && !Number.isFinite(v)) {
        badDrawArgs.push(`${fn}[${i}]=${v}`);
      }
    }
  };
  const makeImageData = (w, h) => {
    const sw = Math.max(1, Math.floor(w) || 1);
    const sh = Math.max(1, Math.floor(h) || 1);
    return { width: sw, height: sh, data: new Uint8ClampedArray(sw * sh * 4) };
  };
  const makeCtx = () => {
    let tf = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    const stack = [];
    return {
      canvas: null,
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      miterLimit: 10,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowBlur: 0,
      shadowColor: 'transparent',
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      font: '12px sans-serif',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      filter: 'none',
      save() { stack.push({ ...tf }); },
      restore() { if (stack.length) tf = stack.pop(); },
      setTransform(a = 1, b = 0, c = 0, d = 1, e = 0, f = 0) {
        if (typeof a === 'object' && a !== null) {
          tf = { a: a.a ?? 1, b: a.b ?? 0, c: a.c ?? 0, d: a.d ?? 1, e: a.e ?? 0, f: a.f ?? 0 };
        } else {
          checkNums('setTransform', [a, b, c, d, e, f]);
          tf = { a, b, c, d, e, f };
        }
      },
      getTransform() { return { ...tf }; },
      resetTransform() { tf = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; },
      scale(x, y) { checkNums('scale', [x, y]); tf.a *= x; tf.d *= y; },
      translate(x, y) { checkNums('translate', [x, y]); tf.e += x; tf.f += y; },
      rotate(r) { checkNums('rotate', [r]); },
      transform(...args) { checkNums('transform', args); },
      beginPath() {},
      closePath() {},
      clip() {},
      fill() {},
      stroke() {},
      setLineDash() {},
      getLineDash() { return []; },
      moveTo(x, y) { checkNums('moveTo', [x, y]); },
      lineTo(x, y) { checkNums('lineTo', [x, y]); },
      rect(x, y, w, h) { checkNums('rect', [x, y, w, h]); },
      roundRect(x, y, w, h) { checkNums('roundRect', [x, y, w, h]); },
      fillRect(x, y, w, h) { checkNums('fillRect', [x, y, w, h]); },
      strokeRect(x, y, w, h) { checkNums('strokeRect', [x, y, w, h]); },
      clearRect(x, y, w, h) { checkNums('clearRect', [x, y, w, h]); },
      arc(x, y, r, a0, a1) { checkNums('arc', [x, y, r, a0, a1]); },
      arcTo(...args) { checkNums('arcTo', args); },
      ellipse(x, y, rx, ry, rot, a0, a1) { checkNums('ellipse', [x, y, rx, ry, rot, a0, a1]); },
      quadraticCurveTo(cx, cy, x, y) { checkNums('quadraticCurveTo', [cx, cy, x, y]); },
      bezierCurveTo(c1x, c1y, c2x, c2y, x, y) { checkNums('bezierCurveTo', [c1x, c1y, c2x, c2y, x, y]); },
      fillText(_t, x, y) { checkNums('fillText', [x, y]); },
      strokeText(_t, x, y) { checkNums('strokeText', [x, y]); },
      measureText(txt) { return { width: String(txt ?? '').length * 7 }; },
      drawImage(_src, ...args) { checkNums('drawImage', args); },
      createLinearGradient(x0, y0, x1, y1) { checkNums('createLinearGradient', [x0, y0, x1, y1]); return mkGrad(); },
      createRadialGradient(x0, y0, r0, x1, y1, r1) { checkNums('createRadialGradient', [x0, y0, r0, x1, y1, r1]); return mkGrad(); },
      createConicGradient(a, x, y) { checkNums('createConicGradient', [a, x, y]); return mkGrad(); },
      createPattern() { return {}; },
      createImageData: makeImageData,
      getImageData: (_x, _y, w, h) => makeImageData(w, h),
      putImageData(_img, x, y) { checkNums('putImageData', [x, y]); },
    };
  };
  const makeCanvas = (w = 1920, h = 1080) => {
    const ctx = makeCtx();
    const canvas = {
      width: w,
      height: h,
      style: {},
      getContext(kind) { return kind === '2d' ? ctx : null; },
      getBoundingClientRect() { return { width: w, height: h, left: 0, top: 0 }; },
    };
    ctx.canvas = canvas;
    return canvas;
  };
  return { makeCanvas, makeCtx };
}

function createMockCinemaLibrary() {
  const mkTex = (w = 4, h = 4) => {
    const t = new THREE.DataTexture(new Uint8Array(w * h * 4), w, h, THREE.RGBAFormat);
    t.needsUpdate = true;
    return t;
  };
  const mkPbrSet = () => ({ map: mkTex(), normalMap: mkTex(), roughnessMap: mkTex() });
  const n3d = new THREE.Data3DTexture(new Uint8Array(8 * 8 * 8 * 4), 8, 8, 8);
  n3d.needsUpdate = true;
  return {
    envRT: { texture: mkTex(4, 4) },
    cyberFacade: mkPbrSet(),
    basalt: mkPbrSet(),
    brushedMetal: mkPbrSet(),
    brutalistConcrete: mkPbrSet(),
    noise3D: n3d,
    blueNoise: mkTex(8, 8),
    noiseLut: mkTex(8, 8),
  };
}

function createMockWebGL2ForUniformAudit() {
  const nonFiniteUniforms = [];
  const extTimer = { TIME_ELAPSED_EXT: 0x88bf, GPU_DISJOINT_EXT: 0x8fbb };
  const extDeriv = {};
  let locId = 1;
  const locNames = new Map();
  const trackNums = (fn, loc, vals) => {
    const name = locNames.get(loc) || String(loc);
    for (let i = 0; i < vals.length; i++) {
      if (typeof vals[i] === 'number' && !Number.isFinite(vals[i])) {
        nonFiniteUniforms.push(`${fn}(${name})[${i}]=${vals[i]}`);
      }
    }
  };
  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    TEXTURE_2D: 0x0de1,
    TEXTURE0: 0x84c0,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    LINEAR: 0x2601,
    CLAMP_TO_EDGE: 0x812f,
    TRIANGLE_STRIP: 0x0005,
    VERSION: 0x1f02,
    RENDERER: 0x1f01,
    QUERY_RESULT_AVAILABLE: 0x8867,
    QUERY_RESULT: 0x8866,
    isContextLost: () => false,
    getParameter: (p) => {
      if (p === 0x1f02) return 'WebGL 2.0 (Mock Stress)';
      if (p === 0x1f01 || p === 0x9246) return 'Google SwiftShader';
      if (p === extTimer.GPU_DISJOINT_EXT) return false;
      return null;
    },
    getExtension: (name) => {
      if (name === 'EXT_disjoint_timer_query_webgl2') return extTimer;
      if (name === 'OES_standard_derivatives') return extDeriv;
      if (name === 'WEBGL_debug_renderer_info') return { UNMASKED_RENDERER_WEBGL: 0x9246 };
      return null;
    },
    getShaderPrecisionFormat: () => ({ rangeMin: 127, rangeMax: 127, precision: 23 }),
    createShader: () => ({}),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    deleteShader() {},
    createProgram: () => ({}),
    attachShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    deleteProgram() {},
    useProgram() {},
    getAttribLocation: () => 0,
    getUniformLocation: (_prog, name) => {
      const id = locId++;
      locNames.set(id, name);
      return id;
    },
    createBuffer: () => ({}),
    bindBuffer() {},
    bufferData() {},
    deleteBuffer() {},
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    createTexture: () => ({}),
    activeTexture() {},
    bindTexture() {},
    texParameteri() {},
    texImage2D() {},
    texSubImage2D() {},
    deleteTexture() {},
    viewport() {},
    drawArrays() {},
    createQuery: () => ({}),
    beginQuery() {},
    endQuery() {},
    getQueryParameter: (_q, p) => (p === 0x8867 ? false : 0),
    deleteQuery() {},
    uniform1i() {},
    uniform1f: (loc, a) => trackNums('uniform1f', loc, [a]),
    uniform2f: (loc, a, b) => trackNums('uniform2f', loc, [a, b]),
    uniform3f: (loc, a, b, c) => trackNums('uniform3f', loc, [a, b, c]),
    uniform4f: (loc, a, b, c, d) => trackNums('uniform4f', loc, [a, b, c, d]),
  };
  return { gl, nonFiniteUniforms };
}

test('Chaos Fuzzer: TransientQuantumDetector, AudioBallisticsDriver, and Unified EQ survive hostile audio with zero NaNs', () => {
  const vectors = buildHostileAudioVectors();
  const det = new TransientQuantumDetector(48000);
  const latch = new TransientWorkletLatch();
  const packet = new Float32Array(10);

  for (const vec of vectors) {
    // 2.67ms rapid quantum burst loop (8 quanta = ~21ms)
    for (let q = 0; q < 8; q++) {
      det.processBlock(vec.workletBlockL, vec.workletBlockR);
      if (det.consume(packet)) {
        for (let i = 0; i < packet.length; i++) {
          assert.ok(Number.isFinite(packet[i]), `TransientQuantumDetector(${vec.name}) packet[${i}] non-finite: ${packet[i]}`);
        }
        latch.ingest(packet);
      }
    }
  }
  assert.ok(Number.isFinite(det.broadbandPeak) && Number.isFinite(det.broadbandFlux));
  assertAllFiniteNumbers(det.bandPeaks, 'det.bandPeaks');
  assertAllFiniteNumbers(det.bandFlux, 'det.bandFlux');

  const scopeL = new Float32Array(1024);
  const scopeR = new Float32Array(1024);
  const holdoff = { lastTriggerIdx: 0, triggered: false };
  const scopeInfo = { triggered: false, isMono: false, effectiveIdle: 0, signalRms: 0 };
  const eqRaw = new Float32Array(EQ_BIN_COUNT);
  const eqSmooth = new Float32Array(EQ_BIN_COUNT);
  const eqState = new Float32Array(EQ_BIN_COUNT);
  const eqXs = new Float32Array(EQ_BIN_COUNT);
  for (let i = 0; i < EQ_BIN_COUNT; i++) eqXs[i] = (i / (EQ_BIN_COUNT - 1)) * 1280;
  const splineOut = { xs: new Float32Array((EQ_BIN_COUNT - 1) * 4 + 1), ys: new Float32Array((EQ_BIN_COUNT - 1) * 4 + 1) };
  const badDrawArgs = [];
  const { makeCtx } = createMockCanvasAndCtx(badDrawArgs);
  const mockCtx = makeCtx();
  const eqModes = ['silk', 'trace', 'horizon', 'mirror', 'bars', 'multiband'];

  for (const tier of Object.values(SCALE_TIERS)) {
    const driver = new AudioBallisticsDriver(tier);
    driver.attachTransientLatch(latch);
    for (const modeKey of Object.keys(BALLISTICS_MODES)) {
      if (typeof driver.setMode === 'function') driver.setMode(modeKey);
      for (const vec of vectors) {
        const st = driver.update(vec, 1 / 60);
        assertAllFiniteNumbers(st, `ballistics(${tier.id},${modeKey},${vec.name})`);
        const detSt = driver.update({ ...vec, deterministic: true }, 1 / 60);
        assertAllFiniteNumbers(detSt, `ballisticsDet(${tier.id},${modeKey},${vec.name})`);
        extractTriggeredScopeFrame(vec, scopeL, scopeR, 2.5, 0, holdoff, scopeInfo);
        assertAllFiniteNumbers(scopeL, `scopeL(${vec.name})`);
        assertAllFiniteNumbers(scopeR, `scopeR(${vec.name})`);
        const smoothed = extractLogSpectrumBins(vec, eqRaw, eqSmooth);
        assertAllFiniteNumbers(smoothed, `eqSmooth(${vec.name})`);
        applyBallisticEqDamping(smoothed, eqState, 1 / 60, { deterministic: false });
        assertAllFiniteNumbers(eqState, `eqState(${vec.name})`);
        sampleCatmullRomCurve(eqXs, eqState, 4, splineOut);
        assertAllFiniteNumbers(splineOut.ys, `splineYs(${vec.name})`);
        for (const eqMode of eqModes) {
          renderUnifiedEqOverlay(mockCtx, 1920, 1080, 2, eqMode, eqState, { rgb: [56, 189, 248] });
        }
      }
    }
  }
  assert.equal(badDrawArgs.length, 0, `Unified EQ emitted non-finite draw args: ${badDrawArgs.slice(0, 6).join(', ')}`);
});

test('Chaos Fuzzer: all 14 active cinema3d scene builders survive hostile audio & dispose cleanly', () => {
  const vectors = buildHostileAudioVectors();
  const activeCinema = ALL_PRESETS.filter((p) => p.tier === 'cinema3d');
  assert.equal(activeCinema.length, 14, `Expected 14 active cinema3d presets, got ${activeCinema.length}`);
  const purgedModes = new Set(['cern-lhc', 'quantum-bloch', 'tesla-plasma', 'infinity-mirror', 'kinetic-chandelier', 'protrude-flow-ferro']);
  for (const p of activeCinema) {
    assert.ok(!purgedModes.has(p.cinemaMode) && !String(p.cinemaMode).startsWith('scope-'),
      `Purged cinemaMode survived in active catalog: ${p.cinemaMode}`);
    assert.ok(CINEMA_SCENE_MODES.includes(p.cinemaMode),
      `Active cinemaMode missing from CINEMA_SCENE_MODES: ${p.cinemaMode}`);
  }
  const lib = createMockCinemaLibrary();
  const driver = new AudioBallisticsDriver(SCALE_TIERS.TIER_2_ATMOSPHERIC);

  const origDoc = globalThis.document;
  const badDrawArgs = [];
  const { makeCanvas } = createMockCanvasAndCtx(badDrawArgs);
  globalThis.document = {
    createElement: (tag) => (tag === 'canvas' ? makeCanvas(512, 512) : { style: {} }),
  };

  const camera = new THREE.PerspectiveCamera(42, 3840 / 1440, 0.1, 1000);
  const spectrumTex = new THREE.DataTexture(new Uint8Array(256 * 32 * 4), 256, 32, THREE.RGBAFormat, THREE.UnsignedByteType);
  spectrumTex.needsUpdate = true;
  const scopeWaveTex = new THREE.DataTexture(new Float32Array(1024 * 2 * 4), 1024, 2, THREE.RGBAFormat, THREE.FloatType);
  scopeWaveTex.needsUpdate = true;
  const pointer = { u: 0.5, v: 0.5, du: 0, dv: 0, active: 0 };

  try {
    for (const preset of activeCinema) {
      const scene = new THREE.Scene();
      const ctrl = buildCinemaScene(preset.cinemaMode, scene, lib, {
        isSoftwareGl: false,
        aspect: 3840 / 1440,
      });
      assert.ok(ctrl && typeof ctrl.update === 'function' && typeof ctrl.dispose === 'function',
        `cinema3d builder "${preset.cinemaMode}" missing update/dispose`);
      driver.reset(0);
      for (let i = 0; i < vectors.length; i++) {
        const vec = vectors[i];
        const b = driver.update(vec, 1 / 60);
        ctrl.update({
          ballistics: b,
          camera,
          adaptiveDist: ctrl.cameraConfig?.baseDist || 22,
          yaw: 0,
          pitch: 0,
          pixelRatio: 1,
          aspect: 3840 / 1440,
          dt: 1 / 60,
          stageRig: 0,
          ballisticsMode: 'precision',
          phosphorDecayMul: 1.0,
          pointer,
          audioTextures: {
            spectrumTex,
            scopeWaveTex,
            spectrumHead: 0,
            fastTransient: b.fastTransient,
            punchGroove: b.punchGroove,
            macroEnvelope: b.macroEnvelope,
            bands64: b.bands64,
            peaks64: b.peaks64,
            transients64: b.transients64,
            triggered: false,
            isMono: false,
          },
          audioData: vec,
          qualityTier: 0,
          colorTintHex: null,
          colorTintStrength: 0,
          showEqLine: true,
          eqLineStyle: 'silk',
          resolutionWidth: 1920,
          resolutionHeight: 720,
        });
        assert.ok(
          Number.isFinite(camera.position.x) && Number.isFinite(camera.position.y) && Number.isFinite(camera.position.z),
          `cinema3d "${preset.cinemaMode}" poisoned camera position on ${vec.name}`
        );
      }
      scene.traverse((obj) => {
        const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : []);
        for (const mat of mats) {
          if (!mat?.uniforms) continue;
          for (const [uName, u] of Object.entries(mat.uniforms)) {
            const val = u?.value;
            if (typeof val === 'number') {
              assert.ok(Number.isFinite(val), `cinema3d "${preset.cinemaMode}" uniform ${uName} is ${val}`);
            } else if (val && typeof val.x === 'number' && typeof val.y === 'number') {
              assert.ok(Number.isFinite(val.x) && Number.isFinite(val.y), `cinema3d "${preset.cinemaMode}" vec uniform ${uName} non-finite`);
            }
          }
        }
      });
      ctrl.dispose();
    }
  } finally {
    spectrumTex.dispose();
    scopeWaveTex.dispose();
    globalThis.document = origDoc;
  }
  assert.equal(badDrawArgs.length, 0, `cinema3d canvas helpers emitted non-finite draw args: ${badDrawArgs.slice(0, 6).join(', ')}`);
});

test('Chaos Fuzzer: SonoraWebGLEngine passes zero NaN uniforms and never stalls _lastSoftMode', () => {
  const src = read('app/renderer/webgl-engine.js');
  // Every state mutator and resize/mount must invalidate _lastSoftMode
  const invalidationMatches = src.match(/this\._lastSoftMode\s*=\s*null;/g) || [];
  assert.ok(invalidationMatches.length >= 10, `Expected >= 10 _lastSoftMode invalidations, got ${invalidationMatches.length}`);
  assert.match(src, /if\s*\(!\(opts\s*&&\s*opts\.force\)\s*&&\s*this\._lastSoftMode\s*===\s*this\.mode/,
    'render() must allow opts.force to bypass _lastSoftMode throttle');

  const { gl, nonFiniteUniforms } = createMockWebGL2ForUniformAudit();
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origPerf = globalThis.performance;
  const makeMockCanvas = () => ({
    width: 1280,
    height: 720,
    clientWidth: 1280,
    clientHeight: 720,
    style: {},
    addEventListener() {},
    removeEventListener() {},
    getContext: (kind) => ((kind === 'webgl' || kind === 'experimental-webgl' || kind === 'webgl2') ? gl : null),
    getBoundingClientRect: () => ({ width: 1280, height: 720, left: 0, top: 0 }),
  });
  const hostEl = {
    innerHTML: '',
    clientWidth: 1280,
    clientHeight: 720,
    appendChild() {},
    getBoundingClientRect: () => ({ width: 1280, height: 720, left: 0, top: 0 }),
  };
  globalThis.document = {
    createElement: (tag) => (tag === 'canvas' ? makeMockCanvas() : { style: {} }),
  };
  globalThis.window = {
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener() {},
    removeEventListener() {},
  };
  if (!globalThis.performance) globalThis.performance = { now: () => Date.now() };

  try {
    const eng = new SonoraWebGLEngine(hostEl, { offscreen: false });
    const activeWebgl = ALL_PRESETS.filter((p) => p.tier === 'webgl2');
    assert.equal(activeWebgl.length, 9, `Expected 9 active webgl2 presets, got ${activeWebgl.length}`);
    assert.equal(eng.mount(activeWebgl[0].shaderMode), true, 'Expected mock WebGL mount success');
    eng.active = true;

    const vectors = buildHostileAudioVectors();
    let nowMs = 1000;
    for (const p of activeWebgl) {
      eng.mode = p.shaderMode;
      eng.setColorTint('#8b5cf6', 0.45);
      assert.equal(eng._lastSoftMode, null, `setColorTint must clear _lastSoftMode for ${p.id}`);
      eng.setStageLighting(1.1, 1.0, 1);
      assert.equal(eng._lastSoftMode, null, `setStageLighting must clear _lastSoftMode for ${p.id}`);
      eng.setShowEqLine(false);
      assert.equal(eng._lastSoftMode, null, `setShowEqLine must clear _lastSoftMode for ${p.id}`);
      eng.setTheme(false, 'dark');
      assert.equal(eng._lastSoftMode, null, `setTheme must clear _lastSoftMode for ${p.id}`);
      eng.setQuality(1.0);
      assert.equal(eng._lastSoftMode, null, `setQuality must clear _lastSoftMode for ${p.id}`);
      eng.resize();
      assert.equal(eng._lastSoftMode, null, `resize must clear _lastSoftMode for ${p.id}`);

      for (const vec of vectors) {
        nowMs += 16;
        eng.render(vec, nowMs, 0.016, { force: true });
      }
    }
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
    globalThis.performance = origPerf;
  }
  assert.equal(nonFiniteUniforms.length, 0,
    `SonoraWebGLEngine sent non-finite uniforms: ${nonFiniteUniforms.slice(0, 8).join(', ')}`);
});

test('Chaos Fuzzer: all 18 active 2D hardware decks & labs survive hostile audio with zero NaN draw coords', () => {
  const activeHw = ALL_PRESETS.filter((p) => p.tier === 'hardware');
  assert.equal(activeHw.length, 18, `Expected 18 active hardware presets, got ${activeHw.length}`);
  assert.ok(activeHw.some((p) => p.id === 'spec-rtsa-dpx'), 'Surviving spec-rtsa-dpx must remain active');
  const vectors = buildHostileAudioVectors();
  const badDrawArgs = [];
  const { makeCanvas } = createMockCanvasAndCtx(badDrawArgs);
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  globalThis.document = { createElement: (tag) => (tag === 'canvas' ? makeCanvas(512, 512) : { style: {} }) };
  globalThis.window = { devicePixelRatio: 2, innerWidth: 1920, innerHeight: 1080 };

  try {
    const sony = new SonyDeckRenderer();
    const heritage = new HeritageDspDecks();
    const car = new CarAudioDeckRenderer();
    const meq = new MasteringEqSuite();
    const labSpec = new LabSpectrometerSuite();
    const labR128 = new LabR128Suite();
    const canvas = makeCanvas(1920, 1080);
    const ctx = canvas.getContext('2d');
    const eqGains = [0, 0, 0, 0, 0];
    const eqFreqs = [60, 230, 910, 3600, 12000];
    const eqQs = [0.7, 1.0, 1.1, 1.0, 0.7];

    for (const p of activeHw) {
      const m = p.canvasMode || p.mode || p.id;
      for (const vec of vectors) {
        if (m === 'hw-sdp-ep9es' || m === 'hw-sony-sdp-ep9es' || m === 'hw-cdp-r10' || m === 'hw-sony-cdp-r10') {
          heritage.render(ctx, 1920, 1080, m, vec, eqGains, 'Fuzz Test', 0.85, 0.01667, eqFreqs, eqQs);
        } else if (m.startsWith('hw-') || m.startsWith('sony-')) {
          sony.render(ctx, 1920, 1080, m, vec, eqGains, 'Fuzz Test', 0.85, 0.01667, eqFreqs, eqQs);
        } else if (m.startsWith('car-')) {
          car.render(ctx, 1920, 1080, m, vec, eqGains, eqFreqs, eqQs, 'Fuzz Test', 0.85, 0.01667, true);
        } else if (m.startsWith('meq-')) {
          meq.render(ctx, 1920, 1080, m, vec, 'Fuzz Test', 0.01667, eqGains, eqFreqs, eqQs);
        } else if (m.startsWith('lab-')) {
          labR128.render(ctx, 1920, 1080, m, vec, 'Fuzz Test', 0.01667, eqGains, eqFreqs, eqQs);
        } else if (m.startsWith('spec-')) {
          labSpec.render(ctx, 1920, 1080, m, vec, 'Fuzz Test', 0.01667);
        } else {
          assert.fail(`Unhandled hardware deck prefix for preset ${p.id} (mode=${m})`);
        }
      }
    }
    heritage.releaseCaches();
    labR128.releaseCaches();
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
  }
  assert.equal(badDrawArgs.length, 0,
    `2D hardware decks emitted non-finite draw args: ${badDrawArgs.slice(0, 10).join(', ')}`);
});

test('Seven Locked Codebase Invariants & Standalone/Chunk Bundle Gate', () => {
  // Invariant #1: GLSL3 signed squaring & smoothstep edge ordering
  for (const rel of [
    'app/renderer/cinema-scenes-kinetic.js',
    'app/renderer/cinema-scenes-soundart-a.js',
    'app/renderer/cinema-scenes-soundart-b.js',
    'app/renderer/cinema-scenes-soundart-v2.js',
  ]) {
    const code = stripJsComments(read(rel));
    assert.doesNotMatch(code, /safePow\s*\([^,]+,\s*2(?:\.0+)?\s*\)/,
      `Invariant #1 violated: safePow(..., 2.0) found in ${rel}`);
    const ssMatches = code.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g);
    for (const m of ssMatches) {
      const e0 = Number(m[1]);
      const e1 = Number(m[2]);
      assert.ok(e0 < e1, `Invariant #1 violated: smoothstep(${e0}, ${e1}, ...) in ${rel}`);
    }
  }

  // Invariant #2: WebGL1 derivative guard (zero bare fwidth())
  for (const rel of [
    'app/renderer/webgl-engine.js',
    'app/renderer/webgl-shaders-archive.js',
    'app/renderer/optical-matrix-shaders.js',
    'app/renderer/topo-shaders.js',
  ]) {
    const code = stripJsComments(read(rel));
    assert.doesNotMatch(code, /\bfwidth\s*\(/,
      `Invariant #2 violated: bare fwidth() found in ${rel}`);
  }

  // Invariant #3: Exact catalog assembly & CINEMA_SCENE_MODES parity
  assert.equal(ALL_PRESETS.length, 533, `Expected 533 total presets, got ${ALL_PRESETS.length}`);
  assert.equal(ALL_PRESETS.filter((p) => p.tier !== 'archive').length, 41);
  assert.equal(ALL_PRESETS.filter((p) => p.tier === 'cinema3d').length, 14);
  assert.equal(ALL_PRESETS.filter((p) => p.tier === 'webgl2').length, 9);
  assert.equal(ALL_PRESETS.filter((p) => p.tier === 'hardware').length, 18);
  assert.equal(ALL_PRESETS.filter((p) => p.tier === 'archive').length, 492);
  assert.equal(CINEMA_SCENE_MODES.length, 14, `Expected 14 CINEMA_SCENE_MODES, got ${CINEMA_SCENE_MODES.length}`);
  for (const purged of ['cern-lhc', 'quantum-bloch', 'tesla-plasma', 'infinity-mirror', 'kinetic-chandelier', 'protrude-flow-ferro']) {
    assert.ok(!CINEMA_SCENE_MODES.includes(purged), `Purged mode ${purged} must not remain in CINEMA_SCENE_MODES`);
  }
  assert.ok(CINEMA_SCENE_MODES.every((m) => !m.startsWith('scope-')), 'No scope-* modes may remain in CINEMA_SCENE_MODES');

  // Invariant #4: Archived module exports stay intact
  assert.equal(typeof tileableFbm2D, 'function');
  assert.equal(typeof tileableVoronoi2D, 'function');
  assert.equal(typeof evalVolcanoTerrain, 'function');
  assert.equal(typeof evalBlackbodyHDR, 'function');
  assert.ok(MONORAIL_SPEC && typeof computeMonorailTrainKinematics === 'function');
  assert.ok(ORBITAL_CUPOLA_SPEC && typeof computeOrbitalAudioDrive === 'function');

  // Bundle gate: uncompressed native HTML + 3 syntax-valid archive chunks (zero byte-size caps)
  const standalonePath = path.join(ROOT, 'sonora-standalone.html');
  assert.ok(fs.existsSync(standalonePath), 'sonora-standalone.html missing');
  const html = fs.readFileSync(standalonePath, 'utf8');
  assert.ok(!html.includes('sonora-gz-payload'), 'sonora-standalone.html must not contain #sonora-gz-payload');
  assert.ok(html.includes('<style>'), 'sonora-standalone.html missing inline <style>');
  assert.ok(html.includes('window.__SONORA_BOOT_READY__'), 'sonora-standalone.html missing window.__SONORA_BOOT_READY__');

  for (const chunkName of [
    'sonora-archive-webgl.js',
    'sonora-archive-cinema.js',
    'sonora-archive-canvas.js',
  ]) {
    const chunkPath = path.join(ROOT, chunkName);
    assert.ok(fs.existsSync(chunkPath), `Missing HTTP archive chunk: ${chunkName}`);
    const chunkSrc = fs.readFileSync(chunkPath, 'utf8');
    new vm.Script(chunkSrc, { filename: chunkName });
  }
});
