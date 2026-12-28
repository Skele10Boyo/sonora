// Sonora Cinema 3D — Pure-GPU Kinetic Reference Instruments (Track D)
// 1. cin3d-kinetic-curl-accelerator — 131,072 (512x256) GPU Ping-Pong FBO Curl Particle Accelerator
// 2. cin3d-cymatic-ferrofluid-plate — Analytical Chladni Standing-Wave & Rosensweig Ferrofluid Plate + 24,000 Grains
// 3. cin3d-deepweb-laser-matrix     — 64 Chrome Kinetic Spheres, 48 Collimated Lasers, 12 Fan Sheets & Wet-Slate Mirror
// 4. cin3d-ikeda-acoustic-pyro      — Pre-Fold dFdx/dFdy AA Barcode Wall + 64x24 (1,536-jet) Plasma Matrix + CFD Shear
// 5. cin3d-vector-highway           — Pure-GPU Vertex-Displaced Horizon Highway, AA Sunset Disc & Wet-Obsidian Specular
//
// Engineering invariants:
// - 100% NaN/Inf-safe GLSL3 shaders (clamp pow base >= 1e-5, safeNormalize, bad-float sanitize, HDR clamp [0, 22])
// - Strict edge0 < edge1 in every smoothstep() call
// - Ultra-low draw calls (<= 12 per scene), zero per-frame heap allocations, deterministic .dispose()
// - Zero corner green oscilloscope/CRT props; high-contrast #020308 obsidian void aesthetic
// - Isotropic 4:3 to 32:9 @ 5K framing via computeKineticCameraFraming()

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { NavierStokesSolver, detectFloatFluidSupport } from './fluid-solver.js';
import { createPlanarReflection } from './planar-reflection.js';
import { getMacroValues } from './preset-macros.js';
import {
  getStudioSoftboxEnvMap,
  createChamferedBoxGeometry,
  createMachinedRingGeometry,
} from './pbr-surface-kit.js';

// ============================================================================
// SHARED ZERO-GC SCRATCH STATE & CONSTANTS
// ============================================================================
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quatA = new THREE.Quaternion();
const _scaleV = new THREE.Vector3();
const _colA = new THREE.Color();

const TAU = Math.PI * 2.0;

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// SHARED GLSL3 SAFETY & ANTI-NAN/INF GUARDS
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
`;

// Shared analytical 3D divergence-free curl turbulence (matches computeCurlTurbulenceVector in JS!)
// Derived analytically from vector potential Psi(x,y,z,t) so div(curl(Psi)) === 0 exactly.
const GLSL3_CURL_FIELD = `
vec3 curlTurbulence(vec3 p, float t) {
  float s = 0.28;
  float x = p.x * s;
  float y = p.y * s;
  float z = p.z * s;

  // Partial derivatives of:
  // Psi.x = sin(y + 0.52*t) + 0.55*cos(z - 0.37*t + 1.1) + 0.30*sin(1.9*y - 0.8*z + 0.71*t)
  // Psi.y = sin(z + 0.44*t + 0.7) + 0.55*cos(x - 0.41*t + 2.3) + 0.30*sin(1.9*z - 0.8*x - 0.63*t)
  // Psi.z = sin(x + 0.49*t + 1.9) + 0.55*cos(y - 0.33*t + 0.4) + 0.30*sin(1.9*x - 0.8*y + 0.57*t)
  float dPx_dy = cos(y + 0.52 * t) + 0.57 * cos(1.9 * y - 0.8 * z + 0.71 * t);
  float dPx_dz = -0.55 * sin(z - 0.37 * t + 1.1) - 0.24 * cos(1.9 * y - 0.8 * z + 0.71 * t);

  float dPy_dz = cos(z + 0.44 * t + 0.7) + 0.57 * cos(1.9 * z - 0.8 * x - 0.63 * t);
  float dPy_dx = -0.55 * sin(x - 0.41 * t + 2.3) - 0.24 * cos(1.9 * z - 0.8 * x - 0.63 * t);

  float dPz_dx = cos(x + 0.49 * t + 1.9) + 0.57 * cos(1.9 * x - 0.8 * y + 0.57 * t);
  float dPz_dy = -0.55 * sin(y - 0.33 * t + 0.4) - 0.24 * cos(1.9 * x - 0.8 * y + 0.57 * t);

  return safeVec3(vec3(
    dPz_dy - dPy_dz,
    dPx_dz - dPz_dx,
    dPy_dx - dPx_dy
  ));
}
`;

// ============================================================================
// PURE NODE-TESTABLE PHYSICS, DSP & FRAMING HELPERS (ZERO DOM)
// ============================================================================

/**
 * Exact analytical 3D divergence-free curl turbulence field v = curl(Psi(x,y,z,t)).
 * Divergence (dvx/dx + dvy/dy + dvz/dz) is mathematically identically zero.
 */
export function computeCurlTurbulenceVector(x = 0, y = 0, z = 0, t = 0) {
  const s = 0.28;
  const px = (Number.isFinite(x) ? x : 0) * s;
  const py = (Number.isFinite(y) ? y : 0) * s;
  const pz = (Number.isFinite(z) ? z : 0) * s;
  const pt = Number.isFinite(t) ? t : 0;

  const dPx_dy = Math.cos(py + 0.52 * pt) + 0.57 * Math.cos(1.9 * py - 0.8 * pz + 0.71 * pt);
  const dPx_dz = -0.55 * Math.sin(pz - 0.37 * pt + 1.1) - 0.24 * Math.cos(1.9 * py - 0.8 * pz + 0.71 * pt);

  const dPy_dz = Math.cos(pz + 0.44 * pt + 0.7) + 0.57 * Math.cos(1.9 * pz - 0.8 * px - 0.63 * pt);
  const dPy_dx = -0.55 * Math.sin(px - 0.41 * pt + 2.3) - 0.24 * Math.cos(1.9 * pz - 0.8 * px - 0.63 * pt);

  const dPz_dx = Math.cos(px + 0.49 * pt + 1.9) + 0.57 * Math.cos(1.9 * px - 0.8 * py + 0.57 * pt);
  const dPz_dy = -0.55 * Math.sin(py - 0.33 * pt + 0.4) - 0.24 * Math.cos(1.9 * px - 0.8 * py + 0.57 * pt);

  const vx = dPz_dy - dPy_dz;
  const vy = dPx_dz - dPz_dx;
  const vz = dPy_dx - dPx_dy;
  const speed = Math.hypot(vx, vy, vz);

  return { x: vx, y: vy, z: vz, speed };
}

/**
 * Exact 2D square-plate Chladni standing-wave eigenfunction:
 *   Phi(x, z; n, m) = cos(n*pi*x)*cos(m*pi*z) - cos(m*pi*x)*cos(n*pi*z)
 * Vanishes along nodal symmetry diagonals (x = +-z) and for degenerate modes (n = m).
 */
export function computeChladniEigenvalue(x = 0, z = 0, n = 2, m = 5) {
  const px = Number.isFinite(x) ? clamp(x, -2.0, 2.0) : 0;
  const pz = Number.isFinite(z) ? clamp(z, -2.0, 2.0) : 0;
  const ni = Number.isFinite(n) ? n : 2;
  const mi = Number.isFinite(m) ? m : 5;
  return (
    Math.cos(ni * Math.PI * px) * Math.cos(mi * Math.PI * pz)
    - Math.cos(mi * Math.PI * px) * Math.cos(ni * Math.PI * pz)
  );
}

const CHLADNI_MODES = Object.freeze([
  Object.freeze([1, 2]),
  Object.freeze([2, 3]),
  Object.freeze([1, 4]),
  Object.freeze([2, 5]),
  Object.freeze([3, 4]),
  Object.freeze([3, 5]),
  Object.freeze([4, 7]),
  Object.freeze([5, 7]),
  Object.freeze([3, 8]),
  Object.freeze([5, 8]),
]);

/**
 * Selects adjacent harmonic Chladni nodal mode pairs (n, m) -> (nNext, mNext)
 * dynamically driven by spectral centroid and bass energy.
 */
export function selectChladniMode(centroid = 0.5, bass = 0.3) {
  const c = clamp01(centroid);
  const b = clamp01(bass);
  const scaled = clamp01(c * 0.78 + b * 0.22) * (CHLADNI_MODES.length - 1);
  const idx = Math.min(CHLADNI_MODES.length - 2, Math.max(0, Math.floor(scaled)));
  const morph = clamp01(scaled - idx);
  const pairA = CHLADNI_MODES[idx];
  const pairB = CHLADNI_MODES[idx + 1];
  return {
    modeIndex: idx,
    n: pairA[0],
    m: pairA[1],
    nNext: pairB[0],
    mNext: pairB[1],
    morph,
  };
}

/**
 * Advances suspended kinetic optical sphere positions & velocities in-place
 * using damped harmonic spring physics + instantaneous transient impulse whips.
 * Zero allocations; clamps velocities and bounds strictly against NaN/blow-up.
 */
export function stepLaserNodeSprings(pos, vel, targets, dt = 1 / 60, transient = 0) {
  const count = Math.min(
    Math.floor((pos?.length || 0) / 3),
    Math.floor((vel?.length || 0) / 3),
    Math.floor((targets?.length || 0) / 3)
  );
  if (count <= 0) {
    return { count: 0, maxSpeed: 0, meanDisplacement: 0, kineticEnergy: 0 };
  }

  const safeDt = clamp(Number.isFinite(dt) ? dt : 1 / 60, 0.0005, 0.05);
  const isPerNodeTr = Array.isArray(transient) || ArrayBuffer.isView(transient);
  const trLen = isPerNodeTr ? transient.length : 0;
  const scalarTr = isPerNodeTr ? 0 : clamp01(transient);
  const maxSpeedCap = 26.0;

  let maxSpeed = 0;
  let dispSum = 0;
  let energySum = 0;

  for (let i = 0; i < count; i++) {
    const tr = isPerNodeTr
      ? (trLen > 0 ? clamp01(transient[i % trLen]) : 0)
      : scalarTr;
    const stiffness = 36.0 + tr * 32.0;
    const damping = 5.8 + (1.0 - tr) * 1.4;
    const dampFactor = Math.exp(-damping * safeDt);

    const o = i * 3;
    let px = Number.isFinite(pos[o]) ? pos[o] : 0;
    let py = Number.isFinite(pos[o + 1]) ? pos[o + 1] : 4.5;
    let pz = Number.isFinite(pos[o + 2]) ? pos[o + 2] : 0;

    let vx = Number.isFinite(vel[o]) ? vel[o] : 0;
    let vy = Number.isFinite(vel[o + 1]) ? vel[o + 1] : 0;
    let vz = Number.isFinite(vel[o + 2]) ? vel[o + 2] : 0;

    const tx = Number.isFinite(targets[o]) ? targets[o] : px;
    const ty = Number.isFinite(targets[o + 1]) ? targets[o + 1] : py;
    const tz = Number.isFinite(targets[o + 2]) ? targets[o + 2] : pz;

    const dx = tx - px;
    const dy = ty - py;
    const dz = tz - pz;
    dispSum += Math.hypot(dx, dy, dz);

    // Damped spring acceleration + alternating phase transient impulse whip
    const phaseSign = (i & 1) === 0 ? 1.0 : -1.0;
    const rowWave = Math.sin(i * 0.73) * tr * 18.0;
    const kickY = tr * (14.0 + 10.0 * Math.cos(i * 0.41)) * phaseSign;
    const kickZ = rowWave * 0.55;

    vx = (vx + dx * stiffness * safeDt) * dampFactor;
    vy = (vy + (dy * stiffness + kickY) * safeDt) * dampFactor;
    vz = (vz + (dz * stiffness + kickZ) * safeDt) * dampFactor;

    const speed = Math.hypot(vx, vy, vz);
    if (speed > maxSpeedCap) {
      const s = maxSpeedCap / speed;
      vx *= s;
      vy *= s;
      vz *= s;
    }

    px = clamp(px + vx * safeDt, -17.5, 17.5);
    py = clamp(py + vy * safeDt, 0.72, 9.5);
    pz = clamp(pz + vz * safeDt, -9.5, 7.5);

    pos[o] = px;
    pos[o + 1] = py;
    pos[o + 2] = pz;
    vel[o] = vx;
    vel[o + 1] = vy;
    vel[o + 2] = vz;

    const postSpeed = Math.hypot(vx, vy, vz);
    if (postSpeed > maxSpeed) maxSpeed = postSpeed;
    energySum += 0.5 * postSpeed * postSpeed;
  }

  return {
    count,
    maxSpeed,
    meanDisplacement: dispSum / count,
    kineticEnergy: energySum,
  };
}

/**
 * Pure telemetry & grid-activity summary for the 64x24 (1,536-jet) Ikeda Acoustic Pyro matrix.
 */
export function computeIkedaPyroGridMetrics(bands64, peaks64, transients64) {
  const cols = 64;
  const rows = 24;
  let energySum = 0;
  let peakMax = 0;
  let transientMax = 0;
  let transientSum = 0;
  let lowSum = 0;
  let midSum = 0;
  let highSum = 0;
  let weightedBin = 0;
  let activeJets = 0;

  for (let c = 0; c < cols; c++) {
    const b = clamp01(bands64 && c < bands64.length ? bands64[c] : 0);
    const p = clamp01(peaks64 && c < peaks64.length ? peaks64[c] : b);
    const tr = clamp01(transients64 && c < transients64.length ? transients64[c] : 0);

    energySum += b;
    weightedBin += c * b;
    transientSum += tr;
    if (p > peakMax) peakMax = p;
    if (tr > transientMax) transientMax = tr;

    if (c < 16) lowSum += b;
    else if (c < 40) midSum += b;
    else highSum += b;

    const colDrive = b * 0.72 + tr * 0.55;
    if (colDrive > 0.14) {
      // Standing-wave row occupancy proportional to band energy + transient pulse
      const litRows = Math.min(rows, Math.ceil((0.25 + colDrive * 0.95) * rows));
      activeJets += litRows;
    }
  }

  const meanEnergy = energySum / cols;
  const lowMean = lowSum / 16;
  const midMean = midSum / 24;
  const highMean = highSum / 24;
  const totalBand = Math.max(1e-4, lowMean + midMean + highMean);

  return {
    bandCount: cols,
    gridCols: cols,
    gridRows: rows,
    totalJets: cols * rows,
    meanEnergy,
    peakMax,
    transientMax,
    transientFlux: transientSum / cols,
    crestFactor: peakMax / Math.max(1e-4, meanEnergy),
    centroidBin: energySum > 1e-4 ? weightedBin / energySum : 0,
    activeJetRatio: activeJets / (cols * rows),
    spectralBalance: {
      low: lowMean / totalBand,
      mid: midMean / totalBand,
      high: highMean / totalBand,
    },
  };
}

/**
 * Isotropic aspect-adaptive framing helper covering 4:3 (1.333) through 32:9 (3.556 @ 5K).
 * Guarantees hero width & height remain fully uncropped with balanced panoramic margins.
 */
export function computeKineticCameraFraming(aspect = 16 / 9, {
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

function smoothstepJS(edge0, edge1, x) {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3.0 - 2.0 * t);
}

/**
 * Pure Node-testable surface function mirrored identically inside the
 * `cin3d-vector-highway` terrain/road vertex shader.
 * Keeps the central highway lane (|x| <= 5.2) strictly flat while lifting
 * flanking canyon ridges smoothly in response to `punchGroove`, `spectrumSample`,
 * and scrolling `time`.
 */
export function computeVectorHighwaySurface(x = 0, z = 0, time = 0, punchGroove = 0, spectrumSample = 0) {
  const px = Number.isFinite(x) ? x : 0;
  const pz = Number.isFinite(z) ? z : 0;
  const pt = Number.isFinite(time) ? time : 0;
  const pg = clamp01(punchGroove);
  const spec = clamp01(spectrumSample);

  const absX = Math.abs(px);
  const roadHalfWidth = 5.2;
  const isRoad = absX <= roadHalfWidth;
  const canyonMask = smoothstepJS(roadHalfWidth, 16.0, absX);
  const scrollZ = pz - pt * 18.0;

  let elevation = 0;
  if (canyonMask > 0) {
    const flankNorm = Math.min(1.0, Math.max(0.0, (absX - roadHalfWidth) / 36.0));
    const flankBase = flankNorm * flankNorm * 11.5;
    const wave1 = 0.5 + 0.5 * Math.sin(scrollZ * 0.115 + absX * 0.17);
    const wave2 = 0.5 + 0.5 * Math.cos(scrollZ * 0.24 - absX * 0.31 + 1.2);
    const ridgeDetail = (wave1 * 0.65 + wave2 * 0.35) * (3.2 + pg * 5.8 + spec * 4.4);
    const outerBoost = 0.72 + 0.58 * smoothstepJS(14.0, 42.0, absX);
    elevation = canyonMask * (flankBase + ridgeDetail * outerBoost);
  }

  const rawPhase = scrollZ * 0.085 + absX * 0.095;
  const chevronPhase = rawPhase - Math.floor(rawPhase);

  return {
    elevation,
    isRoad,
    canyonMask,
    chevronPhase,
  };
}

function sampleBinLinear(arr, u) {
  if (!arr || arr.length === 0) return 0;
  const len = arr.length;
  const f = clamp01(u) * len - 0.5;
  const i0 = clamp(Math.floor(f), 0, len - 1);
  const i1 = clamp(i0 + 1, 0, len - 1);
  const frac = clamp01(f - i0);
  return clamp01(arr[i0] || 0) * (1 - frac) + clamp01(arr[i1] || 0) * frac;
}

/**
 * Deterministic pure-JS twin of `cin3d-vector-highway` per-band `transients64`
 * response with steady-state `uFastTransient = 0` and `uPunchGroove = 0`.
 * Low (0..11) drives chevrons & curb rails, mid (12..39) sculpts per-Z ridge
 * elevation ripples, and high (40..63) modulates solar disc scanlines.
 */
export function evaluateVectorHighwayTransientResponse({
  wx = 24,
  wz = -48,
  scrollZ = 0,
  sunY = 18,
  bands64,
  transients64,
} = {}) {
  const safeWx = Number.isFinite(wx) ? wx : 24;
  const safeWz = Number.isFinite(wz) ? wz : -48;
  const safeScrollZ = Number.isFinite(scrollZ) ? scrollZ : 0;
  const safeSunY = Number.isFinite(sunY) ? sunY : 18;
  const absX = Math.abs(safeWx);
  const localScrollZ = safeWz - safeScrollZ;

  // Low-band transients64 (bins 0..11): 4-tap average at bins 1, 4, 7, 10
  const lowTr = 0.25 * (
    sampleBinLinear(transients64, 1.5 / 64.0) +
    sampleBinLinear(transients64, 4.5 / 64.0) +
    sampleBinLinear(transients64, 7.5 / 64.0) +
    sampleBinLinear(transients64, 10.5 / 64.0)
  );

  // Mid-band transients64 (bins 12..39): indexed by Z-distance slice
  const zBand = clamp01((14.0 - safeWz) / 184.0);
  const midU = (12.5 + (39.5 - 12.5) * zBand) / 64.0;
  const midTr = sampleBinLinear(transients64, midU);

  // High-band transients64 (bins 40..63): solar disc vertical strata + 3-tap peak
  const sunCenterY = 17.5;
  const sunRadius = 25.0;
  const sunBandCoord = clamp01((safeSunY - (sunCenterY - sunRadius)) / (sunRadius * 2.0));
  const highU = (40.5 + (63.5 - 40.5) * sunBandCoord) / 64.0;
  const highTr = sampleBinLinear(transients64, highU);
  const highPeak = Math.max(
    sampleBinLinear(transients64, 43.5 / 64.0),
    sampleBinLinear(transients64, 51.5 / 64.0),
    sampleBinLinear(transients64, 59.5 / 64.0)
  );

  // Twin of evalHighwayHeight (uPunchGroove = 0)
  const specU = clamp01((absX - 5.2) / 96.0);
  const specAmp = sampleBinLinear(bands64, specU);
  const roadHalf = 5.2;
  const canyonMask = smoothstepJS(roadHalf, 16.0, absX);
  let ridgeHeight = 0;
  if (canyonMask > 0.0001) {
    const flankNorm = clamp01((absX - roadHalf) / 36.0);
    const flankBase = flankNorm * flankNorm * 11.5;
    const wave1 = 0.5 + 0.5 * Math.sin(localScrollZ * 0.115 + absX * 0.17);
    const wave2 = 0.5 + 0.5 * Math.cos(localScrollZ * 0.24 - absX * 0.31 + 1.2);
    const ridgeDetail = (wave1 * 0.65 + wave2 * 0.35) * (3.2 + specAmp * 4.4);
    const outerBoost = 0.72 + 0.58 * smoothstepJS(14.0, 42.0, absX);
    const midRipple = midTr * (4.6 + 2.8 * (0.5 + 0.5 * Math.sin(localScrollZ * 0.28 - absX * 0.16))) * outerBoost;
    const sideLiftNorm = clamp01((absX - 28.0) / 260.0);
    const sideLift = sideLiftNorm * sideLiftNorm * 8.5;
    ridgeHeight = canyonMask * (flankBase + ridgeDetail * outerBoost + midRipple + sideLift);
  }

  // Twin of road chevron & curb rail drives (uTime = 0, uPunchGroove = 0, uFastTransient = 0)
  const shockZ = 10.0;
  const waveDist = (safeWz - shockZ) / (16.0 + lowTr * 14.0);
  const lowWave = Math.exp(-(waveDist * waveDist));
  const chevTravel = 0.28 + 0.72 * lowWave;
  const chevWave = 0.5 + 0.5 * Math.sin(localScrollZ * 0.24 + safeWz * 0.08);
  const chevronLuminance = 0.18 + lowTr * (1.85 + chevTravel * 1.65 + chevWave * 0.65);

  const curbPulse = 0.55 + 0.45 * Math.sin(localScrollZ * 0.19);
  const curbLuminance = 0.58 + lowTr * (1.45 + curbPulse * 0.85);

  // Twin of skyMat solar disc scanline modulation (uTime = 0)
  const strataCoord = (safeSunY - (sunCenterY - sunRadius)) * 0.22;
  const highStrobe = 0.5 + 0.5 * Math.sin(strataCoord * 12.56637);
  const sunScanlineMod = clamp(1.0 + highTr * (0.24 + 0.16 * highStrobe) + highPeak * 0.10, 0.85, 1.35);

  return {
    ridgeHeight,
    chevronLuminance,
    curbLuminance,
    sunScanlineMod,
    lowTr,
    midTr,
    highTr,
  };
}

// ============================================================================
// SHARED ZERO-GC MULTI-SCALE DSP PACKER (64-BIN DATA TEXTURE)
// ============================================================================
function createKineticDspPack() {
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
    energy: 0.35,
    bass: 0.35,
    mid: 0.30,
    high: 0.25,
    idleBlend: 0,
    time: 0,
  };

  function update(ballistics, audioData, dt = 1 / 60) {
    const b = ballistics || {};
    const safeDt = clamp(dt, 0.001, 0.05);
    const t = Number.isFinite(b.simTime) ? b.simTime : (Number.isFinite(b.time) ? b.time : scalars.time + safeDt);
    scalars.time = t;
    scalars.idleBlend = clamp01(b.idleBlend ?? 0);
    scalars.energy = clamp01(b.energy ?? 0.32);
    scalars.bass = clamp01(b.bass ?? 0.30);
    scalars.mid = clamp01(b.mid ?? 0.28);
    scalars.high = clamp01(b.high ?? 0.22);
    scalars.centroid = clamp01(b.spectralCentroid ?? 0.5);
    scalars.fastTransient = clamp01(b.fastTransient ?? b.spectralFlux ?? 0);
    scalars.punchGroove = clamp01(b.punchGroove ?? b.subBass ?? scalars.bass);
    scalars.macroEnvelope = clamp01(b.macroEnvelope ?? b.energy ?? 0.32);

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
        val = clamp01(srcB[i]);
      } else if (rawLen > 0) {
        const u = i / 63;
        const bin = Math.min(rawLen - 1, Math.floor(Math.pow(u, 1.45) * (rawLen * 0.78)));
        val = clamp01(specSmooth ? specSmooth[bin] : (freqMain[bin] || 0) / 255);
      } else {
        // Synthesize musical fallback contour from macro bands
        const u = i / 63;
        const lowEnv = Math.exp(-u * u * 12.0) * scalars.bass;
        const midEnv = Math.exp(-Math.pow((u - 0.38) / 0.22, 2)) * scalars.mid;
        const highEnv = Math.exp(-Math.pow((u - 0.78) / 0.24, 2)) * scalars.high;
        val = clamp01(lowEnv + midEnv + highEnv);
      }

      // Crisp kinetic idle calibration pulse so silent previews stay vivid & alive
      if (idleMix > 0.02) {
        const u = i / 63;
        const wave = 0.5 + 0.5 * Math.sin(u * 18.0 - t * 3.8 + Math.sin(u * 7.0 + t * 1.9) * 1.6);
        const kick = Math.pow(Math.max(0, Math.sin(t * 2.4)), 6.0) * Math.exp(-u * 6.0);
        const synth = clamp01(0.10 + wave * 0.32 * (1.0 - u * 0.45) + kick * 0.72);
        val = val * (1.0 - idleMix * 0.78) + synth * (idleMix * 0.78);
      }

      bands64[i] = val;

      if (srcP) {
        peaks64[i] = clamp01(Math.max(val, srcP[i]));
      } else {
        peaks64[i] = Math.max(val, peaks64[i] * peakDecay);
      }

      if (srcT) {
        transients64[i] = clamp01(srcT[i]);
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
      const syntheticBeat = Math.pow(Math.max(0, Math.sin(t * 2.4)), 6.0);
      scalars.fastTransient = Math.max(scalars.fastTransient, syntheticBeat * 0.65 * idleMix);
      scalars.punchGroove = Math.max(scalars.punchGroove, (0.22 + syntheticBeat * 0.55) * idleMix);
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

function createFallbackFluidTex() {
  const data = new Uint8Array(4 * 4 * 4);
  for (let i = 0; i < 16; i++) {
    data[i * 4] = 128;
    data[i * 4 + 1] = 128;
    data[i * 4 + 2] = 0;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, 4, 4, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

class PingPongTargetPair {
  constructor(width, height, opts) {
    this.width = width;
    this.height = height;
    this.read = new THREE.WebGLRenderTarget(width, height, opts);
    this.write = new THREE.WebGLRenderTarget(width, height, opts);
  }

  swap() {
    const tmp = this.read;
    this.read = this.write;
    this.write = tmp;
  }

  dispose() {
    this.read.dispose();
    this.write.dispose();
  }
}

// ============================================================================
// SCENE 1: KINETIC VECTOR & CURL PARTICLE ACCELERATOR
// (`cin3d-kinetic-curl-accelerator`) — 131,072 (512x256) GPU Ping-Pong FBO
// ============================================================================
export function buildKineticCurlAcceleratorScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  const renderer = options.renderer || null;
  const isSoft = Boolean(options.isSoftwareGl);
  const SIM_W = isSoft ? 128 : 1024;
  const SIM_H = isSoft ? 128 : 512;
  const SIM_SHIFT_Y = isSoft ? 7 : 10;
  const SIM_CAPACITY = SIM_W * SIM_H; // 524,288 full / 16,384 soft GPU ping-pong particles
  const DRAW_COUNT = SIM_CAPACITY;
  const INSTANCE_STRIDE = 1;

  const floatCaps = detectFloatFluidSupport(renderer);
  const useFloatFbo = Boolean(renderer && options.hdrFloatSupported !== false && floatCaps.floatFbo);

  scene.background = new THREE.Color(0x020308);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createKineticDspPack());
  const fallbackTex = track(createFallbackFluidTex());

  // --- Offscreen GPU Ping-Pong FBO Simulation (HalfFloatType, NearestFilter) ---
  let posRT = null;
  let velRT = null;
  let simScene = null;
  let simCam = null;
  let simQuadMesh = null;
  let seedPosMat = null;
  let seedVelMat = null;
  let updateVelMat = null;
  let updatePosMat = null;
  let isSeeded = false;
  let shockPhase = 0.0;
  let simStepCount = 0;

  const SIM_VERT = `
    out vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `;

  const SEED_HASH_GLSL = `
    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    vec3 hash32(vec2 p) {
      return vec3(
        hash12(p + vec2(1.7, 9.2)),
        hash12(p + vec2(8.3, 2.8)),
        hash12(p + vec2(4.1, 6.5))
      );
    }
    vec3 spawnAcceleratorPos(vec2 id, float seed) {
      vec3 h = hash32(id + vec2(seed * 13.7, seed * 7.3));
      float ring = h.x > 0.5 ? 1.0 : -1.0;
      float theta = h.y * 6.2831853;
      float phi = h.z * 6.2831853;
      // Dual interlinked panoramic figure-8 / toroidal accelerator streams
      float rx = 7.4 + 1.8 * cos(theta * 2.0) + (h.x - 0.5) * 2.8;
      float minorR = 0.55 + pow(max(1e-5, fract(h.x * 7.31)), 0.7) * 2.15;
      float x = cos(theta) * (rx + cos(phi) * minorR * 1.15);
      float y = sin(theta * 2.0) * 1.65 * ring + sin(phi) * minorR * 0.85;
      float z = sin(theta) * (3.6 + cos(phi) * minorR * 0.95) * ring;
      return vec3(x, y, z);
    }
    vec3 spawnAcceleratorVel(vec3 p, vec2 id, float seed) {
      vec3 h = hash32(id * 1.37 + vec2(seed * 3.1, 17.4));
      vec3 tanDir = safeNormalize(vec3(-p.z * 1.9, p.x * 0.14 * sin(seed + p.x * 0.3), p.x * 0.65), vec3(1.0, 0.0, 0.0));
      return tanDir * (6.2 + h.x * 5.8) + (h - 0.5) * 2.2;
    }
  `;

  if (useFloatFbo) {
    const rtOpts = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    };
    posRT = track(new PingPongTargetPair(SIM_W, SIM_H, rtOpts));
    velRT = track(new PingPongTargetPair(SIM_W, SIM_H, rtOpts));

    simCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    simScene = new THREE.Scene();
    const quadGeo = track(new THREE.PlaneGeometry(2, 2));

    seedPosMat = track(new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      vertexShader: SIM_VERT,
      fragmentShader: `
        precision highp float;
        in vec2 vUv;
        out vec4 fragColor;
        ${GLSL3_SAFETY_HELPERS}
        ${SEED_HASH_GLSL}
        void main() {
          vec2 id = floor(gl_FragCoord.xy);
          vec3 p = spawnAcceleratorPos(id, 1.0);
          float age = hash12(id * 0.73 + vec2(5.1, 3.7));
          fragColor = vec4(safeVec3(p), clamp(age, 0.0, 0.99));
        }
      `,
    }));

    seedVelMat = track(new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uPosTex: { value: posRT.read.texture },
      },
      vertexShader: SIM_VERT,
      fragmentShader: `
        precision highp float;
        in vec2 vUv;
        out vec4 fragColor;
        uniform sampler2D uPosTex;
        ${GLSL3_SAFETY_HELPERS}
        ${SEED_HASH_GLSL}
        void main() {
          ivec2 tc = ivec2(gl_FragCoord.xy);
          vec2 id = vec2(tc);
          vec3 p = safeVec3(texelFetch(uPosTex, tc, 0).xyz);
          vec3 v = spawnAcceleratorVel(p, id, 1.0);
          fragColor = vec4(clamp(safeVec3(v), vec3(-40.0), vec3(40.0)), 1.0);
        }
      `,
    }));

    updateVelMat = track(new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uPosTex: { value: posRT.read.texture },
        uVelTex: { value: velRT.read.texture },
        uBandsTex: { value: dsp.texture },
        uTime: { value: 0 },
        uDt: { value: 1 / 60 },
        uFastTransient: { value: 0 },
        uPunchGroove: { value: 0 },
        uMacroEnvelope: { value: 0.35 },
        uShockPhase: { value: 0 },
        uCurlTurbulence: { value: 1.0 },
        uShockwaveImpulse: { value: 1.0 },
      },
      vertexShader: SIM_VERT,
      fragmentShader: `
        precision highp float;
        in vec2 vUv;
        out vec4 fragColor;
        uniform sampler2D uPosTex;
        uniform sampler2D uVelTex;
        uniform sampler2D uBandsTex;
        uniform float uTime;
        uniform float uDt;
        uniform float uFastTransient;
        uniform float uPunchGroove;
        uniform float uMacroEnvelope;
        uniform float uShockPhase;
        uniform float uCurlTurbulence;
        uniform float uShockwaveImpulse;
        ${GLSL3_SAFETY_HELPERS}
        ${GLSL3_CURL_FIELD}
        ${SEED_HASH_GLSL}
        void main() {
          ivec2 tc = ivec2(gl_FragCoord.xy);
          vec4 pData = texelFetch(uPosTex, tc, 0);
          vec4 vData = texelFetch(uVelTex, tc, 0);
          vec3 p = safeVec3(pData.xyz);
          vec3 v = safeVec3(vData.xyz);
          float age = safeFloat(pData.w, 0.0);

          // Respawn velocity cleanly if particle wrapped lifetime
          if (age > 0.995 || length(p) > 26.0) {
            vec3 rv = spawnAcceleratorVel(p, vec2(tc), uTime * 0.37 + 2.0);
            fragColor = vec4(clamp(rv, vec3(-40.0), vec3(40.0)), 1.0);
            return;
          }

          float bandU = (mod(float(tc.x) + float(tc.y), 64.0) + 0.5) / 64.0;
          vec3 bSample = texture(uBandsTex, vec2(bandU, 0.5)).rgb;
          float bandAmp = bSample.r;
          float bandTr = bSample.b;

          // 1. Divergence-free 3D curl turbulence (3-octave cascade for razor wispy filaments!)
          float curlMul = clamp(safeFloat(uCurlTurbulence, 1.0), 0.25, 2.5);
          float shockMul = clamp(safeFloat(uShockwaveImpulse, 1.0), 0.0, 2.2);
          vec3 c1 = curlTurbulence(p * (0.95 + uMacroEnvelope * 0.28), uTime * 0.72);
          vec3 c2 = curlTurbulence(p * 2.15 + vec3(4.3, -2.7, 1.9), uTime * 1.18) * 0.36;
          vec3 c3 = curlTurbulence(p * 4.35 + vec3(-2.1, 3.7, -4.4), uTime * 1.72) * 0.16;
          vec3 curlForce = (c1 + c2 + c3) * (7.2 + uMacroEnvelope * 8.0 + bandAmp * 7.5 + bandTr * 14.0) * curlMul;

          // 2. Dual toroidal magnetic confinement keeps particles swirling around empty dark core
          vec3 rVec = vec3(p.x * 0.58, p.y * 1.18, p.z * 0.95);
          float rLen = max(0.25, length(rVec));
          float targetR = 4.35 + uPunchGroove * 1.15 + 0.55 * sin(uTime * 1.1 + atan(p.z, p.x) * 3.0);
          vec3 radDir = safeNormalize(rVec, vec3(1.0, 0.0, 0.0));
          float shellErr = rLen - targetR;
          vec3 confine = -radDir * shellErr * (22.5 + uMacroEnvelope * 8.0);

          // Swirl tangentially around panoramic X-Z accelerator ellipse
          vec3 tangent = safeNormalize(vec3(-p.z * 2.2, sin(atan(p.z, p.x) * 2.0 + uTime * 0.6) * 1.6, p.x * 0.95), vec3(0.0, 0.0, 1.0));
          vec3 accelDrive = tangent * (12.5 + bandAmp * 11.5 + bandTr * 13.0 + uPunchGroove * 10.0);

          // Keep center dark-matter aperture clean & hollow (cylindrical X-Y sightline + 3D core repel)
          float innerCore = 1.0 - smoothstep(1.8, 3.9, length(p * vec3(0.75, 1.0, 0.85)));
          float apertureCyl = 1.0 - smoothstep(1.9, 3.4, length(p.xy));
          vec3 coreRepel = safeNormalize(p, vec3(1.0, 0.0, 0.0)) * innerCore * 64.0
                         + safeNormalize(vec3(p.xy, 0.0), vec3(1.0, 0.0, 0.0)) * apertureCyl * 42.0;

          // 3. Per-band transients64 spherical shockwave shells + global punchGroove pulse
          float shellRadius = fract(uShockPhase + bandU * 0.35) * 14.5;
          float waveBand = exp(-sqr((rLen - shellRadius) * 0.92));
          float globalShell = exp(-sqr((rLen - fract(uShockPhase) * 14.0) * 0.85));
          vec3 shockForce = radDir * (globalShell * uPunchGroove * 16.0 + waveBand * (uFastTransient * 14.0 + bandTr * 20.0)) * shockMul;

          // 4. Instantaneous per-band transients64 & fastTransient tangential spark bursts
          float sparkMask = smoothstep(0.18, 0.90, max(uFastTransient * 0.75, bandTr * 1.15));
          vec3 sparkDir = safeNormalize(cross(radDir, vec3(sin(float(tc.x)), 1.0, cos(float(tc.y)))), tangent);
          vec3 sparkBurst = sparkDir * sparkMask * (11.0 + bandTr * 16.0) * shockMul;

          vec3 force = curlForce + confine + accelDrive + coreRepel + shockForce + sparkBurst;
          float drag = exp(-clamp(uDt, 0.002, 0.04) * (1.85 - uMacroEnvelope * 0.35));
          vec3 nextV = safeVec3(v * drag + force * clamp(uDt, 0.002, 0.04));

          float speed = length(nextV);
          if (speed > 42.0) nextV = nextV * (42.0 / speed);

          fragColor = vec4(nextV, clamp(speed / 42.0, 0.0, 1.0));
        }
      `,
    }));

    updatePosMat = track(new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uPosTex: { value: posRT.read.texture },
        uVelTex: { value: velRT.read.texture },
        uTime: { value: 0 },
        uDt: { value: 1 / 60 },
        uFastTransient: { value: 0 },
      },
      vertexShader: SIM_VERT,
      fragmentShader: `
        precision highp float;
        in vec2 vUv;
        out vec4 fragColor;
        uniform sampler2D uPosTex;
        uniform sampler2D uVelTex;
        uniform float uTime;
        uniform float uDt;
        uniform float uFastTransient;
        ${GLSL3_SAFETY_HELPERS}
        ${SEED_HASH_GLSL}
        void main() {
          ivec2 tc = ivec2(gl_FragCoord.xy);
          vec4 pData = texelFetch(uPosTex, tc, 0);
          vec3 p = safeVec3(pData.xyz);
          float age = safeFloat(pData.w, 0.0);
          vec3 v = safeVec3(texelFetch(uVelTex, tc, 0).xyz);

          float dt = clamp(uDt, 0.002, 0.04);
          vec3 nextP = p + v * dt;
          float lifeRate = 0.08 + 0.14 * hash12(vec2(tc) * 0.31) + uFastTransient * 0.06;
          float nextAge = age + dt * lifeRate;

          if (nextAge >= 1.0 || length(nextP) > 25.0 || isBadFloat(nextP.x) || isBadFloat(nextP.y) || isBadFloat(nextP.z)) {
            nextP = spawnAcceleratorPos(vec2(tc), floor(uTime * 2.0) + 3.0);
            nextAge = fract(hash12(vec2(tc) + uTime) * 0.35);
          }

          fragColor = vec4(clamp(nextP, vec3(-26.0), vec3(26.0)), clamp(nextAge, 0.0, 0.999));
        }
      `,
    }));

    simQuadMesh = new THREE.Mesh(quadGeo, seedPosMat);
    simQuadMesh.frustumCulled = false;
    simScene.add(simQuadMesh);
  }

  function runSimPass(ren, mat, target) {
    simQuadMesh.material = mat;
    ren.setRenderTarget(target);
    ren.render(simScene, simCam);
  }

  function seedSimulation(ren) {
    if (!useFloatFbo || !ren || !posRT || !velRT) return;
    const prevTarget = ren.getRenderTarget();
    const prevAutoClear = ren.autoClear;
    const prevTone = ren.toneMapping;
    ren.autoClear = false;
    ren.toneMapping = THREE.NoToneMapping;

    runSimPass(ren, seedPosMat, posRT.read);
    runSimPass(ren, seedPosMat, posRT.write);
    seedVelMat.uniforms.uPosTex.value = posRT.read.texture;
    runSimPass(ren, seedVelMat, velRT.read);
    runSimPass(ren, seedVelMat, velRT.write);

    ren.toneMapping = prevTone;
    ren.setRenderTarget(prevTarget);
    ren.autoClear = prevAutoClear;
    isSeeded = true;
  }

  let macroCurlTurbulence = 1.0;
  let macroShockwaveImpulse = 1.0;
  let macroRibbonTrailLength = 1.0;

  function stepSimulation(ren, dt, timeSec, s) {
    if (!useFloatFbo || !ren || !posRT || !velRT) return;
    if (!isSeeded) seedSimulation(ren);
    const prevTarget = ren.getRenderTarget();
    const prevAutoClear = ren.autoClear;
    const prevTone = ren.toneMapping;
    ren.autoClear = false;
    ren.toneMapping = THREE.NoToneMapping;

    const vu = updateVelMat.uniforms;
    vu.uPosTex.value = posRT.read.texture;
    vu.uVelTex.value = velRT.read.texture;
    vu.uTime.value = timeSec;
    vu.uDt.value = dt;
    vu.uFastTransient.value = s.fastTransient;
    vu.uPunchGroove.value = s.punchGroove;
    vu.uMacroEnvelope.value = s.macroEnvelope;
    vu.uShockPhase.value = shockPhase;
    vu.uCurlTurbulence.value = macroCurlTurbulence;
    vu.uShockwaveImpulse.value = macroShockwaveImpulse;
    runSimPass(ren, updateVelMat, velRT.write);
    velRT.swap();

    const pu = updatePosMat.uniforms;
    pu.uPosTex.value = posRT.read.texture;
    pu.uVelTex.value = velRT.read.texture;
    pu.uTime.value = timeSec;
    pu.uDt.value = dt;
    pu.uFastTransient.value = s.fastTransient;
    runSimPass(ren, updatePosMat, posRT.write);
    posRT.swap();

    ren.toneMapping = prevTone;
    ren.setRenderTarget(prevTarget);
    ren.autoClear = prevAutoClear;
    simStepCount += 1;
  }

  // --- 1 Draw Call: Instanced Velocity-Stretched Micro-Ribbon Particles ---
  const baseRibbonGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
  const instGeo = track(new THREE.InstancedBufferGeometry());
  instGeo.index = baseRibbonGeo.index;
  instGeo.attributes.position = baseRibbonGeo.attributes.position;
  instGeo.attributes.uv = baseRibbonGeo.attributes.uv;
  instGeo.instanceCount = DRAW_COUNT;
  baseRibbonGeo.dispose();

  const ribbonUniforms = {
    uPosTex: { value: posRT ? posRT.read.texture : fallbackTex },
    uVelTex: { value: velRT ? velRT.read.texture : fallbackTex },
    uBandsTex: { value: dsp.texture },
    uUseFbo: { value: useFloatFbo ? 1.0 : 0.0 },
    uInstanceStride: { value: INSTANCE_STRIDE },
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uFastTransient: { value: 0 },
    uPunchGroove: { value: 0 },
    uMacroEnvelope: { value: 0.35 },
    uStageRig: { value: 0 },
    uCurlTurbulence: { value: 1.0 },
    uShockwaveImpulse: { value: 1.0 },
    uRibbonTrailLength: { value: 1.0 },
  };

  const ribbonMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: ribbonUniforms,
    vertexShader: `
      uniform sampler2D uPosTex;
      uniform sampler2D uVelTex;
      uniform sampler2D uBandsTex;
      uniform float uUseFbo;
      uniform float uInstanceStride;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform vec2 uResolution;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uMacroEnvelope;
      uniform float uCurlTurbulence;
      uniform float uShockwaveImpulse;
      uniform float uRibbonTrailLength;

      out vec2 vUv;
      out float vSpeedNorm;
      out float vLife;
      out float vSpark;
      out float vBand;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_CURL_FIELD}

      float hashId(float n) {
        return fract(sin(n * 127.1 + 311.7) * 43758.5453123);
      }

      void main() {
        vUv = uv;
        int rawIdx = int(float(gl_InstanceID) * uInstanceStride);
        int ix = rawIdx & ${SIM_W - 1};
        int iy = (rawIdx >> ${SIM_SHIFT_Y}) & ${SIM_H - 1};

        float fid = float(rawIdx);
        float h1 = hashId(fid * 0.17);
        float h2 = hashId(fid * 0.31 + 19.4);
        vBand = (mod(fid, 64.0) + 0.5) / 64.0;
        vec3 bData = texture(uBandsTex, vec2(vBand, 0.5)).rgb;
        float bandVal = bData.r;
        float bandTr = bData.b;

        vec3 worldPos;
        vec3 vel;
        float age;
        float curlMul = clamp(safeFloat(uCurlTurbulence, 1.0), 0.25, 2.5);
        float shockMul = clamp(safeFloat(uShockwaveImpulse, 1.0), 0.0, 2.2);
        float trailMul = clamp(safeFloat(uRibbonTrailLength, 1.0), 0.3, 2.0);

        if (uUseFbo > 0.5) {
          vec4 pd = texelFetch(uPosTex, ivec2(ix, iy), 0);
          vec4 vd = texelFetch(uVelTex, ivec2(ix, iy), 0);
          worldPos = safeVec3(pd.xyz);
          age = clamp(safeFloat(pd.w, 0.2), 0.0, 1.0);
          vel = safeVec3(vd.xyz);
        } else {
          // Analytical curl-flow fallback when float FBO extensions are absent
          float theta = h1 * 6.2831853 + uTime * (0.45 + 0.55 * h2) * (1.0 + uMacroEnvelope * 0.35);
          float phi = h2 * 6.2831853 + uTime * 0.32;
          float ring = (rawIdx & 1) == 0 ? 1.0 : -1.0;
          float majR = 6.8 + uPunchGroove * 1.4 * shockMul + 1.6 * cos(theta * 2.0);
          float minR = 1.0 + 1.7 * fract(h1 * 13.7);
          vec3 p0 = vec3(
            cos(theta) * (majR + cos(phi) * minR),
            sin(theta * 2.0) * 1.7 * ring + sin(phi) * minR * 0.85,
            sin(theta) * (3.5 + cos(phi) * minR * 0.9) * ring
          );
          vec3 c = curlTurbulence(p0 * 0.95, uTime * 0.72) * curlMul;
          worldPos = p0 + c * (0.8 + uPunchGroove * 1.15 * shockMul + bandTr * 0.75 * shockMul);
          vel = c * (8.5 + (uFastTransient * 16.0 + bandTr * 18.0) * shockMul) + vec3(-p0.z, 0.0, p0.x) * 1.4;
          age = fract(h1 + uTime * 0.14);
        }

        float speed = length(vel);
        vSpeedNorm = clamp((speed - 6.0) / 36.0, 0.0, 1.0);
        vLife = sin(age * 3.14159265);
        vSpark = clamp(max(uFastTransient * 0.75, bandTr * 1.05) * (0.4 + 0.6 * shockMul), 0.0, 1.0);

        vec3 velDir = safeNormalize(vel, vec3(1.0, 0.0, 0.0));
        float streakLen = clamp((0.10 + speed * (0.018 + uFastTransient * 0.014 + bandTr * 0.020 + bandVal * 0.008)) * trailMul, 0.04, 1.85);
        // Stretch from tail (uv.y = 0) to head (uv.y = 1)
        vec3 head = worldPos;
        vec3 tail = worldPos - velDir * streakLen;
        vec3 spinePos = mix(tail, head, uv.y);

        // Camera-facing ribbon width in clip space (resolution-aware anti-aliasing floor!)
        vec4 clipHead = projectionMatrix * modelViewMatrix * vec4(head, 1.0);
        vec4 clipTail = projectionMatrix * modelViewMatrix * vec4(tail, 1.0);
        vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(spinePos, 1.0);

        vec2 ndcH = clipHead.xy / max(0.05, clipHead.w);
        vec2 ndcT = clipTail.xy / max(0.05, clipTail.w);
        vec2 segDir = ndcH - ndcT;
        float segLen = length(segDir);
        vec2 perp = segLen > 1e-5 ? vec2(-segDir.y, segDir.x) / segLen : vec2(0.0, 1.0);

        float aspectFix = max(0.5, uResolution.x / max(1.0, uResolution.y));
        float worldW = (0.0045 + 0.0075 * vSpeedNorm + 0.0075 * vSpark) * (0.70 + 0.55 * h2);
        // Minimum crisp ~0.55px equivalent ribbon thickness so zero particles vanish/shimmer at 5K
        float pxHalfW = max(worldW / max(0.35, clipPos.w * 0.25), (0.55 * uPixelRatio) / max(320.0, uResolution.y));
        clipPos.xy += vec2(perp.x / aspectFix, perp.y) * (uv.x - 0.5) * 2.0 * pxHalfW * clipPos.w;

        gl_Position = clipPos;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      in float vSpeedNorm;
      in float vLife;
      in float vSpark;
      in float vBand;
      out vec4 fragColor;

      uniform sampler2D uBandsTex;
      uniform float uFastTransient;
      uniform float uInstanceStride;
      uniform float uStageRig;
      uniform vec2 uResolution;

      ${GLSL3_SAFETY_HELPERS}

      void main() {
        // Analytical Gaussian cross-section AA across ribbon width
        float xDist = abs(vUv.x - 0.5) * 2.0;
        float crossAA = exp(-xDist * xDist * 7.5);
        // Taper tail sharply -> razor incandescent leading head
        float along = safePow(clamp(vUv.y, 0.0, 1.0), 1.95) * smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.95, 1.0, vUv.y) * 0.25);
        float bandTr = texture(uBandsTex, vec2(vBand, 0.5)).b;

        vec3 colLow;
        vec3 colMid;
        vec3 colHigh;
        vec3 colHot;

        if (uStageRig > 2.5) {
          // Rig 3: Mastering Blackout — icy sapphire / platinum silver
          colLow = vec3(0.03, 0.14, 0.72);
          colMid = vec3(0.14, 0.62, 1.28);
          colHigh = vec3(0.62, 0.78, 1.25);
          colHot = vec3(1.85, 2.05, 2.35);
        } else if (uStageRig > 1.5) {
          // Rig 2: Dual Laser — emerald / electric cyan / ultraviolet magenta
          colLow = vec3(0.03, 0.52, 0.68);
          colMid = vec3(0.06, 1.15, 1.55);
          colHigh = vec3(1.48, 0.18, 1.62);
          colHot = vec3(2.35, 1.75, 2.65);
        } else if (uStageRig > 0.5) {
          // Rig 1: Solar Champagne — cobalt / warm amber / incandescent gold
          colLow = vec3(0.05, 0.18, 0.85);
          colMid = vec3(1.18, 0.52, 0.10);
          colHigh = vec3(1.85, 1.12, 0.28);
          colHot = vec3(2.85, 2.25, 1.25);
        } else {
          // Rig 0 (Reference): Electric Cobalt -> Cyan -> Plasma Magenta -> Champagne-Gold Core
          colLow = vec3(0.04, 0.18, 1.25);
          colMid = vec3(0.04, 1.05, 1.85);
          colHigh = vec3(1.55, 0.16, 1.38);
          colHot = vec3(2.65, 1.98, 1.08);
        }

        // Spread spectrum primarily by harmonic band so cobalt/cyan/magenta streams all pop cleanly
        float s = clamp(vBand * 0.78 + vSpeedNorm * 0.22, 0.0, 1.0);
        vec3 col = mix(colLow, colMid, smoothstep(0.04, 0.46, s));
        col = mix(col, colHigh, smoothstep(0.44, 0.86, s));
        float hotGate = smoothstep(0.74, 1.0, vSpark * 0.62 + bandTr * 0.52 + smoothstep(0.82, 1.0, vSpeedNorm) * 0.28);
        col = mix(col, colHot, hotGate * 0.68);

        float headHot = smoothstep(0.86, 1.0, vUv.y) * (0.20 + uFastTransient * 0.65 + bandTr * 0.95);
        col += colHot * headHot * 0.22;

        // Normalize additive density between 524k hardware and 16k software GL
        // Note: Three.js AdditiveBlending uses (SRC_ALPHA, ONE), so keep a = 1.0 on pre-weighted HDR color.
        float tempShift = smoothstep(0.88, 0.998, vSpeedNorm);
        vec3 blackbodyPeak = mix(vec3(0.55, 0.85, 2.15), vec3(1.95, 2.25, 2.85), smoothstep(0.92, 1.0, vSpeedNorm));
        col = mix(col, blackbodyPeak, tempShift * 0.26);

        float resAreaNorm = clamp((uResolution.x * uResolution.y) / (2560.0 * 1440.0), 0.24, 1.35);
        float densityGain = (${isSoft ? '0.082' : '0.0148'}) * sqrt(resAreaNorm);
        float intensity = crossAA * along * (0.22 + 0.78 * vLife) * (0.34 + 0.78 * vSpeedNorm + 0.52 * vSpark + 0.36 * bandTr);
        vec3 outRgb = clampHdr(col * intensity * densityGain);
        fragColor = vec4(outRgb, 1.0);
      }
    `,
  }));

  const ribbonMesh = new THREE.Mesh(instGeo, ribbonMat);
  ribbonMesh.frustumCulled = false;
  scene.add(ribbonMesh);

  // --- 2nd Draw Call: Central Dark-Matter Attractor Halo Ring (NO opaque blocking sphere!) ---
  const haloGeo = track(new THREE.PlaneGeometry(9.5, 9.5));
  const haloUniforms = {
    uBandsTex: { value: dsp.texture },
    uTime: { value: 0 },
    uPunchGroove: { value: 0 },
    uFastTransient: { value: 0 },
    uStageRig: { value: 0 },
    uShockwaveImpulse: { value: 1.0 },
  };
  const haloMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: haloUniforms,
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
      uniform sampler2D uBandsTex;
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform float uShockwaveImpulse;
      ${GLSL3_SAFETY_HELPERS}
      void main() {
        float shockMul = clamp(safeFloat(uShockwaveImpulse, 1.0), 0.0, 2.2);
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float ang = atan(p.y, p.x);
        float fw = max(0.002, length(vec2(dFdx(r), dFdy(r))));

        float rCore = 0.42 + uPunchGroove * 0.08 * shockMul;
        float ring1 = (1.0 - smoothstep(0.0, fw * 1.4, abs(r - rCore))) * 0.65;
        float ring2 = (1.0 - smoothstep(0.0, fw * 1.2, abs(r - (rCore + 0.12)))) * 0.35;

        // Delicate 64 radial harmonic EQ hairlines around dark aperture
        float normAng = fract((ang + 3.14159265) / 6.2831853 + uTime * 0.03);
        float tickPhase = fract(normAng * 64.0);
        float tickLine = 1.0 - smoothstep(0.0, 0.075, abs(tickPhase - 0.5));
        float band = texture(uBandsTex, vec2(normAng, 0.5)).r;
        float tr = texture(uBandsTex, vec2(normAng, 0.5)).b;
        float tickMask = smoothstep(rCore + 0.02, rCore + 0.035, r) * (1.0 - smoothstep(rCore + 0.05 + band * 0.22 + tr * 0.10 * shockMul, rCore + 0.075 + band * 0.22 + tr * 0.10 * shockMul, r));

        // Subtle dark gravitational lensing rim glow (never hides center void!)
        float innerHalo = exp(-sqr((r - rCore) * 18.0)) * (0.14 + uPunchGroove * 0.22 * shockMul);
        vec3 accent = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(1.15, 0.72, 0.25)
          : (uStageRig > 1.5 && uStageRig < 2.5 ? vec3(0.28, 0.95, 1.25) : vec3(0.14, 0.78, 1.45));
        vec3 hot = vec3(1.35, 1.15, 0.85);

        vec3 col = accent * (ring1 * 0.68 + ring2 * 0.35 + innerHalo)
                 + mix(accent, hot, clamp(tr * 0.8 + uFastTransient * 0.25, 0.0, 1.0)) * tickLine * tickMask * (0.36 + band * 0.58);
        float mask = 1.0 - smoothstep(0.84, 1.0, r);
        fragColor = vec4(clampHdr(col * mask * 0.62), 1.0);
      }
    `,
  }));
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.position.set(0, 0, -1.6);
  scene.add(haloMesh);

  // --- 3rd Draw Call: Panoramic Precision Axis Guide Floor ---
  const guideGeo = track(new THREE.PlaneGeometry(46, 20));
  guideGeo.rotateX(-Math.PI * 0.5);
  const guideUniforms = {
    uTime: { value: 0 },
    uPunchGroove: { value: 0 },
    uFastTransient: { value: 0 },
    uShockwaveImpulse: { value: 1.0 },
  };
  const guideMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: guideUniforms,
    vertexShader: `
      out vec2 vWorldXZ;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldXZ = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vWorldXZ;
      out vec4 fragColor;
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform float uShockwaveImpulse;
      ${GLSL3_SAFETY_HELPERS}
      void main() {
        float shockMul = clamp(safeFloat(uShockwaveImpulse, 1.0), 0.0, 2.2);
        vec2 gc = vWorldXZ * 0.5;
        vec2 g = abs(fract(gc - 0.5) - 0.5);
        vec2 fw = max(vec2(0.004), vec2(length(vec2(dFdx(gc.x), dFdy(gc.x))), length(vec2(dFdx(gc.y), dFdy(gc.y)))));
        float lines = max(1.0 - smoothstep(0.0, fw.x * 1.4, g.x), 1.0 - smoothstep(0.0, fw.y * 1.4, g.y));
        float dist = length(vWorldXZ * vec2(0.055, 0.14));
        float fade = exp(-dist * dist * 1.55);
        // Traveling radial harmonic pulse ring along floor reference deck
        float ring = exp(-sqr((length(vWorldXZ * vec2(0.6, 1.0)) - fract(uTime * 0.45) * 14.0) * 1.35));
        vec3 col = vec3(0.05, 0.22, 0.48) * lines * fade * (0.28 + uPunchGroove * 0.22 * shockMul)
                 + vec3(0.18, 0.72, 1.15) * ring * lines * fade * (0.25 + uFastTransient * 0.85) * shockMul;
        fragColor = vec4(clampHdr(col), clamp(lines * fade * 0.35, 0.0, 1.0));
      }
    `,
  }));
  const guideMesh = new THREE.Mesh(guideGeo, guideMat);
  guideMesh.position.set(0, -4.8, 0);
  scene.add(guideMesh);

  if (renderer && useFloatFbo) {
    seedSimulation(renderer);
  }

  return {
    id: 'kinetic-curl-accelerator',
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    vFovDeg: 46,
    exposure: 0.94,
    chromatic: 0.0012,
    vignette: 0.32,
    grain: 0.010,
    anamorphic: 0.16,
    anamorphicTint: 0x62d8ff,
    bloom: { strength: 0.28, radius: 0.24, threshold: 1.42 },
    initialTime: 2.2,
    cameraConfig: { baseDist: 16.5, heroHalfWidth: 10.6, margin: 1.12, minFactor: 0.88, maxFactor: 1.48 },
    getFluidDebugTexture: () => (velRT ? velRT.read.texture : null),
    getSceneMetrics: () => ({
      heroType: 'kinetic-curl-accelerator',
      simWidth: SIM_W,
      simHeight: SIM_H,
      simParticleCapacity: SIM_CAPACITY,
      particleCount: DRAW_COUNT,
      drawCalls: 3,
      usesPingPongFbo: useFloatFbo,
      simStepCount,
      curlTurbulence: macroCurlTurbulence,
      shockwaveImpulse: macroShockwaveImpulse,
      ribbonTrailLength: macroRibbonTrailLength,
      cornerCrtProp: false,
    }),
    warmup(ren, steps = 36, audioData, ctx = {}) {
      if (!useFloatFbo || !ren) return;
      seedSimulation(ren);
      const count = Math.min(48, Math.max(18, steps | 0));
      const dt = 1 / 60;
      for (let i = 0; i < count; i++) {
        const s = dsp.update(ctx.ballistics, audioData, dt);
        shockPhase += dt * (0.48 + s.punchGroove * 0.45);
        stepSimulation(ren, dt, (ctx.ballistics?.simTime ?? 2.2) + i * dt, s);
      }
    },
    preRender(ren, _cam, ctx = {}) {
      const dt = clamp(ctx.dt ?? 1 / 60, 0.004, 0.033);
      const s = dsp.scalars;
      if (useFloatFbo && ren) {
        stepSimulation(ren, dt, ctx.time ?? s.time, s);
        ribbonUniforms.uPosTex.value = posRT.read.texture;
        ribbonUniforms.uVelTex.value = velRT.read.texture;
      }
    },
    update({ ballistics: b, camera, yaw = 0, pitch = 0, aspect = 16 / 9, pixelRatio = 1, dt = 1 / 60, audioData, stageRig = 0, resolutionWidth = 1920, resolutionHeight = 1080, macros }) {
      const s = dsp.update(b, audioData, dt);
      const mv = macros || getMacroValues('cin3d-kinetic-curl-accelerator');
      macroCurlTurbulence = clamp(Number.isFinite(mv.curlTurbulence) ? mv.curlTurbulence : 1.0, 0.25, 2.5);
      macroShockwaveImpulse = clamp(Number.isFinite(mv.shockwaveImpulse) ? mv.shockwaveImpulse : 1.0, 0.0, 2.2);
      macroRibbonTrailLength = clamp(Number.isFinite(mv.ribbonTrailLength) ? mv.ribbonTrailLength : 1.0, 0.3, 2.0);
      shockPhase += clamp(dt, 0.002, 0.04) * (0.42 + s.punchGroove * 0.72 + s.fastTransient * 0.45) * (0.45 + 0.55 * macroShockwaveImpulse);

      const framing = computeKineticCameraFraming(aspect, {
        heroHalfWidth: 10.6,
        heroHalfHeight: 5.4,
        vFovDeg: 46,
        margin: 1.12,
        minDist: 12.2,
        maxDist: 23.0,
      });

      ribbonUniforms.uTime.value = s.time;
      ribbonUniforms.uPixelRatio.value = Math.max(1, pixelRatio || 1);
      ribbonUniforms.uResolution.value.set(Math.max(320, resolutionWidth), Math.max(200, resolutionHeight));
      ribbonUniforms.uFastTransient.value = s.fastTransient;
      ribbonUniforms.uPunchGroove.value = s.punchGroove;
      ribbonUniforms.uMacroEnvelope.value = s.macroEnvelope;
      ribbonUniforms.uStageRig.value = stageRig;
      ribbonUniforms.uCurlTurbulence.value = macroCurlTurbulence;
      ribbonUniforms.uShockwaveImpulse.value = macroShockwaveImpulse;
      ribbonUniforms.uRibbonTrailLength.value = macroRibbonTrailLength;

      haloUniforms.uTime.value = s.time;
      haloUniforms.uPunchGroove.value = s.punchGroove;
      haloUniforms.uFastTransient.value = s.fastTransient;
      haloUniforms.uStageRig.value = stageRig;
      haloUniforms.uShockwaveImpulse.value = macroShockwaveImpulse;

      guideUniforms.uTime.value = s.time;
      guideUniforms.uPunchGroove.value = s.punchGroove;
      guideUniforms.uFastTransient.value = s.fastTransient;
      guideUniforms.uShockwaveImpulse.value = macroShockwaveImpulse;

      haloMesh.rotation.z = s.time * 0.22;

      // Stationary Studio Camera Lock (strictly a function of aspect only)
      camera.position.set(0.0, 2.6, framing.distance);
      _lookTarget.set(0, -0.15, 0);
      camera.lookAt(_lookTarget);
      haloMesh.quaternion.copy(camera.quaternion);

      return {
        anamorphic: 0.14 + s.fastTransient * 0.14,
        shockStrength: s.fastTransient * 0.06 * macroShockwaveImpulse,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// SCENE 2: FERROFLUID & CHLADNI CYMATIC RESONANCE PLATE
// (`cin3d-cymatic-ferrofluid-plate`) — Analytical Chladni + 24,000 Grains
// ============================================================================
export function buildCymaticFerrofluidPlateScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  const isSoft = Boolean(options.isSoftwareGl);
  const PLATE_SEGS = isSoft ? 128 : 384;
  const GRAIN_COUNT = isSoft ? 8192 : 96000;

  // Procedural studio softbox reflection map (2048px full / 512px soft) & brushed-copper coil PBR maps
  const envW = isSoft ? 512 : 2048;
  const envH = isSoft ? 256 : 1024;
  const envCanvas = document.createElement('canvas');
  envCanvas.width = envW; envCanvas.height = envH;
  const eCtx = envCanvas.getContext('2d');
  if (eCtx) {
    const g = eCtx.createLinearGradient(0, 0, 0, envH);
    g.addColorStop(0.0, '#122036'); g.addColorStop(0.5, '#070b14'); g.addColorStop(1.0, '#020408');
    eCtx.fillStyle = g; eCtx.fillRect(0, 0, envW, envH);
    eCtx.fillStyle = 'rgba(218,238,255,0.92)';
    eCtx.fillRect(envW * 0.16, envH * 0.14, envW * 0.68, envH * 0.045);
    eCtx.fillStyle = 'rgba(255,168,84,0.82)';
    eCtx.fillRect(envW * 0.06, envH * 0.36, envW * 0.10, envH * 0.14);
    eCtx.fillStyle = 'rgba(92,198,255,0.84)';
    eCtx.fillRect(envW * 0.84, envH * 0.34, envW * 0.10, envH * 0.16);
  }
  const cymaticSoftboxTex = track(new THREE.CanvasTexture(envCanvas));
  cymaticSoftboxTex.wrapS = THREE.RepeatWrapping;
  cymaticSoftboxTex.wrapT = THREE.ClampToEdgeWrapping;
  cymaticSoftboxTex.colorSpace = THREE.LinearSRGBColorSpace;
  cymaticSoftboxTex.needsUpdate = true;

  const cuSize = isSoft ? 256 : 1024;
  const cuNData = new Uint8Array(cuSize * cuSize * 4);
  const cuRData = new Uint8Array(cuSize * cuSize * 4);
  for (let yy = 0; yy < cuSize; yy++) {
    const phase = (yy / cuSize) * 32.0 * Math.PI * 2.0;
    const ny = Math.cos(phase) * 0.58;
    const rv = Math.round((0.20 + 0.16 * Math.abs(Math.sin(phase * 0.5))) * 255);
    for (let xx = 0; xx < cuSize; xx++) {
      const nx = Math.sin(xx * 0.08 + yy * 1.9) * 0.06;
      const nz = Math.sqrt(Math.max(0.05, 1.0 - nx * nx - ny * ny));
      const idx = (yy * cuSize + xx) * 4;
      cuNData[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      cuNData[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      cuNData[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      cuNData[idx + 3] = 255;
      cuRData[idx] = rv; cuRData[idx + 1] = rv; cuRData[idx + 2] = rv; cuRData[idx + 3] = 255;
    }
  }
  const cuNormalMap = track(new THREE.DataTexture(cuNData, cuSize, cuSize, THREE.RGBAFormat));
  cuNormalMap.wrapS = cuNormalMap.wrapT = THREE.RepeatWrapping; cuNormalMap.generateMipmaps = true; cuNormalMap.minFilter = THREE.LinearMipmapLinearFilter; cuNormalMap.needsUpdate = true;
  const cuRoughMap = track(new THREE.DataTexture(cuRData, cuSize, cuSize, THREE.RGBAFormat));
  cuRoughMap.wrapS = cuRoughMap.wrapT = THREE.RepeatWrapping; cuRoughMap.generateMipmaps = true; cuRoughMap.minFilter = THREE.LinearMipmapLinearFilter; cuRoughMap.needsUpdate = true;

  scene.background = new THREE.Color(0x020308);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createKineticDspPack());
  let wavePhase = 0.0;

  // --- Key Lighting for Machined Titanium Rim ---
  const keyLight = new THREE.DirectionalLight(0xdcebff, 2.2);
  keyLight.position.set(8, 12, 9);
  const rimLight = new THREE.DirectionalLight(0x4cb8ff, 1.45);
  rimLight.position.set(-10, 6, -8);
  const warmAccent = new THREE.DirectionalLight(0xffb866, 0.9);
  warmAccent.position.set(6, 4, -10);
  scene.add(keyLight, rimLight, warmAccent);

  // Shared GLSL3 Chladni + Rosensweig ferrofluid heightfield (used in plate AND particle shaders!)
  const CHLADNI_FERRO_GLSL = `
    float chladniWave(vec2 pNorm, float n, float m) {
      float pi = 3.14159265;
      return cos(n * pi * pNorm.x) * cos(m * pi * pNorm.y)
           - cos(m * pi * pNorm.x) * cos(n * pi * pNorm.y);
    }

    float ferroHeightAt(vec2 xz, float time, float n1, float m1, float n2, float m2, float morph, float punch, float fastTr, float wPhase, float spikeExc, sampler2D bandsTex, out float outChladni) {
      float r = length(xz);
      float plateR = 8.1;
      float rn = r / plateR;
      vec2 pn = xz / plateR;

      float cA = chladniWave(pn, n1, m1);
      float cB = chladniWave(pn, n2, m2);
      float chladni = mix(cA, cB, clamp(morph, 0.0, 1.0));
      outChladni = chladni;

      float mask = 1.0 - smoothstep(0.84, 1.0, rn);
      float absC = abs(chladni);

      // Sample angular/modal and radial transients64 (.b) independently of scalar fastTransient
      float ang = atan(xz.y, xz.x);
      float bandU = fract((ang + 3.14159265) / 6.2831853);
      vec3 angSample = texture(bandsTex, vec2(bandU, 0.5)).rgb;
      float bandVal = angSample.r;
      float bandTr = angSample.b;
      float radTr = texture(bandsTex, vec2(clamp(rn, 0.0, 1.0), 0.5)).b;
      float localTr = max(bandTr, radTr * 0.92);

      // 1. Standing-wave nodal ridge membrane
      float ridge = chladni * (0.22 + punch * 0.30 + localTr * 0.24);

      // 2. Rosensweig magnetic ferrofluid spike clusters erupting along antinodes on punchGroove & modal transients!
      vec2 hexP = xz * 1.48;
      float hexLat = abs(sin(hexP.x) * sin(hexP.x * 0.5 + hexP.y * 0.866) * sin(-hexP.x * 0.5 + hexP.y * 0.866));
      float spikeShape = safePow(hexLat * 2.10, 2.65);
      float magEnvelope = exp(-rn * rn * 1.85) * (0.22 + 0.88 * smoothstep(0.10, 0.88, absC));
      float spikes = spikeShape * magEnvelope * (0.26 + punch * 0.94 + bandVal * 0.28 + bandTr * 0.62) * clamp(safeFloat(spikeExc, 1.0), 0.3, 2.0);

      // 3. Concentric radial transients64 & fastTransient capillary shockwaves
      float capWave = sin(r * 4.6 - wPhase * 15.0) * exp(-r * 0.21) * (0.04 + fastTr * 0.28 + radTr * 0.34);

      // 4. Live 64-bin perimeter harmonic collar
      float rimCollar = exp(-sqr((rn - 0.82) * 14.0)) * (0.08 + bandVal * 0.34 + bandTr * 0.36);

      return (ridge + spikes + capWave + rimCollar) * mask;
    }
  `;

  // --- 1st Draw Call: High-Res Liquid Obsidian Chrome Ferrofluid Plate ---
  const plateGeo = track(new THREE.PlaneGeometry(18, 18, PLATE_SEGS, PLATE_SEGS));
  plateGeo.rotateX(-Math.PI * 0.5);

  const plateUniforms = {
    uBandsTex: { value: dsp.texture },
    uSoftboxEnv: { value: cymaticSoftboxTex },
    uTime: { value: 0 },
    uN1: { value: 2.0 },
    uM1: { value: 5.0 },
    uN2: { value: 3.0 },
    uM2: { value: 4.0 },
    uMorph: { value: 0.0 },
    uPunchGroove: { value: 0.2 },
    uFastTransient: { value: 0.0 },
    uWavePhase: { value: 0.0 },
    uSpikeExcursion: { value: 1.0 },
    uRimGrazing: { value: 1.0 },
    uStageRig: { value: 0 },
  };

  const plateMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: plateUniforms,
    vertexShader: `
      uniform sampler2D uBandsTex;
      uniform float uTime;
      uniform float uN1;
      uniform float uM1;
      uniform float uN2;
      uniform float uM2;
      uniform float uMorph;
      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform float uWavePhase;
      uniform float uSpikeExcursion;

      out vec3 vWorldPos;
      out vec2 vXZ;
      out float vChladni;
      out float vHeight;

      ${GLSL3_SAFETY_HELPERS}
      ${CHLADNI_FERRO_GLSL}

      void main() {
        vec3 p = position;
        float ch;
        float h = ferroHeightAt(p.xz, uTime, uN1, uM1, uN2, uM2, uMorph, uPunchGroove, uFastTransient, uWavePhase, uSpikeExcursion, uBandsTex, ch);
        p.y += h;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vXZ = p.xz;
        vChladni = ch;
        vHeight = h;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec2 vXZ;
      in float vChladni;
      in float vHeight;
      out vec4 fragColor;

      uniform sampler2D uBandsTex;
      uniform sampler2D uSoftboxEnv;
      uniform float uTime;
      uniform float uN1;
      uniform float uM1;
      uniform float uN2;
      uniform float uM2;
      uniform float uMorph;
      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform float uWavePhase;
      uniform float uSpikeExcursion;
      uniform float uRimGrazing;
      uniform float uStageRig;

      ${GLSL3_SAFETY_HELPERS}
      ${CHLADNI_FERRO_GLSL}

      // Crisp photographic darkroom stripbox studio environment (2048px softbox texture + analytical rim bars)
      vec3 darkroomEnv(vec3 R, float rig) {
        vec3 d = safeNormalize(R, vec3(0.0, 1.0, 0.0));
        vec2 envUv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -0.999, 0.999)) * 0.31830989 + 0.5);
        vec3 col = texture(uSoftboxEnv, envUv).rgb * 0.65 + vec3(0.006, 0.009, 0.016);
        // Overhead precision rectangular softbox ribbon
        float overhead = smoothstep(0.60, 0.90, d.y) * (1.0 - smoothstep(0.08, 0.55, abs(d.x))) * (1.0 - smoothstep(0.25, 0.88, abs(d.z)));
        // Twin angled rim stripboxes (cyan left, warm champagne-amber right)
        float stripL = smoothstep(0.82, 0.985, dot(d, safeNormalize(vec3(-0.78, 0.42, -0.45), vec3(0.0, 1.0, 0.0))));
        float stripR = smoothstep(0.82, 0.985, dot(d, safeNormalize(vec3(0.76, 0.36, 0.52), vec3(0.0, 1.0, 0.0))));
        float lowRim = exp(-abs(d.y - 0.08) * 14.0) * smoothstep(0.1, 0.9, abs(d.x));

        if (rig > 0.5 && rig < 1.5) {
          col += vec3(1.85, 1.62, 1.25) * overhead * 1.15;
          col += vec3(2.2, 1.45, 0.65) * stripL * 1.3;
          col += vec3(0.85, 1.15, 1.75) * stripR * 1.1;
        } else if (rig > 1.5 && rig < 2.5) {
          col += vec3(1.25, 1.65, 2.05) * overhead * 1.1;
          col += vec3(0.25, 1.95, 2.15) * stripL * 1.35;
          col += vec3(1.85, 0.42, 1.95) * stripR * 1.25;
        } else {
          col += vec3(1.45, 1.62, 1.95) * overhead * 1.05;
          col += vec3(0.28, 1.45, 2.25) * stripL * 1.45;
          col += vec3(2.15, 1.58, 0.88) * stripR * 1.18;
        }
        col += vec3(0.14, 0.28, 0.52) * lowRim * 0.65;
        return col;
      }

      void main() {
        float r = length(vXZ);

        // Analytical per-fragment gradient normal (razor sharp on every Rosensweig spike!)
        float eps = 0.045;
        float chC, chX, chZ;
        float hC = ferroHeightAt(vXZ, uTime, uN1, uM1, uN2, uM2, uMorph, uPunchGroove, uFastTransient, uWavePhase, uSpikeExcursion, uBandsTex, chC);
        float hX = ferroHeightAt(vXZ + vec2(eps, 0.0), uTime, uN1, uM1, uN2, uM2, uMorph, uPunchGroove, uFastTransient, uWavePhase, uSpikeExcursion, uBandsTex, chX);
        float hZ = ferroHeightAt(vXZ + vec2(0.0, eps), uTime, uN1, uM1, uN2, uM2, uMorph, uPunchGroove, uFastTransient, uWavePhase, uSpikeExcursion, uBandsTex, chZ);

        vec3 Ngeo = safeNormalize(vec3(-(hX - hC) / eps, 1.0, -(hZ - hC) / eps), vec3(0.0, 1.0, 0.0));
        vec3 Nscr = safeNormalize(cross(dFdy(vWorldPos), dFdx(vWorldPos)), Ngeo);
        vec3 N = safeNormalize(mix(Ngeo, Nscr, 0.14), Ngeo);

        // Hairline luminous Chladni nodal zero-crossing etching (computed before discard for valid 2x2 quads)
        float fw = max(0.006, length(vec2(dFdx(chC), dFdy(chC))));
        if (r > 8.12) discard;

        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));
        float NdotV = max(0.0, dot(N, V));
        vec3 R = reflect(-V, N);

        // Fresnel + subtle Cauchy prismatic dispersion on grazing obsidian flanks
        float fresnel = 0.06 + 0.94 * safePow(1.0 - NdotV, 4.2);
        vec3 dispShift = cross(N, V) * 0.055 * (1.0 - NdotV);
        vec3 envR = darkroomEnv(R + dispShift, uStageRig);
        vec3 envG = darkroomEnv(R, uStageRig);
        vec3 envB = darkroomEnv(R - dispShift, uStageRig);
        vec3 envCol = vec3(envR.r, envG.g, envB.b);

        // Deep obsidian liquid metal base
        vec3 baseObsidian = vec3(0.005, 0.007, 0.013);
        vec3 Lkey = safeNormalize(vec3(0.55, 0.78, 0.48), vec3(0.0, 1.0, 0.0));
        vec3 Hkey = safeNormalize(Lkey + V, N);
        float specTight = safePow(max(0.0, dot(N, Hkey)), 180.0) * 1.9;
        float specBroad = safePow(max(0.0, dot(N, Hkey)), 32.0) * 0.14;

        float radTr = texture(uBandsTex, vec2(clamp(r / 8.12, 0.0, 1.0), 0.5)).b;
        float angTr = texture(uBandsTex, vec2(fract((atan(vXZ.y, vXZ.x) + 3.14159265) / 6.2831853), 0.5)).b;
        float localTr = max(radTr, angTr);

        float nodalLine = (1.0 - smoothstep(0.0, fw * 1.8, abs(chC))) * (1.0 - smoothstep(0.84, 1.0, r / 8.12));
        float nodalGlow = exp(-chC * chC * 110.0) * (0.20 + uFastTransient * 0.42 + localTr * 0.56);
        vec3 nodalTint = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(1.55, 1.08, 0.36)
          : vec3(0.14, 1.12, 1.95);

        // Subtle metallic sheen along raised spike crowns (never white wash!)
        float tipMask = smoothstep(0.55, 1.45, max(0.0, hC));
        vec3 tipGlint = vec3(0.28, 0.52, 0.85) * tipMask * (0.14 + uPunchGroove * 0.24 + uFastTransient * 0.26 + localTr * 0.38);

        float rimMul = clamp(safeFloat(uRimGrazing, 1.0), 0.3, 2.0);
        vec3 col = baseObsidian + envCol * fresnel * (0.82 * rimMul) + vec3(specTight + specBroad)
                 + nodalTint * (nodalLine * 1.05 + nodalGlow * 0.30)
                 + tipGlint * rimMul;

        // Dark anodized perimeter chamfer seam
        float rimFade = 1.0 - smoothstep(7.92, 8.12, r);
        fragColor = vec4(clampHdr(col * rimFade), 1.0);
      }
    `,
  }));

  const plateMesh = new THREE.Mesh(plateGeo, plateMat);
  scene.add(plateMesh);

  // --- 2nd Draw Call: Machined Dark Titanium Magnetic Resonator Bezel ---
  const studioPmremEnvCymatic = getStudioSoftboxEnvMap(options.renderer);
  if (studioPmremEnvCymatic) {
    scene.environment = studioPmremEnvCymatic;
    scene.environmentIntensity = 1.45;
  }
  const bezelGeo = track(createMachinedRingGeometry(7.96, 8.78, 0.88, 0.095, 128));
  const bezelMat = track(new THREE.MeshStandardMaterial({
    color: 0x222832,
    normalMap: cuNormalMap,
    roughnessMap: cuRoughMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    metalness: 0.94,
    roughness: 0.24,
    envMap: studioPmremEnvCymatic || library?.envRT?.texture || null,
    envMapIntensity: 1.45,
  }));
  const bezelMesh = new THREE.Mesh(bezelGeo, bezelMat);
  bezelMesh.position.y = -0.14;
  scene.add(bezelMesh);

  // --- 3rd Draw Call: 24,000 GPU-Advected Cymatic Grains Snapping to Nodal Zero-Lines ---
  const seedPos = new Float32Array(GRAIN_COUNT * 4);
  const rand = mulberry32(41729);
  for (let i = 0; i < GRAIN_COUNT; i++) {
    const a = rand() * TAU;
    const rad = Math.sqrt(rand()) * 7.85;
    seedPos[i * 4] = Math.cos(a) * rad;
    seedPos[i * 4 + 1] = Math.sin(a) * rad;
    seedPos[i * 4 + 2] = rand();
    seedPos[i * 4 + 3] = 0.6 + rand() * 0.9;
  }

  const baseDotGeo = new THREE.PlaneGeometry(1, 1);
  const grainGeo = track(new THREE.InstancedBufferGeometry());
  grainGeo.index = baseDotGeo.index;
  grainGeo.attributes.position = baseDotGeo.attributes.position;
  grainGeo.attributes.uv = baseDotGeo.attributes.uv;
  grainGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seedPos, 4));
  grainGeo.instanceCount = GRAIN_COUNT;
  baseDotGeo.dispose();

  const grainUniforms = {
    uBandsTex: { value: dsp.texture },
    uTime: { value: 0 },
    uN1: { value: 2.0 },
    uM1: { value: 5.0 },
    uN2: { value: 3.0 },
    uM2: { value: 4.0 },
    uMorph: { value: 0.0 },
    uPunchGroove: { value: 0.2 },
    uFastTransient: { value: 0.0 },
    uWavePhase: { value: 0.0 },
    uSpikeExcursion: { value: 1.0 },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uPixelRatio: { value: 1 },
    uStageRig: { value: 0 },
  };

  const grainMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: grainUniforms,
    vertexShader: `
      in vec4 aSeed;
      uniform sampler2D uBandsTex;
      uniform float uTime;
      uniform float uN1;
      uniform float uM1;
      uniform float uN2;
      uniform float uM2;
      uniform float uMorph;
      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform float uWavePhase;
      uniform float uSpikeExcursion;
      uniform vec2 uResolution;
      uniform float uPixelRatio;

      out vec2 vUv;
      out float vNodal;
      out float vErupt;

      ${GLSL3_SAFETY_HELPERS}
      ${CHLADNI_FERRO_GLSL}

      void main() {
        vUv = uv;
        vec2 p = aSeed.xy;
        float r0 = max(0.01, length(p));
        float jitter = aSeed.z;

        // 5-step analytical gradient descent snaps grains straight into live Chladni zero-crossings!
        float eps = 0.08;
        float stepGain = 0.58;
        float absC = 0.0;
        for (int k = 0; k < 5; k++) {
          vec2 pn = p / 8.1;
          float c = mix(chladniWave(pn, uN1, uM1), chladniWave(pn, uN2, uM2), uMorph);
          float cx = mix(chladniWave((p + vec2(eps, 0.0)) / 8.1, uN1, uM1), chladniWave((p + vec2(eps, 0.0)) / 8.1, uN2, uM2), uMorph);
          float cz = mix(chladniWave((p + vec2(0.0, eps)) / 8.1, uN1, uM1), chladniWave((p + vec2(0.0, eps)) / 8.1, uN2, uM2), uMorph);
          vec2 g = vec2((abs(cx) - abs(c)) / eps, (abs(cz) - abs(c)) / eps);
          float gLen = length(g);
          if (gLen > 1e-4) {
            p -= (g / gLen) * min(0.85, abs(c) * stepGain);
          }
          absC = abs(c);
        }

        // Clamp within circular resonator dish
        float pr = length(p);
        if (pr > 7.85) p *= 7.85 / pr;

        float ch;
        float plateY = ferroHeightAt(p, uTime, uN1, uM1, uN2, uM2, uMorph, uPunchGroove, uFastTransient, uWavePhase, uSpikeExcursion, uBandsTex, ch);
        float radTr = texture(uBandsTex, vec2(clamp(pr / 8.1, 0.0, 1.0), 0.5)).b;
        float angTr = texture(uBandsTex, vec2(fract((atan(p.y, p.x) + 3.14159265) / 6.2831853), 0.5)).b;
        float grainTr = max(radTr, angTr);
        float erupt = safePow(max(0.0, uFastTransient * 0.58 + grainTr * 0.82 + (1.0 - smoothstep(0.0, 0.20, absC)) * uPunchGroove * 0.30), 1.25)
                    * (0.28 + 1.15 * abs(sin(jitter * 43.1 + uTime * 7.5)));
        float hover = 0.05 + erupt * 0.85;
        vec3 worldPos = vec3(p.x, plateY + hover, p.y);

        vNodal = exp(-absC * absC * 64.0);
        vErupt = clamp(erupt, 0.0, 1.0);

        vec4 mv = modelViewMatrix * vec4(worldPos, 1.0);
        float sz = (0.018 + 0.018 * aSeed.w + vErupt * 0.016);
        float minPxWorld = (0.95 * uPixelRatio / max(320.0, uResolution.y)) * max(1.0, -mv.z);
        float finalSz = max(sz, minPxWorld);
        mv.xy += (uv - 0.5) * finalSz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      in float vNodal;
      in float vErupt;
      out vec4 fragColor;
      uniform float uStageRig;
      ${GLSL3_SAFETY_HELPERS}
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * 5.8);
        vec3 cCyan = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(1.55, 1.05, 0.42)
          : (uStageRig > 1.5 && uStageRig < 2.5 ? vec3(0.22, 1.45, 1.35) : vec3(0.18, 1.12, 1.95));
        vec3 cHot = vec3(2.2, 1.95, 1.48);
        vec3 col = mix(cCyan, cHot, clamp(vErupt * 0.65 + vNodal * 0.22, 0.0, 1.0));
        float a = core * (0.14 + 0.34 * vNodal + 0.36 * vErupt);
        float dNorm = ${isSoft ? '0.78' : '0.24'};
        fragColor = vec4(clampHdr(col * a * dNorm), 1.0);
      }
    `,
  }));

  const grainMesh = new THREE.Mesh(grainGeo, grainMat);
  grainMesh.frustumCulled = false;
  scene.add(grainMesh);

  // --- 4th Draw Call: Subtle Dark Optical Studio Floor Grid ---
  const floorGeo = track(new THREE.PlaneGeometry(42, 42));
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorUniforms = {
    uPunchGroove: { value: 0 },
  };
  const floorMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    uniforms: floorUniforms,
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
      uniform float uPunchGroove;
      ${GLSL3_SAFETY_HELPERS}
      void main() {
        float r = length(vXZ);
        float rings = 1.0 - smoothstep(0.0, 0.03, abs(fract(r * 0.35) - 0.5));
        vec2 gc = vXZ * 0.5;
        vec2 g = abs(fract(gc - 0.5) - 0.5);
        vec2 fw = max(vec2(0.005), vec2(length(vec2(dFdx(gc.x), dFdy(gc.x))), length(vec2(dFdx(gc.y), dFdy(gc.y)))));
        float grid = max(1.0 - smoothstep(0.0, fw.x * 1.4, g.x), 1.0 - smoothstep(0.0, fw.y * 1.4, g.y));
        float halo = exp(-sqr((r - 8.8) * 0.55)) * (0.28 + uPunchGroove * 0.45);
        float fade = exp(-r * r * 0.006);
        vec3 col = vec3(0.04, 0.14, 0.32) * (grid * 0.32 + rings * 0.18 + halo) * fade;
        fragColor = vec4(clampHdr(col), clamp((grid * 0.3 + halo * 0.7) * fade, 0.0, 1.0));
      }
    `,
  }));
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = -0.62;
  scene.add(floorMesh);

  return {
    id: 'cymatic-ferrofluid-plate',
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    vFovDeg: 40,
    exposure: 1.02,
    chromatic: 0.0010,
    vignette: 0.30,
    grain: 0.011,
    anamorphic: 0.14,
    anamorphicTint: 0x8cc8ff,
    bloom: { strength: 0.30, radius: 0.24, threshold: 1.38 },
    initialTime: 1.8,
    cameraConfig: { baseDist: 17.5, heroHalfWidth: 9.2, margin: 1.14, minFactor: 0.88, maxFactor: 1.46 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'cymatic-ferrofluid-plate',
      plateSegments: PLATE_SEGS,
      particleCount: GRAIN_COUNT,
      drawCalls: 4,
      usesAnalyticalNormals: true,
      cornerCrtProp: false,
    }),
    warmup() {},
    preRender() {},
    update({ ballistics: b, camera, yaw = 0, pitch = 0, aspect = 16 / 9, pixelRatio = 1, dt = 1 / 60, audioData, stageRig = 0, resolutionWidth = 1920, resolutionHeight = 1080, macros = null }) {
      const s = dsp.update(b, audioData, dt);
      wavePhase += clamp(dt, 0.002, 0.04) * (0.85 + s.fastTransient * 1.4 + s.punchGroove * 0.5);

      const mv = macros || getMacroValues('cin3d-cymatic-ferrofluid-plate');
      const macroModalOrder = clamp(Number.isFinite(mv.modalFrequencyOrder) ? mv.modalFrequencyOrder : 1.0, 0.5, 2.0);
      const macroSpikeExc = clamp(Number.isFinite(mv.spikeExcursion) ? mv.spikeExcursion : 1.0, 0.3, 2.0);
      const macroRimGrazing = clamp(Number.isFinite(mv.rimGrazing) ? mv.rimGrazing : 1.0, 0.3, 2.0);

      const mode = selectChladniMode(s.centroid, s.punchGroove);
      const framing = computeKineticCameraFraming(aspect, {
        heroHalfWidth: 9.8,
        heroHalfHeight: 6.3,
        vFovDeg: 40,
        margin: 1.16,
        minDist: 17.6,
        maxDist: 28.0,
      });

      const applyUniforms = (u) => {
        u.uTime.value = s.time;
        u.uN1.value = mode.n * macroModalOrder;
        u.uM1.value = mode.m * macroModalOrder;
        u.uN2.value = mode.nNext * macroModalOrder;
        u.uM2.value = mode.mNext * macroModalOrder;
        u.uMorph.value = mode.morph;
        u.uPunchGroove.value = s.punchGroove;
        u.uFastTransient.value = s.fastTransient;
        u.uWavePhase.value = wavePhase;
        u.uSpikeExcursion.value = macroSpikeExc;
        u.uStageRig.value = stageRig;
      };
      applyUniforms(plateUniforms);
      applyUniforms(grainUniforms);
      plateUniforms.uRimGrazing.value = macroRimGrazing;
      grainUniforms.uResolution.value.set(Math.max(320, resolutionWidth), Math.max(200, resolutionHeight));
      grainUniforms.uPixelRatio.value = Math.max(1, pixelRatio || 1);
      floorUniforms.uPunchGroove.value = s.punchGroove;

      if (stageRig === 1) {
        keyLight.color.setHex(0xffdfb0);
        rimLight.color.setHex(0xff9b40);
      } else if (stageRig === 2) {
        keyLight.color.setHex(0x88e8ff);
        rimLight.color.setHex(0xe858ff);
      } else if (stageRig === 3) {
        keyLight.color.setHex(0xa8b4c8);
        rimLight.color.setHex(0x284878);
      } else {
        keyLight.color.setHex(0xdcebff);
        rimLight.color.setHex(0x4cb8ff);
      }
      rimLight.intensity = 1.45 * macroRimGrazing;

      // Stationary Studio Camera Lock (strictly a function of aspect only)
      const safeElev = 0.56;
      camera.position.set(
        0.0,
        Math.sin(safeElev) * framing.distance + 0.4,
        Math.cos(safeElev) * framing.distance
      );
      _lookTarget.set(0, 0.25, 0);
      camera.lookAt(_lookTarget);

      return {
        anamorphic: 0.10 + s.fastTransient * 0.10,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// SCENE 3: DEEP WEB KINETIC LASER & OPTICAL NODE MATRIX
// (`cin3d-deepweb-laser-matrix`) — 64 Chrome Spheres, 48 Lasers, 12 Fan Sheets
// ============================================================================
export function buildDeepWebLaserMatrixScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  const NODE_COUNT = 64;
  const COLS = 16;
  const ROWS = 4;
  const BEAM_COUNT = 48;
  const isSoft = Boolean(options.isSoftwareGl);
  const FAN_COUNT = isSoft ? 12 : 24;

  scene.background = new THREE.Color(0x02040a);
  scene.fog = new THREE.FogExp2(0x02040a, 0.022);
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createKineticDspPack());
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported: options.hdrFloatSupported !== false,
  }));

  // Stage Lights for crisp specular rim highlights on 64 chrome spheres
  const keyLight = new THREE.DirectionalLight(0xcceeff, 2.2);
  keyLight.position.set(8, 14, 10);
  const rimL = new THREE.DirectionalLight(0x28b8ff, 1.8);
  rimL.position.set(-14, 8, -6);
  const rimR = new THREE.DirectionalLight(0xff52b8, 1.3);
  rimR.position.set(14, 7, -6);
  scene.add(keyLight, rimL, rimR);

  // Kinetic physics arrays (pre-allocated, zero GC!)
  const nodePos = new Float32Array(NODE_COUNT * 3);
  const nodeVel = new Float32Array(NODE_COUNT * 3);
  const nodeTargets = new Float32Array(NODE_COUNT * 3);
  const nodeHome = new Float32Array(NODE_COUNT * 3);
  for (let i = 0; i < NODE_COUNT; i++) {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const u = col / (COLS - 1) - 0.5;
    const v = row / (ROWS - 1) - 0.5;
    const hx = u * 25.5;
    const hz = v * 6.8 - 1.2 + Math.cos(u * Math.PI) * 1.4;
    const hy = 4.6 + Math.sin(u * 6.0 + row * 1.1) * 0.9;
    nodeHome[i * 3] = hx;
    nodeHome[i * 3 + 1] = hy;
    nodeHome[i * 3 + 2] = hz;
    nodePos[i * 3] = hx;
    nodePos[i * 3 + 1] = hy;
    nodePos[i * 3 + 2] = hz;
    nodeTargets[i * 3] = hx;
    nodeTargets[i * 3 + 1] = hy;
    nodeTargets[i * 3 + 2] = hz;
  }

  // --- 1st Draw Call: 64 Suspended Obsidian Liquid-Chrome Kinetic Spheres ---
  const sphereGeo = track(new THREE.SphereGeometry(0.24, 28, 20));
  const sphereUniforms = {
    uBandsTex: { value: dsp.texture },
    uTime: { value: 0 },
    uFastTransient: { value: 0 },
    uPunchGroove: { value: 0 },
    uStageRig: { value: 0 },
  };
  const sphereMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: sphereUniforms,
    vertexShader: `
      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out vec3 vLocalNormal;
      flat out int vNodeId;
      void main() {
        vec4 lp = vec4(position, 1.0);
        vec3 n = normal;
        mat4 mWorld = modelMatrix;
        #ifdef USE_INSTANCING
          lp = instanceMatrix * lp;
          mWorld = modelMatrix * instanceMatrix;
        #endif
        vec4 wp = mWorld * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(mWorld) * n);
        vLocalNormal = normalize(n);
        vNodeId = gl_InstanceID;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in vec3 vLocalNormal;
      flat in int vNodeId;
      out vec4 fragColor;

      uniform sampler2D uBandsTex;
      uniform float uTime;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      ${GLSL3_SAFETY_HELPERS}

      vec3 sphereStripEnv(vec3 R, float rig) {
        vec3 d = safeNormalize(R, vec3(0.0, 1.0, 0.0));
        vec3 col = vec3(0.006, 0.009, 0.018);
        // Razor darkroom stripboxes (no cartoon oval reflections)
        float topRibbon = exp(-sqr((d.y - 0.78) * 5.2)) * (1.0 - smoothstep(0.18, 0.62, abs(d.x)));
        float sideL = exp(-sqr((d.x + 0.84) * 7.8)) * smoothstep(-0.35, 0.15, d.y) * (1.0 - smoothstep(0.55, 0.92, d.y));
        float sideR = exp(-sqr((d.x - 0.82) * 7.2)) * smoothstep(-0.28, 0.18, d.y) * (1.0 - smoothstep(0.52, 0.90, d.y));
        float horizon = exp(-sqr(d.y * 9.5)) * 0.45;
        if (rig > 0.5 && rig < 1.5) {
          col += vec3(2.2, 1.75, 1.15) * topRibbon * 1.15;
          col += vec3(2.3, 1.35, 0.45) * sideL * 1.25;
          col += vec3(0.75, 1.15, 1.85) * sideR * 0.95;
          col += vec3(0.45, 0.28, 0.12) * horizon;
        } else if (rig > 1.5 && rig < 2.5) {
          col += vec3(1.5, 2.0, 2.2) * topRibbon * 1.05;
          col += vec3(0.18, 2.1, 1.95) * sideL * 1.3;
          col += vec3(1.85, 0.35, 2.1) * sideR * 1.2;
          col += vec3(0.14, 0.34, 0.52) * horizon;
        } else if (rig > 2.5) {
          col += vec3(1.7, 1.9, 2.1) * topRibbon * 0.95;
          col += vec3(0.8, 1.2, 1.9) * sideL * 1.1;
          col += vec3(0.9, 1.1, 1.6) * sideR * 0.9;
        } else {
          col += vec3(1.65, 1.82, 2.15) * topRibbon * 1.15;
          col += vec3(0.22, 1.62, 2.35) * sideL * 1.35;
          col += vec3(2.25, 0.38, 1.95) * sideR * 1.25;
          col += vec3(0.14, 0.30, 0.62) * horizon;
        }
        return col;
      }

      void main() {
        vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float NdotV = max(0.0, dot(N, V));
        vec3 R = reflect(-V, N);

        float bandU = fract((float(vNodeId) + 0.5) / 64.0);
        vec3 bSample = texture(uBandsTex, vec2(bandU, 0.5)).rgb;
        float band = bSample.r;
        float tr = bSample.b;

        vec3 baseObsidian = vec3(0.005, 0.008, 0.016);
        float fresnel = 0.08 + 0.92 * safePow(1.0 - NdotV, 3.8);
        vec3 envCol = sphereStripEnv(R, uStageRig);

        // Hot laser-strike equatorial & crown filament ring driven by node band + fastTransient
        float eqBand = exp(-sqr(vLocalNormal.y * 14.0));
        float crown = exp(-sqr((vLocalNormal.y - 0.88) * 10.0));
        vec3 strikeTint = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(2.4, 1.55, 0.45)
          : mix(vec3(0.20, 1.65, 2.55), vec3(2.35, 0.42, 2.15), bandU);
        float pulse = (0.18 + band * 0.85 + tr * 1.35 + uFastTransient * 0.65);
        float eqVis = eqBand * pulse * (0.42 + 0.58 * safePow(1.0 - NdotV, 1.6));
        float crownVis = crown * (0.28 + uPunchGroove * 0.55 + uFastTransient * 0.65);

        vec3 col = baseObsidian + envCol * fresnel * 0.92 + strikeTint * (eqVis * 1.10 + crownVis * 0.68);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const spheresMesh = new THREE.InstancedMesh(sphereGeo, sphereMat, NODE_COUNT);
  spheresMesh.frustumCulled = false;
  scene.add(spheresMesh);

  // --- 2nd Draw Call: 64 Winch Suspension Cables rising to overhead truss y=10.2 ---
  const cableStarts = new Float32Array(NODE_COUNT * 3);
  const cableEnds = new Float32Array(NODE_COUNT * 3);
  const cableColors = new Float32Array(NODE_COUNT * 3);
  const cableIntens = new Float32Array(NODE_COUNT);
  const cableBaseGeo = new THREE.PlaneGeometry(1, 1);
  const cableGeo = track(new THREE.InstancedBufferGeometry());
  cableGeo.index = cableBaseGeo.index;
  cableGeo.attributes.position = cableBaseGeo.attributes.position;
  cableGeo.attributes.uv = cableBaseGeo.attributes.uv;
  cableBaseGeo.dispose();
  const cableStartAttr = new THREE.InstancedBufferAttribute(cableStarts, 3);
  const cableEndAttr = new THREE.InstancedBufferAttribute(cableEnds, 3);
  const cableColorAttr = new THREE.InstancedBufferAttribute(cableColors, 3);
  const cableIntenAttr = new THREE.InstancedBufferAttribute(cableIntens, 1);
  cableGeo.setAttribute('aStart', cableStartAttr);
  cableGeo.setAttribute('aEnd', cableEndAttr);
  cableGeo.setAttribute('aColor', cableColorAttr);
  cableGeo.setAttribute('aIntensity', cableIntenAttr);
  cableGeo.instanceCount = NODE_COUNT;

  const laserBeamVert = `
    in vec3 aStart;
    in vec3 aEnd;
    in vec3 aColor;
    in float aIntensity;
    uniform float uBeamWidth;
    uniform vec2 uResolution;
    uniform float uPixelRatio;

    out vec2 vUv;
    out vec3 vColor;
    out float vIntensity;
    out float vBandU;

    ${GLSL3_SAFETY_HELPERS}

    void main() {
      vUv = uv;
      vColor = aColor;
      vIntensity = aIntensity;
      vBandU = fract((float(gl_InstanceID) + 0.5) / 64.0);

      vec3 p0 = safeVec3(aStart);
      vec3 p1 = safeVec3(aEnd);
      vec3 axis = p1 - p0;
      float segLen = max(0.01, length(axis));
      vec3 dir = axis / segLen;
      vec3 mid = mix(p0, p1, uv.y);
      vec3 toCam = safeNormalize(cameraPosition - mid, vec3(0.0, 0.0, 1.0));
      vec3 right = safeNormalize(cross(dir, toCam), vec3(1.0, 0.0, 0.0));

      vec4 mv = modelViewMatrix * vec4(mid, 1.0);
      float minPxWorld = (uBeamWidth * 28.0 * uPixelRatio / max(320.0, uResolution.y)) * max(1.0, -mv.z);
      float halfW = max(uBeamWidth, minPxWorld * 0.5);
      vec3 wp = mid + right * ((uv.x - 0.5) * 2.0 * halfW);
      gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
    }
  `;

  const cableMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uBeamWidth: { value: 0.018 },
      uResolution: { value: new THREE.Vector2(1920, 1080) },
      uPixelRatio: { value: 1 },
    },
    vertexShader: laserBeamVert,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      in vec3 vColor;
      in float vIntensity;
      in float vBandU;
      out vec4 fragColor;
      ${GLSL3_SAFETY_HELPERS}
      void main() {
        float d = abs(vUv.x - 0.5) * 2.0;
        float core = exp(-d * d * 8.5);
        float fade = smoothstep(0.0, 0.05, vUv.y) * (1.0 - smoothstep(0.95, 1.0, vUv.y));
        vec3 col = clampHdr(vColor * core * fade * vIntensity);
        fragColor = vec4(col, clamp(core * fade * vIntensity, 0.0, 1.0));
      }
    `,
  }));
  const cablesMesh = new THREE.Mesh(cableGeo, cableMat);
  cablesMesh.frustumCulled = false;
  scene.add(cablesMesh);

  // --- 3rd Draw Call: Overhead Structural Dark Truss Rail ---
  const studioPmremEnvLaser = getStudioSoftboxEnvMap(options.renderer);
  if (studioPmremEnvLaser) {
    scene.environment = studioPmremEnvLaser;
    scene.environmentIntensity = 1.35;
  }
  const trussGeo = track(createChamferedBoxGeometry(30.5, 0.34, 8.8, 0.08, 3));
  const trussMat = track(new THREE.MeshStandardMaterial({
    color: 0x0b0f17,
    metalness: 0.90,
    roughness: 0.32,
    envMap: studioPmremEnvLaser || library?.envRT?.texture || null,
    envMapIntensity: 1.4,
  }));
  const trussMesh = new THREE.Mesh(trussGeo, trussMat);
  trussMesh.position.set(0, 10.15, -1.2);
  scene.add(trussMesh);

  // --- 4th Draw Call: 48 Analytically AA Collimated Laser Beams w/ Prism Split & Node-Strike Flares ---
  const beamStarts = new Float32Array(BEAM_COUNT * 3);
  const beamEnds = new Float32Array(BEAM_COUNT * 3);
  const beamColors = new Float32Array(BEAM_COUNT * 3);
  const beamIntens = new Float32Array(BEAM_COUNT);
  const beamBaseGeo = new THREE.PlaneGeometry(1, 1);
  const beamGeo = track(new THREE.InstancedBufferGeometry());
  beamGeo.index = beamBaseGeo.index;
  beamGeo.attributes.position = beamBaseGeo.attributes.position;
  beamGeo.attributes.uv = beamBaseGeo.attributes.uv;
  beamBaseGeo.dispose();
  const beamStartAttr = new THREE.InstancedBufferAttribute(beamStarts, 3);
  const beamEndAttr = new THREE.InstancedBufferAttribute(beamEnds, 3);
  const beamColorAttr = new THREE.InstancedBufferAttribute(beamColors, 3);
  const beamIntenAttr = new THREE.InstancedBufferAttribute(beamIntens, 1);
  beamGeo.setAttribute('aStart', beamStartAttr);
  beamGeo.setAttribute('aEnd', beamEndAttr);
  beamGeo.setAttribute('aColor', beamColorAttr);
  beamGeo.setAttribute('aIntensity', beamIntenAttr);
  beamGeo.instanceCount = BEAM_COUNT;

  const beamUniforms = {
    uBandsTex: { value: dsp.texture },
    uBeamWidth: { value: 0.044 },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uPixelRatio: { value: 1 },
    uTime: { value: 0 },
    uFastTransient: { value: 0 },
  };
  const beamMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: beamUniforms,
    vertexShader: laserBeamVert,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      in vec3 vColor;
      in float vIntensity;
      in float vBandU;
      out vec4 fragColor;
      uniform sampler2D uBandsTex;
      uniform float uTime;
      uniform float uFastTransient;
      ${GLSL3_SAFETY_HELPERS}
      void main() {
        float x = (vUv.x - 0.5) * 2.0;
        float beamTr = texture(uBandsTex, vec2(vBandU, 0.5)).b;
        // Analytical razor laser core + prism chromatic split offset across R / G / B!
        float coreR = exp(-sqr((x - 0.14) * 9.5));
        float coreG = exp(-sqr(x * 10.5));
        float coreB = exp(-sqr((x + 0.14) * 9.5));
        vec3 prism = vec3(coreR, coreG, coreB);

        float halo = exp(-x * x * 3.2) * 0.22;
        // Instantaneous traveling strobe chase along beam length on per-beam transients64 & fastTransient
        float chase = 0.72 + 0.85 * exp(-sqr((fract(vUv.y * 1.5 - uTime * 3.8) - 0.5) * 6.0)) * (0.20 + uFastTransient * 0.95 + beamTr * 1.35);
        // Incandescent node-strike specular flares at both endpoints
        float flareEnd = exp(-vUv.y * 22.0) + exp(-(1.0 - vUv.y) * 22.0);
        float flareSpot = exp(-x * x * 3.8) * flareEnd * (0.68 + uFastTransient * 0.65 + beamTr * 1.10);

        vec3 coreWhite = vec3(0.55, 0.58, 0.65) * coreG * 0.42;
        vec3 col = (vColor * (prism * 0.72 + halo) + coreWhite) * chase + mix(vColor, vec3(1.8, 1.75, 1.7), 0.45) * flareSpot;
        col = clampHdr(col * vIntensity * 0.46);
        fragColor = vec4(col, 1.0);
      }
    `,
  }));
  const beamsMesh = new THREE.Mesh(beamGeo, beamMat);
  beamsMesh.frustumCulled = false;
  scene.add(beamsMesh);

  // --- 5th Draw Call: 12 Sweeping Volumetric Laser Fan Sheets ---
  const fanParams = new Float32Array(FAN_COUNT * 4); // xOrigin, yaw, pitch, hueShift
  for (let i = 0; i < FAN_COUNT; i++) {
    const u = i / (FAN_COUNT - 1) - 0.5;
    fanParams[i * 4] = u * 26.0;
    fanParams[i * 4 + 1] = u * 0.55;
    fanParams[i * 4 + 2] = i % 2 === 0 ? 1.0 : -1.0;
    fanParams[i * 4 + 3] = i / FAN_COUNT;
  }
  const fanBaseGeo = new THREE.PlaneGeometry(1, 1);
  const fanGeo = track(new THREE.InstancedBufferGeometry());
  fanGeo.index = fanBaseGeo.index;
  fanGeo.attributes.position = fanBaseGeo.attributes.position;
  fanGeo.attributes.uv = fanBaseGeo.attributes.uv;
  fanBaseGeo.dispose();
  fanGeo.setAttribute('aFan', new THREE.InstancedBufferAttribute(fanParams, 4));
  fanGeo.instanceCount = FAN_COUNT;

  const fanUniforms = {
    uBandsTex: { value: dsp.texture },
    uTime: { value: 0 },
    uPunchGroove: { value: 0 },
    uFastTransient: { value: 0 },
    uMid: { value: 0.3 },
    uHigh: { value: 0.25 },
    uStageRig: { value: 0 },
  };
  const fanMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: fanUniforms,
    vertexShader: `
      in vec4 aFan;
      uniform sampler2D uBandsTex;
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uMid;
      out vec2 vUv;
      out float vHue;
      void main() {
        vUv = uv;
        vHue = aFan.w;
        float fanTr = texture(uBandsTex, vec2(clamp(aFan.w + 0.5 / 64.0, 0.0, 1.0), 0.5)).b;
        // Trapezoidal fan sheet sweeping down from overhead projector truss
        float width = mix(0.28, 7.6 + uPunchGroove * 2.8 + fanTr * 2.2, uv.y);
        float len = 12.2;
        vec3 local = vec3((uv.x - 0.5) * width, -uv.y * len, 0.0);

        float sweepZ = sin(uTime * (0.68 + aFan.w * 0.45) + aFan.w * 6.2831) * (0.48 + uMid * 0.34 + fanTr * 0.16) * aFan.z;
        float sweepX = cos(uTime * (0.52 + aFan.w * 0.35) + aFan.y * 5.0) * 0.28;
        float cz = cos(sweepZ), sz = sin(sweepZ);
        float cx = cos(sweepX), sx = sin(sweepX);
        local.xy = mat2(cz, -sz, sz, cz) * local.xy;
        local.yz = mat2(cx, -sx, sx, cx) * local.yz;

        vec3 wp = local + vec3(aFan.x, 9.95, -2.2 + sin(aFan.w * 9.0) * 2.4);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      in float vHue;
      out vec4 fragColor;
      uniform sampler2D uBandsTex;
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform float uHigh;
      uniform float uStageRig;
      ${GLSL3_SAFETY_HELPERS}
      void main() {
        float x = (vUv.x - 0.5) * 2.0;
        float fanTr = texture(uBandsTex, vec2(clamp(vHue + 0.5 / 64.0, 0.0, 1.0), 0.5)).b;
        float fanEdge = 1.0 - smoothstep(0.68, 1.0, abs(x));
        float distFade = exp(-vUv.y * 1.45) * smoothstep(0.0, 0.06, vUv.y);
        // Crisp silky internal volumetric ray striations across sheet
        float rays = safePow(0.5 + 0.5 * sin(x * 20.0 + sin(uTime * 1.4 + vHue * 6.28) * 1.8), 2.4);
        float haze = 0.22 + 0.78 * rays;

        vec3 colA = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(1.55, 0.98, 0.28)
          : (uStageRig > 1.5 && uStageRig < 2.5 ? vec3(0.06, 1.45, 1.25) : vec3(0.06, 0.95, 1.85));
        vec3 colB = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(0.32, 0.68, 1.55)
          : vec3(1.48, 0.20, 1.38);
        vec3 col = mix(colA, colB, fract(vHue * 2.1 + 0.15));

        // Volumetric Henyey-Greenstein Mie forward-scattering haze + chromatic beam-splitter dispersion
        float mieLayer = 0.55 + 0.45 * exp(-sqr((vUv.y - 0.35) * 2.2));
        vec3 prismTint = vec3(
          col.r * (0.94 + 0.18 * sin(x * 8.0 + uTime * 1.2)),
          col.g,
          col.b * (0.94 + 0.18 * cos(x * 8.0 - uTime * 1.1))
        );
        float fanNorm = ${isSoft ? '1.15' : '0.68'};
        float a = fanEdge * distFade * haze * mieLayer * (0.065 + uPunchGroove * 0.065 + uFastTransient * 0.085 + fanTr * 0.14 + uHigh * 0.045);
        fragColor = vec4(clampHdr(prismTint * a * fanNorm), 1.0);
      }
    `,
  }));
  const fansMesh = new THREE.Mesh(fanGeo, fanMat);
  fansMesh.frustumCulled = false;
  scene.add(fansMesh);

  // --- 6th Draw Call: Dark Wet-Slate Reflective Studio Floor (with real planar reflection!) ---
  const floorGeo = track(new THREE.PlaneGeometry(54, 34));
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorUniforms = {
    uReflectTex: { value: planarRefl.texture },
    uTextureMatrix: { value: planarRefl.textureMatrix },
    uTime: { value: 0 },
    uPunchGroove: { value: 0 },
  };
  const floorMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: floorUniforms,
    vertexShader: `
      uniform mat4 uTextureMatrix;
      out vec4 vReflectCoord;
      out vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vReflectCoord = uTextureMatrix * wp;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec4 vReflectCoord;
      in vec3 vWorldPos;
      out vec4 fragColor;
      uniform sampler2D uReflectTex;
      uniform float uTime;
      uniform float uPunchGroove;
      ${GLSL3_SAFETY_HELPERS}
      void main() {
        vec2 p = vWorldPos.xz;
        // Honed wet-slate architectural joints
        vec2 tc = p * 0.35;
        vec2 tile = abs(fract(tc - 0.5) - 0.5);
        vec2 fw = max(vec2(0.005), vec2(length(vec2(dFdx(tc.x), dFdy(tc.x))), length(vec2(dFdx(tc.y), dFdy(tc.y)))));
        float joint = max(1.0 - smoothstep(0.0, fw.x * 1.5, tile.x), 1.0 - smoothstep(0.0, fw.y * 1.5, tile.y));
        // Subtle puddle roughness variation
        float puddle = 0.5 + 0.5 * sin(p.x * 0.42 + sin(p.y * 0.55) * 1.4);
        float ripple = sin(length(p) * 3.2 - uTime * 3.6) * 0.003 * (0.3 + uPunchGroove);

        vec4 rc = vReflectCoord;
        vec2 ruv = rc.xy / max(0.05, rc.w);
        ruv += vec2(ripple, ripple * 0.6) * (0.4 + 0.6 * puddle);
        vec3 refl = safeVec3(texture(uReflectTex, clamp(ruv, vec2(0.002), vec2(0.998))).rgb);

        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));
        float fresnel = 0.28 + 0.66 * safePow(1.0 - max(0.0, V.y), 3.0);
        float distFade = exp(-dot(p, p) * 0.0018);

        vec3 slateBase = vec3(0.006, 0.010, 0.018) + vec3(0.020, 0.036, 0.062) * joint * distFade;
        vec3 col = slateBase + refl * fresnel * (0.72 + 0.32 * puddle) * (1.0 - joint * 0.35) * distFade;
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = 0.0;
  scene.add(floorMesh);

  function syncMatrixGeometry(time, stageRig, tr) {
    // 1. Update 64 Chrome Spheres & 64 suspension cables
    for (let i = 0; i < NODE_COUNT; i++) {
      const o = i * 3;
      const x = nodePos[o];
      const y = nodePos[o + 1];
      const z = nodePos[o + 2];
      const band = dsp.bands64[i];
      const sScale = 0.88 + band * 0.42 + dsp.transients64[i] * 0.36;
      _vecA.set(x, y, z);
      _scaleV.setScalar(sScale);
      _mat4.compose(_vecA, _quatA, _scaleV);
      spheresMesh.setMatrixAt(i, _mat4);

      cableStarts[o] = x;
      cableStarts[o + 1] = y + 0.24 * sScale;
      cableStarts[o + 2] = z;
      cableEnds[o] = nodeHome[o];
      cableEnds[o + 1] = 10.02;
      cableEnds[o + 2] = nodeHome[o + 2];
      cableColors[o] = stageRig === 1 ? 0.95 : 0.24;
      cableColors[o + 1] = stageRig === 1 ? 0.72 : 0.56;
      cableColors[o + 2] = stageRig === 1 ? 0.36 : 0.95;
      cableIntens[i] = 0.22 + band * 0.48;
    }
    spheresMesh.instanceMatrix.needsUpdate = true;
    cableStartAttr.needsUpdate = true;
    cableEndAttr.needsUpdate = true;
    cableColorAttr.needsUpdate = true;
    cableIntenAttr.needsUpdate = true;

    // 2. Re-aim 48 Laser Beams dynamically between moving kinetic nodes & stage emitters
    for (let b = 0; b < BEAM_COUNT; b++) {
      const o = b * 3;
      let ax, ay, az, bx, by, bz;
      if (b < 32) {
        // Inter-node laser web catenaries linking moving spheres
        const i0 = (b * 2) % NODE_COUNT;
        const shift = (b % 3 === 0) ? 17 : ((b % 3 === 1) ? 1 : 15);
        const i1 = (i0 + shift) % NODE_COUNT;
        ax = nodePos[i0 * 3]; ay = nodePos[i0 * 3 + 1]; az = nodePos[i0 * 3 + 2];
        bx = nodePos[i1 * 3]; by = nodePos[i1 * 3 + 1]; bz = nodePos[i1 * 3 + 2];
      } else {
        // 16 truss-projector-to-node vertical/diagonal strike lasers
        const k = b - 32;
        const targetIdx = (k * 4 + (Math.floor(time * 2.0) % 4)) % NODE_COUNT;
        ax = (k / 15 - 0.5) * 26.0;
        ay = 9.95;
        az = -1.2 + Math.sin(k * 0.9 + time * 0.8) * 3.0;
        bx = nodePos[targetIdx * 3];
        by = nodePos[targetIdx * 3 + 1];
        bz = nodePos[targetIdx * 3 + 2];
      }
      beamStarts[o] = ax; beamStarts[o + 1] = ay; beamStarts[o + 2] = az;
      beamEnds[o] = bx; beamEnds[o + 1] = by; beamEnds[o + 2] = bz;

      const bi = (b * 1) % 64;
      const mixP = b / BEAM_COUNT;
      if (stageRig === 1) {
        _colA.setRGB(1.8 - mixP * 0.9, 1.15 - mixP * 0.3, 0.35 + mixP * 1.1);
      } else if (stageRig === 2) {
        _colA.setRGB(0.15 + mixP * 1.45, 1.85 - mixP * 1.2, 1.35 + mixP * 0.65);
      } else if (stageRig === 3) {
        _colA.setRGB(0.65, 1.15, 1.95);
      } else {
        _colA.setRGB(0.12 + mixP * 1.75, 1.55 - mixP * 1.15, 2.25 - mixP * 0.5);
      }
      beamColors[o] = _colA.r;
      beamColors[o + 1] = _colA.g;
      beamColors[o + 2] = _colA.b;

      const strobe = ((b + Math.floor(time * 12.0)) % 5 === 0) ? (0.45 + tr * 1.45) : 0.0;
      beamIntens[b] = 0.42 + dsp.bands64[bi] * 0.85 + dsp.transients64[bi] * 1.25 + strobe;
    }
    beamStartAttr.needsUpdate = true;
    beamEndAttr.needsUpdate = true;
    beamColorAttr.needsUpdate = true;
    beamIntenAttr.needsUpdate = true;
  }

  return {
    id: 'deepweb-laser-matrix',
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    vFovDeg: 45,
    exposure: 1.0,
    chromatic: 0.0011,
    vignette: 0.30,
    grain: 0.011,
    anamorphic: 0.22,
    anamorphicTint: 0x4ae8ff,
    bloom: { strength: 0.44, radius: 0.34, threshold: 1.24 },
    initialTime: 2.0,
    cameraConfig: { baseDist: 17.0, heroHalfWidth: 12.2, margin: 1.10, minFactor: 0.88, maxFactor: 1.48 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'deepweb-laser-matrix',
      sphereCount: NODE_COUNT,
      beamCount: BEAM_COUNT,
      fanSheetCount: FAN_COUNT,
      drawCalls: 6,
      usesPlanarReflection: true,
      stationaryCamera: true,
      cornerCrtProp: false,
    }),
    warmup() {},
    preRender(ren, cam, ctx = {}) {
      planarRefl.render(ren, scene, cam, floorMesh, {
        qualityTier: ctx.qualityTier ?? 0,
        isSoftwareGl: Boolean(ctx.isSoftwareGl),
      });
    },
    update({ ballistics: b, camera, yaw = 0, pitch = 0, aspect = 16 / 9, pixelRatio = 1, dt = 1 / 60, audioData, stageRig = 0, resolutionWidth = 1920, resolutionHeight = 1080 }) {
      const s = dsp.update(b, audioData, dt);

      // Update dynamic cathedral-wave target curtain for all 64 spheres driven by bands64 + punchGroove
      for (let i = 0; i < NODE_COUNT; i++) {
        const o = i * 3;
        const col = i % COLS;
        const row = Math.floor(i / COLS);
        const u = col / (COLS - 1) - 0.5;
        const band = dsp.bands64[i];
        const rowTier = 1.65 + row * 1.45;
        const waveY = Math.sin(u * 9.5 - s.time * 2.2 + row * 1.55) * (1.35 + s.punchGroove * 1.15);
        nodeTargets[o] = nodeHome[o] + Math.sin(s.time * 0.9 + i * 0.4) * 0.35;
        nodeTargets[o + 1] = clamp(rowTier + band * 2.4 + waveY * 0.92, 1.05, 8.85);
        nodeTargets[o + 2] = nodeHome[o + 2] + Math.cos(u * 6.0 + s.time * 1.3 + row) * (0.65 + s.fastTransient * 0.85);
      }

      stepLaserNodeSprings(nodePos, nodeVel, nodeTargets, dt, dsp.transients64);
      syncMatrixGeometry(s.time, stageRig, s.fastTransient);

      const framing = computeKineticCameraFraming(aspect, {
        heroHalfWidth: 12.6,
        heroHalfHeight: 5.5,
        vFovDeg: 45,
        margin: 1.10,
        minDist: 13.5,
        maxDist: 25.0,
      });

      const resW = Math.max(320, resolutionWidth);
      const resH = Math.max(200, resolutionHeight);
      beamUniforms.uResolution.value.set(resW, resH);
      beamUniforms.uPixelRatio.value = Math.max(1, pixelRatio || 1);
      beamUniforms.uTime.value = s.time;
      beamUniforms.uFastTransient.value = s.fastTransient;
      cableMat.uniforms.uResolution.value.set(resW, resH);
      cableMat.uniforms.uPixelRatio.value = Math.max(1, pixelRatio || 1);

      fanUniforms.uTime.value = s.time;
      fanUniforms.uPunchGroove.value = s.punchGroove;
      fanUniforms.uFastTransient.value = s.fastTransient;
      fanUniforms.uMid.value = s.mid;
      fanUniforms.uHigh.value = s.high;
      fanUniforms.uStageRig.value = stageRig;

      floorUniforms.uTime.value = s.time;
      floorUniforms.uPunchGroove.value = s.punchGroove;

      sphereUniforms.uTime.value = s.time;
      sphereUniforms.uFastTransient.value = s.fastTransient;
      sphereUniforms.uPunchGroove.value = s.punchGroove;
      sphereUniforms.uStageRig.value = stageRig;

      // Stationary Studio Camera Lock (strictly a function of aspect only)
      camera.position.set(0.0, 2.95, framing.distance);
      _lookTarget.set(0, 4.15, -1.0);
      camera.lookAt(_lookTarget);

      return {
        anamorphic: 0.18 + s.fastTransient * 0.18,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// SCENE 4: HIGH-VELOCITY ACOUSTIC SPECTRUM & PYRO/PLASMA MATRIX
// (`cin3d-ikeda-acoustic-pyro`) — Pre-Fold AA Wall + 64x24 (1,536-jet) + CFD
// ============================================================================
export function buildIkedaAcousticPyroScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  const renderer = options.renderer || null;
  const initAspect = clamp(Number(options.aspect) || 16 / 9, 1.0, 2.5);
  const GRID_COLS = 64;
  const GRID_ROWS = 24;
  const JET_COUNT = GRID_COLS * GRID_ROWS; // 1,536 jets

  scene.background = new THREE.Color(0x020306);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createKineticDspPack());
  const fallbackFluidTex = track(createFallbackFluidTex());

  const isSoft = Boolean(options.isSoftwareGl);
  // High-def vorticity-confined GPU Navier-Stokes plasma plumes (2048-dye full / compact soft)
  const pyroSolver = renderer
    ? track(new NavierStokesSolver(renderer, {
        profile: 'storm',
        aspect: Math.min(2.5, initAspect),
        qualityTier: options.qualityTier ?? 0,
        isSoftwareGl: isSoft,
        baseVelHeight: isSoft ? 96 : 256,
        dyeMultiplier: isSoft ? 1.5 : 2.0,
        maxDyeWidth: isSoft ? 480 : 2048,
        jacobiIterations: isSoft ? 8 : 24,
      }))
    : null;
  if (pyroSolver) {
    pyroSolver.setVorticityConfinement?.(isSoft ? 1.0 : 1.55);
  }
  const pyroPlanarRefl = track(createPlanarReflection({
    yLevel: -2.58,
    hdrFloatSupported: options.hdrFloatSupported !== false,
    clipBias: 0.05,
  }));

  const configurePyroEmitters = (solver, t, s) => {
    if (!solver) return;
    solver.resetEmitters();
    const boost = 1.1 + s.fastTransient * 1.8 + s.punchGroove * 1.2;
    for (let k = 0; k < 4; k++) {
      const bin = Math.min(63, k * 16 + 6);
      const bVal = dsp.bands64[bin];
      const trVal = dsp.transients64[bin];
      solver.setEmitter(k, {
        x: 0.14 + k * 0.24 + 0.05 * Math.sin(t * 1.8 + k * 1.7),
        y: 0.12 + 0.08 * Math.cos(t * 1.3 + k),
        radius: 0.08,
        fx: Math.sin(t * 3.1 + k * 2.1) * (1.8 + trVal * 3.2),
        fy: (2.2 + bVal * 3.6 + trVal * 2.8) * boost,
        temp: 0.75 + bVal * 0.85,
        dyeR: bVal * 1.4,
        dyeG: trVal * 1.5,
        dyeB: 0.35,
        dyeA: 0.9,
        active: 1.0,
      });
    }
  };

  // --- 1st Draw Call: Fused 2-Quad Opaque Environment (Ikeda Telemetry Wall + Reflective Deck Floor) ---
  const wallGeo = new THREE.PlaneGeometry(25.2, 9.8);
  wallGeo.translate(0, 3.05, -3.45);
  const floorGeo = new THREE.PlaneGeometry(54, 24);
  floorGeo.rotateX(-Math.PI * 0.5);
  floorGeo.translate(0, -2.58, 0.5);

  const wPos = wallGeo.attributes.position.array;
  const wUv = wallGeo.attributes.uv.array;
  const wIdx = wallGeo.index.array;
  const fPos = floorGeo.attributes.position.array;
  const fUv = floorGeo.attributes.uv.array;
  const fIdx = floorGeo.index.array;
  const wVertCount = wallGeo.attributes.position.count;
  const fVertCount = floorGeo.attributes.position.count;

  const envPos = new Float32Array(wPos.length + fPos.length);
  envPos.set(wPos, 0);
  envPos.set(fPos, wPos.length);
  const envUv = new Float32Array(wUv.length + fUv.length);
  envUv.set(wUv, 0);
  envUv.set(fUv, wUv.length);
  const envIsFloor = new Float32Array(wVertCount + fVertCount);
  envIsFloor.fill(0.0, 0, wVertCount);
  envIsFloor.fill(1.0, wVertCount, wVertCount + fVertCount);
  const envIdx = new Uint16Array(wIdx.length + fIdx.length);
  envIdx.set(wIdx, 0);
  for (let i = 0; i < fIdx.length; i++) envIdx[wIdx.length + i] = fIdx[i] + wVertCount;

  const envGeo = track(new THREE.BufferGeometry());
  envGeo.setAttribute('position', new THREE.BufferAttribute(envPos, 3));
  envGeo.setAttribute('uv', new THREE.BufferAttribute(envUv, 2));
  envGeo.setAttribute('aIsFloor', new THREE.BufferAttribute(envIsFloor, 1));
  envGeo.setIndex(new THREE.BufferAttribute(envIdx, 1));
  wallGeo.dispose();
  floorGeo.dispose();

  const wallUniforms = {
    uBandsTex: { value: dsp.texture },
    uReflectTex: { value: pyroPlanarRefl.texture },
    uTextureMatrix: { value: pyroPlanarRefl.textureMatrix },
    uTime: { value: 0 },
    uFastTransient: { value: 0 },
    uPunchGroove: { value: 0 },
    uMacroEnvelope: { value: 0.35 },
    uStageRig: { value: 0 },
  };
  const envMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: wallUniforms,
    vertexShader: `
      uniform mat4 uTextureMatrix;
      in float aIsFloor;
      out vec2 vUv;
      out vec2 vXZ;
      out float vIsFloor;
      out vec4 vReflectCoord;
      void main() {
        vUv = uv;
        vIsFloor = aIsFloor;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        vReflectCoord = uTextureMatrix * wp;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      in vec2 vXZ;
      in float vIsFloor;
      in vec4 vReflectCoord;
      out vec4 fragColor;
      uniform sampler2D uBandsTex;
      uniform sampler2D uReflectTex;
      uniform float uTime;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uMacroEnvelope;
      uniform float uStageRig;
      ${GLSL3_SAFETY_HELPERS}

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      // Pre-fold Euclidean screen-space derivative AA bar/line helper (ZERO stair-step, ZERO moire @ 5K!)
      float aaLine(float coord, float halfWidth) {
        float fw = max(1e-4, length(vec2(dFdx(coord), dFdy(coord))));
        return 1.0 - smoothstep(halfWidth - fw * 0.85, halfWidth + fw * 0.85, abs(coord));
      }

      void main() {
        vec2 uv = vUv;
        vec3 bg = vec3(0.006, 0.008, 0.014);
        vec3 whiteInk = vec3(0.95, 0.98, 1.0);
        vec3 cyanInk = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(2.1, 1.48, 0.48)
          : (uStageRig > 1.5 && uStageRig < 2.5 ? vec3(0.28, 1.95, 1.65) : vec3(0.22, 1.65, 2.35));
        vec3 amberInk = vec3(2.45, 0.62, 0.18);

        // Horizontal panel divider hairline rules
        float divTop = aaLine(uv.y - 0.84, 0.0025);
        float divMid = aaLine(uv.y - 0.44, 0.0025);
        float divBot = aaLine(uv.y - 0.14, 0.0025);
        float dividers = max(max(divTop, divMid), divBot);

        // Band 1 (Top 0.84..1.0): High-velocity binary pulse barcode strip
        float topMask = smoothstep(0.84, 0.85, uv.y) * (1.0 - smoothstep(0.98, 0.99, uv.y));
        float bcX = uv.x * 160.0 + floor(uTime * (14.0 + uMacroEnvelope * 18.0));
        float bcCell = floor(bcX);
        float bcRand = hash12(vec2(bcCell, floor(uTime * (8.0 + uFastTransient * 22.0))));
        float bcGate = step(0.42 - uFastTransient * 0.25, bcRand);
        float bcEdge = aaLine(fract(bcX) - 0.5, 0.36);
        float bcBar = bcGate * bcEdge * topMask;

        // Band 2 (0.44..0.84): Precision 64-bin live spectrum matrix + peaks + transient spikes
        float midMask = smoothstep(0.44, 0.45, uv.y) * (1.0 - smoothstep(0.83, 0.84, uv.y));
        float colF = uv.x * 64.0;
        float colId = floor(colF);
        float colLocal = fract(colF) - 0.5;
        vec3 bData = texture(uBandsTex, vec2((colId + 0.5) / 64.0, 0.5)).rgb;
        float bandVal = bData.r;
        float peakVal = bData.g;
        float trVal = bData.b;

        float colBarW = aaLine(colLocal, 0.34);
        float vNorm = clamp((uv.y - 0.45) / 0.38, 0.0, 1.0);
        // Quantized horizontal micro-segment bars with crisp pre-fold AA
        float segY = fract(vNorm * 24.0) - 0.5;
        float segFill = aaLine(segY, 0.34);
        float barOn = (1.0 - smoothstep(bandVal - 0.01, bandVal + 0.01, vNorm)) * colBarW * segFill;
        float peakTick = aaLine(vNorm - peakVal, 0.014) * aaLine(colLocal, 0.40);
        float trStripe = smoothstep(0.28, 0.85, trVal) * colBarW * smoothstep(bandVal - 0.04, bandVal, vNorm) * (1.0 - smoothstep(min(0.99, bandVal + 0.22), 1.0, vNorm));

        // Band 3 (0.14..0.44): High-speed harmonic vernier grid & scrolling binary data ticks
        float lowerMask = smoothstep(0.14, 0.15, uv.y) * (1.0 - smoothstep(0.43, 0.44, uv.y));
        float gX = fract(uv.x * 64.0) - 0.5;
        float gY = fract((uv.y - 0.14) * 20.0) - 0.5;
        float gridFine = max(aaLine(gX, 0.03), aaLine(gY, 0.04)) * 0.22;
        float scrollBit = hash12(vec2(floor(uv.x * 96.0 + uTime * (12.0 + uPunchGroove * 28.0)), floor(uv.y * 48.0)));
        float dataTicks = smoothstep(0.76 - uFastTransient * 0.24, 0.80, scrollBit) * aaLine(fract(uv.x * 96.0) - 0.5, 0.30) * aaLine(fract(uv.y * 48.0) - 0.5, 0.28);
        float vernier = (gridFine + dataTicks * (0.55 + trVal * 0.72)) * lowerMask;

        // Band 4 (0.0..0.14): Millimeter calibration rule + 64 synced channel strobe LEDs
        float botMask = 1.0 - smoothstep(0.13, 0.14, uv.y);
        float ledOn = aaLine(colLocal, 0.28) * aaLine(uv.y - 0.07, 0.022) * (0.16 + bandVal * 0.85 + trVal * 1.15) * botMask;
        float ruleTick = aaLine(fract(uv.x * 256.0) - 0.5, 0.08) * smoothstep(0.0, 0.035, 0.038 - uv.y) * 0.5;

        // Crisp subtle strobe pulse on strong fastTransient peaks (no washout!)
        float flashStrip = smoothstep(0.62, 0.98, uFastTransient) * aaLine(fract(uv.y * 8.0 + uTime * 4.0) - 0.5, 0.06) * 0.28;

        vec3 wallCol = bg
                     + whiteInk * (bcBar * (0.72 + uFastTransient * 0.65) + dividers * 0.62 + ruleTick + flashStrip)
                     + mix(whiteInk * 0.78, cyanInk, smoothstep(0.2, 0.85, vNorm)) * barOn * midMask * (0.68 + bandVal * 0.55)
                     + amberInk * (trStripe * 1.05 + peakTick * 1.25) * midMask
                     + mix(whiteInk * 0.52, cyanInk, 0.48) * vernier
                     + mix(cyanInk, amberInk, trVal) * ledOn;

        // Reflective dark deck floor branch (per-column uBandsTex .b trVal streak modulation)
        float fColId = floor(min(63.0, clamp((vXZ.x + 11.6) / 23.2, 0.0, 1.0) * 64.0));
        vec3 fb = texture(uBandsTex, vec2((fColId + 0.5) / 64.0, 0.5)).rgb;
        float fTrVal = fb.b;
        float inFront = smoothstep(3.2, 4.4, vXZ.y) * exp(-max(0.0, vXZ.y - 4.0) * 0.34) * exp(-abs(vXZ.x) * 0.055);
        float streak = (0.35 + 0.65 * abs(sin(vXZ.x * 2.2 + uTime * 0.4))) * (fb.r * 0.72 + fTrVal * 1.15);
        vec3 floorTint = uStageRig > 1.5 && uStageRig < 2.5
          ? vec3(0.14, 0.85, 0.95)
          : mix(vec3(0.85, 0.36, 0.10), vec3(0.18, 0.85, 1.25), clamp(fTrVal * 1.1, 0.0, 1.0));
        vec2 ruv = clamp(vReflectCoord.xy / max(0.05, vReflectCoord.w), vec2(0.002), vec2(0.998));
        vec3 reflSample = safeVec3(texture(uReflectTex, ruv).rgb);
        vec3 floorCol = vec3(0.004, 0.006, 0.011) + reflSample * 0.34 * smoothstep(-3.4, 8.0, vXZ.y) + floorTint * streak * inFront * (0.14 + fTrVal * 0.24 + uFastTransient * 0.18);

        vec3 outCol = vIsFloor > 0.5 ? floorCol : wallCol;
        fragColor = vec4(clampHdr(outCol), 1.0);
      }
    `,
  }));
  const envMesh = new THREE.Mesh(envGeo, envMat);
  scene.add(envMesh);

  // --- 2nd Draw Call: 64x24 (1,536-jet) Standing-Wave Plasma / Pyro Jet Grid ---
  const jetMeta = new Float32Array(JET_COUNT * 4); // colNorm, rowNorm, xPos, zPos
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      const idx = r * GRID_COLS + c;
      const u = c / (GRID_COLS - 1);
      const v = r / (GRID_ROWS - 1);
      jetMeta[idx * 4] = u;
      jetMeta[idx * 4 + 1] = v;
      jetMeta[idx * 4 + 2] = (u - 0.5) * 23.2;
      jetMeta[idx * 4 + 3] = -2.25 + v * 5.85;
    }
  }
  const baseJetGeo = new THREE.PlaneGeometry(1, 1);
  const jetGeo = track(new THREE.InstancedBufferGeometry());
  jetGeo.index = baseJetGeo.index;
  jetGeo.attributes.position = baseJetGeo.attributes.position;
  jetGeo.attributes.uv = baseJetGeo.attributes.uv;
  baseJetGeo.dispose();
  jetGeo.setAttribute('aJet', new THREE.InstancedBufferAttribute(jetMeta, 4));
  jetGeo.instanceCount = JET_COUNT;

  const jetUniforms = {
    uBandsTex: { value: dsp.texture },
    uFluidVelTex: { value: pyroSolver ? pyroSolver.velocityTexture : fallbackFluidTex },
    uHasFluid: { value: pyroSolver ? 1.0 : 0.0 },
    uTime: { value: 0 },
    uFastTransient: { value: 0 },
    uPunchGroove: { value: 0 },
    uStageRig: { value: 0 },
  };

  const jetMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: jetUniforms,
    vertexShader: `
      in vec4 aJet;
      uniform sampler2D uBandsTex;
      uniform sampler2D uFluidVelTex;
      uniform float uHasFluid;
      uniform float uTime;
      uniform float uFastTransient;
      uniform float uPunchGroove;

      out vec2 vUv;
      out float vDrive;
      out float vTransient;
      out float vRow;

      ${GLSL3_SAFETY_HELPERS}

      void main() {
        vUv = uv;
        vec3 bSample = texture(uBandsTex, vec2(aJet.x, 0.5)).rgb;
        float band = bSample.r;
        float tr = bSample.b;

        // 2D standing-wave propagation across the 24 depth rows
        float rowWave = 0.5 + 0.5 * cos(aJet.y * 12.56637 - uTime * 9.5 + aJet.x * 9.0);
        float frontBoost = 0.58 + 0.42 * (1.0 - aJet.y);
        float drive = clamp((band * (0.68 + 0.42 * rowWave) + tr * 0.95) * frontBoost + uFastTransient * 0.22 * rowWave, 0.0, 1.8);

        vDrive = drive;
        vTransient = clamp(tr + uFastTransient * 0.4, 0.0, 1.0);
        vRow = aJet.y;

        // Live Navier-Stokes vorticity shear bends vertical flame plumes organically!
        vec2 shear = vec2(0.0);
        if (uHasFluid > 0.5) {
          vec2 vel = safeVec3(vec3(texture(uFluidVelTex, vec2(aJet.x, clamp(0.15 + aJet.y * 0.7, 0.02, 0.98))).xy, 0.0)).xy;
          shear = clamp(vel, vec2(-2.2), vec2(2.2)) * (0.28 + uv.y * 0.45);
        }

        float jetH = 0.06 + drive * (2.25 + uPunchGroove * 0.55);
        float jetW = 0.11 + drive * 0.085;

        // Camera-facing vertical flame/plasma billboard rooted on the steel deck y = -2.35
        vec3 basePos = vec3(aJet.z, -2.35, aJet.w);
        vec3 toCam = safeNormalize(vec3(cameraPosition.x - basePos.x, 0.0, cameraPosition.z - basePos.z), vec3(0.0, 0.0, 1.0));
        vec3 right = vec3(toCam.z, 0.0, -toCam.x);

        vec3 wp = basePos
                + right * ((uv.x - 0.5) * jetW + shear.x * uv.y * 0.35)
                + vec3(0.0, uv.y * jetH, shear.y * uv.y * 0.16);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      in float vDrive;
      in float vTransient;
      in float vRow;
      out vec4 fragColor;
      uniform float uTime;
      uniform float uStageRig;
      ${GLSL3_SAFETY_HELPERS}
      void main() {
        float x = (vUv.x - 0.5) * 2.0;
        float taper = mix(1.0, 0.22, safePow(vUv.y, 0.82));
        float radial = exp(-sqr(x / max(0.10, taper)) * 5.2);
        // Supersonic shock-diamond plasma striations along vertical plume
        float shock = 0.65 + 0.45 * sin(vUv.y * 24.0 - uTime * 28.0);
        float vEnv = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));

        // Blackbody tungsten-orange base -> molten gold core -> electric-cyan plasma needle tips!
        float heat = clamp(0.16 + vUv.y * 0.72 + vDrive * 0.24, 0.0, 1.25);
        vec3 colSoot = vec3(0.45, 0.06, 0.01);
        vec3 colEmber = vec3(1.55, 0.34, 0.03);
        vec3 colGold = vec3(2.15, 1.24, 0.18);
        vec3 colCyan = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(2.45, 1.85, 0.72)
          : (uStageRig > 1.5 && uStageRig < 2.5 ? vec3(0.18, 1.85, 1.55) : vec3(0.18, 1.68, 2.55));

        vec3 col = mix(colSoot, colEmber, smoothstep(0.0, 0.34, heat));
        col = mix(col, colGold, smoothstep(0.32, 0.68, heat));
        col = mix(col, colCyan, smoothstep(0.76, 1.12, heat + vTransient * 0.18 * vUv.y));

        // 24 depth rows overlap additively -> keep per-jet weight crisp (~0.105) with a = 1.0!
        float a = radial * vEnv * shock * clamp(vDrive * 0.88, 0.0, 1.0) * (0.45 + 0.55 * (1.0 - vRow));
        fragColor = vec4(clampHdr(col * a * 0.115), 1.0);
      }
    `,
  }));
  const jetsMesh = new THREE.Mesh(jetGeo, jetMat);
  jetsMesh.frustumCulled = false;
  scene.add(jetsMesh);

  // --- 3rd Draw Call: Brushed Dark Steel Rack Rails & Stepped Acoustic Manifold Deck (InstancedMesh) ---
  const studioPmremEnvIkeda = getStudioSoftboxEnvMap(options.renderer);
  if (studioPmremEnvIkeda) {
    scene.environment = studioPmremEnvIkeda;
    scene.environmentIntensity = 1.4;
  }
  const railGeo = track(createChamferedBoxGeometry(1, 1, 1, 0.055, 2));
  const railMat = track(new THREE.MeshStandardMaterial({
    color: 0x10151e,
    metalness: 0.92,
    roughness: 0.30,
    envMap: studioPmremEnvIkeda || library?.envRT?.texture || null,
    envMapIntensity: 1.45,
  }));
  const RACK_PARTS = [
    // [x, y, z, sx, sy, sz]
    [0, 8.12, -3.38, 26.2, 0.34, 0.44],     // Top header rail
    [0, -2.02, -3.38, 26.2, 0.36, 0.56],    // Lower telemetry rail
    [-12.88, 3.05, -3.38, 0.44, 10.6, 0.52], // Left vertical rack stile
    [12.88, 3.05, -3.38, 0.44, 10.6, 0.52],  // Right vertical rack stile
    [0, -2.56, 0.65, 25.4, 0.38, 7.0],      // Main dark manifold deck slab
    [-12.85, -2.35, 0.65, 0.32, 0.52, 7.1], // Left deck curb
    [12.85, -2.35, 0.65, 0.32, 0.52, 7.1],  // Right deck curb
  ];
  const rackMesh = new THREE.InstancedMesh(railGeo, railMat, RACK_PARTS.length);
  for (let i = 0; i < RACK_PARTS.length; i++) {
    const [x, y, z, sx, sy, sz] = RACK_PARTS[i];
    _vecA.set(x, y, z);
    _scaleV.set(sx, sy, sz);
    _mat4.compose(_vecA, _quatA, _scaleV);
    rackMesh.setMatrixAt(i, _mat4);
  }
  rackMesh.instanceMatrix.needsUpdate = true;
  scene.add(rackMesh);

  const keyLight = new THREE.DirectionalLight(0xd4eaff, 1.85);
  keyLight.position.set(8, 12, 11);
  const sideLight = new THREE.DirectionalLight(0xff9248, 1.15);
  sideLight.position.set(-12, 3, 6);
  scene.add(keyLight, sideLight);

  return {
    id: 'ikeda-acoustic-pyro',
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    vFovDeg: 42,
    exposure: 1.0,
    chromatic: 0.0008,
    vignette: 0.28,
    grain: 0.009,
    anamorphic: 0.14,
    anamorphicTint: 0x9beeff,
    bloom: { strength: 0.36, radius: 0.28, threshold: 1.30 },
    initialTime: 1.6,
    cameraConfig: { baseDist: 16.0, heroHalfWidth: 12.8, margin: 1.10, minFactor: 0.88, maxFactor: 1.48 },
    getFluidDebugTexture: () => (pyroSolver ? pyroSolver.velocityTexture : null),
    getFluidTelemetry: () => (pyroSolver ? pyroSolver.getTelemetry() : null),
    getSceneMetrics: () => ({
      heroType: 'ikeda-acoustic-pyro',
      gridCols: GRID_COLS,
      gridRows: GRID_ROWS,
      totalJets: JET_COUNT,
      drawCalls: 3,
      usesFluidSolver: Boolean(pyroSolver),
      usesPlanarReflection: true,
      usesPreFoldAA: true,
      stationaryCamera: true,
      cornerCrtProp: false,
      gridMetrics: computeIkedaPyroGridMetrics(dsp.bands64, dsp.peaks64, dsp.transients64),
    }),
    warmup(ren, steps = 28, audioData, ctx = {}) {
      if (!pyroSolver || !ren) return;
      const count = Math.min(36, Math.max(12, steps | 0));
      pyroSolver.warmup(ren, count, (_solver, i, _tot, t) => {
        const s = dsp.update(ctx.ballistics, audioData, 1 / 60);
        configurePyroEmitters(pyroSolver, t + 1.6, s);
      }, 1 / 60);
    },
    preRender(ren, cam, ctx = {}) {
      if (!ren) return;
      if (pyroSolver) {
        const dt = clamp(ctx.dt ?? 1 / 60, 0.004, 0.033);
        configurePyroEmitters(pyroSolver, ctx.time ?? dsp.scalars.time, dsp.scalars);
        pyroSolver.step(ren, dt, ctx.time ?? dsp.scalars.time);
        jetUniforms.uFluidVelTex.value = pyroSolver.velocityTexture;
      }
      if (cam) {
        pyroPlanarRefl.render(ren, scene, cam, null, {
          qualityTier: ctx.qualityTier ?? 0,
          isSoftwareGl: Boolean(ctx.isSoftwareGl),
        });
      }
    },
    update({ ballistics: b, camera, yaw = 0, pitch = 0, aspect = 16 / 9, dt = 1 / 60, audioData, stageRig = 0 }) {
      const s = dsp.update(b, audioData, dt);

      const framing = computeKineticCameraFraming(aspect, {
        heroHalfWidth: 13.0,
        heroHalfHeight: 5.4,
        vFovDeg: 42,
        margin: 1.10,
        minDist: 13.6,
        maxDist: 25.5,
      });

      wallUniforms.uTime.value = s.time;
      wallUniforms.uFastTransient.value = s.fastTransient;
      wallUniforms.uPunchGroove.value = s.punchGroove;
      wallUniforms.uMacroEnvelope.value = s.macroEnvelope;
      wallUniforms.uStageRig.value = stageRig;

      jetUniforms.uTime.value = s.time;
      jetUniforms.uFastTransient.value = s.fastTransient;
      jetUniforms.uPunchGroove.value = s.punchGroove;
      jetUniforms.uStageRig.value = stageRig;

      // Stationary Studio Camera Lock (strictly a function of aspect only)
      camera.position.set(0.0, 2.05, framing.distance + 1.8);
      _lookTarget.set(0, 1.35, -1.2);
      camera.lookAt(_lookTarget);

      return {
        anamorphic: 0.12 + s.fastTransient * 0.12,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// SCENE 5: HORIZON HIGHWAY (Grounded Nocturnal / Twilight Open Highway)
// (`cin3d-vector-highway`) — 4 Draw Calls, Zero Raymarching, Zero Fragment Loops, Pre-Fold AA @ 5K
// ============================================================================
const HIGHWAY_NOISE_GLSL = `
float hwHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float hwValueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hwHash21(i);
  float b = hwHash21(i + vec2(1.0, 0.0));
  float c = hwHash21(i + vec2(0.0, 1.0));
  float d = hwHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float hwFbm3(vec2 p) {
  float v = 0.56 * hwValueNoise(p);
  vec2 p2 = vec2(p.x * 1.96 - p.y * 0.44, p.x * 0.44 + p.y * 1.96) + vec2(11.7, 5.3);
  v += 0.30 * hwValueNoise(p2);
  vec2 p3 = vec2(p2.x * 1.98 + p2.y * 0.48, -p2.x * 0.48 + p2.y * 1.98) + vec2(-7.1, 13.9);
  v += 0.14 * hwValueNoise(p3);
  return v;
}
`;

const HIGHWAY_PALETTE_GLSL = `
vec3 applyHighwayTint(vec3 base, vec3 tintCol, float tintStr) {
  float t = clamp(tintStr * 0.72, 0.0, 0.85);
  if (t <= 0.004) return base;
  float mag = max(0.04, length(base));
  vec3 tintNorm = tintCol / max(0.15, length(tintCol));
  return mix(base, tintNorm * mag * 0.88, t);
}

void highwayPalette(
  float rig,
  vec3 tintCol,
  float tintStr,
  out vec3 zenithCol,
  out vec3 horizonWarm,
  out vec3 horizonCool,
  out vec3 hazeCol,
  out vec3 roadReflectTint
) {
  if (rig > 0.5 && rig < 1.5) {
    // Stage Rig 1: Golden-Hour Desert Pass
    zenithCol = vec3(0.009, 0.015, 0.032);
    horizonWarm = vec3(0.84, 0.42, 0.18);
    horizonCool = vec3(0.14, 0.22, 0.34);
    hazeCol = vec3(0.068, 0.058, 0.072);
    roadReflectTint = vec3(0.92, 0.54, 0.28);
  } else if (rig > 1.5 && rig < 2.5) {
    // Stage Rig 2: Nordic Blue-Hour Coast
    zenithCol = vec3(0.005, 0.012, 0.024);
    horizonWarm = vec3(0.28, 0.52, 0.62);
    horizonCool = vec3(0.08, 0.18, 0.28);
    hazeCol = vec3(0.032, 0.054, 0.084);
    roadReflectTint = vec3(0.46, 0.68, 0.82);
  } else if (rig > 2.5) {
    // Stage Rig 3: Alpine Dusk Violet
    zenithCol = vec3(0.009, 0.009, 0.026);
    horizonWarm = vec3(0.56, 0.36, 0.54);
    horizonCool = vec3(0.11, 0.14, 0.28);
    hazeCol = vec3(0.048, 0.044, 0.078);
    roadReflectTint = vec3(0.68, 0.52, 0.72);
  } else {
    // Stage Rig 0: Pacific Twilight Highway (grounded dusk sky, zero neon)
    zenithCol = vec3(0.007, 0.013, 0.028);
    horizonWarm = vec3(0.76, 0.38, 0.20);
    horizonCool = vec3(0.11, 0.20, 0.34);
    hazeCol = vec3(0.045, 0.054, 0.082);
    roadReflectTint = vec3(0.86, 0.56, 0.34);
  }
  if (tintStr > 0.005) {
    zenithCol = applyHighwayTint(zenithCol, tintCol, tintStr);
    horizonWarm = applyHighwayTint(horizonWarm, tintCol, tintStr);
    horizonCool = applyHighwayTint(horizonCool, tintCol, tintStr);
    hazeCol = applyHighwayTint(hazeCol, tintCol, tintStr);
    roadReflectTint = applyHighwayTint(roadReflectTint, tintCol, tintStr);
  }
}
`;

export function buildVectorHorizonHighwayScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  scene.background = new THREE.Color(0x04070f);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createKineticDspPack());
  const isSoft = Boolean(options.isSoftwareGl);
  const MESH_SEG_X = isSoft ? 160 : 320;
  const MESH_SEG_Z = isSoft ? 80 : 160;
  const PARTICLE_COUNT = isSoft ? 1600 : 4800;

  const sharedTint = new THREE.Color(0xe8b08a);

  // --- 1st Draw Call: Natural Twilight Sky Gradient, Rayleigh/Mie Horizon Glow & Zenith Stars ---
  const skyGeo = track(new THREE.PlaneGeometry(780, 320));
  const skyUniforms = {
    uAudioSpectrumTex: { value: dsp.texture },
    uTime: { value: 0 },
    uFastTransient: { value: 0 },
    uPunchGroove: { value: 0 },
    uMacroEnvelope: { value: 0.3 },
    uDownbeatPulse: { value: 0 },
    uStageRig: { value: 0 },
    uColorTint: { value: sharedTint },
    uColorTintStrength: { value: 0 },
    uDuskHorizonGlow: { value: 1.0 },
  };
  const skyMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `
      out vec3 vWorldPos;
      out vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec2 vUv;
      out vec4 fragColor;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uMacroEnvelope;
      uniform float uDownbeatPulse;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;
      uniform float uDuskHorizonGlow;
      ${GLSL3_SAFETY_HELPERS}
      ${HIGHWAY_NOISE_GLSL}
      ${HIGHWAY_PALETTE_GLSL}

      void main() {
        vec3 zenithCol, horizonWarm, horizonCool, hazeCol, roadReflectTint;
        highwayPalette(uStageRig, uColorTint, uColorTintStrength, zenithCol, horizonWarm, horizonCool, hazeCol, roadReflectTint);
        float glowMul = clamp(safeFloat(uDuskHorizonGlow, 1.0), 0.2, 2.0);

        vec2 p = vWorldPos.xy;
        float elev = clamp((p.y + 4.0) / 140.0, 0.0, 1.0);

        // Smooth natural twilight Rayleigh sky gradient (no sun slices, no synthwave disc)
        vec3 sky = mix(horizonCool * (0.85 * mix(0.65, 1.15, clamp((glowMul - 0.2) / 1.8, 0.0, 1.0))), zenithCol, smoothstep(0.0, 0.68, elev));

        // Continuous Mie horizon scatter warming subtly over the canyon pass
        float warmLift = (1.0 + uDownbeatPulse * 0.24 + uMacroEnvelope * 0.18 + uFastTransient * 0.12) * glowMul;
        float mieY = exp(-sqr(max(0.0, p.y - 2.0) / (26.0 + uMacroEnvelope * 8.0)));
        float mieX = exp(-sqr(p.x / (155.0 + uPunchGroove * 24.0)));
        vec3 specSample = texture(uAudioSpectrumTex, vec2(clamp(abs(p.x) / 160.0, 0.0, 1.0), 0.5)).rgb;
        float horizonBand = exp(-sqr((p.y - 1.0) / 14.5)) * (0.38 + 0.62 * mieX);
        sky += horizonWarm * (mieY * mieX * 0.34 + horizonBand * 0.24) * warmLift;

        // Soft unrolled twilight stratus clouds backlit by the low horizon glow
        vec2 cUv = vec2(p.x * 0.011 - uTime * 0.004, p.y * 0.045);
        float cloudNoise = hwFbm3(cUv + vec2(0.0, hwFbm3(cUv * 0.6) * 0.45));
        float cloudLayer = smoothstep(0.46, 0.78, cloudNoise) * smoothstep(0.04, 0.22, elev) * (1.0 - smoothstep(0.48, 0.85, elev));
        vec3 cloudLit = mix(horizonCool * 0.52, horizonWarm * (0.68 + specSample.b * 0.16) * glowMul, exp(-sqr((p.y - 12.0) / 28.0)) * (0.45 + 0.55 * mieX));
        sky = mix(sky, cloudLit, cloudLayer * 0.52);

        // Pinpoint upper-zenith stars with pre-fold derivative anti-aliasing (zero loops)
        vec2 starGrid = p * 0.38;
        vec2 sCell = floor(starGrid);
        vec2 sFrac = fract(starGrid) - 0.5;
        float sSeed = hwHash21(sCell);
        vec2 sJitter = (vec2(hwHash21(sCell + 7.1), hwHash21(sCell + 19.3)) - 0.5) * 0.62;
        float sDist = length(sFrac - sJitter);
        float fwS = max(0.015, length(vec2(dFdx(starGrid.x), dFdy(starGrid.x))));
        float starMask = step(0.968, sSeed) * (1.0 - smoothstep(0.03, 0.08 + fwS, sDist));
        float twinkle = 0.70 + 0.30 * sin(uTime * (1.2 + sSeed * 2.0) + sSeed * 50.0);
        float starVis = smoothstep(0.24, 0.62, elev) * (1.0 - cloudLayer * 0.85);
        vec3 starCol = mix(vec3(0.84, 0.90, 1.0), vec3(1.0, 0.93, 0.82), hwHash21(sCell + 31.7));
        sky += starCol * starMask * twinkle * starVis * (0.42 + specSample.b * 0.15);

        // Smooth fade below horizon line to eliminate any seam
        float groundFade = smoothstep(-22.0, 1.5, p.y);
        sky = mix(hazeCol * 0.55, sky, groundFade);
        fragColor = vec4(clampHdr(sky), 1.0);
      }
    `,
  }));
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.position.set(0, 72, -172);
  scene.add(skyMesh);

  // --- 2nd Draw Call: 320x160 (160x80 soft) Wet Micro-Aggregate Asphalt, Guardrails & Basalt Canyon ---
  const terrainGeo = track(new THREE.PlaneGeometry(1, 1, MESH_SEG_X, MESH_SEG_Z));
  const terrainUniforms = {
    uAudioSpectrumTex: { value: dsp.texture },
    uTime: { value: 0 },
    uScrollZ: { value: 0 },
    uFastTransient: { value: 0 },
    uPunchGroove: { value: 0 },
    uMacroEnvelope: { value: 0.3 },
    uDownbeatPulse: { value: 0 },
    uStageRig: { value: 0 },
    uColorTint: { value: sharedTint },
    uColorTintStrength: { value: 0 },
    uWetAsphaltSpecular: { value: 1.0 },
    uDuskHorizonGlow: { value: 1.0 },
  };
  const terrainMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: terrainUniforms,
    vertexShader: `
      uniform sampler2D uAudioSpectrumTex;
      uniform float uScrollZ;
      uniform float uPunchGroove;
      uniform float uFastTransient;

      out vec3 vWorldPos;
      out vec3 vNormalW;
      out float vCanyonMask;
      out float vElevation;
      out float vRailMask;
      out float vSpecAmp;

      ${GLSL3_SAFETY_HELPERS}
      ${HIGHWAY_NOISE_GLSL}

      float evalHighwayHeight(float wx, float wz, float specAmp, float midTr, out float canyonMaskOut, out float railMaskOut) {
        float absX = abs(wx);
        float roadHalf = 5.2;
        // Raised galvanized-steel / concrete shoulder barrier profile at |x| ~ 5.15..5.48
        float railInner = smoothstep(5.06, 5.18, absX);
        float railOuter = 1.0 - smoothstep(5.46, 5.62, absX);
        float railMask = railInner * railOuter;
        railMaskOut = railMask;

        float canyonMask = smoothstep(5.5, 16.5, absX);
        canyonMaskOut = canyonMask;
        float scrollZ = wz - uScrollZ;
        if (canyonMask <= 0.0001) {
          return railMask * 0.78;
        }

        float flankNorm = clamp((absX - roadHalf) / 36.0, 0.0, 1.0);
        float flankBase = sqr(flankNorm) * 12.2;
        float wave1 = 0.5 + 0.5 * sin(scrollZ * 0.088 + absX * 0.145);
        float wave2 = 0.5 + 0.5 * cos(scrollZ * 0.19 - absX * 0.25 + 1.1);
        float rockMacro = hwFbm3(vec2(absX * 0.075, scrollZ * 0.048));
        float ridgeDetail = (wave1 * 0.42 + wave2 * 0.23 + rockMacro * 0.35) * (4.2 + uPunchGroove * 4.8 + specAmp * 3.8);
        float outerBoost = 0.75 + 0.58 * smoothstep(14.0, 44.0, absX);
        float midRipple = midTr * (3.6 + 2.2 * (0.5 + 0.5 * sin(scrollZ * 0.24 - absX * 0.14))) * outerBoost;
        float sideLift = sqr(clamp((absX - 28.0) / 260.0, 0.0, 1.0)) * (9.5 + uPunchGroove * 3.5);
        return railMask * 0.78 + canyonMask * (flankBase + ridgeDetail * outerBoost + midRipple + sideLift);
      }

      void main() {
        float nx = position.x * 2.0;
        float ax = abs(nx);
        float signX = nx < 0.0 ? -1.0 : 1.0;
        float wx = signX * (ax * 14.0 + ax * sqr(ax) * 308.0);

        float nz = clamp(uv.y, 0.0, 1.0);
        float wz = 14.0 - (nz * 0.42 + sqr(nz) * 0.58) * 184.0;

        float specU = clamp((abs(wx) - 5.2) / 96.0, 0.0, 1.0);
        float specAmp = texture(uAudioSpectrumTex, vec2(specU, 0.5)).r;

        float zBand = clamp((14.0 - wz) / 184.0, 0.0, 1.0);
        float midU = mix(12.5 / 64.0, 39.5 / 64.0, zBand);
        float midTr = texture(uAudioSpectrumTex, vec2(midU, 0.5)).b;

        float canyonMask = 0.0;
        float railMask = 0.0;
        float h = evalHighwayHeight(wx, wz, specAmp, midTr, canyonMask, railMask);

        float eps = 0.36;
        float d1 = 0.0;
        float d2 = 0.0;
        float specUx = clamp((abs(wx + eps) - 5.2) / 96.0, 0.0, 1.0);
        float specAmpX = texture(uAudioSpectrumTex, vec2(specUx, 0.5)).r;
        float zBandZ = clamp((14.0 - (wz + eps)) / 184.0, 0.0, 1.0);
        float midUZ = mix(12.5 / 64.0, 39.5 / 64.0, zBandZ);
        float midTrZ = texture(uAudioSpectrumTex, vec2(midUZ, 0.5)).b;
        float hx = evalHighwayHeight(wx + eps, wz, specAmpX, midTr, d1, d2);
        float hz = evalHighwayHeight(wx, wz + eps, specAmp, midTrZ, d1, d2);
        vec3 nW = safeNormalize(vec3(h - hx, eps, h - hz), vec3(0.0, 1.0, 0.0));

        vec3 wp = vec3(wx, h, wz);
        vWorldPos = wp;
        vNormalW = nW;
        vCanyonMask = canyonMask;
        vElevation = h;
        vRailMask = railMask;
        vSpecAmp = specAmp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vNormalW;
      in float vCanyonMask;
      in float vElevation;
      in float vRailMask;
      in float vSpecAmp;
      out vec4 fragColor;

      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uScrollZ;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uMacroEnvelope;
      uniform float uDownbeatPulse;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;
      uniform float uWetAsphaltSpecular;
      uniform float uDuskHorizonGlow;
      ${GLSL3_SAFETY_HELPERS}
      ${HIGHWAY_NOISE_GLSL}
      ${HIGHWAY_PALETTE_GLSL}

      void main() {
        vec3 zenithCol, horizonWarm, horizonCool, hazeCol, roadReflectTint;
        highwayPalette(uStageRig, uColorTint, uColorTintStrength, zenithCol, horizonWarm, horizonCool, hazeCol, roadReflectTint);
        float wetMul = clamp(safeFloat(uWetAsphaltSpecular, 1.0), 0.1, 2.0);
        float glowMul = clamp(safeFloat(uDuskHorizonGlow, 1.0), 0.2, 2.0);

        vec3 N = safeNormalize(vNormalW, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));
        float dist = length(cameraPosition - vWorldPos);
        float absX = abs(vWorldPos.x);
        float scrollZ = vWorldPos.z - uScrollZ;

        // Per-band transient reads from 64x1 RGBA8 texture (ungated)
        float lowTr = 0.25 * (
          texture(uAudioSpectrumTex, vec2(1.5 / 64.0, 0.5)).b +
          texture(uAudioSpectrumTex, vec2(4.5 / 64.0, 0.5)).b +
          texture(uAudioSpectrumTex, vec2(7.5 / 64.0, 0.5)).b +
          texture(uAudioSpectrumTex, vec2(10.5 / 64.0, 0.5)).b
        );
        float zBand = clamp((14.0 - vWorldPos.z) / 184.0, 0.0, 1.0);
        float midU = mix(12.5 / 64.0, 39.5 / 64.0, zBand);
        float midTr = texture(uAudioSpectrumTex, vec2(midU, 0.5)).b;

        vec3 Lsun = safeNormalize(vec3(0.0, 14.0, -172.0) - vWorldPos, vec3(0.0, 0.08, -1.0));
        vec3 Hsun = safeNormalize(Lsun + V, N);

        // --- Natural Dark Basalt Mountain & Canyon Relief (ZERO wireframe grids or neon lines) ---
        vec2 rockUv = vec2(vWorldPos.x * 0.24, scrollZ * 0.16);
        float strata = hwFbm3(vec2(vElevation * 0.55, scrollZ * 0.08 + absX * 0.11));
        float crevice = hwFbm3(rockUv * 1.45);
        vec3 rockN = safeNormalize(N + vec3((strata - 0.5) * 0.28, 0.0, (crevice - 0.5) * 0.28), N);

        float slope = 1.0 - clamp(rockN.y, 0.0, 1.0);
        float diff = 0.18 + 0.82 * max(0.0, dot(rockN, Lsun));
        float skyFill = 0.35 + 0.65 * clamp(rockN.y, 0.0, 1.0);
        float rockSpec = safePow(max(0.0, dot(rockN, Hsun)), 18.0) * (0.14 + slope * 0.22);
        float ao = mix(0.45, 1.0, smoothstep(0.0, 9.0, vElevation)) * (0.65 + 0.35 * crevice);

        vec3 basaltDark = vec3(0.011, 0.013, 0.019);
        vec3 basaltTalus = vec3(0.026, 0.027, 0.032);
        vec3 rockAlbedo = mix(basaltTalus, basaltDark, smoothstep(0.18, 0.72, slope + strata * 0.25));
        float breath = 1.0 + midTr * 0.36 + uPunchGroove * 0.14 + vSpecAmp * 0.16;
        vec3 canyonCol = rockAlbedo * ao * (horizonCool * skyFill * 0.65 + horizonWarm * diff * 0.34 * breath * glowMul)
                       + horizonWarm * rockSpec * (0.14 + uDownbeatPulse * 0.14) * glowMul;

        // --- Physically Shaded Dark Micro-Aggregate Wet Asphalt Roadway ---
        vec2 roadUv = vec2(vWorldPos.x * 1.85, scrollZ * 0.92);
        float grain = hwFbm3(roadUv * 2.2);
        float coarse = hwFbm3(vec2(vWorldPos.x * 0.45, scrollZ * 0.20));
        vec3 asphaltN = safeNormalize(vec3((grain - 0.5) * 0.09, 1.0, (coarse - 0.5) * 0.06), vec3(0.0, 1.0, 0.0));

        // Dual polished tire wheel-track specular lanes reflecting warm dusk horizon sky
        float trackL = exp(-sqr((vWorldPos.x + 1.92) / 0.62));
        float trackR = exp(-sqr((vWorldPos.x - 1.92) / 0.62));
        float wheelTrack = clamp(trackL + trackR, 0.0, 1.0);
        float dampPatch = smoothstep(0.32, 0.74, coarse);
        float rough = mix(0.54, 0.14, clamp(wheelTrack * 0.72 + dampPatch * 0.38, 0.0, 1.0));

        float NdotV = clamp(dot(asphaltN, V), 0.02, 1.0);
        float wetFresnel = 0.04 + 0.96 * safePow(1.0 - NdotV, 4.4);
        float specPow = mix(115.0, 14.0, rough);
        float skySpec = safePow(max(0.0, dot(asphaltN, Hsun)), specPow);
        float streakMod = 0.68 + 0.32 * hwValueNoise(vec2(vWorldPos.x * 0.9, scrollZ * 0.42));
        float streakDrive = (0.36 + uDownbeatPulse * 0.45 + lowTr * 0.55 + uFastTransient * 0.32) * wetMul * (0.45 + 0.55 * glowMul);

        vec3 asphaltBase = mix(vec3(0.012, 0.014, 0.019), vec3(0.024, 0.026, 0.033), grain) * mix(1.0, 0.62, wheelTrack * 0.55 + dampPatch * 0.25);
        vec3 roadCol = asphaltBase * (0.42 + horizonCool * 0.45)
                     + roadReflectTint * skySpec * wetFresnel * streakMod * (0.38 + wheelTrack * 0.85) * streakDrive
                     + horizonCool * wetFresnel * (0.08 + wheelTrack * 0.14) * wetMul;

        // Pre-fold derivative AA painted retroreflective white edge lines & dashed center lane stripe
        float dX = max(1e-4, length(vec2(dFdx(vWorldPos.x), dFdy(vWorldPos.x))));
        float aaFade = 1.0 - smoothstep(0.45, 1.35, dX);
        float edgeStripe = (1.0 - smoothstep(0.075, 0.075 + dX * 1.45, abs(absX - 4.55))) * aaFade;
        float dashCoord = scrollZ * 0.145;
        float dDash = max(1e-4, length(vec2(dFdx(dashCoord), dFdy(dashCoord))));
        float dashMask = (1.0 - smoothstep(0.16, 0.20 + dDash, abs(fract(dashCoord) - 0.5))) * (1.0 - smoothstep(0.22, 0.58, dDash));
        float centerStripe = (1.0 - smoothstep(0.055, 0.055 + dX * 1.45, absX)) * dashMask * aaFade;

        vec3 paintAlbedo = vec3(0.76, 0.78, 0.82) * (0.82 + 0.18 * grain);
        float paintRetro = 0.24 + wetFresnel * 0.42 * wetMul + uDownbeatPulse * 0.14 + lowTr * 0.18;
        roadCol = mix(roadCol, paintAlbedo * (paintRetro + horizonWarm * 0.26 * glowMul), clamp(edgeStripe * 0.72 + centerStripe * 0.68, 0.0, 0.82));

        // --- Dark Galvanized-Steel / Concrete Highway Shoulder Guardrails (|x| ~ 5.15..5.48) ---
        float postCoord = scrollZ * 0.28;
        float dPost = max(1e-4, length(vec2(dFdx(postCoord), dFdy(postCoord))));
        float postMask = (1.0 - smoothstep(0.06, 0.08 + dPost * 1.4, abs(fract(postCoord) - 0.5))) * (1.0 - smoothstep(0.28, 0.68, dPost));
        float beamSpec = safePow(max(0.0, dot(N, Hsun)), 32.0);
        vec3 railBase = mix(vec3(0.032, 0.037, 0.046), vec3(0.055, 0.062, 0.074), postMask * 0.55);
        vec3 railCol = railBase * (0.45 + horizonCool * 0.52) + mix(horizonWarm * glowMul, vec3(0.76, 0.84, 0.94), 0.45) * beamSpec * 0.48 * wetMul;

        // Subtle reflector button glints spaced along guardrail posts (tiny realistic amber/silver, zero neon)
        float reflector = postMask * smoothstep(0.45, 0.78, vElevation) * (1.0 - smoothstep(0.45, 1.25, dX));
        railCol += roadReflectTint * reflector * (0.14 + lowTr * 0.30 + uDownbeatPulse * 0.18) * (0.45 + 0.55 * wetMul);

        float roadMask = 1.0 - smoothstep(5.04, 5.18, absX);
        vec3 surfaceCol = mix(canyonCol, railCol, clamp(vRailMask, 0.0, 1.0));
        surfaceCol = mix(surfaceCol, roadCol, roadMask);

        // Rayleigh / Mie distance aerial haze smoothly blending mountains into twilight pass
        float hazeFactor = 1.0 - exp(-sqr(dist * 0.0058));
        vec3 horizHaze = mix(hazeCol, mix(horizonCool, horizonWarm * glowMul, 0.45) * 0.34, exp(-sqr(vWorldPos.x / 120.0)));
        vec3 finalCol = mix(surfaceCol, horizHaze, clamp(hazeFactor, 0.0, 0.92));
        fragColor = vec4(clampHdr(finalCol), 1.0);
      }
    `,
  }));
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.frustumCulled = false;
  scene.add(terrainMesh);

  // --- 3rd Draw Call: Soft Atmospheric Valley Mist & Twilight Horizon Glow Veil ---
  const veilGeo = track(new THREE.PlaneGeometry(460, 56));
  const veilUniforms = {
    uAudioSpectrumTex: { value: dsp.texture },
    uTime: { value: 0 },
    uFastTransient: { value: 0 },
    uPunchGroove: { value: 0 },
    uMacroEnvelope: { value: 0.3 },
    uDownbeatPulse: { value: 0 },
    uStageRig: { value: 0 },
    uColorTint: { value: sharedTint },
    uColorTintStrength: { value: 0 },
    uDuskHorizonGlow: { value: 1.0 },
  };
  const veilMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: veilUniforms,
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
      uniform float uMacroEnvelope;
      uniform float uDownbeatPulse;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;
      uniform float uDuskHorizonGlow;
      ${GLSL3_SAFETY_HELPERS}
      ${HIGHWAY_NOISE_GLSL}
      ${HIGHWAY_PALETTE_GLSL}
      void main() {
        vec3 zenithCol, horizonWarm, horizonCool, hazeCol, roadReflectTint;
        highwayPalette(uStageRig, uColorTint, uColorTintStrength, zenithCol, horizonWarm, horizonCool, hazeCol, roadReflectTint);
        float glowMul = clamp(safeFloat(uDuskHorizonGlow, 1.0), 0.2, 2.0);

        float cx = (vUv.x - 0.5) * 2.0;
        float cy = vUv.y - 0.24;
        float specU = clamp(abs(cx), 0.0, 1.0);
        vec3 sp = texture(uAudioSpectrumTex, vec2(specU, 0.5)).rgb;

        float mistNoise = hwFbm3(vec2(cx * 3.8 + uTime * 0.015, vUv.y * 4.5));
        float passEnv = exp(-sqr(cx * 1.45)) * exp(-sqr(cy * 2.85));
        float wideVeil = exp(-sqr(cy * 4.2)) * exp(-sqr(cx * 0.95));
        float glow = (passEnv * 0.16 + wideVeil * 0.065) * (0.65 + 0.35 * mistNoise)
                   * (0.75 + uMacroEnvelope * 0.35 + uDownbeatPulse * 0.32 + sp.r * 0.22 + uFastTransient * 0.18) * glowMul;
        vec3 col = mix(horizonWarm, horizonCool, smoothstep(0.08, 0.72, vUv.y)) * glow;
        fragColor = vec4(clampHdr(col), clamp(glow, 0.0, 0.45));
      }
    `,
  }));
  const horizonVeilMesh = new THREE.Mesh(veilGeo, veilMat);
  horizonVeilMesh.position.set(0, 10.5, -162);
  scene.add(horizonVeilMesh);

  // --- 4th Draw Call: Subtle Twilight Mist & Wet-Road Light-Streak Motes (0 lateral sway) ---
  const rng = mulberry32(0x50a1b7c3);
  const particleSeeds = new Float32Array(PARTICLE_COUNT * 4);
  const particleDummyPos = new Float32Array(PARTICLE_COUNT * 3);
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const o4 = i * 4;
    particleSeeds[o4] = (rng() - 0.5) * 2.0; // spread X (-1..1)
    particleSeeds[o4 + 1] = rng();           // elevation factor (0..1)
    particleSeeds[o4 + 2] = rng();           // Z scroll seed (0..1)
    particleSeeds[o4 + 3] = rng();           // size/speed/tint seed
    particleDummyPos[i * 3] = 0;
    particleDummyPos[i * 3 + 1] = 0;
    particleDummyPos[i * 3 + 2] = 0;
  }
  const aerosolGeo = track(new THREE.BufferGeometry());
  aerosolGeo.setAttribute('position', new THREE.BufferAttribute(particleDummyPos, 3));
  aerosolGeo.setAttribute('aSeed', new THREE.BufferAttribute(particleSeeds, 4));
  const aerosolUniforms = {
    uAudioSpectrumTex: { value: dsp.texture },
    uScrollZ: { value: 0 },
    uTime: { value: 0 },
    uFastTransient: { value: 0 },
    uPunchGroove: { value: 0 },
    uDownbeatPulse: { value: 0 },
    uPixelRatio: { value: 1 },
    uStageRig: { value: 0 },
    uColorTint: { value: sharedTint },
    uColorTintStrength: { value: 0 },
  };
  const aerosolMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: aerosolUniforms,
    vertexShader: `
      in vec4 aSeed;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uScrollZ;
      uniform float uTime;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uDownbeatPulse;
      uniform float uPixelRatio;
      out float vAlpha;
      out float vWarm;
      ${GLSL3_SAFETY_HELPERS}
      void main() {
        float lowTr = 0.25 * (
          texture(uAudioSpectrumTex, vec2(1.5 / 64.0, 0.5)).b +
          texture(uAudioSpectrumTex, vec2(4.5 / 64.0, 0.5)).b +
          texture(uAudioSpectrumTex, vec2(7.5 / 64.0, 0.5)).b +
          texture(uAudioSpectrumTex, vec2(10.5 / 64.0, 0.5)).b
        );
        float specBin = texture(uAudioSpectrumTex, vec2(clamp(abs(aSeed.x), 0.0, 1.0), 0.5)).r;
        float speed = 0.65 + aSeed.w * 1.15;
        float z = 14.0 - fract(aSeed.z + (uScrollZ + lowTr * 2.2) * 0.0085 * speed) * 184.0;
        // Strictly straight longitudinal travel toward dead-center tripod camera (0 lateral sway)
        float x = aSeed.x * 92.0;
        float y = 0.65 + sqr(aSeed.y) * 28.0;

        vec4 mvPos = modelViewMatrix * vec4(x, y, z, 1.0);
        float dist = max(6.0, -mvPos.z);
        gl_PointSize = clamp((14.0 + aSeed.w * 18.0 + lowTr * 10.0 + uFastTransient * 8.0) * uPixelRatio / dist, 1.0, 4.6);
        vAlpha = (1.0 - smoothstep(4.0, 14.0, z)) * smoothstep(-172.0, -148.0, z)
               * (0.14 + specBin * 0.14 + uPunchGroove * 0.14 + uDownbeatPulse * 0.22 + lowTr * 0.28);
        vWarm = aSeed.w * (1.0 - smoothstep(4.0, 26.0, y));
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      precision highp float;
      in float vAlpha;
      in float vWarm;
      out vec4 fragColor;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;
      ${GLSL3_SAFETY_HELPERS}
      ${HIGHWAY_PALETTE_GLSL}
      void main() {
        vec3 zenithCol, horizonWarm, horizonCool, hazeCol, roadReflectTint;
        highwayPalette(uStageRig, uColorTint, uColorTintStrength, zenithCol, horizonWarm, horizonCool, hazeCol, roadReflectTint);
        vec2 c = gl_PointCoord - 0.5;
        float dSq = sqr(c.x) + sqr(c.y);
        float core = exp(-dSq * 20.0);
        vec3 col = mix(horizonCool * 1.45, roadReflectTint * 1.15, vWarm) * core * vAlpha;
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const aerosolPoints = new THREE.Points(aerosolGeo, aerosolMat);
  aerosolPoints.frustumCulled = false;
  scene.add(aerosolPoints);

  let scrollZ = 0;
  let macroCruiseVelocity = 1.0;
  let macroWetAsphaltSpecular = 1.0;
  let macroDuskHorizonGlow = 1.0;

  return {
    id: 'vector-highway',
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    vFovDeg: 48,
    exposure: 0.90,
    chromatic: 0.0008,
    vignette: 0.24,
    grain: 0.009,
    anamorphic: 0.06,
    anamorphicTint: 0xe8b08a,
    bloom: { strength: 0.16, radius: 0.20, threshold: 1.52 },
    initialTime: 2.0,
    cameraConfig: { baseDist: 12.0, heroHalfWidth: 26.0, margin: 1.08, minFactor: 0.85, maxFactor: 1.42 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'vector-highway',
      drawCalls: 4,
      meshSegmentsX: MESH_SEG_X,
      meshSegmentsZ: MESH_SEG_Z,
      particleCount: PARTICLE_COUNT,
      cruiseVelocity: macroCruiseVelocity,
      wetAsphaltSpecular: macroWetAsphaltSpecular,
      duskHorizonGlow: macroDuskHorizonGlow,
      usesRaymarching: false,
      usesPreFoldAA: true,
      stationaryCamera: true,
      cornerCrtProp: false,
    }),
    warmup() {},
    preRender() {},
    update({
      ballistics: b = {},
      camera,
      aspect = 16 / 9,
      pixelRatio = 1,
      dt = 1 / 60,
      audioData,
      stageRig = 0,
      colorTintHex,
      tintHex,
      colorTintStrength,
      tintStrength,
      macros,
    } = {}) {
      const s = dsp.update(b, audioData, dt);
      const safeDt = clamp(dt, 0.001, 0.05);
      const mv = macros || getMacroValues('cin3d-vector-highway');
      macroCruiseVelocity = clamp(Number.isFinite(mv.cruiseVelocity) ? mv.cruiseVelocity : 1.0, 0.25, 2.5);
      macroWetAsphaltSpecular = clamp(Number.isFinite(mv.wetAsphaltSpecular) ? mv.wetAsphaltSpecular : 1.0, 0.1, 2.0);
      macroDuskHorizonGlow = clamp(Number.isFinite(mv.duskHorizonGlow) ? mv.duskHorizonGlow : 1.0, 0.2, 2.0);
      scrollZ += safeDt * macroCruiseVelocity * (18.0 + s.punchGroove * 14.0 + s.fastTransient * 10.0);

      const downbeatPulse = clamp01(
        Number.isFinite(b?.downbeatPulse)
          ? b.downbeatPulse
          : (s.fastTransient * 0.78 + Math.max(0.0, s.punchGroove - 0.50) * 0.52)
      );

      const effTintHex = colorTintHex ?? tintHex ?? null;
      const effTintStr = clamp01(Number(colorTintStrength ?? tintStrength ?? 0) || 0);
      if (effTintHex && effTintStr > 0.005) {
        sharedTint.set(effTintHex);
      }

      skyUniforms.uTime.value = s.time;
      skyUniforms.uFastTransient.value = s.fastTransient;
      skyUniforms.uPunchGroove.value = s.punchGroove;
      skyUniforms.uMacroEnvelope.value = s.macroEnvelope;
      skyUniforms.uDownbeatPulse.value = downbeatPulse;
      skyUniforms.uStageRig.value = stageRig;
      skyUniforms.uColorTintStrength.value = effTintStr;
      skyUniforms.uDuskHorizonGlow.value = macroDuskHorizonGlow;

      terrainUniforms.uTime.value = s.time;
      terrainUniforms.uScrollZ.value = scrollZ;
      terrainUniforms.uFastTransient.value = s.fastTransient;
      terrainUniforms.uPunchGroove.value = s.punchGroove;
      terrainUniforms.uMacroEnvelope.value = s.macroEnvelope;
      terrainUniforms.uDownbeatPulse.value = downbeatPulse;
      terrainUniforms.uStageRig.value = stageRig;
      terrainUniforms.uColorTintStrength.value = effTintStr;
      terrainUniforms.uWetAsphaltSpecular.value = macroWetAsphaltSpecular;
      terrainUniforms.uDuskHorizonGlow.value = macroDuskHorizonGlow;

      veilUniforms.uTime.value = s.time;
      veilUniforms.uFastTransient.value = s.fastTransient;
      veilUniforms.uPunchGroove.value = s.punchGroove;
      veilUniforms.uMacroEnvelope.value = s.macroEnvelope;
      veilUniforms.uDownbeatPulse.value = downbeatPulse;
      veilUniforms.uStageRig.value = stageRig;
      veilUniforms.uColorTintStrength.value = effTintStr;
      veilUniforms.uDuskHorizonGlow.value = macroDuskHorizonGlow;

      aerosolUniforms.uScrollZ.value = scrollZ;
      aerosolUniforms.uTime.value = s.time;
      aerosolUniforms.uFastTransient.value = s.fastTransient;
      aerosolUniforms.uPunchGroove.value = s.punchGroove;
      aerosolUniforms.uDownbeatPulse.value = downbeatPulse;
      aerosolUniforms.uPixelRatio.value = Math.max(1, pixelRatio || 1);
      aerosolUniforms.uStageRig.value = stageRig;
      aerosolUniforms.uColorTintStrength.value = effTintStr;

      // Dead-center Stationary Studio Camera Lock (strictly a function of aspect only)
      if (camera) {
        const safeAspect = clamp(Number.isFinite(aspect) ? aspect : 16 / 9, 0.75, 4.5);
        const aspectPull = clamp((1.77 - safeAspect) * 2.2, 0.0, 2.0);
        camera.position.set(0.0, 3.25, 10.6 + aspectPull);
        _lookTarget.set(0.0, 2.35, -58.0);
        camera.lookAt(_lookTarget);
      }

      return {
        anamorphic: (0.06 + s.fastTransient * 0.10 + downbeatPulse * 0.06) * (0.65 + 0.35 * macroDuskHorizonGlow),
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

export {
  evaluateWellenwanneWaveField,
  buildWellenwanneCausticsScene,
  computeInverseDwellIntensity,
  synthesizeXyVectorTrajectory,
  buildXyVectorOscilloscopeScene,
  evaluateSynchromyOpticalColumn,
  buildSynchromyLightOrganScene,
} from './cinema-scenes-soundart.js';

