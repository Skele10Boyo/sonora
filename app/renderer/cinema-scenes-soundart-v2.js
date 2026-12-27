// Sonora Cinema 3D — Museum-Grade Sound-Art Reference Instruments (Phase 7 / Wave 4)
// 1. cin3d-chladni-resonant-monolith — Stacked 20-plate smoked-glass Chladni eigenmode monolith
//    with titanium corner laser-diode columns, wet obsidian stage floor, and 48K nodal particles (4 draws).
// 2. cin3d-kymatics-acoustic-levitator — Dual opposed phased-array ultrasonic horn rings (64 emitters),
//    Gor'kov standing-wave interference shell, 128 oblate liquid-chrome droplets, 32K nodal mist, bench (5 draws).
// 3. cin3d-chromesthesia-glass-harp — Curved 12-blade crown-glass & dichroic prism amphitheater (C..B),
//    obsidian/brass mount rail, 36 Cauchy-dispersed caustic ribbons, caustic floor, 24K dust motes (5 draws).
//
// Engineering invariants:
// - Pure-GPU GLSL3 (`glslVersion: THREE.GLSL3`), zero raymarching loops, zero corner CRT props
// - 100% NaN/Inf-safe shaders: `sqr(x)` for ALL signed squaring (ZERO `safePow(..., 2.0)`),
//   strict `edge0 < edge1` in every `smoothstep(edge0, edge1, x)`, `clampHdr` `[0.0, 22.0]`
// - Stationary Studio Camera Lock: purely deterministic function of `framing.distance` / `aspect`
// - <= 6 scene draws per scene (4, 5, 5) with lightweight `isSoftwareGl` counts for SwiftShader CI
// - Zero per-frame heap allocations inside `update()`; complete deterministic `.dispose()`
// - Full Color Tray tinting (`uTintColor`, `uTintStrength`) + `stageRig` (`0..3`) + `uChroma[12]` / `uKeyHue`

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';

// ============================================================================
// SHARED ZERO-GC SCRATCH STATE & CONSTANTS
// ============================================================================
const _vecA = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quatA = new THREE.Quaternion();
const _scaleV = new THREE.Vector3(1, 1, 1);
const _upAxis = new THREE.Vector3(0, 1, 0);
const _tintColor = new THREE.Color(0xffffff);

const TAU = Math.PI * 2.0;
const PI = Math.PI;
const GOLDEN_ANGLE = 2.39996322972865332;

// Chladni Resonant Monolith constants (shared between JS twin & GLSL3)
const CM_PLATE_SIZE = 5.4;
const CM_HALF_SIZE = CM_PLATE_SIZE * 0.5;
const CM_Y_MIN = -3.4;
const CM_Y_MAX = 3.4;

// Acoustic Levitator constants
const AL_RING_Y = 3.25;
const AL_RING_RADIUS = 3.8;
const AL_EMITTER_OUTER_COUNT = 20;
const AL_EMITTER_INNER_COUNT = 12;

// Chromesthesia Glass Harp constants
const GH_BLADE_COUNT = 12;
const GH_HALF_SPAN_X = 5.4;
const GH_ARC_RADIUS = 16.0;
const GH_RAIL_Y = -2.2;
const GH_FLOOR_Y = -2.68;
const GH_RI_RED = 1.514;
const GH_RI_GREEN = 1.522;
const GH_RI_BLUE = 1.534;

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

function safeArrSample(arr, idx) {
  if (!arr || idx < 0 || idx >= arr.length) return 0;
  const v = arr[idx];
  return Number.isFinite(v) ? clamp01(v) : 0;
}

function wrap01(v) {
  if (!Number.isFinite(v)) return 0;
  const r = v % 1.0;
  return r < 0 ? r + 1.0 : r;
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
// SHARED GLSL3 SAFETY, ANTI-NAN/INF GUARDS, KEY HUE & TINT HELPERS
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

// Constant-index uniform lookup for strict WebGL2 / GLSL ES 3.00 / SwiftShader portability
const GLSL3_SAMPLE_CHROMA = `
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

// Analytical darkroom stripbox + warm-copper environment dome (zero CubeUV mismatch)
const GLSL3_STUDIO_SOFTBOX_ENV = `
vec3 sampleStudioSoftboxEnv(vec3 R, float rough, float copperGlow, float stageRig, float burst) {
  vec3 r = safeNormalize(R, vec3(0.0, 1.0, 0.0));
  float rg = clamp(safeFloat(rough, 0.08), 0.015, 0.85);
  float soft = mix(0.018, 0.26, rg);

  vec3 env = vec3(0.0046, 0.0064, 0.0124);

  vec3 keyTint = vec3(0.96, 0.99, 1.06);
  vec3 rimTint = vec3(0.74, 0.90, 1.10);
  vec3 copperTint = vec3(0.60, 0.24, 0.055);
  if (stageRig > 0.5 && stageRig < 1.5) {
    keyTint = vec3(1.06, 0.94, 0.80);
    rimTint = vec3(0.96, 0.60, 0.24);
    copperTint = vec3(0.72, 0.26, 0.060);
  } else if (stageRig > 1.5 && stageRig < 2.5) {
    keyTint = vec3(0.90, 1.02, 1.06);
    rimTint = vec3(0.28, 0.96, 0.88);
    copperTint = vec3(0.18, 0.48, 0.58);
  } else if (stageRig > 2.5) {
    keyTint = vec3(0.96, 0.92, 1.10);
    rimTint = vec3(0.70, 0.48, 1.10);
    copperTint = vec3(0.54, 0.20, 0.38);
  }

  float ovY = smoothstep(0.70 - soft * 0.24, 0.94 + soft * 0.04, r.y);
  float ovZ = 1.0 - smoothstep(0.08, 0.22 + soft * 0.24, abs(r.z));
  float ovX = 1.0 - smoothstep(0.34, 0.72 + soft * 0.10, abs(r.x));
  env += keyTint * (ovY * ovZ * ovX) * (1.28 + burst * 1.05);

  float leftStrip = (1.0 - smoothstep(0.055, 0.165 + soft * 0.22, abs(r.x + 0.84)))
                  * (1.0 - smoothstep(0.16, 0.42 + soft * 0.22, abs(r.z + 0.18)))
                  * smoothstep(0.04, 0.24, r.y) * (1.0 - smoothstep(0.72, 0.90, r.y));
  env += keyTint * leftStrip * (1.18 + burst * 0.96);

  float rightStrip = (1.0 - smoothstep(0.050, 0.150 + soft * 0.20, abs(r.x - 0.82)))
                   * (1.0 - smoothstep(0.14, 0.38 + soft * 0.20, abs(r.z - 0.14)))
                   * smoothstep(0.06, 0.26, r.y) * (1.0 - smoothstep(0.68, 0.88, r.y));
  env += rimTint * rightStrip * (1.02 + burst * 1.08);

  float frontStrip = (1.0 - smoothstep(0.045, 0.135 + soft * 0.16, abs(r.x + 0.22)))
                   * smoothstep(0.68 - soft * 0.18, 0.92, r.z)
                   * (1.0 - smoothstep(0.06, 0.19 + soft * 0.18, abs(r.y - 0.40)));
  env += keyTint * frontStrip * (0.88 + burst * 0.78);

  float horiz = 1.0 - smoothstep(0.015, 0.068 + soft * 0.12, abs(r.y - 0.06));
  env += mix(keyTint, rimTint, 0.5) * horiz * (0.14 + burst * 0.20) * smoothstep(0.28, 0.88, abs(r.x));

  float coilBand = (1.0 - smoothstep(0.065, 0.24 + soft * 0.22, abs(r.y + 0.26)))
                 * (0.42 + 0.58 * (1.0 - smoothstep(0.12, 0.88, abs(r.z))));
  env += copperTint * coilBand * (0.36 + copperGlow * 1.05);

  return env;
}
`;

// ============================================================================
// SHARED ISOTROPIC CAMERA FRAMING (4:3 .. 32:9 @ 5K)
// ============================================================================
function computeKineticCameraFraming(aspect = 16 / 9, {
  heroHalfWidth = 7.0,
  heroHalfHeight = 4.5,
  vFovDeg = 40,
  margin = 1.14,
  minDist = 10.0,
  maxDist = 26.0,
} = {}) {
  const safeAspect = clamp(Number.isFinite(aspect) ? aspect : 16 / 9, 0.75, 4.5);
  const safeFov = clamp(Number.isFinite(vFovDeg) ? vFovDeg : 40, 24, 80);
  const safeMargin = clamp(Number.isFinite(margin) ? margin : 1.14, 1.0, 1.8);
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
// SHARED MULTI-FINISH GEOMETRY MERGER (1 DRAW FOR HETEROGENEOUS RIGS)
// ============================================================================
function mergeMultiFinishParts(parts) {
  let totalVerts = 0;
  let totalIndices = 0;

  for (let i = 0; i < parts.length; i++) {
    const geo = parts[i].geometry;
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const count = geo.attributes.position.count;
    totalVerts += count;
    totalIndices += geo.index ? geo.index.count : count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const metalRough = new Float32Array(totalVerts * 2);
  const emissives = new Float32Array(totalVerts * 3);
  const meta = new Float32Array(totalVerts * 2); // .x = partTag, .y = accentSlot (0..1)
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    const geo = part.geometry;
    const posArr = geo.attributes.position.array;
    const normArr = geo.attributes.normal.array;
    const uvAttr = geo.attributes.uv;
    const uvArr = uvAttr ? uvAttr.array : null;
    const count = geo.attributes.position.count;

    const c = part.color || [0.08, 0.10, 0.14];
    const em = part.emissive || [0, 0, 0];
    const met = part.metalness ?? 0.9;
    const rgh = part.roughness ?? 0.3;
    const tag = part.tag ?? 0.0;
    const slot = part.slot ?? 0.0;

    positions.set(posArr, vOffset * 3);
    normals.set(normArr, vOffset * 3);

    for (let v = 0; v < count; v++) {
      const dst2 = (vOffset + v) * 2;
      const dst3 = (vOffset + v) * 3;
      if (uvArr) {
        uvs[dst2] = uvArr[v * 2];
        uvs[dst2 + 1] = uvArr[v * 2 + 1];
      }
      colors[dst3] = c[0];
      colors[dst3 + 1] = c[1];
      colors[dst3 + 2] = c[2];
      metalRough[dst2] = met;
      metalRough[dst2 + 1] = rgh;
      emissives[dst3] = em[0];
      emissives[dst3 + 1] = em[1];
      emissives[dst3 + 2] = em[2];
      meta[dst2] = tag;
      meta[dst2 + 1] = slot;
    }

    if (geo.index) {
      const srcIdx = geo.index.array;
      for (let k = 0; k < srcIdx.length; k++) {
        indices[iOffset + k] = srcIdx[k] + vOffset;
      }
      iOffset += srcIdx.length;
    } else {
      for (let k = 0; k < count; k++) {
        indices[iOffset + k] = k + vOffset;
      }
      iOffset += count;
    }

    vOffset += count;
    geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  merged.setAttribute('aMetalRough', new THREE.BufferAttribute(metalRough, 2));
  merged.setAttribute('aEmissive', new THREE.BufferAttribute(emissives, 3));
  merged.setAttribute('aMeta', new THREE.BufferAttribute(meta, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  return merged;
}

// ============================================================================
// SHARED ZERO-GC MULTI-SCALE DSP + CHROMA/BEAT/KEY PACKER (64x1 RGBA8)
// .r = bands64, .g = peaks64, .b = transients64, .a = 255
// ============================================================================
function createSoundArtV2DspPack() {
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
    energy: 0,
    bass: 0,
    mid: 0,
    high: 0,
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
    const safeDt = clamp(dt, 0.001, 0.05);
    const t = Number.isFinite(b.simTime)
      ? b.simTime
      : (Number.isFinite(b.time) ? b.time : scalars.time + safeDt);

    scalars.time = t;
    scalars.idleBlend = clamp01(b.idleBlend ?? 0);
    scalars.energy = clamp01(b.energy ?? 0.24);
    scalars.bass = clamp01(b.bass ?? 0.22);
    scalars.mid = clamp01(b.mid ?? 0.20);
    scalars.high = clamp01(b.high ?? 0.18);
    scalars.centroid = clamp01(b.spectralCentroid ?? 0.5);
    scalars.fastTransient = clamp01(b.fastTransient ?? b.spectralFlux ?? 0);
    scalars.punchGroove = clamp01(b.punchGroove ?? b.subBass ?? scalars.bass);
    scalars.macroEnvelope = clamp01(b.macroEnvelope ?? b.energy ?? 0.24);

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
      scalars.fastTransient = Math.max(scalars.fastTransient, syntheticBeat * 0.58 * idleMix);
      scalars.punchGroove = Math.max(scalars.punchGroove, (0.18 + syntheticBeat * 0.48) * idleMix);
    }

    // Null-safe chroma12 (copy from ballistics/audioData or derive cleanly from bands64)
    const srcC = (b.chroma12 && b.chroma12.length >= 12)
      ? b.chroma12
      : ((ad.chroma12 && ad.chroma12.length >= 12) ? ad.chroma12 : null);
    if (srcC) {
      for (let i = 0; i < 12; i++) {
        chroma12[i] = safeArrSample(srcC, i);
      }
    } else {
      for (let i = 0; i < 12; i++) chroma12[i] = 0;
      for (let k = 0; k < 64; k++) {
        // Octave-fold 64 log bins across 12 pitch classes with slight weighting to mid harmonics
        const octW = k < 10 ? 0.65 : (k < 46 ? 1.0 : 0.72);
        const pc = k % 12;
        const v = bands64[k] * octW + transients64[k] * 0.32;
        if (v > chroma12[pc]) chroma12[pc] = Math.min(1.0, v * 0.85 + chroma12[pc] * 0.15);
        else chroma12[pc] = Math.min(1.0, chroma12[pc] + v * 0.18);
      }
      if (idleMix > 0.25 && !srcB) {
        for (let i = 0; i < 12; i++) {
          const pulse = 0.5 + 0.5 * Math.sin(t * 0.9 + i * 0.82);
          const triad = (i === 0 || i === 4 || i === 7 || i === 11) ? 0.26 : 0.08;
          chroma12[i] = clamp01(chroma12[i] * (1.0 - idleMix * 0.55) + (triad + pulse * 0.28) * idleMix * 0.55);
        }
      }
    }

    // Null-safe beatPhase & downbeatPulse
    synthBeatPhase = wrap01(synthBeatPhase + safeDt * (1.9 + scalars.punchGroove * 0.45));
    const rawPhase = Number.isFinite(b.beatPhase)
      ? b.beatPhase
      : (Number.isFinite(ad.beatPhase) ? ad.beatPhase : synthBeatPhase);
    scalars.beatPhase = wrap01(rawPhase);

    const rawDownbeat = Number.isFinite(b.downbeatPulse)
      ? b.downbeatPulse
      : (Number.isFinite(ad.downbeatPulse)
        ? ad.downbeatPulse
        : clamp01(scalars.fastTransient * 0.88 + Math.max(0.0, scalars.punchGroove - 0.52) * 0.55));
    scalars.downbeatPulse = clamp01(rawDownbeat);

    // Null-safe keyHue = (keyHueDeg ?? 0) / 360.0
    const rawHueDeg = Number.isFinite(b.keyHueDeg)
      ? b.keyHueDeg
      : (Number.isFinite(ad.keyHueDeg) ? ad.keyHueDeg : 0);
    const wrappedHueDeg = ((rawHueDeg % 360.0) + 360.0) % 360.0;
    scalars.keyHue = wrappedHueDeg / 360.0;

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

// Helper for creating uniform blocks consistently across all 3 scenes
function createSharedSoundArtUniforms(dsp) {
  return {
    uAudioSpectrumTex: { value: dsp.texture },
    uChroma: { value: dsp.chroma12 },
    uBeatPhase: { value: 0.0 },
    uDownbeatPulse: { value: 0.0 },
    uKeyHue: { value: 0.0 },
    uKeyIndex: { value: 0.0 },
    uFastTransient: { value: 0.0 },
    uPunchGroove: { value: 0.0 },
    uMacroEnvelope: { value: 0.0 },
    uStageRig: { value: 0.0 },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
    uTime: { value: 0.0 },
    uPixelRatio: { value: 1.0 },
  };
}

function syncSharedSoundArtUniforms(u, s, stageRig, tintColor, tintStr, pixelRatio) {
  u.uBeatPhase.value = s.beatPhase;
  u.uDownbeatPulse.value = s.downbeatPulse;
  u.uKeyHue.value = s.keyHue;
  u.uKeyIndex.value = s.keyIndex;
  u.uFastTransient.value = s.fastTransient;
  u.uPunchGroove.value = s.punchGroove;
  u.uMacroEnvelope.value = s.macroEnvelope;
  u.uStageRig.value = Number.isFinite(stageRig) ? stageRig : 0;
  u.uTintColor.value.copy(tintColor);
  u.uTintStrength.value = tintStr;
  u.uTime.value = s.time;
  u.uPixelRatio.value = clamp(Number.isFinite(pixelRatio) ? pixelRatio : 1.0, 0.5, 4.0);
}

// Helper to build a single beveled square smoked-glass optical plate geometry centered at origin
function createBeveledSquarePlateGeometry(size, thickness, bevel = 0.022, corner = 0.14) {
  const h = size * 0.5;
  const r = Math.min(corner, h * 0.25);
  const shape = new THREE.Shape();
  shape.moveTo(-h + r, -h);
  shape.lineTo(h - r, -h);
  shape.quadraticCurveTo(h, -h, h, -h + r);
  shape.lineTo(h, h - r);
  shape.quadraticCurveTo(h, h, h - r, h);
  shape.lineTo(-h + r, h);
  shape.quadraticCurveTo(-h, h, -h, h - r);
  shape.lineTo(-h, -h + r);
  shape.quadraticCurveTo(-h, -h, -h + r, -h);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 6,
  });
  // Extrude runs along +Z; rotate so the slab is horizontal in XZ with Y = thickness
  geo.center();
  geo.rotateX(-PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

// Helper to build a vertical beveled triangular/trapezoidal optical crown-glass prism blade
function createBeveledPrismBladeGeometry(width, depth, height) {
  const hw = width * 0.5;
  const shape = new THREE.Shape();
  // Isosceles faceted optical prism cross-section in XZ (extruded along +Z, then rotated to Y)
  shape.moveTo(-hw, -depth * 0.42);
  shape.lineTo(hw, -depth * 0.42);
  shape.lineTo(hw * 0.62, depth * 0.18);
  shape.lineTo(0.0, depth * 0.58);
  shape.lineTo(-hw * 0.62, depth * 0.18);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.024,
    bevelSize: 0.02,
    bevelSegments: 2,
    curveSegments: 1,
  });
  // Rotate so extrusion axis +Z maps to +Y, base resting at y = 0
  geo.rotateX(-PI * 0.5);
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    geo.translate(0, -geo.boundingBox.min.y, 0);
  }
  geo.computeVertexNormals();
  return geo;
}

// Shared shader chunk for stage-rig palette + key-hue rotation
const GLSL3_SOUNDART_V2_PALETTE = `
void soundArtV2Palette(
  float rig,
  float keyHue,
  vec3 tintCol,
  float tintStr,
  out vec3 primaryCol,
  out vec3 secondaryCol,
  out vec3 coreCol
) {
  if (rig > 0.5 && rig < 1.5) {
    primaryCol = vec3(1.18, 0.68, 0.18);
    secondaryCol = vec3(0.24, 0.62, 1.24);
    coreCol = vec3(1.38, 1.22, 0.92);
  } else if (rig > 1.5 && rig < 2.5) {
    primaryCol = vec3(0.14, 1.12, 0.86);
    secondaryCol = vec3(0.20, 0.68, 1.28);
    coreCol = vec3(1.06, 1.42, 1.32);
  } else if (rig > 2.5) {
    primaryCol = vec3(0.56, 0.36, 1.28);
    secondaryCol = vec3(0.20, 0.88, 1.22);
    coreCol = vec3(1.18, 1.14, 1.46);
  } else {
    primaryCol = vec3(0.14, 0.82, 1.26);
    secondaryCol = vec3(1.14, 0.56, 0.22);
    coreCol = vec3(1.08, 1.28, 1.44);
  }
  primaryCol = rotateHue(primaryCol, keyHue, 0.42);
  secondaryCol = rotateHue(secondaryCol, keyHue + 0.18, 0.28);
  if (tintStr > 0.004) {
    primaryCol = applyLuminanceTint(primaryCol, tintCol, tintStr);
    secondaryCol = applyLuminanceTint(secondaryCol, tintCol, tintStr);
    coreCol = applyLuminanceTint(coreCol, tintCol, tintStr);
  }
}
`;

// Shared chassis PBR shader using GLSL3_STUDIO_SOFTBOX_ENV
function createMultiFinishChassisMaterial(uniforms, accentGain = 0.65) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    vertexShader: `
      in vec3 aColor;
      in vec2 aMetalRough;
      in vec3 aEmissive;
      in vec2 aMeta;
      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out vec3 vAlbedo;
      out vec2 vMetalRough;
      out vec3 vEmissive;
      out vec2 vMeta;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vAlbedo = aColor;
        vMetalRough = aMetalRough;
        vEmissive = aEmissive;
        vMeta = aMeta;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in vec3 vAlbedo;
      in vec2 vMetalRough;
      in vec3 vEmissive;
      in vec2 vMeta;
      out vec4 fragColor;

      uniform sampler2D uAudioSpectrumTex;
      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SAMPLE_CHROMA}
      ${GLSL3_STUDIO_SOFTBOX_ENV}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float NdotV = clamp(dot(N, V), 0.0, 1.0);
        vec3 R = reflect(-V, N);

        float metal = clamp(vMetalRough.x, 0.0, 1.0);
        float rough = clamp(vMetalRough.y, 0.08, 0.72);
        vec3 F0 = mix(vec3(0.04), vAlbedo, metal);
        vec3 fresnel = F0 + (vec3(1.0) - F0) * safePow(1.0 - NdotV, 5.0);

        vec3 env = sampleStudioSoftboxEnv(R, rough, uPunchGroove * 0.45 + uDownbeatPulse * 0.35, uStageRig, uFastTransient * 0.40);
        vec3 primaryCol, secondaryCol, coreCol;
        soundArtV2Palette(uStageRig, uKeyHue, uTintColor, uTintStrength, primaryCol, secondaryCol, coreCol);

        float slot = clamp(vMeta.y, 0.0, 1.0);
        vec3 sp = texelFetch(uAudioSpectrumTex, ivec2(clamp(int(slot * 63.0 + 0.5), 0, 63), 0), 0).rgb;
        float cIdx = sampleChroma(int(slot * 11.0 + 0.5));
        float diodePulse = 0.22 + sp.b * 0.58 + uFastTransient * 0.35 + uDownbeatPulse * 0.42 + cIdx * 0.30;

        vec3 emRaw = vEmissive;
        float emMag = length(emRaw);
        vec3 em = emMag > 0.001
          ? mix(emRaw, primaryCol * emMag, 0.55) * diodePulse * ${accentGain.toFixed(3)}
          : vec3(0.0);

        // Subtle rim catch for machined bevel legibility against darkroom obsidian
        float rim = safePow(1.0 - NdotV, 3.2);
        vec3 col = vAlbedo * (0.14 + 0.06 * rim) + env * fresnel * 0.56 + em;
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  });
}

// ============================================================================
// PURE-JS HELPER 1: CHLADNI RESONANT MONOLITH EIGENMODE FIELD
// ============================================================================
/**
 * Pure deterministic analytical twin of the `chladni-resonant-monolith` square-plate
 * Chladni standing-wave eigenmode field. Evaluates Ritz free-plate nodal contours
 * `cos(n*pi*u)*cos(m*pi*v) - cos(m*pi*u)*cos(n*pi*v)` with transient/downbeat morphing.
 */
export function evaluateChladniMonolithNodeField({
  x = 0,
  z = 0,
  plateIdx = 0,
  nMode = 2,
  mMode = 3,
  transient = 0,
  downbeat = 0,
} = {}) {
  const px = clamp(Number.isFinite(x) ? x : 0, -CM_HALF_SIZE, CM_HALF_SIZE);
  const pz = clamp(Number.isFinite(z) ? z : 0, -CM_HALF_SIZE, CM_HALF_SIZE);
  const pIdx = clamp(Math.floor(Number.isFinite(plateIdx) ? plateIdx : 0), 0, 63);
  const tr = clamp01(transient);
  const db = clamp01(downbeat);

  const nBase = clamp(Number.isFinite(nMode) ? nMode : 2, 1, 9);
  const mBase = clamp(Number.isFinite(mMode) ? mMode : 3, 1, 9);
  const modeN = Math.abs(nBase - mBase) < 0.2 ? nBase : nBase;
  const modeM = Math.abs(nBase - mBase) < 0.2 ? nBase + 1 : mBase;

  // Normalized plate coordinates [-1, 1] shifted to [0, 1] for symmetric nodal lattices
  const u = (px / CM_HALF_SIZE) * 0.5 + 0.5;
  const v = (pz / CM_HALF_SIZE) * 0.5 + 0.5;

  const kn = modeN * PI;
  const km = modeM * PI;
  const cnu = Math.cos(kn * u);
  const snu = Math.sin(kn * u);
  const cmv = Math.cos(km * v);
  const smv = Math.sin(km * v);
  const cmu = Math.cos(km * u);
  const smu = Math.sin(km * u);
  const cnv = Math.cos(kn * v);
  const snv = Math.sin(kn * v);

  const psiBase = cnu * cmv - cmu * cnv;
  const dBaseDu = -kn * snu * cmv + km * smu * cnv;
  const dBaseDv = -km * cnu * smv + kn * cmu * snv;

  // Harmonic overtone morph driven by downbeat pulse & plate stratum index
  const morphMix = clamp01(db * 0.55 + tr * 0.25);
  const n2 = modeN + 1;
  const m2 = modeM + 1;
  const kn2 = n2 * PI;
  const km2 = m2 * PI;
  const phaseOff = pIdx * 0.17;
  const c2nu = Math.cos(kn2 * u + phaseOff);
  const s2nu = Math.sin(kn2 * u + phaseOff);
  const c2mv = Math.cos(km2 * v - phaseOff * 0.7);
  const s2mv = Math.sin(km2 * v - phaseOff * 0.7);
  const c2mu = Math.cos(km2 * u + phaseOff);
  const s2mu = Math.sin(km2 * u + phaseOff);
  const c2nv = Math.cos(kn2 * v - phaseOff * 0.7);
  const s2nv = Math.sin(kn2 * v - phaseOff * 0.7);

  const psiAlt = c2nu * c2mv - c2mu * c2nv;
  const dAltDu = -kn2 * s2nu * c2mv + km2 * s2mu * c2nv;
  const dAltDv = -km2 * c2nu * s2mv + kn2 * c2mu * s2nv;

  const psi = psiBase * (1.0 - morphMix) + psiAlt * morphMix;
  const scaleInv = 0.5 / CM_HALF_SIZE;
  const gradX = (dBaseDu * (1.0 - morphMix) + dAltDu * morphMix) * scaleInv;
  const gradZ = (dBaseDv * (1.0 - morphMix) + dAltDv * morphMix) * scaleInv;
  const gradMag = Math.sqrt(gradX * gradX + gradZ * gradZ);
  const absPsi = Math.abs(psi);
  const nodalWidth = 0.085 + tr * 0.035;
  const nodalIntensity = Math.exp(-(psi * psi) / (nodalWidth * nodalWidth));
  const displacementY = psi * (0.018 + tr * 0.032 + db * 0.022);

  return {
    psi: Number.isFinite(psi) ? psi : 0,
    absPsi: Number.isFinite(absPsi) ? absPsi : 0,
    nodalIntensity: Number.isFinite(nodalIntensity) ? nodalIntensity : 0,
    gradX: Number.isFinite(gradX) ? gradX : 0,
    gradZ: Number.isFinite(gradZ) ? gradZ : 0,
    gradMag: Number.isFinite(gradMag) ? gradMag : 0,
    modeN,
    modeM,
    displacementY: Number.isFinite(displacementY) ? displacementY : 0,
  };
}

// ============================================================================
// SCENE 1: CHLADNI RESONANT MONOLITH (`cin3d-chladni-resonant-monolith`)
// 4 Scene Draws Total: 20 plates + 4 corner laser columns + obsidian floor + 48K particles
// ============================================================================
export function buildChladniResonantMonolithScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);

  scene.background = new THREE.Color(0x020308);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createSoundArtV2DspPack());
  const sharedUniforms = createSharedSoundArtUniforms(dsp);

  const plateCount = isSoft ? 12 : 20;
  const particleCount = isSoft ? 10000 : 48000;
  sharedUniforms.uPlateCount = { value: plateCount };
  sharedUniforms.uIsSoft = { value: isSoft ? 1.0 : 0.0 };

  // --- Draw 1: 20 (12 soft) Stacked Beveled Smoked-Glass Optical Plates (InstancedMesh) ---
  const plateGeo = track(createBeveledSquarePlateGeometry(CM_PLATE_SIZE, 0.068, 0.020, 0.14));
  const plateMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: sharedUniforms,
    vertexShader: `
      flat out int vPlateIdx;
      out vec3 vLocalPos;
      out vec3 vLocalNormal;
      out vec3 vWorldPos;
      out vec3 vWorldNormal;

      void main() {
        vPlateIdx = gl_InstanceID;
        vLocalPos = position;
        vLocalNormal = normal;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * (mat3(instanceMatrix) * normal));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      flat in int vPlateIdx;
      in vec3 vLocalPos;
      in vec3 vLocalNormal;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      out vec4 fragColor;

      uniform sampler2D uAudioSpectrumTex;
      uniform float uChroma[12];
      uniform float uBeatPhase;
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;
      uniform float uPlateCount;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SAMPLE_CHROMA}
      ${GLSL3_STUDIO_SOFTBOX_ENV}
      ${GLSL3_SOUNDART_V2_PALETTE}

      float chladniPsi(vec2 uv01, float n, float m, float phaseOff) {
        float kn = n * 3.14159265359;
        float km = m * 3.14159265359;
        return cos(kn * uv01.x + phaseOff) * cos(km * uv01.y - phaseOff * 0.65)
             - cos(km * uv01.x + phaseOff) * cos(kn * uv01.y - phaseOff * 0.65);
      }

      void main() {
        float pNorm = float(vPlateIdx) / max(1.0, uPlateCount - 1.0);
        int specBin = clamp(int(pNorm * 58.0 + 2.0), 0, 63);
        vec3 sp = texelFetch(uAudioSpectrumTex, ivec2(specBin, 0), 0).rgb;
        float bandVal = sp.r;
        float peakVal = sp.g;
        float trVal = sp.b;
        int chIdx = vPlateIdx % 12;
        float chromaVal = sampleChroma(chIdx);

        vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        vec3 R = reflect(-V, N);
        float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = 0.04 + 0.68 * safePow(1.0 - ndv, 3.6);

        vec3 primaryCol, secondaryCol, coreCol;
        soundArtV2Palette(uStageRig, uKeyHue, uTintColor, uTintStrength, primaryCol, secondaryCol, coreCol);
        vec3 plateHueCol = rotateHue(primaryCol, pNorm * 0.22 - 0.11 + uKeyHue * 0.35, 0.48);

        // Mode progression stacked vertically across plates + downbeat morphing
        float modePhase = pNorm * 6.0 + uTime * 0.08 + uDownbeatPulse * 0.85;
        int idxA = vPlateIdx % 8;
        float nA = 1.0;
        float mA = 2.0;
        if (idxA == 1) { nA = 1.0; mA = 3.0; }
        else if (idxA == 2) { nA = 2.0; mA = 3.0; }
        else if (idxA == 3) { nA = 2.0; mA = 5.0; }
        else if (idxA == 4) { nA = 3.0; mA = 4.0; }
        else if (idxA == 5) { nA = 2.0; mA = 4.0; }
        else if (idxA == 6) { nA = 3.0; mA = 5.0; }
        else if (idxA == 7) { nA = 4.0; mA = 5.0; }

        float nB = nA + 1.0;
        float mB = mA + 1.0;
        float morphT = smoothstep(0.05, 0.95, 0.5 + 0.5 * sin(modePhase * 0.65) + uDownbeatPulse * 0.42 - 0.20);

        vec2 uv01 = clamp(vLocalPos.xz / 5.4 + 0.5, vec2(0.0), vec2(1.0));
        float pOff = float(vPlateIdx) * 0.13 + sin(uTime * 0.32 + float(vPlateIdx) * 0.4) * 0.06;
        float psiA = chladniPsi(uv01, nA, mA, pOff);
        float psiB = chladniPsi(uv01, nB, mB, pOff * 1.15);
        float psi = mix(psiA, psiB, morphT);

        // Euclidean derivative anti-aliasing for razor-sharp 5K nodal lines (zero bare fwidth)
        float fwPsi = max(1e-4, length(vec2(dFdx(psi), dFdy(psi))));
        float lineHalf = 0.052 + trVal * 0.022;
        float nodalTight = 1.0 - smoothstep(max(0.005, lineHalf - fwPsi * 1.35), lineHalf + fwPsi * 1.65, abs(psi));
        float nodalHalo = exp(-sqr(psi / (0.14 + trVal * 0.045))) * 0.36;

        // Secondary subtle fine harmonic fringe
        float fineWave = cos(psi * 9.0 - uBeatPhase * 6.2831853);
        float fwFine = max(1e-4, length(vec2(dFdx(fineWave), dFdy(fineWave))));
        float fineAtten = 1.0 - smoothstep(0.45, 1.45, fwFine);
        float fineRing = smoothstep(0.62, 0.96, fineWave) * fineAtten * (0.04 + 0.10 * bandVal);

        // Smoked-glass bevel & edge-lit laser rim
        float edgeMax = max(abs(vLocalPos.x), abs(vLocalPos.z));
        float isSide = 1.0 - smoothstep(0.55, 0.92, abs(vLocalNormal.y));
        float edgeBand = smoothstep(2.50, 2.71, edgeMax);
        float laserEdge = clamp(edgeBand * 0.72 + isSide * 0.95, 0.0, 1.0);
        // Corner diode proximity falloff so light attenuates organically into smoked glass
        vec2 cCorner = vec2(2.70) - abs(vLocalPos.xz);
        float cornerGlow = exp(-dot(cCorner, cCorner) * 0.55);

        vec3 env = sampleStudioSoftboxEnv(R, 0.09, uPunchGroove * 0.25, uStageRig, uFastTransient * 0.35);
        vec3 smokedGlass = vec3(0.0036, 0.0056, 0.0110) + env * fresnel * 0.22;

        float excite = 0.28 + bandVal * 0.44 + trVal * 0.68 + chromaVal * 0.24 + uDownbeatPulse * 0.34;
        float topBottomAtten = smoothstep(0.0, 0.12, abs(vLocalNormal.y)) * 0.78 + 0.22;
        vec3 nodalCol = mix(plateHueCol, coreCol, nodalTight * 0.48) * (nodalTight * 0.88 + nodalHalo * 0.46) * excite * topBottomAtten;
        vec3 edgeCol = mix(plateHueCol, secondaryCol, 0.22 * (1.0 - cornerGlow))
                     * laserEdge * (0.14 + cornerGlow * 0.44 + peakVal * 0.22 + trVal * 0.38 + uFastTransient * 0.24);
        vec3 fineCol = mix(plateHueCol, secondaryCol, 0.45) * fineRing * excite;

        // Slight energy damping per plate so 20 overlapping sheets stay crisp without whiteout
        float stackGain = mix(0.62, 0.84, 1.0 - (uPlateCount - 12.0) / 8.0 * 0.22);
        vec3 col = smokedGlass + (nodalCol + fineCol) * stackGain + edgeCol * 0.72;
        col = applyLuminanceTint(col, uTintColor, uTintStrength);

        float alpha = clamp(
          0.075 + fresnel * 0.16 + nodalTight * 0.42 + nodalHalo * 0.12 + laserEdge * 0.36,
          0.06,
          0.74
        );
        fragColor = vec4(clampHdr(col), alpha);
      }
    `,
  }));

  const plateMesh = new THREE.InstancedMesh(plateGeo, plateMat, plateCount);
  for (let i = 0; i < plateCount; i++) {
    const u = plateCount > 1 ? i / (plateCount - 1) : 0.5;
    const y = CM_Y_MIN + u * (CM_Y_MAX - CM_Y_MIN);
    _vecA.set(0, y, 0);
    _quatA.identity();
    _scaleV.set(1, 1, 1);
    _mat4.compose(_vecA, _quatA, _scaleV);
    plateMesh.setMatrixAt(i, _mat4);
  }
  plateMesh.instanceMatrix.needsUpdate = true;
  plateMesh.renderOrder = 2;
  disposables.push(plateMesh);
  scene.add(plateMesh);

  // --- Draw 2: 4 Precision Dark-Anodized Titanium Corner Columns & Laser Diode Emitters (1 merged draw) ---
  const chassisParts = [];
  const colOff = CM_HALF_SIZE + 0.14;
  const colCorners = [
    [-colOff, -colOff],
    [colOff, -colOff],
    [colOff, colOff],
    [-colOff, colOff],
  ];

  for (let c = 0; c < 4; c++) {
    const cx = colCorners[c][0];
    const cz = colCorners[c][1];
    const inwardAng = Math.atan2(-cz, -cx);

    // Octagonal machined titanium pillar
    const pillar = new THREE.CylinderGeometry(0.115, 0.125, 7.52, 8);
    pillar.translate(cx, -0.02, cz);
    chassisParts.push({
      geometry: pillar,
      color: [0.058, 0.068, 0.086],
      metalness: 0.94,
      roughness: 0.26,
      emissive: [0, 0, 0],
      slot: c / 3,
    });

    // Machined base foot flange & top cap
    const baseFoot = new THREE.CylinderGeometry(0.24, 0.29, 0.20, 8);
    baseFoot.translate(cx, -3.68, cz);
    chassisParts.push({
      geometry: baseFoot,
      color: [0.042, 0.048, 0.062],
      metalness: 0.92,
      roughness: 0.32,
      emissive: [0, 0, 0],
      slot: c / 3,
    });
    const topCap = new THREE.CylinderGeometry(0.18, 0.21, 0.16, 8);
    topCap.translate(cx, 3.74, cz);
    chassisParts.push({
      geometry: topCap,
      color: [0.075, 0.086, 0.108],
      metalness: 0.95,
      roughness: 0.22,
      emissive: [0, 0, 0],
      slot: c / 3,
    });

    // Per-plate laser diode emitter collars aiming into smoked-glass corners
    for (let i = 0; i < plateCount; i++) {
      const u = plateCount > 1 ? i / (plateCount - 1) : 0.5;
      const py = CM_Y_MIN + u * (CM_Y_MAX - CM_Y_MIN);

      const collar = new THREE.BoxGeometry(0.22, 0.11, 0.16);
      collar.rotateY(-inwardAng);
      collar.translate(cx * 0.96, py, cz * 0.96);
      chassisParts.push({
        geometry: collar,
        color: [0.12, 0.14, 0.17],
        metalness: 0.94,
        roughness: 0.24,
        emissive: [0, 0, 0],
        slot: u,
      });

      const diode = new THREE.BoxGeometry(0.08, 0.036, 0.06);
      diode.rotateY(-inwardAng);
      diode.translate(cx * 0.935, py, cz * 0.935);
      chassisParts.push({
        geometry: diode,
        color: [0.55, 0.72, 0.92],
        metalness: 0.35,
        roughness: 0.18,
        emissive: [0.32, 0.95, 1.38],
        slot: u,
      });
    }
  }

  // Top & bottom perimeter dark-titanium tie frames (4 beams each)
  for (const frameY of [-3.64, 3.66]) {
    for (let side = 0; side < 4; side++) {
      const span = colOff * 2.0 + 0.12;
      const beam = new THREE.BoxGeometry(
        side % 2 === 0 ? span : 0.12,
        0.10,
        side % 2 === 0 ? 0.12 : span
      );
      const bx = side === 1 ? colOff : (side === 3 ? -colOff : 0);
      const bz = side === 0 ? -colOff : (side === 2 ? colOff : 0);
      beam.translate(bx, frameY, bz);
      chassisParts.push({
        geometry: beam,
        color: [0.048, 0.056, 0.072],
        metalness: 0.92,
        roughness: 0.30,
        emissive: [0, 0, 0],
        slot: side / 3,
      });
    }
  }

  const chassisGeo = track(mergeMultiFinishParts(chassisParts));
  const chassisMat = track(createMultiFinishChassisMaterial(sharedUniforms, 0.72));
  const chassisMesh = new THREE.Mesh(chassisGeo, chassisMat);
  chassisMesh.renderOrder = 1;
  scene.add(chassisMesh);

  // --- Draw 3: Wet Dark-Obsidian Stage Floor ---
  const floorGeo = track(new THREE.PlaneGeometry(72, 46));
  floorGeo.rotateX(-PI * 0.5);
  const floorMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: sharedUniforms,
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
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        vec2 p = vWorldPos.xz;
        vec2 tc = p * 0.36;
        vec2 tile = abs(fract(tc - 0.5) - 0.5);
        vec2 fw = max(vec2(0.004), vec2(length(vec2(dFdx(tc.x), dFdy(tc.x))), length(vec2(dFdx(tc.y), dFdy(tc.y)))));
        float joint = max(1.0 - smoothstep(0.0, fw.x * 1.45, tile.x), 1.0 - smoothstep(0.0, fw.y * 1.45, tile.y));

        vec3 primaryCol, secondaryCol, coreCol;
        soundArtV2Palette(uStageRig, uKeyHue, uTintColor, uTintStrength, primaryCol, secondaryCol, coreCol);

        // Projected Chladni caustic glow from the lowest smoked-glass plate
        vec2 uv01 = p / 5.4 + 0.5;
        float inside = exp(-max(0.0, max(abs(p.x), abs(p.y)) - 2.65) * 1.25);
        float psi = cos(2.0 * 3.14159265 * uv01.x + uTime * 0.08) * cos(3.0 * 3.14159265 * uv01.y)
                  - cos(3.0 * 3.14159265 * uv01.x + uTime * 0.08) * cos(2.0 * 3.14159265 * uv01.y);
        float caustic = exp(-sqr(psi * 5.2)) * inside;

        float rSq = dot(p, p);
        float pool = exp(-rSq * 0.055);
        float cornerGlow = 0.0;
        for (int i = 0; i < 4; i++) {
          vec2 corner = vec2(i == 1 || i == 2 ? 2.84 : -2.84, i >= 2 ? 2.84 : -2.84);
          cornerGlow += exp(-dot(p - corner, p - corner) * 0.9);
        }

        float distFade = exp(-rSq * 0.0018);
        vec3 base = vec3(0.0022, 0.0032, 0.0066) + vec3(0.008, 0.011, 0.018) * joint * distFade;
        float excite = 0.24 + uPunchGroove * 0.34 + uFastTransient * 0.42 + uDownbeatPulse * 0.40;
        vec3 refl = primaryCol * (pool * 0.14 + caustic * 0.24) * excite
                  + secondaryCol * cornerGlow * (0.045 + uFastTransient * 0.09);

        vec3 col = base + refl * distFade;
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = -3.78;
  floorMesh.renderOrder = 0;
  scene.add(floorMesh);

  // --- Draw 4: 48,000 (10,000 soft) 3D Nodal Photonic Scatter Particles ---
  const pPos = new Float32Array(particleCount * 3);
  const pSeed = new Float32Array(particleCount * 4);
  const rng = mulberry32(71041);
  for (let i = 0; i < particleCount; i++) {
    pPos[i * 3] = 0;
    pPos[i * 3 + 1] = 0;
    pPos[i * 3 + 2] = 0;
    pSeed[i * 4] = i % plateCount;
    pSeed[i * 4 + 1] = rng(); // u01
    pSeed[i * 4 + 2] = rng(); // v01
    pSeed[i * 4 + 3] = rng(); // jitter / species
  }
  const pGeo = track(new THREE.BufferGeometry());
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('aSeed', new THREE.BufferAttribute(pSeed, 4));
  const pMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: sharedUniforms,
    vertexShader: `
      in vec4 aSeed;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;
      uniform float uPlateCount;
      uniform float uPixelRatio;

      out vec3 vColor;
      out float vAlpha;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SAMPLE_CHROMA}
      ${GLSL3_SOUNDART_V2_PALETTE}

      float chladniPsi(vec2 uv01, float n, float m, float phaseOff) {
        float kn = n * 3.14159265359;
        float km = m * 3.14159265359;
        return cos(kn * uv01.x + phaseOff) * cos(km * uv01.y - phaseOff * 0.65)
             - cos(km * uv01.x + phaseOff) * cos(kn * uv01.y - phaseOff * 0.65);
      }

      void main() {
        int pIdx = clamp(int(aSeed.x + 0.5), 0, 31);
        float pNorm = float(pIdx) / max(1.0, uPlateCount - 1.0);
        float py = mix(${CM_Y_MIN.toFixed(2)}, ${CM_Y_MAX.toFixed(2)}, pNorm);

        vec3 sp = texelFetch(uAudioSpectrumTex, ivec2(clamp(int(pNorm * 58.0 + 2.0), 0, 63), 0), 0).rgb;
        float bandVal = sp.r;
        float trVal = sp.b;
        int chIdx = pIdx % 12;
        float chromaVal = sampleChroma(chIdx);

        int idxA = pIdx % 8;
        float nA = 1.0;
        float mA = 2.0;
        if (idxA == 1) { nA = 1.0; mA = 3.0; }
        else if (idxA == 2) { nA = 2.0; mA = 3.0; }
        else if (idxA == 3) { nA = 2.0; mA = 5.0; }
        else if (idxA == 4) { nA = 3.0; mA = 4.0; }
        else if (idxA == 5) { nA = 2.0; mA = 4.0; }
        else if (idxA == 6) { nA = 3.0; mA = 5.0; }
        else if (idxA == 7) { nA = 4.0; mA = 5.0; }

        float modePhase = pNorm * 6.0 + uTime * 0.08 + uDownbeatPulse * 0.85;
        float morphT = smoothstep(0.05, 0.95, 0.5 + 0.5 * sin(modePhase * 0.65) + uDownbeatPulse * 0.42 - 0.20);
        vec2 uv01 = aSeed.yz;
        float pOff = float(pIdx) * 0.13 + sin(uTime * 0.32 + float(pIdx) * 0.4) * 0.06;
        float psi = mix(chladniPsi(uv01, nA, mA, pOff), chladniPsi(uv01, nA + 1.0, mA + 1.0, pOff * 1.15), morphT);

        // Concentrate photonic motes brightly on nodal lines; hover excited dust slightly above glass
        float nodalMask = exp(-sqr(psi * 5.4));
        float lift = (0.048 + abs(psi) * 0.032 + trVal * 0.085 + uDownbeatPulse * 0.055)
                   * (0.4 + 0.6 * sin(uTime * 3.8 + aSeed.w * 6.2831853 + float(pIdx)));

        float px = (uv01.x - 0.5) * 5.26;
        float pz = (uv01.y - 0.5) * 5.26;
        vec3 pos = vec3(px, py + lift, pz);
        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        float zDist = max(2.0, -mv.z);

        vec3 primaryCol, secondaryCol, coreCol;
        soundArtV2Palette(uStageRig, uKeyHue, uTintColor, uTintStrength, primaryCol, secondaryCol, coreCol);
        vec3 pCol = rotateHue(primaryCol, pNorm * 0.22 - 0.11 + uKeyHue * 0.35, 0.48);
        vColor = mix(pCol, coreCol, nodalMask * 0.55);
        vAlpha = nodalMask * (0.28 + bandVal * 0.38 + trVal * 0.68 + chromaVal * 0.28 + uFastTransient * 0.32);

        gl_PointSize = clamp((8.0 + aSeed.w * 10.0 + trVal * 6.0) * uPixelRatio / zDist, 0.85, 2.8);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vColor;
      in float vAlpha;
      uniform float uIsSoft;
      out vec4 fragColor;
      ${GLSL3_SAFETY_HELPERS}
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float core = exp(-(sqr(c.x) + sqr(c.y)) * 18.0);
        float gain = uIsSoft > 0.5 ? 0.52 : 0.18;
        fragColor = vec4(clampHdr(vColor * core * vAlpha * gain), 1.0);
      }
    `,
  }));
  const particlePoints = new THREE.Points(pGeo, pMat);
  particlePoints.frustumCulled = false;
  particlePoints.renderOrder = 3;
  scene.add(particlePoints);

  return {
    id: 'chladni-resonant-monolith',
    tier: SCALE_TIERS.TIER_3_OPTICAL,
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 40,
    vFovDeg: 40,
    exposure: 0.88,
    chromatic: 0.0008,
    vignette: 0.24,
    grain: 0.009,
    anamorphic: 0.12,
    anamorphicTint: 0x38bdf8,
    bloom: { strength: 0.24, radius: 0.26, threshold: 1.38 },
    initialTime: 1.6,
    cameraConfig: { baseDist: 18.9, heroHalfWidth: 5.8, margin: 1.15, minFactor: 0.88, maxFactor: 1.50 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'chladni-resonant-monolith',
      drawCalls: 4,
      plateCount,
      particleCount,
      usesRaymarching: false,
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
      pixelRatio = 1,
    } = {}) {
      const s = dsp.update(b, audioData, dt);
      const tintStr = clamp01(Number(colorTintStrength) || 0);
      if (colorTintHex && tintStr > 0.004) _tintColor.set(colorTintHex);
      else _tintColor.setHex(0xffffff);

      syncSharedSoundArtUniforms(sharedUniforms, s, stageRig, _tintColor, tintStr, pixelRatio);

      if (camera) {
        const framing = computeKineticCameraFraming(aspect, {
          heroHalfWidth: 5.8,
          heroHalfHeight: 6.0,
          vFovDeg: 40,
          margin: 1.15,
          minDist: 16.0,
          maxDist: 25.0,
        });
        // Stationary Studio Camera Lock (strictly a function of framing.distance / aspect)
        const yawFixed = 0.44;
        const elevFixed = 0.34;
        const horiz = Math.cos(elevFixed) * framing.distance;
        camera.position.set(
          Math.sin(yawFixed) * horiz,
          Math.sin(elevFixed) * framing.distance + 0.15,
          Math.cos(yawFixed) * horiz
        );
        _lookTarget.set(0, -0.05, 0);
        camera.lookAt(_lookTarget);
      }

      return {
        anamorphic: 0.10 + s.fastTransient * 0.10 + s.downbeatPulse * 0.06,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// PURE-JS HELPER 2: GOR'KOV ACOUSTIC LEVITATOR RADIATION POTENTIAL
// ============================================================================
/**
 * Pure deterministic analytical twin of the `kymatics-acoustic-levitator`
 * standing-wave Gor'kov acoustic radiation potential `U = f1*<p^2> - f2*<|v|^2>`.
 * Dense liquid droplets settle at pressure nodes (`cos(waveK * y) = 0`) where `U` hits minima.
 */
export function evaluateAcousticLevitatorPotential({
  r = 0,
  y = 0,
  waveK = 3.2,
  pressureAmp = 0.8,
  transient = 0,
} = {}) {
  const rad = Math.abs(clamp(Number.isFinite(r) ? r : 0, 0, 10));
  const yy = clamp(Number.isFinite(y) ? y : 0, -6, 6);
  const k = clamp(Number.isFinite(waveK) ? waveK : 3.2, 0.5, 16.0);
  const amp = clamp(Number.isFinite(pressureAmp) ? pressureAmp : 0.8, 0.0, 2.5);
  const tr = clamp01(transient);

  const waistSq = 2.6 * 2.6;
  const gEnv = Math.exp(-(rad * rad) / (2.0 * waistSq));
  const sideLobe = 0.82 + 0.18 * Math.cos(1.35 * rad);
  const radialEnv = gEnv * sideLobe;
  const dRadialEnv = gEnv * (
    -(rad / waistSq) * sideLobe - 0.18 * 1.35 * Math.sin(1.35 * rad)
  );

  const ky = k * yy;
  const cosKY = Math.cos(ky);
  const sinKY = Math.sin(ky);

  const effAmp = amp * (1.0 + tr * 0.38);
  const pressure = effAmp * radialEnv * cosKY;
  const vy = effAmp * radialEnv * sinKY;
  const vr = (effAmp * dRadialEnv * cosKY) / Math.max(0.8, k);

  // Normalized Gor'kov radiation potential (minima at pressure nodes cos(k*y) = 0)
  const pSq = pressure * pressure;
  const vSq = vy * vy + vr * vr;
  const potential = 0.62 * pSq - 0.38 * vSq;

  // Axial radiation restoring force F_y = -dU/dy
  const envSq = radialEnv * radialEnv;
  const forceY = 2.0 * k * effAmp * effAmp * envSq * sinKY * cosKY;

  const nodeWidth = Math.max(0.08, effAmp * 0.28);
  const nodeStrength = Math.exp(-(pSq) / (nodeWidth * nodeWidth)) * radialEnv;
  const oblateness = clamp(1.0 + effAmp * 0.28 + tr * 0.34, 1.0, 1.95);

  return {
    pressure: Number.isFinite(pressure) ? pressure : 0,
    potential: Number.isFinite(potential) ? potential : 0,
    forceY: Number.isFinite(forceY) ? forceY : 0,
    nodeStrength: Number.isFinite(nodeStrength) ? nodeStrength : 0,
    oblateness: Number.isFinite(oblateness) ? oblateness : 1.0,
    radialEnv: Number.isFinite(radialEnv) ? radialEnv : 0,
  };
}

// ============================================================================
// SCENE 2: KYMATICS ACOUSTIC LEVITATOR (`cin3d-kymatics-acoustic-levitator`)
// 5 Scene Draws Total: dual horn rings + pressure shell + 128 droplets + 32K mist + bench
// ============================================================================
export function buildKymaticsAcousticLevitatorScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);

  scene.background = new THREE.Color(0x030712);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createSoundArtV2DspPack());
  const sharedUniforms = createSharedSoundArtUniforms(dsp);

  const dropCount = isSoft ? 64 : 128;
  const mistCount = isSoft ? 8000 : 32000;
  sharedUniforms.uIsSoft = { value: isSoft ? 1.0 : 0.0 };

  // --- Draw 1: Dual Opposed Top/Bottom Phased-Array Ultrasonic Transducer Rings (64 copper/gunmetal horns) ---
  const arrayParts = [];
  for (const sgn of [-1, 1]) {
    const ringY = sgn * AL_RING_Y;

    // Anodized dark-gunmetal machined carrier ring + chamfered inner lip
    const carrier = new THREE.TorusGeometry(AL_RING_RADIUS, 0.24, 12, 48);
    carrier.rotateX(PI * 0.5);
    carrier.translate(0, ringY + sgn * 0.14, 0);
    arrayParts.push({
      geometry: carrier,
      color: [0.095, 0.108, 0.138],
      metalness: 0.90,
      roughness: 0.28,
      emissive: [0, 0, 0],
      slot: sgn > 0 ? 0.8 : 0.2,
    });

    const innerLip = new THREE.TorusGeometry(AL_RING_RADIUS - 1.15, 0.14, 10, 40);
    innerLip.rotateX(PI * 0.5);
    innerLip.translate(0, ringY + sgn * 0.22, 0);
    arrayParts.push({
      geometry: innerLip,
      color: [0.13, 0.148, 0.185],
      metalness: 0.92,
      roughness: 0.22,
      emissive: [0, 0, 0],
      slot: sgn > 0 ? 0.7 : 0.3,
    });

    // Concave carrier dish backing cap
    const dishCap = new THREE.CylinderGeometry(AL_RING_RADIUS + 0.22, AL_RING_RADIUS + 0.10, 0.14, 48, 1, false);
    dishCap.translate(0, ringY + sgn * 0.36, 0);
    arrayParts.push({
      geometry: dishCap,
      color: [0.068, 0.080, 0.106],
      metalness: 0.86,
      roughness: 0.34,
      emissive: [0, 0, 0],
      slot: sgn > 0 ? 0.9 : 0.1,
    });

    // 32 ultrasonic horn emitters per dish (20 outer + 12 inner => 64 total!)
    const rings = [
      { count: AL_EMITTER_OUTER_COUNT, rad: AL_RING_RADIUS - 0.18, tilt: 0.38, scale: 1.0 },
      { count: AL_EMITTER_INNER_COUNT, rad: AL_RING_RADIUS - 1.28, tilt: 0.22, scale: 0.92 },
    ];
    for (let rIdx = 0; rIdx < rings.length; rIdx++) {
      const cfg = rings[rIdx];
      for (let k = 0; k < cfg.count; k++) {
        const theta = (k / cfg.count) * TAU + (rIdx * 0.15);
        const ex = Math.cos(theta) * cfg.rad;
        const ez = Math.sin(theta) * cfg.rad;
        const slot = k / cfg.count;

        // Point inward toward acoustic cavity center
        _vecA.set(-Math.cos(theta) * Math.sin(cfg.tilt), -sgn * Math.cos(cfg.tilt), -Math.sin(theta) * Math.sin(cfg.tilt)).normalize();
        _quatA.setFromUnitVectors(_upAxis, _vecA);

        // Gunmetal piezoelectric driver body
        const body = new THREE.CylinderGeometry(0.16 * cfg.scale, 0.19 * cfg.scale, 0.30, 10);
        body.applyQuaternion(_quatA);
        body.translate(ex, ringY + sgn * 0.06, ez);
        arrayParts.push({
          geometry: body,
          color: [0.22, 0.25, 0.31],
          metalness: 0.90,
          roughness: 0.26,
          emissive: [0, 0, 0],
          slot,
        });

        // Flared machined copper acoustic horn nozzle
        const horn = new THREE.CylinderGeometry(0.24 * cfg.scale, 0.11 * cfg.scale, 0.22, 12, 1, true);
        horn.applyQuaternion(_quatA);
        horn.translate(ex + _vecA.x * 0.22, ringY + sgn * 0.06 + _vecA.y * 0.22, ez + _vecA.z * 0.22);
        arrayParts.push({
          geometry: horn,
          color: [0.78, 0.42, 0.19],
          metalness: 0.94,
          roughness: 0.22,
          emissive: [0.06, 0.025, 0.008],
          slot,
        });

        // Subtle recessed ultrasonic phase emitter pip
        const pip = new THREE.CylinderGeometry(0.055 * cfg.scale, 0.055 * cfg.scale, 0.04, 8);
        pip.applyQuaternion(_quatA);
        pip.translate(ex + _vecA.x * 0.18, ringY + sgn * 0.06 + _vecA.y * 0.18, ez + _vecA.z * 0.18);
        arrayParts.push({
          geometry: pip,
          color: [0.72, 0.88, 1.0],
          metalness: 0.25,
          roughness: 0.18,
          emissive: [0.34, 0.95, 1.48],
          slot,
        });
      }
    }
  }

  // 4 slender rear-angled dark-titanium tie struts (clear unobstructed front sightline)
  const strutAngles = [1.05, 2.09, 4.19, 5.24];
  for (let s = 0; s < strutAngles.length; s++) {
    const a = strutAngles[s];
    const sx = Math.cos(a) * (AL_RING_RADIUS + 0.18);
    const sz = Math.sin(a) * (AL_RING_RADIUS + 0.18);
    const strut = new THREE.CylinderGeometry(0.068, 0.068, AL_RING_Y * 2.0 + 0.28, 8);
    strut.translate(sx, 0, sz);
    arrayParts.push({
      geometry: strut,
      color: [0.11, 0.128, 0.16],
      metalness: 0.92,
      roughness: 0.24,
      emissive: [0, 0, 0],
      slot: s / 3,
    });
  }

  const arrayGeo = track(mergeMultiFinishParts(arrayParts));
  const arrayMat = track(createMultiFinishChassisMaterial(sharedUniforms, 0.92));
  const arrayMesh = new THREE.Mesh(arrayGeo, arrayMat);
  arrayMesh.renderOrder = 1;
  scene.add(arrayMesh);

  // --- Draw 2: Central Standing-Wave Gor'kov Pressure-Well Interference Field Shell ---
  const shellGeo = track(new THREE.CylinderGeometry(2.75, 2.75, 5.95, 64, 48, true));
  // Subtle hourglass acoustic focal waist shaping
  const shPos = shellGeo.attributes.position;
  for (let i = 0; i < shPos.count; i++) {
    const py = shPos.getY(i);
    const ny = py / 2.975;
    const waist = 0.80 + 0.34 * ny * ny;
    shPos.setX(i, shPos.getX(i) * waist);
    shPos.setZ(i, shPos.getZ(i) * waist);
  }
  shellGeo.computeVertexNormals();

  const shellMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: sharedUniforms,
    vertexShader: `
      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in vec2 vUv;
      out vec4 fragColor;

      uniform sampler2D uAudioSpectrumTex;
      uniform float uBeatPhase;
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 0.0, 1.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float facing = clamp(abs(dot(N, V)), 0.0, 1.0);
        // Smooth schlieren side-illumination fading cleanly at both rim & front center
        float rimBand = safePow(1.0 - facing, 1.45) * 0.72 + facing * 0.28;

        float ny = clamp(vWorldPos.y / 3.0, -1.0, 1.0);
        float endFade = (1.0 - smoothstep(0.76, 1.0, abs(ny)));

        // Standing-wave Gor'kov pressure wells (7 nodal bands spanning cavity)
        float waveK = 3.67 + uDownbeatPulse * 0.35;
        float ph = waveK * vWorldPos.y + sin(uTime * 1.4 + abs(vWorldPos.y) * 1.6) * (0.08 + uFastTransient * 0.14);
        float pressure = cos(ph);
        float fwP = max(1e-4, length(vec2(dFdx(pressure), dFdy(pressure))));
        float aaWell = 1.0 - smoothstep(max(0.01, 0.13 - fwP * 1.2), 0.21 + fwP * 1.4, abs(pressure));

        // Counter-propagating ultrasonic schlieren fringe shimmer
        float schlieren = 0.5 + 0.5 * cos(waveK * 2.0 * abs(vWorldPos.y) - uTime * 3.8 - uBeatPhase * 6.2831853);
        float specU = clamp(abs(ny) * 0.85, 0.0, 1.0);
        vec3 sp = texture(uAudioSpectrumTex, vec2(specU, 0.5)).rgb;

        vec3 primaryCol, secondaryCol, coreCol;
        soundArtV2Palette(uStageRig, uKeyHue, uTintColor, uTintStrength, primaryCol, secondaryCol, coreCol);
        vec3 laserCol = mix(primaryCol, rotateHue(vec3(0.28, 0.96, 1.32), uKeyHue, 0.65), 0.45);

        float amp = 0.135 + sp.r * 0.12 + sp.b * 0.18 + uDownbeatPulse * 0.18 + uFastTransient * 0.14;
        vec3 col = laserCol * (aaWell * 0.92 + schlieren * 0.24 + 0.11) * rimBand * endFade * amp
                 + secondaryCol * aaWell * safePow(1.0 - facing, 2.4) * endFade * (0.10 + uFastTransient * 0.16);

        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), clamp(amp * rimBand * endFade, 0.0, 0.72));
      }
    `,
  }));
  const shellMesh = new THREE.Mesh(shellGeo, shellMat);
  shellMesh.renderOrder = 2;
  scene.add(shellMesh);

  // --- Draw 3: 128 (64 soft) GPU-Instanced Liquid-Chrome / Dichroic Micro-Droplets ---
  const dropGeo = track(new THREE.IcosahedronGeometry(1.0, isSoft ? 2 : 3));
  const dropDataArr = new Float32Array(dropCount * 4);
  const dropPhaseArr = new Float32Array(dropCount * 2);

  // Distribute suspended droplets strictly inside the 7 acoustic nodal planes
  const planeYs = [-2.14, -1.43, -0.71, 0.0, 0.71, 1.43, 2.14];
  const dRng = mulberry32(41917);
  for (let i = 0; i < dropCount; i++) {
    let px = 0;
    let py = 0;
    let pz = 0;
    let radius = 0.12;
    let planeIdx = 3;

    if (i < 7) {
      // 7 axial hero liquid-chrome suspended spheres along central standing-wave axis
      planeIdx = i;
      py = planeYs[i];
      radius = i === 3 ? 0.34 : (i === 2 || i === 4 ? 0.27 : (i === 1 || i === 5 ? 0.21 : 0.16));
    } else {
      const rem = i - 7;
      planeIdx = rem % 7;
      py = planeYs[planeIdx];
      const rank = Math.floor(rem / 7);
      const rNorm = (rank + 0.5) / Math.max(1, Math.ceil((dropCount - 7) / 7));
      const ringR = 0.56 + Math.pow(rNorm, 0.72) * 1.78;
      const theta = i * GOLDEN_ANGLE + planeIdx * 0.41;
      px = Math.cos(theta) * ringR;
      pz = Math.sin(theta) * ringR;
      radius = 0.052 + (1.0 - rNorm) * 0.088 + dRng() * 0.025;
    }

    dropDataArr[i * 4] = px;
    dropDataArr[i * 4 + 1] = py;
    dropDataArr[i * 4 + 2] = pz;
    dropDataArr[i * 4 + 3] = radius;
    dropPhaseArr[i * 2] = planeIdx;
    dropPhaseArr[i * 2 + 1] = dRng();
  }
  dropGeo.setAttribute('aDropData', new THREE.InstancedBufferAttribute(dropDataArr, 4));
  dropGeo.setAttribute('aDropPhase', new THREE.InstancedBufferAttribute(dropPhaseArr, 2));

  const dropMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: sharedUniforms,
    vertexShader: `
      in vec4 aDropData;
      in vec2 aDropPhase;

      uniform sampler2D uAudioSpectrumTex;
      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uTime;

      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out float vCapillary;
      out float vPlaneNorm;
      out float vSeed;

      ${GLSL3_SAFETY_HELPERS}

      vec3 deformDroplet(vec3 unitP, float oblateXZ, float oblateY, float capAmp, float t, float seed, out float capDisp) {
        float theta = acos(clamp(unitP.y, -1.0, 1.0));
        float phi = atan(unitP.z, unitP.x);
        // Kelvin capillary harmonics (l=2,3,4 zonal + sectoral acoustic standing modes)
        float h2 = (3.0 * sqr(unitP.y) - 1.0) * sin(t * 4.4 + seed * 6.2831853);
        float h3 = sin(theta * 3.0) * cos(phi * 3.0 + t * 2.8 + seed * 12.0);
        float h4 = sin(theta * 4.0 - t * 3.2) * cos(phi * 2.0 - seed * 8.0);
        capDisp = (h2 * 0.42 + h3 * 0.36 + h4 * 0.22) * capAmp;
        vec3 p = unitP * (1.0 + clamp(capDisp, -0.22, 0.28));
        p.x *= oblateXZ;
        p.z *= oblateXZ;
        p.y *= oblateY;
        return p;
      }

      void main() {
        vec3 center = aDropData.xyz;
        float rad = max(0.03, aDropData.w);
        float pIdx = aDropPhase.x;
        float seed = aDropPhase.y;
        float pNorm = clamp(pIdx / 6.0, 0.0, 1.0);

        int specBin = clamp(int(pNorm * 48.0 + 4.0), 0, 63);
        vec3 sp = texelFetch(uAudioSpectrumTex, ivec2(specBin, 0), 0).rgb;
        float squeeze = clamp(0.14 + uDownbeatPulse * 0.42 + uFastTransient * 0.28 + sp.b * 0.26 + uPunchGroove * 0.16, 0.08, 0.72);
        float oblateXZ = 1.0 + squeeze * 0.44;
        float oblateY = clamp(1.0 / max(0.45, sqr(oblateXZ)), 0.42, 0.96);
        float capAmp = 0.025 + sp.r * 0.055 + sp.b * 0.09 + uFastTransient * 0.06;

        vec3 u = safeNormalize(position, vec3(0.0, 1.0, 0.0));
        float capDisp = 0.0;
        vec3 defP = deformDroplet(u, oblateXZ, oblateY, capAmp, uTime, seed, capDisp);

        // Analytical tangent finite-difference normal for crisp warped stripbox chrome reflections
        vec3 refUp = abs(u.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
        vec3 T = safeNormalize(cross(refUp, u), vec3(1.0, 0.0, 0.0));
        vec3 B = safeNormalize(cross(u, T), vec3(0.0, 0.0, 1.0));
        float eps = 0.04;
        float d1 = 0.0;
        float d2 = 0.0;
        vec3 pT = deformDroplet(safeNormalize(u + T * eps, u), oblateXZ, oblateY, capAmp, uTime, seed, d1);
        vec3 pB = deformDroplet(safeNormalize(u + B * eps, u), oblateXZ, oblateY, capAmp, uTime, seed, d2);
        vec3 nLocal = safeNormalize(cross(pB - defP, pT - defP), u);
        if (dot(nLocal, u) < 0.0) nLocal = -nLocal;

        // Subtle acoustic nodal micro-bobbing
        float bob = sin(uTime * 3.2 + seed * 6.2831853 + pIdx) * (0.014 + sp.b * 0.032 + uDownbeatPulse * 0.025);
        vec3 wp = center + vec3(0.0, bob, 0.0) + defP * rad;

        vWorldPos = wp;
        vWorldNormal = safeNormalize(nLocal, vec3(0.0, 1.0, 0.0));
        vCapillary = capDisp;
        vPlaneNorm = pNorm;
        vSeed = seed;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in float vCapillary;
      in float vPlaneNorm;
      in float vSeed;
      out vec4 fragColor;

      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_STUDIO_SOFTBOX_ENV}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        vec3 R = reflect(-V, N);
        float ndv = clamp(dot(N, V), 0.0, 1.0);

        // Liquid chrome Schlick Fresnel + razor-sharp darkroom stripboxes
        float fresnel = 0.72 + 0.28 * safePow(1.0 - ndv, 4.0);
        vec3 env = sampleStudioSoftboxEnv(R, 0.035, 0.35 + uPunchGroove * 0.55, uStageRig, uFastTransient * 0.55 + uDownbeatPulse * 0.45);

        // Dichroic thin-film interference rim shifting subtly with view angle & keyHue
        float filmPhase = ndv * 2.1 + uKeyHue + vPlaneNorm * 0.16 + vCapillary * 2.4;
        vec3 iridescence = 0.5 + 0.5 * cos(6.2831853 * (filmPhase + vec3(0.0, 0.33, 0.67)));

        vec3 primaryCol, secondaryCol, coreCol;
        soundArtV2Palette(uStageRig, uKeyHue, uTintColor, uTintStrength, primaryCol, secondaryCol, coreCol);

        float rim = safePow(1.0 - ndv, 2.4);
        vec3 col = env * fresnel * 1.38
                 + iridescence * rim * (0.58 + uFastTransient * 0.48 + uDownbeatPulse * 0.36)
                 + primaryCol * safePow(max(0.0, abs(R.x)), 2.8) * (0.24 + uFastTransient * 0.28)
                 + vec3(0.042, 0.056, 0.088);

        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const dropMesh = new THREE.InstancedMesh(dropGeo, dropMat, dropCount);
  _mat4.identity();
  for (let i = 0; i < dropCount; i++) {
    dropMesh.setMatrixAt(i, _mat4);
  }
  dropMesh.instanceMatrix.needsUpdate = true;
  dropMesh.frustumCulled = false;
  dropMesh.renderOrder = 3;
  disposables.push(dropMesh);
  scene.add(dropMesh);

  // --- Draw 4: 32,000 (8,000 soft) Trapped Nodal Mist Particles ---
  const mPos = new Float32Array(mistCount * 3);
  const mSeed = new Float32Array(mistCount * 4);
  const mRng = mulberry32(99103);
  for (let i = 0; i < mistCount; i++) {
    mPos[i * 3] = 0;
    mPos[i * 3 + 1] = 0;
    mPos[i * 3 + 2] = 0;
    mSeed[i * 4] = i % 7;          // acoustic pressure node plane index
    mSeed[i * 4 + 1] = mRng() * TAU; // azimuth
    mSeed[i * 4 + 2] = Math.pow(mRng(), 0.65); // radial distribution
    mSeed[i * 4 + 3] = mRng();     // jitter / size
  }
  const mistGeo = track(new THREE.BufferGeometry());
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  mistGeo.setAttribute('aSeed', new THREE.BufferAttribute(mSeed, 4));
  const mistMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: sharedUniforms,
    vertexShader: `
      in vec4 aSeed;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;
      uniform float uPixelRatio;

      out vec3 vColor;
      out float vAlpha;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        float planeIdx = aSeed.x;
        float pNorm = planeIdx / 6.0;
        float baseY = (planeIdx - 3.0) * 0.713;
        float speed = 0.22 + (1.0 - aSeed.z) * 0.45 + (planeIdx - 3.0) * 0.04;
        float ang = aSeed.y + uTime * speed;
        float rad = aSeed.z * (2.55 + uDownbeatPulse * 0.24);

        vec3 sp = texelFetch(uAudioSpectrumTex, ivec2(clamp(int(pNorm * 52.0 + 4.0), 0, 63), 0), 0).rgb;
        float spreadY = (0.045 + aSeed.z * 0.095) * (1.0 - uDownbeatPulse * 0.35 + sp.b * 0.65);
        float y = baseY + sin(aSeed.w * 42.0 + uTime * 2.4 + ang * 2.0) * spreadY;

        vec3 pos = vec3(cos(ang) * rad, y, sin(ang) * rad);
        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        float zDist = max(2.0, -mv.z);

        vec3 primaryCol, secondaryCol, coreCol;
        soundArtV2Palette(uStageRig, uKeyHue, uTintColor, uTintStrength, primaryCol, secondaryCol, coreCol);
        float sideLit = 0.55 + 0.45 * abs(cos(ang - 0.35));
        float gaussR = exp(-sqr(rad * 0.52));

        vColor = mix(primaryCol, coreCol, 0.36 + gaussR * 0.38);
        vAlpha = gaussR * sideLit * (0.42 + sp.r * 0.38 + sp.b * 0.58 + uFastTransient * 0.30 + uPunchGroove * 0.20);
        gl_PointSize = clamp((8.5 + aSeed.w * 10.0 + sp.b * 4.5) * uPixelRatio / zDist, 1.0, 2.8);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vColor;
      in float vAlpha;
      uniform float uIsSoft;
      out vec4 fragColor;
      ${GLSL3_SAFETY_HELPERS}
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float core = exp(-(sqr(c.x) + sqr(c.y)) * 18.0);
        float gain = uIsSoft > 0.5 ? 0.62 : 0.20;
        fragColor = vec4(clampHdr(vColor * core * vAlpha * gain), 1.0);
      }
    `,
  }));
  const mistPoints = new THREE.Points(mistGeo, mistMat);
  mistPoints.frustumCulled = false;
  mistPoints.renderOrder = 4;
  scene.add(mistPoints);

  // --- Draw 5: Dark Obsidian Optical Bench Base ---
  const benchGeo = track(new THREE.PlaneGeometry(72, 46));
  benchGeo.rotateX(-PI * 0.5);
  const benchMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: sharedUniforms,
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

      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        vec2 p = vWorldPos.xz;
        float r = length(p);
        vec3 primaryCol, secondaryCol, coreCol;
        soundArtV2Palette(uStageRig, uKeyHue, uTintColor, uTintStrength, primaryCol, secondaryCol, coreCol);

        // Optical breadboard hole pattern (M6 tapped grid with Euclidean derivative AA)
        vec2 g = fract(p * 1.0) - 0.5;
        float fw = max(0.01, length(vec2(dFdx(p.x), dFdy(p.x))));
        float hole = 1.0 - smoothstep(max(0.02, 0.055 - fw * 0.5), 0.075 + fw * 0.8, length(g));
        float gridFade = exp(-r * r * 0.010);

        // Concentric calibration ring engravings under transducer cavity
        float ringDist = abs(fract(r * 0.5) - 0.5);
        float engRing = (1.0 - smoothstep(0.0, 0.015 + fw * 0.5, ringDist)) * (1.0 - smoothstep(3.8, 7.2, r));

        float ringPool = exp(-sqr((r - 3.8) * 0.80));
        float centerPool = exp(-r * r * 0.11);
        float distFade = exp(-r * r * 0.0014);

        vec3 base = vec3(0.0055, 0.0082, 0.0155);
        base += vec3(0.016, 0.022, 0.036) * engRing;
        base -= base * hole * gridFade * 0.48;

        float excite = 0.28 + uPunchGroove * 0.34 + uFastTransient * 0.46 + uDownbeatPulse * 0.38;
        vec3 refl = primaryCol * centerPool * 0.34 * excite
                  + vec3(0.76, 0.40, 0.16) * ringPool * (0.14 + uPunchGroove * 0.12);

        vec3 col = base + refl * distFade;
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const benchMesh = new THREE.Mesh(benchGeo, benchMat);
  benchMesh.position.y = -3.68;
  benchMesh.renderOrder = 0;
  scene.add(benchMesh);

  return {
    id: 'kymatics-acoustic-levitator',
    tier: SCALE_TIERS.TIER_3_OPTICAL,
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 40,
    vFovDeg: 40,
    exposure: 1.04,
    chromatic: 0.0009,
    vignette: 0.22,
    grain: 0.009,
    anamorphic: 0.14,
    anamorphicTint: 0x38bdf8,
    bloom: { strength: 0.32, radius: 0.30, threshold: 1.22 },
    initialTime: 1.4,
    cameraConfig: { baseDist: 17.8, heroHalfWidth: 6.0, margin: 1.15, minFactor: 0.86, maxFactor: 1.48 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'kymatics-acoustic-levitator',
      drawCalls: 5,
      emitterCount: (AL_EMITTER_OUTER_COUNT + AL_EMITTER_INNER_COUNT) * 2,
      dropletCount: dropCount,
      mistCount,
      usesRaymarching: false,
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
      pixelRatio = 1,
    } = {}) {
      const s = dsp.update(b, audioData, dt);
      const tintStr = clamp01(Number(colorTintStrength) || 0);
      if (colorTintHex && tintStr > 0.004) _tintColor.set(colorTintHex);
      else _tintColor.setHex(0xffffff);

      syncSharedSoundArtUniforms(sharedUniforms, s, stageRig, _tintColor, tintStr, pixelRatio);

      if (camera) {
        const framing = computeKineticCameraFraming(aspect, {
          heroHalfWidth: 6.0,
          heroHalfHeight: 5.65,
          vFovDeg: 40,
          margin: 1.15,
          minDist: 15.0,
          maxDist: 25.0,
        });
        // Stationary Studio Camera Lock (strictly a function of framing.distance / aspect)
        const elevFixed = 0.22;
        camera.position.set(
          0.0,
          Math.sin(elevFixed) * framing.distance,
          Math.cos(elevFixed) * framing.distance
        );
        _lookTarget.set(0, -0.05, 0);
        camera.lookAt(_lookTarget);
      }

      return {
        anamorphic: 0.10 + s.fastTransient * 0.12 + s.downbeatPulse * 0.08,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// PURE-JS HELPER 3: CHROMESTHESIA GLASS HARP CAUSTIC RIBBON FIELD
// ============================================================================
/**
 * Pure deterministic analytical twin of the `chromesthesia-glass-harp` Cauchy
 * spectral dispersion caustic ribbon emitted by each of the 12 C..B prism blades.
 */
export function evaluateChromesthesiaCausticRibbon({
  bladeIdx = 0,
  u = 0.5,
  v = 0.5,
  chromaVal = 0.4,
  transient = 0,
  keyIndex = 0,
} = {}) {
  const bIdx = ((Math.floor(Number.isFinite(bladeIdx) ? bladeIdx : 0) % 12) + 12) % 12;
  const kIdx = ((Math.floor(Number.isFinite(keyIndex) ? keyIndex : 0) % 12) + 12) % 12;
  const uu = clamp01(u);
  const vv = clamp01(v);
  const ch = clamp01(chromaVal);
  const tr = clamp01(transient);

  // Harmonic semitone distance from key tonic (root, 5th, major/minor 3rd get resonant affinity)
  const rawDiff = Math.abs(bIdx - kIdx);
  const semiDist = Math.min(rawDiff, 12 - rawDiff);
  const keyAffinity = semiDist === 0 ? 1.0
    : (semiDist === 5 ? 0.88
      : (semiDist === 3 || semiDist === 4 ? 0.76
        : (semiDist === 2 ? 0.52 : 0.34)));

  // Cauchy dispersion angular offset normalized between crown-glass R (1.514) .. B (1.534)
  const cauchySpread = (GH_RI_BLUE - GH_RI_RED) * (1.8 + uu * 5.2 + tr * 1.4);
  const vCenter = vv - 0.5;
  const profR = Math.exp(-((vCenter + cauchySpread) * (vCenter + cauchySpread)) / 0.045);
  const profG = Math.exp(-(vCenter * vCenter) / 0.042);
  const profB = Math.exp(-((vCenter - cauchySpread) * (vCenter - cauchySpread)) / 0.048);

  const lengthFade = Math.sin(uu * PI * 0.92 + 0.08) * Math.exp(-uu * 1.15);
  const amp = (0.14 + ch * 0.86 + tr * 0.72) * (0.62 + 0.38 * keyAffinity) * lengthFade;

  const bladeHue = ((bIdx * 30) % 360) / 360.0;
  const intensityR = clamp(profR * amp * 1.25, 0.0, 4.0);
  const intensityG = clamp(profG * amp * 1.18, 0.0, 4.0);
  const intensityB = clamp(profB * amp * 1.32, 0.0, 4.0);
  const alpha = clamp(Math.max(intensityR, intensityG, intensityB) * 0.65, 0.0, 1.0);

  return {
    intensityR: Number.isFinite(intensityR) ? intensityR : 0,
    intensityG: Number.isFinite(intensityG) ? intensityG : 0,
    intensityB: Number.isFinite(intensityB) ? intensityB : 0,
    dispersionSpread: Number.isFinite(cauchySpread) ? cauchySpread : 0,
    keyAffinity,
    alpha: Number.isFinite(alpha) ? alpha : 0,
    bladeHue,
  };
}

// ============================================================================
// SCENE 3: CHROMESTHESIA GLASS HARP (`cin3d-chromesthesia-glass-harp`)
// 5 Scene Draws Total: 12 prism blades + brass/obsidian rail + 36 ribbons + caustic floor + 24K motes
// ============================================================================
export function buildChromesthesiaGlassHarpScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);

  scene.background = new THREE.Color(0x03050c);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createSoundArtV2DspPack());
  const sharedUniforms = createSharedSoundArtUniforms(dsp);

  const moteCount = isSoft ? 6000 : 24000;
  sharedUniforms.uIsSoft = { value: isSoft ? 1.0 : 0.0 };

  // Precompute deterministic curved amphitheater coordinates for the 12 C..B prism blades
  const bladeX = new Float32Array(GH_BLADE_COUNT);
  const bladeZ = new Float32Array(GH_BLADE_COUNT);
  const bladeAng = new Float32Array(GH_BLADE_COUNT);
  const bladeH = new Float32Array(GH_BLADE_COUNT);
  for (let i = 0; i < GH_BLADE_COUNT; i++) {
    const u = i / (GH_BLADE_COUNT - 1);
    const x = -GH_HALF_SPAN_X + u * (GH_HALF_SPAN_X * 2.0);
    const ang = Math.asin(clamp(x / GH_ARC_RADIUS, -0.9, 0.9));
    // Concave amphitheater curve sweeping forward at the wings
    const z = (GH_ARC_RADIUS - Math.cos(ang) * GH_ARC_RADIUS) - 1.55;
    // Grand harp silhouette: taller bass prisms (C) sweeping smoothly to crisp treble (B)
    const h = 5.45 - u * 1.95 + Math.sin(u * PI) * 0.35;
    bladeX[i] = x;
    bladeZ[i] = z;
    bladeAng[i] = -ang;
    bladeH[i] = h;
  }

  // --- Draw 1: 12 Precision Optical Crown-Glass & Dichroic Resonant Prism Blades ---
  const bladeGeo = track(createBeveledPrismBladeGeometry(0.68, 0.42, 1.0));
  const bladeMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: sharedUniforms,
    vertexShader: `
      flat out int vBladeIdx;
      out vec3 vLocalPos;
      out vec3 vWorldPos;
      out vec3 vWorldNormal;

      void main() {
        vBladeIdx = gl_InstanceID;
        vLocalPos = position;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * (mat3(instanceMatrix) * normal));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      flat in int vBladeIdx;
      in vec3 vLocalPos;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      out vec4 fragColor;

      uniform sampler2D uAudioSpectrumTex;
      uniform float uChroma[12];
      uniform float uBeatPhase;
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uKeyIndex;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SAMPLE_CHROMA}
      ${GLSL3_STUDIO_SOFTBOX_ENV}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        int bIdx = clamp(vBladeIdx, 0, 11);
        float bNorm = float(bIdx) / 11.0;
        float chromaVal = sampleChroma(bIdx);

        int specBin = clamp(int(bNorm * 56.0 + 3.0), 0, 63);
        vec3 sp = texelFetch(uAudioSpectrumTex, ivec2(specBin, 0), 0).rgb;
        float trVal = sp.b;

        vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 0.0, 1.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        vec3 Nface = dot(N, V) < 0.0 ? -N : N;
        vec3 R = reflect(-V, Nface);
        float ndv = clamp(dot(Nface, V), 0.0, 1.0);

        // Crown-glass Fresnel (n ~ 1.52 -> F0 ~ 0.043) + Cauchy spectral internal dispersion
        float fresnel = 0.043 + 0.86 * safePow(1.0 - ndv, 3.6);
        float rN = refract(-V, Nface, 1.0 / 1.514).x;
        float gN = refract(-V, Nface, 1.0 / 1.522).x;
        float bN = refract(-V, Nface, 1.0 / 1.534).x;
        vec3 cauchyBand = vec3(
          0.5 + 0.5 * cos((rN * 9.0 + vLocalPos.y * 5.0 - uTime * 1.4) + 0.0),
          0.5 + 0.5 * cos((gN * 9.0 + vLocalPos.y * 5.0 - uTime * 1.4) + 2.094),
          0.5 + 0.5 * cos((bN * 9.0 + vLocalPos.y * 5.0 - uTime * 1.4) + 4.188)
        );

        // Standing-wave resonance along vertical prism axis driven by uChroma[bIdx]
        float nodePhase = vLocalPos.y * (10.0 + float(bIdx) * 1.6) - uTime * (2.6 + bNorm * 3.0);
        float fwN = max(1e-4, length(vec2(dFdx(nodePhase), dFdy(nodePhase))));
        float nyq = 1.0 - smoothstep(0.6, 1.8, fwN);
        float wave = mix(0.35, 0.5 + 0.5 * sin(nodePhase), nyq);

        // Key tonic/fifth harmonic consonance highlight
        float diff = abs(float(bIdx) - uKeyIndex);
        float semiDist = min(diff, 12.0 - diff);
        float isKey = semiDist < 0.5 ? 1.0 : (abs(semiDist - 5.0) < 0.5 ? 0.65 : (abs(semiDist - 4.0) < 0.5 || abs(semiDist - 3.0) < 0.5 ? 0.45 : 0.15));

        vec3 noteHueCol = hsvToRgb(fract(float(bIdx) / 12.0 + uKeyHue * 0.25), 0.78, 1.05);
        vec3 primaryCol, secondaryCol, coreCol;
        soundArtV2Palette(uStageRig, uKeyHue, uTintColor, uTintStrength, primaryCol, secondaryCol, coreCol);
        vec3 bladeCol = mix(noteHueCol, primaryCol, 0.34);

        vec3 env = sampleStudioSoftboxEnv(R, 0.04, uPunchGroove * 0.3, uStageRig, uFastTransient * 0.45);
        float facetEdge = smoothstep(0.22, 0.35, abs(vLocalPos.x)) + smoothstep(0.90, 1.0, vLocalPos.y) * 0.75;
        float excite = 0.22 + chromaVal * 0.92 + trVal * 0.85 + uDownbeatPulse * 0.48 * isKey;

        vec3 glassBody = vec3(0.008, 0.012, 0.022) + env * fresnel * 0.58;
        vec3 prismGlow = bladeCol * (wave * 0.42 + 0.18) * excite
                       + cauchyBand * (0.14 + fresnel * 0.42) * excite * 0.55
                       + mix(bladeCol, coreCol, 0.5) * clamp(facetEdge, 0.0, 1.0) * (0.28 + excite * 0.48);

        vec3 col = glassBody + prismGlow * 0.72;
        col = applyLuminanceTint(col, uTintColor, uTintStrength);

        float alpha = clamp(0.18 + fresnel * 0.42 + clamp(facetEdge, 0.0, 1.0) * 0.28 + chromaVal * 0.18, 0.18, 0.88);
        fragColor = vec4(clampHdr(col), alpha);
      }
    `,
  }));

  const bladeMesh = new THREE.InstancedMesh(bladeGeo, bladeMat, GH_BLADE_COUNT);
  for (let i = 0; i < GH_BLADE_COUNT; i++) {
    _vecA.set(bladeX[i], GH_RAIL_Y, bladeZ[i]);
    _quatA.setFromAxisAngle(_upAxis, bladeAng[i]);
    _scaleV.set(1.0, bladeH[i], 1.0);
    _mat4.compose(_vecA, _quatA, _scaleV);
    bladeMesh.setMatrixAt(i, _mat4);
  }
  bladeMesh.instanceMatrix.needsUpdate = true;
  bladeMesh.renderOrder = 2;
  disposables.push(bladeMesh);
  scene.add(bladeMesh);

  // --- Draw 2: Machined Obsidian & Satin-Brass Optical Mount Rail (1 merged draw) ---
  const railParts = [];
  const railSegs = 28;
  for (let s = 0; s < railSegs; s++) {
    const u0 = s / railSegs;
    const u1 = (s + 1) / railSegs;
    const um = (u0 + u1) * 0.5;
    const x = -(GH_HALF_SPAN_X + 0.55) + um * ((GH_HALF_SPAN_X + 0.55) * 2.0);
    const ang = Math.asin(clamp(x / GH_ARC_RADIUS, -0.9, 0.9));
    const z = (GH_ARC_RADIUS - Math.cos(ang) * GH_ARC_RADIUS) - 1.55;
    const segLen = ((GH_HALF_SPAN_X + 0.55) * 2.0) / railSegs + 0.08;

    const plinth = new THREE.BoxGeometry(segLen, 0.34, 0.94);
    plinth.rotateY(-ang);
    plinth.translate(x, GH_RAIL_Y - 0.16, z);
    railParts.push({
      geometry: plinth,
      color: [0.036, 0.042, 0.056],
      metalness: 0.86,
      roughness: 0.34,
      emissive: [0, 0, 0],
      slot: um,
    });

    const brassTrim = new THREE.BoxGeometry(segLen, 0.045, 0.06);
    brassTrim.rotateY(-ang);
    brassTrim.translate(x, GH_RAIL_Y - 0.02, z + 0.48);
    railParts.push({
      geometry: brassTrim,
      color: [0.66, 0.48, 0.20],
      metalness: 0.96,
      roughness: 0.22,
      emissive: [0, 0, 0],
      slot: um,
    });

    // Lower deck support foot skids
    if (s % 7 === 0 || s === railSegs - 1) {
      const foot = new THREE.CylinderGeometry(0.18, 0.24, 0.15, 12);
      foot.translate(x, GH_RAIL_Y - 0.405, z);
      railParts.push({
        geometry: foot,
        color: [0.58, 0.42, 0.18],
        metalness: 0.95,
        roughness: 0.24,
        emissive: [0, 0, 0],
        slot: um,
      });
    }
  }

  // 12 precision satin-brass prism clamping cradles & recessed diode strips
  for (let i = 0; i < GH_BLADE_COUNT; i++) {
    const slot = i / 11;
    const cradle = new THREE.BoxGeometry(0.82, 0.16, 0.56);
    cradle.rotateY(bladeAng[i]);
    cradle.translate(bladeX[i], GH_RAIL_Y + 0.06, bladeZ[i]);
    railParts.push({
      geometry: cradle,
      color: [0.64, 0.48, 0.20],
      metalness: 0.96,
      roughness: 0.20,
      emissive: [0, 0, 0],
      slot,
    });

    const slit = new THREE.BoxGeometry(0.58, 0.04, 0.24);
    slit.rotateY(bladeAng[i]);
    slit.translate(bladeX[i], GH_RAIL_Y + 0.14, bladeZ[i]);
    railParts.push({
      geometry: slit,
      color: [0.75, 0.85, 0.96],
      metalness: 0.2,
      roughness: 0.18,
      emissive: [0.38, 0.82, 1.35],
      slot,
    });
  }

  const railGeo = track(mergeMultiFinishParts(railParts));
  const railMat = track(createMultiFinishChassisMaterial(sharedUniforms, 0.65));
  const railMesh = new THREE.Mesh(railGeo, railMat);
  railMesh.renderOrder = 1;
  scene.add(railMesh);

  // --- Draw 3: 36 Refracted Spectral Caustic Light Ribbons (3 RGB-dispersed strips per prism) ---
  const ribbonCount = GH_BLADE_COUNT * 3;
  const ribbonGeo = track(new THREE.PlaneGeometry(1.0, 1.0, 2, 24));
  // Shift PlaneGeometry so v = 0 starts at blade exit, v = 1 reaches obsidian floor foreground
  const rPos = ribbonGeo.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    const px = rPos.getX(i); // [-0.5, 0.5]
    const py = rPos.getY(i); // [-0.5, 0.5]
    rPos.setX(i, px);
    rPos.setY(i, py + 0.5); // [0, 1] along ray
  }
  const ribDataArr = new Float32Array(ribbonCount * 4); // x, z, bladeIdx, channel (0=R,1=G,2=B)
  const ribMetaArr = new Float32Array(ribbonCount * 2); // bladeAng, bladeH
  for (let i = 0; i < GH_BLADE_COUNT; i++) {
    for (let ch = 0; ch < 3; ch++) {
      const idx = i * 3 + ch;
      ribDataArr[idx * 4] = bladeX[i];
      ribDataArr[idx * 4 + 1] = bladeZ[i];
      ribDataArr[idx * 4 + 2] = i;
      ribDataArr[idx * 4 + 3] = ch;
      ribMetaArr[idx * 2] = bladeAng[i];
      ribMetaArr[idx * 2 + 1] = bladeH[i];
    }
  }
  ribbonGeo.setAttribute('aRibData', new THREE.InstancedBufferAttribute(ribDataArr, 4));
  ribbonGeo.setAttribute('aRibMeta', new THREE.InstancedBufferAttribute(ribMetaArr, 2));

  const ribbonMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: sharedUniforms,
    vertexShader: `
      in vec4 aRibData;
      in vec2 aRibMeta;

      uniform float uDownbeatPulse;
      uniform float uFastTransient;
      uniform float uTime;

      out vec2 vUv;
      out float vBladeIdx;
      out float vChannel;

      ${GLSL3_SAFETY_HELPERS}

      void main() {
        float bx = aRibData.x;
        float bz = aRibData.y;
        float bIdx = aRibData.z;
        float ch = aRibData.w;
        float ang = aRibMeta.x;
        float bh = aRibMeta.y;

        float across = position.x; // [-0.5, 0.5]
        float along = position.y;  // [0, 1]

        // Cauchy angular fan spread: R least deflected, G central, B strongest dispersion
        float dispOffset = (ch - 1.0) * (0.14 + uDownbeatPulse * 0.06);
        float yaw = ang + dispOffset * 1.15;
        float dirX = sin(yaw);
        float dirZ = cos(yaw);

        float reach = (5.4 + uDownbeatPulse * 1.2 + uFastTransient * 0.65) * along;
        float startY = ${GH_RAIL_Y.toFixed(2)} + bh * (0.48 + (ch - 1.0) * 0.07);
        float endY = ${GH_FLOOR_Y.toFixed(2)} + 0.04;
        float py = mix(startY, endY, safePow(along, 0.92));

        // Subtle curved ribbon arc & width expansion along caustic fan
        float width = 0.28 + along * (0.95 + ch * 0.14 + uDownbeatPulse * 0.28);
        float waveSway = sin(along * 6.0 - uTime * 2.2 + bIdx * 0.7) * 0.06 * along;

        vec3 sideVec = vec3(cos(yaw), 0.0, -sin(yaw));
        vec3 wp = vec3(bx + dirX * reach + waveSway, py, bz + dirZ * reach) + sideVec * (across * width);

        vUv = vec2(across + 0.5, along);
        vBladeIdx = bIdx;
        vChannel = ch;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      in float vBladeIdx;
      in float vChannel;
      out vec4 fragColor;

      uniform sampler2D uAudioSpectrumTex;
      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uKeyIndex;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SAMPLE_CHROMA}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        int bIdx = clamp(int(vBladeIdx + 0.5), 0, 11);
        float chromaVal = sampleChroma(bIdx);
        vec3 sp = texelFetch(uAudioSpectrumTex, ivec2(clamp(int((float(bIdx) / 11.0) * 56.0 + 3.0), 0, 63), 0), 0).rgb;

        float xCenter = vUv.x - 0.5;
        float prof = exp(-sqr(xCenter * 3.8));
        float filament = 0.65 + 0.35 * sin(vUv.y * 14.0 - uTime * 3.8 + vBladeIdx * 0.9 + vChannel * 1.1);
        float lenFade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));

        // Spectral Cauchy RGB separation across the 3 ribbons per blade
        vec3 chCol = vChannel < 0.5
          ? vec3(1.18, 0.28, 0.12)
          : (vChannel < 1.5 ? vec3(0.24, 1.06, 0.62) : vec3(0.18, 0.48, 1.32));
        vec3 noteCol = hsvToRgb(fract(float(bIdx) / 12.0 + uKeyHue * 0.25), 0.72, 1.0);
        vec3 col = mix(chCol, noteCol, 0.42);

        float diff = abs(float(bIdx) - uKeyIndex);
        float semiDist = min(diff, 12.0 - diff);
        float keyBoost = semiDist < 0.5 ? 1.25 : 0.85;

        float amp = (0.045 + chromaVal * 0.24 + sp.b * 0.22 + uDownbeatPulse * 0.16 + uFastTransient * 0.12)
                  * keyBoost * prof * filament * lenFade;
        col = applyLuminanceTint(col * amp, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), clamp(amp, 0.0, 0.65));
      }
    `,
  }));
  const ribbonMesh = new THREE.InstancedMesh(ribbonGeo, ribbonMat, ribbonCount);
  _mat4.identity();
  for (let i = 0; i < ribbonCount; i++) {
    ribbonMesh.setMatrixAt(i, _mat4);
  }
  ribbonMesh.instanceMatrix.needsUpdate = true;
  ribbonMesh.frustumCulled = false;
  ribbonMesh.renderOrder = 3;
  disposables.push(ribbonMesh);
  scene.add(ribbonMesh);

  // --- Draw 4: Dark Obsidian Stage Floor w/ Projected Live Spectral Caustic Interference ---
  const floorGeo = track(new THREE.PlaneGeometry(72, 48));
  floorGeo.rotateX(-PI * 0.5);
  const floorMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: sharedUniforms,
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
      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SAMPLE_CHROMA}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        vec2 p = vWorldPos.xz;
        vec2 tc = p * 0.36;
        vec2 tile = abs(fract(tc - 0.5) - 0.5);
        vec2 fw = max(vec2(0.004), vec2(length(vec2(dFdx(tc.x), dFdy(tc.x))), length(vec2(dFdx(tc.y), dFdy(tc.y)))));
        float joint = max(1.0 - smoothstep(0.0, fw.x * 1.45, tile.x), 1.0 - smoothstep(0.0, fw.y * 1.45, tile.y));

        vec3 caustics = vec3(0.0);
        for (int i = 0; i < 12; i++) {
          float u = float(i) / 11.0;
          float bx = -5.4 + u * 10.8;
          float ang = asin(clamp(bx / 16.0, -0.9, 0.9));
          float bz = (16.0 - cos(ang) * 16.0) - 1.55;
          float yaw = -ang;
          float cs = cos(yaw);
          float sn = sin(yaw);
          vec2 rel = p - vec2(bx, bz);
          vec2 dv = vec2(rel.x * cs - rel.y * sn, rel.x * sn + rel.y * cs);
          float chVal = sampleChroma(i);
          float spread = 0.24 + uDownbeatPulse * 0.08 + dv.y * 0.06;
          float fwd = smoothstep(0.2, 2.2, dv.y) * exp(-max(0.0, dv.y - 1.2) * 0.26);
          float bandR = exp(-sqr((dv.x + spread) * 1.45));
          float bandG = exp(-sqr(dv.x * 1.45));
          float bandB = exp(-sqr((dv.x - spread) * 1.45));
          float fringe = 0.72 + 0.28 * cos(dv.y * 3.8 - uTime * 2.2 + float(i) * 0.8);
          float w = (0.045 + chVal * 0.16 + uFastTransient * 0.05) * fwd * fringe;
          caustics += vec3(bandR, bandG * 0.92, bandB * 1.12) * w;
        }

        float rSq = dot(p, p);
        float distFade = exp(-rSq * 0.0018);
        vec3 base = vec3(0.0024, 0.0036, 0.0074) + vec3(0.008, 0.011, 0.018) * joint * distFade;
        vec3 col = base + rotateHue(caustics, uKeyHue * 0.45, 0.35) * distFade;
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = GH_FLOOR_Y;
  floorMesh.renderOrder = 0;
  scene.add(floorMesh);

  // --- Draw 5: 24,000 (6,000 soft) Suspended Prism-Dust Motes ---
  const mPos = new Float32Array(moteCount * 3);
  const mSeed = new Float32Array(moteCount * 4);
  const mRng = mulberry32(55213);
  for (let i = 0; i < moteCount; i++) {
    mPos[i * 3] = 0;
    mPos[i * 3 + 1] = 0;
    mPos[i * 3 + 2] = 0;
    mSeed[i * 4] = i % GH_BLADE_COUNT;
    mSeed[i * 4 + 1] = mRng(); // along ribbon [0..1]
    mSeed[i * 4 + 2] = mRng(); // lateral / vertical scatter
    mSeed[i * 4 + 3] = mRng(); // twinkle phase
  }
  const moteGeo = track(new THREE.BufferGeometry());
  moteGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(mSeed, 4));
  const moteMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: sharedUniforms,
    vertexShader: `
      in vec4 aSeed;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;
      uniform float uPixelRatio;

      out vec3 vColor;
      out float vAlpha;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SAMPLE_CHROMA}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        int bIdx = clamp(int(aSeed.x + 0.5), 0, 11);
        float u = float(bIdx) / 11.0;
        float bx = -5.4 + u * 10.8;
        float ang = asin(clamp(bx / 16.0, -0.9, 0.9));
        float bz = (16.0 - cos(ang) * 16.0) - 1.55;
        float bh = 5.45 - u * 1.95 + sin(u * 3.14159265) * 0.35;
        float yaw = -ang;
        float fwdX = sin(yaw);
        float fwdZ = cos(yaw);
        float sideX = cos(yaw);
        float sideZ = -sin(yaw);

        float chromaVal = sampleChroma(bIdx);
        float along = fract(aSeed.y + uTime * 0.025 * (0.4 + aSeed.w));
        float dist = along * 5.6;
        float lat = (aSeed.z - 0.5) * (0.9 + along * 2.2) + sin(uTime * 0.9 + aSeed.w * 12.0) * 0.14;
        float px = bx + fwdX * dist + sideX * lat;
        float pz = bz + fwdZ * dist + sideZ * lat;
        float py = mix(${GH_RAIL_Y.toFixed(2)} + bh * 0.85, ${GH_FLOOR_Y.toFixed(2)} + 0.22, along) + sin(uTime * 0.7 + aSeed.z * 18.0) * 0.28;

        vec4 mv = modelViewMatrix * vec4(px, py, pz, 1.0);
        float zDist = max(2.0, -mv.z);

        vec3 noteCol = hsvToRgb(fract(float(bIdx) / 12.0 + uKeyHue * 0.25), 0.76, 1.15);
        vec3 primaryCol, secondaryCol, coreCol;
        soundArtV2Palette(uStageRig, uKeyHue, uTintColor, uTintStrength, primaryCol, secondaryCol, coreCol);
        float twinkle = 0.45 + 0.55 * sin(uTime * 3.2 + aSeed.w * 37.0);

        vColor = mix(noteCol, coreCol, 0.28);
        vAlpha = twinkle * (1.0 - smoothstep(0.75, 1.0, along)) * (0.22 + chromaVal * 0.65 + uFastTransient * 0.32 + uDownbeatPulse * 0.28);
        gl_PointSize = clamp((7.0 + aSeed.w * 9.5) * uPixelRatio / zDist, 0.8, 2.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vColor;
      in float vAlpha;
      uniform float uIsSoft;
      out vec4 fragColor;
      ${GLSL3_SAFETY_HELPERS}
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float core = exp(-(sqr(c.x) + sqr(c.y)) * 18.0);
        float gain = uIsSoft > 0.5 ? 0.48 : 0.16;
        fragColor = vec4(clampHdr(vColor * core * vAlpha * gain), 1.0);
      }
    `,
  }));
  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.frustumCulled = false;
  motePoints.renderOrder = 4;
  scene.add(motePoints);

  return {
    id: 'chromesthesia-glass-harp',
    tier: SCALE_TIERS.TIER_3_OPTICAL,
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 40,
    vFovDeg: 40,
    exposure: 0.90,
    chromatic: 0.0010,
    vignette: 0.22,
    grain: 0.008,
    anamorphic: 0.14,
    anamorphicTint: 0x7dd3fc,
    bloom: { strength: 0.26, radius: 0.28, threshold: 1.36 },
    initialTime: 1.5,
    cameraConfig: { baseDist: 15.6, heroHalfWidth: 7.75, margin: 1.14, minFactor: 0.86, maxFactor: 1.50 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'chromesthesia-glass-harp',
      drawCalls: 5,
      bladeCount: GH_BLADE_COUNT,
      ribbonCount,
      moteCount,
      usesRaymarching: false,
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
      pixelRatio = 1,
    } = {}) {
      const s = dsp.update(b, audioData, dt);
      const tintStr = clamp01(Number(colorTintStrength) || 0);
      if (colorTintHex && tintStr > 0.004) _tintColor.set(colorTintHex);
      else _tintColor.setHex(0xffffff);

      syncSharedSoundArtUniforms(sharedUniforms, s, stageRig, _tintColor, tintStr, pixelRatio);

      if (camera) {
        const framing = computeKineticCameraFraming(aspect, {
          heroHalfWidth: 7.75,
          heroHalfHeight: 4.35,
          vFovDeg: 40,
          margin: 1.14,
          minDist: 13.6,
          maxDist: 24.0,
        });
        // Stationary Studio Camera Lock (strictly a function of framing.distance / aspect)
        const elevFixed = 0.24;
        camera.position.set(
          0.0,
          Math.sin(elevFixed) * framing.distance + 0.35,
          Math.cos(elevFixed) * framing.distance
        );
        _lookTarget.set(0, 0.15, 0.3);
        camera.lookAt(_lookTarget);
      }

      return {
        anamorphic: 0.10 + s.fastTransient * 0.12 + s.downbeatPulse * 0.08,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}
