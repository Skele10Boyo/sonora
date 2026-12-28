// Sonora Cinema 3D — Museum-Grade Sound-Art Reference Instruments (Wave 3A)
// 1. cin3d-wellenwanne-caustics   — Carsten Nicolai "wellenwanne lfo" homage:
//    8 perimeter acoustic transducers, 192x192 liquid-mercury capillary surface,
//    analytical chromatic Jacobian divergence refractive caustics on dark slate.
// 2. cin3d-xy-vector-oscilloscope — Jerobeam Fenderson "Oscilloscope Music" homage:
//    Frameless smoked-glass optical CRT chamber, 4,096-segment GPU-instanced
//    analytical capsule-SDF electron beam with inverse beam-velocity phosphor dwell.
//
// Engineering invariants:
// - Pure-GPU GLSL3 (glslVersion: THREE.GLSL3), zero raymarching loops, zero corner CRT props
// - 100% NaN/Inf-safe shaders: sqr(x) for signed squaring, strict edge0 < edge1 in smoothstep(),
//   clampHdr([0, 22]) anti-whiteout HDR discipline
// - <= 6 scene draws per scene (4 scene draws each -> ~13 total with 9 shared post draws)
// - Zero per-frame heap allocations in update() and preRender()
// - Complete deterministic .dispose() of every geometry, material, texture, and mesh resource
// - Isotropic 4:3 to 32:9 @ 5K framing via computeKineticCameraFraming()
// - Full Top-Bar Color Tray luminance-preserving tinting + stageRig (0..3) palettes

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { getMacroValues } from './preset-macros.js';
import { getStudioSoftboxEnvMap } from './pbr-surface-kit.js';

// ============================================================================
// SHARED ZERO-GC SCRATCH STATE & CONSTANTS
// ============================================================================
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quatA = new THREE.Quaternion();
const _yAxis = new THREE.Vector3(0, 1, 0);
const _scaleV = new THREE.Vector3(1, 1, 1);

const TAU = Math.PI * 2.0;

// Wellenwanne geometry & physics constants (shared between JS helper & GLSL3)
const WW_TRANSDUCER_COUNT = 8;
const WW_TRANSDUCER_RADIUS = 5.1;
const WW_BASIN_RADIUS = 5.55;
const WW_WATER_DEPTH = 0.68;
const WW_EPS2 = 0.09;
const WW_MODE_EPS2 = 0.16;
const WW_DISP_R = 0.42;
const WW_DISP_G = 0.48;
const WW_DISP_B = 0.56;
const WW_SURFACE_SEGS = 192;

// XY Vector Oscilloscope constants
const XY_CTRL_POINTS = 256;
const XY_SUBSTEPS = 16;
const XY_SEG_COUNT = XY_CTRL_POINTS * XY_SUBSTEPS; // 4,096 GPU-instanced segments
const XY_X_LO = -2.2;
const XY_X_HI = 2.2;
const XY_Z_LO = -1.8;
const XY_Z_HI = 1.8;
const XY_DWELL_LO = 0.0;
const XY_DWELL_HI = 6.5;

const HILBERT_OFFSETS_XY = [-7, -3, -1, 1, 3, 7];
const HILBERT_WEIGHTS_XY = [-0.28, -0.40, -0.58, 0.58, 0.40, 0.28];

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

function smoothstepJS(edge0, edge1, x) {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3.0 - 2.0 * t);
}

function safeArrSample(arr, idx) {
  if (!arr || idx < 0 || idx >= arr.length) return 0;
  const v = arr[idx];
  return Number.isFinite(v) ? clamp01(v) : 0;
}

function safeSignedSample(arr, idx) {
  if (!arr || idx < 0 || idx >= arr.length) return 0;
  const v = arr[idx];
  return Number.isFinite(v) ? clamp(v, -2.5, 2.5) : 0;
}

function encode16(dst, offset, value, lo, hi) {
  const norm = clamp01((value - lo) / (hi - lo));
  const q = Math.round(norm * 65535);
  dst[offset] = (q >>> 8) & 0xff;
  dst[offset + 1] = q & 0xff;
}

function mergeIndexedPartGeometries(geoA, geoB) {
  const posA = geoA.attributes.position.array;
  const nrmA = geoA.attributes.normal.array;
  const uvA = geoA.attributes.uv.array;
  const idxA = geoA.index ? geoA.index.array : null;
  const cntA = geoA.attributes.position.count;

  const posB = geoB.attributes.position.array;
  const nrmB = geoB.attributes.normal.array;
  const uvB = geoB.attributes.uv.array;
  const idxB = geoB.index ? geoB.index.array : null;
  const cntB = geoB.attributes.position.count;

  const totalVerts = cntA + cntB;
  const pos = new Float32Array(totalVerts * 3);
  const nrm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const part = new Float32Array(totalVerts);

  pos.set(posA, 0);
  pos.set(posB, posA.length);
  nrm.set(nrmA, 0);
  nrm.set(nrmB, nrmA.length);
  uv.set(uvA, 0);
  uv.set(uvB, uvA.length);
  part.fill(0.0, 0, cntA);
  part.fill(1.0, cntA, totalVerts);

  const lenA = idxA ? idxA.length : cntA;
  const lenB = idxB ? idxB.length : cntB;
  const IndexArray = totalVerts > 65535 ? Uint32Array : Uint16Array;
  const idx = new IndexArray(lenA + lenB);
  if (idxA) {
    idx.set(idxA, 0);
  } else {
    for (let i = 0; i < cntA; i++) idx[i] = i;
  }
  if (idxB) {
    for (let i = 0; i < lenB; i++) idx[lenA + i] = idxB[i] + cntA;
  } else {
    for (let i = 0; i < cntB; i++) idx[lenA + i] = i + cntA;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));

  geoA.dispose();
  geoB.dispose();
  return merged;
}

// ============================================================================
// SHARED GLSL3 SAFETY, ANTI-NAN/INF GUARDS & LUMINANCE-PRESERVING TINT
// ============================================================================
const GLSL3_SAFETY_HELPERS = `
bool isBadFloat(float x) {
  return !(x == x) || abs(x) > 65000.0;
}
float safeFloat(float x, float fallback) {
  return isBadFloat(x) ? fallback : x;
}
vec3 safeVec3(vec3 v) {
  return vec3(
    isBadFloat(v.x) ? 0.0 : v.x,
    isBadFloat(v.y) ? 0.0 : v.y,
    isBadFloat(v.z) ? 0.0 : v.z
  );
}
vec3 safeNormalize(vec3 v, vec3 fallback) {
  vec3 s = safeVec3(v);
  float lenSq = dot(s, s);
  if (lenSq < 1e-8 || isBadFloat(lenSq)) return fallback;
  return s * inversesqrt(lenSq);
}
float safePow(float base, float expv) {
  return pow(max(1e-5, safeFloat(base, 1e-5)), expv);
}
float sqr(float x) {
  float s = safeFloat(x, 0.0);
  return s * s;
}
vec3 clampHdr(vec3 c) {
  return clamp(safeVec3(c), vec3(0.0), vec3(22.0));
}
vec3 applyLuminanceTint(vec3 base, vec3 tintCol, float tintStr) {
  float t = clamp(safeFloat(tintStr, 0.0), 0.0, 1.0);
  if (t <= 0.004) return base;
  vec3 sBase = safeVec3(base);
  float mag = length(sBase);
  if (mag < 1e-4) return sBase;
  float lum = dot(sBase, vec3(0.2126, 0.7152, 0.0722));
  vec3 sTint = max(vec3(0.0), safeVec3(tintCol));
  float tLum = dot(sTint, vec3(0.2126, 0.7152, 0.0722));
  vec3 tintUnit = sTint / max(0.08, tLum);
  vec3 tinted = tintUnit * lum;
  float tMag = length(tinted);
  if (tMag > mag * 1.45) {
    tinted *= (mag * 1.45) / max(1e-4, tMag);
  }
  return mix(sBase, tinted, t);
}
`;

// ============================================================================
// SHARED ISOTROPIC CAMERA FRAMING (4:3 .. 32:9 @ 5K)
// ============================================================================
function computeKineticCameraFraming(aspect = 16 / 9, {
  heroHalfWidth = 9.0,
  heroHalfHeight = 5.0,
  vFovDeg = 44,
  margin = 1.12,
  minDist = 9.0,
  maxDist = 28.0,
} = {}) {
  const safeAspect = clamp(Number.isFinite(aspect) ? aspect : 16 / 9, 0.75, 4.5);
  const safeFov = clamp(Number.isFinite(vFovDeg) ? vFovDeg : 44, 24, 80);
  const safeMargin = clamp(Number.isFinite(margin) ? margin : 1.12, 1.0, 1.8);
  const halfVRad = (safeFov * Math.PI) / 360.0;
  const tanV = Math.tan(halfVRad);
  const tanH = tanV * safeAspect;
  const distV = Math.max(0.5, heroHalfHeight) / Math.max(0.1, tanV);
  const distH = Math.max(0.5, heroHalfWidth) / Math.max(0.1, tanH);
  const distance = clamp(Math.max(distV, distH) * safeMargin, minDist, maxDist);

  return {
    distance,
    aspect: safeAspect,
    visibleHalfWidth: distance * tanH,
    visibleHalfHeight: distance * tanV,
    fitsHorizontal: distH <= distance,
    fitsVertical: distV <= distance,
  };
}

// ============================================================================
// SHARED ZERO-GC MULTI-SCALE DSP PACKER (64x1 RGBA8 DATA TEXTURE)
// .r = bands64, .g = peaks64, .b = transients64, .a = 255
// ============================================================================
function createSoundArtDspPack() {
  const bands64 = new Float32Array(64);
  const peaks64 = new Float32Array(64);
  const transients64 = new Float32Array(64);
  const prevBands = new Float32Array(64);
  const texData = new Uint8Array(64 * 4);
  const texture = new THREE.DataTexture(texData, 64, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;

  let initialized = false;

  const scalars = {
    fastTransient: 0,
    punchGroove: 0,
    macroEnvelope: 0,
    centroid: 0.5,
    energy: 0.0,
    bass: 0.0,
    mid: 0.0,
    high: 0.0,
    idleBlend: 0,
    time: 0,
  };

  function update(ballistics, audioData, dt = 1 / 60) {
    const b = ballistics || {};
    const safeDt = clamp(dt, 0.001, 0.05);
    const t = Number.isFinite(b.simTime)
      ? b.simTime
      : (Number.isFinite(b.time) ? b.time : scalars.time + safeDt);
    scalars.time = t;
    scalars.idleBlend = clamp01(b.idleBlend ?? 0);
    scalars.energy = clamp01(b.energy ?? 0.28);
    scalars.bass = clamp01(b.bass ?? 0.26);
    scalars.mid = clamp01(b.mid ?? 0.24);
    scalars.high = clamp01(b.high ?? 0.20);
    scalars.centroid = clamp01(b.spectralCentroid ?? 0.5);
    scalars.fastTransient = clamp01(b.fastTransient ?? b.spectralFlux ?? 0);
    scalars.punchGroove = clamp01(b.punchGroove ?? b.subBass ?? scalars.bass);
    scalars.macroEnvelope = clamp01(b.macroEnvelope ?? b.energy ?? 0.28);

    const srcB = b.bands64 && b.bands64.length >= 64 ? b.bands64 : null;
    const srcP = b.peaks64 && b.peaks64.length >= 64 ? b.peaks64 : null;
    const srcT = b.transients64 && b.transients64.length >= 64 ? b.transients64 : null;
    const specSmooth = audioData?.specSmooth;
    const freqMain = audioData?.freqMain;
    const rawLen = specSmooth?.length >= 16
      ? specSmooth.length
      : (freqMain?.length >= 16 ? freqMain.length : 0);

    const peakDecay = Math.exp(-safeDt * 1.45);
    const trDecay = Math.exp(-safeDt * 9.5);
    const idleMix = scalars.idleBlend;

    for (let i = 0; i < 64; i++) {
      let val = 0;
      if (srcB) {
        val = safeArrSample(srcB, i);
      } else if (rawLen > 0) {
        const u = i / 63;
        const bin = Math.min(rawLen - 1, Math.floor(Math.pow(u, 1.45) * (rawLen * 0.78)));
        const raw = specSmooth ? specSmooth[bin] : (freqMain[bin] || 0) / 255;
        val = Number.isFinite(raw) ? clamp01(raw) : 0;
      } else {
        const u = i / 63;
        const lowEnv = Math.exp(-u * u * 12.0) * scalars.bass;
        const midEnv = Math.exp(-Math.pow((u - 0.38) / 0.22, 2)) * scalars.mid;
        const highEnv = Math.exp(-Math.pow((u - 0.78) / 0.24, 2)) * scalars.high;
        val = clamp01(lowEnv + midEnv + highEnv);
      }

      if (idleMix > 0.02 && !srcB) {
        const u = i / 63;
        const wave = 0.5 + 0.5 * Math.sin(u * 18.0 - t * 3.4 + Math.sin(u * 7.0 + t * 1.7) * 1.4);
        const kick = Math.pow(Math.max(0, Math.sin(t * 2.2)), 6.0) * Math.exp(-u * 6.0);
        const synth = clamp01(0.08 + wave * 0.28 * (1.0 - u * 0.42) + kick * 0.68);
        val = val * (1.0 - idleMix * 0.78) + synth * (idleMix * 0.78);
      }

      bands64[i] = val;

      if (srcP) {
        peaks64[i] = Math.max(val, safeArrSample(srcP, i));
      } else {
        peaks64[i] = Math.max(val, peaks64[i] * peakDecay);
      }

      if (srcT) {
        transients64[i] = safeArrSample(srcT, i);
      } else {
        const delta = initialized ? Math.max(0, val - prevBands[i]) : 0;
        const pulse = Math.min(1.0, delta * 7.5 + scalars.fastTransient * (0.28 + 0.45 * val));
        transients64[i] = Math.max(pulse, transients64[i] * trDecay);
      }
      prevBands[i] = val;

      const o = i * 4;
      texData[o] = Math.round(bands64[i] * 255);
      texData[o + 1] = Math.round(peaks64[i] * 255);
      texData[o + 2] = Math.round(transients64[i] * 255);
      texData[o + 3] = 255;
    }

    if (idleMix > 0.35 && !srcB) {
      const syntheticBeat = Math.pow(Math.max(0, Math.sin(t * 2.2)), 6.0);
      scalars.fastTransient = Math.max(scalars.fastTransient, syntheticBeat * 0.60 * idleMix);
      scalars.punchGroove = Math.max(scalars.punchGroove, (0.20 + syntheticBeat * 0.52) * idleMix);
    }

    initialized = true;
    texture.needsUpdate = true;
    return scalars;
  }

  return {
    bands64,
    peaks64,
    transients64,
    texture,
    scalars,
    update,
    dispose() {
      texture.dispose();
    },
  };
}

// ============================================================================
// PURE-JS DETERMINISTIC HELPER 1: WELLENWANNE WAVE & CAUSTIC FIELD
// ============================================================================
const _wwBandClusters = new Float32Array(WW_TRANSDUCER_COUNT);
const _wwTrClusters = new Float32Array(WW_TRANSDUCER_COUNT);

function computeWellenwanneClusters(bands64, transients64, outB, outT) {
  let lowMean = 0;
  let midMean = 0;
  let highMean = 0;
  let kickMax = 0;
  let kickSum = 0;

  for (let k = 0; k < WW_TRANSDUCER_COUNT; k++) {
    const start = k * 8;
    let bSum = 0;
    let tSum = 0;
    let tMax = 0;
    for (let j = 0; j < 8; j++) {
      const bVal = safeArrSample(bands64, start + j);
      const tVal = safeArrSample(transients64, start + j);
      bSum += bVal;
      tSum += tVal;
      if (tVal > tMax) tMax = tVal;
    }
    const bMean = bSum / 8.0;
    const tMean = tSum / 8.0;
    const tCluster = clamp01(0.5 * tMean + 0.5 * tMax);
    outB[k] = bMean;
    outT[k] = tCluster;

    if (k < 2) lowMean += bMean * 0.5;
    else if (k < 5) midMean += bMean / 3.0;
    else highMean += bMean / 3.0;

    const kVal = clamp01(tCluster * 1.1 + bMean * 0.35);
    if (kVal > kickMax) kickMax = kVal;
    kickSum += kVal;
  }

  return {
    lowMean,
    midMean,
    highMean,
    transducerKick: clamp01(0.55 * kickMax + 0.45 * (kickSum / WW_TRANSDUCER_COUNT)),
  };
}

function evalWellenwannePointJS(px, pz, t, bClusters, tClusters, lowMean, midMean, highMean, pg, computeGrad) {
  let h = 0;
  let dhdx = 0;
  let dhdz = 0;
  let lap = 0;

  for (let k = 0; k < WW_TRANSDUCER_COUNT; k++) {
    const theta = (k / WW_TRANSDUCER_COUNT) * TAU;
    const ex = WW_TRANSDUCER_RADIUS * Math.cos(theta);
    const ez = WW_TRANSDUCER_RADIUS * Math.sin(theta);
    const dx = px - ex;
    const dz = pz - ez;
    const d2 = dx * dx + dz * dz + WW_EPS2;
    const d = Math.sqrt(d2);

    const bK = bClusters[k];
    const trK = tClusters[k];
    const amp = 0.012 + bK * 0.048 + trK * 0.125;
    const omega = 2.6 + k * 0.72;
    const speed = 2.4 + k * 0.45;
    const alpha = 0.15 + k * 0.025;
    const phase = omega * d - speed * t + k * 0.85;

    const env = amp * Math.exp(-alpha * d);
    const c = Math.cos(phase);
    const s = Math.sin(phase);

    h += env * c;
    const hp = env * (-alpha * c - omega * s);
    const hpp = env * ((alpha * alpha - omega * omega) * c + 2.0 * alpha * omega * s);

    if (computeGrad) {
      const invD = 1.0 / d;
      dhdx += hp * dx * invD;
      dhdz += hp * dz * invD;
    }

    const rSq = dx * dx + dz * dz;
    const gradLenSq = rSq / d2;
    const lapD = (d2 + WW_EPS2) / (d2 * d);
    lap += hpp * gradLenSq + hp * lapD;
  }

  // 3 smooth C-infinity cylindrical Bessel-like standing-wave modal terms
  const r2 = px * px + pz * pz;
  const rm2 = r2 + WW_MODE_EPS2;
  const rm = Math.sqrt(rm2);
  const invRm = 1.0 / rm;
  const mGradLenSq = r2 / rm2;
  const mLapD = (rm2 + WW_MODE_EPS2) / (rm2 * rm);

  for (let m = 0; m < 3; m++) {
    let km = 1.65;
    let wm = 1.85;
    let betam = 0.10;
    let am = 0.008 + lowMean * 0.055 + pg * 0.115;
    if (m === 1) {
      km = 3.25;
      wm = 2.65;
      betam = 0.12;
      am = 0.006 + midMean * 0.042 + pg * 0.072;
    } else if (m === 2) {
      km = 5.10;
      wm = 3.45;
      betam = 0.14;
      am = 0.004 + highMean * 0.030 + pg * 0.044;
    }

    const env = am * Math.exp(-betam * rm);
    const ph = km * rm - wm * t + m * 1.1;
    const c = Math.cos(ph);
    const s = Math.sin(ph);

    h += env * c;
    const fp = env * (-betam * c - km * s);
    const fpp = env * ((betam * betam - km * km) * c + 2.0 * betam * km * s);

    if (computeGrad) {
      dhdx += fp * px * invRm;
      dhdz += fp * pz * invRm;
    }
    lap += fpp * mGradLenSq + fp * mLapD;
  }

  // Orthogonal standing-wave modal cross-lattice driven by punchGroove
  const kCross = 1.45;
  const aCross = 0.004 + pg * 0.038 + lowMean * 0.015;
  const cx = Math.cos(kCross * px + 0.25 * t);
  const sx = Math.sin(kCross * px + 0.25 * t);
  const cz = Math.cos(kCross * pz - 0.18 * t);
  const sz = Math.sin(kCross * pz - 0.18 * t);
  const hCross = aCross * cx * cz;
  h += hCross;
  if (computeGrad) {
    dhdx += -aCross * kCross * sx * cz;
    dhdz += -aCross * kCross * cx * sz;
  }
  lap += -2.0 * kCross * kCross * hCross;

  return { h, dhdx, dhdz, lap };
}

/**
 * Pure-JS analytical twin of `cin3d-wellenwanne-caustics` wave & chromatic caustic field.
 * 8 perimeter acoustic transducers (R = 5.1) driven by 8 octave-grouped `transients64`
 * clusters + cylindrical Bessel-like standing-wave modal terms driven by `bands64` & `punchGroove`.
 */
export function evaluateWellenwanneWaveField({
  x = 0,
  z = 0,
  simTime = 0,
  bands64 = null,
  transients64 = null,
  punchGroove = 0,
} = {}) {
  const px = clamp(Number.isFinite(x) ? x : 0, -20, 20);
  const pz = clamp(Number.isFinite(z) ? z : 0, -20, 20);
  const t = Number.isFinite(simTime) ? (simTime % 10000) : 0;
  const pg = clamp01(punchGroove);

  const summary = computeWellenwanneClusters(bands64, transients64, _wwBandClusters, _wwTrClusters);
  const base = evalWellenwannePointJS(
    px, pz, t,
    _wwBandClusters, _wwTrClusters,
    summary.lowMean, summary.midMean, summary.highMean, pg,
    true
  );

  // Chromatic Jacobian divergence refractive caustics at dispersed depth-refracted coordinates
  const depth = WW_WATER_DEPTH;
  const lapR = evalWellenwannePointJS(
    px - depth * base.dhdx * WW_DISP_R,
    pz - depth * base.dhdz * WW_DISP_R,
    t, _wwBandClusters, _wwTrClusters,
    summary.lowMean, summary.midMean, summary.highMean, pg, false
  ).lap;
  const lapG = evalWellenwannePointJS(
    px - depth * base.dhdx * WW_DISP_G,
    pz - depth * base.dhdz * WW_DISP_G,
    t, _wwBandClusters, _wwTrClusters,
    summary.lowMean, summary.midMean, summary.highMean, pg, false
  ).lap;
  const lapB = evalWellenwannePointJS(
    px - depth * base.dhdx * WW_DISP_B,
    pz - depth * base.dhdz * WW_DISP_B,
    t, _wwBandClusters, _wwTrClusters,
    summary.lowMean, summary.midMean, summary.highMean, pg, false
  ).lap;

  const focusR = 1.0 / Math.max(0.18, Math.abs(1.0 + depth * WW_DISP_R * lapR));
  const focusG = 1.0 / Math.max(0.18, Math.abs(1.0 + depth * WW_DISP_G * lapG));
  const focusB = 1.0 / Math.max(0.18, Math.abs(1.0 + depth * WW_DISP_B * lapB));

  const causticR = clamp(Math.pow(Math.max(0, focusR - 1.02), 1.25), 0.0, 6.0);
  const causticG = clamp(Math.pow(Math.max(0, focusG - 1.02), 1.25), 0.0, 6.0);
  const causticB = clamp(Math.pow(Math.max(0, focusB - 1.02), 1.25), 0.0, 6.0);

  return {
    height: Number.isFinite(base.h) ? base.h : 0,
    dhdx: Number.isFinite(base.dhdx) ? base.dhdx : 0,
    dhdz: Number.isFinite(base.dhdz) ? base.dhdz : 0,
    laplacian: Number.isFinite(base.lap) ? base.lap : 0,
    causticR,
    causticG,
    causticB,
    transducerKick: summary.transducerKick,
  };
}

// Shared GLSL3 wave field (exact analytical mirror of evaluateWellenwanneWaveField)
const WELLENWANNE_GLSL_WAVE_CORE = `
vec4 evalWellenwanneBase(vec2 p, float t, float pg, vec3 bandMeans, vec4 tData[8]) {
  float h = 0.0;
  float dhdx = 0.0;
  float dhdz = 0.0;
  float lap = 0.0;

  for (int k = 0; k < 8; k++) {
    float fk = float(k);
    float theta = fk * 0.78539816339;
    vec2 em = vec2(cos(theta), sin(theta)) * 5.1;
    vec2 dv = p - em;
    float rSq = dot(dv, dv);
    float d2 = rSq + 0.09;
    float d = sqrt(d2);
    float invD = 1.0 / max(0.05, d);

    float bK = tData[k].x;
    float trK = tData[k].y;
    float amp = 0.012 + bK * 0.048 + trK * 0.125;
    float omega = 2.6 + fk * 0.72;
    float speed = 2.4 + fk * 0.45;
    float alpha = 0.15 + fk * 0.025;
    float phase = omega * d - speed * t + fk * 0.85;

    float env = amp * exp(-alpha * d);
    float c = cos(phase);
    float s = sin(phase);

    h += env * c;
    float hp = env * (-alpha * c - omega * s);
    float hpp = env * ((alpha * alpha - omega * omega) * c + 2.0 * alpha * omega * s);

    dhdx += hp * dv.x * invD;
    dhdz += hp * dv.y * invD;

    float gradLenSq = rSq / d2;
    float lapD = (d2 + 0.09) / max(1e-4, d2 * d);
    lap += hpp * gradLenSq + hp * lapD;
  }

  float r2 = dot(p, p);
  float rm2 = r2 + 0.16;
  float rm = sqrt(rm2);
  float invRm = 1.0 / max(0.05, rm);
  float mGradLenSq = r2 / rm2;
  float mLapD = (rm2 + 0.16) / max(1e-4, rm2 * rm);

  // Mode 0 (fundamental low)
  {
    float km = 1.65; float wm = 1.85; float betam = 0.10;
    float am = 0.008 + bandMeans.x * 0.055 + pg * 0.115;
    float env = am * exp(-betam * rm);
    float ph = km * rm - wm * t;
    float c = cos(ph); float s = sin(ph);
    h += env * c;
    float fp = env * (-betam * c - km * s);
    float fpp = env * ((betam * betam - km * km) * c + 2.0 * betam * km * s);
    dhdx += fp * p.x * invRm; dhdz += fp * p.y * invRm;
    lap += fpp * mGradLenSq + fp * mLapD;
  }
  // Mode 1 (second harmonic mid)
  {
    float km = 3.25; float wm = 2.65; float betam = 0.12;
    float am = 0.006 + bandMeans.y * 0.042 + pg * 0.072;
    float env = am * exp(-betam * rm);
    float ph = km * rm - wm * t + 1.1;
    float c = cos(ph); float s = sin(ph);
    h += env * c;
    float fp = env * (-betam * c - km * s);
    float fpp = env * ((betam * betam - km * km) * c + 2.0 * betam * km * s);
    dhdx += fp * p.x * invRm; dhdz += fp * p.y * invRm;
    lap += fpp * mGradLenSq + fp * mLapD;
  }
  // Mode 2 (third harmonic high)
  {
    float km = 5.10; float wm = 3.45; float betam = 0.14;
    float am = 0.004 + bandMeans.z * 0.030 + pg * 0.044;
    float env = am * exp(-betam * rm);
    float ph = km * rm - wm * t + 2.2;
    float c = cos(ph); float s = sin(ph);
    h += env * c;
    float fp = env * (-betam * c - km * s);
    float fpp = env * ((betam * betam - km * km) * c + 2.0 * betam * km * s);
    dhdx += fp * p.x * invRm; dhdz += fp * p.y * invRm;
    lap += fpp * mGradLenSq + fp * mLapD;
  }

  float kCross = 1.45;
  float aCross = 0.004 + pg * 0.038 + bandMeans.x * 0.015;
  float cx = cos(kCross * p.x + 0.25 * t);
  float sx = sin(kCross * p.x + 0.25 * t);
  float cz = cos(kCross * p.y - 0.18 * t);
  float sz = sin(kCross * p.y - 0.18 * t);
  float hCross = aCross * cx * cz;
  h += hCross;
  dhdx += -aCross * kCross * sx * cz;
  dhdz += -aCross * kCross * cx * sz;
  lap += -2.0 * kCross * kCross * hCross;

  return vec4(
    safeFloat(h, 0.0),
    safeFloat(dhdx, 0.0),
    safeFloat(dhdz, 0.0),
    safeFloat(lap, 0.0)
  );
}

float evalWellenwanneLapOnly(vec2 p, float t, float pg, vec3 bandMeans, vec4 tData[8]) {
  float lap = 0.0;
  for (int k = 0; k < 8; k++) {
    float fk = float(k);
    float theta = fk * 0.78539816339;
    vec2 em = vec2(cos(theta), sin(theta)) * 5.1;
    vec2 dv = p - em;
    float rSq = dot(dv, dv);
    float d2 = rSq + 0.09;
    float d = sqrt(d2);

    float bK = tData[k].x;
    float trK = tData[k].y;
    float amp = 0.012 + bK * 0.048 + trK * 0.125;
    float omega = 2.6 + fk * 0.72;
    float speed = 2.4 + fk * 0.45;
    float alpha = 0.15 + fk * 0.025;
    float phase = omega * d - speed * t + fk * 0.85;

    float env = amp * exp(-alpha * d);
    float c = cos(phase);
    float s = sin(phase);
    float hp = env * (-alpha * c - omega * s);
    float hpp = env * ((alpha * alpha - omega * omega) * c + 2.0 * alpha * omega * s);

    float gradLenSq = rSq / d2;
    float lapD = (d2 + 0.09) / max(1e-4, d2 * d);
    lap += hpp * gradLenSq + hp * lapD;
  }

  float r2 = dot(p, p);
  float rm2 = r2 + 0.16;
  float rm = sqrt(rm2);
  float mGradLenSq = r2 / rm2;
  float mLapD = (rm2 + 0.16) / max(1e-4, rm2 * rm);

  float km0 = 1.65; float wm0 = 1.85; float b0 = 0.10;
  float a0 = 0.008 + bandMeans.x * 0.055 + pg * 0.115;
  float e0 = a0 * exp(-b0 * rm);
  float p0 = km0 * rm - wm0 * t;
  float c0 = cos(p0); float s0 = sin(p0);
  lap += e0 * ((b0 * b0 - km0 * km0) * c0 + 2.0 * b0 * km0 * s0) * mGradLenSq
       + e0 * (-b0 * c0 - km0 * s0) * mLapD;

  float km1 = 3.25; float wm1 = 2.65; float b1 = 0.12;
  float a1 = 0.006 + bandMeans.y * 0.042 + pg * 0.072;
  float e1 = a1 * exp(-b1 * rm);
  float p1 = km1 * rm - wm1 * t + 1.1;
  float c1 = cos(p1); float s1 = sin(p1);
  lap += e1 * ((b1 * b1 - km1 * km1) * c1 + 2.0 * b1 * km1 * s1) * mGradLenSq
       + e1 * (-b1 * c1 - km1 * s1) * mLapD;

  float km2 = 5.10; float wm2 = 3.45; float b2 = 0.14;
  float a2 = 0.004 + bandMeans.z * 0.030 + pg * 0.044;
  float e2 = a2 * exp(-b2 * rm);
  float p2 = km2 * rm - wm2 * t + 2.2;
  float c2 = cos(p2); float s2 = sin(p2);
  lap += e2 * ((b2 * b2 - km2 * km2) * c2 + 2.0 * b2 * km2 * s2) * mGradLenSq
       + e2 * (-b2 * c2 - km2 * s2) * mLapD;

  float kCross = 1.45;
  float aCross = 0.004 + pg * 0.038 + bandMeans.x * 0.015;
  float hCross = aCross * cos(kCross * p.x + 0.25 * t) * cos(kCross * p.y - 0.18 * t);
  lap += -2.0 * kCross * kCross * hCross;

  return safeFloat(lap, 0.0);
}

void wellenwannePalette(
  float rig,
  vec3 tintCol,
  float tintStr,
  out vec3 primaryCol,
  out vec3 warmFringe,
  out vec3 iceCore
) {
  if (rig > 0.5 && rig < 1.5) {
    primaryCol = vec3(1.55, 0.92, 0.24);
    warmFringe = vec3(0.24, 0.62, 1.55);
    iceCore = vec3(1.75, 1.58, 1.24);
  } else if (rig > 1.5 && rig < 2.5) {
    primaryCol = vec3(0.14, 1.42, 0.98);
    warmFringe = vec3(0.22, 0.78, 1.55);
    iceCore = vec3(1.28, 1.72, 1.54);
  } else if (rig > 2.5) {
    primaryCol = vec3(0.58, 0.44, 1.65);
    warmFringe = vec3(0.24, 1.22, 1.62);
    iceCore = vec3(1.48, 1.56, 1.82);
  } else {
    primaryCol = vec3(0.14, 0.98, 1.62);
    warmFringe = vec3(1.55, 0.76, 0.26);
    iceCore = vec3(1.38, 1.64, 1.82);
  }
  if (tintStr > 0.004) {
    primaryCol = applyLuminanceTint(primaryCol, tintCol, tintStr);
    warmFringe = applyLuminanceTint(warmFringe, tintCol, tintStr);
    iceCore = applyLuminanceTint(iceCore, tintCol, tintStr);
  }
}
`;

// ============================================================================
// SCENE 1: WELLENWANNE CAUSTICS (`cin3d-wellenwanne-caustics`)
// Homage: Carsten Nicolai "wellenwanne lfo" — 4 Scene Draws Total
// ============================================================================
export function buildWellenwanneCausticsScene(scene, _library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);
  const surfaceSegs = isSoft ? 128 : 384;

  scene.background = new THREE.Color(0x020409);
  scene.fog = null;

  const dsp = track(createSoundArtDspPack());
  const sharedTint = new THREE.Color(0x3ad4ff);
  const transducerUniformArr = [];
  for (let i = 0; i < WW_TRANSDUCER_COUNT; i++) {
    transducerUniformArr.push(new THREE.Vector4(0, 0, 0, 0));
  }
  const bandMeansVec = new THREE.Vector3(0, 0, 0);

  const sharedUniforms = {
    uAudioSpectrumTex: { value: dsp.texture },
    uTime: { value: 0 },
    uFastTransient: { value: 0 },
    uPunchGroove: { value: 0 },
    uMacroEnvelope: { value: 0.25 },
    uStageRig: { value: 0 },
    uColorTint: { value: sharedTint },
    uColorTintStrength: { value: 0 },
    uWaveAmplitude: { value: 1.0 },
    uCausticDispersion: { value: 1.0 },
    uBandMeans: { value: bandMeansVec },
    uTransducerData: { value: transducerUniformArr },
  };
  let macroWaveAmp = 1.0;
  let macroCausticDisp = 1.0;
  let macroTransducerDrive = 1.0;

  // --- Draw 1: Darkroom Studio Reflection Cyclorama Backdrop ---
  const skyGeo = track(new THREE.SphereGeometry(46, 32, 24));
  const skyMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: sharedUniforms,
    vertexShader: `
      out vec3 vDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDir = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vDir;
      out vec4 fragColor;
      uniform float uTime;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;
      uniform sampler2D uAudioSpectrumTex;
      ${GLSL3_SAFETY_HELPERS}
      ${WELLENWANNE_GLSL_WAVE_CORE}
      void main() {
        vec3 d = safeNormalize(vDir, vec3(0.0, 1.0, 0.0));
        vec3 primaryCol, warmFringe, iceCore;
        wellenwannePalette(uStageRig, uColorTint, uColorTintStrength, primaryCol, warmFringe, iceCore);

        // Obsidian-indigo darkroom gallery backdrop with subtle audio-reactive breathing
        vec3 bg = vec3(0.0022, 0.0046, 0.0102);
        float horizonGlow = exp(-sqr((d.y + 0.04) * 5.2));
        float overheadStripA = exp(-sqr((d.y - 0.54) * 18.0)) * exp(-sqr(d.x * 2.8));
        float overheadStripB = exp(-sqr((d.y - 0.40) * 24.0)) * exp(-sqr((abs(d.x) - 0.46) * 5.0));
        float specAvg = texture(uAudioSpectrumTex, vec2(0.18, 0.5)).r;
        float specHi = texture(uAudioSpectrumTex, vec2(0.62, 0.5)).b;
        float glowAmp = 0.0038 + uPunchGroove * 0.0165 + uFastTransient * 0.0220 + specAvg * 0.0125 + specHi * 0.0090;

        vec3 col = bg
                 + primaryCol * horizonGlow * glowAmp
                 + mix(iceCore, primaryCol, 0.40) * (overheadStripA * 0.012 + overheadStripB * 0.008) * (0.65 + uPunchGroove * 0.85 + uFastTransient * 1.15)
                 + vec3(0.0014, 0.0028, 0.0062) * (1.0 - smoothstep(-0.6, 0.1, d.y));
        col = col / (vec3(1.0) + col * 0.42);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.renderOrder = -1;
  scene.add(skyMesh);

  // --- Draw 2: Fused Basin Floor (Analytical Chromatic Caustics) + Sculpted Anodized Bezel ---
  const floorDisc = new THREE.CircleGeometry(WW_BASIN_RADIUS + 0.02, 96);
  floorDisc.rotateX(-Math.PI * 0.5);
  floorDisc.translate(0, -WW_WATER_DEPTH, 0);

  const bezelProfile = [
    new THREE.Vector2(WW_BASIN_RADIUS, -WW_WATER_DEPTH - 0.04),
    new THREE.Vector2(WW_BASIN_RADIUS, 0.05),
    new THREE.Vector2(WW_BASIN_RADIUS + 0.09, 0.14),
    new THREE.Vector2(WW_BASIN_RADIUS + 0.52, 0.14),
    new THREE.Vector2(WW_BASIN_RADIUS + 0.64, 0.03),
    new THREE.Vector2(WW_BASIN_RADIUS + 0.72, -0.52),
    new THREE.Vector2(WW_BASIN_RADIUS + 1.25, -0.56),
    new THREE.Vector2(WW_BASIN_RADIUS + 1.25, -0.78),
    new THREE.Vector2(WW_BASIN_RADIUS, -0.78),
  ];
  const studioPmremEnvWw = getStudioSoftboxEnvMap(options.renderer);
  if (studioPmremEnvWw) {
    scene.environment = studioPmremEnvWw;
    scene.environmentIntensity = 1.35;
  }
  const bezelLathe = new THREE.LatheGeometry(bezelProfile, 128);
  const basinGeo = track(mergeIndexedPartGeometries(floorDisc, bezelLathe));

  const basinMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: sharedUniforms,
    vertexShader: `
      in float aPart;
      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out float vPart;
      void main() {
        vPart = aPart;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = mat3(modelMatrix) * normal;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in float vPart;
      out vec4 fragColor;

      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;
      uniform vec3 uBandMeans;
      uniform vec4 uTransducerData[8];
      uniform float uWaveAmplitude;
      uniform float uCausticDispersion;

      ${GLSL3_SAFETY_HELPERS}
      ${WELLENWANNE_GLSL_WAVE_CORE}

      float aaLine(float coord, float halfWidth) {
        float fw = max(1e-4, length(vec2(dFdx(coord), dFdy(coord))));
        return 1.0 - smoothstep(halfWidth - fw * 0.85, halfWidth + fw * 0.85, abs(coord));
      }

      void main() {
        vec3 primaryCol, warmFringe, iceCore;
        wellenwannePalette(uStageRig, uColorTint, uColorTintStrength, primaryCol, warmFringe, iceCore);
        vec2 p = vWorldPos.xz;
        float r = length(p);
        vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));

        if (vPart < 0.5) {
          // Dark optical slate recessed floor with analytical chromatic Jacobian caustics
          float groove = aaLine(fract(r * 2.2) - 0.5, 0.025) * 0.18;
          float angle = atan(p.y, p.x);
          float specU = clamp(fract((angle + 3.14159265) / 6.2831853), 0.0, 1.0);
          vec3 specTex = texture(uAudioSpectrumTex, vec2(specU, 0.5)).rgb;

          float ampScale = clamp(safeFloat(uWaveAmplitude, 1.0), 0.3, 2.0);
          float dispScale = clamp(safeFloat(uCausticDispersion, 1.0), 0.2, 2.0);
          vec4 base = evalWellenwanneBase(p, uTime, uPunchGroove, uBandMeans, uTransducerData);
          vec2 gradH = base.yz * ampScale;
          float depth = 0.72;
          float dispSpread = dispScale - 1.0;
          float dR = max(0.18, 0.48 - 0.12 * dispScale);
          float dG = 0.48;
          float dB = min(0.88, 0.48 + 0.14 * dispScale);

          float lapR = evalWellenwanneLapOnly(p - depth * gradH * dR, uTime, uPunchGroove, uBandMeans, uTransducerData) * ampScale;
          float lapG = evalWellenwanneLapOnly(p - depth * gradH * dG, uTime, uPunchGroove, uBandMeans, uTransducerData) * ampScale;
          float lapB = evalWellenwanneLapOnly(p - depth * gradH * dB, uTime, uPunchGroove, uBandMeans, uTransducerData) * ampScale;

          float fR = 1.0 / max(0.18, abs(1.0 + depth * dR * lapR));
          float fG = 1.0 / max(0.18, abs(1.0 + depth * dG * lapG));
          float fB = 1.0 / max(0.18, abs(1.0 + depth * dB * lapB));

          // Luminous 3-wavelength RGB refractive caustic webs
          float cR = clamp(safePow(max(0.0, fR - 0.72), 1.62), 0.0, 5.4);
          float cG = clamp(safePow(max(0.0, fG - 0.72), 1.62), 0.0, 5.4);
          float cB = clamp(safePow(max(0.0, fB - 0.72), 1.62), 0.0, 5.4);
          cR = cR / (1.0 + cR * 0.56);
          cG = cG / (1.0 + cG * 0.56);
          cB = cB / (1.0 + cB * 0.56);

          float webCore = min(cR, min(cG, cB));
          float rimAtten = 1.0 - smoothstep(4.95, 5.56, r);
          float focusBoost = (0.12 + uPunchGroove * 0.58 + uFastTransient * 0.78 + specTex.b * 0.44 + specTex.r * 0.28) * (0.85 + 0.15 * clamp(1.0 + dispSpread * 0.4, 0.5, 1.5));

          vec3 slateBase = vec3(0.0020, 0.0044, 0.0098) * (0.65 + 0.35 * rimAtten)
                         + primaryCol * (groove * 0.036 + (uPunchGroove * 0.012 + specTex.r * 0.009) * (0.35 + 0.65 * rimAtten));
          vec3 causticCol = (
              primaryCol * (cG * 0.68 + cB * 0.48)
            + warmFringe * max(0.0, cR - cG * 0.68) * 0.95
            + vec3(0.12, 0.48, 1.15) * max(0.0, cB - cG * 0.72) * 0.65
            + iceCore * clamp(webCore * 0.44, 0.0, 1.25)
          ) * focusBoost * (0.42 + 0.58 * rimAtten);

          // Perimeter transducer water-contact glint
          float rimGlow = 0.0;
          for (int k = 0; k < 8; k++) {
            float theta = float(k) * 0.78539816339;
            vec2 em = vec2(cos(theta), sin(theta)) * 5.05;
            float distEm = length(p - em);
            rimGlow += exp(-sqr(distEm * 2.1)) * (0.025 + uTransducerData[k].x * 0.16 + uTransducerData[k].y * 0.38);
          }

          vec3 outCol = slateBase + causticCol + primaryCol * rimGlow * 0.38;
          outCol = outCol / (vec3(1.0) + outCol * 0.44);
          fragColor = vec4(clampHdr(outCol), 1.0);
        } else {
          // Machined anodized slate-aluminum bezel & wall with elevated studio softbox graze
          float ndv = max(0.0, dot(N, V));
          float fresnel = 0.05 + 0.58 * safePow(1.0 - ndv, 4.2);

          vec3 R = reflect(-V, N);
          float softboxA = exp(-sqr((R.y - 0.58) * 14.0)) * exp(-sqr(R.x * 2.4));
          float softboxB = exp(-sqr((R.y - 0.34) * 18.0)) * exp(-sqr((abs(R.x) - 0.50) * 5.0));
          float brushed = 0.86 + 0.14 * sin(atan(p.y, p.x) * 180.0 + r * 38.0);

          vec3 L1 = safeNormalize(vec3(0.45, 0.86, 0.36), vec3(0.0, 1.0, 0.0));
          vec3 H1 = safeNormalize(L1 + V, N);
          float spec = safePow(max(0.0, dot(N, H1)), 96.0) * 0.72;

          float innerWetMask = (1.0 - smoothstep(5.55, 5.62, r))
                             * smoothstep(-0.08, 0.0, vWorldPos.y)
                             * (1.0 - smoothstep(0.0, 0.06, vWorldPos.y));
          float rimSpec = texture(uAudioSpectrumTex, vec2(fract((atan(p.y, p.x) + 3.14159265) / 6.2831853), 0.5)).b;
          float outerFade = 1.0 - smoothstep(6.28, 6.80, r);

          vec3 metalBase = vec3(0.0095, 0.014, 0.024) * brushed * (0.48 + 0.52 * outerFade);
          vec3 envRefl = vec3(0.36, 0.48, 0.62) * (softboxA * 0.54 + softboxB * 0.34) * (0.78 + uPunchGroove * 0.58 + uFastTransient * 0.72);
          vec3 wetBounce = primaryCol * innerWetMask * (0.07 + uFastTransient * 0.24 + rimSpec * 0.20 + uPunchGroove * 0.14);

          vec3 outCol = metalBase + (envRefl + vec3(0.62, 0.76, 0.92) * spec) * fresnel + wetBounce;
          outCol = outCol / (vec3(1.0) + outCol * 0.44);
          fragColor = vec4(clampHdr(outCol), 1.0);
        }
      }
    `,
  }));
  const basinMesh = new THREE.Mesh(basinGeo, basinMat);
  basinMesh.renderOrder = 0;
  scene.add(basinMesh);

  // --- Draw 3: 8-Instance Machined Acoustic Transducer Pistons ---
  const pistonProfile = [
    new THREE.Vector2(0.004, 0.0),    // Acoustic emitter tip (faces inward toward r = 5.10)
    new THREE.Vector2(0.16, 0.025),
    new THREE.Vector2(0.24, 0.09),
    new THREE.Vector2(0.24, 0.20),    // Piston head cylinder
    new THREE.Vector2(0.13, 0.23),    // Recessed actuator neck
    new THREE.Vector2(0.13, 0.42),
    new THREE.Vector2(0.32, 0.46),    // Bezel-mounted flanged collar
    new THREE.Vector2(0.34, 0.64),
    new THREE.Vector2(0.28, 0.78),
    new THREE.Vector2(0.004, 0.80),   // Rear endcap
  ];
  const pistonGeo = track(new THREE.LatheGeometry(pistonProfile, 64));
  // Rotate so +Y lathe axis aligns along +X (tip at x=0 faces -X inward, rear at x=+0.80 faces +X outward)
  pistonGeo.rotateZ(-Math.PI * 0.5);

  const pistonMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: sharedUniforms,
    vertexShader: `
      out vec3 vLocalPos;
      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      flat out int vInstanceId;
      void main() {
        vInstanceId = gl_InstanceID;
        vLocalPos = position;
        mat4 instM = instanceMatrix;
        vec4 wp = modelMatrix * instM * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = mat3(modelMatrix) * mat3(instM) * normal;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vLocalPos;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      flat in int vInstanceId;
      out vec4 fragColor;

      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;
      uniform float uFastTransient;
      uniform vec4 uTransducerData[8];

      ${GLSL3_SAFETY_HELPERS}
      ${WELLENWANNE_GLSL_WAVE_CORE}

      void main() {
        vec3 primaryCol, warmFringe, iceCore;
        wellenwannePalette(uStageRig, uColorTint, uColorTintStrength, primaryCol, warmFringe, iceCore);

        int idx = clamp(vInstanceId, 0, 7);
        vec4 td = uTransducerData[idx];
        float bK = td.x;
        float trK = td.y;

        vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));
        vec3 L = safeNormalize(vec3(0.4, 0.9, 0.35), vec3(0.0, 1.0, 0.0));
        vec3 H = safeNormalize(L + V, N);

        float ndv = max(0.0, dot(N, V));
        float fresnel = 0.05 + 0.45 * safePow(1.0 - ndv, 4.2);
        float spec = safePow(max(0.0, dot(N, H)), 110.0);

        // Razor-thin cyan/ice-white LED status ring on collar pulsing on transients64
        float collarRing = exp(-sqr((vLocalPos.x - 0.56) * 60.0));
        float neckAO = 0.58 + 0.42 * smoothstep(0.24, 0.46, vLocalPos.x);
        float pulse = 0.14 + bK * 0.48 + trK * 1.45;
        vec3 metal = vec3(0.012, 0.018, 0.032) * neckAO + vec3(0.42, 0.52, 0.66) * (spec * 0.62 + fresnel * 0.24);
        vec3 ringCol = mix(primaryCol, iceCore, clamp(trK * 0.95, 0.0, 1.0));
        vec3 glow = min(ringCol * collarRing * pulse * 0.95, vec3(1.95));

        vec3 outCol = metal + glow;
        outCol = outCol / (vec3(1.0) + outCol * 0.40);
        fragColor = vec4(clampHdr(outCol), 1.0);
      }
    `,
  }));
  const pistonsMesh = new THREE.InstancedMesh(pistonGeo, pistonMat, WW_TRANSDUCER_COUNT);
  pistonsMesh.renderOrder = 1;
  disposables.push(pistonsMesh);

  const syncPistons = () => {
    for (let k = 0; k < WW_TRANSDUCER_COUNT; k++) {
      const theta = (k / WW_TRANSDUCER_COUNT) * TAU;
      const bK = transducerUniformArr[k].x;
      const trK = transducerUniformArr[k].y;
      const kick = trK * 0.11 + bK * 0.03;
      const rad = WW_TRANSDUCER_RADIUS - kick;
      _vecA.set(Math.cos(theta) * rad, 0.12, Math.sin(theta) * rad);
      _quatA.setFromAxisAngle(_yAxis, -theta);
      _scaleV.set(1, 1, 1);
      _mat4.compose(_vecA, _quatA, _scaleV);
      pistonsMesh.setMatrixAt(k, _mat4);
    }
    pistonsMesh.instanceMatrix.needsUpdate = true;
  };
  syncPistons();
  scene.add(pistonsMesh);

  // --- Draw 4: 384x384 (128x128 soft) Liquid-Mercury / Dark-Water Surface ---
  const waterGeo = track(new THREE.PlaneGeometry(11.6, 11.6, surfaceSegs, surfaceSegs));
  waterGeo.rotateX(-Math.PI * 0.5);

  const waterMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    uniforms: sharedUniforms,
    vertexShader: `
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uWaveAmplitude;
      uniform vec3 uBandMeans;
      uniform vec4 uTransducerData[8];

      out vec2 vXZ;
      out float vHeight;
      out float vLap;

      ${GLSL3_SAFETY_HELPERS}
      ${WELLENWANNE_GLSL_WAVE_CORE}

      void main() {
        vec2 p = position.xz;
        float ampScale = clamp(safeFloat(uWaveAmplitude, 1.0), 0.3, 2.0);
        vec4 w = evalWellenwanneBase(p, uTime, uPunchGroove, uBandMeans, uTransducerData);
        vec3 displaced = vec3(position.x, clamp(w.x * ampScale, -0.45, 0.45), position.z);
        vXZ = p;
        vHeight = displaced.y;
        vLap = w.w * ampScale;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vXZ;
      in float vHeight;
      in float vLap;
      out vec4 fragColor;

      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uWaveAmplitude;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;
      uniform vec3 uBandMeans;
      uniform vec4 uTransducerData[8];

      ${GLSL3_SAFETY_HELPERS}
      ${WELLENWANNE_GLSL_WAVE_CORE}

      void main() {
        float r = length(vXZ);
        if (r > 5.545) discard;

        vec3 primaryCol, warmFringe, iceCore;
        wellenwannePalette(uStageRig, uColorTint, uColorTintStrength, primaryCol, warmFringe, iceCore);

        // Razor-sharp per-pixel analytical partial-derivative normals
        float ampScale = clamp(safeFloat(uWaveAmplitude, 1.0), 0.3, 2.0);
        vec4 w = evalWellenwanneBase(vXZ, uTime, uPunchGroove, uBandMeans, uTransducerData);
        vec3 N = safeNormalize(vec3(-w.y * 1.15 * ampScale, 1.0, -w.z * 1.15 * ampScale), vec3(0.0, 1.0, 0.0));
        vec3 wp = vec3(vXZ.x, w.x * ampScale, vXZ.y);
        vec3 V = safeNormalize(cameraPosition - wp, vec3(0.0, 1.0, 0.0));
        vec3 R = reflect(-V, N);

        float ndv = clamp(dot(N, V), 0.0, 1.0);
        // Schlick Fresnel: transparent optical window into floor caustics -> silver grazing rim
        float fresnel = 0.04 + 0.62 * safePow(1.0 - ndv, 4.4);

        // Crisp darkroom gallery strip reflections on liquid surface
        float strip1 = exp(-sqr((R.y - 0.70) * 24.0)) * exp(-sqr((R.z - 0.10) * 3.2));
        float strip2 = exp(-sqr((R.y - 0.48) * 32.0)) * exp(-sqr((abs(R.x) - 0.54) * 5.2));
        float ringSoft = exp(-sqr((R.y - 0.28) * 22.0)) * exp(-sqr((length(R.xz) - 0.92) * 7.5));

        float specU = clamp(fract((atan(vXZ.y, vXZ.x) + 3.14159265) / 6.2831853), 0.0, 1.0);
        float rimTr = texture(uAudioSpectrumTex, vec2(specU, 0.5)).b;

        vec3 envLight = mix(vec3(0.58, 0.72, 0.90), iceCore * 0.56, 0.40) * (strip1 * 0.58 + strip2 * 0.36) * (0.55 + uPunchGroove * 0.45 + uFastTransient * 0.65)
                      + primaryCol * ringSoft * (0.10 + uPunchGroove * 0.24 + uFastTransient * 0.32);

        // Meniscus hairline + luminous capillary crest sparkle over transparent troughs
        float meniscus = smoothstep(5.36, 5.54, r);
        float crest = clamp(safePow(max(0.0, -w.w * ampScale * 0.14 - 0.14), 1.85), 0.0, 1.15);
        vec3 deepTrough = vec3(0.0014, 0.0036, 0.0080);
        vec3 crestGlint = mix(primaryCol, iceCore, 0.58) * crest * (0.18 + uPunchGroove * 0.26 + uFastTransient * 0.58 + rimTr * 0.36);
        vec3 rimGlow = mix(primaryCol, warmFringe, 0.22) * meniscus * (0.08 + uFastTransient * 0.24 + rimTr * 0.24);

        vec3 surfCol = deepTrough * (1.0 - fresnel * 0.5)
                     + envLight * fresnel
                     + crestGlint
                     + rimGlow;
        surfCol = surfCol / (vec3(1.0) + surfCol * 0.42);

        // Reduced dark trough alpha so luminous floor caustics shine straight through clearly
        float alpha = clamp(0.07 + fresnel * 0.36 + crest * 0.16 + meniscus * 0.16, 0.06, 0.54);
        fragColor = vec4(clampHdr(surfCol), alpha);
      }
    `,
  }));
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.renderOrder = 2;
  scene.add(waterMesh);

  return {
    id: 'wellenwanne-caustics',
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 40,
    vFovDeg: 40,
    exposure: 0.88,
    chromatic: 0.0009,
    vignette: 0.20,
    grain: 0.008,
    anamorphic: 0.14,
    anamorphicTint: 0x52c8ff,
    bloom: { strength: 0.28, radius: 0.26, threshold: 1.38 },
    initialTime: 1.8,
    cameraConfig: { baseDist: 14.5, heroHalfWidth: 6.8, margin: 1.12, minFactor: 0.85, maxFactor: 1.45 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'wellenwanne-caustics',
      drawCalls: 4,
      surfaceSegments: surfaceSegs,
      transducerCount: WW_TRANSDUCER_COUNT,
      waveAmplitude: macroWaveAmp,
      causticDispersion: macroCausticDisp,
      transducerDrive: macroTransducerDrive,
      usesRaymarching: false,
      usesAnalyticalCaustics: true,
      stationaryCamera: true,
      cornerCrtProp: false,
    }),
    warmup() {},
    preRender() {},
    update({
      ballistics: b,
      camera,
      aspect = 16 / 9,
      dt = 1 / 60,
      audioData,
      stageRig = 0,
      colorTintHex = null,
      colorTintStrength = 0,
      macros = null,
    }) {
      const s = dsp.update(b, audioData, dt);
      const mv = macros || getMacroValues('cin3d-wellenwanne-caustics');
      macroWaveAmp = clamp(Number.isFinite(mv.waveAmplitude) ? mv.waveAmplitude : 1.0, 0.3, 2.0);
      macroCausticDisp = clamp(Number.isFinite(mv.causticDispersion) ? mv.causticDispersion : 1.0, 0.2, 2.0);
      macroTransducerDrive = clamp(Number.isFinite(mv.transducerDrive) ? mv.transducerDrive : 1.0, 0.3, 2.2);

      const summary = computeWellenwanneClusters(
        dsp.bands64, dsp.transients64, _wwBandClusters, _wwTrClusters
      );

      for (let k = 0; k < WW_TRANSDUCER_COUNT; k++) {
        transducerUniformArr[k].set(
          _wwBandClusters[k],
          clamp(_wwTrClusters[k] * macroTransducerDrive, 0.0, 2.2),
          clamp(summary.transducerKick * macroTransducerDrive, 0.0, 2.2),
          0
        );
      }
      bandMeansVec.set(summary.lowMean, summary.midMean, summary.highMean);
      syncPistons();

      const tintStr = clamp01(Number(colorTintStrength) || 0);
      if (colorTintHex && tintStr > 0.004) {
        sharedTint.set(colorTintHex);
      }

      sharedUniforms.uTime.value = s.time;
      sharedUniforms.uFastTransient.value = s.fastTransient;
      sharedUniforms.uPunchGroove.value = s.punchGroove;
      sharedUniforms.uMacroEnvelope.value = s.macroEnvelope;
      sharedUniforms.uStageRig.value = stageRig;
      sharedUniforms.uColorTintStrength.value = tintStr;
      sharedUniforms.uWaveAmplitude.value = macroWaveAmp;
      sharedUniforms.uCausticDispersion.value = macroCausticDisp;

      const framing = computeKineticCameraFraming(aspect, {
        heroHalfWidth: 6.85,
        heroHalfHeight: 4.55,
        vFovDeg: 40,
        margin: 1.12,
        minDist: 10.8,
        maxDist: 23.0,
      });

      // Stationary Studio Camera Lock (strictly a function of aspect only)
      const elevAngle = 0.64;
      const horizDist = framing.distance * Math.cos(elevAngle * 0.65);
      const camY = Math.max(3.8, framing.distance * Math.sin(elevAngle * 0.78));

      camera.position.set(0.0, camY, horizDist);
      _lookTarget.set(0, -0.18, 0);
      camera.lookAt(_lookTarget);

      return {
        anamorphic: 0.10 + s.fastTransient * 0.12,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// PURE-JS DETERMINISTIC HELPERS 2: XY VECTOR OSCILLOSCOPE
// ============================================================================

/**
 * Inverse beam-velocity phosphor dwell intensity.
 * Slower beam travel (smaller segment length) deposits proportionally brighter
 * phosphor charge, matching authentic analog electrostatic CRT electron beams.
 */
export function computeInverseDwellIntensity(segmentLength, gain = 0.045) {
  const safeLen = Number.isFinite(segmentLength) && segmentLength > 0 ? segmentLength : 0;
  const safeGain = Number.isFinite(gain) && gain > 0 ? gain : 0.045;
  return clamp(safeGain / (safeLen + 0.0035), 0.08, 6.2);
}

/**
 * Synthesizes a closed phase-space XY(Z) electron-beam trajectory plus inverse-dwell
 * intensity per vertex into `outXYZW` (Float32Array of length `pointCount * 4`).
 * - Live stereo `(timeL, timeR)` maps directly into phase space.
 * - Mono/silent/demo signals blend smoothly with 90-degree quadrature harmonic-ratio
 *   3D Lissajous torus knots (3:4, 5:4, 5:7) modulated by `bands64` & `transients64`.
 */
export function synthesizeXyVectorTrajectory({
  timeL = null,
  timeR = null,
  bands64 = null,
  transients64 = null,
  simTime = 0,
  pointCount = 256,
  outXYZW = null,
} = {}) {
  const count = clamp(Math.floor(Number.isFinite(pointCount) ? pointCount : 256), 8, 8192);
  const out = outXYZW && outXYZW.length >= count * 4 ? outXYZW : new Float32Array(count * 4);
  const t = Number.isFinite(simTime) ? (simTime % 10000) : 0;

  let lowE = 0;
  let midE = 0;
  let highE = 0;
  let trPeak = 0;
  if (bands64 && bands64.length > 0) {
    const n = Math.min(64, bands64.length);
    for (let i = 0; i < n; i++) {
      const bv = safeArrSample(bands64, i);
      if (i < 16) lowE += bv;
      else if (i < 40) midE += bv;
      else highE += bv;
    }
    lowE /= 16;
    midE /= 24;
    highE /= 24;
  }
  if (transients64 && transients64.length > 0) {
    const n = Math.min(64, transients64.length);
    for (let i = 0; i < n; i++) {
      const tv = safeArrSample(transients64, i);
      if (tv > trPeak) trPeak = tv;
    }
  }

  // Analyze live stereo vs mono input RMS
  const lenL = timeL && timeL.length >= 8 ? timeL.length : 0;
  const lenR = timeR && timeR.length >= 8 ? timeR.length : 0;
  let rmsL = 0;
  let stereoDiffSq = 0;
  if (lenL > 0) {
    const stride = Math.max(1, Math.floor(lenL / 64));
    let nSamp = 0;
    for (let i = 0; i < lenL; i += stride) {
      const lv = safeSignedSample(timeL, i);
      rmsL += lv * lv;
      if (lenR > 0) {
        const rv = safeSignedSample(timeR, Math.min(lenR - 1, Math.floor((i / lenL) * lenR)));
        const d = lv - rv;
        stereoDiffSq += d * d;
      }
      nSamp++;
    }
    if (nSamp > 0) {
      rmsL = Math.sqrt(rmsL / nSamp);
      stereoDiffSq = Math.sqrt(stereoDiffSq / nSamp);
    }
  }

  const hasStereo = lenR > 0 && stereoDiffSq > 0.015;
  const stereoMix = hasStereo ? clamp01((stereoDiffSq - 0.012) * 12.0) : (rmsL > 0.018 ? clamp01(rmsL * 1.4) * 0.45 : 0.0);
  const knotMix = 1.0 - stereoMix * 0.90;

  // Smoothly crossfade across iconic Jerobeam Fenderson harmonic ratios: 3:4 -> 5:4 -> 5:7
  const morph = 0.5 + 0.5 * Math.sin(t * 0.16);
  const mA = clamp01(1.0 - morph * 2.0);
  const mB = clamp01(1.0 - Math.abs(morph - 0.5) * 2.0);
  const mC = clamp01(morph * 2.0 - 1.0);
  const ampScale = 1.40 + lowE * 0.14 + midE * 0.08 + trPeak * 0.10;
  const phaseDrift = t * (0.48 + lowE * 0.35);

  for (let i = 0; i < count; i++) {
    const f = i / count;
    const u = f * TAU;

    // 3:4 quadrature Lissajous knot
    const xA = Math.sin(3.0 * u + phaseDrift) * (0.82 + 0.18 * Math.cos(4.0 * u - t * 0.3));
    const yA = Math.sin(4.0 * u) * (0.82 + 0.18 * Math.sin(3.0 * u + t * 0.4));
    const zA = Math.cos(5.0 * u - phaseDrift * 0.7) * 0.58;

    // 5:4 harmonic torus braid
    const rB = 0.72 + 0.30 * Math.cos(5.0 * u + phaseDrift * 0.8);
    const xB = rB * Math.cos(4.0 * u - t * 0.22);
    const yB = rB * Math.sin(4.0 * u - t * 0.22);
    const zB = 0.62 * Math.sin(5.0 * u + phaseDrift * 0.8);

    // 5:7 intricate crystalline Lissajous lattice
    const rC = 0.68 + 0.34 * Math.cos(7.0 * u - phaseDrift * 0.6);
    const xC = rC * Math.sin(5.0 * u + t * 0.30);
    const yC = rC * Math.cos(7.0 * u - phaseDrift * 0.5);
    const zC = 0.64 * Math.sin(3.0 * u + 2.0 * phaseDrift);

    let kx = (xA * mA + xB * mB + xC * mC) * ampScale;
    let ky = (yA * mA + yB * mB + yC * mC) * ampScale;
    let kz = (zA * mA + zB * mB + zC * mC) * (0.78 + midE * 0.45 + trPeak * 0.40);

    // Subtle harmonic overtone ripple driven by spectral bins & transients64
    if (bands64 || transients64) {
      const bin = Math.floor(f * 64) % 64;
      const bVal = safeArrSample(bands64, bin);
      const trVal = safeArrSample(transients64, bin);
      const overtone = (bVal * 0.14 + trVal * 0.28 + highE * 0.10) * Math.sin(u * 13.0 - t * 6.5);
      kx += overtone * Math.cos(u * 2.0);
      ky += overtone * Math.sin(u * 2.0);
      kz += (trVal * 0.32 - bVal * 0.08) * Math.cos(u * 9.0 + t * 4.2);
    }

    // Live stereo XY (or Hilbert-synthesized quadrature R when mono)
    let sx = 0;
    let sy = 0;
    let sz = 0;
    if (lenL > 0 && stereoMix > 0.001) {
      const idxL = Math.min(lenL - 1, Math.floor(f * (lenL - 1)));
      sx = safeSignedSample(timeL, idxL) * 1.48;
      if (hasStereo) {
        const idxR = Math.min(lenR - 1, Math.floor(f * (lenR - 1)));
        sy = safeSignedSample(timeR, idxR) * 1.48;
      } else {
        let qSum = 0;
        for (let h = 0; h < HILBERT_OFFSETS_XY.length; h++) {
          const j = (idxL + HILBERT_OFFSETS_XY[h] + lenL) % lenL;
          qSum += safeSignedSample(timeL, j) * HILBERT_WEIGHTS_XY[h];
        }
        sy = qSum * 1.15;
      }
      sz = (sx * 0.32 - sy * 0.28) * Math.cos(u + t * 0.35);
    }

    const o = i * 4;
    out[o] = clamp(kx * knotMix + sx * stereoMix, XY_X_LO, XY_X_HI);
    out[o + 1] = clamp(ky * knotMix + sy * stereoMix, XY_X_LO, XY_X_HI);
    out[o + 2] = clamp(kz * knotMix + sz * stereoMix, XY_Z_LO, XY_Z_HI);
    out[o + 3] = 1.0;
  }

  // Second pass: inverse beam-velocity phosphor dwell intensity
  const gain = 0.045 * (256.0 / count);
  for (let i = 0; i < count; i++) {
    const o0 = i * 4;
    const o1 = ((i + 1) % count) * 4;
    const dx = out[o1] - out[o0];
    const dy = out[o1 + 1] - out[o0 + 1];
    const dz = (out[o1 + 2] - out[o0 + 2]) * 0.35;
    const segLen = Math.sqrt(dx * dx + dy * dy + dz * dz);
    out[o0 + 3] = computeInverseDwellIntensity(segLen, gain);
  }

  return out;
}

// Smooth zero-GC periodic Catmull-Rom interpolation from 256 control points -> 4,096 micro-segments
function interpolateAndPackTrace4096(ctrlBuf, fineBuf, traceData) {
  const n = XY_CTRL_POINTS;
  for (let i = 0; i < n; i++) {
    const i0 = ((i - 1 + n) % n) * 4;
    const i1 = i * 4;
    const i2 = ((i + 1) % n) * 4;
    const i3 = ((i + 2) % n) * 4;

    const p0x = ctrlBuf[i0]; const p0y = ctrlBuf[i0 + 1]; const p0z = ctrlBuf[i0 + 2];
    const p1x = ctrlBuf[i1]; const p1y = ctrlBuf[i1 + 1]; const p1z = ctrlBuf[i1 + 2];
    const p2x = ctrlBuf[i2]; const p2y = ctrlBuf[i2 + 1]; const p2z = ctrlBuf[i2 + 2];
    const p3x = ctrlBuf[i3]; const p3y = ctrlBuf[i3 + 1]; const p3z = ctrlBuf[i3 + 2];

    for (let s = 0; s < XY_SUBSTEPS; s++) {
      const u = s / XY_SUBSTEPS;
      const u2 = u * u;
      const u3 = u2 * u;

      const x = 0.5 * (
        (2.0 * p1x) +
        (-p0x + p2x) * u +
        (2.0 * p0x - 5.0 * p1x + 4.0 * p2x - p3x) * u2 +
        (-p0x + 3.0 * p1x - 3.0 * p2x + p3x) * u3
      );
      const y = 0.5 * (
        (2.0 * p1y) +
        (-p0y + p2y) * u +
        (2.0 * p0y - 5.0 * p1y + 4.0 * p2y - p3y) * u2 +
        (-p0y + 3.0 * p1y - 3.0 * p2y + p3y) * u3
      );
      const z = 0.5 * (
        (2.0 * p1z) +
        (-p0z + p2z) * u +
        (2.0 * p0z - 5.0 * p1z + 4.0 * p2z - p3z) * u2 +
        (-p0z + 3.0 * p1z - 3.0 * p2z + p3z) * u3
      );

      const fo = (i * XY_SUBSTEPS + s) * 4;
      fineBuf[fo] = clamp(x, XY_X_LO, XY_X_HI);
      fineBuf[fo + 1] = clamp(y, XY_X_LO, XY_X_HI);
      fineBuf[fo + 2] = clamp(z, XY_Z_LO, XY_Z_HI);
    }
  }

  const row1Offset = XY_SEG_COUNT * 4;
  for (let k = 0; k < XY_SEG_COUNT; k++) {
    const o0 = k * 4;
    const o1 = ((k + 1) & (XY_SEG_COUNT - 1)) * 4;
    const dx = fineBuf[o1] - fineBuf[o0];
    const dy = fineBuf[o1 + 1] - fineBuf[o0 + 1];
    const dz = (fineBuf[o1 + 2] - fineBuf[o0 + 2]) * 0.35;
    const segLen = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const dwell = computeInverseDwellIntensity(segLen, 0.0058);

    encode16(traceData, o0, fineBuf[o0], XY_X_LO, XY_X_HI);
    encode16(traceData, o0 + 2, fineBuf[o0 + 1], XY_X_LO, XY_X_HI);
    encode16(traceData, row1Offset + o0, fineBuf[o0 + 2], XY_Z_LO, XY_Z_HI);
    encode16(traceData, row1Offset + o0 + 2, dwell, XY_DWELL_LO, XY_DWELL_HI);
  }
}

const OSCILLOSCOPE_PALETTE_GLSL = `
void scopePalette(
  float rig,
  vec3 tintCol,
  float tintStr,
  out vec3 phosphorA,
  out vec3 phosphorB,
  out vec3 coreCol
) {
  if (rig > 0.5 && rig < 1.5) {
    // Stage Rig 1: Classic P39 / Amber Tektronix
    phosphorA = vec3(1.55, 0.92, 0.16);
    phosphorB = vec3(1.45, 0.42, 0.10);
    coreCol = vec3(1.92, 1.72, 1.24);
  } else if (rig > 1.5 && rig < 2.5) {
    // Stage Rig 2: P11 Photographic Blue
    phosphorA = vec3(0.26, 0.68, 1.85);
    phosphorB = vec3(0.68, 0.38, 1.75);
    coreCol = vec3(1.52, 1.74, 2.05);
  } else if (rig > 2.5) {
    // Stage Rig 3: Laboratory Silver-Cyan
    phosphorA = vec3(0.46, 1.42, 1.82);
    phosphorB = vec3(0.76, 1.08, 1.52);
    coreCol = vec3(1.75, 1.88, 2.02);
  } else {
    // Stage Rig 0: P31 Emerald (#34f5a6) / P45 Cyan (#5ce1ff)
    phosphorA = vec3(0.20, 1.62, 1.02);
    phosphorB = vec3(0.32, 1.32, 1.78);
    coreCol = vec3(1.56, 1.96, 1.82);
  }
  if (tintStr > 0.004) {
    phosphorA = applyLuminanceTint(phosphorA, tintCol, tintStr);
    phosphorB = applyLuminanceTint(phosphorB, tintCol, tintStr);
    coreCol = applyLuminanceTint(coreCol, tintCol, tintStr);
  }
}
`;

// Dynamic zero-GC periodic Hermite / Catmull-Rom interpolation packing into a MAX_TEX_W=2048 texture
const XY_TEX_W = 2048;
function interpolateAndPackTraceDynamic(ctrlBuf, fineBuf, traceData, segCount, substeps) {
  const n = XY_CTRL_POINTS;
  for (let i = 0; i < n; i++) {
    const i0 = ((i - 1 + n) % n) * 4;
    const i1 = i * 4;
    const i2 = ((i + 1) % n) * 4;
    const i3 = ((i + 2) % n) * 4;

    const p0x = ctrlBuf[i0]; const p0y = ctrlBuf[i0 + 1]; const p0z = ctrlBuf[i0 + 2];
    const p1x = ctrlBuf[i1]; const p1y = ctrlBuf[i1 + 1]; const p1z = ctrlBuf[i1 + 2];
    const p2x = ctrlBuf[i2]; const p2y = ctrlBuf[i2 + 1]; const p2z = ctrlBuf[i2 + 2];
    const p3x = ctrlBuf[i3]; const p3y = ctrlBuf[i3 + 1]; const p3z = ctrlBuf[i3 + 2];

    for (let s = 0; s < substeps; s++) {
      const u = s / substeps;
      const u2 = u * u;
      const u3 = u2 * u;

      const x = 0.5 * (
        (2.0 * p1x) +
        (-p0x + p2x) * u +
        (2.0 * p0x - 5.0 * p1x + 4.0 * p2x - p3x) * u2 +
        (-p0x + 3.0 * p1x - 3.0 * p2x + p3x) * u3
      );
      const y = 0.5 * (
        (2.0 * p1y) +
        (-p0y + p2y) * u +
        (2.0 * p0y - 5.0 * p1y + 4.0 * p2y - p3y) * u2 +
        (-p0y + 3.0 * p1y - 3.0 * p2y + p3y) * u3
      );
      const z = 0.5 * (
        (2.0 * p1z) +
        (-p0z + p2z) * u +
        (2.0 * p0z - 5.0 * p1z + 4.0 * p2z - p3z) * u2 +
        (-p0z + 3.0 * p1z - 3.0 * p2z + p3z) * u3
      );

      const fo = (i * substeps + s) * 4;
      fineBuf[fo] = clamp(x, XY_X_LO, XY_X_HI);
      fineBuf[fo + 1] = clamp(y, XY_X_LO, XY_X_HI);
      fineBuf[fo + 2] = clamp(z, XY_Z_LO, XY_Z_HI);
    }
  }

  const rowsPerField = Math.max(1, Math.ceil(segCount / XY_TEX_W));
  const row1TexOffset = rowsPerField * XY_TEX_W * 4;
  const mask = segCount - 1;
  const dwellGain = 0.0058 * (4096.0 / segCount);
  for (let k = 0; k < segCount; k++) {
    const o0 = k * 4;
    const o1 = ((k + 1) & mask) * 4;
    const dx = fineBuf[o1] - fineBuf[o0];
    const dy = fineBuf[o1 + 1] - fineBuf[o0 + 1];
    const dz = (fineBuf[o1 + 2] - fineBuf[o0 + 2]) * 0.35;
    const segLen = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const dwell = computeInverseDwellIntensity(segLen, dwellGain);

    encode16(traceData, o0, fineBuf[o0], XY_X_LO, XY_X_HI);
    encode16(traceData, o0 + 2, fineBuf[o0 + 1], XY_X_LO, XY_X_HI);
    encode16(traceData, row1TexOffset + o0, fineBuf[o0 + 2], XY_Z_LO, XY_Z_HI);
    encode16(traceData, row1TexOffset + o0 + 2, dwell, XY_DWELL_LO, XY_DWELL_HI);
  }
}

// ============================================================================
// SCENE 2: XY VECTOR OSCILLOSCOPE (`cin3d-xy-vector-oscilloscope`)
// 16,384 Hermite Micro-Segments (2,048 soft) + Dual-FBO HalfFloat P31/P45
// Temporal Phosphor Persistence Buffer + Stationary Studio Camera Lock
// ============================================================================
export function buildXyVectorOscilloscopeScene(scene, _library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  const isSoft = Boolean(options.isSoftwareGl);
  const hdrFloatSupported = options.hdrFloatSupported !== false;
  const segCount = isSoft ? 2048 : 16384;
  const substeps = Math.max(1, Math.floor(segCount / XY_CTRL_POINTS));
  const rowsPerField = Math.max(1, Math.ceil(segCount / XY_TEX_W));
  const texHeight = rowsPerField * 2;
  const segMask = segCount - 1;
  const segWeightScale = 4096.0 / segCount;

  scene.background = new THREE.Color(0x020608);
  scene.fog = null;

  const dsp = track(createSoundArtDspPack());
  const sharedTint = new THREE.Color(0x34f5a6);

  // Pre-allocated zero-GC trajectory buffers packed cleanly into 2048 x (2*rowsPerField) RGBA8
  const ctrlBuf = new Float32Array(XY_CTRL_POINTS * 4);
  const fineBuf = new Float32Array(segCount * 4);
  const traceData = new Uint8Array(XY_TEX_W * texHeight * 4);
  const traceTex = track(new THREE.DataTexture(
    traceData, XY_TEX_W, texHeight, THREE.RGBAFormat, THREE.UnsignedByteType
  ));
  traceTex.minFilter = THREE.NearestFilter;
  traceTex.magFilter = THREE.NearestFilter;
  traceTex.wrapS = THREE.ClampToEdgeWrapping;
  traceTex.wrapT = THREE.ClampToEdgeWrapping;
  traceTex.generateMipmaps = false;
  traceTex.colorSpace = THREE.NoColorSpace;

  synthesizeXyVectorTrajectory({
    simTime: 1.4,
    pointCount: XY_CTRL_POINTS,
    outXYZW: ctrlBuf,
  });
  interpolateAndPackTraceDynamic(ctrlBuf, fineBuf, traceData, segCount, substeps);
  traceTex.needsUpdate = true;

  // --- Dual-FBO HalfFloat Temporal Phosphor Persistence Buffer (P31 emerald / P45 cyan) ---
  const persistW = isSoft ? 512 : 1024;
  const persistH = isSoft ? 320 : 640;
  const rtType = hdrFloatSupported ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const persistOpts = {
    type: rtType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
  };
  let persistRead = track(new THREE.WebGLRenderTarget(persistW, persistH, persistOpts));
  let persistWrite = track(new THREE.WebGLRenderTarget(persistW, persistH, persistOpts));
  let persistCleared = false;

  const sharedUniforms = {
    uAudioSpectrumTex: { value: dsp.texture },
    uTraceTex: { value: traceTex },
    uPersistTex: { value: persistRead.texture },
    uTime: { value: 1.4 },
    uFastTransient: { value: 0 },
    uPunchGroove: { value: 0 },
    uMacroEnvelope: { value: 0.25 },
    uStageRig: { value: 0 },
    uColorTint: { value: sharedTint },
    uColorTintStrength: { value: 0 },
  };

  // Offscreen persistence fade + additive beam stamp scenes
  const persistFadeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const persistFadeGeo = track(new THREE.PlaneGeometry(2, 2));
  const persistFadeMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uPrevTex: { value: persistRead.texture },
      uDecayEmerald: { value: 0.88 },
      uDecayCyan: { value: 0.72 },
    },
    vertexShader: `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      uniform sampler2D uPrevTex;
      uniform float uDecayEmerald;
      uniform float uDecayCyan;
      out vec4 fragColor;
      void main() {
        vec4 prev = texture(uPrevTex, vUv);
        // P31 emerald lingers longer on G; P45 cyan core decays faster on B/R
        vec3 decayed = vec3(prev.r * uDecayCyan, prev.g * uDecayEmerald, prev.b * (uDecayCyan * 1.08));
        decayed = max(vec3(0.0), decayed - 0.0018);
        fragColor = vec4(min(decayed, vec3(8.0)), 1.0);
      }
    `,
  }));
  const persistFadeScene = new THREE.Scene();
  const persistFadeQuad = new THREE.Mesh(persistFadeGeo, persistFadeMat);
  persistFadeQuad.frustumCulled = false;
  persistFadeScene.add(persistFadeQuad);

  const persistBeamCam = new THREE.OrthographicCamera(-5.0, 5.0, 3.1, -3.1, 0.1, 10.0);
  persistBeamCam.position.set(0, 0.15, 4.0);
  persistBeamCam.lookAt(0, 0.15, 0);
  const persistBeamScene = new THREE.Scene();

  // --- Shared Hermite Capsule-SDF Beam Material Builder ---
  function makeBeamMaterial(gainScale) {
    return track(new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: sharedUniforms,
      vertexShader: `
        uniform sampler2D uTraceTex;
        uniform sampler2D uAudioSpectrumTex;
        uniform float uTime;
        uniform float uFastTransient;
        uniform float uPunchGroove;

        out vec2 vFragP;
        out float vSegLen;
        out float vDwell;
        out float vPhaseU;
        out float vPad;
        out float vTrBin;

        ${GLSL3_SAFETY_HELPERS}

        float dec16(vec2 rg, float lo, float hi) {
          float hiB = floor(rg.x * 255.0 + 0.5);
          float loB = floor(rg.y * 255.0 + 0.5);
          return mix(lo, hi, (hiB * 256.0 + loB) / 65535.0);
        }

        vec3 loadPoint(int idx, out float dwellOut) {
          int col = idx & 2047;
          int row = idx >> 11;
          vec4 r0 = texelFetch(uTraceTex, ivec2(col, row), 0);
          vec4 r1 = texelFetch(uTraceTex, ivec2(col, row + ${rowsPerField}), 0);
          float x = dec16(r0.rg, ${XY_X_LO.toFixed(2)}, ${XY_X_HI.toFixed(2)});
          float y = dec16(r0.ba, ${XY_X_LO.toFixed(2)}, ${XY_X_HI.toFixed(2)});
          float z = dec16(r1.rg, ${XY_Z_LO.toFixed(2)}, ${XY_Z_HI.toFixed(2)});
          dwellOut = dec16(r1.ba, ${XY_DWELL_LO.toFixed(2)}, ${XY_DWELL_HI.toFixed(2)});
          return vec3(x * 2.24, y * 1.24 + 0.15, z * 0.72 + 0.30);
        }

        void main() {
          int i0 = gl_InstanceID & ${segMask};
          int i1 = (gl_InstanceID + 1) & ${segMask};
          float phaseU = float(i0) / ${segCount.toFixed(1)};

          float d0 = 1.0;
          float d1 = 1.0;
          vec3 p0 = loadPoint(i0, d0);
          vec3 p1 = loadPoint(i1, d1);

          vec3 sp = texture(uAudioSpectrumTex, vec2(phaseU, 0.5)).rgb;
          float whipAmp = sp.b * (0.09 + 0.12 * uFastTransient);
          float whip0 = sin(phaseU * 251.327 + uTime * 22.0) * whipAmp;
          float whip1 = sin((phaseU + 1.0 / ${segCount.toFixed(1)}) * 251.327 + uTime * 22.0) * whipAmp;
          p0.xy += vec2(cos(phaseU * 6.28318), sin(phaseU * 6.28318)) * whip0;
          p1.xy += vec2(cos(phaseU * 6.28318), sin(phaseU * 6.28318)) * whip1;

          vec3 mid = 0.5 * (p0 + p1);
          vec3 dirRaw = p1 - p0;
          float segLen = length(dirRaw);
          vec3 dir = segLen > 1e-5 ? (dirRaw / segLen) : vec3(1.0, 0.0, 0.0);

          vec3 toCam = safeNormalize(cameraPosition - mid, vec3(0.0, 0.0, 1.0));
          vec3 perp = safeNormalize(cross(toCam, dir), vec3(0.0, 1.0, 0.0));

          float dwell = 0.5 * (d0 + d1);
          float pad = 0.026 + 0.010 * clamp(dwell * 0.22, 0.0, 1.0) + 0.008 * uFastTransient;

          float localX = position.x * (segLen + pad * 2.0);
          float localY = position.y * (pad * 2.0);
          vec3 wp = mid + dir * localX + perp * localY;

          vFragP = vec2(localX, localY);
          vSegLen = segLen;
          vDwell = dwell;
          vPhaseU = phaseU;
          vPad = pad;
          vTrBin = sp.b;

          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        in vec2 vFragP;
        in float vSegLen;
        in float vDwell;
        in float vPhaseU;
        in float vPad;
        in float vTrBin;
        out vec4 fragColor;

        uniform float uTime;
        uniform float uFastTransient;
        uniform float uPunchGroove;
        uniform float uStageRig;
        uniform vec3 uColorTint;
        uniform float uColorTintStrength;

        ${GLSL3_SAFETY_HELPERS}
        ${OSCILLOSCOPE_PALETTE_GLSL}

        void main() {
          vec3 phosphorA, phosphorB, coreCol;
          scopePalette(uStageRig, uColorTint, uColorTintStrength, phosphorA, phosphorB, coreCol);

          vec2 a = vec2(-vSegLen * 0.5, 0.0);
          vec2 b = vec2(vSegLen * 0.5, 0.0);
          vec2 pa = vFragP - a;
          vec2 ba = b - a;
          float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
          float dist = length(pa - ba * h);

          float fw = max(0.0012, length(vec2(dFdx(dist), dFdy(dist))));
          float coreW = max(fw * 0.90, 0.0052 + 0.0018 * uFastTransient);
          float wingW = max(fw * 1.55, 0.0195 + 0.0075 * clamp(vDwell * 0.25, 0.0, 1.0));

          float core = exp(-sqr(dist / coreW));
          float wing = exp(-sqr(dist / wingW));

          float liveDwell = clamp(${(0.0058 * segWeightScale).toFixed(6)} / (max(0.0, vSegLen) + 0.0035), 0.08, 6.2);
          float dwellNorm = clamp(0.5 * (vDwell + liveDwell), 0.10, 6.2);

          float sweepDist = fract(uTime * 0.65 - vPhaseU);
          float sweepBoost = 0.62 + 0.58 * exp(-sweepDist * 4.5);

          float segWeight = clamp(vSegLen / max(0.006, vPad * 0.62), 0.04, 0.85) * ${Math.sqrt(segWeightScale).toFixed(4)};
          float inten = (0.48 + 0.24 * dwellNorm) * sweepBoost * (0.85 + uPunchGroove * 0.28 + uFastTransient * 0.55 + vTrBin * 0.65);

          vec3 wingTint = mix(phosphorA, phosphorB, 0.5 + 0.5 * sin(vPhaseU * 6.28318 + uTime * 0.6));
          vec3 col = (wingTint * wing * 0.38 + coreCol * core * 0.88) * inten * segWeight * ${gainScale.toFixed(4)};

          col = min(col, vec3(1.35));
          fragColor = vec4(clampHdr(col), 1.0);
        }
      `,
    }));
  }

  // --- Draw 1: Smoked-Glass Optical CRT Stage + Phosphor Persistence Composite + Etched AA Graticule ---
  const stageGeo = track(new THREE.PlaneGeometry(10.0, 6.2));
  const stageMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: true,
    uniforms: sharedUniforms,
    vertexShader: `
      out vec2 vUv;
      out vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      in vec3 vWorldPos;
      out vec4 fragColor;

      uniform sampler2D uAudioSpectrumTex;
      uniform sampler2D uPersistTex;
      uniform float uTime;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;

      ${GLSL3_SAFETY_HELPERS}
      ${OSCILLOSCOPE_PALETTE_GLSL}

      float sdRoundBox(vec2 p, vec2 b, float r) {
        vec2 q = abs(p) - b + vec2(r);
        return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;
      }

      float aaLine(float coord, float halfWidth) {
        float fw = max(1e-4, length(vec2(dFdx(coord), dFdy(coord))));
        return 1.0 - smoothstep(halfWidth - fw * 0.85, halfWidth + fw * 0.85, abs(coord));
      }

      void main() {
        vec3 phosphorA, phosphorB, coreCol;
        scopePalette(uStageRig, uColorTint, uColorTintStrength, phosphorA, phosphorB, coreCol);

        vec2 p = (vUv - 0.5) * vec2(10.0, 6.2);
        float dOuter = sdRoundBox(p, vec2(4.76, 2.86), 0.34);
        if (dOuter > 0.06) discard;

        float fwOuter = max(1e-4, length(vec2(dFdx(dOuter), dFdy(dOuter))));
        float alpha = 1.0 - smoothstep(-fwOuter, fwOuter, dOuter);

        float dInner = sdRoundBox(p, vec2(4.62, 2.72), 0.25);
        float bezelMask = smoothstep(-0.02, 0.02, dInner);
        float chamferEdge = exp(-sqr((dOuter + 0.05) * 26.0));
        float innerLip = exp(-sqr(dInner * 34.0));

        vec2 gUv = p / vec2(4.55, 2.65);
        vec3 glassN = safeNormalize(vec3(-gUv.x * 0.14, -gUv.y * 0.14, 1.0), vec3(0.0, 0.0, 1.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float fresnel = 0.04 + 0.40 * safePow(1.0 - clamp(dot(glassN, V), 0.0, 1.0), 3.6);
        float diagSweep = exp(-sqr((gUv.x * 0.65 + gUv.y * 0.85 - 0.34) * 4.4)) * 0.026;
        float topGlint = exp(-sqr((gUv.y - 0.84) * 16.0)) * exp(-sqr(gUv.x * 1.6)) * 0.048;

        // Etched precision optical graticule
        float gxMajor = aaLine(fract(p.x * 1.0 + 0.5) - 0.5, 0.0045);
        float gyMajor = aaLine(fract(p.y * 1.0 + 0.5) - 0.5, 0.0045);
        float axisX = aaLine(p.y, 0.0085);
        float axisY = aaLine(p.x, 0.0085);
        float subTickX = aaLine(fract(p.x * 5.0 + 0.5) - 0.5, 0.028) * aaLine(p.y, 0.065);
        float subTickY = aaLine(fract(p.y * 5.0 + 0.5) - 0.5, 0.028) * aaLine(p.x, 0.065);
        float rad = length(p);
        float polarRing1 = aaLine(rad - 1.5, 0.008);
        float polarRing2 = aaLine(rad - 2.4, 0.006);

        float specLow = texture(uAudioSpectrumTex, vec2(0.08, 0.5)).b;
        float gratFade = 1.0 - smoothstep(-0.25, 0.02, dInner);
        float graticule = (
          max(gxMajor, gyMajor) * 0.14 +
          max(axisX, axisY) * 0.28 +
          max(subTickX, subTickY) * 0.32 +
          max(polarRing1, polarRing2) * 0.18
        ) * gratFade;

        // Dual-FBO temporal phosphor persistence afterglow composited behind live glass
        vec3 afterglow = texture(uPersistTex, vUv).rgb * gratFade * 0.72;

        vec3 glassDeep = vec3(0.0007, 0.0019, 0.0026);
        vec3 rimTint = mix(phosphorA, phosphorB, 0.5);
        vec3 insideCol = glassDeep
                       + afterglow
                       + rimTint * graticule * (0.36 + uPunchGroove * 0.14 + uFastTransient * 0.18 + specLow * 0.16)
                       + mix(vec3(0.24, 0.36, 0.42), coreCol * 0.28, 0.20) * (diagSweep + topGlint + fresnel * 0.11)
                       + rimTint * innerLip * (0.10 + uFastTransient * 0.20);

        vec3 bezelCol = vec3(0.0065, 0.0082, 0.0115)
                      + vec3(0.22, 0.28, 0.34) * (chamferEdge * 0.45 + fresnel * 0.22)
                      + phosphorA * innerLip * (0.12 + uFastTransient * 0.18);

        vec3 outCol = mix(insideCol, bezelCol, bezelMask);
        fragColor = vec4(clampHdr(outCol), alpha);
      }
    `,
  }));
  const stageMesh = new THREE.Mesh(stageGeo, stageMat);
  stageMesh.position.set(0, 0.15, -0.35);
  stageMesh.renderOrder = 0;
  scene.add(stageMesh);

  // --- Draw 2: Phosphor Persistence Spill & Optical Backing Halo ---
  const haloGeo = track(new THREE.PlaneGeometry(9.2, 5.4));
  const haloMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: sharedUniforms,
    vertexShader: `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      out vec4 fragColor;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;
      ${GLSL3_SAFETY_HELPERS}
      ${OSCILLOSCOPE_PALETTE_GLSL}
      void main() {
        vec3 phosphorA, phosphorB, coreCol;
        scopePalette(uStageRig, uColorTint, uColorTintStrength, phosphorA, phosphorB, coreCol);

        vec2 p = (vUv - 0.5) * 2.0;
        float r2 = dot(p * vec2(0.88, 1.15), p * vec2(0.88, 1.15));
        float radial = exp(-r2 * 3.0);
        float specU = clamp(abs(p.x) * 0.9, 0.0, 1.0);
        vec3 sp = texture(uAudioSpectrumTex, vec2(specU, 0.5)).rgb;
        float energy = (0.035 + uPunchGroove * 0.055 + uFastTransient * 0.11 + sp.b * 0.09 + sp.r * 0.04) * 0.35;
        vec3 col = mix(phosphorA, phosphorB, clamp(0.5 + 0.5 * p.x, 0.0, 1.0)) * radial * energy;
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.position.set(0, 0.15, -0.32);
  haloMesh.renderOrder = 1;
  scene.add(haloMesh);

  // --- Draw 3: 16,384-Segment (2,048 soft) GPU-Instanced Analytical Hermite Electron Beam ---
  const segQuadGeo = track(new THREE.PlaneGeometry(1, 1));
  const beamMat = makeBeamMaterial(0.24);
  const beamMesh = new THREE.InstancedMesh(segQuadGeo, beamMat, segCount);
  _mat4.identity();
  for (let i = 0; i < segCount; i++) {
    beamMesh.setMatrixAt(i, _mat4);
  }
  beamMesh.instanceMatrix.needsUpdate = true;
  beamMesh.frustumCulled = false;
  beamMesh.renderOrder = 2;
  disposables.push(beamMesh);
  scene.add(beamMesh);

  // Persistence stamp mesh (shares geometry, renders into offscreen HalfFloat FBO)
  const beamPersistMat = makeBeamMaterial(0.22);
  const beamPersistMesh = new THREE.InstancedMesh(segQuadGeo, beamPersistMat, segCount);
  for (let i = 0; i < segCount; i++) {
    beamPersistMesh.setMatrixAt(i, _mat4);
  }
  beamPersistMesh.instanceMatrix.needsUpdate = true;
  beamPersistMesh.frustumCulled = false;
  disposables.push(beamPersistMesh);
  persistBeamScene.add(beamPersistMesh);

  // --- Draw 4: Darkroom Optical Bench Reflection Floor ---
  const floorGeo = track(new THREE.PlaneGeometry(46, 26));
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: sharedUniforms,
    vertexShader: `
      out vec2 vXZ;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vXZ;
      out vec4 fragColor;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;
      ${GLSL3_SAFETY_HELPERS}
      ${OSCILLOSCOPE_PALETTE_GLSL}
      void main() {
        vec3 phosphorA, phosphorB, coreCol;
        scopePalette(uStageRig, uColorTint, uColorTintStrength, phosphorA, phosphorB, coreCol);

        float specU = clamp((vXZ.x + 6.0) / 12.0, 0.0, 1.0);
        vec3 sp = texture(uAudioSpectrumTex, vec2(specU, 0.5)).rgb;

        float nearGlass = exp(-sqr((vXZ.y - 0.15) * 0.48)) * exp(-sqr(vXZ.x * 0.28));
        float brush = 0.94 + 0.06 * sin(vXZ.y * 44.0);
        float amp = 0.09 + uPunchGroove * 0.10 + uFastTransient * 0.18 + sp.b * 0.16 + sp.r * 0.08;

        vec3 base = vec3(0.0007, 0.0012, 0.0020) * brush;
        vec3 refl = mix(phosphorA, phosphorB, clamp(0.35 + 0.30 * specU, 0.0, 1.0)) * nearGlass * amp * 0.11;
        vec3 fadeEdge = mix(vec3(0.0006, 0.0011, 0.0024), base + refl, 1.0 - smoothstep(8.0, 19.0, length(vXZ)));
        fragColor = vec4(clampHdr(fadeEdge), 1.0);
      }
    `,
  }));
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.set(0, -3.15, 1.0);
  floorMesh.renderOrder = -1;
  scene.add(floorMesh);

  function stepPersistenceFbo(ren, dt) {
    if (!ren) return;
    const prevTarget = ren.getRenderTarget();
    const prevAutoClear = ren.autoClear;
    const prevTone = ren.toneMapping;
    ren.toneMapping = THREE.NoToneMapping;

    if (!persistCleared) {
      ren.autoClear = true;
      ren.setRenderTarget(persistRead);
      ren.clear();
      ren.setRenderTarget(persistWrite);
      ren.clear();
      persistCleared = true;
    }

    const safeDt = clamp(dt || 1 / 60, 0.002, 0.05);
    persistFadeMat.uniforms.uPrevTex.value = persistRead.texture;
    persistFadeMat.uniforms.uDecayEmerald.value = Math.exp(-safeDt * 4.2);
    persistFadeMat.uniforms.uDecayCyan.value = Math.exp(-safeDt * 8.6);

    ren.autoClear = true;
    ren.setRenderTarget(persistWrite);
    ren.render(persistFadeScene, persistFadeCam);

    // Stamp live beam additively over decayed afterglow
    ren.autoClear = false;
    ren.render(persistBeamScene, persistBeamCam);

    const tmp = persistRead;
    persistRead = persistWrite;
    persistWrite = tmp;
    sharedUniforms.uPersistTex.value = persistRead.texture;

    ren.toneMapping = prevTone;
    ren.autoClear = prevAutoClear;
    ren.setRenderTarget(prevTarget);
  }

  return {
    id: 'xy-vector-oscilloscope',
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 38,
    vFovDeg: 38,
    exposure: 0.90,
    chromatic: 0.0010,
    vignette: 0.28,
    grain: 0.009,
    anamorphic: 0.16,
    anamorphicTint: 0x38f2b2,
    bloom: { strength: 0.26, radius: 0.28, threshold: 1.38 },
    initialTime: 1.4,
    cameraConfig: { baseDist: 11.4, heroHalfWidth: 5.4, margin: 1.12, minFactor: 0.86, maxFactor: 1.45 },
    getFluidDebugTexture: () => persistRead.texture,
    getSceneMetrics: () => ({
      heroType: 'xy-vector-oscilloscope',
      drawCalls: 4,
      segmentCount: segCount,
      persistenceFboSize: `${persistW}x${persistH}`,
      usesDualFboPersistence: true,
      usesCapsuleSdf: true,
      usesInverseDwell: true,
      usesRaymarching: false,
      stationaryCamera: true,
      cornerCrtProp: false,
    }),
    warmup(ren) {
      if (ren) stepPersistenceFbo(ren, 1 / 60);
    },
    preRender(ren, _cam, ctx = {}) {
      if (ren) stepPersistenceFbo(ren, ctx.dt ?? 1 / 60);
    },
    update({
      ballistics: b,
      camera,
      aspect = 16 / 9,
      dt = 1 / 60,
      audioData,
      stageRig = 0,
      colorTintHex = null,
      colorTintStrength = 0,
    }) {
      const s = dsp.update(b, audioData, dt);

      const timeL = audioData?.timeL || audioData?.waveL || audioData?.timeMain || null;
      const timeR = audioData?.timeR || audioData?.waveR || null;

      synthesizeXyVectorTrajectory({
        timeL,
        timeR,
        bands64: dsp.bands64,
        transients64: dsp.transients64,
        simTime: s.time,
        pointCount: XY_CTRL_POINTS,
        outXYZW: ctrlBuf,
      });
      interpolateAndPackTraceDynamic(ctrlBuf, fineBuf, traceData, segCount, substeps);
      traceTex.needsUpdate = true;

      const tintStr = clamp01(Number(colorTintStrength) || 0);
      if (colorTintHex && tintStr > 0.004) {
        sharedTint.set(colorTintHex);
      }

      sharedUniforms.uTime.value = s.time;
      sharedUniforms.uFastTransient.value = s.fastTransient;
      sharedUniforms.uPunchGroove.value = s.punchGroove;
      sharedUniforms.uMacroEnvelope.value = s.macroEnvelope;
      sharedUniforms.uStageRig.value = stageRig;
      sharedUniforms.uColorTintStrength.value = tintStr;

      const framing = computeKineticCameraFraming(aspect, {
        heroHalfWidth: 5.45,
        heroHalfHeight: 3.65,
        vFovDeg: 38,
        margin: 1.12,
        minDist: 9.2,
        maxDist: 20.0,
      });

      // Stationary Studio Camera Lock (strictly a function of aspect only)
      camera.position.set(0.0, 0.25, framing.distance);
      _lookTarget.set(0, 0.15, 0.0);
      camera.lookAt(_lookTarget);

      return {
        anamorphic: 0.14 + s.fastTransient * 0.16,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}
