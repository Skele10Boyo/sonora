// Sonora Cinema 3D — Stationary-Tripod 5K GLSL3 Sound-Art Masterworks (Track B)
// 1. cin3d-ikeda-test-pattern        — Ryoji Ikeda "test pattern" architectural binary barcode monolith
//    with derivative-AA quantized 64-column strata, timecode/Hz marginalia ticks, runner strip, and
//    2560x1440 wet-obsidian planar mirror reflection (4 scene draws + mirror).
// 2. cin3d-henke-equation-manifold   — Robert Henke coupled 3D Clifford-Lissajous harmonic laser
//    manifold: 16,384 (2,048 soft) GPU-instanced capsule/ribbon micro-segments suspended in dark
//    Mie-scattering chamber haze with anodized emitter aperture ring and planar mirror floor (4 draws + mirror).
// 3. cin3d-vogel-sonic-sculpture     — Peter Vogel architectural tension frame, machined gussets &
//    tension pegs, 64 instanced micro-solenoid electromagnetic strikers with LEDs, and 64 instanced
//    specular titanium harmonic strings (128 axial segs / 48 soft) with planar mirror floor (5 draws + mirror).
//
// Engineering invariants:
// - Named ES exports ONLY (zero `export default`) for app/build-preview.mjs compatibility.
// - Pure-GPU GLSL3 (`glslVersion: THREE.GLSL3`), zero `gl_FragColor`, zero `texture2D(`, zero bare `fwidth(`.
// - Signed squaring strictly via `sqr(x)` (ZERO `safePow(..., 2)` / `safePow(..., 2.0)`).
// - Every numeric `smoothstep(a, b, ...)` strictly satisfies `a < b`.
// - `clampHdr(col)` clamps linear HDR to `[0.0, 64.0]`; full NaN/Inf guards; Color Tray tint support.
// - Stationary Studio Camera Lock (`pos` & `quat` pure functions of `opts.aspect` only).
// - Zero per-frame heap allocations in `update()` / `preRender()` and idempotent `.dispose()`.

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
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
const _lookTarget = new THREE.Vector3();
const _vecA = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _eulerA = new THREE.Euler();
const _scaleV = new THREE.Vector3(1, 1, 1);
const _mat4 = new THREE.Matrix4();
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

function hash21JS(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function computeMasterworkCameraFraming(aspect = 16 / 9, {
  heroHalfWidth = 13.0,
  heroHalfHeight = 5.4,
  vFovDeg = 42,
  margin = 1.12,
  minDist = 12.0,
  maxDist = 30.0,
} = {}) {
  const safeAspect = clamp(Number.isFinite(aspect) ? aspect : 16 / 9, 0.75, 4.5);
  const safeFov = clamp(Number.isFinite(vFovDeg) ? vFovDeg : 42, 24, 80);
  const safeMargin = clamp(Number.isFinite(margin) ? margin : 1.12, 1.0, 1.8);
  const tanV = Math.tan((safeFov * PI) / 360.0);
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

function resolveTint(opts) {
  const hex = opts?.colorTintHex ?? opts?.tintHex ?? null;
  const rawStr = opts?.colorTintStrength ?? opts?.tintStrength ?? 0;
  const tintStr = clamp01(Number(rawStr) || 0);
  if (hex && tintStr > 0.004) _tintColor.set(hex);
  else _tintColor.setHex(0xffffff);
  return tintStr;
}

function mergeTaggedParts(items) {
  const converted = [];
  let totalVerts = 0;
  for (let i = 0; i < items.length; i++) {
    const src = items[i].geometry;
    const g = src.index ? src.toNonIndexed() : src;
    if (!g.attributes.normal) g.computeVertexNormals();
    const count = g.attributes.position.count;
    totalVerts += count;
    converted.push({ geo: g, own: g !== src, src, count, part: items[i].part ?? 0 });
  }

  const pos = new Float32Array(totalVerts * 3);
  const nrm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const part = new Float32Array(totalVerts);

  let offset = 0;
  for (let i = 0; i < converted.length; i++) {
    const entry = converted[i];
    const pArr = entry.geo.attributes.position.array;
    const nArr = entry.geo.attributes.normal.array;
    const uvAttr = entry.geo.attributes.uv;
    pos.set(pArr, offset * 3);
    nrm.set(nArr, offset * 3);
    if (uvAttr) {
      uv.set(uvAttr.array, offset * 2);
    }
    part.fill(entry.part, offset, offset + entry.count);
    offset += entry.count;
    if (entry.own) entry.geo.dispose();
    entry.src.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
  merged.computeBoundingSphere();
  return merged;
}

// ============================================================================
// SHARED GLSL3 SAFETY, ANTI-NAN/INF GUARDS, CHROMA & TINTING
// ============================================================================
const GLSL3_MW_SAFETY = `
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
  return clamp(safeVec3(c), vec3(0.0), vec3(64.0));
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
  float blackMask = smoothstep(0.004, 0.065, lum);
  vec3 sTint = max(vec3(0.04), safeVec3(tintCol));
  float tintLum = max(0.16, dot(sTint, vec3(0.2126, 0.7152, 0.0722)));
  vec3 normTint = clamp(sTint / tintLum, vec3(0.12), vec3(2.8));
  vec3 shifted = mix(vec3(lum), sBase, 0.25) * mix(vec3(1.0), normTint, 0.90);
  float shiftLum = max(1e-4, dot(shifted, vec3(0.2126, 0.7152, 0.0722)));
  shifted *= lum / shiftLum;
  return mix(sBase, shifted, t * blackMask);
}
`;

const GLSL3_MW_NOISE2D = `
float mwHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float mwValueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = mwHash21(i);
  float b = mwHash21(i + vec2(1.0, 0.0));
  float c = mwHash21(i + vec2(0.0, 1.0));
  float d = mwHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float mwFbm3(vec2 p) {
  float v = 0.0;
  v += 0.56 * mwValueNoise(p);
  vec2 p2 = vec2(p.x * 1.98 - p.y * 0.42, p.x * 0.42 + p.y * 1.98) + vec2(11.3, 7.1);
  v += 0.30 * mwValueNoise(p2);
  vec2 p3 = vec2(p2.x * 1.96 + p2.y * 0.51, -p2.x * 0.51 + p2.y * 1.96) + vec2(-5.7, 13.4);
  v += 0.14 * mwValueNoise(p3);
  return v;
}
`;

// ============================================================================
// SHARED ZERO-GC DSP + CHROMA/BEAT/KEY PACKER (64x1 RGBA8)
// ============================================================================
function createMasterworkDspPack() {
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
    dominantPitch: 0,
    secondaryPitch: 7,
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

    // Track top 2 chroma pitch classes (zero-GC) for harmonic manifold morphing
    let bestIdx = 0;
    let bestVal = -1;
    let secondIdx = 7;
    let secondVal = -1;
    for (let i = 0; i < 12; i++) {
      const cv = chroma12[i];
      if (cv > bestVal) {
        secondVal = bestVal;
        secondIdx = bestIdx;
        bestVal = cv;
        bestIdx = i;
      } else if (cv > secondVal) {
        secondVal = cv;
        secondIdx = i;
      }
    }
    scalars.dominantPitch = bestIdx;
    scalars.secondaryPitch = secondIdx;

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

function createSharedMasterworkUniforms(dsp, isSoft) {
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

function syncSharedMasterworkUniforms(u, s, stageRig, tintColor, tintStr, pixelRatio) {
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

// ============================================================================
// PURE-JS EVALUATOR 1: IKEDA TEST PATTERN BARCODE STRATUM
// ============================================================================
/**
 * Deterministic pure-JS analytical twin of `ikeda-test-pattern` binary barcode
 * strata, parity pulses, duty-cycle clamp (<= 0.32), and HDR luminance ceiling (<= 1.35).
 */
export function evaluateIkedaBarcodeStratum({
  columnIndex = 0,
  rowNorm = 0.5,
  time = 0,
  bandValue = 0.4,
  transient = 0.0,
  downbeat = 0.0,
  barcodeBitDensity = 1.0,
  pulseVelocity = 1.0,
  contrastClamp = 1.0,
} = {}) {
  const col = clamp(Math.floor(Number.isFinite(columnIndex) ? columnIndex : 0), 0, 63);
  const rv = clamp01(rowNorm);
  const pt = Number.isFinite(time) ? (time % 10000) : 0;
  const bv = clamp01(bandValue);
  const tr = clamp01(transient);
  const db = clamp01(downbeat);
  const dens = clamp(Number.isFinite(barcodeBitDensity) ? barcodeBitDensity : 1.0, 0.4, 2.0);
  const vel = clamp(Number.isFinite(pulseVelocity) ? pulseVelocity : 1.0, 0.25, 2.5);
  const cClamp = clamp(Number.isFinite(contrastClamp) ? contrastClamp : 1.0, 0.4, 1.6);

  const strataCount = Math.max(4.0, Math.round(10.0 * dens));
  const rowCell = Math.floor(rv * strataCount);
  const scrollPhase = pt * (1.35 * vel) + (col % 4) * 0.37;
  const subCell = Math.floor(rv * strataCount * 2.0 + scrollPhase * ((col & 1) ? 1.0 : -0.65));

  // Hard duty-cycle clamp <= 0.32 prevents full-frame flash & maintains crisp obsidian negative space
  const dutyCycle = clamp(0.11 + bv * 0.14 + tr * 0.05 + db * 0.02, 0.06, 0.32);
  const h = hash21JS(col * 1.13 + rowCell * 7.31, subCell * 0.77 + Math.floor(scrollPhase * 0.5) * 3.17);
  const parityGate = ((col + rowCell + Math.floor(pt * vel * 3.0)) % 5) === 0 ? 1.0 : 0.78;
  const bitActive = h < dutyCycle ? 1 : 0;

  const pulseEnvelope = clamp01(0.45 + bv * 0.35 + tr * 0.45 + db * 0.25 * parityGate);
  const rawIntensity = bitActive * pulseEnvelope * (0.72 + 0.38 * cClamp);
  const intensity = clamp(rawIntensity, 0.0, 1.35);

  const marginaliaTick = (col % 4 === 0 && rv < 0.06) || (col % 8 === 0 && rv > 0.94) ? 1 : 0;
  const phase = wrap01(scrollPhase);

  return {
    bitActive: Number.isFinite(bitActive) ? bitActive : 0,
    dutyCycle: Number.isFinite(dutyCycle) ? dutyCycle : 0.12,
    pulseEnvelope: Number.isFinite(pulseEnvelope) ? pulseEnvelope : 0,
    intensity: Number.isFinite(intensity) ? intensity : 0,
    marginaliaTick,
    phase,
  };
}

// ============================================================================
// SCENE 1: IKEDA TEST PATTERN (`cin3d-ikeda-test-pattern`) — 4 Draws + Mirror
// ============================================================================
export function buildIkedaTestPatternScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  const FLOOR_Y = -2.2;
  const MONOLITH_W = 22.8;
  const MONOLITH_H = 7.8;
  const MONOLITH_Z = -11.4;

  scene.background = new THREE.Color(0x010204);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createMasterworkDspPack());
  const shared = createSharedMasterworkUniforms(dsp, isSoft);
  shared.uBarcodeBitDensity = { value: 1.0 };
  shared.uPulseVelocity = { value: 1.0 };
  shared.uContrastClamp = { value: 1.0 };

  let macroDensity = 1.0;
  let macroVelocity = 1.0;
  let macroContrast = 1.0;

  const planarRefl = track(createPlanarReflection({
    yLevel: FLOOR_Y,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  // --- Draw 1: Matte-Anodized Architectural Gallery Wall & Structural Framing ---
  const studioPmremEnvIk = getStudioSoftboxEnvMap(options.renderer);
  if (studioPmremEnvIk) {
    scene.environment = studioPmremEnvIk;
    scene.environmentIntensity = 1.3;
  }
  const backWall = new THREE.PlaneGeometry(144, 48);
  backWall.translate(0, 12.0, -12.8);
  const pilL = createChamferedBoxGeometry(1.15, 16.0, 1.35, 0.06, 3);
  pilL.translate(-MONOLITH_W * 0.5 - 0.85, 5.8, MONOLITH_Z - 0.3);
  const pilR = createChamferedBoxGeometry(1.15, 16.0, 1.35, 0.06, 3);
  pilR.translate(MONOLITH_W * 0.5 + 0.85, 5.8, MONOLITH_Z - 0.3);
  const headerBar = createChamferedBoxGeometry(MONOLITH_W + 2.85, 0.56, 1.15, 0.055, 3);
  headerBar.translate(0, FLOOR_Y + MONOLITH_H + 0.65, MONOLITH_Z - 0.25);
  const plinthBase = createChamferedBoxGeometry(MONOLITH_W + 2.85, 0.34, 1.35, 0.045, 3);
  plinthBase.translate(0, FLOOR_Y + 0.17, MONOLITH_Z - 0.2);

  const archGeo = track(mergeTaggedParts([
    { geometry: backWall, part: 0.0 },
    { geometry: pilL, part: 1.0 },
    { geometry: pilR, part: 1.0 },
    { geometry: headerBar, part: 1.0 },
    { geometry: plinthBase, part: 1.0 },
  ]));
  const archMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: shared,
    vertexShader: `
      in float aPart;
      out vec3 vWorldPos;
      out vec3 vNormalW;
      out float vPart;
      void main() {
        vPart = aPart;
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
      in float vPart;
      out vec4 fragColor;
      uniform float uDownbeatPulse;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_MW_SAFETY}
      void main() {
        vec3 N = safeNormalize(vNormalW, vec3(0.0, 0.0, 1.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float fresnel = safePow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.4);

        // Pre-fold AA vertical acoustic baffle seams on rear matte concrete wall
        float seamCoord = vWorldPos.x * 0.62;
        float fw = max(1e-4, length(vec2(dFdx(seamCoord), dFdy(seamCoord))));
        float seam = (1.0 - smoothstep(0.02, 0.02 + fw * 1.4, abs(fract(seamCoord) - 0.5))) * (1.0 - smoothstep(0.28, 0.72, fw));

        vec3 base = vPart < 0.5
          ? vec3(0.0058, 0.0074, 0.0102) + vec3(0.0036, 0.0046, 0.0064) * seam
          : vec3(0.0125, 0.0155, 0.0205) + vec3(0.056, 0.068, 0.086) * fresnel;

        // Architectural monolith gallery spill across concrete baffles & anodized pilasters
        float wallSpill = exp(-sqr(vWorldPos.x / 24.0)) * exp(-sqr((vWorldPos.y - 2.4) / 9.2));
        float edgeGlow = exp(-sqr((abs(vWorldPos.x) - 11.4) / 5.2)) * exp(-sqr((vWorldPos.y - 2.2) / 6.8));
        vec3 bounceCol = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(0.075, 0.056, 0.036)
          : (uStageRig > 1.5 && uStageRig < 2.5 ? vec3(0.026, 0.068, 0.088) : vec3(0.048, 0.060, 0.078));
        vec3 col = base
          + bounceCol * wallSpill * (0.24 + uDownbeatPulse * 0.14) * (1.0 - vPart)
          + bounceCol * edgeGlow * (0.34 + uDownbeatPulse * 0.22) * (0.50 + 0.50 * vPart);
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const archMesh = new THREE.Mesh(archGeo, archMat);
  archMesh.renderOrder = 0;
  scene.add(archMesh);

  // --- Draw 2: Towering 64-Column Binary Barcode Light Monolith (Pre-Fold dFdx/dFdy AA) ---
  const monoGeo = track(new THREE.PlaneGeometry(MONOLITH_W, MONOLITH_H, 1, 1));
  const monoMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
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
      uniform float uTime;
      uniform float uDownbeatPulse;
      uniform float uFastTransient;
      uniform float uMacroEnvelope;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform float uBarcodeBitDensity;
      uniform float uPulseVelocity;
      uniform float uContrastClamp;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_MW_SAFETY}
      ${GLSL3_MW_NOISE2D}

      // Analytical box-filtered square pulse for crisp moire-free barcode columns at 5K
      float aaStripe(float coord, float duty, float fw) {
        float edge = clamp(fw * 1.15, 0.002, 0.24);
        float f = fract(coord);
        float lead = smoothstep(0.0, edge, f);
        float trail = 1.0 - smoothstep(max(edge + 1e-4, duty - edge), min(0.999, duty + edge), f);
        float fade = 1.0 - smoothstep(0.32, 0.80, fw);
        return mix(duty, lead * trail, fade);
      }

      void main() {
        float dens = clamp(safeFloat(uBarcodeBitDensity, 1.0), 0.4, 2.0);
        float vel = clamp(safeFloat(uPulseVelocity, 1.0), 0.25, 2.5);
        float cClamp = clamp(safeFloat(uContrastClamp, 1.0), 0.4, 1.6);

        // 64 audio-coupled columns
        float colCoord = vUv.x * 64.0;
        float colIdx = clamp(floor(colCoord), 0.0, 63.0);
        vec3 sp = texelFetch(uAudioSpectrumTex, ivec2(int(colIdx), 0), 0).rgb;
        float bv = sp.r;
        float pk = sp.g;
        float tr = sp.b;

        float fwCol = max(1e-4, length(vec2(dFdx(colCoord), dFdy(colCoord))));
        float colEdge = aaStripe(colCoord, 0.86, fwCol);

        // Inner content vs top/bottom Hz + timecode marginalia ticks
        float innerMask = smoothstep(0.055, 0.075, vUv.y) * (1.0 - smoothstep(0.925, 0.945, vUv.y))
                        * smoothstep(0.01, 0.025, vUv.x) * (1.0 - smoothstep(0.975, 0.99, vUv.x));

        // Vertical quantized binary strata (hard duty <= 0.32!)
        float strataFreq = 6.0 + floor(dens * 6.0);
        float dirSign = (mod(colIdx, 2.0) < 0.5) ? 1.0 : -0.72;
        float rowCoord = vUv.y * strataFreq + uTime * 0.42 * vel * dirSign + mwHash21(vec2(colIdx, 1.7)) * 12.0;
        float fwRow = max(1e-4, length(vec2(dFdx(rowCoord), dFdy(rowCoord))));
        float rowId = floor(rowCoord);

        // High-frequency nested sub-barcode inside active bands (classic Ikeda data.tron texture)
        float subFreq = 2.0 + floor(dens * 3.0) * (0.5 + step(0.55, mwHash21(vec2(colIdx, rowId))));
        float subCoord = (vUv.x * 64.0 - colIdx) * subFreq;
        float fwSub = max(1e-4, length(vec2(dFdx(subCoord), dFdy(subCoord))));

        // Duty cycle strictly clamped <= 0.32 for deep OLED contrast & 0.0% whiteout
        float duty = clamp(0.10 + bv * 0.14 + tr * 0.06 + uDownbeatPulse * 0.02, 0.06, 0.32);
        float cellRand = mwHash21(vec2(colIdx * 1.13, rowId * 2.71 + floor(uTime * vel * 1.6) * 0.0));
        float rowActive = step(1.0 - duty * 1.65, cellRand);
        float barMask = aaStripe(rowCoord, clamp(duty * 1.45, 0.08, 0.32), fwRow);
        float subMask = aaStripe(subCoord, clamp(0.28 + tr * 0.14, 0.22, 0.44), fwSub);
        float bitSignal = rowActive * barMask * mix(1.0, subMask, 0.48) * colEdge;

        // Horizontal strobe register sweep on downbeats (very crisp single-line gate)
        float sweepY = fract(uTime * 0.28 * vel);
        float fwY = max(1e-4, length(vec2(dFdx(vUv.y), dFdy(vUv.y))));
        float registerRule = (1.0 - smoothstep(0.002, 0.002 + fwY * 1.4, abs(vUv.y - sweepY))) * (0.28 + uDownbeatPulse * 0.52);

        // Peak-hold micro-marker per column
        float pkY = 0.08 + pk * 0.80;
        float pkTick = (1.0 - smoothstep(0.003, 0.003 + fwY * 1.3, abs(vUv.y - pkY))) * colEdge * 0.65;

        // Bottom & top precision Hz / timecode calibration marginalia rules
        float isBotBand = step(vUv.y, 0.055);
        float isTopBand = step(0.945, vUv.y);
        float majTick = (1.0 - smoothstep(0.02, 0.02 + fwCol * 0.25, abs(fract(colCoord * 0.25) - 0.5))) * 0.72;
        float minTick = (1.0 - smoothstep(0.03, 0.03 + fwCol * 0.45, abs(fract(colCoord) - 0.5))) * 0.35;
        float timecodeCell = step(0.62, mwHash21(vec2(floor(vUv.x * 48.0), floor(uTime * 6.0 * vel)))) * step(abs(vUv.x - 0.5), 0.12) * isTopBand;
        float marginalia = (isBotBand * max(majTick * smoothstep(0.012, 0.022, vUv.y), minTick * smoothstep(0.034, 0.044, vUv.y))
                          + isTopBand * (majTick * (1.0 - smoothstep(0.975, 0.985, vUv.y)) + timecodeCell * 0.65));

        // Subtle dark phosphor substrate + faint hairline matrix grid
        vec3 baseSub = vec3(0.0035, 0.0044, 0.0062);
        vec3 monoTint = vec3(0.95, 0.97, 1.00);
        vec3 accentTint = vec3(0.32, 0.78, 1.02);
        if (uStageRig > 0.5 && uStageRig < 1.5) {
          monoTint = vec3(1.00, 0.95, 0.86);
          accentTint = vec3(1.02, 0.66, 0.28);
        } else if (uStageRig > 1.5 && uStageRig < 2.5) {
          monoTint = vec3(0.90, 1.00, 0.98);
          accentTint = vec3(0.20, 0.95, 0.84);
        } else if (uStageRig > 2.5) {
          monoTint = vec3(0.94, 0.93, 1.02);
          accentTint = vec3(0.68, 0.56, 1.05);
        }
        accentTint = rotateHue(accentTint, uKeyHue * 0.18, 0.22);

        float parityFlash = step(0.86, tr) * (0.28 + 0.22 * uFastTransient);
        vec3 barColor = mix(monoTint, accentTint, clamp(parityFlash * 0.72 + registerRule * 0.25, 0.0, 0.78));

        float lumGain = (0.76 + bv * 0.28 + tr * 0.22 + uDownbeatPulse * 0.12) * (0.62 + 0.38 * cClamp);
        float litScalar = (bitSignal * innerMask * lumGain)
                        + (registerRule * innerMask * 0.42)
                        + (pkTick * innerMask * 0.48)
                        + (marginalia * 0.42);

        // Strict peak linear HDR cap <= 1.35 prevents any bloom blow-out / whiteout
        vec3 col = baseSub + barColor * min(litScalar, 1.32);
        col = min(col, vec3(1.35));
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const monoMesh = new THREE.Mesh(monoGeo, monoMat);
  monoMesh.position.set(0.0, FLOOR_Y + MONOLITH_H * 0.5 + 0.36, MONOLITH_Z);
  monoMesh.renderOrder = 2;
  scene.add(monoMesh);

  // --- Draw 3: Continuous Synchronized Stage Floor Runner Strip ---
  const runnerGeo = track(new THREE.PlaneGeometry(MONOLITH_W, 11.2, 1, 1));
  runnerGeo.rotateX(-PI * 0.5);
  const runnerMat = track(new THREE.ShaderMaterial({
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
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uDownbeatPulse;
      uniform float uPulseVelocity;
      uniform float uContrastClamp;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_MW_SAFETY}
      void main() {
        float vel = clamp(safeFloat(uPulseVelocity, 1.0), 0.25, 2.5);
        float cClamp = clamp(safeFloat(uContrastClamp, 1.0), 0.4, 1.6);
        float colCoord = vUv.x * 64.0;
        int colIdx = clamp(int(floor(colCoord)), 0, 63);
        vec3 sp = texelFetch(uAudioSpectrumTex, ivec2(colIdx, 0), 0).rgb;

        float fwX = max(1e-4, length(vec2(dFdx(colCoord), dFdy(colCoord))));
        float fX = fract(colCoord);
        float stripe = (1.0 - smoothstep(0.08, 0.08 + fwX * 1.1, abs(fX - 0.5))) * (1.0 - smoothstep(0.32, 0.80, fwX));
        float rowCoord = vUv.y * 12.0 - uTime * 1.05 * vel;
        float fwY = max(1e-4, length(vec2(dFdx(rowCoord), dFdy(rowCoord))));
        float tick = (1.0 - smoothstep(0.05, 0.05 + fwY * 1.2, abs(fract(rowCoord) - 0.5))) * (1.0 - smoothstep(0.32, 0.78, fwY));
        float depthFade = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y));
        float xFade = smoothstep(0.0, 0.04, vUv.x) * (1.0 - smoothstep(0.96, 1.0, vUv.x));

        vec3 tint = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(1.0, 0.90, 0.74)
          : (uStageRig > 1.5 && uStageRig < 2.5 ? vec3(0.42, 0.96, 0.92) : vec3(0.86, 0.92, 1.0));
        float val = stripe * tick * depthFade * xFade * (0.08 + sp.r * 0.22 + sp.b * 0.28 + uDownbeatPulse * 0.14) * cClamp;
        vec3 col = applyLuminanceTint(tint * min(val, 0.58), uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), clamp(val, 0.0, 0.65));
      }
    `,
  }));
  const runnerMesh = new THREE.Mesh(runnerGeo, runnerMat);
  runnerMesh.position.set(0.0, FLOOR_Y + 0.014, MONOLITH_Z + 5.9);
  runnerMesh.renderOrder = 3;
  scene.add(runnerMesh);

  // --- Draw 4: 2560x1440 Wet-Obsidian Planar Mirror Floor ---
  const floorGeo = track(new THREE.PlaneGeometry(112, 68));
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
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_MW_SAFETY}
      ${GLSL3_MW_NOISE2D}
      void main() {
        vec2 p = vWorldPos.xz;
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));
        float dist = length(cameraPosition - vWorldPos);

        vec2 tc = p * 0.34;
        vec2 tile = abs(fract(tc - 0.5) - 0.5);
        vec2 fw = max(vec2(0.004), vec2(length(vec2(dFdx(tc.x), dFdy(tc.x))), length(vec2(dFdx(tc.y), dFdy(tc.y)))));
        float joint = max(1.0 - smoothstep(0.0, fw.x * 1.4, tile.x), 1.0 - smoothstep(0.0, fw.y * 1.4, tile.y))
                    * (1.0 - smoothstep(0.28, 0.68, max(fw.x, fw.y)));

        float nX = mwValueNoise(p * 0.85) - 0.5;
        float nZ = mwValueNoise(p * 0.85 + vec2(4.1, 8.7)) - 0.5;
        vec3 N = safeNormalize(vec3(nX * 0.016, 1.0, nZ * 0.016), vec3(0.0, 1.0, 0.0));

        vec2 projUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
        vec2 reflUv = clamp(projUv + N.xz * 0.020, vec2(0.002), vec2(0.998));
        vec3 refl = safeVec3(texture(tReflection, reflUv).rgb);
        vec3 reflB = 0.5 * (
          safeVec3(texture(tReflection, clamp(reflUv + vec2(0.0, 0.0028), vec2(0.002), vec2(0.998))).rgb) +
          safeVec3(texture(tReflection, clamp(reflUv - vec2(0.0, 0.0028), vec2(0.002), vec2(0.998))).rgb)
        );
        refl = mix(refl, reflB, 0.28);

        float ndv = clamp(dot(N, V), 0.02, 1.0);
        float fresnel = 0.05 + 0.95 * safePow(1.0 - ndv, 3.8);
        vec3 obsidianBase = vec3(0.0036, 0.0048, 0.0072) + vec3(0.0042, 0.0056, 0.0080) * joint;
        vec3 col = obsidianBase + refl * (0.30 + 0.56 * fresnel) * (1.0 - joint * 0.30);

        float fogFactor = 1.0 - exp(-sqr(dist * 0.015));
        col = mix(col, vec3(0.0034, 0.0046, 0.0070), clamp(fogFactor * 0.85, 0.0, 0.92));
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
    id: 'ikeda-test-pattern',
    tier: SCALE_TIERS.TIER_3_OPTICAL,
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 42,
    vFovDeg: 42,
    exposure: 0.92,
    chromatic: 0.0006,
    vignette: 0.24,
    grain: 0.008,
    anamorphic: 0.08,
    anamorphicTint: 0xe2e8f0,
    bloom: { strength: 0.18, radius: 0.22, threshold: 1.42 },
    initialTime: 1.6,
    cameraConfig: { baseDist: 16.5, heroHalfWidth: 14.0, margin: 1.08, minFactor: 0.85, maxFactor: 1.48 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'ikeda-test-pattern',
      drawCalls: 4,
      barcodeBitDensity: macroDensity,
      pulseVelocity: macroVelocity,
      contrastClamp: macroContrast,
      dutyCycleCap: 0.32,
      peakHdrCap: 1.35,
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
      const mv = opts?.macros || getMacroValues('cin3d-ikeda-test-pattern');
      macroDensity = clamp(Number.isFinite(mv.barcodeBitDensity) ? mv.barcodeBitDensity : 1.0, 0.4, 2.0);
      macroVelocity = clamp(Number.isFinite(mv.pulseVelocity) ? mv.pulseVelocity : 1.0, 0.25, 2.5);
      macroContrast = clamp(Number.isFinite(mv.contrastClamp) ? mv.contrastClamp : 1.0, 0.4, 1.6);

      shared.uBarcodeBitDensity.value = macroDensity;
      shared.uPulseVelocity.value = macroVelocity;
      shared.uContrastClamp.value = macroContrast;
      syncSharedMasterworkUniforms(shared, s, opts.stageRig ?? 0, _tintColor, tintStr, opts.pixelRatio ?? 1);

      if (opts.camera) {
        const framing = computeMasterworkCameraFraming(opts.aspect ?? 16 / 9, {
          heroHalfWidth: 13.8,
          heroHalfHeight: 5.5,
          vFovDeg: 42,
          margin: 1.08,
          minDist: 14.2,
          maxDist: 28.0,
        });
        // Stationary Studio Camera Lock (strictly a function of aspect only)
        opts.camera.position.set(0.0, 1.15, framing.distance - 2.2);
        _lookTarget.set(0.0, 1.25, MONOLITH_Z);
        opts.camera.lookAt(_lookTarget);
      }
      return { anamorphic: 0.06 + s.downbeatPulse * 0.06 + s.fastTransient * 0.04 };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// PURE-JS EVALUATOR 2: HENKE EQUATION MANIFOLD
// ============================================================================
/**
 * Deterministic pure-JS analytical twin of `henke-equation-manifold` coupled
 * 3D Clifford-Lissajous harmonic differential curve & laser intensity envelope.
 */
export function evaluateHenkePhaseManifold({
  u = 0.25,
  curveIndex = 0,
  time = 0,
  dominantPitchClass = 0,
  secondaryPitchClass = 7,
  transient = 0.0,
  downbeat = 0.0,
  harmonicRatioMorph = 1.0,
  laserPersistence = 1.0,
  chamberHaze = 1.0,
} = {}) {
  const uu = wrap01(Number.isFinite(u) ? u : 0.25);
  const cIdx = clamp(Math.floor(Number.isFinite(curveIndex) ? curveIndex : 0), 0, 7);
  const pt = Number.isFinite(time) ? (time % 10000) : 0;
  const pcA = ((Math.floor(Number.isFinite(dominantPitchClass) ? dominantPitchClass : 0) % 12) + 12) % 12;
  const pcB = ((Math.floor(Number.isFinite(secondaryPitchClass) ? secondaryPitchClass : 7) % 12) + 12) % 12;
  const tr = clamp01(transient);
  const db = clamp01(downbeat);
  const morph = clamp(Number.isFinite(harmonicRatioMorph) ? harmonicRatioMorph : 1.0, 0.2, 2.0);
  const persist = clamp(Number.isFinite(laserPersistence) ? laserPersistence : 1.0, 0.3, 2.0);
  const haze = clamp(Number.isFinite(chamberHaze) ? chamberHaze : 1.0, 0.2, 1.8);

  const ratioP = 2.0 + (pcA % 5) * 0.5 * morph + cIdx * 0.125;
  const ratioQ = 3.0 + (pcB % 4) * 0.65 * morph;
  const theta = uu * TAU;
  const phase = pt * 0.32 + cIdx * (TAU / 8.0);
  const ripple = 1.0 + (tr * 0.18 + db * 0.12) * Math.sin(theta * 5.0 - pt * 4.2);

  const rx = 5.4 * ripple;
  const ry = 2.9 * ripple;
  const rz = 3.1 * ripple;

  const evalPos = (ang) => {
    const a1 = ratioP * ang + phase;
    const a2 = ratioQ * ang - phase * 0.62;
    const torusR = 1.0 + 0.34 * Math.cos(a2);
    return {
      x: rx * Math.sin(a1) * torusR,
      y: ry * Math.sin(a2) + 0.85 * Math.cos(ang * (2.0 + (cIdx % 3)) + phase * 0.4),
      z: rz * Math.cos(a1) * torusR,
    };
  };

  const p0 = evalPos(theta);
  const p1 = evalPos(theta + 0.006);
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const tLen = Math.max(1e-5, Math.hypot(dx, dy, dz));

  const trailPhase = wrap01(uu - pt * 0.18 - cIdx * 0.11);
  const trailEnv = Math.exp(-trailPhase * (2.8 / Math.max(0.3, persist)));
  const intensity = clamp((0.18 + trailEnv * 0.72 + tr * 0.35 + db * 0.22) * (0.68 + 0.32 * persist), 0.0, 2.2);
  const hazeScatter = clamp(haze * (0.35 + 0.65 * Math.exp(-Math.hypot(p0.x, p0.y, p0.z) * 0.08)), 0.0, 2.5);

  return {
    x: Number.isFinite(p0.x) ? p0.x : 0,
    y: Number.isFinite(p0.y) ? p0.y : 0,
    z: Number.isFinite(p0.z) ? p0.z : 0,
    tx: Number.isFinite(dx / tLen) ? dx / tLen : 1,
    ty: Number.isFinite(dy / tLen) ? dy / tLen : 0,
    tz: Number.isFinite(dz / tLen) ? dz / tLen : 0,
    intensity,
    hazeScatter,
    ratioP,
    ratioQ,
  };
}

// ============================================================================
// SCENE 2: HENKE EQUATION MANIFOLD (`cin3d-henke-equation-manifold`) — 4 Draws + Mirror
// ============================================================================
export function buildHenkeEquationManifoldScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  const FLOOR_Y = -3.4;
  const SEG_COUNT = isSoft ? 2048 : 16384;
  const CURVE_COUNT = 8;
  const CENTER_Y = 0.85;
  const CENTER_Z = -7.2;

  scene.background = new THREE.Color(0x010205);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createMasterworkDspPack());
  const shared = createSharedMasterworkUniforms(dsp, isSoft);
  shared.uHarmonicRatioMorph = { value: 1.0 };
  shared.uLaserPersistence = { value: 1.0 };
  shared.uChamberHaze = { value: 1.0 };
  shared.uDominantPitch = { value: 0.0 };
  shared.uSecondaryPitch = { value: 7.0 };

  let macroMorph = 1.0;
  let macroPersist = 1.0;
  let macroHaze = 1.0;
  let smoothDomPitch = 0.0;
  let smoothSecPitch = 7.0;

  const planarRefl = track(createPlanarReflection({
    yLevel: FLOOR_Y,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  // --- Draw 1: Dark Mie-Scattering Optical Chamber Backdrop ---
  const chamberGeo = track(new THREE.PlaneGeometry(148, 56));
  const chamberMat = track(new THREE.ShaderMaterial({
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
      uniform float uTime;
      uniform float uChamberHaze;
      uniform float uDownbeatPulse;
      uniform float uStageRig;
      uniform float uKeyHue;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_MW_SAFETY}
      ${GLSL3_MW_NOISE2D}
      void main() {
        float haze = clamp(safeFloat(uChamberHaze, 1.0), 0.2, 1.8);
        vec2 cPos = vec2(vWorldPos.x * 0.085, (vWorldPos.y - 0.85) * 0.14);
        float radialGlow = exp(-dot(cPos, cPos) * 1.65);
        float mieCloud = 0.55 + 0.45 * mwFbm3(vWorldPos.xy * 0.14 + vec2(uTime * 0.04, -uTime * 0.03));

        vec3 base = vec3(0.0007, 0.0012, 0.0024);
        vec3 scatterCol = vec3(0.020, 0.068, 0.095);
        if (uStageRig > 0.5 && uStageRig < 1.5) scatterCol = vec3(0.088, 0.056, 0.022);
        else if (uStageRig > 1.5 && uStageRig < 2.5) scatterCol = vec3(0.016, 0.086, 0.064);
        else if (uStageRig > 2.5) scatterCol = vec3(0.052, 0.034, 0.098);
        scatterCol = rotateHue(scatterCol, uKeyHue * 0.22, 0.24);

        vec3 col = base + scatterCol * radialGlow * mieCloud * haze * (0.38 + uDownbeatPulse * 0.22);
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const chamberMesh = new THREE.Mesh(chamberGeo, chamberMat);
  chamberMesh.position.set(0.0, 4.5, -24.0);
  chamberMesh.renderOrder = 0;
  scene.add(chamberMesh);

  // --- Draw 2: Anodized Optical Emitter Aperture Ring ---
  const studioPmremEnvHenke = getStudioSoftboxEnvMap(options.renderer);
  if (studioPmremEnvHenke) {
    scene.environment = studioPmremEnvHenke;
    scene.environmentIntensity = 1.3;
  }
  const ringMain = createMachinedRingGeometry(6.76, 7.04, 0.28, 0.042, 128);
  ringMain.rotateX(PI * 0.5);
  const ringInner = createMachinedRingGeometry(6.43, 6.53, 0.09, 0.016, 128);
  ringInner.rotateX(PI * 0.5);
  const lugParts = [{ geometry: ringMain, part: 0.0 }, { geometry: ringInner, part: 1.0 }];
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * TAU;
    const lug = createChamferedBoxGeometry(0.28, 0.42, 0.52, 0.032, 2);
    lug.rotateZ(ang);
    lug.translate(Math.cos(ang) * 6.9, Math.sin(ang) * 6.9, 0);
    lugParts.push({ geometry: lug, part: 0.0 });
  }
  const apertureGeo = track(mergeTaggedParts(lugParts));
  const apertureMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: shared,
    vertexShader: `
      in float aPart;
      out vec3 vWorldPos;
      out vec3 vNormalW;
      out float vPart;
      void main() {
        vPart = aPart;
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
      in float vPart;
      out vec4 fragColor;
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_MW_SAFETY}
      void main() {
        vec3 N = safeNormalize(vNormalW, vec3(0.0, 0.0, 1.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.05 + 0.95 * safePow(1.0 - ndv, 3.6);
        vec3 rimTint = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(0.95, 0.64, 0.28)
          : (uStageRig > 1.5 && uStageRig < 2.5 ? vec3(0.18, 0.95, 0.72) : vec3(0.24, 0.84, 1.04));
        rimTint = rotateHue(rimTint, uKeyHue * 0.24, 0.26);
        vec3 base = vPart < 0.5
          ? vec3(0.008, 0.011, 0.016) + vec3(0.16, 0.24, 0.34) * fresnel * 0.32
          : vec3(0.02, 0.05, 0.08) + rimTint * (0.28 + uDownbeatPulse * 0.26 + fresnel * 0.42);
        vec3 col = applyLuminanceTint(base, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const apertureMesh = new THREE.Mesh(apertureGeo, apertureMat);
  apertureMesh.position.set(0.0, CENTER_Y, CENTER_Z - 3.6);
  apertureMesh.renderOrder = 2;
  scene.add(apertureMesh);

  // --- Draw 3: 16,384 (2,048 soft) GPU-Instanced Volumetric Laser Micro-Segments ---
  const segBaseQuad = new THREE.PlaneGeometry(1, 1);
  const laserGeo = track(new THREE.InstancedBufferGeometry());
  laserGeo.index = segBaseQuad.index;
  laserGeo.attributes.position = segBaseQuad.attributes.position;
  laserGeo.attributes.uv = segBaseQuad.attributes.uv;
  segBaseQuad.dispose();

  const segMeta = new Float32Array(SEG_COUNT * 2); // .x = u (0..1), .y = curveIndex (0..7)
  const segsPerCurve = Math.floor(SEG_COUNT / CURVE_COUNT);
  for (let i = 0; i < SEG_COUNT; i++) {
    const cIdx = Math.floor(i / segsPerCurve) % CURVE_COUNT;
    const localIdx = i % segsPerCurve;
    segMeta[i * 2] = localIdx / segsPerCurve;
    segMeta[i * 2 + 1] = cIdx;
  }
  laserGeo.setAttribute('aSegMeta', new THREE.InstancedBufferAttribute(segMeta, 2));
  laserGeo.instanceCount = SEG_COUNT;

  const laserMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: shared,
    vertexShader: `
      in vec2 aSegMeta;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uDownbeatPulse;
      uniform float uFastTransient;
      uniform float uHarmonicRatioMorph;
      uniform float uLaserPersistence;
      uniform float uDominantPitch;
      uniform float uSecondaryPitch;
      uniform float uIsSoft;
      uniform float uPixelRatio;

      out vec2 vUv;
      out float vTrail;
      out float vCurveNorm;
      out float vBand;
      out float vTr;

      ${GLSL3_MW_SAFETY}

      vec3 evalManifoldPoint(float u, float cIdx, float t, float morph, float domP, float secP, float tr, float db) {
        float ratioP = 2.0 + mod(domP, 5.0) * 0.5 * morph + cIdx * 0.125;
        float ratioQ = 3.0 + mod(secP, 4.0) * 0.65 * morph;
        float theta = u * 6.28318530718;
        float phase = t * 0.32 + cIdx * 0.78539816339;
        float ripple = 1.0 + (tr * 0.18 + db * 0.12) * sin(theta * 5.0 - t * 4.2);

        float a1 = ratioP * theta + phase;
        float a2 = ratioQ * theta - phase * 0.62;
        float torusR = 1.0 + 0.34 * cos(a2);
        return vec3(
          5.6 * ripple * sin(a1) * torusR,
          2.85 * ripple * sin(a2) + 0.85 * cos(theta * (2.0 + mod(cIdx, 3.0)) + phase * 0.4) + ${CENTER_Y.toFixed(2)},
          3.1 * ripple * cos(a1) * torusR + ${CENTER_Z.toFixed(2)}
        );
      }

      void main() {
        vUv = uv;
        float u0 = aSegMeta.x;
        float cIdx = aSegMeta.y;
        float du = 1.0 / float(${segsPerCurve});
        float morph = clamp(safeFloat(uHarmonicRatioMorph, 1.0), 0.2, 2.0);
        float persist = clamp(safeFloat(uLaserPersistence, 1.0), 0.3, 2.0);

        float specU = fract(u0 * 1.0 + cIdx * 0.125);
        vec3 sp = texture(uAudioSpectrumTex, vec2(specU, 0.5)).rgb;
        float trLocal = max(sp.b, uFastTransient * 0.45);

        vec3 p0 = evalManifoldPoint(u0, cIdx, uTime, morph, uDominantPitch, uSecondaryPitch, trLocal, uDownbeatPulse);
        vec3 p1 = evalManifoldPoint(u0 + du * 1.35, cIdx, uTime, morph, uDominantPitch, uSecondaryPitch, trLocal, uDownbeatPulse);

        vec3 center = mix(p0, p1, uv.x);
        vec3 tang = safeNormalize(p1 - p0, vec3(1.0, 0.0, 0.0));
        vec3 viewDir = safeNormalize(cameraPosition - center, vec3(0.0, 0.0, 1.0));
        vec3 side = safeNormalize(cross(tang, viewDir), vec3(0.0, 1.0, 0.0));

        // Crisp slender volumetric laser capsule width (thinner at 5K full density)
        float halfW = (uIsSoft > 0.5 ? 0.048 : 0.032) * (0.75 + 0.35 * sp.b + 0.22 * uDownbeatPulse) * (0.72 + 0.28 * persist);
        vec3 wp = center + side * ((uv.y - 0.5) * 2.0 * halfW);

        float trailPhase = fract(u0 - uTime * 0.18 - cIdx * 0.11);
        vTrail = exp(-trailPhase * (2.6 / max(0.3, persist)));
        vCurveNorm = cIdx / 7.0;
        vBand = sp.r;
        vTr = trLocal;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      in float vTrail;
      in float vCurveNorm;
      in float vBand;
      in float vTr;
      out vec4 fragColor;

      uniform float uLaserPersistence;
      uniform float uChamberHaze;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform float uIsSoft;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_MW_SAFETY}

      void main() {
        float persist = clamp(safeFloat(uLaserPersistence, 1.0), 0.3, 2.0);
        float haze = clamp(safeFloat(uChamberHaze, 1.0), 0.2, 1.8);
        float crossDist = abs(vUv.y - 0.5) * 2.0;
        float core = exp(-sqr(crossDist * 3.8));
        float halo = exp(-sqr(crossDist * 1.45)) * 0.38 * (0.55 + 0.45 * haze);
        float endCap = smoothstep(0.0, 0.06, vUv.x) * (1.0 - smoothstep(0.94, 1.0, vUv.x));

        vec3 cyanCol = vec3(0.10, 0.90, 1.12);
        vec3 emeraldCol = vec3(0.08, 1.04, 0.68);
        vec3 silverCore = vec3(1.06, 1.18, 1.24);
        if (uStageRig > 0.5 && uStageRig < 1.5) {
          cyanCol = vec3(1.12, 0.72, 0.26);
          emeraldCol = vec3(0.96, 0.42, 0.20);
          silverCore = vec3(1.22, 1.12, 0.96);
        } else if (uStageRig > 2.5) {
          cyanCol = vec3(0.42, 0.62, 1.16);
          emeraldCol = vec3(0.84, 0.44, 1.12);
          silverCore = vec3(1.14, 1.14, 1.28);
        }
        vec3 strandCol = mix(cyanCol, emeraldCol, vCurveNorm);
        strandCol = rotateHue(strandCol, uKeyHue * 0.20, 0.24);
        vec3 col = mix(strandCol, silverCore, clamp(core * 0.62 + vTr * 0.22, 0.0, 0.85));

        float densityScale = uIsSoft > 0.5 ? 0.58 : 0.28;
        float energy = (0.32 + vTrail * 0.68) * (0.58 + vBand * 0.42 + vTr * 0.38) * (0.65 + 0.35 * persist);
        float gain = (core + halo) * endCap * energy * densityScale;
        col = applyLuminanceTint(col * gain, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), clamp(gain, 0.0, 0.90));
      }
    `,
  }));
  const laserMesh = new THREE.Mesh(laserGeo, laserMat);
  laserMesh.frustumCulled = false;
  laserMesh.renderOrder = 3;
  scene.add(laserMesh);

  // --- Draw 4: 2560x1440 Wet-Obsidian Planar Mirror Floor ---
  const floorGeo = track(new THREE.PlaneGeometry(112, 68));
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
      uniform float uChamberHaze;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_MW_SAFETY}
      ${GLSL3_MW_NOISE2D}
      void main() {
        vec2 p = vWorldPos.xz;
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));
        float dist = length(cameraPosition - vWorldPos);

        vec2 tc = p * 0.30;
        vec2 tile = abs(fract(tc - 0.5) - 0.5);
        vec2 fw = max(vec2(0.004), vec2(length(vec2(dFdx(tc.x), dFdy(tc.x))), length(vec2(dFdx(tc.y), dFdy(tc.y)))));
        float joint = max(1.0 - smoothstep(0.0, fw.x * 1.4, tile.x), 1.0 - smoothstep(0.0, fw.y * 1.4, tile.y))
                    * (1.0 - smoothstep(0.28, 0.68, max(fw.x, fw.y)));

        float nX = mwValueNoise(p * 0.80) - 0.5;
        float nZ = mwValueNoise(p * 0.80 + vec2(5.3, 2.9)) - 0.5;
        vec3 N = safeNormalize(vec3(nX * 0.018, 1.0, nZ * 0.018), vec3(0.0, 1.0, 0.0));

        vec2 projUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
        vec2 reflUv = clamp(projUv + N.xz * 0.022, vec2(0.002), vec2(0.998));
        vec3 refl = safeVec3(texture(tReflection, reflUv).rgb);
        vec3 reflB = 0.5 * (
          safeVec3(texture(tReflection, clamp(reflUv + vec2(0.0, 0.003), vec2(0.002), vec2(0.998))).rgb) +
          safeVec3(texture(tReflection, clamp(reflUv - vec2(0.0, 0.003), vec2(0.002), vec2(0.998))).rgb)
        );
        refl = mix(refl, reflB, 0.30);

        float ndv = clamp(dot(N, V), 0.02, 1.0);
        float fresnel = 0.05 + 0.95 * safePow(1.0 - ndv, 3.8);
        vec3 obsidianBase = vec3(0.0008, 0.0014, 0.0028) + vec3(0.0018, 0.0028, 0.0046) * joint;
        vec3 col = obsidianBase + refl * (0.34 + 0.58 * fresnel) * (1.0 - joint * 0.32);

        float fogFactor = 1.0 - exp(-sqr(dist * (0.014 + uChamberHaze * 0.003)));
        col = mix(col, vec3(0.0006, 0.0011, 0.0022), clamp(fogFactor * 0.85, 0.0, 0.92));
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
    id: 'henke-equation-manifold',
    tier: SCALE_TIERS.TIER_3_OPTICAL,
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 42,
    vFovDeg: 42,
    exposure: 0.92,
    chromatic: 0.0008,
    vignette: 0.24,
    grain: 0.008,
    anamorphic: 0.14,
    anamorphicTint: 0x38bdf8,
    bloom: { strength: 0.24, radius: 0.24, threshold: 1.40 },
    initialTime: 1.8,
    cameraConfig: { baseDist: 17.0, heroHalfWidth: 11.2, margin: 1.12, minFactor: 0.85, maxFactor: 1.48 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'henke-equation-manifold',
      drawCalls: 4,
      segmentCount: SEG_COUNT,
      curveCount: CURVE_COUNT,
      harmonicRatioMorph: macroMorph,
      laserPersistence: macroPersist,
      chamberHaze: macroHaze,
      usesPlanarReflection: true,
      usesRaymarching: false,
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
      const safeDt = clamp(Number.isFinite(opts.dt) ? opts.dt : 1 / 60, 0.001, 0.05);
      const mv = opts?.macros || getMacroValues('cin3d-henke-equation-manifold');
      macroMorph = clamp(Number.isFinite(mv.harmonicRatioMorph) ? mv.harmonicRatioMorph : 1.0, 0.2, 2.0);
      macroPersist = clamp(Number.isFinite(mv.laserPersistence) ? mv.laserPersistence : 1.0, 0.3, 2.0);
      macroHaze = clamp(Number.isFinite(mv.chamberHaze) ? mv.chamberHaze : 1.0, 0.2, 1.8);

      const pitchAlpha = 1.0 - Math.exp(-safeDt * (2.8 + s.downbeatPulse * 4.5));
      smoothDomPitch += (s.dominantPitch - smoothDomPitch) * pitchAlpha;
      smoothSecPitch += (s.secondaryPitch - smoothSecPitch) * pitchAlpha;

      shared.uHarmonicRatioMorph.value = macroMorph;
      shared.uLaserPersistence.value = macroPersist;
      shared.uChamberHaze.value = macroHaze;
      shared.uDominantPitch.value = smoothDomPitch;
      shared.uSecondaryPitch.value = smoothSecPitch;
      syncSharedMasterworkUniforms(shared, s, opts.stageRig ?? 0, _tintColor, tintStr, opts.pixelRatio ?? 1);

      if (opts.camera) {
        const framing = computeMasterworkCameraFraming(opts.aspect ?? 16 / 9, {
          heroHalfWidth: 10.8,
          heroHalfHeight: 5.8,
          vFovDeg: 42,
          margin: 1.12,
          minDist: 14.5,
          maxDist: 28.0,
        });
        // Stationary Studio Camera Lock (strictly a function of aspect only)
        opts.camera.position.set(0.0, 1.35, framing.distance - 1.2);
        _lookTarget.set(0.0, 0.45, CENTER_Z);
        opts.camera.lookAt(_lookTarget);
      }
      return { anamorphic: 0.10 + (s.downbeatPulse * 0.08 + s.fastTransient * 0.06) * (0.65 + 0.35 * macroHaze) };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// PURE-JS EVALUATOR 3: VOGEL SONIC SCULPTURE
// ============================================================================
/**
 * Deterministic pure-JS analytical twin of `vogel-sonic-sculpture` damped
 * multi-overtone standing-wave titanium string excursion & solenoid actuation.
 */
export function evaluateVogelSonicSculpture({
  stringIndex = 0,
  u = 0.5,
  time = 0,
  bandValue = 0.4,
  transient = 0.0,
  stringExcursion = 1.0,
  overtoneModeOrder = 2.0,
  dampingDecay = 1.0,
} = {}) {
  const sIdx = clamp(Math.floor(Number.isFinite(stringIndex) ? stringIndex : 0), 0, 63);
  const uu = clamp01(u);
  const pt = Number.isFinite(time) ? (time % 10000) : 0;
  const bv = clamp01(bandValue);
  const tr = clamp01(transient);
  const exc = clamp(Number.isFinite(stringExcursion) ? stringExcursion : 1.0, 0.3, 2.2);
  const order = clamp(Number.isFinite(overtoneModeOrder) ? overtoneModeOrder : 2.0, 1.0, 4.0);
  const damp = clamp(Number.isFinite(dampingDecay) ? dampingDecay : 1.0, 0.3, 2.0);

  const baseFreq = 10.0 + sIdx * 0.48;
  const phi = sIdx * 0.713;
  const decayRate = (1.65 + sIdx * 0.03) * damp;
  const env = (0.04 + bv * 0.14 + tr * 0.28) * Math.exp(-Math.max(0.0, 1.0 - tr) * 0.45 * damp) * exc;

  let disp = 0.0;
  let vel = 0.0;
  let slope = 0.0;
  let wSum = 0.0;

  for (let k = 1; k <= 4; k++) {
    const wk = Math.exp(-((k - order) * (k - order)) / 1.45) * (1.0 / (k * 0.85));
    const omegaK = baseFreq * k;
    const spatial = Math.sin(k * PI * uu);
    const dSpatial = k * PI * Math.cos(k * PI * uu);
    const temp = Math.cos(omegaK * pt + phi * k);
    const dTemp = -omegaK * Math.sin(omegaK * pt + phi * k);

    disp += wk * spatial * temp;
    vel += wk * spatial * dTemp;
    slope += wk * dSpatial * temp;
    wSum += wk;
  }

  const norm = wSum > 1e-5 ? 1.0 / wSum : 1.0;
  disp *= env * norm;
  vel *= env * norm;
  slope *= env * norm;
  const overtoneEnergy = clamp01(Math.abs(disp) * 3.8 + tr * 0.45);
  const strikeActuation = clamp01(tr * 1.15 + bv * 0.22);

  return {
    displacement: Number.isFinite(disp) ? disp : 0,
    velocity: Number.isFinite(vel) ? vel : 0,
    slope: Number.isFinite(slope) ? slope : 0,
    overtoneEnergy,
    strikeActuation,
    decayRate,
  };
}

// ============================================================================
// SCENE 3: VOGEL SONIC SCULPTURE (`cin3d-vogel-sonic-sculpture`) — 5 Draws + Mirror
// ============================================================================
export function buildVogelSonicSculptureScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  const FLOOR_Y = -2.35;
  const STRING_COUNT = 64;
  const AXIAL_SEGS = isSoft ? 48 : 128;
  const RADIAL_SEGS = isSoft ? 4 : 6;
  const FRAME_HALF_W = 10.6;
  const STRING_SPAN_W = 19.6;
  const STRING_BOT_Y = FLOOR_Y + 0.85;
  const STRING_TOP_Y = FLOOR_Y + 7.45;
  const STRING_LEN = STRING_TOP_Y - STRING_BOT_Y;
  const SCULPTURE_Z = -4.2;

  scene.background = new THREE.Color(0x010205);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createMasterworkDspPack());
  const shared = createSharedMasterworkUniforms(dsp, isSoft);
  shared.uStringExcursion = { value: 1.0 };
  shared.uOvertoneModeOrder = { value: 2.0 };
  shared.uDampingDecay = { value: 1.0 };

  let macroExcursion = 1.0;
  let macroOrder = 2.0;
  let macroDecay = 1.0;

  // Per-string plucked envelope state (zero-GC decay driven by transients64[i])
  const pluckAmp = new Float32Array(STRING_COUNT);
  const pluckData = new Uint8Array(STRING_COUNT * 4);
  const pluckTex = track(new THREE.DataTexture(pluckData, STRING_COUNT, 1, THREE.RGBAFormat, THREE.UnsignedByteType));
  pluckTex.minFilter = THREE.NearestFilter;
  pluckTex.magFilter = THREE.NearestFilter;
  pluckTex.wrapS = THREE.ClampToEdgeWrapping;
  pluckTex.wrapT = THREE.ClampToEdgeWrapping;
  pluckTex.generateMipmaps = false;
  pluckTex.colorSpace = THREE.NoColorSpace;
  pluckTex.needsUpdate = true;
  shared.uPluckTex = { value: pluckTex };

  const planarRefl = track(createPlanarReflection({
    yLevel: FLOOR_Y,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  // --- Draw 1: Matte Anodized Gallery Acoustic Backdrop ---
  const wallGeo = track(new THREE.PlaneGeometry(148, 56));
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
      uniform float uStageRig;
      uniform float uKeyHue;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_MW_SAFETY}
      void main() {
        float flute = vWorldPos.x * 1.45;
        float fw = max(1e-4, length(vec2(dFdx(flute), dFdy(flute))));
        float slat = (0.5 + 0.5 * sin(flute * 6.2831853)) * (1.0 - smoothstep(0.28, 0.72, fw));
        float spot = exp(-sqr(vWorldPos.x / 16.5)) * exp(-sqr((vWorldPos.y - 2.2) / 7.5));
        vec3 base = vec3(0.0009, 0.0014, 0.0024) + vec3(0.0016, 0.0022, 0.0036) * slat;
        vec3 keyWash = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(0.068, 0.048, 0.024)
          : (uStageRig > 1.5 && uStageRig < 2.5 ? vec3(0.022, 0.066, 0.072) : vec3(0.036, 0.052, 0.076));
        keyWash = rotateHue(keyWash, uKeyHue * 0.20, 0.22);
        vec3 col = base + keyWash * spot * (0.42 + uDownbeatPulse * 0.16);
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.position.set(0.0, 5.5, -18.5);
  wallMesh.renderOrder = 0;
  scene.add(wallMesh);

  // --- Draw 2: Architectural Tension Frame, Gussets & 128 Machined Tension Pegs (1 Merged Draw) ---
  const studioPmremEnvVogel = getStudioSoftboxEnvMap(options.renderer);
  if (studioPmremEnvVogel) {
    scene.environment = studioPmremEnvVogel;
    scene.environmentIntensity = 1.35;
  }
  const frameParts = [];
  const colL = createChamferedBoxGeometry(0.56, STRING_LEN + 1.35, 0.78, 0.048, 3);
  colL.translate(-FRAME_HALF_W, FLOOR_Y + (STRING_LEN + 1.35) * 0.5, SCULPTURE_Z);
  const colR = createChamferedBoxGeometry(0.56, STRING_LEN + 1.35, 0.78, 0.048, 3);
  colR.translate(FRAME_HALF_W, FLOOR_Y + (STRING_LEN + 1.35) * 0.5, SCULPTURE_Z);
  const beamBot = createChamferedBoxGeometry(FRAME_HALF_W * 2.0 + 0.65, 0.62, 0.92, 0.052, 3);
  beamBot.translate(0, FLOOR_Y + 0.42, SCULPTURE_Z);
  const beamTop = createChamferedBoxGeometry(FRAME_HALF_W * 2.0 + 0.65, 0.58, 0.88, 0.048, 3);
  beamTop.translate(0, STRING_TOP_Y + 0.29, SCULPTURE_Z);
  const strikerRail = createChamferedBoxGeometry(FRAME_HALF_W * 2.0 - 0.1, 0.26, 0.34, 0.028, 2);
  strikerRail.translate(0, STRING_BOT_Y + 1.05, SCULPTURE_Z + 0.42);
  frameParts.push(
    { geometry: colL, part: 0.0 },
    { geometry: colR, part: 0.0 },
    { geometry: beamBot, part: 0.0 },
    { geometry: beamTop, part: 0.0 },
    { geometry: strikerRail, part: 0.0 }
  );

  // 4 Machined Corner Gusset Brackets
  const gussetCoords = [
    [-FRAME_HALF_W + 0.52, STRING_TOP_Y - 0.22],
    [FRAME_HALF_W - 0.52, STRING_TOP_Y - 0.22],
    [-FRAME_HALF_W + 0.52, STRING_BOT_Y + 0.05],
    [FRAME_HALF_W - 0.52, STRING_BOT_Y + 0.05],
  ];
  for (let i = 0; i < 4; i++) {
    const g = createChamferedBoxGeometry(0.68, 0.68, 0.84, 0.042, 2);
    g.rotateZ(PI * 0.25);
    g.translate(gussetCoords[i][0], gussetCoords[i][1], SCULPTURE_Z);
    frameParts.push({ geometry: g, part: 1.0 });
  }

  // 128 Machined Titanium Tension Pegs (top & bottom bridge pins)
  for (let i = 0; i < STRING_COUNT; i++) {
    const sx = (i / (STRING_COUNT - 1) - 0.5) * STRING_SPAN_W;
    const pegTop = new THREE.CylinderGeometry(0.055, 0.055, 0.34, 24);
    pegTop.rotateX(PI * 0.5);
    pegTop.translate(sx, STRING_TOP_Y + 0.12, SCULPTURE_Z + 0.32);
    const pegBot = new THREE.CylinderGeometry(0.055, 0.055, 0.34, 24);
    pegBot.rotateX(PI * 0.5);
    pegBot.translate(sx, STRING_BOT_Y - 0.12, SCULPTURE_Z + 0.32);
    frameParts.push({ geometry: pegTop, part: 1.0 }, { geometry: pegBot, part: 1.0 });
  }

  const frameGeo = track(mergeTaggedParts(frameParts));
  const frameMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: shared,
    vertexShader: `
      in float aPart;
      out vec3 vWorldPos;
      out vec3 vNormalW;
      out float vPart;
      void main() {
        vPart = aPart;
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
      in float vPart;
      out vec4 fragColor;
      uniform float uDownbeatPulse;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_MW_SAFETY}
      void main() {
        vec3 N = safeNormalize(vNormalW, vec3(0.0, 0.0, 1.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        vec3 L1 = safeNormalize(vec3(-0.45, 0.78, 0.55), vec3(0.0, 1.0, 0.0));
        vec3 L2 = safeNormalize(vec3(0.70, 0.32, 0.45), vec3(0.0, 1.0, 0.0));
        vec3 H1 = safeNormalize(L1 + V, N);
        vec3 H2 = safeNormalize(L2 + V, N);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.05 + 0.95 * safePow(1.0 - ndv, 3.8);
        float spec1 = safePow(max(0.0, dot(N, H1)), vPart > 0.5 ? 72.0 : 38.0);
        float spec2 = safePow(max(0.0, dot(N, H2)), 48.0);

        vec3 base = vPart < 0.5 ? vec3(0.008, 0.010, 0.014) : vec3(0.068, 0.074, 0.086);
        vec3 rimTint = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(0.95, 0.72, 0.42)
          : vec3(0.68, 0.80, 0.94);
        vec3 col = base * (0.35 + 0.65 * max(0.0, dot(N, L1)))
                 + vec3(0.46, 0.52, 0.62) * spec1 * (vPart > 0.5 ? 0.55 : 0.24)
                 + rimTint * (spec2 * 0.16 + fresnel * (vPart > 0.5 ? 0.34 : 0.18)) * (0.85 + uDownbeatPulse * 0.22);
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const frameMesh = new THREE.Mesh(frameGeo, frameMat);
  frameMesh.renderOrder = 2;
  scene.add(frameMesh);

  // --- Draw 3: 64 Instanced Micro-Solenoid Electromagnetic Strikers with Actuation LEDs ---
  const bobBody = createChamferedBoxGeometry(0.14, 0.28, 0.24, 0.018, 2);
  const bobPin = new THREE.CylinderGeometry(0.025, 0.025, 0.24, 48);
  bobPin.rotateX(PI * 0.5);
  bobPin.translate(0, 0, -0.18);
  const bobLed = createChamferedBoxGeometry(0.08, 0.036, 0.02, 0.004, 2);
  bobLed.translate(0, 0.08, 0.13);

  const solGeo = track(mergeTaggedParts([
    { geometry: bobBody, part: 0.0 },
    { geometry: bobPin, part: 1.0 },
    { geometry: bobLed, part: 2.0 },
  ]));
  const strIdxAttr = new Float32Array(STRING_COUNT);
  for (let i = 0; i < STRING_COUNT; i++) strIdxAttr[i] = i;
  solGeo.setAttribute('aStrIdx', new THREE.InstancedBufferAttribute(strIdxAttr, 1));

  const solMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: shared,
    vertexShader: `
      in float aPart;
      in float aStrIdx;
      uniform sampler2D uPluckTex;
      out vec3 vWorldPos;
      out vec3 vNormalW;
      out float vPart;
      out float vAct;
      void main() {
        vec2 pk = texelFetch(uPluckTex, ivec2(clamp(int(aStrIdx + 0.5), 0, 63), 0), 0).rg;
        vec3 lp = position;
        // Strike pin lunges sharply inward (-Z) toward titanium string on transient
        if (aPart > 0.5 && aPart < 1.5) {
          lp.z -= pk.g * 0.16;
        }
        vec4 wp = modelMatrix * instanceMatrix * vec4(lp, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * (mat3(instanceMatrix) * normal));
        vPart = aPart;
        vAct = pk.g;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vNormalW;
      in float vPart;
      in float vAct;
      out vec4 fragColor;
      uniform float uKeyHue;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_MW_SAFETY}
      void main() {
        vec3 N = safeNormalize(vNormalW, vec3(0.0, 0.0, 1.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float fresnel = safePow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.2);
        vec3 ledCol = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(1.15, 0.68, 0.24)
          : (uStageRig > 1.5 && uStageRig < 2.5 ? vec3(0.24, 1.08, 0.88) : vec3(0.32, 0.86, 1.18));
        ledCol = rotateHue(ledCol, uKeyHue * 0.22, 0.24);

        vec3 col = vPart > 1.5
          ? ledCol * (0.14 + vAct * 1.18)
          : (vPart > 0.5
              ? vec3(0.18, 0.21, 0.26) + vec3(0.45, 0.52, 0.62) * fresnel
              : vec3(0.022, 0.020, 0.024) + vec3(0.22, 0.16, 0.10) * fresnel * 0.55);
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const solMesh = new THREE.InstancedMesh(solGeo, solMat, STRING_COUNT);
  for (let i = 0; i < STRING_COUNT; i++) {
    const sx = (i / (STRING_COUNT - 1) - 0.5) * STRING_SPAN_W;
    _vecA.set(sx, STRING_BOT_Y + 1.05, SCULPTURE_Z + 0.44);
    _eulerA.set(0, 0, 0);
    _quatA.setFromEuler(_eulerA);
    _scaleV.set(1, 1, 1);
    _mat4.compose(_vecA, _quatA, _scaleV);
    solMesh.setMatrixAt(i, _mat4);
  }
  solMesh.instanceMatrix.needsUpdate = true;
  solMesh.frustumCulled = false;
  solMesh.renderOrder = 3;
  track(solMesh);
  scene.add(solMesh);

  // --- Draw 4: 64 Instanced Specular Titanium Harmonic Strings (128 / 48 axial segs) ---
  const strGeo = track(new THREE.CylinderGeometry(0.022, 0.022, STRING_LEN, RADIAL_SEGS, AXIAL_SEGS, true));
  strGeo.translate(0, STRING_LEN * 0.5, 0);
  strGeo.setAttribute('aStrIdx', new THREE.InstancedBufferAttribute(strIdxAttr, 1));

  const strMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: shared,
    vertexShader: `
      in float aStrIdx;
      uniform sampler2D uAudioSpectrumTex;
      uniform sampler2D uPluckTex;
      uniform float uTime;
      uniform float uStringExcursion;
      uniform float uOvertoneModeOrder;
      uniform float uDampingDecay;
      out vec3 vWorldPos;
      out vec3 vNormalW;
      out float vU;
      out float vPluck;
      out float vDisp;
      out float vStrNorm;

      ${GLSL3_MW_SAFETY}

      void main() {
        float u = clamp(position.y / ${STRING_LEN.toFixed(2)}, 0.0, 1.0);
        vec3 sp = texelFetch(uAudioSpectrumTex, ivec2(clamp(int(aStrIdx + 0.5), 0, 63), 0), 0).rgb;
        vec2 pk = texelFetch(uPluckTex, ivec2(clamp(int(aStrIdx + 0.5), 0, 63), 0), 0).rg;

        float exc = clamp(safeFloat(uStringExcursion, 1.0), 0.3, 2.2);
        float order = clamp(safeFloat(uOvertoneModeOrder, 2.0), 1.0, 4.0);
        float damp = clamp(safeFloat(uDampingDecay, 1.0), 0.3, 2.0);
        float baseFreq = 10.0 + aStrIdx * 0.48;
        float phi = aStrIdx * 0.713;

        float amp = (0.04 + sp.r * 0.14 + pk.r * 0.28) * exc / (0.8 + 0.2 * damp);
        float dispX = 0.0;
        float dispZ = 0.0;
        float slopeX = 0.0;
        float wSum = 0.0;

        for (int k = 1; k <= 4; k++) {
          float fk = float(k);
          float wk = exp(-sqr(fk - order) / 1.45) / (fk * 0.85);
          float phase = baseFreq * fk * uTime + phi * fk;
          float spatial = sin(fk * 3.14159265 * u);
          float dSpatial = fk * 3.14159265 * cos(fk * 3.14159265 * u);
          float c = cos(phase);
          float s = sin(phase);
          dispX += wk * spatial * c;
          dispZ += wk * spatial * s * 0.42;
          slopeX += wk * dSpatial * c;
          wSum += wk;
        }
        float invW = 1.0 / max(1e-4, wSum);
        dispX *= amp * invW;
        dispZ *= amp * invW;
        slopeX *= amp * invW / ${STRING_LEN.toFixed(2)};

        vec3 lp = vec3(position.x + dispX, position.y, position.z + dispZ);
        vec3 tiltedN = safeNormalize(vec3(normal.x, normal.y - slopeX * normal.x * 0.85, normal.z), vec3(0.0, 0.0, 1.0));

        vec4 wp = modelMatrix * instanceMatrix * vec4(lp, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = safeNormalize(mat3(modelMatrix) * (mat3(instanceMatrix) * tiltedN), vec3(0.0, 0.0, 1.0));
        vU = u;
        vPluck = pk.r;
        vDisp = clamp(abs(dispX) * 4.2, 0.0, 1.0);
        vStrNorm = aStrIdx / 63.0;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vNormalW;
      in float vU;
      in float vPluck;
      in float vDisp;
      in float vStrNorm;
      out vec4 fragColor;

      uniform float uKeyHue;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_MW_SAFETY}

      void main() {
        vec3 N = safeNormalize(vNormalW, vec3(0.0, 0.0, 1.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        vec3 T = vec3(0.0, 1.0, 0.0);

        // Anisotropic brushed titanium studio rim highlight (Kajiya-Kay specular lobe)
        vec3 L1 = safeNormalize(vec3(-0.62, 0.52, 0.58), vec3(0.0, 1.0, 0.0));
        vec3 L2 = safeNormalize(vec3(0.72, 0.28, -0.45), vec3(0.0, 1.0, 0.0));
        vec3 H1 = safeNormalize(L1 + V, N);
        vec3 H2 = safeNormalize(L2 + V, N);
        float tDotH1 = clamp(dot(T, H1), -0.999, 0.999);
        float tDotH2 = clamp(dot(T, H2), -0.999, 0.999);
        float aniso1 = safePow(sqrt(max(1e-4, 1.0 - sqr(tDotH1))), 28.0);
        float aniso2 = safePow(sqrt(max(1e-4, 1.0 - sqr(tDotH2))), 18.0);
        float fresnel = 0.08 + 0.92 * safePow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.8);

        vec3 titanium = vec3(0.32, 0.36, 0.42);
        vec3 rimCol = vec3(0.82, 0.92, 1.08);
        vec3 accent = vec3(0.28, 0.84, 1.15);
        if (uStageRig > 0.5 && uStageRig < 1.5) {
          titanium = vec3(0.42, 0.36, 0.28);
          rimCol = vec3(1.12, 0.96, 0.72);
          accent = vec3(1.14, 0.66, 0.24);
        } else if (uStageRig > 1.5 && uStageRig < 2.5) {
          accent = vec3(0.20, 1.02, 0.86);
        }
        accent = rotateHue(accent, uKeyHue * 0.22 + (vStrNorm - 0.5) * 0.08, 0.24);

        vec3 col = titanium * (0.28 + 0.52 * fresnel)
                 + rimCol * (aniso1 * 0.72 + aniso2 * 0.38)
                 + accent * (vPluck * 0.68 + vDisp * 0.42) * (0.55 + 0.45 * sin(vU * 3.14159265));
        col = min(col, vec3(1.85));
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const strMesh = new THREE.InstancedMesh(strGeo, strMat, STRING_COUNT);
  for (let i = 0; i < STRING_COUNT; i++) {
    const sx = (i / (STRING_COUNT - 1) - 0.5) * STRING_SPAN_W;
    _vecA.set(sx, STRING_BOT_Y, SCULPTURE_Z);
    _eulerA.set(0, 0, 0);
    _quatA.setFromEuler(_eulerA);
    _scaleV.set(1, 1, 1);
    _mat4.compose(_vecA, _quatA, _scaleV);
    strMesh.setMatrixAt(i, _mat4);
  }
  strMesh.instanceMatrix.needsUpdate = true;
  strMesh.frustumCulled = false;
  strMesh.renderOrder = 4;
  track(strMesh);
  scene.add(strMesh);

  // --- Draw 5: 2560x1440 Wet-Obsidian Planar Mirror Floor ---
  const floorGeo = track(new THREE.PlaneGeometry(112, 68));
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
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      ${GLSL3_MW_SAFETY}
      ${GLSL3_MW_NOISE2D}
      void main() {
        vec2 p = vWorldPos.xz;
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));
        float dist = length(cameraPosition - vWorldPos);

        vec2 tc = p * 0.34;
        vec2 tile = abs(fract(tc - 0.5) - 0.5);
        vec2 fw = max(vec2(0.004), vec2(length(vec2(dFdx(tc.x), dFdy(tc.x))), length(vec2(dFdx(tc.y), dFdy(tc.y)))));
        float joint = max(1.0 - smoothstep(0.0, fw.x * 1.4, tile.x), 1.0 - smoothstep(0.0, fw.y * 1.4, tile.y))
                    * (1.0 - smoothstep(0.28, 0.68, max(fw.x, fw.y)));

        float nX = mwValueNoise(p * 0.82) - 0.5;
        float nZ = mwValueNoise(p * 0.82 + vec2(3.1, 6.7)) - 0.5;
        vec3 N = safeNormalize(vec3(nX * 0.016, 1.0, nZ * 0.016), vec3(0.0, 1.0, 0.0));

        vec2 projUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
        vec2 reflUv = clamp(projUv + N.xz * 0.020, vec2(0.002), vec2(0.998));
        vec3 refl = safeVec3(texture(tReflection, reflUv).rgb);
        vec3 reflB = 0.5 * (
          safeVec3(texture(tReflection, clamp(reflUv + vec2(0.0, 0.0028), vec2(0.002), vec2(0.998))).rgb) +
          safeVec3(texture(tReflection, clamp(reflUv - vec2(0.0, 0.0028), vec2(0.002), vec2(0.998))).rgb)
        );
        refl = mix(refl, reflB, 0.28);

        float ndv = clamp(dot(N, V), 0.02, 1.0);
        float fresnel = 0.05 + 0.95 * safePow(1.0 - ndv, 3.8);
        vec3 obsidianBase = vec3(0.0009, 0.0014, 0.0024) + vec3(0.0020, 0.0028, 0.0044) * joint;
        vec3 col = obsidianBase + refl * (0.30 + 0.56 * fresnel) * (1.0 - joint * 0.34);

        float fogFactor = 1.0 - exp(-sqr(dist * 0.015));
        col = mix(col, vec3(0.0006, 0.0010, 0.0020), clamp(fogFactor * 0.85, 0.0, 0.92));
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
    id: 'vogel-sonic-sculpture',
    tier: SCALE_TIERS.TIER_3_OPTICAL,
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 42,
    vFovDeg: 42,
    exposure: 0.94,
    chromatic: 0.0007,
    vignette: 0.24,
    grain: 0.008,
    anamorphic: 0.11,
    anamorphicTint: 0xcbd5e1,
    bloom: { strength: 0.20, radius: 0.24, threshold: 1.42 },
    initialTime: 1.8,
    cameraConfig: { baseDist: 16.5, heroHalfWidth: 12.2, margin: 1.12, minFactor: 0.85, maxFactor: 1.48 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'vogel-sonic-sculpture',
      drawCalls: 5,
      stringCount: STRING_COUNT,
      axialSegments: AXIAL_SEGS,
      stringExcursion: macroExcursion,
      overtoneModeOrder: macroOrder,
      dampingDecay: macroDecay,
      usesPlanarReflection: true,
      usesRaymarching: false,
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
      const safeDt = clamp(Number.isFinite(opts.dt) ? opts.dt : 1 / 60, 0.001, 0.05);
      const mv = opts?.macros || getMacroValues('cin3d-vogel-sonic-sculpture');
      macroExcursion = clamp(Number.isFinite(mv.stringExcursion) ? mv.stringExcursion : 1.0, 0.3, 2.2);
      macroOrder = clamp(Number.isFinite(mv.overtoneModeOrder) ? mv.overtoneModeOrder : 2.0, 1.0, 4.0);
      macroDecay = clamp(Number.isFinite(mv.dampingDecay) ? mv.dampingDecay : 1.0, 0.3, 2.0);

      // Zero-GC damped exponential pluck envelopes per titanium string
      const decayMul = Math.exp(-safeDt * 2.4 * macroDecay);
      for (let i = 0; i < STRING_COUNT; i++) {
        const tr = dsp.transients64[i];
        const nextAmp = Math.max(pluckAmp[i] * decayMul, tr);
        pluckAmp[i] = clamp01(nextAmp);
        const o = i * 4;
        pluckData[o] = Math.round(pluckAmp[i] * 255);
        pluckData[o + 1] = Math.round(clamp01(tr * 1.15 + dsp.bands64[i] * 0.25) * 255);
        pluckData[o + 2] = 0;
        pluckData[o + 3] = 255;
      }
      pluckTex.needsUpdate = true;

      shared.uStringExcursion.value = macroExcursion;
      shared.uOvertoneModeOrder.value = macroOrder;
      shared.uDampingDecay.value = macroDecay;
      syncSharedMasterworkUniforms(shared, s, opts.stageRig ?? 0, _tintColor, tintStr, opts.pixelRatio ?? 1);

      if (opts.camera) {
        const framing = computeMasterworkCameraFraming(opts.aspect ?? 16 / 9, {
          heroHalfWidth: 12.2,
          heroHalfHeight: 5.4,
          vFovDeg: 42,
          margin: 1.12,
          minDist: 14.5,
          maxDist: 28.0,
        });
        // Stationary Studio Camera Lock (strictly a function of aspect only)
        opts.camera.position.set(0.0, 1.45, framing.distance - 0.8);
        _lookTarget.set(0.0, 1.35, SCULPTURE_Z);
        opts.camera.lookAt(_lookTarget);
      }
      return { anamorphic: 0.08 + s.downbeatPulse * 0.06 + s.fastTransient * 0.05 };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}
