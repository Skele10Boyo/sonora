// Sonora Cinema 3D — Signature 5K GLSL3 Flagship Environments (Phase 8 / Track B)
// 1. cin3d-hokusai-woodblock-crest   — Carved ukiyo-e Prussian-blue (bero-ai), sumi-indigo & bone-ivory washi
//    breaking wave relief (384x192 / 160x80 soft), cherry-wood mokume normals, 65,536 (12,288 soft) spray
//    particles, snow-mantled Mt. Fuji trough silhouette, and bokashi horizon (5 draws).
// 2. cin3d-wyland-abyssal-caustics   — Deep cobalt pelagic reef canyon (320x160 / 128x64 soft) with
//    3-wavelength refractive Jacobian caustics, volumetric sun-shafts, 262,144 (512x512 HalfFloat ping-pong
//    GPU FBO; 128x128 = 16,384 soft) curl-advected bioluminescent plankton, and 24 instanced Fresnel medusae (5 draws).
// 3. cin3d-kurokawa-unfold-nebula    — Ryoichi Kurokawa "unfold" homage: sculptural molecular-cloud cradle
//    (256x128 / 128x64 soft), concentric protostellar accretion rings & polar shockwaves, and 196,608
//    (32,768 soft) blackbody-temperature stellar/dust particles with 0% whiteout (5 draws).
// 4. cin3d-biophony-spectral-tapestry — Bernie Krause & UVA "The Great Animal Orchestra" homage:
//    scrolling 64-band history spectrogram tapestry (256x256 = 65,536 / 128x128 = 16,384 soft points +
//    64 ecological-niche ribbons) reflecting in a 2560x1440 wet-obsidian GLSL3 planar mirror floor (5 draws).
//
// Engineering invariants:
// - Pure-GPU GLSL3 (`glslVersion: THREE.GLSL3`), zero `gl_FragColor`, zero `texture2D(`, zero bare `fwidth(`.
// - Signed squaring strictly via `sqr(x)` (ZERO `safePow(..., 2)` / `safePow(..., 2.0)`).
// - Every numeric `smoothstep(a, b, ...)` strictly satisfies `a < b`; zero `smoothstep(expr, 0.0, ...)`.
// - `clampHdr(col)` clamps linear HDR to `[0.0, 22.0]`; zero NaN/Inf; zero per-frame allocations.
// - Stationary Studio Camera Lock (`posD === 0`, `quatD === 0`; strictly a function of `aspect` only).
// - Safe `library?.envRT?.texture` guard, `colorTintHex ?? tintHex`, `colorTintStrength ?? tintStrength`,
//   and complete idempotent `.dispose()`.

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { detectFloatFluidSupport } from './fluid-solver.js';
import { createPlanarReflection } from './planar-reflection.js';
import { getMacroValues } from './preset-macros.js';
import {
  getStudioSoftboxEnvMap,
  createChamferedBoxGeometry,
  createMachinedRingGeometry,
} from './pbr-surface-kit.js';

// ============================================================================
// SHARED ZERO-GC SCRATCH STATE & HELPERS
// ============================================================================
const _vecA = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quatA = new THREE.Quaternion();
const _scaleV = new THREE.Vector3(1, 1, 1);
const _eulerA = new THREE.Euler();
const _tintColor = new THREE.Color(0xffffff);

const PI = Math.PI;
const TAU = Math.PI * 2.0;

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

function wrap01(v) {
  if (!Number.isFinite(v)) return 0;
  const r = v % 1.0;
  return r < 0 ? r + 1.0 : r;
}

function safeArrSample(arr, idx) {
  if (!arr || idx < 0 || idx >= arr.length) return 0;
  const v = arr[idx];
  return Number.isFinite(v) ? clamp01(v) : 0;
}

function smoothstepJS(e0, e1, x) {
  const t = clamp01((x - e0) / Math.max(1e-6, e1 - e0));
  return t * t * (3.0 - 2.0 * t);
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

function computeSignatureCameraFraming(aspect = 16 / 9, {
  heroHalfWidth = 10.5,
  heroHalfHeight = 5.2,
  vFovDeg = 42,
  margin = 1.12,
  minDist = 11.0,
  maxDist = 30.0,
} = {}) {
  const safeAspect = clamp(Number.isFinite(aspect) ? aspect : 16 / 9, 0.75, 4.5);
  const safeFov = clamp(Number.isFinite(vFovDeg) ? vFovDeg : 42, 24, 80);
  const safeMargin = clamp(Number.isFinite(margin) ? margin : 1.12, 1.0, 1.8);
  const tanV = Math.tan((safeFov * Math.PI) / 360.0);
  const tanH = tanV * safeAspect;
  const distV = Math.max(0.5, heroHalfHeight) / Math.max(0.1, tanV);
  const distH = Math.max(0.5, heroHalfWidth) / Math.max(0.1, tanH);
  const distance = clamp(Math.max(distV, distH) * safeMargin, minDist, maxDist);
  return {
    distance,
    aspect: safeAspect,
    visibleHalfWidth: distance * tanH,
    visibleHalfHeight: distance * tanV,
  };
}

// ============================================================================
// SHARED GLSL3 SAFETY, ANTI-NAN/INF GUARDS, CHROMA & TINTING
// ============================================================================
const GLSL3_SIG_SAFETY = `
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
vec3 hsvToRgb(float h, float s, float v) {
  float hh = fract(safeFloat(h, 0.0));
  vec3 p = abs(fract(vec3(hh) + vec3(0.0, 0.6666667, 0.3333333)) * 6.0 - 3.0);
  vec3 rgb = clamp(p - 1.0, vec3(0.0), vec3(1.0));
  return clamp(safeFloat(v, 0.0), 0.0, 4.0) * mix(vec3(1.0), rgb, clamp(safeFloat(s, 0.0), 0.0, 1.0));
}
vec3 rotateHue(vec3 col, float hueShift01, float amount) {
  float a = clamp(safeFloat(amount, 0.0), 0.0, 1.0);
  if (a < 0.004) return col;
  float angle = safeFloat(hueShift01, 0.0) * 6.28318530718;
  float c = cos(angle);
  float s = sin(angle);
  vec3 k = vec3(0.57735027);
  vec3 sCol = safeVec3(col);
  vec3 rot = sCol * c + cross(k, sCol) * s + k * dot(k, sCol) * (1.0 - c);
  return mix(sCol, max(vec3(0.0), rot), a);
}
vec3 applyLuminanceTint(vec3 base, vec3 tintCol, float tintStr) {
  float t = clamp(safeFloat(tintStr, 0.0), 0.0, 1.0);
  if (t <= 0.004) return base;
  vec3 sBase = safeVec3(base);
  float lum = dot(sBase, vec3(0.2126, 0.7152, 0.0722));
  float blackMask = smoothstep(0.005, 0.075, lum);
  vec3 sTint = max(vec3(0.04), safeVec3(tintCol));
  float tintLum = max(0.16, dot(sTint, vec3(0.2126, 0.7152, 0.0722)));
  vec3 normTint = clamp(sTint / tintLum, vec3(0.12), vec3(2.8));
  vec3 shifted = mix(vec3(lum), sBase, 0.28) * mix(vec3(1.0), normTint, 0.90);
  float shiftLum = max(1e-4, dot(shifted, vec3(0.2126, 0.7152, 0.0722)));
  shifted *= lum / shiftLum;
  return mix(sBase, shifted, t * blackMask);
}
`;

const GLSL3_SIG_CHROMA = `
float sampleChroma(int idx) {
  int i = clamp(idx, 0, 11);
  if (i == 0) return clamp(safeFloat(uChroma[0], 0.0), 0.0, 1.0);
  if (i == 1) return clamp(safeFloat(uChroma[1], 0.0), 0.0, 1.0);
  if (i == 2) return clamp(safeFloat(uChroma[2], 0.0), 0.0, 1.0);
  if (i == 3) return clamp(safeFloat(uChroma[3], 0.0), 0.0, 1.0);
  if (i == 4) return clamp(safeFloat(uChroma[4], 0.0), 0.0, 1.0);
  if (i == 5) return clamp(safeFloat(uChroma[5], 0.0), 0.0, 1.0);
  if (i == 6) return clamp(safeFloat(uChroma[6], 0.0), 0.0, 1.0);
  if (i == 7) return clamp(safeFloat(uChroma[7], 0.0), 0.0, 1.0);
  if (i == 8) return clamp(safeFloat(uChroma[8], 0.0), 0.0, 1.0);
  if (i == 9) return clamp(safeFloat(uChroma[9], 0.0), 0.0, 1.0);
  if (i == 10) return clamp(safeFloat(uChroma[10], 0.0), 0.0, 1.0);
  return clamp(safeFloat(uChroma[11], 0.0), 0.0, 1.0);
}
`;

const GLSL3_SIG_NOISE2D = `
float sigHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float sigValueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = sigHash21(i);
  float b = sigHash21(i + vec2(1.0, 0.0));
  float c = sigHash21(i + vec2(0.0, 1.0));
  float d = sigHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float sigFbm3(vec2 p) {
  float v = 0.0;
  v += 0.56 * sigValueNoise(p);
  vec2 p2 = vec2(p.x * 1.98 - p.y * 0.42, p.x * 0.42 + p.y * 1.98) + vec2(11.3, 7.1);
  v += 0.30 * sigValueNoise(p2);
  vec2 p3 = vec2(p2.x * 1.96 + p2.y * 0.51, -p2.x * 0.51 + p2.y * 1.96) + vec2(-5.7, 13.4);
  v += 0.14 * sigValueNoise(p3);
  return v;
}
`;

// Analytical divergence-free 3D curl turbulence (vector potential Psi)
const GLSL3_SIG_CURL = `
vec3 sigCurl3D(vec3 p, float t) {
  float s = 0.24;
  float x = p.x * s;
  float y = p.y * s;
  float z = p.z * s;

  float dPx_dy = cos(y + 0.46 * t) + 0.52 * cos(1.8 * y - 0.75 * z + 0.63 * t);
  float dPx_dz = -0.50 * sin(z - 0.33 * t + 1.1) - 0.22 * cos(1.8 * y - 0.75 * z + 0.63 * t);

  float dPy_dz = cos(z + 0.39 * t + 0.7) + 0.52 * cos(1.8 * z - 0.75 * x - 0.58 * t);
  float dPy_dx = -0.50 * sin(x - 0.37 * t + 2.3) - 0.22 * cos(1.8 * z - 0.75 * x - 0.58 * t);

  float dPz_dx = cos(x + 0.43 * t + 1.9) + 0.52 * cos(1.8 * x - 0.75 * y + 0.52 * t);
  float dPz_dy = -0.50 * sin(y - 0.29 * t + 0.4) - 0.22 * cos(1.8 * x - 0.75 * y + 0.52 * t);

  return safeVec3(vec3(
    dPz_dy - dPy_dz,
    dPx_dz - dPz_dx,
    dPy_dx - dPx_dy
  ));
}
`;

// Physical blackbody Kelvin-to-linear RGB helper (2400K crimson-amber -> 6500K ivory -> 15000K O-star blue)
const GLSL3_BLACKBODY = `
vec3 blackbodyLinear(float kelvin) {
  float t = clamp(safeFloat(kelvin, 5800.0), 1800.0, 18000.0) * 0.01;
  float r = t <= 66.0 ? 1.0 : clamp(1.292936 * safePow(max(1.0, t - 60.0), -0.1332047), 0.0, 1.0);
  float g = t <= 66.0
    ? clamp(0.3900816 * log(max(1.0, t)) - 0.6318414, 0.0, 1.0)
    : clamp(1.129891 * safePow(max(1.0, t - 60.0), -0.0755148), 0.0, 1.0);
  float b = t >= 66.0
    ? 1.0
    : (t <= 19.0 ? 0.0 : clamp(0.5432068 * log(max(1.0, t - 10.0)) - 1.196254, 0.0, 1.0));
  vec3 srgb = clamp(vec3(r, g, b), vec3(0.0), vec3(1.0));
  return vec3(sqr(srgb.r), sqr(srgb.g), sqr(srgb.b));
}
`;

function blackbodyLinearJS(kelvin) {
  const t = clamp(Number.isFinite(kelvin) ? kelvin : 5800, 1800, 18000) * 0.01;
  const r = t <= 66 ? 1.0 : clamp01(1.292936 * Math.pow(Math.max(1.0, t - 60.0), -0.1332047));
  const g = t <= 66
    ? clamp01(0.3900816 * Math.log(Math.max(1.0, t)) - 0.6318414)
    : clamp01(1.129891 * Math.pow(Math.max(1.0, t - 60.0), -0.0755148));
  const b = t >= 66
    ? 1.0
    : (t <= 19 ? 0.0 : clamp01(0.5432068 * Math.log(Math.max(1.0, t - 10.0)) - 1.196254));
  return { r: r * r, g: g * g, b: b * b };
}

// ============================================================================
// SHARED ZERO-GC DSP + CHROMA/BEAT/KEY PACKER (64x1 RGBA8)
// ============================================================================
function createSignatureDspPack() {
  const bands64 = new Float32Array(64);
  const peaks64 = new Float32Array(64);
  const transients64 = new Float32Array(64);
  const prevBands = new Float32Array(64);
  const chroma12 = new Float32Array(12);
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
  let synthBeatPhase = 0;

  const scalars = {
    fastTransient: 0,
    punchGroove: 0,
    macroEnvelope: 0,
    centroid: 0.5,
    energy: 0.28,
    bass: 0.25,
    mid: 0.24,
    high: 0.20,
    idleBlend: 0,
    beatPhase: 0,
    downbeatPulse: 0,
    keyHue: 0,
    keyIndex: 0,
    time: 0,
  };

  function update(ballistics, audioData, dt = 1 / 60) {
    const b = ballistics || {};
    const ad = audioData || {};
    const safeDt = clamp(Number.isFinite(dt) ? dt : 1 / 60, 0.001, 0.05);
    const t = Number.isFinite(b.simTime)
      ? b.simTime
      : (Number.isFinite(b.time) ? b.time : scalars.time + safeDt);

    scalars.time = t;
    scalars.idleBlend = clamp01(b.idleBlend ?? 0);
    scalars.energy = clamp01(b.energy ?? 0.26);
    scalars.bass = clamp01(b.bass ?? b.subBass ?? 0.24);
    scalars.mid = clamp01(b.mid ?? 0.22);
    scalars.high = clamp01(b.high ?? 0.18);
    scalars.centroid = clamp01(b.spectralCentroid ?? 0.5);
    scalars.fastTransient = clamp01(b.fastTransient ?? b.spectralFlux ?? 0);
    scalars.punchGroove = clamp01(b.punchGroove ?? b.subBass ?? scalars.bass);
    scalars.macroEnvelope = clamp01(b.macroEnvelope ?? b.energy ?? 0.26);

    const srcB = b.bands64 && b.bands64.length >= 64 ? b.bands64 : null;
    const srcP = b.peaks64 && b.peaks64.length >= 64 ? b.peaks64 : null;
    const srcT = b.transients64 && b.transients64.length >= 64 ? b.transients64 : null;
    const specSmooth = ad.specSmooth;
    const freqMain = ad.freqMain;
    const rawLen = specSmooth && specSmooth.length >= 16
      ? specSmooth.length
      : (freqMain && freqMain.length >= 16 ? freqMain.length : 0);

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
        const midEnv = Math.exp(-((u - 0.38) / 0.22) * ((u - 0.38) / 0.22)) * scalars.mid;
        const highEnv = Math.exp(-((u - 0.78) / 0.24) * ((u - 0.78) / 0.24)) * scalars.high;
        val = clamp01(lowEnv + midEnv + highEnv);
      }

      if (idleMix > 0.02 && !srcB) {
        const u = i / 63;
        const wave = 0.5 + 0.5 * Math.sin(u * 18.0 - t * 3.1 + Math.sin(u * 7.0 + t * 1.5) * 1.4);
        const kick = Math.pow(Math.max(0, Math.sin(t * 2.1)), 6.0) * Math.exp(-u * 6.0);
        const synth = clamp01(0.10 + wave * 0.28 * (1.0 - u * 0.40) + kick * 0.64);
        val = val * (1.0 - idleMix * 0.78) + synth * (idleMix * 0.78);
      }

      bands64[i] = val;
      peaks64[i] = srcP ? Math.max(val, safeArrSample(srcP, i)) : Math.max(val, peaks64[i] * peakDecay);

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
      const syntheticBeat = Math.pow(Math.max(0, Math.sin(t * 2.1)), 6.0);
      scalars.fastTransient = Math.max(scalars.fastTransient, syntheticBeat * 0.56 * idleMix);
      scalars.punchGroove = Math.max(scalars.punchGroove, (0.20 + syntheticBeat * 0.46) * idleMix);
    }

    const srcC = (b.chroma12 && b.chroma12.length >= 12)
      ? b.chroma12
      : ((ad.chroma12 && ad.chroma12.length >= 12) ? ad.chroma12 : null);
    if (srcC) {
      for (let i = 0; i < 12; i++) chroma12[i] = safeArrSample(srcC, i);
    } else {
      for (let i = 0; i < 12; i++) chroma12[i] = 0;
      for (let k = 0; k < 64; k++) {
        const octW = k < 10 ? 0.65 : (k < 46 ? 1.0 : 0.72);
        const pc = k % 12;
        const v = bands64[k] * octW + transients64[k] * 0.32;
        if (v > chroma12[pc]) chroma12[pc] = Math.min(1.0, v * 0.85 + chroma12[pc] * 0.15);
        else chroma12[pc] = Math.min(1.0, chroma12[pc] + v * 0.18);
      }
      if (idleMix > 0.25 && !srcB) {
        for (let i = 0; i < 12; i++) {
          const pulse = 0.5 + 0.5 * Math.sin(t * 0.85 + i * 0.78);
          const triad = (i === 0 || i === 4 || i === 7 || i === 11) ? 0.26 : 0.08;
          chroma12[i] = clamp01(chroma12[i] * (1.0 - idleMix * 0.55) + (triad + pulse * 0.26) * idleMix * 0.55);
        }
      }
    }

    synthBeatPhase = wrap01(synthBeatPhase + safeDt * (1.85 + scalars.punchGroove * 0.45));
    const rawPhase = Number.isFinite(b.beatPhase)
      ? b.beatPhase
      : (Number.isFinite(ad.beatPhase) ? ad.beatPhase : synthBeatPhase);
    scalars.beatPhase = wrap01(rawPhase);

    const rawDownbeat = Number.isFinite(b.downbeatPulse)
      ? b.downbeatPulse
      : (Number.isFinite(ad.downbeatPulse)
        ? ad.downbeatPulse
        : clamp01(scalars.fastTransient * 0.85 + Math.max(0.0, scalars.punchGroove - 0.50) * 0.52));
    scalars.downbeatPulse = clamp01(rawDownbeat);

    const rawHueDeg = Number.isFinite(b.keyHueDeg)
      ? b.keyHueDeg
      : (Number.isFinite(ad.keyHueDeg) ? ad.keyHueDeg : 0);
    scalars.keyHue = (((rawHueDeg % 360.0) + 360.0) % 360.0) / 360.0;

    const rawKeyIdx = Number.isFinite(b.keyIndex)
      ? Math.floor(b.keyIndex)
      : (Number.isFinite(ad.keyIndex) ? Math.floor(ad.keyIndex) : Math.round(scalars.keyHue * 12.0));
    scalars.keyIndex = ((rawKeyIdx % 12) + 12) % 12;

    initialized = true;
    texture.needsUpdate = true;
    return scalars;
  }

  return {
    bands64,
    peaks64,
    transients64,
    chroma12,
    texture,
    scalars,
    update,
    dispose() {
      texture.dispose();
    },
  };
}

function createSharedSignatureUniforms(dsp, isSoft) {
  return {
    uAudioSpectrumTex: { value: dsp.texture },
    uChroma: { value: dsp.chroma12 },
    uBeatPhase: { value: 0.0 },
    uDownbeatPulse: { value: 0.0 },
    uKeyHue: { value: 0.0 },
    uKeyIndex: { value: 0.0 },
    uFastTransient: { value: 0.0 },
    uPunchGroove: { value: 0.0 },
    uMacroEnvelope: { value: 0.25 },
    uCentroid: { value: 0.5 },
    uStageRig: { value: 0.0 },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
    uTime: { value: 0.0 },
    uPixelRatio: { value: 1.0 },
    uIsSoft: { value: isSoft ? 1.0 : 0.0 },
  };
}

function syncSharedSignatureUniforms(u, s, stageRig, tintColor, tintStr, pixelRatio) {
  u.uBeatPhase.value = s.beatPhase;
  u.uDownbeatPulse.value = s.downbeatPulse;
  u.uKeyHue.value = s.keyHue;
  u.uKeyIndex.value = s.keyIndex;
  u.uFastTransient.value = s.fastTransient;
  u.uPunchGroove.value = s.punchGroove;
  u.uMacroEnvelope.value = s.macroEnvelope;
  u.uCentroid.value = s.centroid;
  u.uStageRig.value = Number.isFinite(stageRig) ? stageRig : 0;
  u.uTintColor.value.copy(tintColor);
  u.uTintStrength.value = tintStr;
  u.uTime.value = s.time;
  u.uPixelRatio.value = clamp(Number.isFinite(pixelRatio) ? pixelRatio : 1.0, 0.5, 4.0);
}

function resolveTint(opts) {
  const hex = opts.colorTintHex ?? opts.tintHex ?? null;
  const rawStr = opts.colorTintStrength ?? opts.tintStrength ?? 0;
  const tintStr = clamp01(Number(rawStr) || 0);
  if (hex && tintStr > 0.004) _tintColor.set(hex);
  else _tintColor.setHex(0xffffff);
  return tintStr;
}

class SigPingPongPair {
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

function createFallbackZeroTex() {
  const data = new Uint8Array(4 * 4 * 4);
  for (let i = 0; i < 16; i++) data[i * 4 + 3] = 255;
  const tex = new THREE.DataTexture(data, 4, 4, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// PURE-JS EVALUATOR 1: HOKUSAI WOODBLOCK CREST
// ============================================================================
/**
 * Deterministic pure-JS analytical twin of the `hokusai-woodblock-crest`
 * curling wave profile, overhang claws, foam density, and woodgrain phase.
 */
export function evaluateHokusaiWaveCrest({
  u = 0.35,
  v = 0.72,
  time = 0,
  bass = 0.3,
  transient = 0,
  downbeat = 0,
} = {}) {
  const uu = clamp01(Number.isFinite(u) ? u : 0.35);
  const vv = clamp01(Number.isFinite(v) ? v : 0.72);
  const pt = Number.isFinite(time) ? time : 0;
  const bs = clamp01(bass);
  const tr = clamp01(transient);
  const db = clamp01(downbeat);

  const sweep = Math.exp(-((uu - 0.30) * (uu - 0.30)) / 0.13);
  const ridgeWave = Math.sin(uu * 9.0 - pt * 0.55) * 0.5 + Math.cos(uu * 15.0 + pt * 0.38) * 0.5;
  const arch = smoothstepJS(0.18, 0.90, vv);
  const amp = 4.9 + bs * 1.15 + db * 0.85 + tr * 0.45;
  const baseRise = (vv * vv * 2.15 + sweep * arch * amp) + ridgeWave * 0.32 * vv;

  const curlMask = sweep * smoothstepJS(0.62, 1.0, vv);
  const clawFreq = Math.sin(uu * 38.0 - pt * 0.72) * 0.5 + 0.5;
  const clawPeak = Math.pow(clawFreq, 3.2) * smoothstepJS(0.76, 1.0, vv) * smoothstepJS(0.10, 0.32, uu) * (1.0 - smoothstepJS(0.56, 0.84, uu));
  const overhangX = curlMask * (1.95 + db * 0.48 + tr * 0.25) + clawPeak * 0.75;
  const overhangY = baseRise - curlMask * (1.28 + clawPeak * 0.35) + clawPeak * 0.58;

  const crestMask = clamp01(smoothstepJS(0.68, 0.96, vv) * (0.45 + 0.55 * sweep) + clawPeak * 0.65);
  const foamDensity = clamp01(crestMask * (0.55 + 0.45 * clawFreq) + tr * 0.22 * sweep);
  const woodgrainPhase = (uu * 16.0 + overhangY * 1.85) - pt * 0.08;

  return {
    height: Number.isFinite(overhangY) ? overhangY : 0,
    curlX: Number.isFinite(overhangX) ? overhangX : 0,
    crestMask,
    clawMask: clamp01(clawPeak),
    foamDensity,
    woodgrainPhase: Number.isFinite(woodgrainPhase) ? woodgrainPhase : 0,
  };
}

// ============================================================================
// SCENE 1: HOKUSAI WOODBLOCK CREST (`cin3d-hokusai-woodblock-crest`) — 5 Draws
// ============================================================================
export function buildHokusaiWoodblockCrestScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);

  scene.background = new THREE.Color(0x0b1220);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createSignatureDspPack());
  const shared = createSharedSignatureUniforms(dsp, isSoft);
  shared.uPrintEdition = { value: 0.15 };
  shared.uWaveCrestRelief = { value: 1.0 };
  shared.uSeaFoamSpray = { value: 1.0 };
  const WAVE_SEG_X = isSoft ? 160 : 384;
  const WAVE_SEG_Z = isSoft ? 80 : 192;
  const SPRAY_COUNT = isSoft ? 12288 : 65536;

  const GLSL_HOKUSAI_PALETTE = `
  void hokusaiPalette(float rig, float keyHue, vec3 tintCol, float tintStr, float printEdition,
    out vec3 deepInk, out vec3 beroAi, out vec3 midIndigo, out vec3 washi, out vec3 skyTop, out vec3 skyHor) {
    float ed = clamp(safeFloat(printEdition, 0.15), 0.0, 1.0);
    // Cubic perceptual transition preserves true nocturnal bero-ai dark-studio contrast near 0.15
    // (ACES+sRGB meanLuma ~34-44) while blooming smoothly to warm daylight washi ivory at 1.0 (~128-138).
    float dayMix = ed * ed * ed;

    vec3 nDeep, nBero, nMid, nWashi, nSkyTop, nSkyHor;
    vec3 dDeep, dBero, dMid, dWashi, dSkyTop, dSkyHor;

    if (rig > 0.5 && rig < 1.5) {
      // Rig 1: Aged Parchment & Indigo Woodblock
      nDeep = vec3(0.0038, 0.0076, 0.019);
      nBero = vec3(0.0135, 0.042, 0.112);
      nMid = vec3(0.035, 0.082, 0.162);
      nWashi = vec3(0.49, 0.45, 0.38);
      nSkyTop = vec3(0.0068, 0.013, 0.034);
      nSkyHor = vec3(0.025, 0.042, 0.082);

      dDeep = vec3(0.018, 0.036, 0.072);
      dBero = vec3(0.056, 0.148, 0.305);
      dMid = vec3(0.185, 0.335, 0.485);
      dWashi = vec3(0.95, 0.89, 0.76);
      dSkyTop = vec3(0.16, 0.24, 0.37);
      dSkyHor = vec3(0.86, 0.79, 0.67);
    } else if (rig > 1.5 && rig < 2.5) {
      // Rig 2: Nocturne Sumi Moonprint
      nDeep = vec3(0.0026, 0.0056, 0.016);
      nBero = vec3(0.0096, 0.032, 0.102);
      nMid = vec3(0.026, 0.068, 0.158);
      nWashi = vec3(0.44, 0.46, 0.50);
      nSkyTop = vec3(0.0044, 0.010, 0.032);
      nSkyHor = vec3(0.016, 0.035, 0.078);

      dDeep = vec3(0.010, 0.020, 0.048);
      dBero = vec3(0.032, 0.105, 0.255);
      dMid = vec3(0.13, 0.26, 0.44);
      dWashi = vec3(0.86, 0.89, 0.94);
      dSkyTop = vec3(0.055, 0.105, 0.225);
      dSkyHor = vec3(0.68, 0.73, 0.80);
    } else if (rig > 2.5) {
      // Rig 3: Winter Slate & Bone Washi
      nDeep = vec3(0.0032, 0.0068, 0.018);
      nBero = vec3(0.012, 0.036, 0.094);
      nMid = vec3(0.031, 0.074, 0.145);
      nWashi = vec3(0.47, 0.47, 0.45);
      nSkyTop = vec3(0.0058, 0.011, 0.030);
      nSkyHor = vec3(0.020, 0.038, 0.072);

      dDeep = vec3(0.016, 0.030, 0.058);
      dBero = vec3(0.048, 0.128, 0.248);
      dMid = vec3(0.18, 0.30, 0.42);
      dWashi = vec3(0.92, 0.93, 0.89);
      dSkyTop = vec3(0.12, 0.18, 0.28);
      dSkyHor = vec3(0.80, 0.82, 0.79);
    } else {
      // Rig 0: Classic Bero-Ai Prussian Blue & Bone-Ivory Washi (Nocturnal default -> Daylight edition)
      nDeep = vec3(0.0032, 0.0072, 0.021);
      nBero = vec3(0.0115, 0.038, 0.118);
      nMid = vec3(0.028, 0.074, 0.168);
      nWashi = vec3(0.46, 0.45, 0.41);
      nSkyTop = vec3(0.0052, 0.0125, 0.038);
      nSkyHor = vec3(0.019, 0.040, 0.088);

      dDeep = vec3(0.012, 0.028, 0.066);
      dBero = vec3(0.034, 0.128, 0.315);
      dMid = vec3(0.155, 0.315, 0.525);
      dWashi = vec3(0.94, 0.90, 0.81);
      dSkyTop = vec3(0.088, 0.175, 0.335);
      dSkyHor = vec3(0.84, 0.80, 0.71);
    }

    deepInk = mix(nDeep, dDeep, dayMix);
    beroAi = mix(nBero, dBero, dayMix);
    midIndigo = mix(nMid, dMid, dayMix);
    washi = mix(nWashi, dWashi, dayMix);
    skyTop = mix(nSkyTop, dSkyTop, dayMix);
    skyHor = mix(nSkyHor, dSkyHor, dayMix);

    beroAi = rotateHue(beroAi, keyHue * 0.15, 0.20);
    midIndigo = rotateHue(midIndigo, keyHue * 0.15, 0.16);
    if (tintStr > 0.004) {
      deepInk = applyLuminanceTint(deepInk, tintCol, tintStr);
      beroAi = applyLuminanceTint(beroAi, tintCol, tintStr);
      midIndigo = applyLuminanceTint(midIndigo, tintCol, tintStr);
      washi = applyLuminanceTint(washi, tintCol, tintStr);
      skyTop = applyLuminanceTint(skyTop, tintCol, tintStr);
      skyHor = applyLuminanceTint(skyHor, tintCol, tintStr);
    }
  }
  `;

  // --- Draw 1: Washi Paper Bokashi Sky & Kasumi Mist Backdrop ---
  const skyGeo = track(new THREE.PlaneGeometry(180, 72));
  const skyMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthWrite: false,
    uniforms: shared,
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
      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uMacroEnvelope;
      uniform float uStageRig;
      uniform float uPrintEdition;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}
      ${GLSL3_SIG_CHROMA}
      ${GLSL_HOKUSAI_PALETTE}

      void main() {
        vec3 deepInk, beroAi, midIndigo, washi, skyTop, skyHor;
        hokusaiPalette(uStageRig, uKeyHue, uTintColor, uTintStrength, uPrintEdition, deepInk, beroAi, midIndigo, washi, skyTop, skyHor);
        float ed = clamp(safeFloat(uPrintEdition, 0.15), 0.0, 1.0);
        float dayMix = ed * ed * ed;

        // Hand-wiped bokashi vertical gradient: nocturnal twilight Prussian -> midnight sumi (or warm washi at 1.0)
        float bokashi = smoothstep(0.24, 0.92, vUv.y);
        float fiber = sigFbm3(vec2(vWorldPos.x * 0.42, vWorldPos.y * 2.8));
        float crossFiber = sigValueNoise(vec2(vWorldPos.x * 4.5, vWorldPos.y * 0.9));
        float paperGrain = (fiber - 0.5) * mix(0.012, 0.072, dayMix) + (crossFiber - 0.5) * mix(0.006, 0.032, dayMix);

        // Subtle ukiyo-e kasumi horizontal cloud bands drifting smoothly
        float cloudLineA = vUv.y - (0.48 + sin(vWorldPos.x * 0.08 + uTime * 0.04) * 0.035 + fiber * 0.04);
        float cloudA = (1.0 - smoothstep(0.012, 0.068, abs(cloudLineA))) * smoothstep(0.18, 0.85, sigFbm3(vec2(vWorldPos.x * 0.14 - uTime * 0.02, vUv.y * 4.0)));
        float cloudLineB = vUv.y - (0.68 + cos(vWorldPos.x * 0.065 - uTime * 0.03) * 0.028);
        float cloudB = (1.0 - smoothstep(0.010, 0.045, abs(cloudLineB))) * 0.55;

        float specHorizon = texture(uAudioSpectrumTex, vec2(clamp(abs(vWorldPos.x) / 48.0, 0.0, 1.0), 0.5)).r;
        float chromaGlow = sampleChroma(int(clamp(vUv.x * 11.0, 0.0, 11.0)));

        vec3 col = mix(skyHor * (0.94 + uMacroEnvelope * 0.10 + specHorizon * 0.08), skyTop * (0.95 + uDownbeatPulse * 0.20), bokashi);
        vec3 cloudCol = mix(midIndigo * 0.65, mix(washi, midIndigo, 0.32), dayMix);
        col = mix(col, cloudCol, clamp((cloudA * 0.38 + cloudB * 0.22) * (0.78 + chromaGlow * 0.22), 0.0, 0.58));

        // Carved woodblock horizontal mokume sheen in upper bokashi strip
        float topWash = smoothstep(0.74, 0.99, vUv.y);
        col = mix(col, deepInk * 1.15, topWash * 0.72);
        col += vec3(paperGrain) * mix(0.65, 0.30, bokashi);

        // Soft corner framing vignette echoing printed deckled border
        float edgeV = smoothstep(0.40, 0.98, abs(vUv.x - 0.5) * 1.85);
        col = mix(col, deepInk * 0.68, edgeV * 0.42);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.position.set(0, 7.2, -26.5);
  skyMesh.renderOrder = 0;
  scene.add(skyMesh);

  // --- Draw 2: Stationary Snow-Mantled Mount Fuji Framed in the Wave Trough ---
  const fujiGeo = track(new THREE.PlaneGeometry(54, 22, 96, 32));
  const fujiMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: true,
    uniforms: shared,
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
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform float uPrintEdition;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}
      ${GLSL_HOKUSAI_PALETTE}

      void main() {
        vec3 deepInk, beroAi, midIndigo, washi, skyTop, skyHor;
        hokusaiPalette(uStageRig, uKeyHue, uTintColor, uTintStrength, uPrintEdition, deepInk, beroAi, midIndigo, washi, skyTop, skyHor);

        // Concave iconic Mt. Fuji silhouette centered in wave trough at local x = 2.0
        float lx = vWorldPos.x - 2.0;
        float ax = abs(lx);
        float slopeCurve = 7.45 * exp(-ax * 0.145) - 1.35;
        float summitFlat = min(slopeCurve, 5.82 - sqr(ax * 0.48));
        float craterDip = -0.10 * exp(-sqr(ax * 1.65));
        float ridgeY = summitFlat + craterDip;

        float distEdge = vWorldPos.y - ridgeY;
        float aa = max(0.03, length(vec2(dFdx(distEdge), dFdy(distEdge))));
        float mask = 1.0 - smoothstep(-aa, aa, distEdge);
        if (mask < 0.01) discard;

        // Carved woodblock mokume & ink outline along peak
        float inkLine = 1.0 - smoothstep(0.0, 0.18 + aa * 1.4, abs(distEdge));
        float woodGrain = sigFbm3(vec2(lx * 0.55, vWorldPos.y * 2.2));

        // Scalloped snow-mantle boundary
        float snowLine = 3.15 + 0.42 * sin(lx * 2.4) + 0.18 * cos(lx * 5.2) + (woodGrain - 0.5) * 0.38;
        float snowMask = smoothstep(snowLine - 0.18, snowLine + 0.18, vWorldPos.y);

        // Distant bokashi indigo base fade
        float baseMist = 1.0 - smoothstep(-2.6, 1.9, vWorldPos.y);
        vec3 slopeCol = mix(beroAi * 1.05, deepInk * 1.45, smoothstep(0.0, 3.8, vWorldPos.y));
        slopeCol = mix(slopeCol, midIndigo * 0.88, woodGrain * 0.25);

        // Subtle left-sunlit flank vs shadowed right flank
        float litSide = smoothstep(-2.5, 2.5, -lx);
        vec3 snowCol = mix(washi * 0.68, washi * (0.94 + uDownbeatPulse * 0.10), litSide);
        vec3 col = mix(slopeCol, snowCol, snowMask);
        col = mix(col, mix(skyHor, skyTop, 0.38) * 0.86, baseMist * 0.78);
        col = mix(col, deepInk * 0.55, inkLine * 0.72);

        // Soft woodblock carved contour rib lines along snow flank
        float ribCoord = lx * 0.9 - vWorldPos.y * 0.28;
        float fwR = max(1e-4, length(vec2(dFdx(ribCoord), dFdy(ribCoord))));
        float rib = (1.0 - smoothstep(0.02, 0.02 + fwR * 1.4, abs(fract(ribCoord) - 0.5)))
                  * (1.0 - smoothstep(0.25, 0.7, fwR)) * (1.0 - snowMask) * 0.22 * (1.0 - baseMist);
        col = mix(col, deepInk * 0.65, rib);

        fragColor = vec4(clampHdr(col), mask);
      }
    `,
  }));
  const fujiMesh = new THREE.Mesh(fujiGeo, fujiMat);
  fujiMesh.position.set(0, 3.2, -18.5);
  fujiMesh.renderOrder = 1;
  scene.add(fujiMesh);

  // --- Draw 3: Hero Breaking Wave Relief (384x192 / 160x80 soft) ---
  const waveGeo = track(new THREE.PlaneGeometry(1, 1, WAVE_SEG_X, WAVE_SEG_Z));
  const waveMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    uniforms: shared,
    vertexShader: `
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uDownbeatPulse;
      uniform float uFastTransient;
      uniform float uWaveCrestRelief;

      out vec3 vWorldPos;
      out vec3 vNormalW;
      out vec2 vUv;
      out float vCrest;
      out float vClaw;
      out float vSpec;

      ${GLSL3_SIG_SAFETY}

      vec3 evalWavePos(vec2 uv01, out float outCrest, out float outClaw, out float outSpec) {
        float u = uv01.x;
        float v = uv01.y;
        float relief = clamp(safeFloat(uWaveCrestRelief, 1.0), 0.4, 1.8);
        float baseX = mix(-19.5, 19.5, u);
        float baseZ = mix(2.2, -11.8, v);

        vec3 sp = texture(uAudioSpectrumTex, vec2(clamp(u, 0.0, 1.0), 0.5)).rgb;
        outSpec = sp.r;

        float sweep = exp(-sqr((u - 0.30) / 0.36));
        float arch = smoothstep(0.18, 0.90, v);
        float ridge = sin(u * 9.0 - uTime * 0.55) * 0.5 + cos(u * 15.0 + uTime * 0.38) * 0.5;
        float amp = (5.15 + uPunchGroove * 1.15 + uDownbeatPulse * 0.85 + sp.r * 0.92) * relief;
        float baseY = -3.85 + (sqr(v) * 2.15 * mix(0.65, 1.15, clamp((relief - 0.4) / 1.4, 0.0, 1.0)) + sweep * arch * amp) + ridge * 0.34 * v * relief;

        // Overhanging breaking curl toward +X and serrated claws along crest edge
        float curlMask = sweep * smoothstep(0.60, 1.0, v);
        float clawFreq = 0.5 + 0.5 * sin(u * 38.0 - uTime * 0.72 + sp.b * 0.8);
        float clawEnv = smoothstep(0.75, 1.0, v) * smoothstep(0.10, 0.32, u) * (1.0 - smoothstep(0.56, 0.84, u));
        float clawPeak = safePow(max(0.0, clawFreq), 3.2) * clawEnv * (1.0 + sp.b * 0.55 + uFastTransient * 0.38) * relief;

        float overhangX = curlMask * (2.15 + uDownbeatPulse * 0.52 + uFastTransient * 0.25) * relief + clawPeak * 0.82;
        float overhangY = baseY - curlMask * (1.35 * relief + clawPeak * 0.32) + clawPeak * 0.68;
        float curlZ = curlMask * (2.4 + 0.55 * clawPeak) * mix(0.7, 1.2, clamp((relief - 0.4) / 1.4, 0.0, 1.0));

        // Secondary shoulder swell on right side for balanced asymmetric composition
        float rightSwell = exp(-sqr((u - 0.80) / 0.24)) * smoothstep(0.28, 0.88, v) * (2.35 + uPunchGroove * 0.45) * relief;
        overhangY += rightSwell;

        outCrest = clamp(smoothstep(0.66, 0.96, v) * (0.45 + 0.55 * sweep) + clawPeak * 0.65, 0.0, 1.0);
        outClaw = clamp(clawPeak, 0.0, 1.0);
        return vec3(baseX + overhangX, overhangY, baseZ + curlZ);
      }

      void main() {
        vUv = uv;
        float c0, cl0, sp0, cd, cld, spd;
        vec3 p = evalWavePos(uv, c0, cl0, sp0);
        float eps = 0.008;
        vec3 px = evalWavePos(vec2(min(1.0, uv.x + eps), uv.y), cd, cld, spd);
        vec3 py = evalWavePos(vec2(uv.x, min(1.0, uv.y + eps)), cd, cld, spd);
        vec3 nL = safeNormalize(cross(px - p, py - p), vec3(0.0, 0.6, 0.8));
        if (nL.z < 0.0 && nL.y < 0.0) nL = -nL;

        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = safeNormalize(mat3(modelMatrix) * nL, vec3(0.0, 0.7, 0.7));
        vCrest = c0;
        vClaw = cl0;
        vSpec = sp0;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vNormalW;
      in vec2 vUv;
      in float vCrest;
      in float vClaw;
      in float vSpec;
      out vec4 fragColor;

      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform float uPrintEdition;
      uniform float uSeaFoamSpray;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;

      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}
      ${GLSL3_SIG_CHROMA}
      ${GLSL_HOKUSAI_PALETTE}

      void main() {
        vec3 deepInk, beroAi, midIndigo, washi, skyTop, skyHor;
        hokusaiPalette(uStageRig, uKeyHue, uTintColor, uTintStrength, uPrintEdition, deepInk, beroAi, midIndigo, washi, skyTop, skyHor);
        float foamMul = clamp(safeFloat(uSeaFoamSpray, 1.0), 0.2, 2.0);
        float ed = clamp(safeFloat(uPrintEdition, 0.15), 0.0, 1.0);
        float dayMix = ed * ed * ed;

        // Carved cherry-wood mokume fiber normal modulation
        float woodWarp = sigFbm3(vec2(vUv.x * 14.0, vUv.y * 5.0 - uTime * 0.06));
        float mokume = sin((vUv.y * 62.0 + woodWarp * 4.2) * 1.0);
        float fwM = max(1e-4, length(vec2(dFdx(vUv.y * 62.0), dFdy(vUv.y * 62.0))));
        float mokumeAA = mix(0.0, mokume, 1.0 - smoothstep(0.6, 2.2, fwM));

        vec3 N = safeNormalize(vNormalW + vec3(mokumeAA * 0.065, woodWarp * 0.09 - 0.045, 0.0), vec3(0.0, 0.7, 0.7));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.2, 1.0));
        float ndv = clamp(abs(dot(N, V)), 0.02, 1.0);
        float fresnel = 0.06 + 0.94 * safePow(1.0 - ndv, 3.8);

        // Architectural ukiyo-e tonal bands (sumi ink troughs -> bero-ai -> mid-indigo -> washi ribs)
        float bandCoord = vUv.y * 7.2 + woodWarp * 0.55 - vUv.x * 0.9;
        float fwB = max(1e-4, length(vec2(dFdx(bandCoord), dFdy(bandCoord))));
        float sumiRib = (1.0 - smoothstep(0.025, 0.025 + fwB * 1.35, abs(fract(bandCoord) - 0.5)))
                      * (1.0 - smoothstep(0.28, 0.72, fwB));
        float nyq = 1.0 - smoothstep(0.32, 0.78, fwB);

        // Sweeping white-ink inner striations climbing the face of the wave
        float flowStr = 0.5 + 0.5 * sin(vUv.x * 44.0 + woodWarp * 2.8 - vUv.y * 10.0);
        float flowRib = smoothstep(0.76, 0.92, flowStr) * nyq * smoothstep(0.15, 0.85, vUv.y);

        float chromaMix = sampleChroma(int(clamp(vUv.x * 11.0, 0.0, 11.0)));
        vec3 waveBody = mix(deepInk * 1.05, beroAi * 1.15, smoothstep(0.08, 0.52, vUv.y));
        waveBody = mix(waveBody, midIndigo * (1.05 + chromaMix * 0.14), smoothstep(0.36, 0.82, vUv.y));
        float ribAlpha = flowRib * (0.18 + 0.24 * vCrest) * mix(0.65, 1.05, dayMix);
        waveBody = mix(waveBody, washi * 0.82, clamp(ribAlpha, 0.0, 0.82));
        waveBody = mix(waveBody, deepInk * 0.35, sumiRib * 0.68);

        // Crisp bone-ivory woodblock crest foam & claw highlight scaled by seaFoamSpray macro
        float foamDrive = (vCrest + vClaw * 0.45 + (woodWarp - 0.5) * 0.25) * mix(0.62, 1.38, clamp((foamMul - 0.2) / 1.8, 0.0, 1.0));
        float foamEdge = smoothstep(0.30, 0.78, foamDrive) * clamp(0.28 + foamMul * 0.58, 0.15, 0.94);
        vec3 foamCol = washi * (0.92 + uDownbeatPulse * 0.15 + uFastTransient * 0.13 + vSpec * 0.10);
        vec3 col = mix(waveBody, foamCol, foamEdge * 0.90);

        // Subtle cool moonlight wood-carving sheen (zero neon glow)
        vec3 L = safeNormalize(vec3(-0.35, 0.78, 0.52), vec3(0.0, 1.0, 0.0));
        float diff = 0.56 + 0.44 * max(0.0, dot(N, L));
        col *= diff;
        col += midIndigo * fresnel * (0.24 + 0.14 * uDownbeatPulse) + washi * mokumeAA * mix(0.010, 0.020, dayMix);

        // Crisp sumi keyblock rim along uppermost breaking claw edge
        float keyLip = smoothstep(0.91, 0.99, vUv.y) * smoothstep(0.18, 0.48, vClaw + vCrest * 0.4);
        col = mix(col, deepInk * 0.28, keyLip * 0.45);

        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const waveMesh = new THREE.Mesh(waveGeo, waveMat);
  waveMesh.frustumCulled = false;
  waveMesh.renderOrder = 2;
  scene.add(waveMesh);

  // --- Draw 4: Foreground Layered Lower Trough Wave ---
  const foreGeo = track(new THREE.PlaneGeometry(1, 1, isSoft ? 96 : 192, isSoft ? 40 : 72));
  const foreMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    uniforms: shared,
    vertexShader: `
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uDownbeatPulse;
      uniform float uWaveCrestRelief;
      out vec2 vUv;
      out vec3 vWorldPos;
      out float vCrest;
      ${GLSL3_SIG_SAFETY}
      void main() {
        vUv = uv;
        float relief = clamp(safeFloat(uWaveCrestRelief, 1.0), 0.4, 1.8);
        float x = mix(-22.0, 22.0, uv.x);
        float z = mix(4.6, -1.8, uv.y);
        float swellA = exp(-sqr((uv.x - 0.74) / 0.25)) * smoothstep(0.22, 0.98, uv.y) * (2.65 + uPunchGroove * 0.65 + uDownbeatPulse * 0.45) * relief;
        float swellB = exp(-sqr((uv.x - 0.18) / 0.20)) * smoothstep(0.32, 0.96, uv.y) * 1.45 * relief;
        float ripple = sin(uv.x * 20.0 + uTime * 0.62) * 0.18 * uv.y * relief;
        float y = -4.95 + uv.y * 1.45 + swellA + swellB + ripple;
        vCrest = clamp(smoothstep(0.68, 0.98, uv.y) * (0.38 + 0.62 * exp(-sqr((uv.x - 0.74) / 0.24))), 0.0, 1.0);
        vec4 wp = modelMatrix * vec4(x, y, z, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      in vec3 vWorldPos;
      in float vCrest;
      out vec4 fragColor;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform float uPrintEdition;
      uniform float uSeaFoamSpray;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}
      ${GLSL_HOKUSAI_PALETTE}
      void main() {
        vec3 deepInk, beroAi, midIndigo, washi, skyTop, skyHor;
        hokusaiPalette(uStageRig, uKeyHue, uTintColor, uTintStrength, uPrintEdition, deepInk, beroAi, midIndigo, washi, skyTop, skyHor);
        float foamMul = clamp(safeFloat(uSeaFoamSpray, 1.0), 0.2, 2.0);
        float grain = sigFbm3(vec2(vUv.x * 16.0, vUv.y * 6.0));
        float ribCoord = vUv.y * 5.4 + grain * 0.45;
        float fwR = max(1e-4, length(vec2(dFdx(ribCoord), dFdy(ribCoord))));
        float rib = (1.0 - smoothstep(0.03, 0.03 + fwR * 1.4, abs(fract(ribCoord) - 0.5))) * (1.0 - smoothstep(0.3, 0.7, fwR));
        vec3 col = mix(deepInk * 0.78, beroAi * 0.98, smoothstep(0.15, 0.85, vUv.y));
        col = mix(col, deepInk * 0.25, rib * 0.62);
        float foamMix = smoothstep(0.40, 0.90, vCrest * mix(0.65, 1.35, clamp((foamMul - 0.2) / 1.8, 0.0, 1.0)) + (grain - 0.5) * 0.22) * clamp(0.24 + foamMul * 0.52, 0.14, 0.88);
        col = mix(col, washi * 0.84, foamMix);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const foreMesh = new THREE.Mesh(foreGeo, foreMat);
  foreMesh.frustumCulled = false;
  foreMesh.renderOrder = 3;
  scene.add(foreMesh);

  // --- Draw 5: 65,536 (12,288 soft) Washi Sea-Foam Spray Particles ---
  const sPos = new Float32Array(SPRAY_COUNT * 3);
  const sSeed = new Float32Array(SPRAY_COUNT * 4);
  const sRng = mulberry32(0x1831f0a1);
  for (let i = 0; i < SPRAY_COUNT; i++) {
    sPos[i * 3] = 0;
    sPos[i * 3 + 1] = 0;
    sPos[i * 3 + 2] = 0;
    sSeed[i * 4] = 0.08 + sRng() * 0.58; // u along wave crest
    sSeed[i * 4 + 1] = sRng();           // burst lifecycle phase
    sSeed[i * 4 + 2] = sRng();           // spread angle / height
    sSeed[i * 4 + 3] = sRng();           // size & ivory/mist shade
  }
  const sprayGeo = track(new THREE.BufferGeometry());
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  sprayGeo.setAttribute('aSeed', new THREE.BufferAttribute(sSeed, 4));
  const sprayMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: shared,
    vertexShader: `
      in vec4 aSeed;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uDownbeatPulse;
      uniform float uFastTransient;
      uniform float uPixelRatio;
      uniform float uWaveCrestRelief;
      uniform float uSeaFoamSpray;

      out float vAlpha;
      out float vShade;
      ${GLSL3_SIG_SAFETY}

      void main() {
        float u = aSeed.x;
        float relief = clamp(safeFloat(uWaveCrestRelief, 1.0), 0.4, 1.8);
        float foamMul = clamp(safeFloat(uSeaFoamSpray, 1.0), 0.2, 2.0);
        vec3 sp = texture(uAudioSpectrumTex, vec2(clamp(u, 0.0, 1.0), 0.5)).rgb;
        float sweep = exp(-sqr((u - 0.30) / 0.36));
        float baseX = mix(-19.5, 19.5, u) + sweep * 2.15 * relief;
        float baseY = -3.85 + 2.15 + sweep * (5.15 + uPunchGroove * 1.15 + uDownbeatPulse * 0.85 + sp.r * 0.92) * relief - sweep * 1.25 * relief;
        float baseZ = -11.6 + sweep * 2.4;

        float life = fract(aSeed.y + uTime * (0.20 + aSeed.w * 0.16 + sp.b * 0.06));
        float spread = (aSeed.z - 0.5) * 4.8 * mix(0.6, 1.25, clamp((foamMul - 0.2) / 1.8, 0.0, 1.0));
        float launchSpeed = (2.6 + sp.b * 4.2 + uDownbeatPulse * 2.8 + uFastTransient * 2.2) * (0.55 + foamMul * 0.45);
        float px = baseX + (life * launchSpeed * 1.25) + sin(uTime * 0.8 + aSeed.w * 12.0) * 0.25;
        float py = baseY + life * (launchSpeed * 0.72) - sqr(life) * 3.8 + spread * 0.35;
        float pz = baseZ + (aSeed.z - 0.5) * 3.2 + life * 1.6;

        vec4 mv = modelViewMatrix * vec4(px, py, pz, 1.0);
        float zDist = max(2.0, -mv.z);
        gl_PointSize = clamp((10.0 + aSeed.w * 14.0 + sp.b * 8.0) * (0.65 + foamMul * 0.35) * uPixelRatio / zDist, 0.9, 4.2);
        vAlpha = sin(life * 3.14159265) * sweep * (0.34 + 0.40 * sp.b + 0.24 * uDownbeatPulse + 0.20 * uFastTransient) * clamp(foamMul * 0.85, 0.15, 1.35);
        vShade = aSeed.w;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      in float vAlpha;
      in float vShade;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform float uPrintEdition;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uIsSoft;
      out vec4 fragColor;
      ${GLSL3_SIG_SAFETY}
      ${GLSL_HOKUSAI_PALETTE}
      void main() {
        vec3 deepInk, beroAi, midIndigo, washi, skyTop, skyHor;
        hokusaiPalette(uStageRig, uKeyHue, uTintColor, uTintStrength, uPrintEdition, deepInk, beroAi, midIndigo, washi, skyTop, skyHor);
        vec2 c = gl_PointCoord - 0.5;
        float r2 = sqr(c.x) + sqr(c.y);
        float dotMask = 1.0 - smoothstep(0.04, 0.25, r2);
        if (dotMask < 0.02) discard;
        vec3 col = mix(midIndigo * 1.25, washi * 1.04, smoothstep(0.18, 0.85, vShade));
        float gain = uIsSoft > 0.5 ? 0.68 : 0.42;
        fragColor = vec4(clampHdr(col), clamp(vAlpha * dotMask * gain, 0.0, 0.88));
      }
    `,
  }));
  const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
  sprayPoints.frustumCulled = false;
  sprayPoints.renderOrder = 4;
  scene.add(sprayPoints);

  return {
    id: 'hokusai-woodblock-crest',
    tier: SCALE_TIERS.TIER_2_ATMOSPHERIC,
    scaleTier: SCALE_TIERS.TIER_2_ATMOSPHERIC,
    fov: 42,
    vFovDeg: 42,
    exposure: 0.92,
    chromatic: 0.0006,
    vignette: 0.24,
    grain: 0.012,
    anamorphic: 0.05,
    anamorphicTint: 0x9bb8d8,
    bloom: { strength: 0.12, radius: 0.18, threshold: 1.65 },
    initialTime: 1.8,
    cameraConfig: { baseDist: 18.2, heroHalfWidth: 12.6, margin: 1.08, minFactor: 0.85, maxFactor: 1.48 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'hokusai-woodblock-crest',
      drawCalls: 5,
      waveSegmentsX: WAVE_SEG_X,
      waveSegmentsZ: WAVE_SEG_Z,
      sprayCount: SPRAY_COUNT,
      printEdition: shared.uPrintEdition.value,
      waveCrestRelief: shared.uWaveCrestRelief.value,
      seaFoamSpray: shared.uSeaFoamSpray.value,
      usesRaymarching: false,
      usesPreFoldAA: true,
      stationaryCamera: true,
      cornerCrtProp: false,
    }),
    warmup() {},
    preRender() {},
    update(opts = {}) {
      const s = dsp.update(opts.ballistics, opts.audioData, opts.dt);
      const tintStr = resolveTint(opts);
      const mv = opts?.macros || getMacroValues('cin3d-hokusai-woodblock-crest');
      shared.uPrintEdition.value = clamp(Number.isFinite(mv.printEdition) ? mv.printEdition : 0.15, 0.0, 1.0);
      shared.uWaveCrestRelief.value = clamp(Number.isFinite(mv.waveCrestRelief) ? mv.waveCrestRelief : 1.0, 0.4, 1.8);
      shared.uSeaFoamSpray.value = clamp(Number.isFinite(mv.seaFoamSpray) ? mv.seaFoamSpray : 1.0, 0.2, 2.0);
      syncSharedSignatureUniforms(shared, s, opts.stageRig ?? 0, _tintColor, tintStr, opts.pixelRatio ?? 1);

      if (opts.camera) {
        const framing = computeSignatureCameraFraming(opts.aspect ?? 16 / 9, {
          heroHalfWidth: 12.6,
          heroHalfHeight: 5.4,
          vFovDeg: 42,
          margin: 1.08,
          minDist: 16.5,
          maxDist: 28.0,
        });
        // Stationary Studio Camera Lock (strictly a function of aspect only)
        opts.camera.position.set(0.0, 1.35 + framing.distance * 0.06, framing.distance);
        _lookTarget.set(0.0, 0.95, -8.0);
        opts.camera.lookAt(_lookTarget);
      }
      return { anamorphic: 0.04 + s.downbeatPulse * 0.06 + s.fastTransient * 0.04 };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// PURE-JS EVALUATOR 2: WYLAND ABYSSAL CAUSTICS
// ============================================================================
/**
 * Deterministic pure-JS twin of the 3-wavelength refractive Jacobian caustic
 * field across the pelagic reef canyon floor.
 */
export function evaluateAbyssalCausticField({
  x = 0,
  z = -12,
  time = 0,
  bass = 0.25,
  transient = 0,
  downbeat = 0,
} = {}) {
  const px = Number.isFinite(x) ? clamp(x, -60, 60) : 0;
  const pz = Number.isFinite(z) ? clamp(z, -80, 20) : -12;
  const pt = Number.isFinite(time) ? time : 0;
  const bs = clamp01(bass);
  const tr = clamp01(transient);
  const db = clamp01(downbeat);

  const waveH = (wx, wz, phaseOff) => {
    const w1 = Math.sin(wx * 0.42 + wz * 0.29 + pt * 0.95 + phaseOff);
    const w2 = Math.cos(wx * 0.68 - wz * 0.54 - pt * 0.78 + phaseOff * 1.12);
    const w3 = Math.sin(wx * 1.15 + wz * 0.92 + pt * 1.35 + phaseOff * 0.85) * 0.45;
    return (w1 + w2 + w3) * (0.28 + bs * 0.14 + db * 0.12 + tr * 0.08);
  };

  const jacobianAt = (phaseOff) => {
    const e = 0.22;
    const h0 = waveH(px, pz, phaseOff);
    const hx1 = waveH(px + e, pz, phaseOff);
    const hx0 = waveH(px - e, pz, phaseOff);
    const hz1 = waveH(px, pz + e, phaseOff);
    const hz0 = waveH(px, pz - e, phaseOff);
    const hxz = waveH(px + e, pz + e, phaseOff) - hx1 - hz1 + h0;
    const hxx = (hx1 - 2 * h0 + hx0) / (e * e);
    const hzz = (hz1 - 2 * h0 + hz0) / (e * e);
    const jDet = Math.abs((1.0 + 0.52 * hxx) * (1.0 + 0.52 * hzz) - 0.2704 * ((hxz / (e * e)) * (hxz / (e * e))));
    return clamp(0.18 / Math.max(0.14, jDet), 0.0, 2.4);
  };

  const depthFade = Math.exp(-Math.max(0, -pz) * 0.032);
  const causticR = jacobianAt(0.0) * depthFade * 0.72;
  const causticG = jacobianAt(0.32) * depthFade * 0.95;
  const causticB = jacobianAt(0.68) * depthFade * 1.12;
  const height = waveH(px, pz, 0.0);

  return {
    causticR: Number.isFinite(causticR) ? causticR : 0,
    causticG: Number.isFinite(causticG) ? causticG : 0,
    causticB: Number.isFinite(causticB) ? causticB : 0,
    depthFade: Number.isFinite(depthFade) ? depthFade : 0,
    height: Number.isFinite(height) ? height : 0,
  };
}

// Helper to build 1 sculpted translucent medusa (Lathe bell + 6 trailing oral tentacles)
function createAbyssalMedusaGeometry() {
  const bellPts = [];
  const segs = 12;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = t * PI * 0.58;
    const r = Math.sin(ang) * (0.68 + 0.06 * Math.sin(t * PI * 3.0));
    const y = Math.cos(ang) * 0.48 - 0.05;
    bellPts.push(new THREE.Vector2(Math.max(0.004, r), y));
  }
  const bell = new THREE.LatheGeometry(bellPts, 48);
  const parts = [];
  const pushGeo = (g, partTag, tIndex) => {
    const src = g.index ? g.toNonIndexed() : g;
    const count = src.attributes.position.count;
    if (!src.attributes.normal) src.computeVertexNormals();
    const partArr = new Float32Array(count);
    const metaArr = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      partArr[i] = partTag;
      metaArr[i * 2] = tIndex;
      metaArr[i * 2 + 1] = src.attributes.uv ? src.attributes.uv.getY(i) : 0;
    }
    parts.push({
      pos: new Float32Array(src.attributes.position.array),
      nrm: new Float32Array(src.attributes.normal.array),
      uv: src.attributes.uv ? new Float32Array(src.attributes.uv.array) : new Float32Array(count * 2),
      part: partArr,
      meta: metaArr,
      count,
    });
    if (src !== g) src.dispose();
  };
  pushGeo(bell, 0.0, 0.0);

  const tentCount = 6;
  const tSegs = 10;
  for (let k = 0; k < tentCount; k++) {
    const ang = (k / tentCount) * TAU;
    const rx = Math.cos(ang) * 0.28;
    const rz = Math.sin(ang) * 0.28;
    const tg = new THREE.PlaneGeometry(0.048, 1.85, 1, tSegs);
    tg.translate(0, -1.02, 0);
    tg.rotateY(ang + PI * 0.5);
    tg.translate(rx, -0.02, rz);
    pushGeo(tg, 1.0, k / tentCount);
    tg.dispose();
  }
  bell.dispose();

  let total = 0;
  for (let i = 0; i < parts.length; i++) total += parts[i].count;
  const pos = new Float32Array(total * 3);
  const nrm = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const aPart = new Float32Array(total);
  const aMeta = new Float32Array(total * 2);
  let off = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    pos.set(p.pos, off * 3);
    nrm.set(p.nrm, off * 3);
    uv.set(p.uv, off * 2);
    aPart.set(p.part, off);
    aMeta.set(p.meta, off * 2);
    off += p.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setAttribute('aPart', new THREE.BufferAttribute(aPart, 1));
  merged.setAttribute('aTentMeta', new THREE.BufferAttribute(aMeta, 2));
  merged.computeBoundingSphere();
  return merged;
}

// ============================================================================
// SCENE 2: WYLAND ABYSSAL CAUSTICS (`cin3d-wyland-abyssal-caustics`) — 5 Draws
// ============================================================================
export function buildWylandAbyssalCausticsScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const renderer = options.renderer || null;
  const isSoft = Boolean(options.isSoftwareGl);

  const CANYON_SEG_X = isSoft ? 128 : 320;
  const CANYON_SEG_Z = isSoft ? 64 : 160;
  const SIM_W = isSoft ? 128 : 512;
  const SIM_H = isSoft ? 128 : 512;
  const PLANKTON_COUNT = SIM_W * SIM_H; // 262,144 full / 16,384 soft
  const MEDUSA_COUNT = 24;

  const floatCaps = detectFloatFluidSupport(renderer);
  const useFloatFbo = Boolean(renderer && options.hdrFloatSupported !== false && floatCaps.floatFbo);

  scene.background = new THREE.Color(0x020816);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createSignatureDspPack());
  const shared = createSharedSignatureUniforms(dsp, isSoft);
  shared.uSensitivity = { value: 1.0 };
  shared.uPeakLift = { value: 1.0 };
  shared.uRangeOfMotion = { value: 1.0 };
  shared.uPulseSpeed = { value: 1.0 };
  shared.uMotionTime = { value: 2.0 };
  shared.uMedusaPhase = { value: 0.0 };
  let macroSensitivity = 1.0;
  let macroPeakLift = 1.0;
  let macroRangeOfMotion = 1.0;
  let macroPulseSpeed = 1.0;
  let motionTime = 2.0;
  let medusaPhase = 0.0;
  const fallbackZeroTex = track(createFallbackZeroTex());

  // --- Ping-Pong GPU FBO Simulation (512x512 HalfFloat = 262,144 particles; 128x128 soft) ---
  let posRT = null;
  let velRT = null;
  let simScene = null;
  let simCam = null;
  let simQuad = null;
  let seedPosMat = null;
  let seedVelMat = null;
  let updateVelMat = null;
  let updatePosMat = null;
  let isSeeded = false;

  const SIM_VERT = `
    out vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `;
  const SIM_SEED = `
    float phHash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    vec3 spawnPlanktonPos(vec2 id, float seed) {
      float h1 = phHash12(id + vec2(seed * 7.1, 3.2));
      float h2 = phHash12(id + vec2(11.3, seed * 4.7));
      float h3 = phHash12(id + vec2(seed * 2.9, 17.8));
      float x = (h1 - 0.5) * 34.0;
      float y = -4.2 + h2 * 13.5;
      float z = -30.0 + h3 * 36.0;
      return vec3(x, y, z);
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
    posRT = track(new SigPingPongPair(SIM_W, SIM_H, rtOpts));
    velRT = track(new SigPingPongPair(SIM_W, SIM_H, rtOpts));
    simCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    simScene = new THREE.Scene();

    seedPosMat = track(new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      vertexShader: SIM_VERT,
      fragmentShader: `
        precision highp float;
        in vec2 vUv;
        out vec4 fragColor;
        ${GLSL3_SIG_SAFETY}
        ${SIM_SEED}
        void main() {
          vec2 id = floor(gl_FragCoord.xy);
          fragColor = vec4(spawnPlanktonPos(id, 1.0), phHash12(id * 0.71 + vec2(4.2, 8.8)));
        }
      `,
    }));
    seedVelMat = track(new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      vertexShader: SIM_VERT,
      fragmentShader: `
        precision highp float;
        in vec2 vUv;
        out vec4 fragColor;
        void main() {
          fragColor = vec4(0.0, 0.12, 0.0, 1.0);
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
        uAudioSpectrumTex: { value: dsp.texture },
        uTime: { value: 0 },
        uDt: { value: 1 / 60 },
        uDownbeatPulse: { value: 0 },
        uPunchGroove: { value: 0 },
        uSensitivity: { value: 1.0 },
        uPeakLift: { value: 1.0 },
        uRangeOfMotion: { value: 1.0 },
        uMotionTime: { value: 2.0 },
      },
      vertexShader: SIM_VERT,
      fragmentShader: `
        precision highp float;
        in vec2 vUv;
        out vec4 fragColor;
        uniform sampler2D uPosTex;
        uniform sampler2D uVelTex;
        uniform sampler2D uAudioSpectrumTex;
        uniform float uTime;
        uniform float uDt;
        uniform float uDownbeatPulse;
        uniform float uPunchGroove;
        uniform float uSensitivity;
        uniform float uPeakLift;
        uniform float uRangeOfMotion;
        uniform float uMotionTime;
        ${GLSL3_SIG_SAFETY}
        ${GLSL3_SIG_CURL}
        void main() {
          ivec2 tc = ivec2(gl_FragCoord.xy);
          vec3 p = safeVec3(texelFetch(uPosTex, tc, 0).xyz);
          vec3 v = safeVec3(texelFetch(uVelTex, tc, 0).xyz);
          float bandU = (mod(float(tc.x) + float(tc.y), 64.0) + 0.5) / 64.0;
          vec3 sp = texture(uAudioSpectrumTex, vec2(bandU, 0.5)).rgb;

          float sens = clamp(safeFloat(uSensitivity, 1.0), 0.25, 2.5);
          float lift = clamp(safeFloat(uPeakLift, 1.0), 0.0, 2.0);
          float rom = clamp(safeFloat(uRangeOfMotion, 1.0), 0.2, 2.0);
          vec3 curl = sigCurl3D(p * 0.65, uMotionTime * 0.42) * (1.2 + (uPunchGroove * 1.4 + sp.b * 1.6) * sens) * rom;
          vec3 sway = vec3(
            sin(uMotionTime * 0.35 + p.y * 0.25) * 0.32 * rom,
            (0.22 + uDownbeatPulse * 0.65 * sens) * (0.25 + 0.75 * lift),
            -0.18
          );
          vec3 nextV = mix(v, curl + sway, clamp(uDt * 2.2, 0.01, 0.2));
          float speed = length(nextV);
          if (speed > 7.5) nextV *= 7.5 / speed;
          fragColor = vec4(safeVec3(nextV), clamp(speed / 7.5, 0.0, 1.0));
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
        ${GLSL3_SIG_SAFETY}
        ${SIM_SEED}
        void main() {
          ivec2 tc = ivec2(gl_FragCoord.xy);
          vec4 pData = texelFetch(uPosTex, tc, 0);
          vec3 v = safeVec3(texelFetch(uVelTex, tc, 0).xyz);
          float age = fract(safeFloat(pData.w, 0.0) + uDt * 0.04);
          vec3 p = safeVec3(pData.xyz) + v * clamp(uDt, 0.001, 0.04);
          if (abs(p.x) > 19.0 || p.y > 10.5 || p.y < -5.2 || p.z > 8.0 || p.z < -34.0) {
            p = spawnPlanktonPos(vec2(tc), uTime * 0.13 + 3.0);
          }
          fragColor = vec4(p, age);
        }
      `,
    }));
    simQuad = new THREE.Mesh(track(new THREE.PlaneGeometry(2, 2)), seedPosMat);
    simScene.add(simQuad);
  }

  function stepFbo(r, dtSec) {
    if (!useFloatFbo || !r || !posRT || !velRT) return;
    const prevTarget = r.getRenderTarget();
    const prevTone = r.toneMapping;
    const prevXr = r.xr.enabled;
    r.xr.enabled = false;
    r.toneMapping = THREE.NoToneMapping;

    if (!isSeeded) {
      simQuad.material = seedPosMat;
      r.setRenderTarget(posRT.write);
      r.render(simScene, simCam);
      posRT.swap();

      simQuad.material = seedVelMat;
      r.setRenderTarget(velRT.write);
      r.render(simScene, simCam);
      velRT.swap();
      isSeeded = true;
    }

    updateVelMat.uniforms.uPosTex.value = posRT.read.texture;
    updateVelMat.uniforms.uVelTex.value = velRT.read.texture;
    updateVelMat.uniforms.uTime.value = dsp.scalars.time;
    updateVelMat.uniforms.uDt.value = dtSec;
    updateVelMat.uniforms.uDownbeatPulse.value = dsp.scalars.downbeatPulse;
    updateVelMat.uniforms.uPunchGroove.value = dsp.scalars.punchGroove;
    updateVelMat.uniforms.uSensitivity.value = macroSensitivity;
    updateVelMat.uniforms.uPeakLift.value = macroPeakLift;
    updateVelMat.uniforms.uRangeOfMotion.value = macroRangeOfMotion;
    updateVelMat.uniforms.uMotionTime.value = motionTime;
    simQuad.material = updateVelMat;
    r.setRenderTarget(velRT.write);
    r.render(simScene, simCam);
    velRT.swap();

    updatePosMat.uniforms.uPosTex.value = posRT.read.texture;
    updatePosMat.uniforms.uVelTex.value = velRT.read.texture;
    updatePosMat.uniforms.uTime.value = dsp.scalars.time;
    updatePosMat.uniforms.uDt.value = dtSec;
    simQuad.material = updatePosMat;
    r.setRenderTarget(posRT.write);
    r.render(simScene, simCam);
    posRT.swap();

    r.toneMapping = prevTone;
    r.xr.enabled = prevXr;
    r.setRenderTarget(prevTarget);
  }

  const GLSL_ABYSSAL_PALETTE = `
  void abyssalPalette(float rig, float keyHue, vec3 tintCol, float tintStr,
    out vec3 abyssDeep, out vec3 cobaltMid, out vec3 causticCyan, out vec3 bioAccent) {
    if (rig > 0.5 && rig < 1.5) {
      abyssDeep = vec3(0.004, 0.016, 0.042);
      cobaltMid = vec3(0.025, 0.145, 0.305);
      causticCyan = vec3(0.28, 0.78, 0.92);
      bioAccent = vec3(0.18, 0.96, 0.74);
    } else if (rig > 1.5 && rig < 2.5) {
      abyssDeep = vec3(0.004, 0.012, 0.036);
      cobaltMid = vec3(0.022, 0.115, 0.285);
      causticCyan = vec3(0.22, 0.68, 1.05);
      bioAccent = vec3(0.42, 0.56, 1.18);
    } else if (rig > 2.5) {
      abyssDeep = vec3(0.006, 0.012, 0.038);
      cobaltMid = vec3(0.035, 0.105, 0.265);
      causticCyan = vec3(0.45, 0.74, 1.02);
      bioAccent = vec3(0.68, 0.42, 1.08);
    } else {
      abyssDeep = vec3(0.003, 0.012, 0.034);
      cobaltMid = vec3(0.018, 0.125, 0.315);
      causticCyan = vec3(0.20, 0.72, 1.02);
      bioAccent = vec3(0.14, 0.92, 0.88);
    }
    cobaltMid = rotateHue(cobaltMid, keyHue * 0.22, 0.24);
    bioAccent = rotateHue(bioAccent, keyHue * 0.35, 0.32);
    if (tintStr > 0.004) {
      abyssDeep = applyLuminanceTint(abyssDeep, tintCol, tintStr);
      cobaltMid = applyLuminanceTint(cobaltMid, tintCol, tintStr);
      causticCyan = applyLuminanceTint(causticCyan, tintCol, tintStr);
      bioAccent = applyLuminanceTint(bioAccent, tintCol, tintStr);
    }
  }
  `;

  // --- Draw 1: Pelagic Depth Gradient & Snell's Window Backdrop ---
  const bgGeo = track(new THREE.PlaneGeometry(138, 70));
  const bgMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthWrite: false,
    uniforms: shared,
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
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;
      uniform float uMotionTime;
      uniform float uSensitivity;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}
      ${GLSL_ABYSSAL_PALETTE}
      void main() {
        vec3 abyssDeep, cobaltMid, causticCyan, bioAccent;
        abyssalPalette(uStageRig, uKeyHue, uTintColor, uTintStrength, abyssDeep, cobaltMid, causticCyan, bioAccent);
        float sens = clamp(safeFloat(uSensitivity, 1.0), 0.25, 2.5);
        float yNorm = smoothstep(0.08, 0.96, vUv.y);
        float snell = exp(-sqr(vWorldPos.x / 36.0)) * smoothstep(0.55, 1.0, vUv.y);
        float ripple = sigFbm3(vec2(vWorldPos.x * 0.14 + uMotionTime * 0.08, vWorldPos.y * 0.22));
        vec3 col = mix(abyssDeep, cobaltMid * 1.12, yNorm);
        col += causticCyan * snell * (0.28 + 0.14 * ripple + 0.10 * uDownbeatPulse * sens);

        // Distant submarine ridge silhouette disappearing in Beer-Lambert blue attenuation
        float ridge = 0.28 + 0.14 * sigFbm3(vec2(vWorldPos.x * 0.085 + 2.4, 1.1)) + sqr(abs(vWorldPos.x) * 0.015);
        float rMask = 1.0 - smoothstep(ridge - 0.02, ridge + 0.02, vUv.y);
        col = mix(col, abyssDeep * 1.45 + cobaltMid * 0.25, rMask * 0.65);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const bgMesh = new THREE.Mesh(bgGeo, bgMat);
  bgMesh.position.set(0, 6.0, -39.0);
  bgMesh.renderOrder = 0;
  scene.add(bgMesh);

  // --- Draw 2: Reef Canyon Floor & Basalt Walls (320x160 / 128x64 soft) w/ 3-Wavelength Jacobian Caustics ---
  const canyonGeo = track(new THREE.PlaneGeometry(1, 1, CANYON_SEG_X, CANYON_SEG_Z));
  const canyonMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: shared,
    vertexShader: `
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uPunchGroove;
      out vec3 vWorldPos;
      out vec3 vNormalW;
      out vec2 vUv;
      out float vWallMask;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}

      float evalCanyon(vec2 xz, out float wallMask) {
        float ax = abs(xz.x);
        wallMask = smoothstep(4.6, 15.5, ax);
        float sandDune = (sigValueNoise(xz * 0.18 + vec2(0.0, 1.2)) - 0.5) * 0.55;
        float wallLift = sqr(clamp((ax - 4.6) / 14.0, 0.0, 1.4)) * 12.5;
        float crag = sigFbm3(xz * 0.24 + vec2(3.1, -1.7)) * 4.8;
        float terrace = floor(crag * 1.6) / 1.6;
        return -4.6 + sandDune + wallMask * (wallLift + mix(crag, terrace, 0.42));
      }

      void main() {
        vUv = uv;
        float nx = position.x * 2.0;
        float wx = nx * 24.0;
        float wz = mix(6.5, -36.0, uv.y);
        float wm = 0.0, wd = 0.0;
        float h = evalCanyon(vec2(wx, wz), wm);
        float e = 0.35;
        float hx = evalCanyon(vec2(wx + e, wz), wd);
        float hz = evalCanyon(vec2(wx, wz + e), wd);
        vNormalW = safeNormalize(vec3(h - hx, e, h - hz), vec3(0.0, 1.0, 0.0));
        vWorldPos = vec3(wx, h, wz);
        vWallMask = wm;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPos, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vNormalW;
      in vec2 vUv;
      in float vWallMask;
      out vec4 fragColor;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uMotionTime;
      uniform float uSensitivity;
      uniform float uDownbeatPulse;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}
      ${GLSL_ABYSSAL_PALETTE}

      float seaSurf(vec2 p, float ph) {
        float sens = clamp(safeFloat(uSensitivity, 1.0), 0.25, 2.5);
        float w1 = sin(p.x * 0.42 + p.y * 0.29 + uMotionTime * 0.95 + ph);
        float w2 = cos(p.x * 0.68 - p.y * 0.54 - uMotionTime * 0.78 + ph * 1.12);
        float w3 = sin(p.x * 1.15 + p.y * 0.92 + uMotionTime * 1.35 + ph * 0.85) * 0.45;
        return (w1 + w2 + w3) * (0.28 + (uPunchGroove * 0.14 + uDownbeatPulse * 0.12 + uFastTransient * 0.08) * sens);
      }
      float jacobianFocus(vec2 p, float ph) {
        float e = 0.22;
        float h0 = seaSurf(p, ph);
        float hx1 = seaSurf(p + vec2(e, 0.0), ph);
        float hx0 = seaSurf(p - vec2(e, 0.0), ph);
        float hz1 = seaSurf(p + vec2(0.0, e), ph);
        float hz0 = seaSurf(p - vec2(0.0, e), ph);
        float hxz = (seaSurf(p + vec2(e, e), ph) - hx1 - hz1 + h0) / sqr(e);
        float hxx = (hx1 - 2.0 * h0 + hx0) / sqr(e);
        float hzz = (hz1 - 2.0 * h0 + hz0) / sqr(e);
        float jDet = abs((1.0 + 0.52 * hxx) * (1.0 + 0.52 * hzz) - 0.2704 * sqr(hxz));
        return clamp(0.18 / max(0.14, jDet), 0.0, 2.4);
      }

      void main() {
        vec3 abyssDeep, cobaltMid, causticCyan, bioAccent;
        abyssalPalette(uStageRig, uKeyHue, uTintColor, uTintStrength, abyssDeep, cobaltMid, causticCyan, bioAccent);
        float sens = clamp(safeFloat(uSensitivity, 1.0), 0.25, 2.5);

        vec3 N = safeNormalize(vNormalW, vec3(0.0, 1.0, 0.0));
        vec2 xz = vWorldPos.xz;
        float micro = sigFbm3(xz * 1.6);
        float dist = length(cameraPosition - vWorldPos);

        // 3-wavelength refractive Jacobian caustics (R, G, B dispersed phase offsets)
        float cR = jacobianFocus(xz, 0.0);
        float cG = jacobianFocus(xz, 0.32);
        float cB = jacobianFocus(xz, 0.68);
        vec3 causticRGB = vec3(cR * 0.42, cG * 0.88, cB * 1.24) * max(0.25, N.y) * (0.45 + uDownbeatPulse * 0.25 * sens);

        vec3 sandBase = mix(vec3(0.012, 0.036, 0.072), vec3(0.028, 0.088, 0.148), micro);
        vec3 rockBase = mix(vec3(0.008, 0.020, 0.044), cobaltMid * 0.42, micro * 0.8 + smoothstep(-2.0, 6.0, vWorldPos.y) * 0.35);
        vec3 baseCol = mix(sandBase, rockBase, vWallMask);

        vec3 L = safeNormalize(vec3(-0.18, 0.94, 0.22), vec3(0.0, 1.0, 0.0));
        float diff = 0.28 + 0.72 * max(0.0, dot(N, L));
        vec3 col = baseCol * diff + causticCyan * causticRGB * (0.36 + 0.18 * (1.0 - vWallMask));

        // Beer-Lambert pelagic absorption (red absorbs fastest -> pure cobalt depth haze)
        vec3 trans = exp(-dist * vec3(0.088, 0.042, 0.024));
        col = mix(mix(abyssDeep, cobaltMid * 0.85, 0.36), col, trans);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const canyonMesh = new THREE.Mesh(canyonGeo, canyonMat);
  canyonMesh.frustumCulled = false;
  canyonMesh.renderOrder = 1;
  scene.add(canyonMesh);

  // --- Draw 3: 8 Volumetric Caustic Sun-Shafts ---
  const shaftGeo = track(new THREE.PlaneGeometry(5.5, 24.0, 1, 8));
  const shaftMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: shared,
    vertexShader: `
      uniform float uMotionTime;
      uniform float uRangeOfMotion;
      out vec2 vUv;
      flat out int vIdx;
      void main() {
        vIdx = gl_InstanceID;
        vUv = uv;
        float sway = sin(uMotionTime * 0.28 + float(gl_InstanceID) * 1.1) * 0.65 * uRangeOfMotion * (1.0 - uv.y);
        vec4 wp = modelMatrix * instanceMatrix * vec4(position.x + sway, position.y, position.z, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      flat in int vIdx;
      out vec4 fragColor;
      uniform float uDownbeatPulse;
      uniform float uSensitivity;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uMotionTime;
      ${GLSL3_SIG_SAFETY}
      ${GLSL_ABYSSAL_PALETTE}
      void main() {
        vec3 abyssDeep, cobaltMid, causticCyan, bioAccent;
        abyssalPalette(uStageRig, uKeyHue, uTintColor, uTintStrength, abyssDeep, cobaltMid, causticCyan, bioAccent);
        float sens = clamp(safeFloat(uSensitivity, 1.0), 0.25, 2.5);
        float xProf = exp(-sqr((vUv.x - 0.5) * 3.6));
        float yProf = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.55, 0.98, vUv.y));
        float curtain = 0.65 + 0.35 * sin(vUv.x * 16.0 + uMotionTime * 0.45 + float(vIdx) * 1.7);
        vec3 col = causticCyan * xProf * yProf * curtain * (0.075 + 0.045 * uDownbeatPulse * sens);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const shaftMesh = new THREE.InstancedMesh(shaftGeo, shaftMat, 8);
  for (let i = 0; i < 8; i++) {
    const u = (i / 7) * 2 - 1;
    _vecA.set(u * 12.5, 5.2, -12.0 - (i % 3) * 5.2);
    _eulerA.set(0.12, u * 0.14, u * 0.18);
    _quatA.setFromEuler(_eulerA);
    _scaleV.set(0.85 + (i % 2) * 0.45, 1.0 + (i % 3) * 0.18, 1.0);
    _mat4.compose(_vecA, _quatA, _scaleV);
    shaftMesh.setMatrixAt(i, _mat4);
  }
  shaftMesh.instanceMatrix.needsUpdate = true;
  shaftMesh.renderOrder = 2;
  track(shaftMesh);
  scene.add(shaftMesh);

  // --- Draw 4: 24 Instanced Translucent Fresnel Abyssal Medusa Bells ---
  const medusaGeo = track(createAbyssalMedusaGeometry());
  const medusaSeed = new Float32Array(MEDUSA_COUNT * 4);
  const mRng = mulberry32(0x7a41c211);
  for (let i = 0; i < MEDUSA_COUNT; i++) {
    medusaSeed[i * 4] = mRng();
    medusaSeed[i * 4 + 1] = mRng();
    medusaSeed[i * 4 + 2] = mRng();
    medusaSeed[i * 4 + 3] = i % 12;
  }
  medusaGeo.setAttribute('aMedSeed', new THREE.InstancedBufferAttribute(medusaSeed, 4));
  const medusaMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: shared,
    vertexShader: `
      in float aPart;
      in vec2 aTentMeta;
      in vec4 aMedSeed;
      uniform float uTime;
      uniform float uBeatPhase;
      uniform float uMedusaPhase;
      uniform float uDownbeatPulse;
      uniform float uPunchGroove;
      uniform float uSensitivity;
      uniform float uPeakLift;
      uniform float uRangeOfMotion;

      out vec3 vWorldPos;
      out vec3 vNormalW;
      out float vPart;
      out vec2 vTentMeta;
      out float vChromaIdx;
      out float vPulse;

      ${GLSL3_SIG_SAFETY}

      void main() {
        float sens = clamp(safeFloat(uSensitivity, 1.0), 0.25, 2.5);
        float lift = clamp(safeFloat(uPeakLift, 1.0), 0.0, 2.0);
        float rom = clamp(safeFloat(uRangeOfMotion, 1.0), 0.2, 2.0);
        float phase = uMedusaPhase + aMedSeed.x * 6.2831853;
        float jetPulse = sin(phase) * (0.20 + uDownbeatPulse * 0.14 * sens) * rom;
        vec3 lp = position;
        if (aPart < 0.5) {
          float rim = 1.0 - smoothstep(-0.05, 0.45, lp.y);
          lp.xz *= max(0.38, 1.0 - rim * jetPulse * 0.65);
          lp.y += rim * jetPulse * 0.18;
        } else {
          float hang = clamp(-lp.y / 1.9, 0.0, 1.0);
          lp.x += sin(phase - hang * 3.8 + aTentMeta.x * 6.28) * hang * 0.24 * rom;
          lp.z += cos(phase - hang * 3.4 + aTentMeta.x * 6.28) * hang * 0.18 * rom;
        }
        // Lateral drift range & upward propulsion peak lift driven directly by live macros
        float liftBias = (lift - 1.0) * 1.15 + (uDownbeatPulse * 0.85 + uPunchGroove * 0.45) * sens * lift * 0.95;
        lp.x += cos(phase * 0.42 + aMedSeed.y * 6.2831853) * 0.42 * rom;
        lp.y += sin(phase - 0.8) * 0.35 * rom + liftBias;

        vec4 wp = modelMatrix * instanceMatrix * vec4(lp, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = safeNormalize(mat3(modelMatrix) * (mat3(instanceMatrix) * normal), vec3(0.0, 1.0, 0.0));
        vPart = aPart;
        vTentMeta = aTentMeta;
        vChromaIdx = aMedSeed.w;
        vPulse = 0.5 + 0.5 * sin(phase);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vNormalW;
      in float vPart;
      in vec2 vTentMeta;
      in float vChromaIdx;
      in float vPulse;
      out vec4 fragColor;

      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uSensitivity;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_CHROMA}
      ${GLSL_ABYSSAL_PALETTE}

      void main() {
        vec3 abyssDeep, cobaltMid, causticCyan, bioAccent;
        abyssalPalette(uStageRig, uKeyHue, uTintColor, uTintStrength, abyssDeep, cobaltMid, causticCyan, bioAccent);
        float sens = clamp(safeFloat(uSensitivity, 1.0), 0.25, 2.5);
        vec3 N = safeNormalize(vNormalW, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = 0.08 + 0.92 * safePow(1.0 - ndv, 3.2);
        float ch = sampleChroma(int(clamp(vChromaIdx + 0.5, 0.0, 11.0)));

        vec3 tint = mix(bioAccent, hsvToRgb(fract(vChromaIdx / 12.0 + uKeyHue * 0.25 + 0.45), 0.72, 1.15), 0.45);
        float excite = 0.32 + (ch * 0.65 + uDownbeatPulse * 0.48) * sens + vPulse * 0.28;
        if (vPart < 0.5) {
          vec3 col = mix(causticCyan, tint, 0.55) * (fresnel * 0.92 + 0.14) * excite;
          fragColor = vec4(clampHdr(col), clamp(fresnel * 0.68, 0.08, 0.85));
        } else {
          float fade = smoothstep(0.0, 0.95, vTentMeta.y);
          vec3 col = tint * fade * (0.28 + 0.38 * excite);
          fragColor = vec4(clampHdr(col), clamp(fade * 0.45, 0.04, 0.62));
        }
      }
    `,
  }));
  const medusaMesh = new THREE.InstancedMesh(medusaGeo, medusaMat, MEDUSA_COUNT);
  for (let i = 0; i < MEDUSA_COUNT; i++) {
    const u = (i / (MEDUSA_COUNT - 1)) * 2 - 1;
    const x = u * 11.5 + (mRng() - 0.5) * 3.0;
    const y = -0.6 + mRng() * 5.8;
    const z = -6.0 - mRng() * 19.0;
    const s = 0.45 + mRng() * 0.75;
    _vecA.set(x, y, z);
    _eulerA.set((mRng() - 0.5) * 0.26, mRng() * TAU, (mRng() - 0.5) * 0.26);
    _quatA.setFromEuler(_eulerA);
    _scaleV.set(s, s, s);
    _mat4.compose(_vecA, _quatA, _scaleV);
    medusaMesh.setMatrixAt(i, _mat4);
  }
  medusaMesh.instanceMatrix.needsUpdate = true;
  medusaMesh.renderOrder = 3;
  track(medusaMesh);
  scene.add(medusaMesh);

  // --- Draw 5: 262,144 (512x512 Ping-Pong FBO) / 16,384 (128x128 soft) Bioluminescent Plankton ---
  const pPos = new Float32Array(PLANKTON_COUNT * 3);
  const pUv = new Float32Array(PLANKTON_COUNT * 2);
  const pSeed = new Float32Array(PLANKTON_COUNT * 2);
  const pRng = mulberry32(0x31b98e12);
  for (let y = 0; y < SIM_H; y++) {
    for (let x = 0; x < SIM_W; x++) {
      const idx = y * SIM_W + x;
      pUv[idx * 2] = x;
      pUv[idx * 2 + 1] = y;
      pPos[idx * 3] = (pRng() - 0.5) * 32.0;
      pPos[idx * 3 + 1] = -3.8 + pRng() * 12.5;
      pPos[idx * 3 + 2] = -28.0 + pRng() * 34.0;
      pSeed[idx * 2] = idx % 12;
      pSeed[idx * 2 + 1] = pRng();
    }
  }
  const planktonGeo = track(new THREE.BufferGeometry());
  planktonGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  planktonGeo.setAttribute('aFboTc', new THREE.BufferAttribute(pUv, 2));
  planktonGeo.setAttribute('aPlankSeed', new THREE.BufferAttribute(pSeed, 2));
  const planktonUniforms = {
    ...shared,
    uPosTex: { value: posRT ? posRT.read.texture : fallbackZeroTex },
    uVelTex: { value: velRT ? velRT.read.texture : fallbackZeroTex },
    uHasFbo: { value: useFloatFbo ? 1.0 : 0.0 },
  };
  const planktonMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: planktonUniforms,
    vertexShader: `
      in vec2 aFboTc;
      in vec2 aPlankSeed;
      uniform sampler2D uPosTex;
      uniform sampler2D uVelTex;
      uniform float uHasFbo;
      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uSensitivity;
      uniform float uPeakLift;
      uniform float uRangeOfMotion;
      uniform float uMotionTime;
      uniform float uKeyHue;
      uniform float uTime;
      uniform float uPixelRatio;

      out vec3 vColor;
      out float vAlpha;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_CHROMA}
      ${GLSL3_SIG_CURL}

      void main() {
        float sens = clamp(safeFloat(uSensitivity, 1.0), 0.25, 2.5);
        float lift = clamp(safeFloat(uPeakLift, 1.0), 0.0, 2.0);
        float rom = clamp(safeFloat(uRangeOfMotion, 1.0), 0.2, 2.0);
        vec3 wp;
        float speedNorm = 0.25;
        if (uHasFbo > 0.5) {
          ivec2 tc = ivec2(aFboTc);
          wp = safeVec3(texelFetch(uPosTex, tc, 0).xyz);
          speedNorm = clamp(texelFetch(uVelTex, tc, 0).w, 0.0, 1.0);
        } else {
          vec3 drift = sigCurl3D(position * 0.55, uMotionTime * 0.35) * 1.45 * rom;
          wp = position + drift;
          wp.y = mod(wp.y + 4.0 + uMotionTime * 0.18 + uDownbeatPulse * sens * lift * 1.35, 12.8) - 4.0;
        }
        int cIdx = clamp(int(aPlankSeed.x + 0.5), 0, 11);
        float ch = sampleChroma(cIdx);
        vec3 col = hsvToRgb(fract(0.52 + (float(cIdx) / 12.0) * 0.24 + uKeyHue * 0.18), 0.72, 1.15);
        float twinkle = 0.45 + 0.55 * sin(uMotionTime * 2.4 + aPlankSeed.y * 42.0);

        vec4 mv = modelViewMatrix * vec4(wp, 1.0);
        float dist = max(2.2, -mv.z);
        gl_PointSize = clamp((4.8 + aPlankSeed.y * 7.0 + speedNorm * 4.0) * uPixelRatio / dist, 0.75, 2.4);
        vColor = col;
        vAlpha = twinkle * (0.20 + (ch * 0.58 + uDownbeatPulse * 0.26) * sens);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vColor;
      in float vAlpha;
      uniform float uIsSoft;
      out vec4 fragColor;
      ${GLSL3_SIG_SAFETY}
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float core = exp(-(sqr(c.x) + sqr(c.y)) * 22.0);
        float gain = uIsSoft > 0.5 ? 0.52 : 0.12;
        fragColor = vec4(clampHdr(vColor * core * vAlpha * gain), 1.0);
      }
    `,
  }));
  const planktonPoints = new THREE.Points(planktonGeo, planktonMat);
  planktonPoints.frustumCulled = false;
  planktonPoints.renderOrder = 4;
  scene.add(planktonPoints);

  return {
    id: 'wyland-abyssal-caustics',
    tier: SCALE_TIERS.TIER_2_ATMOSPHERIC,
    scaleTier: SCALE_TIERS.TIER_2_ATMOSPHERIC,
    fov: 44,
    vFovDeg: 44,
    exposure: 0.96,
    chromatic: 0.0008,
    vignette: 0.22,
    grain: 0.008,
    anamorphic: 0.08,
    anamorphicTint: 0x38bdf8,
    bloom: { strength: 0.24, radius: 0.28, threshold: 1.38 },
    initialTime: 2.0,
    cameraConfig: { baseDist: 14.5, heroHalfWidth: 13.0, margin: 1.08, minFactor: 0.85, maxFactor: 1.48 },
    getFluidDebugTexture: () => (posRT ? posRT.read.texture : null),
    getSceneMetrics: () => ({
      heroType: 'wyland-abyssal-caustics',
      drawCalls: 5,
      canyonSegmentsX: CANYON_SEG_X,
      canyonSegmentsZ: CANYON_SEG_Z,
      simWidth: SIM_W,
      simHeight: SIM_H,
      simParticleCapacity: PLANKTON_COUNT,
      planktonCount: PLANKTON_COUNT,
      medusaCount: MEDUSA_COUNT,
      usesPingPongFbo: true,
      fboActive: Boolean(posRT),
      sensitivity: macroSensitivity,
      peakLift: macroPeakLift,
      rangeOfMotion: macroRangeOfMotion,
      pulseSpeed: macroPulseSpeed,
      usesRaymarching: false,
      stationaryCamera: true,
      cornerCrtProp: false,
    }),
    warmup(r, steps = 24) {
      if (!useFloatFbo || !r) return;
      const n = Math.min(36, Math.max(4, Number(steps) || 24));
      for (let i = 0; i < n; i++) stepFbo(r, 1 / 60);
      planktonUniforms.uPosTex.value = posRT.read.texture;
      planktonUniforms.uVelTex.value = velRT.read.texture;
    },
    preRender(r) {
      if (!useFloatFbo || !r) return;
      stepFbo(r, 1 / 60);
      planktonUniforms.uPosTex.value = posRT.read.texture;
      planktonUniforms.uVelTex.value = velRT.read.texture;
    },
    update(opts = {}) {
      const s = dsp.update(opts.ballistics, opts.audioData, opts.dt);
      const tintStr = resolveTint(opts);
      const safeDt = clamp(Number.isFinite(opts.dt) ? opts.dt : 1 / 60, 0.001, 0.05);
      const mv = opts?.macros || getMacroValues('cin3d-wyland-abyssal-caustics');
      macroSensitivity = clamp(Number.isFinite(mv.sensitivity) ? mv.sensitivity : 1.0, 0.25, 2.5);
      macroPeakLift = clamp(Number.isFinite(mv.peakLift) ? mv.peakLift : 1.0, 0.0, 2.0);
      macroRangeOfMotion = clamp(Number.isFinite(mv.rangeOfMotion) ? mv.rangeOfMotion : 1.0, 0.2, 2.0);
      macroPulseSpeed = clamp(Number.isFinite(mv.pulseSpeed) ? mv.pulseSpeed : 1.0, 0.25, 2.5);
      motionTime += safeDt * macroPulseSpeed;
      medusaPhase += safeDt * macroPulseSpeed * (2.6 + s.punchGroove * 1.15 * macroSensitivity);

      shared.uSensitivity.value = macroSensitivity;
      shared.uPeakLift.value = macroPeakLift;
      shared.uRangeOfMotion.value = macroRangeOfMotion;
      shared.uPulseSpeed.value = macroPulseSpeed;
      shared.uMotionTime.value = motionTime;
      shared.uMedusaPhase.value = medusaPhase;

      syncSharedSignatureUniforms(shared, s, opts.stageRig ?? 0, _tintColor, tintStr, opts.pixelRatio ?? 1);
      planktonUniforms.uTime.value = s.time;
      planktonUniforms.uMotionTime.value = motionTime;
      planktonUniforms.uSensitivity.value = macroSensitivity;
      planktonUniforms.uPeakLift.value = macroPeakLift;
      planktonUniforms.uRangeOfMotion.value = macroRangeOfMotion;
      planktonUniforms.uDownbeatPulse.value = s.downbeatPulse;
      planktonUniforms.uKeyHue.value = s.keyHue;
      planktonUniforms.uPixelRatio.value = shared.uPixelRatio.value;
      planktonUniforms.uIsSoft.value = shared.uIsSoft.value;
      planktonUniforms.uStageRig.value = shared.uStageRig.value;
      planktonUniforms.uTintColor.value.copy(_tintColor);
      planktonUniforms.uTintStrength.value = tintStr;

      if (opts.camera) {
        const framing = computeSignatureCameraFraming(opts.aspect ?? 16 / 9, {
          heroHalfWidth: 12.2,
          heroHalfHeight: 5.0,
          vFovDeg: 44,
          margin: 1.08,
          minDist: 11.2,
          maxDist: 20.5,
        });
        // Stationary Studio Camera Lock (strictly a function of aspect only)
        opts.camera.position.set(0.0, 1.85, framing.distance - 2.0);
        _lookTarget.set(0.0, 0.35, -14.0);
        opts.camera.lookAt(_lookTarget);
      }
      return { anamorphic: 0.06 + (s.downbeatPulse * 0.08 + s.fastTransient * 0.05) * macroSensitivity };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// PURE-JS EVALUATOR 3: KUROKAWA UNFOLD NEBULA
// ============================================================================
/**
 * Deterministic pure-JS twin of the Kurokawa `unfold` astrophysical molecular
 * cloud accretion ring, polar shockwave shell, and Planck blackbody mapping.
 */
export function evaluateKurokawaAccretionShock({
  radius = 4.0,
  polarAngle = 0.6,
  time = 0,
  downbeat = 0,
  transient = 0,
  bandEnergy = 0.4,
} = {}) {
  const r = Math.max(0.05, Number.isFinite(radius) ? radius : 4.0);
  const theta = clamp(Number.isFinite(polarAngle) ? polarAngle : 0.6, -PI, PI);
  const pt = Number.isFinite(time) ? time : 0;
  const db = clamp01(downbeat);
  const tr = clamp01(transient);
  const be = clamp01(bandEnergy);

  const shockRadius = ((pt * 2.2) % 10.5) + 1.5;
  const shockShell = Math.exp(-((r - shockRadius) * (r - shockRadius)) / (1.8 + db * 1.4 + tr * 0.9)) * (0.35 + db * 0.65 + tr * 0.45);
  const accretionDensity = clamp(Math.exp(-((r - 4.2) * (r - 4.2)) / 6.5) * (0.45 + 0.55 * be) * (0.55 + 0.45 * Math.cos(theta * 2.0)), 0.0, 1.0);
  const kelvin = clamp(14500.0 - r * 920.0 + tr * 1800.0 + db * 950.0, 2400.0, 15500.0);
  const bb = blackbodyLinearJS(kelvin);
  return {
    accretionDensity,
    shockShell: Number.isFinite(shockShell) ? shockShell : 0,
    kelvin,
    colorR: clamp(bb.r * (0.35 + accretionDensity * 0.65), 0.0, 2.0),
    colorG: clamp(bb.g * (0.35 + accretionDensity * 0.65), 0.0, 2.0),
    colorB: clamp(bb.b * (0.35 + accretionDensity * 0.65), 0.0, 2.0),
  };
}

// ============================================================================
// SCENE 3: KUROKAWA UNFOLD NEBULA (`cin3d-kurokawa-unfold-nebula`) — 5 Draws
// ============================================================================
export function buildKurokawaUnfoldNebulaScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);

  const MAN_SEG_X = isSoft ? 128 : 256;
  const MAN_SEG_Z = isSoft ? 64 : 128;
  const STAR_COUNT = isSoft ? 32768 : 196608;
  const RING_COUNT = 14;

  scene.background = new THREE.Color(0x030306);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createSignatureDspPack());
  const shared = createSharedSignatureUniforms(dsp, isSoft);
  shared.uFilamentDensity = { value: 1.0 };
  shared.uAccretionShockGain = { value: 1.0 };
  shared.uStarfieldIncandescence = { value: 1.0 };
  let macroFilament = 1.0;
  let macroShock = 1.0;
  let macroStar = 1.0;

  // --- Draw 1: Austere Astrophysical Deep-Field Void ---
  const voidGeo = track(new THREE.PlaneGeometry(144, 78));
  const voidMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthWrite: false,
    uniforms: shared,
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
      uniform float uDownbeatPulse;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}
      ${GLSL3_BLACKBODY}
      void main() {
        vec3 base = vec3(0.004, 0.005, 0.010);
        float dust = sigFbm3(vWorldPos.xy * 0.075 + vec2(1.4, -0.8));
        float rift = exp(-sqr(vWorldPos.y / 14.0)) * exp(-sqr(vWorldPos.x / 52.0));
        vec3 coolTint = uStageRig > 1.5 ? vec3(0.025, 0.045, 0.085) : vec3(0.045, 0.024, 0.018);
        vec3 col = base + coolTint * dust * rift * (0.65 + uDownbeatPulse * 0.25);

        // Pinpoint distant starfield (zero loops)
        vec2 sc = floor(vWorldPos.xy * 1.45);
        vec2 sf = fract(vWorldPos.xy * 1.45) - 0.5;
        float sh = sigHash21(sc);
        float sDist = length(sf - (vec2(sigHash21(sc + 3.1), sigHash21(sc + 7.7)) - 0.5) * 0.65);
        float star = step(0.955, sh) * (1.0 - smoothstep(0.015, 0.11, sDist));
        col += blackbodyLinear(mix(3600.0, 12800.0, sigHash21(sc + 12.4))) * star * 0.42;

        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const voidMesh = new THREE.Mesh(voidGeo, voidMat);
  voidMesh.position.set(0, 0, -34.0);
  voidMesh.renderOrder = 0;
  scene.add(voidMesh);

  // --- Draw 2: Sculptural Molecular-Cloud Density Manifold (256x128 / 128x64 soft) ---
  const manGeo = track(new THREE.PlaneGeometry(1, 1, MAN_SEG_X, MAN_SEG_Z));
  const manMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: shared,
    vertexShader: `
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uDownbeatPulse;
      uniform float uFastTransient;

      out vec3 vWorldPos;
      out vec2 vUv;
      out float vDensity;
      out float vRadius;
      out float vSpec;

      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}

      void main() {
        vUv = uv;
        float u = uv.x * 2.0 - 1.0;
        float v = uv.y * 2.0 - 1.0;
        vec3 sp = texture(uAudioSpectrumTex, vec2(clamp(abs(u), 0.0, 1.0), 0.5)).rgb;
        vSpec = sp.r;

        float r = length(vec2(u * 1.15, v * 0.95));
        float angle = atan(v, u);
        float fil = sigFbm3(vec2(u * 2.8 + uTime * 0.05, v * 2.8 - uTime * 0.04));
        float twist = angle + r * 1.65 + uTime * 0.08;
        float arm = 0.5 + 0.5 * sin(twist * 3.0 + fil * 2.8);

        float x = u * 16.5;
        float z = v * 9.5 + (fil - 0.5) * 3.2;
        float saddle = (sin(u * 2.4 + v * 1.3) * 1.35 + (arm - 0.5) * (1.8 + sp.r * 1.15)) * exp(-sqr(r * 0.85));
        float shockRipple = sin(r * 9.5 - uTime * 3.6) * (uDownbeatPulse * 0.55 + sp.b * 0.38);
        float y = saddle + shockRipple + (uPunchGroove * 0.35 * cos(u * 3.0));

        vDensity = clamp(exp(-sqr((r - 0.55) / 0.48)) * (0.35 + 0.65 * arm * fil) + sp.r * 0.25, 0.0, 1.0);
        vRadius = r;
        vec4 wp = modelMatrix * vec4(x, y, z - 6.0, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec2 vUv;
      in float vDensity;
      in float vRadius;
      in float vSpec;
      out vec4 fragColor;

      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;
      uniform float uFilamentDensity;

      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}
      ${GLSL3_SIG_CHROMA}
      ${GLSL3_BLACKBODY}

      void main() {
        float ch = sampleChroma(int(clamp(vUv.x * 11.0, 0.0, 11.0)));
        float filDens = clamp(safeFloat(uFilamentDensity, 1.0), 0.4, 2.0);
        // Evaluate density & radius per fragment so contour lines stay C2-smooth at 5K 1:1 zoom
        float fu = vUv.x * 2.0 - 1.0;
        float fv = vUv.y * 2.0 - 1.0;
        float fr = length(vec2(fu * 1.15, fv * 0.95));
        float fAngle = atan(fv, fu);
        float fFil = sigFbm3(vec2(fu * 2.8 + uTime * 0.05, fv * 2.8 - uTime * 0.04));
        float fArm = 0.5 + 0.5 * sin((fAngle + fr * 1.65 + uTime * 0.08) * 3.0 + fFil * 2.8);
        float fragDensity = clamp(exp(-sqr((fr - 0.55) / 0.48)) * (0.35 + 0.65 * fArm * fFil) + vSpec * 0.25, 0.0, 1.0);

        // Crisp Kurokawa sculptural contour striations (pre-fold AA)
        float contour = fragDensity * (18.0 * (0.65 + 0.35 * filDens)) + fr * 4.5 - uTime * 0.14;
        float fw = max(1e-4, length(vec2(dFdx(contour), dFdy(contour))));
        float line = (1.0 - smoothstep(0.05, 0.05 + fw * 1.4, abs(fract(contour) - 0.5))) * (1.0 - smoothstep(0.32, 0.78, fw));

        // Physical blackbody mapping: cool ochre-crimson outer dust -> ionized steel-blue core
        float kelvin = mix(12800.0, 2600.0, clamp(fr * 0.92, 0.0, 1.0));
        vec3 bb = blackbodyLinear(kelvin);
        if (uStageRig > 1.5 && uStageRig < 2.5) bb = rotateHue(bb, 0.45, 0.55);
        else if (uStageRig > 2.5) bb = rotateHue(bb, 0.72, 0.45);
        bb = rotateHue(bb, uKeyHue * 0.25, 0.24);

        // Edge & core anti-whiteout attenuation so protostellar center stays crisp obsidian-rimmed
        float outerMask = 1.0 - smoothstep(0.76, 1.08, fr);
        float innerHollow = smoothstep(0.08, 0.34, fr);
        float dustBody = fragDensity * outerMask * innerHollow * (0.14 + 0.10 * vSpec + 0.08 * ch) * (0.55 + 0.45 * filDens);
        float ridgeGlow = line * outerMask * innerHollow * (0.28 + 0.24 * uDownbeatPulse + 0.22 * uFastTransient + 0.18 * vSpec) * filDens;
        vec3 col = bb * (dustBody + ridgeGlow);
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), clamp(dustBody + ridgeGlow, 0.0, 0.85));
      }
    `,
  }));
  const manMesh = new THREE.Mesh(manGeo, manMat);
  manMesh.rotation.x = 0.42;
  manMesh.frustumCulled = false;
  manMesh.renderOrder = 1;
  scene.add(manMesh);

  // --- Draw 3: 14 Concentric Protostellar Core Accretion Rings ---
  const ringGeo = track(new THREE.TorusGeometry(1.0, 0.016, 10, 256));
  ringGeo.rotateX(PI * 0.5);
  const ringMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: shared,
    vertexShader: `
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uDownbeatPulse;
      flat out int vRingIdx;
      out float vAngle;
      out float vBand;
      void main() {
        vRingIdx = gl_InstanceID;
        float rn = float(gl_InstanceID) / 13.0;
        vec3 sp = texture(uAudioSpectrumTex, vec2(clamp(rn, 0.0, 1.0), 0.5)).rgb;
        vBand = sp.r + sp.b * 0.8;
        vAngle = atan(position.z, position.x);
        float expand = 1.0 + uDownbeatPulse * 0.05 * (1.0 - rn);
        vec3 lp = position * vec3(expand, 1.0 + sp.b * 2.5, expand);
        vec4 wp = modelMatrix * instanceMatrix * vec4(lp, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      flat in int vRingIdx;
      in float vAngle;
      in float vBand;
      out vec4 fragColor;
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;
      uniform float uAccretionShockGain;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_BLACKBODY}
      void main() {
        float rn = float(vRingIdx) / 13.0;
        float shockGain = clamp(safeFloat(uAccretionShockGain, 1.0), 0.3, 2.0);
        float kepler = 0.55 + 0.45 * sin(vAngle * (2.0 + float(vRingIdx % 3)) - uTime * (1.4 - rn * 0.9));
        vec3 bb = blackbodyLinear(mix(14200.0, 3200.0, rn));
        if (uStageRig > 1.5) bb = rotateHue(bb, 0.52, 0.35);
        bb = rotateHue(bb, uKeyHue * 0.25, 0.20);
        float gain = (0.14 + 0.26 * vBand + 0.16 * uDownbeatPulse) * kepler * (0.45 + 0.55 * (1.0 - rn)) * shockGain;
        vec3 col = applyLuminanceTint(bb * gain, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), clamp(gain, 0.0, 0.72));
      }
    `,
  }));
  const ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, RING_COUNT);
  for (let i = 0; i < RING_COUNT; i++) {
    const rn = i / (RING_COUNT - 1);
    const rad = 1.65 + rn * 8.4;
    _vecA.set(0, 0, -6.0);
    _eulerA.set(0.42 + (i % 2 === 0 ? 0.04 : -0.03), 0, (i % 3 - 1) * 0.06);
    _quatA.setFromEuler(_eulerA);
    _scaleV.set(rad, 1.0, rad);
    _mat4.compose(_vecA, _quatA, _scaleV);
    ringMesh.setMatrixAt(i, _mat4);
  }
  ringMesh.instanceMatrix.needsUpdate = true;
  ringMesh.renderOrder = 2;
  track(ringMesh);
  scene.add(ringMesh);

  // --- Draw 4: Bipolar Protostellar Shockwave Shell ---
  const shockPts = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const y = (t - 0.5) * 14.0;
    const r = 0.75 + Math.pow(Math.abs(t - 0.5) * 2.0, 1.35) * 5.2;
    shockPts.push(new THREE.Vector2(r, y));
  }
  const shockGeo = track(new THREE.LatheGeometry(shockPts, 64));
  const shockMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: shared,
    vertexShader: `
      out vec3 vWorldPos;
      out vec3 vNormalW;
      out float vH;
      void main() {
        vH = position.y / 7.0;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vNormalW;
      in float vH;
      out vec4 fragColor;
      uniform float uDownbeatPulse;
      uniform float uFastTransient;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;
      uniform float uAccretionShockGain;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_BLACKBODY}
      void main() {
        vec3 N = safeNormalize(vNormalW, vec3(1.0, 0.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float shockGain = clamp(safeFloat(uAccretionShockGain, 1.0), 0.3, 2.0);
        float fresnel = safePow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 3.4);
        float polarPulse = fract(abs(vH) * 2.5 - uTime * 0.45);
        float ring = exp(-sqr((polarPulse - 0.5) * 8.0));
        float fade = smoothstep(0.06, 0.35, abs(vH)) * (1.0 - smoothstep(0.75, 1.0, abs(vH)));
        vec3 col = blackbodyLinear(mix(13200.0, 4800.0, abs(vH)));
        if (uStageRig > 1.5) col = rotateHue(col, 0.45, 0.35);
        col = rotateHue(col, uKeyHue * 0.25, 0.22);
        float gain = fresnel * fade * (0.08 + ring * (0.28 + uDownbeatPulse * 0.42 + uFastTransient * 0.32)) * shockGain;
        col = applyLuminanceTint(col * gain, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), clamp(gain, 0.0, 0.65));
      }
    `,
  }));
  const shockMesh = new THREE.Mesh(shockGeo, shockMat);
  shockMesh.position.set(0, 0, -6.0);
  shockMesh.rotation.set(0.42, 0.0, -0.18);
  shockMesh.renderOrder = 3;
  scene.add(shockMesh);

  // --- Draw 5: 196,608 (32,768 soft) Blackbody Stellar & Dust Particles (0% Whiteout) ---
  const stPos = new Float32Array(STAR_COUNT * 3);
  const stSeed = new Float32Array(STAR_COUNT * 4);
  const stRng = mulberry32(0x9f22b407);
  for (let i = 0; i < STAR_COUNT; i++) {
    const r = 1.1 + Math.pow(stRng(), 0.72) * 14.5;
    const arm = (i % 3) * (TAU / 3);
    const theta = arm + r * 0.55 + (stRng() - 0.5) * (0.85 + r * 0.08);
    const ySpread = (stRng() - 0.5) * (0.9 + Math.exp(-r * 0.14) * 3.8);
    stPos[i * 3] = Math.cos(theta) * r;
    stPos[i * 3 + 1] = ySpread;
    stPos[i * 3 + 2] = Math.sin(theta) * r;
    stSeed[i * 4] = r / 15.6;         // normalized radius -> band bin
    stSeed[i * 4 + 1] = stRng();       // twinkle & kelvin jitter
    stSeed[i * 4 + 2] = i % 12;        // chroma pitch class
    stSeed[i * 4 + 3] = Math.pow(stRng(), 2.2); // size weight
  }
  const starGeo = track(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(stPos, 3));
  starGeo.setAttribute('aStarSeed', new THREE.BufferAttribute(stSeed, 4));
  const starMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: shared,
    vertexShader: `
      in vec4 aStarSeed;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uChroma[12];
      uniform float uTime;
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform float uPixelRatio;

      out vec3 vColor;
      out float vAlpha;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_CHROMA}
      ${GLSL3_BLACKBODY}

      void main() {
        float rn = aStarSeed.x;
        float speed = 0.06 / max(0.24, sqrt(rn + 0.12));
        float ang = uTime * speed;
        float cs = cos(ang);
        float sn = sin(ang);
        vec3 p = vec3(
          position.x * cs - position.z * sn,
          position.y,
          position.x * sn + position.z * cs
        );
        // Tilt to match accretion midplane
        float ct = cos(0.42);
        float st = sin(0.42);
        vec3 tilted = vec3(p.x, p.y * ct - p.z * st, p.y * st + p.z * ct - 6.0);

        vec3 sp = texture(uAudioSpectrumTex, vec2(clamp(rn, 0.0, 1.0), 0.5)).rgb;
        float ch = sampleChroma(int(clamp(aStarSeed.z + 0.5, 0.0, 11.0)));

        float kelvin = mix(14500.0, 2500.0, clamp(rn + (aStarSeed.y - 0.5) * 0.25, 0.0, 1.0));
        vec3 bb = blackbodyLinear(kelvin);
        if (uStageRig > 1.5 && uStageRig < 2.5) bb = rotateHue(bb, 0.45, 0.45);
        bb = rotateHue(bb, uKeyHue * 0.25, 0.22);

        float twinkle = 0.5 + 0.5 * sin(uTime * 2.8 + aStarSeed.y * 62.0);
        vec4 mv = modelViewMatrix * vec4(tilted, 1.0);
        float dist = max(3.0, -mv.z);
        gl_PointSize = clamp((3.4 + aStarSeed.w * 11.0 + sp.b * 3.5) * uPixelRatio / dist, 0.72, 2.35);

        vColor = bb;
        vAlpha = twinkle * (0.26 + sp.r * 0.32 + sp.b * 0.38 + ch * 0.28 + uDownbeatPulse * 0.16);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vColor;
      in float vAlpha;
      uniform float uIsSoft;
      uniform float uStarfieldIncandescence;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      out vec4 fragColor;
      ${GLSL3_SIG_SAFETY}
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float core = exp(-(sqr(c.x) + sqr(c.y)) * 24.0);
        // Tight anti-whiteout per-particle gain so 196K stars never clip core to white
        float starInc = clamp(safeFloat(uStarfieldIncandescence, 1.0), 0.3, 2.0);
        float gain = (uIsSoft > 0.5 ? 0.26 : 0.082) * starInc;
        vec3 col = applyLuminanceTint(vColor * core * vAlpha * gain, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const starPoints = new THREE.Points(starGeo, starMat);
  starPoints.frustumCulled = false;
  starPoints.renderOrder = 4;
  scene.add(starPoints);

  return {
    id: 'kurokawa-unfold-nebula',
    tier: SCALE_TIERS.TIER_2_ATMOSPHERIC,
    scaleTier: SCALE_TIERS.TIER_2_ATMOSPHERIC,
    fov: 42,
    vFovDeg: 42,
    exposure: 0.88,
    chromatic: 0.0008,
    vignette: 0.26,
    grain: 0.009,
    anamorphic: 0.10,
    anamorphicTint: 0x93c5fd,
    bloom: { strength: 0.20, radius: 0.24, threshold: 1.48 },
    initialTime: 2.2,
    cameraConfig: { baseDist: 17.5, heroHalfWidth: 13.5, margin: 1.08, minFactor: 0.85, maxFactor: 1.48 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'kurokawa-unfold-nebula',
      drawCalls: 5,
      manifoldSegmentsX: MAN_SEG_X,
      manifoldSegmentsZ: MAN_SEG_Z,
      starCount: STAR_COUNT,
      ringCount: RING_COUNT,
      filamentDensity: macroFilament,
      accretionShockGain: macroShock,
      starfieldIncandescence: macroStar,
      usesRaymarching: false,
      usesPreFoldAA: true,
      stationaryCamera: true,
      cornerCrtProp: false,
    }),
    warmup() {},
    preRender() {},
    update(opts = {}) {
      const s = dsp.update(opts.ballistics, opts.audioData, opts.dt);
      const tintStr = resolveTint(opts);
      const mv = opts?.macros || getMacroValues('cin3d-kurokawa-unfold-nebula');
      macroFilament = clamp(Number.isFinite(mv.filamentDensity) ? mv.filamentDensity : 1.0, 0.4, 2.0);
      macroShock = clamp(Number.isFinite(mv.accretionShockGain) ? mv.accretionShockGain : 1.0, 0.3, 2.0);
      macroStar = clamp(Number.isFinite(mv.starfieldIncandescence) ? mv.starfieldIncandescence : 1.0, 0.3, 2.0);
      shared.uFilamentDensity.value = macroFilament;
      shared.uAccretionShockGain.value = macroShock;
      shared.uStarfieldIncandescence.value = macroStar;
      syncSharedSignatureUniforms(shared, s, opts.stageRig ?? 0, _tintColor, tintStr, opts.pixelRatio ?? 1);

      if (opts.camera) {
        const framing = computeSignatureCameraFraming(opts.aspect ?? 16 / 9, {
          heroHalfWidth: 13.0,
          heroHalfHeight: 5.8,
          vFovDeg: 42,
          margin: 1.10,
          minDist: 16.0,
          maxDist: 28.0,
        });
        // Stationary Studio Camera Lock (strictly a function of aspect only)
        opts.camera.position.set(0.0, 2.4, framing.distance - 2.0);
        _lookTarget.set(0.0, 0.0, -6.0);
        opts.camera.lookAt(_lookTarget);
      }
      return { anamorphic: 0.08 + s.downbeatPulse * 0.10 + s.fastTransient * 0.06 };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// PURE-JS EVALUATOR 4: BIOPHONY SPECTRAL TAPESTRY
// ============================================================================
/**
 * Deterministic pure-JS acoustic ecology classifier matching Bernie Krause's
 * three biophony niches (geophony, amphibian-insect, avian-canopy).
 */
export function evaluateBiophonyNicheStratum({
  binIdx = 0,
  amplitude = 0.4,
  transient = 0,
  chromaVal = 0.3,
} = {}) {
  const b = clamp(Math.floor(Number.isFinite(binIdx) ? binIdx : 0), 0, 63);
  const amp = clamp01(amplitude);
  const tr = clamp01(transient);
  const ch = clamp01(chromaVal);
  const bandNorm = b / 63.0;

  let stratum = 'geophony';
  let stratumIndex = 0;
  let elevationY = -1.6 + (b / 15.0) * 1.45;
  let tintR = 0.14;
  let tintG = 0.42;
  let tintB = 0.78;

  if (b >= 42) {
    stratum = 'avian-canopy';
    stratumIndex = 2;
    elevationY = 2.4 + ((b - 42) / 21.0) * 2.1;
    tintR = 0.62;
    tintG = 0.92;
    tintB = 1.05;
  } else if (b >= 16) {
    stratum = 'amphibian-insect';
    stratumIndex = 1;
    elevationY = 0.18 + ((b - 16) / 25.0) * 1.95;
    tintR = 0.92;
    tintG = 0.68;
    tintB = 0.24;
  }

  const energy = clamp(amp * 0.72 + tr * 0.48 + ch * 0.22, 0.0, 1.5);
  return {
    stratum,
    stratumIndex,
    bandNorm,
    elevationY: Number.isFinite(elevationY) ? elevationY : 0,
    energy: Number.isFinite(energy) ? energy : 0,
    tintR,
    tintG,
    tintB,
  };
}

// ============================================================================
// SCENE 4: BIOPHONY SPECTRAL TAPESTRY (`cin3d-biophony-spectral-tapestry`) — 5 Draws
// ============================================================================
export function buildBiophonySpectralTapestryScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  const HIST_COLS = 64;
  const HIST_ROWS = isSoft ? 128 : 256;
  const TAP_W = isSoft ? 128 : 256;
  const TAP_H = isSoft ? 128 : 256;
  const TAP_COUNT = TAP_W * TAP_H; // 65,536 full / 16,384 soft
  const FLOOR_Y = -2.4;

  scene.background = new THREE.Color(0x03050a);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createSignatureDspPack());
  const shared = createSharedSignatureUniforms(dsp, isSoft);
  shared.uCanopyStrataLift = { value: 1.0 };
  shared.uRibbonLuminance = { value: 1.0 };
  shared.uMirrorReflectivity = { value: 1.0 };
  let macroLift = 1.0;
  let macroLum = 1.0;
  let macroRefl = 1.0;

  // Scrolling 64-band x HIST_ROWS spectrogram history DataTexture (zero-GC copyWithin shift)
  const histData = new Uint8Array(HIST_COLS * HIST_ROWS * 4);
  for (let row = 0; row < HIST_ROWS; row++) {
    const tNorm = row / HIST_ROWS;
    for (let col = 0; col < HIST_COLS; col++) {
      const fNorm = col / 63;
      const geo = Math.exp(-fNorm * fNorm * 14.0) * (0.28 + 0.22 * Math.sin(tNorm * 16.0 + col * 0.4));
      const mid = Math.exp(-((fNorm - 0.44) * (fNorm - 0.44)) / 0.05) * (0.22 + 0.28 * (0.5 + 0.5 * Math.sin(tNorm * 38.0 - col * 0.9)));
      const avi = Math.exp(-((fNorm - 0.80) * (fNorm - 0.80)) / 0.03) * (0.16 + 0.30 * Math.pow(0.5 + 0.5 * Math.sin(tNorm * 52.0 + col * 1.4), 3.0));
      const amp = clamp01(geo + mid + avi);
      const o = (row * HIST_COLS + col) * 4;
      histData[o] = Math.round(amp * 255);
      histData[o + 1] = Math.round(Math.min(1, amp * 1.15) * 255);
      histData[o + 2] = Math.round(Math.max(0, amp - 0.28) * 1.3 * 255);
      histData[o + 3] = 255;
    }
  }
  const histTex = track(new THREE.DataTexture(histData, HIST_COLS, HIST_ROWS, THREE.RGBAFormat, THREE.UnsignedByteType));
  histTex.minFilter = THREE.LinearFilter;
  histTex.magFilter = THREE.LinearFilter;
  histTex.wrapS = THREE.ClampToEdgeWrapping;
  histTex.wrapT = THREE.ClampToEdgeWrapping;
  histTex.generateMipmaps = false;
  histTex.colorSpace = THREE.NoColorSpace;
  histTex.needsUpdate = true;

  shared.uHistoryTex = { value: histTex };

  const GLSL_BIOPHONY_PALETTE = `
  vec3 biophonyColor(float fNorm, float keyHue, float rig) {
    vec3 geoCol = vec3(0.14, 0.46, 0.86);
    vec3 midCol = vec3(0.95, 0.66, 0.20);
    vec3 aviCol = vec3(0.36, 0.94, 0.98);
    if (rig > 0.5 && rig < 1.5) {
      geoCol = vec3(0.18, 0.36, 0.78);
      midCol = vec3(0.98, 0.52, 0.24);
      aviCol = vec3(0.96, 0.88, 0.62);
    } else if (rig > 1.5 && rig < 2.5) {
      geoCol = vec3(0.08, 0.38, 0.62);
      midCol = vec3(0.18, 0.88, 0.64);
      aviCol = vec3(0.72, 0.96, 0.92);
    } else if (rig > 2.5) {
      geoCol = vec3(0.28, 0.24, 0.78);
      midCol = vec3(0.76, 0.42, 0.92);
      aviCol = vec3(0.62, 0.88, 1.05);
    }
    vec3 col = fNorm < 0.25
      ? geoCol
      : (fNorm < 0.65 ? mix(geoCol, midCol, smoothstep(0.24, 0.42, fNorm)) : mix(midCol, aviCol, smoothstep(0.62, 0.82, fNorm)));
    return rotateHue(col, keyHue * 0.25, 0.22);
  }
  `;

  // --- Planar Reflection (2560x1440 on 5K 16:9, 640x360 soft) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: FLOOR_Y,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  // --- Draw 1: Acoustic Chamber Darkroom Backdrop ---
  const wallGeo = track(new THREE.PlaneGeometry(132, 62));
  const wallMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthWrite: false,
    uniforms: shared,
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
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      ${GLSL_BIOPHONY_PALETTE}
      void main() {
        float slatCoord = vWorldPos.x * 1.65;
        float fw = max(1e-4, length(vec2(dFdx(slatCoord), dFdy(slatCoord))));
        float slat = (0.5 + 0.5 * sin(slatCoord * 6.2831853)) * (1.0 - smoothstep(0.25, 0.72, fw));
        float glow = exp(-sqr(vWorldPos.y / 14.0)) * exp(-sqr(vWorldPos.x / 32.0));
        vec3 base = vec3(0.004, 0.007, 0.014) + vec3(0.006, 0.009, 0.016) * slat;
        vec3 bounce = biophonyColor(clamp(vUv.y, 0.0, 1.0), uKeyHue, uStageRig) * glow * (0.045 + uDownbeatPulse * 0.025);
        vec3 col = applyLuminanceTint(base + bounce, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.position.set(0, 6.0, -30.0);
  wallMesh.renderOrder = 0;
  scene.add(wallMesh);

  // --- Draw 2: 64 Stratified Spectrogram Ribbons (scrolling history tapestry) ---
  const ribbonGeo = track(new THREE.PlaneGeometry(28.0, 0.072, isSoft ? 96 : 192, 1));
  const ribbonMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: shared,
    vertexShader: `
      uniform sampler2D uHistoryTex;
      uniform float uDownbeatPulse;
      uniform float uCanopyStrataLift;
      out vec2 vUv;
      out float vAmp;
      out float vTr;
      out float vFNorm;
      ${GLSL3_SIG_SAFETY}
      void main() {
        vUv = uv;
        float fNorm = float(gl_InstanceID) / 63.0;
        float strataLift = clamp(safeFloat(uCanopyStrataLift, 1.0), 0.4, 2.0);
        vec3 h = texture(uHistoryTex, vec2(fNorm, uv.x)).rgb;
        float stratumGap = (fNorm < 0.25 ? 0.0 : (fNorm < 0.65 ? 0.36 : 0.72)) * strataLift;
        float baseY = -1.65 + fNorm * (5.2 * (0.72 + 0.28 * strataLift)) + stratumGap;
        float arcZ = -9.5 - sqr(uv.x - 0.5) * 6.5 - fNorm * 2.2;
        float lift = (h.r * 0.92 + h.b * 0.45) * (1.0 + uDownbeatPulse * 0.22) * (0.78 + 0.22 * strataLift);
        vec3 wp = vec3(position.x, baseY + position.y + lift, arcZ);
        vAmp = h.r;
        vTr = h.b;
        vFNorm = fNorm;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      in float vAmp;
      in float vTr;
      in float vFNorm;
      out vec4 fragColor;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform float uRibbonLuminance;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      ${GLSL_BIOPHONY_PALETTE}
      void main() {
        float ribLum = clamp(safeFloat(uRibbonLuminance, 1.0), 0.3, 1.8);
        float edge = exp(-sqr((vUv.y - 0.5) * 3.8));
        float endFade = smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.92, 1.0, vUv.x));
        float gain = edge * endFade * (0.045 + vAmp * 0.26 + vTr * 0.32) * ribLum;
        vec3 col = applyLuminanceTint(biophonyColor(vFNorm, uKeyHue, uStageRig) * gain, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), clamp(gain, 0.0, 0.78));
      }
    `,
  }));
  const ribbonMesh = new THREE.InstancedMesh(ribbonGeo, ribbonMat, 64);
  _mat4.identity();
  for (let i = 0; i < 64; i++) ribbonMesh.setMatrixAt(i, _mat4);
  ribbonMesh.instanceMatrix.needsUpdate = true;
  ribbonMesh.frustumCulled = false;
  ribbonMesh.renderOrder = 2;
  track(ribbonMesh);
  scene.add(ribbonMesh);

  // --- Draw 3: 256x256 (65,536) / 128x128 (16,384 soft) Stratified Point-Cloud Spectrogram ---
  const tPos = new Float32Array(TAP_COUNT * 3);
  const tGrid = new Float32Array(TAP_COUNT * 3);
  const tRng = mulberry32(0x7c11e395);
  for (let y = 0; y < TAP_H; y++) {
    const fNorm = y / (TAP_H - 1);
    for (let x = 0; x < TAP_W; x++) {
      const tNorm = x / (TAP_W - 1);
      const idx = y * TAP_W + x;
      tPos[idx * 3] = (tNorm - 0.5) * 28.0;
      tPos[idx * 3 + 1] = 0;
      tPos[idx * 3 + 2] = 0;
      tGrid[idx * 3] = tNorm;
      tGrid[idx * 3 + 1] = fNorm;
      tGrid[idx * 3 + 2] = tRng();
    }
  }
  const tapGeo = track(new THREE.BufferGeometry());
  tapGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
  tapGeo.setAttribute('aGrid', new THREE.BufferAttribute(tGrid, 3));
  const tapMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: shared,
    vertexShader: `
      in vec3 aGrid;
      uniform sampler2D uHistoryTex;
      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uCanopyStrataLift;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform float uPixelRatio;

      out vec3 vColor;
      out float vAlpha;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_CHROMA}
      ${GLSL_BIOPHONY_PALETTE}

      void main() {
        float tNorm = aGrid.x;
        float fNorm = aGrid.y;
        float jitter = aGrid.z;
        float strataLift = clamp(safeFloat(uCanopyStrataLift, 1.0), 0.4, 2.0);
        vec3 h = texture(uHistoryTex, vec2(fNorm, tNorm)).rgb;
        float ch = sampleChroma(int(clamp(fNorm * 11.0, 0.0, 11.0)));

        float stratumGap = (fNorm < 0.25 ? 0.0 : (fNorm < 0.65 ? 0.36 : 0.72)) * strataLift;
        float px = (tNorm - 0.5) * 28.0;
        float py = -1.65 + fNorm * (5.2 * (0.72 + 0.28 * strataLift)) + stratumGap + (h.r * 0.92 + h.b * 0.55) * (1.0 + uDownbeatPulse * 0.22) * (0.78 + 0.22 * strataLift) + (jitter - 0.5) * 0.14;
        float pz = -9.5 - sqr(tNorm - 0.5) * 6.5 - fNorm * 2.2 - h.r * 0.65;

        vec4 mv = modelViewMatrix * vec4(px, py, pz, 1.0);
        float dist = max(2.2, -mv.z);
        gl_PointSize = clamp((4.8 + h.r * 6.5 + h.b * 5.5) * uPixelRatio / dist, 0.85, 2.8);

        float endFade = smoothstep(0.0, 0.06, tNorm) * (1.0 - smoothstep(0.94, 1.0, tNorm));
        vColor = biophonyColor(fNorm, uKeyHue, uStageRig);
        vAlpha = endFade * (0.12 + h.r * 0.52 + h.b * 0.56 + ch * 0.22);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vColor;
      in float vAlpha;
      uniform float uIsSoft;
      uniform float uRibbonLuminance;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      out vec4 fragColor;
      ${GLSL3_SIG_SAFETY}
      void main() {
        float ribLum = clamp(safeFloat(uRibbonLuminance, 1.0), 0.3, 1.8);
        vec2 c = gl_PointCoord - 0.5;
        float core = exp(-(sqr(c.x) + sqr(c.y)) * 20.0);
        float gain = (uIsSoft > 0.5 ? 0.42 : 0.19) * (0.65 + 0.35 * ribLum);
        vec3 col = applyLuminanceTint(vColor * core * vAlpha * gain, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const tapPoints = new THREE.Points(tapGeo, tapMat);
  tapPoints.frustumCulled = false;
  tapPoints.renderOrder = 3;
  scene.add(tapPoints);

  // --- Draw 4: Custom GLSL3 Wet-Obsidian Stage Floor (Planar Reflection @ up to 2560x1440) ---
  const floorGeo = track(new THREE.PlaneGeometry(88, 56));
  floorGeo.rotateX(-PI * 0.5);
  const floorUniforms = {
    ...shared,
    tReflection: { value: planarRefl.texture },
    uTextureMatrix: { value: planarRefl.textureMatrix },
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

      uniform sampler2D tReflection;
      uniform float uTime;
      uniform float uDownbeatPulse;
      uniform float uStageRig;
      uniform float uMirrorReflectivity;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}

      void main() {
        vec2 p = vWorldPos.xz;
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));
        float dist = length(cameraPosition - vWorldPos);

        // Pre-fold AA honed wet-obsidian stone tile seams
        vec2 tc = p * 0.34;
        vec2 tile = abs(fract(tc - 0.5) - 0.5);
        vec2 fw = max(vec2(0.004), vec2(length(vec2(dFdx(tc.x), dFdy(tc.x))), length(vec2(dFdx(tc.y), dFdy(tc.y)))));
        float joint = max(1.0 - smoothstep(0.0, fw.x * 1.45, tile.x), 1.0 - smoothstep(0.0, fw.y * 1.45, tile.y));
        joint *= (1.0 - smoothstep(0.28, 0.65, max(fw.x, fw.y)));

        // Subtle honed-stone normal distortion (no raindrop rings, pure gallery mirror)
        float nX = sigValueNoise(p * 0.85) - 0.5;
        float nZ = sigValueNoise(p * 0.85 + vec2(4.7, 9.1)) - 0.5;
        vec3 N = safeNormalize(vec3(nX * 0.024, 1.0, nZ * 0.024), vec3(0.0, 1.0, 0.0));

        vec2 projUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
        vec2 reflUv = clamp(projUv + N.xz * 0.028, vec2(0.002), vec2(0.998));
        vec3 refl = safeVec3(texture(tReflection, reflUv).rgb);
        // Subtle 2-tap vertical wet-obsidian blur
        vec3 reflB = 0.5 * (
          safeVec3(texture(tReflection, clamp(reflUv + vec2(0.0, 0.003), vec2(0.002), vec2(0.998))).rgb) +
          safeVec3(texture(tReflection, clamp(reflUv - vec2(0.0, 0.003), vec2(0.002), vec2(0.998))).rgb)
        );
        refl = mix(refl, reflB, 0.35);

        float ndv = clamp(dot(N, V), 0.02, 1.0);
        float fresnel = 0.04 + 0.96 * safePow(1.0 - ndv, 4.0);
        float mirrorRefl = clamp(safeFloat(uMirrorReflectivity, 1.0), 0.2, 1.8);
        vec3 obsidianBase = vec3(0.003, 0.005, 0.010) + vec3(0.006, 0.009, 0.015) * joint;
        vec3 col = obsidianBase + refl * (0.28 + 0.62 * fresnel) * mirrorRefl * (1.0 - joint * 0.35);

        float haze = 1.0 - exp(-sqr(dist * 0.018));
        col = mix(col, vec3(0.003, 0.005, 0.010), haze * 0.85);
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = FLOOR_Y;
  floorMesh.renderOrder = 1;
  scene.add(floorMesh);

  // --- Draw 5: Architectural Stratified Niche Datum Rails (1 merged draw) ---
  const railGeo = track(new THREE.PlaneGeometry(29.2, 6.2, 1, 1));
  const railMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: shared,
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
      uniform float uDownbeatPulse;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      void main() {
        float y = vUv.y;
        float fwY = max(1e-4, length(vec2(dFdx(y), dFdy(y))));
        float line0 = 1.0 - smoothstep(0.002, 0.002 + fwY * 1.4, abs(y - 0.02));
        float line1 = 1.0 - smoothstep(0.002, 0.002 + fwY * 1.4, abs(y - 0.28));
        float line2 = 1.0 - smoothstep(0.002, 0.002 + fwY * 1.4, abs(y - 0.67));
        float line3 = 1.0 - smoothstep(0.002, 0.002 + fwY * 1.4, abs(y - 0.98));
        float xFade = smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.92, 1.0, vUv.x));
        float lines = max(max(line0, line1), max(line2, line3)) * xFade;
        vec3 col = applyLuminanceTint(vec3(0.45, 0.56, 0.72) * lines * (0.18 + uDownbeatPulse * 0.14), uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), clamp(lines * 0.45, 0.0, 0.6));
      }
    `,
  }));
  const railMesh = new THREE.Mesh(railGeo, railMat);
  railMesh.position.set(0, 1.25, -9.1);
  railMesh.renderOrder = 4;
  scene.add(railMesh);

  return {
    id: 'biophony-spectral-tapestry',
    tier: SCALE_TIERS.TIER_3_OPTICAL,
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 42,
    vFovDeg: 42,
    exposure: 0.92,
    chromatic: 0.0007,
    vignette: 0.22,
    grain: 0.008,
    anamorphic: 0.09,
    anamorphicTint: 0x7dd3fc,
    bloom: { strength: 0.20, radius: 0.24, threshold: 1.44 },
    initialTime: 1.6,
    cameraConfig: { baseDist: 17.5, heroHalfWidth: 14.5, margin: 1.06, minFactor: 0.85, maxFactor: 1.45 },
    getFluidDebugTexture: () => histTex,
    getSceneMetrics: () => ({
      heroType: 'biophony-spectral-tapestry',
      drawCalls: 5,
      tapestryCols: TAP_W,
      tapestryRows: TAP_H,
      tapestryPointCount: TAP_COUNT,
      historyCols: HIST_COLS,
      historyRows: HIST_ROWS,
      ribbonCount: 64,
      canopyStrataLift: macroLift,
      ribbonLuminance: macroLum,
      mirrorReflectivity: macroRefl,
      usesPlanarReflection: true,
      usesRaymarching: false,
      usesPreFoldAA: true,
      stationaryCamera: true,
      cornerCrtProp: false,
    }),
    warmup() {},
    preRender(r, cam, { qualityTier = 0, isSoftwareGl = false } = {}) {
      planarRefl.render(r, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
    },
    update(opts = {}) {
      const s = dsp.update(opts.ballistics, opts.audioData, opts.dt);
      const tintStr = resolveTint(opts);
      const mv = opts?.macros || getMacroValues('cin3d-biophony-spectral-tapestry');
      macroLift = clamp(Number.isFinite(mv.canopyStrataLift) ? mv.canopyStrataLift : 1.0, 0.4, 2.0);
      macroLum = clamp(Number.isFinite(mv.ribbonLuminance) ? mv.ribbonLuminance : 1.0, 0.3, 1.8);
      macroRefl = clamp(Number.isFinite(mv.mirrorReflectivity) ? mv.mirrorReflectivity : 1.0, 0.2, 1.8);
      shared.uCanopyStrataLift.value = macroLift;
      shared.uRibbonLuminance.value = macroLum;
      shared.uMirrorReflectivity.value = macroRefl;
      syncSharedSignatureUniforms(shared, s, opts.stageRig ?? 0, _tintColor, tintStr, opts.pixelRatio ?? 1);

      // Zero-allocation scrolling history shift (row 0 = newest spectrum frame)
      const rowBytes = HIST_COLS * 4;
      histData.copyWithin(rowBytes, 0, (HIST_ROWS - 1) * rowBytes);
      for (let col = 0; col < HIST_COLS; col++) {
        const o = col * 4;
        histData[o] = Math.round(dsp.bands64[col] * 255);
        histData[o + 1] = Math.round(dsp.peaks64[col] * 255);
        histData[o + 2] = Math.round(dsp.transients64[col] * 255);
        histData[o + 3] = 255;
      }
      histTex.needsUpdate = true;

      if (opts.camera) {
        const framing = computeSignatureCameraFraming(opts.aspect ?? 16 / 9, {
          heroHalfWidth: 14.0,
          heroHalfHeight: 4.8,
          vFovDeg: 42,
          margin: 1.06,
          minDist: 14.5,
          maxDist: 25.0,
        });
        // Stationary Studio Camera Lock (strictly a function of aspect only)
        opts.camera.position.set(0.0, 0.95, framing.distance - 2.2);
        _lookTarget.set(0.0, 0.45, -10.5);
        opts.camera.lookAt(_lookTarget);
      }
      return { anamorphic: 0.06 + s.downbeatPulse * 0.08 + s.fastTransient * 0.05 };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// SHARED NON-INDEXED MULTI-PART GEOMETRY MERGER (aPart, aMeta)
// ============================================================================
function mergeTaggedParts(items) {
  const converted = [];
  let totalVerts = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const g = it.geometry;
    if (!g.attributes.normal) g.computeVertexNormals();
    const src = g.index ? g.toNonIndexed() : g;
    const count = src.attributes.position.count;
    converted.push({
      pos: new Float32Array(src.attributes.position.array),
      nrm: src.attributes.normal ? new Float32Array(src.attributes.normal.array) : new Float32Array(count * 3),
      uv: src.attributes.uv ? new Float32Array(src.attributes.uv.array) : new Float32Array(count * 2),
      part: it.part ?? 0.0,
      metaX: it.metaX ?? 0.0,
      metaY: it.metaY ?? 0.0,
      count,
    });
    totalVerts += count;
    if (src !== g) src.dispose();
    g.dispose();
  }

  const pos = new Float32Array(totalVerts * 3);
  const nrm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const aPart = new Float32Array(totalVerts);
  const aMeta = new Float32Array(totalVerts * 2);
  let off = 0;
  for (let i = 0; i < converted.length; i++) {
    const c = converted[i];
    pos.set(c.pos, off * 3);
    nrm.set(c.nrm, off * 3);
    uv.set(c.uv, off * 2);
    for (let v = 0; v < c.count; v++) {
      aPart[off + v] = c.part;
      aMeta[(off + v) * 2] = c.metaX;
      aMeta[(off + v) * 2 + 1] = c.metaY;
    }
    off += c.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setAttribute('aPart', new THREE.BufferAttribute(aPart, 1));
  merged.setAttribute('aMeta', new THREE.BufferAttribute(aMeta, 2));
  merged.computeBoundingSphere();
  return merged;
}

// ============================================================================
// PURE-JS EVALUATOR 5: SKUNKWORKS MACH PLUME (PRANDTL-MEYER SHOCK TRAIN)
// ============================================================================
/**
 * Deterministic pure-JS compressible-flow twin of the `skunkworks-mach-plume`
 * standing Prandtl-Meyer Mach shock-diamond train and variable-geometry nozzle.
 */
export function evaluateSkunkworksMachPlume({
  axialDist = 4.0,
  radialDist = 0.0,
  nozzlePressureRatio = 1.0,
  afterburnerThrust = 1.0,
  subBass = 0.3,
  punchGroove = 0.3,
  transient = 0.0,
  time = 0.0,
} = {}) {
  const x = Math.max(0.0, Number.isFinite(axialDist) ? axialDist : 0.0);
  const r = Math.max(0.0, Number.isFinite(radialDist) ? radialDist : 0.0);
  const npr = clamp(Number.isFinite(nozzlePressureRatio) ? nozzlePressureRatio : 1.0, 0.5, 1.8);
  const thrust = clamp(Number.isFinite(afterburnerThrust) ? afterburnerThrust : 1.0, 0.2, 2.0);
  const sb = clamp01(subBass);
  const pg = clamp01(punchGroove);
  const tr = clamp01(transient);
  const pt = Number.isFinite(time) ? time : 0.0;

  const nozzleDilation = clamp(0.14 + (thrust * 0.42 + npr * 0.24 + sb * 0.14 + pg * 0.16) * 0.65, 0.08, 1.0);
  const exitRadius = 0.92 + nozzleDilation * 0.34;
  // Prandtl-Meyer shock cell spacing grows monotonically with Nozzle Pressure Ratio (NPR)
  const shockSpacing = clamp(1.38 + npr * 1.18 + pg * 0.26 + sb * 0.14, 1.25, 4.4);
  const plumeLength = clamp(8.2 + thrust * 5.6 + pg * 1.45 + tr * 0.85, 6.0, 19.2);

  const axialFade = x >= plumeLength ? 0.0 : Math.exp(-Math.pow(x / Math.max(0.5, plumeLength * 0.68), 1.45));
  const barrelPhase = (x / shockSpacing) * TAU - 0.8;
  const shearRadius = exitRadius * (1.0 + 0.12 * (x / plumeLength) * (0.65 + thrust * 0.45) + 0.13 * Math.sin(barrelPhase) * Math.exp(-x * 0.11));

  const cellPhase = (x / shockSpacing) - Math.floor(x / shockSpacing);
  const coneR = Math.abs(cellPhase - 0.5) * 2.0 * shearRadius * 0.80;
  const obliqueMask = Math.exp(-((r - coneR) * (r - coneR)) / Math.max(0.012, 0.022 + x * 0.004));
  const stemPinch = Math.sin(PI * (x / shockSpacing));
  const machStem = Math.exp(-(stemPinch * stemPinch) * 16.0) * Math.exp(-(r * r) / Math.max(0.04, shearRadius * shearRadius * 0.14));

  const diamondPeakEnergy = clamp((0.48 + thrust * 0.52 + pg * 0.25 + tr * 0.30) * (1.0 + 0.04 * Math.sin(pt * 28.0)), 0.1, 2.4);
  const shockIntensity = clamp((obliqueMask * 0.72 + machStem * 1.15) * axialFade * diamondPeakEnergy, 0.0, 3.0);
  const radialFade = Math.exp(-(r * r) / Math.max(0.08, shearRadius * shearRadius * 0.92));
  const temperatureNorm = clamp(axialFade * radialFade * (0.55 + 0.45 * shockIntensity / Math.max(0.2, diamondPeakEnergy)), 0.0, 1.0);

  return {
    shockSpacing: Number.isFinite(shockSpacing) ? shockSpacing : 2.5,
    plumeLength: Number.isFinite(plumeLength) ? plumeLength : 13.8,
    diamondPeakEnergy: Number.isFinite(diamondPeakEnergy) ? diamondPeakEnergy : 1.0,
    shockIntensity: Number.isFinite(shockIntensity) ? shockIntensity : 0.0,
    nozzleDilation: Number.isFinite(nozzleDilation) ? nozzleDilation : 0.5,
    exitRadius: Number.isFinite(exitRadius) ? exitRadius : 1.05,
    shearRadius: Number.isFinite(shearRadius) ? shearRadius : 1.1,
    temperatureNorm: Number.isFinite(temperatureNorm) ? temperatureNorm : 0.0,
  };
}

// ============================================================================
// SCENE 5: SKUNKWORKS MACH PLUME (`cin3d-skunkworks-mach-plume`) — 6 Draws
// ============================================================================
export function buildSkunkworksMachPlumeScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);

  const NOZZLE_EXIT_X = 5.8; // Mounted firmly on the right third (x > +3.5)
  const NOZZLE_Y = 0.28;
  const NOZZLE_Z = 0.0;
  const FLOOR_Y = -2.42;
  const PETAL_COUNT = 20;
  const EMBER_COUNT = isSoft ? 12288 : 65536;
  const RAY_STEPS = isSoft ? 20 : 38;

  scene.background = new THREE.Color(0x03050a);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createSignatureDspPack());
  const shared = createSharedSignatureUniforms(dsp, isSoft);
  shared.uAfterburnerThrust = { value: 1.0 };
  shared.uNozzlePressureRatio = { value: 1.0 };
  shared.uSchlierenShimmer = { value: 1.0 };
  shared.uNozzleDilation = { value: 0.52 };
  shared.uPlumeLength = { value: 14.2 };
  shared.uShockSpacing = { value: 2.55 };
  shared.uExitRadius = { value: 1.12 };
  shared.uSubBass = { value: 0.25 };

  let macroThrust = 1.0;
  let macroNpr = 1.0;
  let macroSchlieren = 1.0;

  // --- Draw 1: Dark Aerodynamic Test Bay & Schlieren Refractive Telemetry Wall ---
  const wallGeo = track(new THREE.PlaneGeometry(98, 42));
  const wallMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthWrite: false,
    uniforms: shared,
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
      uniform float uTime;
      uniform float uAfterburnerThrust;
      uniform float uNozzlePressureRatio;
      uniform float uSchlierenShimmer;
      uniform float uPlumeLength;
      uniform float uShockSpacing;
      uniform float uDownbeatPulse;
      uniform float uStageRig;
      uniform float uKeyHue;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}

      void main() {
        float thrust = clamp(safeFloat(uAfterburnerThrust, 1.0), 0.2, 2.0);
        float shimmer = clamp(safeFloat(uSchlierenShimmer, 1.0), 0.0, 2.0);
        float xAlong = ${NOZZLE_EXIT_X.toFixed(2)} - vWorldPos.x;
        float dy = vWorldPos.y - ${NOZZLE_Y.toFixed(2)};

        // Background Schlieren refractive heat-haze distortion radiating leftward from nozzle exit
        float downstream = smoothstep(-0.4, 1.2, xAlong) * (1.0 - smoothstep(uPlumeLength * 0.85, uPlumeLength * 1.45, xAlong));
        float jetEnv = exp(-sqr(dy / (1.85 + max(0.0, xAlong) * 0.14))) * downstream;
        float machWave = sin(xAlong * (14.0 / max(0.8, uShockSpacing * 0.5)) - abs(dy) * 10.5 - uTime * 22.0) * 0.58
                       + cos(xAlong * 27.0 + dy * 13.0 - uTime * 31.0) * 0.42;
        float turb = (sigFbm3(vec2(xAlong * 0.55 - uTime * 4.2, dy * 1.15)) - 0.5) * 2.0;
        vec2 refractOff = vec2(turb * 0.14, (machWave * 0.22 + turb * 0.18)) * jetEnv * shimmer * (0.45 + 0.55 * thrust);
        vec2 wpDist = vWorldPos.xy + refractOff;

        // Pre-fold AA dark wind-tunnel acoustic baffles & recessed titanium wall panels
        float louverCoord = wpDist.x * 1.45;
        float fwL = max(1e-4, length(vec2(dFdx(louverCoord), dFdy(louverCoord))));
        float louver = (0.5 + 0.5 * sin(louverCoord * 6.2831853)) * (1.0 - smoothstep(0.28, 0.72, fwL));

        float panelX = abs(fract(wpDist.x * 0.125) - 0.5);
        float panelY = abs(fract(wpDist.y * 0.18) - 0.5);
        float fwPX = max(1e-4, length(vec2(dFdx(wpDist.x * 0.125), dFdy(wpDist.x * 0.125))));
        float fwPY = max(1e-4, length(vec2(dFdx(wpDist.y * 0.18), dFdy(wpDist.y * 0.18))));
        float seam = max(1.0 - smoothstep(0.0, fwPX * 1.5, panelX), 1.0 - smoothstep(0.0, fwPY * 1.5, panelY))
                   * (1.0 - smoothstep(0.30, 0.72, max(fwPX, fwPY)));

        // Subtle aerospace calibration stadia rulers along top/bottom of plume corridor
        float staLineY = 1.0 - smoothstep(0.015, 0.065, abs(abs(wpDist.y - ${NOZZLE_Y.toFixed(2)}) - 3.65));
        float staTick = (1.0 - smoothstep(0.02, 0.06, abs(fract(wpDist.x * 0.5) - 0.5)))
                      * (1.0 - smoothstep(0.02, 0.24, abs(abs(wpDist.y - ${NOZZLE_Y.toFixed(2)}) - 3.65)));
        float majorTick = (1.0 - smoothstep(0.02, 0.05, abs(fract(wpDist.x * 0.1667) - 0.5)))
                        * (1.0 - smoothstep(0.02, 0.44, abs(abs(wpDist.y - ${NOZZLE_Y.toFixed(2)}) - 3.65)));
        float staFade = smoothstep(-14.5, -10.5, wpDist.x) * (1.0 - smoothstep(6.2, 10.5, wpDist.x));
        float stadia = clamp(staLineY * 0.26 + staTick * 0.35 + majorTick * 0.58, 0.0, 1.0) * staFade;

        vec3 bayDark = vec3(0.004, 0.006, 0.011);
        vec3 baffleCol = vec3(0.007, 0.010, 0.016);
        vec3 col = mix(bayDark, baffleCol, louver * 0.75) * (1.0 - seam * 0.45);

        // Overhead muted cold-sodium test-bay spill
        float ceilGlow = smoothstep(0.45, 0.98, vUv.y) * exp(-sqr(vWorldPos.x / 32.0));
        col += vec3(0.018, 0.024, 0.036) * ceilGlow;

        // Plume bounce illumination painting nearby wind-tunnel baffles behind the jet
        float bounceX = exp(-sqr((xAlong - uPlumeLength * 0.35) / (uPlumeLength * 0.55)));
        float bounceY = exp(-sqr(dy / 4.8));
        vec3 bounceTint = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(0.24, 0.14, 0.07)
          : vec3(0.07, 0.16, 0.32);
        bounceTint = rotateHue(bounceTint, uKeyHue * 0.18, 0.20);
        col += bounceTint * bounceX * bounceY * (0.28 + thrust * 0.26 + uDownbeatPulse * 0.14);

        // Faint grayscale knife-edge Schlieren density gradient fringes (∂ρ/∂y)
        float schlierenFringe = (machWave * 0.55 + turb * 0.45) * jetEnv * shimmer * (0.14 + thrust * 0.08);
        col += vec3(0.18, 0.24, 0.34) * max(0.0, schlierenFringe);
        col += vec3(0.22, 0.30, 0.40) * stadia * 0.22;

        // Subtle aerodynamic Mach expansion fan lines from nozzle lip
        float angleLip = atan(abs(dy) - 0.95, max(0.05, xAlong));
        float fanLine = exp(-sqr((angleLip - (0.30 / max(0.55, uNozzlePressureRatio * 0.85))) * 18.0)) * downstream * shimmer;
        col += vec3(0.12, 0.20, 0.32) * fanLine * 0.14;

        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.position.set(0.0, 2.0, -11.8);
  wallMesh.renderOrder = 0;
  scene.add(wallMesh);

  // --- Draw 2: SR-71 Black-Iron-Ball & Brushed-Titanium Aft Fuselage Nacelle + Test Pylon ---
  const nacPts = [
    new THREE.Vector2(1.06, 0.0),
    new THREE.Vector2(1.18, 0.35),
    new THREE.Vector2(1.30, 1.10),
    new THREE.Vector2(1.42, 2.25),
    new THREE.Vector2(1.54, 4.00),
    new THREE.Vector2(1.60, 6.50),
    new THREE.Vector2(1.62, 11.20),
  ];
  const studioPmremEnvSk = getStudioSoftboxEnvMap(options.renderer);
  if (studioPmremEnvSk) {
    scene.environment = studioPmremEnvSk;
    scene.environmentIntensity = 1.4;
  }
  const nacelleGeo = new THREE.LatheGeometry(nacPts, 128);
  nacelleGeo.rotateZ(-PI * 0.5); // +Y -> +X extending rightward from exit plane
  nacelleGeo.translate(NOZZLE_EXIT_X + 0.85, NOZZLE_Y, NOZZLE_Z);

  const collarGeo = createMachinedRingGeometry(1.06, 1.30, 0.24, 0.036, 128);
  collarGeo.rotateZ(PI * 0.5);
  collarGeo.translate(NOZZLE_EXIT_X + 1.02, NOZZLE_Y, NOZZLE_Z);

  const actuatorRingGeo = createMachinedRingGeometry(1.26, 1.42, 0.14, 0.024, 128);
  actuatorRingGeo.rotateZ(PI * 0.5);
  actuatorRingGeo.translate(NOZZLE_EXIT_X + 2.15, NOZZLE_Y, NOZZLE_Z);

  const flameholderGeo = new THREE.CircleGeometry(1.05, 96);
  flameholderGeo.rotateY(-PI * 0.5);
  flameholderGeo.translate(NOZZLE_EXIT_X + 0.96, NOZZLE_Y, NOZZLE_Z);

  const cradleBaseGeo = createChamferedBoxGeometry(5.6, 0.42, 1.35, 0.048, 3);
  cradleBaseGeo.translate(NOZZLE_EXIT_X + 5.6, FLOOR_Y + 0.21, NOZZLE_Z);

  const strutFrontGeo = createChamferedBoxGeometry(0.46, 1.68, 0.44, 0.038, 2);
  strutFrontGeo.rotateZ(-0.24);
  strutFrontGeo.translate(NOZZLE_EXIT_X + 3.85, FLOOR_Y + 1.04, NOZZLE_Z);

  const strutRearGeo = createChamferedBoxGeometry(0.56, 1.72, 0.50, 0.042, 2);
  strutRearGeo.rotateZ(0.18);
  strutRearGeo.translate(NOZZLE_EXIT_X + 7.2, FLOOR_Y + 1.02, NOZZLE_Z);

  const railBeamGeo = createChamferedBoxGeometry(4.4, 0.28, 0.72, 0.032, 2);
  railBeamGeo.translate(NOZZLE_EXIT_X + 5.55, NOZZLE_Y - 1.36, NOZZLE_Z);

  const nacelleMergedGeo = track(mergeTaggedParts([
    { geometry: nacelleGeo, part: 0.0, metaX: 0.0, metaY: 0.0 },
    { geometry: collarGeo, part: 1.0, metaX: 0.5, metaY: 0.0 },
    { geometry: actuatorRingGeo, part: 1.0, metaX: 0.8, metaY: 0.0 },
    { geometry: flameholderGeo, part: 2.0, metaX: 1.0, metaY: 0.0 },
    { geometry: cradleBaseGeo, part: 3.0, metaX: 0.0, metaY: 0.0 },
    { geometry: strutFrontGeo, part: 3.0, metaX: 0.0, metaY: 0.0 },
    { geometry: strutRearGeo, part: 3.0, metaX: 0.0, metaY: 0.0 },
    { geometry: railBeamGeo, part: 3.0, metaX: 0.0, metaY: 0.0 },
  ]));

  const nacelleMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: shared,
    vertexShader: `
      in float aPart;
      in vec2 aMeta;
      out vec3 vWorldPos;
      out vec3 vNormalW;
      out float vPart;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vPart = aPart;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vNormalW;
      in float vPart;
      out vec4 fragColor;
      uniform float uAfterburnerThrust;
      uniform float uDownbeatPulse;
      uniform float uStageRig;
      uniform float uKeyHue;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}

      void main() {
        float thrust = clamp(safeFloat(uAfterburnerThrust, 1.0), 0.2, 2.0);
        vec3 N = safeNormalize(vNormalW, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float ndv = clamp(dot(N, V), 0.02, 1.0);
        float fresnel = 0.05 + 0.95 * safePow(1.0 - ndv, 4.2);

        // Compute screen-space derivatives in uniform control flow prior to part branch (ANGLE/D3D11 safe)
        float xSeam = abs(fract((vWorldPos.x - ${NOZZLE_EXIT_X.toFixed(2)}) * 0.65) - 0.5);
        float fwX = max(1e-4, length(vec2(dFdx(vWorldPos.x * 0.65), dFdy(vWorldPos.x * 0.65))));

        if (vPart > 1.5 && vPart < 2.5) {
          // Recessed inner afterburner flameholder cavern glowing intensely
          float r = length(vWorldPos.yz - vec2(${NOZZLE_Y.toFixed(2)}, ${NOZZLE_Z.toFixed(2)}));
          float rings = 0.55 + 0.45 * sin(r * 16.0);
          float core = exp(-sqr(r * 1.45));
          vec3 innerCol = mix(vec3(0.18, 0.52, 1.55), vec3(1.50, 0.96, 0.42), rings * 0.35 + core * 0.65);
          innerCol *= (0.45 + thrust * 0.85 + uDownbeatPulse * 0.35);
          fragColor = vec4(clampHdr(applyLuminanceTint(innerCol, uTintColor, uTintStrength)), 1.0);
          return;
        }

        // Matte SR-71 iron-ball obsidian titanium panel seams & circumferential rivets
        float seam = (1.0 - smoothstep(0.015, 0.015 + fwX * 1.5, xSeam)) * (1.0 - smoothstep(0.32, 0.72, fwX));
        float brush = sigFbm3(vec2(vWorldPos.x * 4.2, atan(vWorldPos.y - ${NOZZLE_Y.toFixed(2)}, vWorldPos.z) * 5.0));

        vec3 baseMetal = vPart > 0.5 && vPart < 1.5
          ? vec3(0.032, 0.038, 0.050)
          : (vPart > 2.5 ? vec3(0.010, 0.013, 0.020) : mix(vec3(0.012, 0.015, 0.022), vec3(0.026, 0.032, 0.044), brush));
        baseMetal *= (1.0 - seam * 0.48);

        // Cool overhead bay strip light + electric cyan-blue plume grazing bounce from -X!
        vec3 Lkey = safeNormalize(vec3(-0.2, 0.92, 0.38), vec3(0.0, 1.0, 0.0));
        vec3 Hkey = safeNormalize(Lkey + V, N);
        float diffKey = max(0.0, dot(N, Lkey));
        float specKey = safePow(max(0.0, dot(N, Hkey)), mix(48.0, 20.0, brush)) * 0.48;

        vec3 Lplume = safeNormalize(vec3(-1.0, -0.05, 0.12), vec3(-1.0, 0.0, 0.0));
        vec3 Hplume = safeNormalize(Lplume + V, N);
        float prox = exp(-max(0.0, vWorldPos.x - ${NOZZLE_EXIT_X.toFixed(2)}) * 0.52);
        float diffPlume = max(0.0, dot(N, Lplume)) * prox;
        float specPlume = safePow(max(0.0, dot(N, Hplume)), 32.0) * prox;

        vec3 plumeTint = mix(vec3(0.18, 0.58, 1.48), vec3(0.45, 0.36, 1.15), smoothstep(0.0, 0.72, 1.0 - prox));
        plumeTint = rotateHue(plumeTint, uKeyHue * 0.16, 0.18);

        vec3 col = baseMetal * (0.36 + diffKey * 0.88)
                 + vec3(0.20, 0.28, 0.42) * (specKey + fresnel * 0.24)
                 + plumeTint * (diffPlume * 0.26 + specPlume * 0.46) * (0.45 + thrust * 0.62 + uDownbeatPulse * 0.22);

        // Tightly localized heat-blued titanium rim near the aft collar (within ~1.2 units)
        float collarDist = max(0.0, vWorldPos.x - (${NOZZLE_EXIT_X.toFixed(2)} + 0.85));
        float heatTint = exp(-sqr(collarDist / 0.72)) * (vPart < 2.5 ? 1.0 : 0.0);
        col += vec3(0.48, 0.24, 0.08) * heatTint * thrust * 0.14 * (1.0 - seam * 0.5);

        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const nacelleMesh = new THREE.Mesh(nacelleMergedGeo, nacelleMat);
  nacelleMesh.renderOrder = 2;
  scene.add(nacelleMesh);

  // --- Draw 3: 20 Articulated Variable-Geometry Turkey-Feather Exhaust Petals ---
  const petalShape = new THREE.Shape();
  petalShape.moveTo(0.0, -0.22);
  petalShape.lineTo(-1.68, -0.145);
  petalShape.lineTo(-1.74, 0.0);
  petalShape.lineTo(-1.68, 0.145);
  petalShape.lineTo(0.0, 0.22);
  petalShape.closePath();
  const petalGeo = track(new THREE.ExtrudeGeometry(petalShape, {
    depth: 0.068,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.014,
    bevelSegments: 2,
    curveSegments: 1,
  }));
  petalGeo.rotateX(PI * 0.5);
  petalGeo.computeBoundingBox();
  if (petalGeo.boundingBox) {
    petalGeo.translate(0.0, -petalGeo.boundingBox.min.y, 0.0);
  }
  petalGeo.computeVertexNormals();

  const petalAngleArr = new Float32Array(PETAL_COUNT);
  const petalKindArr = new Float32Array(PETAL_COUNT);
  for (let i = 0; i < PETAL_COUNT; i++) {
    petalAngleArr[i] = (i / PETAL_COUNT) * TAU;
    petalKindArr[i] = (i & 1) === 0 ? 1.0 : 0.0; // primary outer vs inner seal feathers
  }
  petalGeo.setAttribute('aPetalAngle', new THREE.InstancedBufferAttribute(petalAngleArr, 1));
  petalGeo.setAttribute('aPetalKind', new THREE.InstancedBufferAttribute(petalKindArr, 1));

  const petalMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: shared,
    vertexShader: `
      in float aPetalAngle;
      in float aPetalKind;
      uniform float uNozzleDilation;
      uniform float uFastTransient;
      out vec3 vWorldPos;
      out vec3 vNormalW;
      out float vTip;
      out float vKind;
      void main() {
        float dil = clamp(uNozzleDilation, 0.05, 1.0);
        // Convergent-divergent variable-geometry hinge opening radially outward with thrust & NPR
        float pivot = (aPetalKind > 0.5 ? -0.14 : -0.18) + dil * (0.28 + uFastTransient * 0.04);
        float cp = cos(-pivot);
        float sp = sin(-pivot);
        vec3 lp = position;
        float rx = lp.x * cp - lp.y * sp;
        float ry = lp.x * sp + lp.y * cp;
        float nrx = normal.x * cp - normal.y * sp;
        float nry = normal.x * sp + normal.y * cp;

        float hingeR = aPetalKind > 0.5 ? 1.06 : 0.99;
        vec3 ringP = vec3(rx, ry + hingeR, lp.z);
        vec3 ringN = vec3(nrx, nry, normal.z);

        float ca = cos(aPetalAngle);
        float sa = sin(aPetalAngle);
        vec3 wp = vec3(
          ringP.x + ${(NOZZLE_EXIT_X + 0.98).toFixed(2)},
          ringP.y * ca - ringP.z * sa + ${NOZZLE_Y.toFixed(2)},
          ringP.y * sa + ringP.z * ca + ${NOZZLE_Z.toFixed(2)}
        );
        vec3 wn = vec3(
          ringN.x,
          ringN.y * ca - ringN.z * sa,
          ringN.y * sa + ringN.z * ca
        );

        vWorldPos = wp;
        vNormalW = normalize(wn);
        vTip = clamp(-position.x / 1.74, 0.0, 1.0);
        vKind = aPetalKind;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vNormalW;
      in float vTip;
      in float vKind;
      out vec4 fragColor;
      uniform float uAfterburnerThrust;
      uniform float uDownbeatPulse;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}

      void main() {
        float thrust = clamp(safeFloat(uAfterburnerThrust, 1.0), 0.2, 2.0);
        vec3 N = safeNormalize(vNormalW, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float fresnel = 0.06 + 0.94 * safePow(1.0 - clamp(dot(N, V), 0.02, 1.0), 3.8);

        vec3 base = vKind > 0.5 ? vec3(0.040, 0.046, 0.056) : vec3(0.022, 0.024, 0.030);
        vec3 L = safeNormalize(vec3(-0.35, 0.85, 0.42), vec3(0.0, 1.0, 0.0));
        float diff = 0.30 + 0.70 * max(0.0, dot(N, L));
        vec3 col = base * diff + vec3(0.28, 0.36, 0.48) * fresnel * 0.28;

        // Incandescent trailing-lip thermal glow driven by afterburner reheat thrust
        float tipGlow = smoothstep(0.55, 0.99, vTip);
        vec3 cherry = mix(vec3(0.75, 0.16, 0.04), vec3(1.55, 0.78, 0.22), tipGlow * 0.72);
        col += cherry * tipGlow * (0.14 + thrust * 0.42 + uDownbeatPulse * 0.16) * (vKind > 0.5 ? 0.65 : 1.05);

        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const petalMesh = new THREE.InstancedMesh(petalGeo, petalMat, PETAL_COUNT);
  _mat4.identity();
  for (let i = 0; i < PETAL_COUNT; i++) petalMesh.setMatrixAt(i, _mat4);
  petalMesh.instanceMatrix.needsUpdate = true;
  petalMesh.frustumCulled = false;
  petalMesh.renderOrder = 3;
  track(petalMesh);
  scene.add(petalMesh);

  // --- Draw 4: Volumetric Ray-Integrated Supersonic Plume & Prandtl-Meyer Mach Diamonds ---
  const plumeBoxW = 20.6;
  const plumeBoxH = 6.4;
  const plumeBoxD = 6.4;
  const plumeCenterX = NOZZLE_EXIT_X - 10.1;
  const plumeGeo = track(new THREE.BoxGeometry(plumeBoxW, plumeBoxH, plumeBoxD));
  const plumeMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    uniforms: shared,
    vertexShader: `
      out vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      out vec4 fragColor;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uAfterburnerThrust;
      uniform float uNozzlePressureRatio;
      uniform float uPlumeLength;
      uniform float uShockSpacing;
      uniform float uExitRadius;
      uniform float uPunchGroove;
      uniform float uDownbeatPulse;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform float uKeyHue;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}

      vec2 intersectBox(vec3 ro, vec3 rd, vec3 bMin, vec3 bMax) {
        vec3 invD = 1.0 / (rd + vec3(
          abs(rd.x) < 1e-5 ? 1e-5 : 0.0,
          abs(rd.y) < 1e-5 ? 1e-5 : 0.0,
          abs(rd.z) < 1e-5 ? 1e-5 : 0.0
        ));
        vec3 t0s = (bMin - ro) * invD;
        vec3 t1s = (bMax - ro) * invD;
        vec3 tSmaller = min(t0s, t1s);
        vec3 tBigger = max(t0s, t1s);
        float tNear = max(max(tSmaller.x, tSmaller.y), tSmaller.z);
        float tFar = min(min(tBigger.x, tBigger.y), tBigger.z);
        return vec2(max(0.0, tNear), tFar);
      }

      void main() {
        vec3 ro = cameraPosition;
        vec3 rd = safeNormalize(vWorldPos - cameraPosition, vec3(0.0, 0.0, -1.0));
        vec3 bMin = vec3(${(plumeCenterX - plumeBoxW * 0.5).toFixed(2)}, ${(NOZZLE_Y - plumeBoxH * 0.5).toFixed(2)}, ${(NOZZLE_Z - plumeBoxD * 0.5).toFixed(2)});
        vec3 bMax = vec3(${(plumeCenterX + plumeBoxW * 0.5).toFixed(2)}, ${(NOZZLE_Y + plumeBoxH * 0.5).toFixed(2)}, ${(NOZZLE_Z + plumeBoxD * 0.5).toFixed(2)});
        vec2 hit = intersectBox(ro, rd, bMin, bMax);
        if (hit.y <= hit.x) discard;

        float thrust = clamp(safeFloat(uAfterburnerThrust, 1.0), 0.2, 2.0);
        float pLen = clamp(safeFloat(uPlumeLength, 14.2), 5.5, 19.6);
        float sPeriod = clamp(safeFloat(uShockSpacing, 2.55), 1.2, 4.4);
        float rExit = clamp(safeFloat(uExitRadius, 1.12), 0.72, 1.48);

        float tSpan = hit.y - hit.x;
        float dt = tSpan / ${RAY_STEPS.toFixed(1)};
        // Subtle pixel hash dither removes slicing bands without static flicker
        float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * dt;

        vec3 coreIonCol = vec3(0.82, 1.28, 2.05);
        vec3 chRadicalCol = vec3(0.16, 0.36, 1.52);
        vec3 violetIonCol = vec3(0.38, 0.20, 1.30);
        vec3 shearAmberCol = vec3(1.58, 0.62, 0.14);
        if (uStageRig > 0.5 && uStageRig < 1.5) {
          coreIonCol = vec3(1.58, 1.22, 0.72);
          chRadicalCol = vec3(0.85, 0.32, 0.14);
          violetIonCol = vec3(0.72, 0.24, 0.18);
          shearAmberCol = vec3(1.65, 0.62, 0.10);
        } else if (uStageRig > 1.5 && uStageRig < 2.5) {
          coreIonCol = vec3(0.72, 1.52, 1.72);
          chRadicalCol = vec3(0.14, 0.65, 1.22);
          violetIonCol = vec3(0.24, 0.42, 1.18);
          shearAmberCol = vec3(0.95, 0.62, 0.22);
        }
        chRadicalCol = rotateHue(chRadicalCol, uKeyHue * 0.22, 0.24);
        violetIonCol = rotateHue(violetIonCol, uKeyHue * 0.22, 0.20);

        vec3 accum = vec3(0.0);
        for (int i = 0; i < ${RAY_STEPS}; i++) {
          float t = hit.x + jitter + float(i) * dt;
          vec3 p = ro + rd * t;
          float xAlong = ${NOZZLE_EXIT_X.toFixed(2)} - p.x;
          if (xAlong < -0.25 || xAlong > pLen) continue;
          float xn = clamp(xAlong / pLen, 0.0, 1.0);
          vec2 yz = vec2(p.y - ${NOZZLE_Y.toFixed(2)}, p.z - ${NOZZLE_Z.toFixed(2)});
          float r = length(yz);

          float specTr = textureLod(uAudioSpectrumTex, vec2(xn, 0.5), 0.0).b;
          float specAmp = textureLod(uAudioSpectrumTex, vec2(xn, 0.5), 0.0).r;

          // Underexpanded/overexpanded barrel oscillation envelope tapering cleanly to a point
          float cellRaw = xAlong / sPeriod;
          float barrel = 1.0 + 0.07 * sin(cellRaw * 6.2831853 - 0.85) * exp(-xAlong * 0.14);
          float rShear = rExit * barrel * (1.0 - 0.36 * sqr(xn));
          if (r > rShear * 1.95) continue;

          float axialEnv = smoothstep(-0.2, 0.32, xAlong) * exp(-safePow(xn * 1.22, 1.55)) * (1.0 - smoothstep(0.66, 0.99, xn));
          float shearNoise = sigValueNoise(vec2(xAlong * 1.95 - uTime * 22.0, atan(yz.y, yz.x) * 2.5)) * 0.65
                           + sigValueNoise(vec2(xAlong * 4.1 - uTime * 34.0, r * 3.2)) * 0.35;

          // Standing Prandtl-Meyer oblique X-shock crossings + incandescent Mach stem compression discs
          float cPhase = fract(cellRaw);
          float coneR = abs(cPhase - 0.5) * 2.0 * rShear * 0.80;
          float obliqueCone = exp(-sqr((r - coneR) / (0.068 + xn * 0.065)));
          float machPinch = sin(3.14159265 * cellRaw);
          float machStem = exp(-sqr(machPinch * 6.8)) * exp(-sqr(r / max(0.11, rShear * 0.24)));
          float diamondDecay = exp(-xAlong * (0.12 / max(0.45, thrust * 0.78)));

          // Translucent electric blue-violet CH/C2 ionization cone + restrained outer amber shear highlight
          float coreMask = exp(-sqr(r / max(0.14, rShear * 0.62))) * (0.58 + 0.42 * shearNoise);
          float outerIon = exp(-sqr((r - rShear * 0.68) / (0.24 + xn * 0.14))) * (0.45 + 0.55 * shearNoise);
          float shearShell = exp(-sqr((r - rShear * (0.86 + (shearNoise - 0.5) * 0.18)) / (0.12 + xn * 0.10)))
                           * (0.40 + 0.60 * shearNoise);

          // Traveling transients64 reheat shockwave expansion rings moving leftward (-X)
          float pulseRing = smoothstep(0.22, 0.88, specTr + uFastTransient * 0.24)
                          * exp(-sqr((r - rShear * (0.94 + 0.28 * specTr)) / 0.14))
                          * (0.35 + 0.65 * specAmp);

          vec3 stepCol = chRadicalCol * (coreMask * 0.38 + obliqueCone * diamondDecay * 0.72)
                       + violetIonCol * (outerIon * 0.34)
                       + coreIonCol * (machStem * diamondDecay * (2.25 + uPunchGroove * 0.75 + uDownbeatPulse * 0.50) + obliqueCone * diamondDecay * 0.58)
                       + shearAmberCol * (machStem * diamondDecay * 0.28 + shearShell * (0.10 + 0.14 * xn) + pulseRing * 0.32);

          accum += stepCol * axialEnv * (0.24 + thrust * 0.58) * dt;
        }

        // Smooth asymptotic HDR compression prevents additive core whiteout (0% whiteoutPct)
        vec3 plume = accum / (vec3(1.0) + accum * 0.46);
        plume = applyLuminanceTint(plume * 1.42, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(plume), 1.0);
      }
    `,
  }));
  const plumeMesh = new THREE.Mesh(plumeGeo, plumeMat);
  plumeMesh.position.set(plumeCenterX, NOZZLE_Y, NOZZLE_Z);
  plumeMesh.frustumCulled = false;
  plumeMesh.renderOrder = 4;
  scene.add(plumeMesh);

  // --- Draw 5: 65,536 (12,288 soft) GPU Supersonic Ember Micro-Sparks ---
  const ePos = new Float32Array(EMBER_COUNT * 3);
  const eSeed = new Float32Array(EMBER_COUNT * 4);
  const eRng = mulberry32(0x41a7e29d);
  for (let i = 0; i < EMBER_COUNT; i++) {
    ePos[i * 3] = 0;
    ePos[i * 3 + 1] = 0;
    ePos[i * 3 + 2] = 0;
    eSeed[i * 4] = eRng();       // life phase
    eSeed[i * 4 + 1] = eRng();   // azimuth angle
    eSeed[i * 4 + 2] = eRng();   // radial shear weight
    eSeed[i * 4 + 3] = eRng();   // speed / size / temp
  }
  const emberGeo = track(new THREE.BufferGeometry());
  emberGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
  emberGeo.setAttribute('aEmberSeed', new THREE.BufferAttribute(eSeed, 4));
  const emberMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: shared,
    vertexShader: `
      in vec4 aEmberSeed;
      uniform float uTime;
      uniform float uAfterburnerThrust;
      uniform float uPlumeLength;
      uniform float uExitRadius;
      uniform float uFastTransient;
      uniform float uPixelRatio;
      out float vLife;
      out float vTemp;
      ${GLSL3_SIG_SAFETY}
      void main() {
        float thrust = clamp(safeFloat(uAfterburnerThrust, 1.0), 0.2, 2.0);
        float pLen = clamp(safeFloat(uPlumeLength, 14.2), 5.5, 19.6);
        float life = fract(aEmberSeed.x + uTime * (1.25 + aEmberSeed.w * 1.45) * (0.55 + thrust * 0.45));
        float xAlong = life * (pLen * (0.95 + aEmberSeed.w * 0.35));
        float ang = aEmberSeed.y * 6.2831853 + life * (aEmberSeed.z - 0.5) * 4.5;
        float r = uExitRadius * (0.45 + 0.55 * aEmberSeed.z) * (1.0 + life * 0.85) + sin(uTime * 16.0 + aEmberSeed.x * 40.0) * 0.14 * life;
        vec3 wp = vec3(
          ${NOZZLE_EXIT_X.toFixed(2)} - xAlong,
          ${NOZZLE_Y.toFixed(2)} + sin(ang) * r,
          ${NOZZLE_Z.toFixed(2)} + cos(ang) * r
        );
        vec4 mv = modelViewMatrix * vec4(wp, 1.0);
        float dist = max(2.0, -mv.z);
        gl_PointSize = clamp((5.2 + aEmberSeed.w * 8.5 + uFastTransient * 3.5) * uPixelRatio / dist, 0.78, 2.9);
        vLife = life;
        vTemp = (1.0 - life) * (0.55 + 0.45 * aEmberSeed.w) * (0.65 + thrust * 0.35);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      in float vLife;
      in float vTemp;
      uniform float uIsSoft;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      out vec4 fragColor;
      ${GLSL3_SIG_SAFETY}
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float core = exp(-(sqr(c.x) + sqr(c.y)) * 22.0);
        float fade = smoothstep(0.0, 0.08, vLife) * (1.0 - smoothstep(0.45, 1.0, vLife));
        vec3 col = mix(vec3(0.95, 0.24, 0.04), vec3(1.55, 1.12, 0.62), smoothstep(0.25, 0.90, vTemp));
        float gain = uIsSoft > 0.5 ? 0.56 : 0.22;
        col = applyLuminanceTint(col * core * fade * gain, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const emberPoints = new THREE.Points(emberGeo, emberMat);
  emberPoints.frustumCulled = false;
  emberPoints.renderOrder = 5;
  scene.add(emberPoints);

  // --- Draw 6: Test-Bay Steel-Concrete Deck w/ Analytical Plume Specular Reflection ---
  const deckGeo = track(new THREE.PlaneGeometry(98, 24));
  deckGeo.rotateX(-PI * 0.5);
  const deckMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: shared,
    vertexShader: `
      out vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      out vec4 fragColor;
      uniform float uAfterburnerThrust;
      uniform float uPlumeLength;
      uniform float uShockSpacing;
      uniform float uDownbeatPulse;
      uniform float uStageRig;
      uniform float uKeyHue;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}
      void main() {
        float thrust = clamp(safeFloat(uAfterburnerThrust, 1.0), 0.2, 2.0);
        vec2 p = vWorldPos.xz;
        float dist = length(cameraPosition - vWorldPos);

        // Pre-fold AA drainage grating / concrete expansion joints
        vec2 tc = p * 0.42;
        vec2 tile = abs(fract(tc - 0.5) - 0.5);
        vec2 fw = max(vec2(0.004), vec2(length(vec2(dFdx(tc.x), dFdy(tc.x))), length(vec2(dFdx(tc.y), dFdy(tc.y)))));
        float seam = max(1.0 - smoothstep(0.0, fw.x * 1.45, tile.x), 1.0 - smoothstep(0.0, fw.y * 1.45, tile.y))
                   * (1.0 - smoothstep(0.28, 0.72, max(fw.x, fw.y)));

        float grain = sigFbm3(p * 0.9);
        vec3 base = vec3(0.005, 0.007, 0.011) + vec3(0.005, 0.007, 0.012) * grain - vec3(0.003) * seam;

        // Analytical horizontal Mach-diamond specular streak directly below the supersonic plume
        float xAlong = ${NOZZLE_EXIT_X.toFixed(2)} - p.x;
        float xn = clamp(xAlong / max(1.0, uPlumeLength), 0.0, 1.0);
        float inSpan = smoothstep(-0.6, 0.4, xAlong) * (1.0 - smoothstep(0.80, 1.08, xn));
        float diamondWave = 0.45 + 0.55 * sqr(cos(3.14159265 * (xAlong / max(0.8, uShockSpacing))));
        float streakZ = exp(-sqr((p.y + 0.2) / 3.8));
        vec3 reflCol = mix(vec3(0.24, 0.56, 1.38), vec3(0.55, 0.34, 1.18), xn * 0.85);
        if (uStageRig > 0.5 && uStageRig < 1.5) reflCol = mix(vec3(1.15, 0.76, 0.30), vec3(1.25, 0.48, 0.10), xn);
        reflCol = rotateHue(reflCol, uKeyHue * 0.18, 0.20);

        vec3 col = base + reflCol * inSpan * streakZ * diamondWave * (0.20 + thrust * 0.24 + uDownbeatPulse * 0.08) * (1.0 - seam * 0.4);
        float wallFade = 1.0 - smoothstep(-11.5, -7.0, vWorldPos.z);
        float haze = 1.0 - exp(-sqr(dist * 0.018));
        col = mix(col, vec3(0.003, 0.005, 0.010), clamp(max(haze * 0.82, wallFade * 0.96), 0.0, 1.0));
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.position.set(0.0, FLOOR_Y, -3.5);
  deckMesh.renderOrder = 1;
  scene.add(deckMesh);

  return {
    id: 'skunkworks-mach-plume',
    tier: SCALE_TIERS.TIER_3_OPTICAL,
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 40,
    vFovDeg: 40,
    exposure: 0.94,
    chromatic: 0.0009,
    vignette: 0.26,
    grain: 0.009,
    anamorphic: 0.18,
    anamorphicTint: 0x7dd3fc,
    bloom: { strength: 0.26, radius: 0.24, threshold: 1.38 },
    initialTime: 1.6,
    cameraConfig: { baseDist: 17.5, heroHalfWidth: 14.5, margin: 1.06, minFactor: 0.85, maxFactor: 1.48 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'skunkworks-mach-plume',
      drawCalls: 6,
      nozzleExitX: NOZZLE_EXIT_X,
      petalCount: PETAL_COUNT,
      emberCount: EMBER_COUNT,
      raySteps: RAY_STEPS,
      afterburnerThrust: macroThrust,
      nozzlePressureRatio: macroNpr,
      schlierenShimmer: macroSchlieren,
      shockSpacing: shared.uShockSpacing.value,
      plumeLength: shared.uPlumeLength.value,
      nozzleDilation: shared.uNozzleDilation.value,
      usesRaymarching: true,
      usesPreFoldAA: true,
      stationaryCamera: true,
      cornerCrtProp: false,
    }),
    warmup() {},
    preRender() {},
    update(opts = {}) {
      const s = dsp.update(opts.ballistics, opts.audioData, opts.dt);
      const tintStr = resolveTint(opts);
      const mv = opts?.macros || getMacroValues('cin3d-skunkworks-mach-plume');
      macroThrust = clamp(Number.isFinite(mv.afterburnerThrust) ? mv.afterburnerThrust : 1.0, 0.2, 2.0);
      macroNpr = clamp(Number.isFinite(mv.nozzlePressureRatio) ? mv.nozzlePressureRatio : 1.0, 0.5, 1.8);
      macroSchlieren = clamp(Number.isFinite(mv.schlierenShimmer) ? mv.schlierenShimmer : 1.0, 0.0, 2.0);

      const subBass = clamp01(opts.ballistics?.subBass ?? s.bass);
      const ev = evaluateSkunkworksMachPlume({
        axialDist: 2.0,
        radialDist: 0.0,
        nozzlePressureRatio: macroNpr,
        afterburnerThrust: macroThrust,
        subBass,
        punchGroove: s.punchGroove,
        transient: s.fastTransient,
        time: s.time,
      });

      shared.uAfterburnerThrust.value = macroThrust;
      shared.uNozzlePressureRatio.value = macroNpr;
      shared.uSchlierenShimmer.value = macroSchlieren;
      shared.uNozzleDilation.value = ev.nozzleDilation;
      shared.uPlumeLength.value = ev.plumeLength;
      shared.uShockSpacing.value = ev.shockSpacing;
      shared.uExitRadius.value = ev.exitRadius;
      shared.uSubBass.value = subBass;

      syncSharedSignatureUniforms(shared, s, opts.stageRig ?? 0, _tintColor, tintStr, opts.pixelRatio ?? 1);

      if (opts.camera) {
        const framing = computeSignatureCameraFraming(opts.aspect ?? 16 / 9, {
          heroHalfWidth: 14.5,
          heroHalfHeight: 4.8,
          vFovDeg: 40,
          margin: 1.06,
          minDist: 16.0,
          maxDist: 26.5,
        });
        // Stationary Studio Camera Lock (strictly a function of aspect only)
        opts.camera.position.set(0.0, 0.65, framing.distance);
        _lookTarget.set(0.0, 0.25, -2.0);
        opts.camera.lookAt(_lookTarget);
      }
      return {
        anamorphic: 0.14 + (s.downbeatPulse * 0.10 + s.fastTransient * 0.08) * macroThrust,
        schlierenStrength: 0.0022 * macroSchlieren * (0.55 + 0.45 * macroThrust),
        schlierenAxisY: 0.50,
        shockStrength: s.fastTransient * 0.03 * macroThrust,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// PURE-JS EVALUATOR 6: LOZANO VOICE ARRAY (64-BEACON MIE SEARCHLIGHT AMPHITHEATER)
// ============================================================================
/**
 * Deterministic pure-JS analytical twin of Rafael Lozano-Hemmer inspired
 * `lozano-voice-array` projector pitch, Mie haze scattering, beam divergence,
 * and vocal-formant (300 Hz - 3.4 kHz, bins 24..48) weighting.
 */
export function evaluateLozanoSearchlightBeam({
  beamIndex = 0,
  bandValue = 0.4,
  transient = 0.0,
  formantEnergy = 0.4,
  atriumHazeDensity = 1.0,
  beamApertureFocus = 1.0,
  formantElevationSpan = 1.0,
  axialDist = 0.5,
} = {}) {
  const idx = clamp(Math.floor(Number.isFinite(beamIndex) ? beamIndex : 0), 0, 63);
  const b = clamp01(bandValue);
  const tr = clamp01(transient);
  const fm = clamp01(formantEnergy);
  const haze = clamp(Number.isFinite(atriumHazeDensity) ? atriumHazeDensity : 1.0, 0.2, 2.0);
  const focus = clamp(Number.isFinite(beamApertureFocus) ? beamApertureFocus : 1.0, 0.4, 1.8);
  const elevSpan = clamp(Number.isFinite(formantElevationSpan) ? formantElevationSpan : 1.0, 0.3, 1.8);
  const distNorm = clamp01(axialDist);

  // Vocal formant emphasis peaks across 300 Hz – 3.4 kHz (~bins 24..48 of 64 log bands)
  const formantWeight = Math.exp(-((idx - 35.5) * (idx - 35.5)) / 185.0);
  const drive = clamp(b * 0.65 + tr * 0.48 + fm * (0.35 + 0.55 * formantWeight), 0.0, 1.6);

  // Tilt inward from straight vertical (+Y): quiet beams poise upright, resonant/formant beams fan across atrium
  const elevationRad = clamp((0.10 + (0.28 * drive + 0.16 * formantWeight * fm) * elevSpan), 0.06, 0.92);
  // Higher focus narrows divergence into a tight collimated blade
  const halfAngleRad = clamp(0.068 / Math.pow(focus, 0.85) * (1.0 + 0.20 * (1.0 - Math.min(1.0, drive))), 0.025, 0.16);
  const beamWidth = Math.max(0.08, 0.14 + distNorm * 26.0 * Math.tan(halfAngleRad));
  const attenuation = Math.exp(-distNorm * (0.95 + haze * 0.55));
  const hazeScatter = clamp(haze * (0.28 + 0.72 * attenuation), 0.0, 2.5);
  const intensity = clamp((0.10 + drive * 0.85) * (0.38 + 0.62 * hazeScatter) * (0.65 + 0.35 * focus), 0.0, 2.8);
  const dispersionOffset = clamp((0.004 + (1.0 - Math.min(1.0, (focus - 0.4) / 1.4)) * 0.012) * (0.5 + 0.5 * distNorm), 0.002, 0.028);

  return {
    elevationRad: Number.isFinite(elevationRad) ? elevationRad : 0.2,
    halfAngleRad: Number.isFinite(halfAngleRad) ? halfAngleRad : 0.06,
    beamWidth: Number.isFinite(beamWidth) ? beamWidth : 0.8,
    intensity: Number.isFinite(intensity) ? intensity : 0.2,
    hazeScatter: Number.isFinite(hazeScatter) ? hazeScatter : 0.5,
    dispersionOffset: Number.isFinite(dispersionOffset) ? dispersionOffset : 0.008,
    formantWeight: Number.isFinite(formantWeight) ? formantWeight : 0.5,
  };
}

// ============================================================================
// SCENE 6: LOZANO VOICE ARRAY (`cin3d-lozano-voice-array`) — 5 Draws + Mirror
// ============================================================================
export function buildLozanoVoiceArrayScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  const BEACON_COUNT = 64;
  const FLOOR_Y = -2.2;
  const ARC_CENTER_Z = -1.2;
  const ARC_RADIUS = 13.2;

  scene.background = new THREE.Color(0x000103);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createSignatureDspPack());
  const shared = createSharedSignatureUniforms(dsp, isSoft);
  shared.uAtriumHazeDensity = { value: 1.0 };
  shared.uBeamApertureFocus = { value: 1.0 };
  shared.uFormantElevationSpan = { value: 1.0 };
  shared.uFormantEnergy = { value: 0.25 };

  let macroHaze = 1.0;
  let macroFocus = 1.0;
  let macroElevSpan = 1.0;

  // Shared GLSL3 pitch equation so housings, emitter lenses, and light blades stay 100% locked
  const GLSL_LOZANO_PITCH = `
  float lozanoFormantWeight(float idx) {
    return exp(-sqr((idx - 35.5) / 13.6));
  }
  float lozanoPitchRad(float idx, float bandVal, float trVal, float formantEnergy, float elevSpan) {
    float fw = lozanoFormantWeight(idx);
    float drive = clamp(bandVal * 0.65 + trVal * 0.48 + formantEnergy * (0.35 + 0.55 * fw), 0.0, 1.6);
    float span = clamp(safeFloat(elevSpan, 1.0), 0.3, 1.8);
    return clamp(0.10 + (0.28 * drive + 0.16 * fw * formantEnergy) * span, 0.06, 0.92);
  }
  `;

  // --- Planar Mirror Reflection (up to 2560x1440 on 5K 16:9 / 640x360 soft) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: FLOOR_Y,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  // --- Draw 1: Dark-Anodized Semicircular Amphitheater Rotunda Curtain Wall ---
  const rotundaGeo = track(new THREE.CylinderGeometry(19.5, 19.5, 28.0, 96, 1, true, PI * 0.52, PI * 0.96));
  rotundaGeo.scale(-1, 1, 1); // Render inside surface cleanly without BackSide overhead
  const rotundaMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: shared,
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
      uniform float uAtriumHazeDensity;
      uniform float uFormantEnergy;
      uniform float uDownbeatPulse;
      uniform float uStageRig;
      uniform float uKeyHue;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      void main() {
        float haze = clamp(safeFloat(uAtriumHazeDensity, 1.0), 0.2, 2.0);
        // Vertical fluted dark anodized concrete fins (pre-fold derivative AA)
        float finCoord = atan(vWorldPos.x, -vWorldPos.z) * 44.0;
        float fw = max(1e-4, length(vec2(dFdx(finCoord), dFdy(finCoord))));
        float fin = (0.5 + 0.5 * sin(finCoord * 6.2831853)) * (1.0 - smoothstep(0.28, 0.72, fw));

        float bandY = exp(-sqr((vUv.y - 0.14) / 0.28));
        vec3 base = vec3(0.0007, 0.0012, 0.0024) + vec3(0.0016, 0.0024, 0.0042) * fin;
        vec3 bounceTint = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(0.18, 0.11, 0.05)
          : vec3(0.04, 0.11, 0.20);
        bounceTint = rotateHue(bounceTint, uKeyHue * 0.22, 0.25);
        vec3 col = base + bounceTint * bandY * haze * (0.032 + uFormantEnergy * 0.055 + uDownbeatPulse * 0.040);
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const rotundaMesh = new THREE.Mesh(rotundaGeo, rotundaMat);
  rotundaMesh.position.set(0.0, FLOOR_Y + 13.8, ARC_CENTER_Z);
  rotundaMesh.renderOrder = 0;
  scene.add(rotundaMesh);

  // Precompute semicircular 64-beacon transforms facing inward toward focal axis (0, FLOOR_Y, 4.0)
  const beaconPosX = new Float32Array(BEACON_COUNT);
  const beaconPosZ = new Float32Array(BEACON_COUNT);
  const beaconYaw = new Float32Array(BEACON_COUNT);
  const beaconIdxAttr = new Float32Array(BEACON_COUNT);
  for (let i = 0; i < BEACON_COUNT; i++) {
    const t = i / (BEACON_COUNT - 1);
    const arcAng = (t * 2.0 - 1.0) * 1.18; // -67.6° .. +67.6°
    const rad = ARC_RADIUS + (i & 1) * 0.52;
    const bx = Math.sin(arcAng) * rad;
    const bz = ARC_CENTER_Z - Math.cos(arcAng) * rad;
    beaconPosX[i] = bx;
    beaconPosZ[i] = bz;
    // Rotate +Z local face inward toward (0, FLOOR_Y, 4.2)
    beaconYaw[i] = Math.atan2(-bx, 4.2 - bz);
    beaconIdxAttr[i] = i;
  }

  // --- Draw 2: 64 Instanced Precision Xenon/LED Optical Projector Housings ---
  const studioPmremEnvLoz = getStudioSoftboxEnvMap(options.renderer);
  if (studioPmremEnvLoz) {
    scene.environment = studioPmremEnvLoz;
    scene.environmentIntensity = 1.35;
  }
  const basePed = new THREE.CylinderGeometry(0.24, 0.30, 0.24, 48);
  basePed.translate(0, 0.12, 0);
  const yokeL = createChamferedBoxGeometry(0.06, 0.58, 0.12, 0.012, 2);
  yokeL.translate(-0.22, 0.44, 0);
  const yokeR = createChamferedBoxGeometry(0.06, 0.58, 0.12, 0.012, 2);
  yokeR.translate(0.22, 0.44, 0);
  const barrel = new THREE.CylinderGeometry(0.18, 0.20, 0.56, 64);
  barrel.translate(0, 0.08, 0);
  const shroud = createMachinedRingGeometry(0.16, 0.22, 0.065, 0.012, 64);
  shroud.translate(0, 0.36, 0);

  // part = 0: stationary yoke/pedestal, part = 1: pitching barrel/shroud (pivots around y = 0.62)
  const housingGeo = track(mergeTaggedParts([
    { geometry: basePed, part: 0.0 },
    { geometry: yokeL, part: 0.0 },
    { geometry: yokeR, part: 0.0 },
    { geometry: barrel, part: 1.0 },
    { geometry: shroud, part: 1.0 },
  ]));
  housingGeo.setAttribute('aBeaconIdx', new THREE.InstancedBufferAttribute(beaconIdxAttr, 1));

  const housingMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: shared,
    vertexShader: `
      in float aPart;
      in float aBeaconIdx;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uFormantEnergy;
      uniform float uFormantElevationSpan;
      out vec3 vWorldPos;
      out vec3 vNormalW;
      out float vPart;
      out float vIdx;
      ${GLSL3_SIG_SAFETY}
      ${GLSL_LOZANO_PITCH}
      void main() {
        float uBand = (aBeaconIdx + 0.5) / 64.0;
        vec3 sp = texture(uAudioSpectrumTex, vec2(uBand, 0.5)).rgb;
        float pitch = lozanoPitchRad(aBeaconIdx, sp.r, sp.b, uFormantEnergy, uFormantElevationSpan);

        vec3 lp = position;
        vec3 ln = normal;
        if (aPart > 0.5) {
          // Pitch barrel around yoke trunnion (local +Z inward tilt)
          float cp = cos(pitch);
          float spn = sin(pitch);
          lp = vec3(lp.x, lp.y * cp - lp.z * spn + 0.62, lp.y * spn + lp.z * cp);
          ln = vec3(ln.x, ln.y * cp - ln.z * spn, ln.y * spn + ln.z * cp);
        }
        vec4 wp = modelMatrix * instanceMatrix * vec4(lp, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = safeNormalize(mat3(modelMatrix) * (mat3(instanceMatrix) * ln), vec3(0.0, 1.0, 0.0));
        vPart = aPart;
        vIdx = aBeaconIdx;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vNormalW;
      in float vPart;
      in float vIdx;
      out vec4 fragColor;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uStageRig;
      uniform float uKeyHue;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      void main() {
        vec3 N = safeNormalize(vNormalW, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float fresnel = 0.06 + 0.94 * safePow(1.0 - clamp(dot(N, V), 0.02, 1.0), 3.6);
        vec3 sp = texture(uAudioSpectrumTex, vec2((vIdx + 0.5) / 64.0, 0.5)).rgb;

        vec3 base = vPart > 0.5 ? vec3(0.024, 0.028, 0.036) : vec3(0.015, 0.018, 0.024);
        vec3 L = safeNormalize(vec3(0.0, 0.88, 0.45), vec3(0.0, 1.0, 0.0));
        float diff = 0.28 + 0.72 * max(0.0, dot(N, L));
        vec3 col = base * diff + vec3(0.28, 0.36, 0.48) * fresnel * 0.26;
        // Subtle anodized collar glint proportional to beacon audio drive
        vec3 accent = uStageRig > 0.5 && uStageRig < 1.5 ? vec3(1.15, 0.74, 0.32) : vec3(0.32, 0.76, 1.15);
        accent = rotateHue(accent, uKeyHue * 0.25, 0.25);
        col += accent * fresnel * (0.04 + sp.r * 0.14 + sp.b * 0.12) * vPart;
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const housingMesh = new THREE.InstancedMesh(housingGeo, housingMat, BEACON_COUNT);
  for (let i = 0; i < BEACON_COUNT; i++) {
    _vecA.set(beaconPosX[i], FLOOR_Y, beaconPosZ[i]);
    _eulerA.set(0, beaconYaw[i], 0);
    _quatA.setFromEuler(_eulerA);
    _scaleV.set(1, 1, 1);
    _mat4.compose(_vecA, _quatA, _scaleV);
    housingMesh.setMatrixAt(i, _mat4);
  }
  housingMesh.instanceMatrix.needsUpdate = true;
  housingMesh.frustumCulled = false;
  housingMesh.renderOrder = 2;
  track(housingMesh);
  scene.add(housingMesh);

  // --- Draw 3: 64 Instanced Emitter Optical Lenses ---
  const lensGeo = track(new THREE.CircleGeometry(0.165, 16));
  lensGeo.rotateX(-PI * 0.5);
  lensGeo.translate(0, 0.365, 0);
  lensGeo.setAttribute('aBeaconIdx', new THREE.InstancedBufferAttribute(beaconIdxAttr, 1));
  const lensMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: shared,
    vertexShader: `
      in float aBeaconIdx;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uFormantEnergy;
      uniform float uFormantElevationSpan;
      out float vBand;
      out float vTr;
      out float vIdx;
      out vec2 vUv;
      ${GLSL3_SIG_SAFETY}
      ${GLSL_LOZANO_PITCH}
      void main() {
        vUv = uv;
        vIdx = aBeaconIdx;
        vec3 sp = texture(uAudioSpectrumTex, vec2((aBeaconIdx + 0.5) / 64.0, 0.5)).rgb;
        vBand = sp.r;
        vTr = sp.b;
        float pitch = lozanoPitchRad(aBeaconIdx, sp.r, sp.b, uFormantEnergy, uFormantElevationSpan);
        float cp = cos(pitch);
        float spn = sin(pitch);
        vec3 lp = vec3(position.x, position.y * cp - position.z * spn + 0.62, position.y * spn + position.z * cp);
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(lp, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in float vBand;
      in float vTr;
      in float vIdx;
      in vec2 vUv;
      out vec4 fragColor;
      uniform float uFormantEnergy;
      uniform float uStageRig;
      uniform float uKeyHue;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      ${GLSL_LOZANO_PITCH}
      void main() {
        float fw = lozanoFormantWeight(vIdx);
        float r = length(vUv - 0.5) * 2.0;
        float dome = exp(-sqr(r * 1.45));
        vec3 xenon = uStageRig > 0.5 && uStageRig < 1.5
          ? mix(vec3(1.15, 0.72, 0.28), vec3(1.45, 1.32, 1.08), dome)
          : mix(vec3(0.45, 0.84, 1.25), vec3(1.25, 1.38, 1.55), dome);
        xenon = rotateHue(xenon, uKeyHue * 0.22 + (vIdx / 64.0 - 0.5) * 0.08, 0.22);
        float gain = 0.24 + vBand * 1.05 + vTr * 0.85 + uFormantEnergy * fw * 0.55;
        vec3 col = applyLuminanceTint(xenon * dome * gain, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const lensMesh = new THREE.InstancedMesh(lensGeo, lensMat, BEACON_COUNT);
  for (let i = 0; i < BEACON_COUNT; i++) {
    _vecA.set(beaconPosX[i], FLOOR_Y, beaconPosZ[i]);
    _eulerA.set(0, beaconYaw[i], 0);
    _quatA.setFromEuler(_eulerA);
    _scaleV.set(1, 1, 1);
    _mat4.compose(_vecA, _quatA, _scaleV);
    lensMesh.setMatrixAt(i, _mat4);
  }
  lensMesh.instanceMatrix.needsUpdate = true;
  lensMesh.frustumCulled = false;
  lensMesh.renderOrder = 3;
  track(lensMesh);
  scene.add(lensMesh);

  // --- Draw 4: 64 Instanced Intersecting Volumetric Mie-Scattering Light Blades/Cones ---
  const BEAM_LEN = 26.0;
  const outerCone = new THREE.CylinderGeometry(0.72, 0.16, BEAM_LEN, 18, 1, true);
  outerCone.translate(0, BEAM_LEN * 0.5 + 0.36, 0);
  const innerCore = new THREE.CylinderGeometry(0.36, 0.09, BEAM_LEN, 12, 1, true);
  innerCore.translate(0, BEAM_LEN * 0.5 + 0.36, 0);
  // part = 0: outer Mie halo cone, part = 1: tight inner collimated xenon blade
  const beamGeo = track(mergeTaggedParts([
    { geometry: outerCone, part: 0.0 },
    { geometry: innerCore, part: 1.0 },
  ]));
  beamGeo.setAttribute('aBeaconIdx', new THREE.InstancedBufferAttribute(beaconIdxAttr, 1));

  const beamMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: shared,
    vertexShader: `
      in float aPart;
      in float aBeaconIdx;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uFormantEnergy;
      uniform float uBeamApertureFocus;
      uniform float uFormantElevationSpan;
      out vec3 vWorldPos;
      out vec3 vNormalW;
      out float vAlong;
      out float vPart;
      out float vBand;
      out float vTr;
      out float vIdx;
      ${GLSL3_SIG_SAFETY}
      ${GLSL_LOZANO_PITCH}
      void main() {
        vec3 sp = texture(uAudioSpectrumTex, vec2((aBeaconIdx + 0.5) / 64.0, 0.5)).rgb;
        float pitch = lozanoPitchRad(aBeaconIdx, sp.r, sp.b, uFormantEnergy, uFormantElevationSpan);
        float focus = clamp(safeFloat(uBeamApertureFocus, 1.0), 0.4, 1.8);
        float along = clamp((position.y - 0.36) / ${BEAM_LEN.toFixed(1)}, 0.0, 1.0);

        // Beam divergence scales inversely with beamApertureFocus (collimated razor blade vs broad flood cone)
        float spreadMul = 1.0 / safePow(focus, 0.85);
        vec3 lp = position;
        lp.xz *= mix(1.0, spreadMul, along);

        float cp = cos(pitch);
        float spn = sin(pitch);
        lp = vec3(lp.x, lp.y * cp - lp.z * spn + 0.62, lp.y * spn + lp.z * cp);
        vec3 ln = vec3(normal.x, normal.y * cp - normal.z * spn, normal.y * spn + normal.z * cp);

        vec4 wp = modelMatrix * instanceMatrix * vec4(lp, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = safeNormalize(mat3(modelMatrix) * (mat3(instanceMatrix) * ln), vec3(0.0, 0.0, 1.0));
        vAlong = along;
        vPart = aPart;
        vBand = sp.r;
        vTr = sp.b;
        vIdx = aBeaconIdx;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vNormalW;
      in float vAlong;
      in float vPart;
      in float vBand;
      in float vTr;
      in float vIdx;
      out vec4 fragColor;

      uniform float uChroma[12];
      uniform float uTime;
      uniform float uAtriumHazeDensity;
      uniform float uBeamApertureFocus;
      uniform float uFormantEnergy;
      uniform float uDownbeatPulse;
      uniform float uStageRig;
      uniform float uKeyHue;
      uniform float uIsSoft;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}
      ${GLSL3_SIG_CHROMA}
      ${GLSL_LOZANO_PITCH}

      void main() {
        float haze = clamp(safeFloat(uAtriumHazeDensity, 1.0), 0.2, 2.0);
        float focus = clamp(safeFloat(uBeamApertureFocus, 1.0), 0.4, 1.8);
        float fw = lozanoFormantWeight(vIdx);
        vec3 N = safeNormalize(vNormalW, vec3(0.0, 0.0, 1.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        // Smooth radial volumetric beam falloff (zero hard cylinder card edges!)
        float radial = safePow(ndv, vPart > 0.5 ? 2.65 : 2.25);

        // Drifting theater haze turbulence pockets floating through beams
        float smoke = 0.62 + 0.38 * sigFbm3(vec2(vWorldPos.x * 0.20 + uTime * 0.14, vWorldPos.y * 0.16 - uTime * 0.09));
        float axialFade = smoothstep(0.0, 0.05, vAlong) * exp(-vAlong * (1.15 + haze * 0.35));

        // Chromatic edge dispersion driven by pitch-class chroma12 + stageRig
        float ch = sampleChroma(int(mod(vIdx, 12.0)));
        vec3 coreCol = vec3(0.84, 0.94, 1.12);
        vec3 edgeTint = hsvToRgb(fract(0.54 + (vIdx / 64.0) * 0.18 + uKeyHue * 0.25), 0.58, 1.05);
        if (uStageRig > 0.5 && uStageRig < 1.5) {
          coreCol = vec3(1.18, 0.98, 0.72);
          edgeTint = vec3(1.12, 0.62, 0.22);
        } else if (uStageRig > 1.5 && uStageRig < 2.5) {
          coreCol = vec3(0.82, 1.08, 1.18);
          edgeTint = vec3(0.24, 0.88, 0.92);
        }
        float fringe = 1.0 - smoothstep(0.15, 0.72, ndv);
        vec3 beamCol = mix(coreCol, edgeTint, clamp(fringe * (0.48 + ch * 0.35) + (1.0 - vPart) * 0.28, 0.0, 0.85));

        float energy = 0.16 + vBand * 0.88 + vTr * 0.72 + uFormantEnergy * fw * 0.45 + uDownbeatPulse * 0.14;
        // Tight anti-whiteout gain calibration across 64 crossing beams
        float layerGain = vPart > 0.5 ? 0.118 : 0.024;
        float softScale = uIsSoft > 0.5 ? 1.15 : 1.0;
        float intensity = radial * axialFade * smoke * energy * haze * (0.70 + 0.30 * focus) * layerGain * softScale;
        vec3 col = applyLuminanceTint(beamCol * intensity, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const beamMesh = new THREE.InstancedMesh(beamGeo, beamMat, BEACON_COUNT);
  for (let i = 0; i < BEACON_COUNT; i++) {
    _vecA.set(beaconPosX[i], FLOOR_Y, beaconPosZ[i]);
    _eulerA.set(0, beaconYaw[i], 0);
    _quatA.setFromEuler(_eulerA);
    _scaleV.set(1, 1, 1);
    _mat4.compose(_vecA, _quatA, _scaleV);
    beamMesh.setMatrixAt(i, _mat4);
  }
  beamMesh.instanceMatrix.needsUpdate = true;
  beamMesh.frustumCulled = false;
  beamMesh.renderOrder = 4;
  track(beamMesh);
  scene.add(beamMesh);

  // --- Draw 5: 2560x1440 Wet-Obsidian Planar Mirror Floor (createPlanarReflection) ---
  const floorGeo = track(new THREE.PlaneGeometry(88, 60));
  floorGeo.rotateX(-PI * 0.5);
  const floorUniforms = {
    ...shared,
    tReflection: { value: planarRefl.texture },
    uTextureMatrix: { value: planarRefl.textureMatrix },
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
      uniform sampler2D tReflection;
      uniform float uAtriumHazeDensity;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_SIG_SAFETY}
      ${GLSL3_SIG_NOISE2D}
      void main() {
        vec2 p = vWorldPos.xz;
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));
        float dist = length(cameraPosition - vWorldPos);

        // Pre-fold AA honed wet-obsidian slab seams
        vec2 tc = p * 0.32;
        vec2 tile = abs(fract(tc - 0.5) - 0.5);
        vec2 fw = max(vec2(0.004), vec2(length(vec2(dFdx(tc.x), dFdy(tc.x))), length(vec2(dFdx(tc.y), dFdy(tc.y)))));
        float joint = max(1.0 - smoothstep(0.0, fw.x * 1.45, tile.x), 1.0 - smoothstep(0.0, fw.y * 1.45, tile.y))
                    * (1.0 - smoothstep(0.28, 0.68, max(fw.x, fw.y)));

        float nX = sigValueNoise(p * 0.78) - 0.5;
        float nZ = sigValueNoise(p * 0.78 + vec2(3.9, 8.7)) - 0.5;
        vec3 N = safeNormalize(vec3(nX * 0.020, 1.0, nZ * 0.020), vec3(0.0, 1.0, 0.0));

        vec2 projUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
        vec2 reflUv = clamp(projUv + N.xz * 0.022, vec2(0.002), vec2(0.998));
        vec3 refl = safeVec3(texture(tReflection, reflUv).rgb);
        vec3 reflB = 0.5 * (
          safeVec3(texture(tReflection, clamp(reflUv + vec2(0.0, 0.0032), vec2(0.002), vec2(0.998))).rgb) +
          safeVec3(texture(tReflection, clamp(reflUv - vec2(0.0, 0.0032), vec2(0.002), vec2(0.998))).rgb)
        );
        refl = mix(refl, reflB, 0.30);

        float ndv = clamp(dot(N, V), 0.02, 1.0);
        float fresnel = 0.05 + 0.95 * safePow(1.0 - ndv, 4.0);
        vec3 obsidianBase = vec3(0.0008, 0.0014, 0.0030) + vec3(0.0020, 0.0030, 0.0052) * joint;
        vec3 col = obsidianBase + refl * (0.28 + 0.56 * fresnel) * (1.0 - joint * 0.32);

        float fogFactor = 1.0 - exp(-sqr(dist * (0.015 + uAtriumHazeDensity * 0.003)));
        col = mix(col, vec3(0.0005, 0.0010, 0.0025), clamp(fogFactor * 0.85, 0.0, 0.92));
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = FLOOR_Y;
  floorMesh.renderOrder = 1;
  scene.add(floorMesh);

  return {
    id: 'lozano-voice-array',
    tier: SCALE_TIERS.TIER_3_OPTICAL,
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 44,
    vFovDeg: 44,
    exposure: 0.88,
    chromatic: 0.0008,
    vignette: 0.24,
    grain: 0.008,
    anamorphic: 0.14,
    anamorphicTint: 0x93c5fd,
    bloom: { strength: 0.22, radius: 0.24, threshold: 1.42 },
    initialTime: 1.6,
    cameraConfig: { baseDist: 16.5, heroHalfWidth: 14.5, margin: 1.06, minFactor: 0.85, maxFactor: 1.48 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'lozano-voice-array',
      drawCalls: 5,
      beaconCount: BEACON_COUNT,
      atriumHazeDensity: macroHaze,
      beamApertureFocus: macroFocus,
      formantElevationSpan: macroElevSpan,
      formantEnergy: shared.uFormantEnergy.value,
      usesPlanarReflection: true,
      usesRaymarching: false,
      usesPreFoldAA: true,
      stationaryCamera: true,
      cornerCrtProp: false,
    }),
    warmup() {},
    preRender(r, cam, { qualityTier = 0, isSoftwareGl = false } = {}) {
      planarRefl.render(r, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
    },
    update(opts = {}) {
      const s = dsp.update(opts.ballistics, opts.audioData, opts.dt);
      const tintStr = resolveTint(opts);
      const mv = opts?.macros || getMacroValues('cin3d-lozano-voice-array');
      macroHaze = clamp(Number.isFinite(mv.atriumHazeDensity) ? mv.atriumHazeDensity : 1.0, 0.2, 2.0);
      macroFocus = clamp(Number.isFinite(mv.beamApertureFocus) ? mv.beamApertureFocus : 1.0, 0.4, 1.8);
      macroElevSpan = clamp(Number.isFinite(mv.formantElevationSpan) ? mv.formantElevationSpan : 1.0, 0.3, 1.8);

      // Compute vocal-formant mid-band energy (300 Hz – 3.4 kHz, ~bins 24..48) zero-GC
      let formantSum = 0.0;
      for (let i = 24; i <= 48; i++) formantSum += dsp.bands64[i];
      const formantEnergy = clamp01(formantSum / 25.0);

      shared.uAtriumHazeDensity.value = macroHaze;
      shared.uBeamApertureFocus.value = macroFocus;
      shared.uFormantElevationSpan.value = macroElevSpan;
      shared.uFormantEnergy.value = formantEnergy;

      syncSharedSignatureUniforms(shared, s, opts.stageRig ?? 0, _tintColor, tintStr, opts.pixelRatio ?? 1);

      if (opts.camera) {
        const framing = computeSignatureCameraFraming(opts.aspect ?? 16 / 9, {
          heroHalfWidth: 14.2,
          heroHalfHeight: 6.0,
          vFovDeg: 44,
          margin: 1.06,
          minDist: 14.5,
          maxDist: 23.5,
        });
        // Stationary Studio Camera Lock (strictly a function of aspect only)
        opts.camera.position.set(0.0, 2.05, framing.distance - 2.6);
        _lookTarget.set(0.0, 2.6, -6.5);
        opts.camera.lookAt(_lookTarget);
      }
      return {
        anamorphic: 0.10 + (s.downbeatPulse * 0.09 + formantEnergy * 0.06) * (0.65 + 0.35 * macroHaze),
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}
